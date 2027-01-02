import type { ChangelogVersion } from './types';

export const V1_4_CHANGELOG: ChangelogVersion = {
  version: '1.4.0',
  releasedAt: '2027-01-02',
  badge: {
    vi: 'Mới nhất',
    en: 'Latest',
  },
  title: {
    vi: 'LAN Sync Hub & Cross-Platform Rust Core',
    en: 'LAN Sync Hub & Cross-Platform Rust Core',
  },
  subtitle: {
    vi: 'Đồng bộ LAN Hub-and-Spoke (HTTPS + WSS + TLS Pinning + mDNS), ghép đôi QR chọn lọc Multi-Vault, HLC Op-Log chống xung đột & lõi ferro-core thuần Rust sẵn sàng cho Flutter Mobile.',
    en: 'Hub-and-Spoke LAN sync (HTTPS + WSS + TLS Pinning + mDNS), selective Multi-Vault QR pairing, deterministic HLC Op-Log conflict convergence & pure cross-platform ferro-core ready for Flutter Mobile.',
  },
  features: [
    {
      id: 'v14-lan-sync-hub',
      version: '1.4.0',
      category: 'new',
      title: {
        vi: 'Ghép đôi QR & Đồng bộ LAN 3 thiết bị (PC–Phone–Tablet)',
        en: 'QR Pairing & 3-Device LAN Sync (PC–Phone–Tablet)',
      },
      summary: {
        vi: 'Mã QR dùng một lần (TTL 60s), phân quyền truy cập theo từng Vault, chứng chỉ TLS cố định bằng SPKI/DER Fingerprint và hội tụ dữ liệu offline bằng HLC + Field-Level LWW + Tombstone + Safe Conflict Copy cho Markdown Docs.',
        en: 'Single-use QR codes (60s TTL), per-Vault ACLs, DHCP-proof TLS SPKI/DER fingerprint pinning, and deterministic offline convergence via HLC + Field-Level LWW + Tombstone Ops + Safe Conflict Copy for Markdown Docs.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'v14-lan-sync-hub',
        ctaLabel: {
          vi: 'Thử mô phỏng LAN Sync (RAM)',
          en: 'Try LAN Sync Sandbox (RAM)',
        },
      },
    },
    {
      id: 'v14-pure-ferro-core',
      version: '1.4.0',
      category: 'improved',
      title: {
        vi: 'Lõi ferro-core thuần Rust (0 phụ thuộc Windows/Tauri/OpenSSL)',
        en: 'Pure Cross-Platform ferro-core (0 Windows/Tauri/OpenSSL deps)',
      },
      summary: {
        vi: 'Gated Desktop Keyring, chuẩn hóa trait SecretStore/BlobStorage và tầng facade ffi_api phẳng sẵn sàng chạy flutter_rust_bridge sinh Dart bindings cho Android & iOS.',
        en: 'Optional desktop-keyring gating, clean SecretStore/BlobStorage platform ports, and a flat ffi_api facade ready for flutter_rust_bridge Dart bindings on Android & iOS.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'v14-lan-sync-hub',
        ctaLabel: {
          vi: 'Xem luồng đồng bộ',
          en: 'Preview sync flow',
        },
      },
    },
    {
      id: 'v14-lan-diagnostics',
      version: '1.4.0',
      category: 'windows-native',
      title: {
        vi: 'Chẩn đoán mạng LAN, lọc card ảo & NSIS Firewall Rule',
        en: 'LAN Diagnostics, Virtual Adapter Filter & NSIS Firewall Rule',
      },
      summary: {
        vi: 'Tự động loại bỏ adapter WSL2/Hyper-V/Docker khi phát mDNS & sinh QR, phát hiện Wi-Fi Public/Firewall thiếu quyền kèm quy tắc NSIS tự đăng ký khi cài đặt.',
        en: 'Automatically filters WSL2/Hyper-V/Docker adapters during mDNS & QR generation, flags Public Wi-Fi/missing Firewall rules, and registers a private inbound rule in the NSIS installer.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'v14-lan-sync-hub',
        ctaLabel: {
          vi: 'Mở Sandbox LAN',
          en: 'Open LAN Sandbox',
        },
      },
    },
  ],
};
