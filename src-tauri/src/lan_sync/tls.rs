//! Persistent self-signed TLS certificates + SHA-256 SPKI/DER fingerprint pinning.
//!
//! Uses `rustls` with the `ring` provider (never OpenSSL or `aws-lc-rs`).
//! Private key is stored in OS `keyring` by default, or in a local file / in-memory store
//! when `FERRO_LAN_TEST_KEYSTORE=file|memory` is set for isolated tests.

use std::path::Path;
use std::sync::Arc;

use ferro_core::ports::{InMemorySecretStore, SecretStore};
use rcgen::{CertificateParams, DistinguishedName, DnType, KeyPair, SanType};
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, PrivateKeyDer, ServerName, UnixTime, pem::PemObject};
use rustls::{ClientConfig, DigitallySignedStruct, Error as RustlsError, ServerConfig, SignatureScheme};
use sha2::{Digest, Sha256};

const TLS_KEYRING_SERVICE: &str = "FerroBoard LAN Hub";
const TLS_KEYRING_ACCOUNT: &str = "hub-tls-key-pem";
const CERT_FILENAME: &str = "lan-hub-cert.pem";
const TEST_KEY_FILENAME: &str = "lan-hub-key.test.pem";

#[derive(Clone)]
pub struct HubTlsIdentity {
    pub cert_pem: String,
    pub key_pem: String,
    pub fingerprint: String,
    pub fp_short: String,
}

pub fn ensure_ring_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

pub fn compute_fingerprint_sha256(der: &[u8]) -> (String, String) {
    let mut hasher = Sha256::new();
    hasher.update(der);
    let digest = hex::encode(hasher.finalize());
    let fp = format!("sha256:{digest}");
    let short = digest[..12].to_string();
    (fp, short)
}

fn default_secret_store(global_root: &Path) -> Arc<dyn SecretStore> {
    match std::env::var("FERRO_LAN_TEST_KEYSTORE").as_deref() {
        Ok("memory") => Arc::new(InMemorySecretStore::new()),
        Ok("file") => Arc::new(FileTestSecretStore {
            path: global_root.join(TEST_KEY_FILENAME),
        }),
        _ => Arc::new(OsKeyringSecretStore),
    }
}

struct OsKeyringSecretStore;

impl SecretStore for OsKeyringSecretStore {
    fn get_secret(&self, service: &str, account: &str) -> Result<Option<String>, ferro_core::CoreError> {
        let entry = keyring::Entry::new(service, account)
            .map_err(|e| ferro_core::CoreError::Storage { message: e.to_string() })?;
        match entry.get_password() {
            Ok(pw) => Ok(Some(pw)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(ferro_core::CoreError::Storage { message: e.to_string() }),
        }
    }

    fn set_secret(&self, service: &str, account: &str, value: &str) -> Result<(), ferro_core::CoreError> {
        let entry = keyring::Entry::new(service, account)
            .map_err(|e| ferro_core::CoreError::Storage { message: e.to_string() })?;
        entry
            .set_password(value)
            .map_err(|e| ferro_core::CoreError::Storage { message: e.to_string() })
    }

    fn delete_secret(&self, service: &str, account: &str) -> Result<(), ferro_core::CoreError> {
        let entry = keyring::Entry::new(service, account)
            .map_err(|e| ferro_core::CoreError::Storage { message: e.to_string() })?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(ferro_core::CoreError::Storage { message: e.to_string() }),
        }
    }
}

struct FileTestSecretStore {
    path: std::path::PathBuf,
}

impl SecretStore for FileTestSecretStore {
    fn get_secret(&self, _service: &str, _account: &str) -> Result<Option<String>, ferro_core::CoreError> {
        match std::fs::read_to_string(&self.path) {
            Ok(s) if !s.trim().is_empty() => Ok(Some(s)),
            Ok(_) => Ok(None),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    fn set_secret(&self, _service: &str, _account: &str, value: &str) -> Result<(), ferro_core::CoreError> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&self.path, value)?;
        Ok(())
    }

    fn delete_secret(&self, _service: &str, _account: &str) -> Result<(), ferro_core::CoreError> {
        let _ = std::fs::remove_file(&self.path);
        Ok(())
    }
}

pub fn load_or_generate_identity(global_root: &Path) -> Result<HubTlsIdentity, String> {
    let store = default_secret_store(global_root);
    load_or_generate_identity_with_store(global_root, &store)
}

pub fn load_or_generate_identity_with_store(
    global_root: &Path,
    secret_store: &Arc<dyn SecretStore>,
) -> Result<HubTlsIdentity, String> {
    std::fs::create_dir_all(global_root)
        .map_err(|e| format!("Failed to create Hub TLS directory: {e}"))?;
    let cert_path = global_root.join(CERT_FILENAME);

    let existing_key = secret_store
        .get_secret(TLS_KEYRING_SERVICE, TLS_KEYRING_ACCOUNT)
        .map_err(|e| format!("Failed to read Hub TLS private key: {e}"))?;

    if cert_path.is_file()
        && let Some(key_pem) = existing_key
        && let Ok(cert_pem) = std::fs::read_to_string(&cert_path)
        && let Ok(identity) = build_identity(cert_pem, key_pem)
    {
        return Ok(identity);
    }

    // Generate a fresh long-lived self-signed X.509 certificate.
    let mut params = CertificateParams::new(vec!["ferroboard.local".to_string()])
        .map_err(|e| format!("Failed to create TLS cert params: {e}"))?;
    let mut dn = DistinguishedName::new();
    dn.push(DnType::CommonName, "Ferro Board LAN Sync Hub");
    params.distinguished_name = dn;
    params.subject_alt_names.push(SanType::IpAddress(std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST)));

    let key_pair = KeyPair::generate().map_err(|e| format!("Failed to generate TLS keypair: {e}"))?;
    let cert = params
        .self_signed(&key_pair)
        .map_err(|e| format!("Failed to self-sign Hub certificate: {e}"))?;

    let cert_pem = cert.pem();
    let key_pem = key_pair.serialize_pem();

    secret_store
        .set_secret(TLS_KEYRING_SERVICE, TLS_KEYRING_ACCOUNT, &key_pem)
        .map_err(|e| format!("Failed to store Hub TLS private key: {e}"))?;
    crate::util::write_bytes_atomic(&cert_path, cert_pem.as_bytes())?;

    build_identity(cert_pem, key_pem)
}

fn build_identity(cert_pem: String, key_pem: String) -> Result<HubTlsIdentity, String> {
    let cert_der = CertificateDer::from_pem_slice(cert_pem.as_bytes())
        .map_err(|e| format!("Invalid Hub TLS cert PEM: {e}"))?;
    let _key_der = PrivateKeyDer::from_pem_slice(key_pem.as_bytes())
        .map_err(|e| format!("Invalid Hub TLS key PEM: {e}"))?;
    let (fingerprint, fp_short) = compute_fingerprint_sha256(cert_der.as_ref());
    Ok(HubTlsIdentity {
        cert_pem,
        key_pem,
        fingerprint,
        fp_short,
    })
}

pub fn build_server_config(identity: &HubTlsIdentity) -> Result<Arc<ServerConfig>, String> {
    ensure_ring_provider();
    let certs: Vec<CertificateDer<'static>> =
        CertificateDer::pem_slice_iter(identity.cert_pem.as_bytes())
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Failed to parse Hub TLS cert chain: {e}"))?;
    let key = PrivateKeyDer::from_pem_slice(identity.key_pem.as_bytes())
        .map_err(|e| format!("Failed to parse Hub TLS private key: {e}"))?;

    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| format!("Invalid TLS protocol versions: {e}"))?
        .with_no_client_auth()
        .with_single_cert(certs, key)
        .map_err(|e| format!("Failed to build TLS ServerConfig: {e}"))?;
    Ok(Arc::new(config))
}

/// Client-side certificate verifier enforcing exact SHA-256 fingerprint pinning (DHCP IP-agnostic).
#[derive(Debug)]
pub struct PinnedFingerprintVerifier {
    expected_fp: String,
    provider: Arc<rustls::crypto::CryptoProvider>,
}

impl PinnedFingerprintVerifier {
    pub fn new(expected_fp: impl Into<String>) -> Self {
        ensure_ring_provider();
        Self {
            expected_fp: expected_fp.into().trim().to_ascii_lowercase(),
            provider: Arc::new(rustls::crypto::ring::default_provider()),
        }
    }

    pub fn client_config(expected_fp: impl Into<String>) -> Result<Arc<ClientConfig>, String> {
        let verifier = Arc::new(Self::new(expected_fp));
        let provider = Arc::clone(&verifier.provider);
        let config = ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .map_err(|e| format!("Invalid client TLS versions: {e}"))?
            .dangerous()
            .with_custom_certificate_verifier(verifier)
            .with_no_client_auth();
        Ok(Arc::new(config))
    }
}

impl ServerCertVerifier for PinnedFingerprintVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, RustlsError> {
        let (actual_fp, _) = compute_fingerprint_sha256(end_entity.as_ref());
        if actual_fp == self.expected_fp {
            Ok(ServerCertVerified::assertion())
        } else {
            Err(RustlsError::General(format!(
                "TLS pin mismatch: expected {}, got {actual_fp}",
                self.expected_fp
            )))
        }
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls12_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls13_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider
            .signature_verification_algorithms
            .supported_schemes()
    }
}
