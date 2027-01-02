# Ferro Board Mobile v1.0.0 — Flutter + Rust Core Specification & Implementation Plan

> **Workspace:** `D:\Project\Ferro Board\mobile` (kết nối trực tiếp tới `crates/ferro-core` đã tách sạch ở `v1.4.0`)  
> **Target Platforms:** Android (Phone & Tablet — ưu tiên dựng và kiểm thử đầu tiên) + iOS / iPadOS (kiến trúc sẵn sàng biên dịch chéo).  
> **Tech Stack:** **Flutter 3.x (Impeller 120fps)** + **Riverpod** + **Rust `ferro-core`** qua **`flutter_rust_bridge` v2** + **SQLite WAL cục bộ** + **LAN Hub-and-Spoke Sync** (`mDNS` + `rustls` SPKI Pinning + `WebSocket` + `HLC Op-Log`).

---

## 0. Đặc tả Thiết kế & Hệ thống Giao diện (Khớp 100% PC & Demo đã duyệt)

### 0.1. Bốn Tổ hợp Giao diện Chuẩn (Không Glow, Không Emoji, 1.5px Monochrome Icons)
1. **Liquid Glass — Dark (Mặc định):**
   - Nền chính: Forest-Pine trầm (`#0e2422 → #122c29 → #0d1e23`).
   - Bề mặt: Kính khói bán trong suốt (`rgba(18, 22, 31, 0.76)` cho panel/nav, `rgba(25, 30, 42, 0.72)` cho card) kết hợp viền mảnh `1px` (`rgba(255,255,255,0.09)`) và specular highlight nhẹ ở mép trên.
   - Chữ: `#edf1f7` (chính) / `#b4bece` (phụ) / `#7f8b9e` (mờ). Màu nhấn: Periwinkle `#8ea5dc`.
2. **Liquid Glass — Light:**
   - Nền Mist-Sage dịu (`#e7efec → #dde7e4`), bề mặt Frosted Alabaster (`rgba(255,255,255,0.78)`), viền `rgba(15,28,30,0.09)`, màu nhấn `#485e99`.
3. **M3 Expressive — Dark:**
   - Giữ nền Forest-Pine trầm nhưng bề mặt **mờ đục hoàn toàn (opaque matte tonal slate)**: Nav `#161a22`, Panel `#1e222d`, Card `#262b38`, không `BackdropFilter`, bo góc mềm (`16dp` / `12dp`).
4. **M3 Expressive — Light:**
   - Nền trung tính `#f2f4f7`, Nav `#e8edf4`, Panel `#ffffff`, Card `#f5f7fb`, tương phản cao.
5. **Typography, Màu Dự án & Kỷ luật Hiệu năng Blur (Chốt chặn #1):**
   - Font chữ: **Be Vietnam Pro** (UI) + **JetBrains Mono** (mã thẻ `FB-12`, đồng hồ Focus, log kỹ thuật) với `FontFeature.tabularFigures()`.
   - Màu dự án giữ nguyên bộ màu PC (`FB`: `#8b7cf6`, `WEB`: `#5ea8f5`, `HOME`: `#e0a943`, `JP`: `#e06c85`); nhãn ưu tiên dùng bảng màu trầm dịu (`Khẩn cấp`, `Cao`, `Trung bình`, `Thấp`).
   - Danh sách task dùng **Flat Hairline List** (ngăn cách bằng đường kẻ mảnh `0.5–1dp`, tuyệt đối không đóng hộp lồng hộp).
   - **Giới hạn `BackdropFilter` cho 120fps trên Android tầm trung:** Chỉ đặt `BackdropFilter` thật trên **các lớp điều khiển nổi** (Bottom Nav Bar, Top Bar, Bottom Sheet / Popover — tối đa 1–2 lớp blur cùng lúc). Các thẻ trong vùng cuộn (`Top 3`, `Kanban Card`, `Grouped List Panel`) dùng nền bán trong suốt (`0.72–0.82`) + viền `1px` + specular highlight, **không** bọc `BackdropFilter` từng thẻ.

### 0.2. Kiến trúc Responsive 3 Ngưỡng (`LayoutBuilder` / `MediaQuery`)
| Ngưỡng chiều rộng | Thiết bị mục tiêu | Điều hướng chính | Bố cục Home / Board / Docs | Overlay (Detail / Pet / QR) |
| :--- | :--- | :--- | :--- | :--- |
| **Compact (`< 600dp`)** | Điện thoại | Floating Bottom Nav (Glass) / Docked Bar (M3) + Pet FAB góc phải | Home 1 cột, Top 3 vuốt ngang, Kanban lọc từng cột qua chip | Bottom Sheet (có `SafeArea` & padding bàn phím) |
| **Medium (`600–839dp`)** | Tablet dọc / Foldable | Navigation Rail (`72dp`) bên trái, Pet neo đáy Rail | Home 1 cột thoáng, Top 3 lưới 3 cột đều nhau | Centered Dialog / Bottom Sheet |
| **Expanded (`≥ 840dp`)** | Tablet ngang | Full Sidebar (`224dp`) y hệt PC (Vault, Nav, Dự án, Pet Dock) | Home Bento 2 cột (`Main + Right 292dp` Focus/Lịch/Nhịp độ), Kanban 5 cột cuộn ngang, Docs Split View | Right Slide-over Panel (`340dp`) / Pet Popover góc dưới phải |

- **Chốt chặn #4 (IME & SafeArea):** Mọi Bottom Sheet / Dialog có ô nhập (*Quick Add*, *Pet Chat*) bắt buộc bọc `Padding(padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom))`. Toàn bộ màn hình tôn trọng `SafeArea` (tai thỏ, thanh gesture đáy).
- **Chốt chặn #6 (Chống crash khi xoay màn hình):** Lưu `selectedTaskId` trong Riverpod state thay vì chỉ đẩy route cục bộ, để khi xoay Tablet giữa `Medium` và `Expanded`, `TaskDetail` tự chuyển mượt giữa Bottom Sheet và Right Slide-over Panel mà không mất trạng thái.

---

## Stage 1 — Khởi tạo Flutter, `flutter_rust_bridge` v2 & Design System

### 1.1. Tích hợp `ferro-core` & Tối ưu Binary Mobile (Chốt chặn #5)
- Khởi tạo dự án Flutter tại `D:\Project\Ferro Board\mobile` và cấu hình `flutter_rust_bridge` v2 trỏ thẳng vào `crates/ferro-core::ffi_api`.
- Cấu hình build Rust cho Android (`aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android` cho emulator) và iOS (`aarch64-apple-ios`).
- **Tối ưu dung lượng APK & 120fps UI Isolate:**
  - Bật profile release gọn cho mobile (`lto = true`, `opt-level = "z"`, `strip = true`, `codegen-units = 1`) giữ `libferro_core.so` gọn ~3–5MB mỗi ABI.
  - Toàn bộ thao tác nặng (`sync_snapshot`, `apply_delta`, `query_tasks`, `compress_webp`) chạy bất đồng bộ trên **Rust worker thread pool** (`async` Future bên Dart), tuyệt đối không block UI Isolate.
- Triển khai `MobileSecretStore` (Android Keystore / iOS Keychain qua `flutter_secure_storage`) nối vào trait `SecretStore` của `ferro-core`.

### 1.2. Hệ thống Theme Tokens & Adaptive Shell
- Xây dựng `FerroThemeExtension` chứa đủ 4 bộ token (`glassDark`, `glassLight`, `m3Dark`, `m3Light`), song ngữ **VI / EN**, và bộ icon nét mảnh `1.5px` + `FerroPetAvatar` (SVG/CustomPainter đầu robot trắng ngà, mặt kính đen, mắt cyan chớp nhẹ).
- Dựng `AdaptiveAppShell` theo đúng 3 ngưỡng `Compact` / `Medium` / `Expanded` có sẵn trong `ferro-board-mobile-demo.html`.

---

## Stage 2 — LAN Sync Client, QR Pairing & mDNS (Chốt chặn #2)

### 2.1. Quét QR Ghép đôi & TLS SPKI Pinning
- Màn hình quét QR tối giản (`mobile_scanner`): đọc Pairing Token dùng 1 lần, `device_id` của PC Hub, danh sách IP ứng viên, và **TLS SPKI SHA-256 Fingerprint**.
- Ghim cứng `cert_fingerprint` vào `MobileSecretStore`, cho phép chọn **Vault được phép đồng bộ** (`Personal`, `Work / Dev`, `KADEN`…), nhận Device Token riêng, và chạy **Snapshot Bootstrap** kèm mốc `sync_seq` watermark.

### 2.2. Tự động dò PC Hub qua mDNS & Đồng bộ Offline → Online
- **Chốt chặn #2 (Quyền Multicast Android & Local Network iOS):**
  - Android: Xin `CHANGE_WIFI_MULTICAST_STATE` trong `AndroidManifest.xml` và viết Kotlin method channel xin `WifiManager.MulticastLock` chỉ trong lúc quét mDNS (tối đa 5–10 giây rồi thả ngay để tiết kiệm pin).
  - iOS: Khai báo đầy đủ `NSLocalNetworkUsageDescription` và `NSBonjourServices` (`_ferroboard._tcp`) trong `Info.plist`.
  - **Fallback thủ công:** Màn hình *Cài đặt LAN* có nút nhập IP:Port thủ công phòng trường hợp router chặn mDNS.
- **Vòng đời đồng bộ thông minh:**
  - Khi đang mở app trong Wi-Fi nhà: giữ WebSocket real-time (`< 30ms`) với PC Hub; hiển thị pill trạng thái `DESKTOP-LMT` (xanh) hoặc `HLC Op-Log: N chờ` (vàng) khi mất mạng.
  - Khi vừa mở app từ nền: tự chạy delta sync trong `100–300ms`.
  - Khi tắt màn hình: hỗ trợ `WorkManager` (Android) đồng bộ ngầm nhẹ khi đang cắm sạc + đúng Wi-Fi nhà.
  - **Lazy Blob Download:** Ảnh WebP chỉ tải qua HTTPS streaming khi người dùng mở thẻ có ảnh (kèm cache cục bộ theo `SHA-256`).

---

## Stage 3 — Các Màn hình Cốt lõi (Home, Kanban Board, Docs Hub & Task Detail)

### 3.1. Trang chủ (Home) & Vault Switcher
- **Vault Switcher Sheet/Dialog:** Chuyển nóng giữa các Vault đã đồng bộ, tự reset Riverpod state và nạp DB tương ứng.
- **Home View:** Lời chào theo giờ, thanh *Thêm nhanh công việc*, dải chip lọc theo Dự án (`Tất cả`, `FerroBoard App`, `Personal Website`, `Home Renovation`, `Learning Japanese`), banner quá hạn trầm gọn, **Top 3 Trọng tâm hôm nay** (có vạch màu dự án bên trái + nút `▶ Tập trung`), và danh sách phẳng **Hôm nay / Sắp tới** phân cách bằng hairline.
- Trên **Expanded (`≥ 840dp`)**: hiển thị thêm cột phải `292dp` gồm *Đồng hồ tập trung*, *Lịch trình hôm nay* và *Nhịp độ 7 ngày*.

### 3.2. Bảng Kanban (Board) & Tài liệu (Docs Hub)
- **Board View:** Trên `Compact` / `Medium` lọc từng cột qua chip (`Backlog`, `To Do`, `In Progress`, `Review`, `Done`) kèm nút chuyển cột nhanh; trên `Expanded` hiển thị đầy đủ 5 cột cuộn ngang.
- **Docs Hub:** Danh sách tài liệu `.md` (Split View trên `Expanded`), hiển thị YAML Frontmatter gọn, hỗ trợ đọc/sửa nhanh Markdown và render **chip Task sống `[[FB-12]]`** cập nhật trạng thái real-time (bấm vào chip mở thẳng `TaskDetail`).

### 3.3. Chi tiết Công việc (`TaskDetail`) thích ứng
- Điều khiển qua `selectedTaskId` trong Riverpod: mở dạng **Bottom Sheet** trên điện thoại và **Right Slide-over Panel (`340dp`)** trên Tablet ngang.
- Cho phép đổi Trạng thái, Độ ưu tiên, Custom Fields, xem ảnh WebP (Lazy Download) và bấm *Bắt đầu Tập trung*.

---

## Stage 4 — Pomodoro Focus Engine, Ferro Pet Chat & Tích hợp Hệ điều hành

### 4.1. Đồng hồ Pomodoro Chống Đóng Băng OS (Chốt chặn #3)
- **Tuyệt đối không đếm ngược bằng biến `seconds -= 1` trong RAM:** Lưu cứng mốc `started_at_utc` + `duration_secs` trong SQLite/state; mỗi khi mở lại màn hình tính `remaining = end_at - now()`.
- Đặt **Local Notification hẹn giờ** đúng thời điểm kết thúc phiên (và hỗ trợ Android Foreground Service notification gọn hiển thị thời gian còn lại) để chuông reo chuẩn xác ngay cả khi khóa máy.
- Đồng bộ trạng thái Focus 2 chiều với PC Hub qua LAN WebSocket.

### 4.2. Ferro Pet Chat 2 Chiều (LAN MCP Bridge + BYOK API)
- Mở dạng **Bottom Sheet** (Compact) hoặc **Popover góc dưới phải** (Expanded):
  - Hiển thị lời nhắn & câu hỏi xác nhận `ferro_pet_ask` từ **MCP Agent trên PC** (Antigravity / Claude Code / Codex) với các nút bấm duyệt nhanh (vd: *Duyệt → Review* đẩy `FB-12` sang Review và cập nhật đồng thời chip `[[FB-12]]`).
  - Hỗ trợ chat trực tiếp với AI qua **BYOK Cloud API** (Gemini / Claude / ChatGPT — API key lưu trong `MobileSecretStore`) khi đang ở ngoài mạng LAN.

### 4.3. Tiện ích Native Di động (Android ưu tiên)
- **Share Sheet (`receive_sharing_intent`):** Đang lướt web/ảnh bấm *Chia sẻ → Ferro Board* để tạo Task nhanh (tự nén WebP nếu là ảnh).
- **Home Screen Widget (`home_widget`):** Widget màn hình chính hiển thị *Top 3 Trọng tâm hôm nay* + nút `+` mở thẳng Quick Capture.

---

## Stage 5 — Kiểm thử Toàn diện & Đóng gói Bản Mobile v1.0.0

1. **Rust FFI & Sync Tests (`cargo test -p ferro-core`):** Xác nhận toàn bộ hàm `ffi_api` chạy xanh, không rò rỉ bộ nhớ, và biên dịch chéo thành công sang `aarch64-linux-android`.
2. **Flutter Unit, Widget & Responsive Tests (`flutter test`):**
   - Test chuyển đổi 4 chế độ giao diện (`glassDark`, `glassLight`, `m3Dark`, `m3Light`) và song ngữ VI/EN.
   - Test **Responsive Layout** tại đúng 3 kích thước (`390×812`, `768×1024`, `1080×760`) — xác nhận **0 lỗi `RenderFlex overflow`**, xoay màn hình khi đang mở `TaskDetail` không crash.
   - Test Pomodoro timestamp recovery (giả lập khóa màn hình 10 phút → tính đúng thời gian còn lại).
3. **Live LAN Sync E2E (Android Emulator / Thiết bị thật ↔ PC Hub v1.4.0):**
   - Quét QR ghép đôi PC Hub, tải Snapshot Bootstrap, tắt Wi-Fi sửa task + tạo task mới, bật lại Wi-Fi xác nhận đồng bộ delta `< 300ms` và khớp 100% với PC.
   - Gọi `ferro_pet_ask` từ PC → duyệt ngay trên điện thoại → xác nhận PC nhận phản hồi tức thì.
4. **Đóng gói:** Build `flutter build apk --release --split-per-abi` (kiểm tra dung lượng APK gọn) và chuẩn bị cấu hình build iOS (`flutter build ios --no-codesign`).