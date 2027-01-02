# Ferro Board v1.4.0 — LAN Sync Hub & Cross-Platform Core Implementation Plan

> **Workspace:** `D:\Project\Ferro Board`
>
> **Target Version:** `1.4.0` (nâng cấp từ `1.3.0`, Bước 1 mở đường trực tiếp cho **Ferro Board Mobile — Flutter + Rust Core**)
>
> **Trọng tâm:** **(1) Tách sạch `ferro-core` độc lập nền tảng** (sẵn sàng cho `flutter_rust_bridge` Android/iOS), **(2) Động cơ Đồng bộ HLC Op-Log, Snapshot Bootstrap & Field-Level LWW** (không bao giờ corrupt SQLite, chống Zombie Task & Echo Loop), **(3) LAN Sync Hub (HTTPS + WebSocket + TLS Pinning + mDNS lọc card ảo)**, **(4) Giao diện Ghép đôi QR & Quản lý Thiết bị trong Settings 2 cột**, và **(5) Đồng bộ Ảnh WebP/Docs Chọn lọc theo Multi-Vaults + Kiểm thử Đa Thiết Bị**.

---

## 0. Nguyên tắc An toàn, Kiến trúc & Coding Hygiene (Bắt buộc cho mọi Stage)

1. **Đồng bộ phiên bản `1.4.0`:** Cập nhật đồng bộ tại `package.json`, `src-tauri/tauri.conf.json`, và `src-tauri/Cargo.toml` (cùng toàn bộ workspace crates).
2. **Bảo toàn 100% `OpenBoard.sqlite` & Export v17:**
   - Tuyệt đối không `ALTER TABLE` phá vỡ 20 bảng lõi.
   - Toàn bộ dữ liệu đồng bộ lưu ở các bảng phụ `ferro_*` (`CREATE TABLE IF NOT EXISTS` + composite indexes):
     - `ferro_sync_oplog (sync_seq, op_id, device_id, hlc_ts, entity_type, entity_id, field_name, value_json, deleted, applied_at)`
     - `ferro_sync_field_clocks (entity_type, entity_id, field_name, last_hlc_ts, last_device_id)`
     - `ferro_sync_devices (device_id, device_name, device_type, token_hash, allowed_vaults_json, last_seen_at, last_sync_hlc, revoked)`
     - `ferro_sync_cursors (device_id, vault_id, last_pulled_hlc, last_pushed_hlc, updated_at)`
     - `ferro_sync_doc_hashes (doc_id, base_sha256, last_hlc_ts, updated_at)`
   - Khóa riêng TLS của PC Hub lưu bền vững trong **OS `keyring`** (Windows Credential Manager), chứng chỉ công khai lưu tại AppData; mọi Pairing Token, Device Bearer Token và Private Key bắt buộc **redacted 100%** khỏi `app-runtime.log`.
3. **Tận dụng skill `ponytail` có kiểm soát:**
   - Kích hoạt 4 skill: **`material-expressive-skill`**, **`apple-design`**, **`agent-desktop`**, và **`ponytail`**.
   - Dùng `ponytail` để giữ các module mới (`HlcClock`, `OpLogEngine`, `LanSyncServer`, `MdnsBroadcaster`, `QrPairing`, `ffi_api`) gọn gàng, sạch boilerplate; **không** tự ý refactor lan sang các module v1.0–v1.3 đang ổn định.
4. **Chuẩn Windows 10/11, React 19 & Song ngữ:**
   - Đầy đủ **4 tổ hợp giao diện** (`Liquid Glass` / `M3 Expressive` × `Dark` / `Light`), **song ngữ `vi` / `en`**, gắn `data-tour-id` cho Changelog Demo `v1_4.ts`.
   - Selector Zustand v5 trả primitive hoặc bọc `useShallow`; chỉ animate thuộc tính GPU (`transform`, `opacity`, `clip-path`).
5. **Triển khai cuốn chiếu:** Chạy xanh `cargo tree -p ferro-core` (kiểm tra sạch dependency), `cargo test --workspace`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run test`, và `npm --prefix frontend run build` sau mỗi Stage.

---

## Stage 1 — Tách sạch `ferro-core` Độc lập Nền tảng (Chuẩn bị cho Flutter + Rust Core)

### 1.1. Rà soát & Tách Phụ thuộc Windows / OpenSSL khỏi `crates/ferro-core`
- Đảm bảo crate `crates/ferro-core` là **100% pure cross-platform Rust**: dùng `rusqlite` (`bundled`), `rustls`, `serde`, `uuid`, `sha2`; **0% phụ thuộc vào** `tauri`, `windows-*`, `winapi`, `webview2`, `openssl`, `ferro-mcp`, `git2` native SSL, hoặc `notify` desktop.
- Chuyển mọi logic đặc thù Desktop/Windows (Focus Assist, `GetForegroundWindow`, Drop Shelf, `WindowCoordinator`, Git CLI runner, Safe CLI Hooks, Desktop `keyring`) sang `crates/ferro-desktop` / `src-tauri`.
- Chuẩn hóa các trait nền tảng (Platform Ports) trong `ferro-core`:
  - `SecretStore` (Windows dùng `keyring`, Mobile ở Bước 2 cắm Android Keystore / iOS Keychain).
  - `BlobStorage` (đọc/ghi ảnh WebP và file `.md` trong `VaultContext`).

### 1.2. Tầng Facade `ferro-core::ffi_api` thân thiện với `flutter_rust_bridge`
- Tạo module `ferro_core::ffi_api` với các DTO phẳng (`serde::Serialize + Deserialize`), error enum tường minh, không dùng lifetime phức tạp, không dính `tauri::State` hay trait object qua ranh giới FFI — để Bước 2 chạy `flutter_rust_bridge_codegen` sinh thẳng Dart bindings cho Android & iOS.
- Khóa cổng kiểm tra: `cargo tree -p ferro-core` xác nhận **0 phụ thuộc** `tauri`, `windows-*`, `openssl`, và `cargo check -p ferro-core` chạy xanh độc lập.

---

## Stage 2 — Động cơ Đồng bộ HLC Op-Log, Snapshot Bootstrap & Field-Level LWW (`ferro-core/src/sync_v2/`)

### 2.1. Hybrid Logical Clock Chống Lệch Giờ (`hlc.rs`)
- Cài đặt **HLC** (`physical_ms: u64`, `logical_counter: u16`, `device_id: String`) đảm bảo tăng đơn điệu nghiêm ngặt.
- **Chặn ngưỡng lệch đồng hồ (`max_clock_drift <= 5 phút`):** Nếu thiết bị gửi lên HLC chạy nhanh hơn giờ Hub quá 5 phút, kẹp theo giờ Hub + tăng `logical_counter` (hoặc từ chối gói tin bất thường) để không đầu độc mốc thời gian của toàn mạng.
- So sánh xung đột theo bộ 3 tất định **`(physical_ms, logical_counter, device_id)`** đảm bảo mọi thiết bị hội tụ về **cùng 1 kết quả duy nhất (Deterministic Convergence)**.

### 2.2. Per-Device Op-Log, Tombstone Ops & Chống Echo Loop (`oplog.rs`)
- Mọi thao tác tạo/sửa/xóa trên Task, Project, Lane, Custom Field, Schedule (Gantt) và Docs Metadata ghi vào `ferro_sync_oplog`.
- **Tombstone Ops (Chống "Task xác sống"):** Xóa bản ghi bắt buộc phát `Delete` Tombstone Op (`deleted = 1`) thay vì xóa cứng mất dấu; chỉ dọn rác (compaction) sau cửa sổ an toàn (90 ngày hoặc khi tất cả thiết bị đang hoạt động đã vượt qua cursor đó).
- **Field-Level LWW & `SyncOrigin::Remote` (Chống Echo Loop):**
  - Khi nhận batch Op-Log từ mạng, so sánh `op.hlc_ts` với `ferro_sync_field_clocks.last_hlc_ts` của `(entity_type, entity_id, field_name)` và áp dụng trong **1 SQLite Transaction**.
  - Mọi thao tác nạp từ mạng chạy dưới cờ **`SyncOrigin::Remote`**: giữ nguyên `(hlc, origin_device_id)` trong relay log của Hub, **không** đóng dấu HLC mới gây vòng lặp vọng âm, và **chặn** kích hoạt Local Automations / Git Hooks / Toast spam.

### 2.3. Snapshot Bootstrap cho Vault Cũ + Đồng bộ Ảnh WebP & Markdown Docs
- **Snapshot Bootstrap + Watermark Handoff:** Với các Vault đã có sẵn dữ liệu từ v1.0–v1.3 (chưa có lịch sử Op-Log) hoặc thiết bị offline quá lâu vượt cửa sổ compaction, thiết bị mới tải **Vault Snapshot** dạng chunked HTTPS kèm mốc `sync_seq` watermark hiện tại của Hub, sau đó mới chuyển sang đồng bộ delta Op-Log từ mốc đó.
- **Lazy Blobs (`SHA-256`):** Tách hoàn toàn dữ liệu nhị phân ảnh WebP ra khỏi Op-Log; truyền qua HTTPS streaming để Mobile bật được **Lazy Download** (chỉ tải ảnh khi bấm mở thẻ).
- **Markdown Docs Conflict Copy:** Lưu `base_sha256` của từng file `.md`. Nếu 2 máy cùng sửa sâu 1 file `.md` lúc offline làm lệch `base_sha256`, tự động giữ bản gốc và tạo bản **`<tên-file> (Conflict - <Tên thiết bị> <Ngày>).md`** (bảo toàn nguyên vẹn YAML Frontmatter + bọc `ReloadGuard` chống vòng lặp watcher) — tuyệt đối không ghi đè mất chữ.

---

## Stage 3 — LAN Sync Hub Server (HTTPS + WebSocket + TLS Pinning + mDNS)

### 3.1. Persistent Self-Signed TLS & SPKI/DER Fingerprint Pinning (`tls.rs`)
- Khi bật LAN Sync lần đầu trên PC, sinh chứng chỉ X.509 dài hạn (dùng `rcgen`), lưu **bền vững** cert tại AppData và private key trong OS `keyring` (để khởi động lại máy không bắt điện thoại quét lại QR).
- Mọi kết nối từ Điện thoại/Tablet chạy qua **HTTPS / WSS (`rustls`)** và xác thực bằng **SPKI/DER SHA-256 Fingerprint Pinning** (thay vì kiểm tra IP/hostname) nên sống sót hoàn toàn khi router đổi IP qua DHCP.

### 3.2. Local Hub Server, Device–Vault ACL & Vault Pool Resolver (`server.rs`)
- Lắng nghe qua `axum` + `rustls` (chạy ẩn mượt khi app nằm dưới **System Tray**).
- **Device–Vault ACL & Pool Resolver Độc lập với UI:**
  - Mọi request HTTP/WS bắt buộc xác thực `(device_token_hash, vault_id)` khớp với `allowed_vaults_json` của thiết bị đó (`403 Forbidden` nếu trái phép).
  - Hub truy cập SQLite thông qua **Vault Pool Resolver độc lập với UI** (`WAL`, `busy_timeout = 5000ms`) theo đúng `vault_id` yêu cầu — kể cả khi PC đang mở Vault khác. **TUYỆT ĐỐI KHÔNG** giữ `RwLock` vượt qua điểm `.await`; chỉ bắn `ferro:state-changed` lên UI nếu `vault_id` đó đang được mở trên màn hình.
- **Tách 2 Kênh Truyền Tải:**
  - `POST /api/v1/pair/complete` — Xác thực **Pairing Token 1 lần (single-use, TTL 60–120s)**, cấp Device Token riêng (lưu dạng hash trên Hub) và trả danh sách Vault được phép.
  - `GET /api/v1/sync/snapshot/:vault_id` — Tải chunked Snapshot + `sync_seq` watermark cho lần ghép đôi đầu tiên.
  - `POST /api/v1/sync/delta` — Trao đổi 2 chiều Push/Pull batch Op-Log theo `vault_id` và `since_hlc`.
  - `GET/PUT /api/v1/blobs/:vault_id/:sha256` — Streaming ảnh WebP có xác thực SHA-256 (cấm đẩy binary qua WebSocket).
  - `WS /api/v1/sync/live` — Kênh WebSocket real-time (`< 30ms`, payload `< 64KB`) cho Op-Log delta & Hub Forwarding giữa nhiều thiết bị (PC ↔ Phone ↔ Tablet).

### 3.3. mDNS Lọc Card Mạng Ảo (`mdns-sd`) & Chẩn đoán Firewall
- Phát sóng `_ferroboard._tcp.local.` kèm TXT records tối giản (`device_id`, `protocol_v=1`, `port`, `fp_short`).
- **Lọc bỏ Adapter ảo Windows:** Khi phát mDNS và sinh danh sách IP ứng viên trong QR, ưu tiên card Wi-Fi/Ethernet LAN thật (`RFC1918`), **loại bỏ loopback và adapter ảo** (WSL2, Hyper-V `vEthernet`, Docker, VPN trừ khi người dùng chủ động chọn).
- Đăng ký sẵn ngoại lệ Windows Firewall trong bộ cài NSIS và hiển thị cảnh báo rõ nếu Wi-Fi đang đặt *Public Profile* hoặc bật *AP Isolation*.

---

## Stage 4 — Giao diện Ghép đôi QR & Quản lý Thiết bị (Settings 2 Cột)

### 4.1. Mục `Đồng bộ LAN & Thiết bị` trong Settings 2 Cột (`LanSyncSettings.tsx`)
- Tích hợp vào nhóm **Dữ liệu & Hệ thống** trong Settings 2 cột (đồng bộ 4 theme Liquid Glass / M3 Expressive × Light / Dark và song ngữ VI/EN):
  - **Công tắc bật/tắt LAN Sync Hub** + huy hiệu trạng thái (*Đang phát sóng trên Wi-Fi: `<IP thật>:<Port>`* / *Đang tắt*).
  - **Modal `+ Kết nối thiết bị mới (Hiện mã QR)`:**
    - Chọn các **Vault được phép đồng bộ** xuống thiết bị mới (tích chọn từng Vault trong Multi-Vaults).
    - Sinh mã **QR Pairing** sắc nét kèm đồng hồ đếm ngược **60 giây** (nút *Tạo mã mới* khi hết giờ) và hướng dẫn 3 bước cho Điện thoại/Tablet.
  - **Danh sách Thiết bị đã ghép đôi:** Hiển thị icon (*Phone / Tablet / PC*), tên thiết bị, trạng thái (*Online real-time* / *Lần sync cuối*), danh sách Vault đang cấp quyền (cho phép bật/tắt lại từng Vault), và nút **Thu hồi quyền (Revoke)** ngắt WebSocket ngay lập tức.
  - **Bảng Chẩn đoán Kết nối LAN (LAN Diagnostics):** Hiển thị danh sách IP LAN thật (đã lọc WSL/Hyper-V), trạng thái mDNS, TLS Fingerprint, cổng mạng và hướng dẫn xử lý nhanh khi bị Firewall/Public Wi-Fi chặn.

### 4.2. Chỉ báo Đồng bộ Tinh tế trên Top Bar
- Hiển thị chấm/icon đồng bộ xoay nhẹ trên Top Bar khi có thiết bị đang kết nối hoặc vừa đẩy delta lúc về mạng (bấm vào xem tóm tắt nhanh).

---

## Stage 5 — Interactive Changelog `v1_4.ts`, Kiểm thử Đa Thiết Bị & `agent-desktop` Audit

### 5.1. Interactive Changelog `v1_4.ts` (Ephemeral RAM Sandbox Demo)
- Bổ sung mốc **`v1.4.0 — LAN Sync Hub`** vào `TourRegistry` (VI/EN) với kịch bản Demo hướng dẫn mở mục *Đồng bộ LAN & Thiết bị*, mô phỏng quét QR và xem 3 thiết bị PC–Phone–Tablet tự khớp dữ liệu sau khi offline.

### 5.2. Bộ Kiểm thử Đồng bộ Tự động (`cargo test --workspace`)
- **Cross-Platform Purity Check:** `cargo tree -p ferro-core` xác nhận 0 phụ thuộc `tauri`, `windows-*`, `openssl`; `cargo check -p ferro-core` chạy xanh độc lập.
- **HLC, Tombstone & Echo Guard Tests:** Test `max_clock_drift <= 5 phút`, tie-break tất định `(physical_ms, logical_counter, device_id)`, Field-Level LWW (PC đổi tiêu đề + Phone tick Done → giữ cả 2), Tombstone không hồi sinh task, và `SyncOrigin::Remote` chặn Echo Loop & Automation spam.
- **3-Device Hub-and-Spoke Offline→Online Integration Test:** Dựng thật 1 PC Hub + 2 Mock Client (Phone & Tablet chạy `ferro-core` với DB SQLite riêng):
  - Test QR Pairing (token hết hạn / tái sử dụng bị từ chối) và Device–Vault ACL (`403 Forbidden` khi truy cập Vault không được cấp).
  - Test **Snapshot Bootstrap** trên Vault có sẵn dữ liệu cũ + ảnh WebP SHA-256.
  - Ngắt mạng cả Phone & Tablet → sửa dữ liệu đồng thời trên cả 3 máy (sửa khác field, xóa task, sửa cùng 1 file `.md`) → nối lại lần lượt Phone rồi Tablet vào Hub → assert cả 3 DB hội tụ 100% giống nhau, có đủ Conflict Copy cho file `.md`, và tải đúng Blob SHA-256.
- **Revoke Device Test:** Thu hồi quyền 1 thiết bị từ Hub → WebSocket đang mở bị ngắt ngay lập tức và request tiếp theo trả `401 Unauthorized`.

### 5.3. Kiểm thử E2E & Visual Audit bằng `agent-desktop`
- Build release (`npx --yes @tauri-apps/cli@2 build --no-bundle`, xác nhận `ferro-mcp.exe` không regression) và chạy trên DB test cô lập (`test-artifacts/test-data/`).
- Kết nối 1 Mock Client thật vào LAN Hub đang chạy, đẩy 1 Task mới từ "điện thoại giả lập" lên PC và xác nhận Task hiện real-time `< 50ms` trên UI Ferro Board.
- Chụp đủ 6 ảnh bằng chứng vào `test-artifacts/screenshots/v1.4.0/`:
  1. `01_lan_sync_settings_qr.png` (Settings 2 cột → Đồng bộ LAN & Thiết bị + mã QR ghép đôi, chọn Vault & bộ đếm TTL).
  2. `02_paired_devices_and_acl.png` (Danh sách thiết bị Phone/Tablet đã ghép đôi, Vault được cấp & nút Thu hồi).
  3. `03_lan_diagnostics_panel.png` (Bảng chẩn đoán mạng LAN hiển thị IP thật đã lọc adapter ảo, TLS/mDNS/Firewall).
  4. `04_realtime_sync_update.png` (Task mới đẩy từ Mock Mobile Client hiển thị tức thì trên PC kèm chỉ báo Sync).
  5. `05_changelog_v14_sandbox_demo.png` (Cửa sổ Changelog v1.4.0 chạy thử Sandbox Demo đồng bộ LAN).
  6. `06_themes_vi_en_win_parity.png` (Kiểm tra chuẩn 4 chế độ Liquid Glass / M3 Expressive × Sáng / Tối & song ngữ VI/EN).
- Xác nhận `app-runtime.log` sạch (0 panic, 0 lỗi IPC, 0 lộ token/private key), đóng sạch server/mDNS/process khi Quit, dọn `test-artifacts/` và đóng gói bản `v1.4.0`.