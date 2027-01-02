import 'dart:async';
import 'package:multicast_dns/multicast_dns.dart';
import '../bridge/models.dart';
import '../features/native/native_channels.dart';

const String kFerroMdnsServiceType = '_ferroboard._tcp.local';

/// Discovers Ferro Board PC Hubs over LAN mDNS (`_ferroboard._tcp.local`).
/// Strictly acquires Android `WifiManager.MulticastLock` only inside the 6–8s scan window
/// and guarantees release in `finally` to preserve battery.
Future<List<DiscoveredHub>> discoverFerroHubs({
  Duration timeout = const Duration(seconds: 6),
}) async {
  final boundedMs = timeout.inMilliseconds.clamp(3000, 10000);
  await NativeChannels.acquireMulticastLock(timeoutMs: boundedMs);
  final client = MDnsClient();
  final found = <String, DiscoveredHub>{};
  try {
    await client.start();
    final ptrStream = client
        .lookup<PtrResourceRecord>(ResourceRecordQuery.serverPointer(kFerroMdnsServiceType))
        .timeout(timeout, onTimeout: (sink) => sink.close());

    await for (final ptr in ptrStream) {
      final srvList = await client
          .lookup<SrvResourceRecord>(ResourceRecordQuery.service(ptr.domainName))
          .timeout(const Duration(seconds: 2), onTimeout: (sink) => sink.close())
          .toList();
      if (srvList.isEmpty) continue;
      final srv = srvList.first;

      final txtList = await client
          .lookup<TxtResourceRecord>(ResourceRecordQuery.text(ptr.domainName))
          .timeout(const Duration(seconds: 2), onTimeout: (sink) => sink.close())
          .toList();

      final props = <String, String>{};
      for (final rec in txtList) {
        for (final line in rec.text.split('\n')) {
          final eq = line.indexOf('=');
          if (eq > 0) {
            props[line.substring(0, eq).trim()] = line.substring(eq + 1).trim();
          }
        }
      }

      String host = srv.target;
      final ipList = await client
          .lookup<IPAddressResourceRecord>(ResourceRecordQuery.addressIPv4(srv.target))
          .timeout(const Duration(seconds: 2), onTimeout: (sink) => sink.close())
          .toList();
      if (ipList.isNotEmpty) {
        host = ipList.first.address.address;
      }

      final devId = props['device_id'] ?? ptr.domainName;
      found[devId] = DiscoveredHub(
        instanceName: ptr.domainName.replaceAll('.$kFerroMdnsServiceType', ''),
        host: host,
        port: srv.port,
        deviceId: devId,
        fpShort: props['fp_short'] ?? '',
        protocolVersion: props['protocol_v'] ?? '1',
      );
    }
  } catch (_) {
    // Routers blocking multicast fall back gracefully to manual IP:Port entry.
  } finally {
    client.stop();
    await NativeChannels.releaseMulticastLock();
  }
  return found.values.toList(growable: false);
}
