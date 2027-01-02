import 'dart:typed_data';
import 'package:ferro_board_mobile/bridge/ferro_bridge.dart';
import 'package:ferro_board_mobile/bridge/mobile_secret_store.dart';
import 'package:ferro_board_mobile/sync/tls_pinning.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('TLS SHA-256 certificate pinning accepts match and rejects mismatch', () {
    final certDer = Uint8List.fromList([0x30, 0x82, 0x01, 0x22, 0x10, 0x20, 0x30, 0x40]);
    final tamperedDer = Uint8List.fromList([0x30, 0x82, 0x01, 0x22, 0x10, 0x20, 0x30, 0x41]);
    final validFp = computeCertSha256Fingerprint(certDer);

    expect(validFp.startsWith('sha256:'), isTrue);
    expect(validFp.length, 71);
    expect(verifyPinnedCertificate(certDer, validFp), isTrue);
    expect(verifyPinnedCertificate(certDer, validFp.toUpperCase()), isTrue);
    expect(verifyPinnedCertificate(tamperedDer, validFp), isFalse);
    expect(verifyPinnedCertificate(certDer, 'sha256:invalid'), isFalse);
    expect(verifyPinnedCertificate(certDer, ''), isFalse);
  });

  test('redactSecrets scrubs Bearer tokens, JSON tokens, API keys, and PEM keys', () {
    const raw =
        'Authorization: Bearer my-super-secret-token '
        '{"token":"pair-123","deviceToken":"dev-456","apiKey":"AIzaSyAbCdEfGhIjKlMnOpQrSt"} '
        'openai=sk-projAbCd12345678 '
        '-----BEGIN PRIVATE KEY-----MIIE_SENSITIVE_DATA-----END PRIVATE KEY-----';
    final clean = redactSecrets(raw);

    expect(clean, isNot(contains('my-super-secret-token')));
    expect(clean, isNot(contains('pair-123')));
    expect(clean, isNot(contains('dev-456')));
    expect(clean, isNot(contains('AIzaSyAbCdEfGhIjKlMnOpQrSt')));
    expect(clean, isNot(contains('sk-projAbCd12345678')));
    expect(clean, isNot(contains('MIIE_SENSITIVE_DATA')));
    expect(clean, contains('[REDACTED]'));
    expect(clean, contains('[REDACTED_PRIVATE_KEY]'));
  });

  test('HLC Op-Log offline queue reconciles identically across two vaults', () async {
    final phoneRepo = InMemoryFerroVaultRepository();
    final pcRepo = InMemoryFerroVaultRepository();
    await phoneRepo.openVault('default', ':memory:');
    await pcRepo.openVault('default', ':memory:');
    await phoneRepo.seedIfEmpty('default', '2027-01-02');

    // Initial Snapshot Bootstrap from Phone -> PC
    final snap = await phoneRepo.exportSnapshotJson('default');
    await pcRepo.importSnapshotJson('default', snap);

    // Offline mutations on Phone: create task, update existing task, tombstone delete
    final created = await phoneRepo.createTask('default', 'p-fb-todo', 'Offline mobile task');
    await phoneRepo.updateTaskPatch('default', created.id, {'priority': 'urgent', 'status': 'review'});
    await phoneRepo.deleteTaskTombstone('default', 't-jp-7');

    // Flush HLC Op-Log queue to PC
    final pendingOps = await phoneRepo.pullOplogSince('default', 0);
    expect(pendingOps.length, greaterThanOrEqualTo(4));

    final appliedFirst = await pcRepo.applyRemoteOplog('default', pendingOps);
    expect(appliedFirst, greaterThan(0));

    // Replaying same batch is strictly idempotent (deduplicated by opId)
    final appliedReplay = await pcRepo.applyRemoteOplog('default', pendingOps);
    expect(appliedReplay, 0);

    final pcFbTasks = await pcRepo.listTasks('default', 'p-fb');
    final syncedTask = pcFbTasks.firstWhere((t) => t.id == created.id);
    expect(syncedTask.title, 'Offline mobile task');
    expect(syncedTask.priority, 'urgent');
    expect(syncedTask.status, 'review');

    final pcJpTasks = await pcRepo.listTasks('default', 'p-jp');
    expect(pcJpTasks.any((t) => t.id == 't-jp-7'), isFalse);
  });
}
