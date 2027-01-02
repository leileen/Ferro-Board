import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Platform-agnostic secret storage port (Android Keystore / iOS Keychain / in-memory tests).
abstract class SecretStorePort {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

/// Production secret store backed by Android Keystore & iOS Keychain.
class MobileSecretStore implements SecretStorePort {
  MobileSecretStore({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(),
              iOptions: IOSOptions(
                accessibility: KeychainAccessibility.first_unlock_this_device,
              ),
            );

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) => _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

/// Deterministic in-memory secret store for unit and widget tests.
class InMemorySecretStore implements SecretStorePort {
  final Map<String, String> _map = {};

  @override
  Future<String?> read(String key) async => _map[key];

  @override
  Future<void> write(String key, String value) async => _map[key] = value;

  @override
  Future<void> delete(String key) async => _map.remove(key);
}

/// Well-known secret keys (never written to logs or SharedPreferences).
abstract final class SecretKeys {
  static const hubCertFingerprint = 'ferro.lan.cert_fp';
  static const hubDeviceToken = 'ferro.lan.device_token';
  static const hubDeviceId = 'ferro.lan.hub_device_id';
  static const hubName = 'ferro.lan.hub_name';
  static const hubUrl = 'ferro.lan.hub_url';
  static const localDeviceId = 'ferro.lan.local_device_id';
  static const allowedVaultIds = 'ferro.lan.allowed_vaults';

  static String apiKeyFor(String provider) => 'ferro.byok.${provider.toLowerCase()}.api_key';
}

/// Redacts tokens, API keys, and PEM private keys before emitting any diagnostic string.
String redactSecrets(String raw) {
  var out = raw;
  out = out.replaceAll(
    RegExp(r'-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----'),
    '[REDACTED_PRIVATE_KEY]',
  );
  out = out.replaceAllMapped(
    RegExp(r'(Bearer\s+)([^\s",;\x27]+)', caseSensitive: false),
    (m) => '${m.group(1)}[REDACTED]',
  );
  out = out.replaceAllMapped(
    RegExp(
      r'("(?:token|deviceToken|pairingToken|apiKey|x-api-key|x-goog-api-key)"\s*:\s*")([^"]*)(")',
      caseSensitive: false,
    ),
    (m) => '${m.group(1)}[REDACTED]${m.group(3)}',
  );
  out = out.replaceAll(
    RegExp(r'\b(sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,})'),
    '[REDACTED_KEY]',
  );
  return out;
}
