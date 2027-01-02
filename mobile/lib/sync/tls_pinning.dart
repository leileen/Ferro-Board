import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:crypto/crypto.dart';

/// Exact match with PC Hub `src-tauri/src/lan_sync/tls.rs`:
/// `"sha256:" + lowercase_hex(sha256(cert_der))`
String computeCertSha256Fingerprint(Uint8List certDerBytes) {
  final digest = sha256.convert(certDerBytes);
  return 'sha256:${digest.toString().toLowerCase()}';
}

/// Strict constant-time-style fingerprint comparison (DHCP IP-agnostic).
bool verifyPinnedCertificate(Uint8List certDerBytes, String expectedFingerprint) {
  final expected = expectedFingerprint.trim().toLowerCase();
  if (!expected.startsWith('sha256:') || expected.length != 71) {
    return false;
  }
  final actual = computeCertSha256Fingerprint(certDerBytes);
  if (actual.length != expected.length) return false;
  var diff = 0;
  for (var i = 0; i < actual.length; i++) {
    diff |= actual.codeUnitAt(i) ^ expected.codeUnitAt(i);
  }
  return diff == 0;
}

/// Creates a dart:io `HttpClient` pinned strictly to the PC Hub's SHA-256 certificate fingerprint.
/// Rejects any server certificate whose DER digest does not match `expectedFingerprint`.
HttpClient createPinnedHttpClient(
  String expectedFingerprint, {
  Duration connectionTimeout = const Duration(seconds: 6),
}) {
  final client = HttpClient()..connectionTimeout = connectionTimeout;
  client.badCertificateCallback = (X509Certificate cert, String host, int port) {
    return verifyPinnedCertificate(cert.der, expectedFingerprint);
  };
  return client;
}

/// Minimal TLS probe verifying a pinned endpoint without leaking tokens.
Future<Map<String, dynamic>> probePinnedHealth(
  String baseUrl,
  String expectedFingerprint,
) async {
  final client = createPinnedHttpClient(expectedFingerprint);
  try {
    final uri = Uri.parse('${baseUrl.replaceAll(RegExp(r'/$'), '')}/api/v1/health');
    final req = await client.getUrl(uri);
    final resp = await req.close();
    final body = await resp.transform(utf8.decoder).join();
    if (resp.statusCode != 200) {
      throw HttpException('Health check failed (${resp.statusCode})');
    }
    return jsonDecode(body) as Map<String, dynamic>;
  } finally {
    client.close(force: true);
  }
}
