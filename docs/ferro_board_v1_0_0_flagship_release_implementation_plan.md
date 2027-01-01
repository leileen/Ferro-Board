# Ferro Board v1.0.0 — Flagship Release Implementation Plan

> **Workspace:** `D:\Project\Ferro Board`
>
> **Target Version:** `1.0.0` (Cột mốc phát hành chính thức từ chuỗi `0.1.x`)
>
> **Trọng tâm:** **(1) Tương thích & Thẩm mỹ Đỉnh cao trên Windows 10/11 (Native Parity)**, **(2) Thiết kế lại Settings 2 cột (Master–Detail)**, **(3) Độ tin cậy Dữ liệu 1.0 (Auto-Backup WAL-Safe, Diagnostics & Migration)**, **(4) Mảnh ghép Thực chiến Hàng ngày (Bulk Actions, Templates, `Ctrl+V` WebP/Wikilinks, Windows Toast)**, và **(5) Release Hardening (Onboarding 30s, Auto-Updater Ed25519, Stress Test 2.000+ tasks)**.

---

## 0. Nguyên tắc An toàn & Guardrails (Bắt buộc cho mọi Stage)

1. **Đồng bộ phiên bản `1.0.0`:** Cập nhật đồng bộ tại `package.json`, `src-tauri/tauri.conf.json`, và `src-tauri/Cargo.toml`.
2. **Bảo toàn 100% `OpenBoard.sqlite` & Export v17:**
   - Tuyệt đối không `ALTER TABLE` phá vỡ 20 bảng lõi.
   - Dữ liệu mở rộng mới (**Templates**, **Backup metadata**, **Notification Inbox**, **Custom Global Hotkeys**, **Sample data IDs**) lưu ở bảng phụ `ferro_*` (`CREATE TABLE IF NOT EXISTS`) hoặc file JSON riêng trong `app_data_dir`.
   - Được phép thêm composite indexes (`CREATE INDEX IF NOT EXISTS`) để tăng tốc truy vấn cho Stress Test 2.000+ tasks mà không thay đổi cấu trúc bảng gốc.
3. **An toàn React 19 + Zustand v5 & WebView2 GPU:**
   - Selector Zustand chỉ trả về primitive hoặc bọc `useShallow`; tách nhánh render thường xuyên bằng `React.memo`.
   - Chỉ animate `transform`, `opacity`, `clip-path`, `stroke-dashoffset`. Mọi modal/drawer Liquid Glass luôn render qua **Portal**. Tôn trọng `prefers-reduced-motion: reduce`.
4. **Dual Design System & Song ngữ 100%:** Toàn bộ màn hình mới và màn hình thiết kế lại phải đạt chuẩn trên cả **4 tổ hợp** (`Liquid Glass` / `M3 Expressive` × `Dark` / `Light`) và đầy đủ bản dịch **Tiếng Việt (`vi`) / English (`en`)**.
5. **Triển khai cuốn chiếu an toàn:** Sau mỗi Stage bắt buộc chạy xanh `cargo test --workspace`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run test`, và `npm --prefix frontend run build` trước khi sang Stage tiếp theo.

---

## Stage 1 — Tương thích & Thẩm mỹ Đỉnh cao trên Windows 10 (Native Parity)

### 1.1. Nhận diện OS Build Chuẩn & Graceful Fallback Win32 (`src-tauri/src/platform.rs`)
- Lấy Windows Build Number chuẩn qua **`RtlGetVersion`** (từ `ntdll`) hoặc Registry `CurrentBuildNumber` (**tuyệt đối không** dùng `GetVersionExW` dễ trả về version giả `6.2`). Phân loại `build < 22000` là `win10`, `build >= 22000` là `win11`.
- Expose Tauri command `get_os_platform_info()` trả về `{ os: "win10" | "win11", build: u32, scaleFactor: f64 }` và gắn attribute `data-os="win10"` / `data-os="win11"` lên `<html>` ngay lúc khởi động.
- **Chống crash API Win 11:** Rà soát toàn bộ codebase Rust; mọi lệnh gọi Win32/DWM chỉ có trên Windows 11 Build 22000+ (`DWMWA_WINDOW_CORNER_PREFERENCE`, Mica / Mica Alt / Acrylic hệ thống) tuyệt đối không `.unwrap()`, luôn bọc `let _ = ...` và fallback mượt về nền CSS WebView2.

### 1.2. Khung cửa sổ chính (`main`) sắc nét & Aero Snap chuẩn trên Windows 10
- Với `[data-os="win10"]`:
  - Giữ style Win32 (`WS_THICKFRAME`, `WS_MAXIMIZEBOX`) và xử lý `WM_NCCALCSIZE` sạch để bảo toàn **Aero Snap** (kéo chạm mép chia đôi màn hình, `Win + ←/→/↑/↓`) và đảm bảo khi Maximize cửa sổ **không bị tràn đè lên thanh Taskbar**.
  - Thêm **viền hairline 1px thích ứng Sáng/Tối** quanh khung cửa sổ `main` (đổi độ đậm nhẹ theo trạng thái `focused` / `unfocused`), và **tự động ẩn viền 1px khi `window.isMaximized() === true`** để không bị cắt mép.
  - Tinh chỉnh lớp nền mesh gradient + `backdrop-filter` để **Liquid Glass** và **M3 Expressive** trên Win 10 đạt chiều sâu tương đương Win 11.
- **Chống nháy nền trắng (White Flash):** Đặt `DefaultBackgroundColor` của WebView2 khớp màu nền theme (hoặc trong suốt hoàn toàn với cửa sổ phụ) trước khi gọi `window.show()` sau frame đầu tiên.

### 1.3. Sạch tuyệt đối cửa sổ phụ & Bộ cài WebView2
- Khóa cứng `shadow: false` (kèm `transparent: true`, `decorations: false`) **chỉ cho cửa sổ phụ trong suốt** (`widget`, `quick-capture`) để diệt sạch viền xám / khung bóng vuông DWM trên Windows 10; dựng đổ bóng bằng CSS `filter: drop-shadow(...)` kèm padding chừa biên an toàn để không bị cắt bóng.
- Rà soát `tauri.conf.json` giữ chuẩn `webviewInstallMode: { type: "downloadBootstrapper" }` cho bộ cài NSIS để máy Windows 10 sạch tự tải WebView2 Evergreen Runtime mượt mà.

---

## Stage 2 — Thiết kế lại Settings 2 Cột (Master–Detail)

### 2.1. Bố cục 2 Cột Chuẩn Flagship (`frontend/src/features/settings/SettingsView.tsx`)
- **Cột trái — Thanh điều hướng cố định (`240px`):**
  - **Settings Search Index Registry (`Tìm cài đặt...`):** Lọc tức thì (hỗ trợ tiếng Việt không dấu + tiếng Anh, vd: `"codex"`, `"passphrase"`, `"phim tat"`, `"win10"`, `"sao luu"`) trên cả tên mục lẫn từ khóa từng dòng điều khiển bên trong; click kết quả tự cuộn tới đúng hàng cài đặt bên cột phải và highlight nhẹ `1.5s`.
  - **4 nhóm danh mục rõ ràng:**
    1. *Không gian & Giao diện:* Chung & Ngôn ngữ · Giao diện · Phím tắt · Tập trung & Thông báo.
    2. *Năng suất & Tiện ích:* Tự động hóa · Mẫu (Templates) · Cửa sổ phụ.
    3. *AI & Kết nối:* CLI & MCP Hub · Local AI.
    4. *Dữ liệu & Hệ thống:* Đồng bộ (Zero-Server Sync) · Dữ liệu & Sao lưu · Cập nhật & Thông tin.
  - Hỗ trợ điều hướng bàn phím `↑` / `↓` mượt mà.
- **Cột phải — Vùng thao tác tập trung (`flex: 1`, `max-width: 760px`):**
  - **Sticky Header** ghim tiêu đề + mô tả ngắn của mục đang chọn khi cuộn.
  - **Grouped Setting Cards:** Gom các tùy chọn liên quan vào 1 đảo kính / M3 card liền mạch ngăn cách bằng đường hairline (bỏ hoàn toàn box-in-box). Quy tắc 1 trục quét: Trái = Tên + mô tả 1 dòng, Phải = Control.
  - **Tách bạch Auto-Save vs Validate & Apply:**
    - *Instant Auto-Save:* Toggle, Segmented Pill, Accent Color, Dropdown, Ngôn ngữ.
    - *Explicit Validate & Apply:* Các trường nhạy cảm (**Ollama URL**, **Sync folder path**, **DB path**, **E2E Passphrase**) có nút xác nhận để tránh lỗi đang gõ dở.
    - Mọi thay đổi xong đều phát `ferro:settings-changed` để `widget` và `quick-capture` cập nhật theme/ngôn ngữ tức thì.
  - **Visual Cards:** Thẻ xem trước trực quan cho mục *Giao diện*, danh sách 1-Click cho *CLI & MCP Hub*, và thanh dung lượng + Danger Zone tách biệt cho *Dữ liệu & Sao lưu*.
- **Responsive bằng CSS Container Query:** Dùng `@container (max-width: 760px)` trên khung Settings để khi thu hẹp cửa sổ hoặc mở trong Split View, cột trái tự chuyển thành thanh chọn gọn phía trên mà không làm vỡ cột phải.

### 2.2. Ghi phím tắt toàn cục an toàn (`Settings -> Phím tắt`)
- Khi ô ghi phím tắt toàn cục (*Quick Capture*, *Toggle Widget*) đang focus, bắt buộc **tạm `unregister` Global Hotkey** để tránh cửa sổ phụ bật lên đè mất ô nhập.
- Chặn các tổ hợp phím hệ thống nguy hiểm (`Alt+F4`, `Ctrl+C`, `Ctrl+V`, `Win+L`), cảnh báo nếu trùng phím tắt, và khôi phục lại phím cũ nếu người dùng bấm Hủy.

---

## Stage 3 — Độ tin cậy Dữ liệu 1.0 (Auto-Backup WAL-Safe, Diagnostics & Migration)

### 3.1. Auto-Backup Xoay vòng & Khôi phục 7 bước nguyên tử (`src-tauri/src/backup.rs`)
- Dùng lệnh chuẩn **`VACUUM INTO`** của SQLite để tạo bản sao lưu nhất quán, không khóa thao tác đọc/ghi.
- Tự động sao lưu 1 lần/ngày (khi mở app) và ngay trước các thao tác lớn (Import, Sync lần đầu, Auto-Update); giữ tối đa **10–14 bản gần nhất** tại `app_data_dir/backups/` kèm metadata (`timestamp`, `size_bytes`, `project_count`, `task_count`, `reason`).
- Phân biệt rõ trên UI: *Auto-Backup hàng ngày (Chỉ cơ sở dữ liệu)* vs *Xuất gói đầy đủ (Full Bundle: DB + Attachments)*.
- **Quy trình Khôi phục 1-click an toàn tuyệt đối (chống WAL Corruption):**
  1. Chạy `PRAGMA integrity_check` lên **file backup nguồn** — nếu lỗi thì hủy ngay.
  2. Tạm dừng Zero-Server Sync, File Watcher và Automations.
  3. Tạo bản sao lưu dự phòng `pre-restore-<timestamp>.sqlite` của DB hiện tại.
  4. Đóng sạch toàn bộ connection pool SQLite trong Rust.
  5. Xóa sạch file `.sqlite-wal` và `.sqlite-shm` cũ, sau đó thay thế `OpenBoard.sqlite` theo cơ chế nguyên tử.
  6. Mở lại pool DB, xóa sạch Undo Stack trong RAM.
  7. Phát `ferro:state-changed` làm mới toàn bộ cửa sổ (`main`, `widget`, `quick-capture`).

### 3.2. Trung tâm Sức khỏe Dữ liệu (Storage & Diagnostics)
- Tích hợp vào `Settings -> Dữ liệu & Sao lưu`:
  - Biểu đồ thanh dung lượng của `OpenBoard.sqlite`, `attachments/`, và `backups/`.
  - Nút **Kiểm tra toàn vẹn (`PRAGMA integrity_check`)** và **Tối ưu cơ sở dữ liệu (`VACUUM`)**.
  - Nút **Dọn file đính kèm mồ côi (Orphan Cleanup):** Bắt buộc quét chéo đủ **4 nguồn tham chiếu** trước khi xóa file vật lý: bảng `attachments`, chuỗi Markdown trong mô tả Task, `ferro_templates`, và các Task đang chờ trong hàng đợi Undo soft-delete.

### 3.3. Nhập & Xuất Dữ liệu (Easy Migration — `src-tauri/src/migration.rs`)
- **Import Wizard mở rộng:**
  - Nhập từ **Trello JSON** (Lists → Lanes, Cards → Tasks, Checklists → Subtasks, Labels → Labels).
  - Nhập từ **CSV chuẩn** (Notion, Todoist, Jira, Linear): tự xử lý **UTF-8 BOM**, dấu phân cách `,` hoặc `;`, và định dạng ngày `DD/MM/YYYY` / ISO.
  - Bắt buộc có bước **Dry-Run Preview** (số lượng cột/thẻ sẽ nhập + cảnh báo dòng lỗi), bọc toàn bộ trong **1 SQLite Transaction** (rollback sạch nếu lỗi), và bật cờ `is_importing = true` để **chặn Local Automations / Sync / Notification spam**.
- **Export Báo cáo Dự án:** Xuất dự án hiện tại ra **Markdown** hoặc **HTML/Print-to-PDF** sạch đẹp (kèm bảng tiến độ, danh sách task theo cột và tổng giờ focus).

---

## Stage 4 — Mảnh ghép Thực chiến Hàng ngày

### 4.1. Multi-Select & Thanh Thao tác Hàng loạt (Bulk Action Pill)
- Hỗ trợ `Ctrl+Click`, `Shift+Click`, `Esc` bỏ chọn trên cả **Board** lẫn **List**; kéo khung chọn (marquee) chỉ kích hoạt khi `pointerdown` bắt đầu trên **vùng nền trống** (không xung đột với kéo thả thẻ của Root Drag Coordinator).
- Khóa phím `Ctrl+A` khi con trỏ nằm trong `<input>`, `<textarea>`, thanh Search hoặc `.cm-editor`.
- Khi chọn $\ge 2$ thẻ, trồi lên thanh **Bulk Action Pill** ở đáy màn hình (*Đổi cột, Đổi Priority, Dời hạn, Gán Cycle, Xóa*); mọi hành động hàng loạt gom thành **1 bước Undo duy nhất** trong `useUndoStore` (có CAS Guard + cờ `is_undo_redo`) và gộp thông báo.

### 4.2. Templates (Mẫu Công việc & Mẫu Dự án)
- Lưu tại `app_data_dir/templates.json` (hoặc bảng `ferro_templates`).
- **Task Templates:** Lưu tiêu đề, Markdown, Subtasks, Priority, Labels (sẵn 3 mẫu: *Bug Report*, *Feature Spec*, *Release Checklist*). Chọn nhanh từ `+ New Task` hoặc `Ctrl+K`.
- **Project Templates:** Lưu cấu trúc cột (Lanes), nhãn mặc định và Automation Rules để tạo dự án mới bằng 1 click.

### 4.3. Ghi chú Thông minh: Dán ảnh `Ctrl+V` WebP & Wikilinks `[[CODE]]`
- **Dán ảnh `Ctrl+V` trong Task Detail:**
  - Đọc clipboard và nén sang **WebP** trên **Rust worker thread** (`tokio::task::spawn_blocking`, không chặn UI), giới hạn cạnh tối đa `2560px` và đầu vào `20MB`, hash **SHA-256** chống lưu trùng ảnh, gắn **`ReloadGuard`**, click ảnh mở **Lightbox**.
  - Khi mở thẻ trên thiết bị Sync khác chưa có file ảnh cục bộ, hiển thị **placeholder gọn gàng** (*"Ảnh lưu cục bộ trên thiết bị gốc"*) thay vì khung ảnh vỡ.
- **Wikilinks `[[FB-15]]` & Backlinks:**
  - Gõ `[[` mở menu gợi ý thẻ nhanh; hover lên link hiện thẻ preview nhỏ (**cấm đệ quy hover** bên trong khung preview); xử lý an toàn link gãy (chip mờ/gạch ngang nếu thẻ đích bị xóa).
  - Cuối `TaskDetailPanel` hiển thị mục **Liên kết tới thẻ này (Backlinks)**.

### 4.4. Windows Native Toast & Notification Inbox
- Background scheduler nhẹ trong Rust kiểm tra mỗi `60s`: nhắc **trước 5 phút** khi sắp đến khung giờ **Time-Block** hôm nay và khi đến hạn chót có giờ cụ thể.
- Gửi **Windows Native Toast** (cấu hình AUMID chuẩn cho bộ cài NSIS/MSIX) kèm nút hành động nhanh (*Bắt đầu Focus* / *Hoãn 15 phút*); tự động **fallback sang In-App Notification Inbox** (chuông trên Topbar, tuân thủ Single-Overlay Mutex) khi chạy bản rời (`--no-bundle`).
- Lưu mốc Snooze xuống DB/config để không nhắc lặp sau khi khởi động lại, và tôn trọng chế độ **Focus / Không làm phiền (DND)**.

---

## Stage 5 — Release Hardening, Onboarding, Auto-Updater & Stress Test 1.0

### 5.1. Onboarding 30 giây & Workspace Mẫu An toàn
- Luồng chào mừng 3 bước: **Ngôn ngữ (`VI`/`EN`)** → **Giao diện (`Liquid Glass` / `M3 Expressive` + `Sáng`/`Tối`)** → **Bắt đầu trống hoặc nạp Workspace Mẫu**.
- Lưu danh sách ID bản ghi mẫu trong `ferro_meta`. Nút **"Xóa dữ liệu mẫu để bắt đầu dùng thật"** chỉ xóa các bản ghi mẫu chưa bị người dùng chỉnh sửa; nếu phát hiện người dùng đã thêm task thật vào Project mẫu thì giữ lại Project đó và thông báo rõ.

### 5.2. Auto-Updater Ed25519 Thật, What's New & Bảng Phím tắt (`?`)
- Hoàn thiện khóa ký **Ed25519** cho `tauri-plugin-updater` kết nối GitHub Releases (`latest.json` + `.sig`); **tuyệt đối không commit private key** vào Git.
- Trước khi cài bản cập nhật mới: tự đóng toàn bộ cửa sổ phụ (`widget`, `quick-capture`), chạy `PRAGMA wal_checkpoint(TRUNCATE)` dồn sạch WAL vào DB chính, và tạo sẵn backup `pre-update`. Nếu máy đang offline lúc check nền thì im lặng bỏ qua.
- Hiển thị **What's New Modal** đúng 1 lần sau khi nâng cấp; thêm **Bảng tra cứu Phím tắt (`?`)** có ô tìm kiếm.

### 5.3. Stress Test 1.0 (2.000+ Tasks) & Kiểm toán Toàn diện (`agent-desktop`)
- **Tối ưu hiệu năng cho dữ liệu lớn:**
  - **List View:** Áp dụng **virtualization** (chỉ render các dòng trong viewport + overscan).
  - **Board View:** Giới hạn render mặc định cho các cột dài (cột `Done` > 60 thẻ hiện top đầu + nút *"Tải thêm"*).
  - **Spatial Graph:** Giới hạn phạm vi mặc định theo Project/Cycle đang chọn (không đổ 2.000 node lên SVG cùng lúc).
  - **SQLite Composite Indexes:** Thêm `CREATE INDEX IF NOT EXISTS` cho `(project_id, status, due_date)` và `updated_at`.
- **Stress Test:** Sinh DB giả lập **2.000+ tasks** và **500+ ngày lịch sử** → đo thời gian mở lạnh (`< 500ms`), độ mượt cuộn Board/List/Insights, tốc độ Spotlight, và xác nhận không rò rỉ RAM khi đóng/mở cửa sổ phụ liên tục.
- **E2E & Visual Audit bằng `agent-desktop`:** Chụp ảnh kiểm chứng vào `test-artifacts/screenshots/v1.0.0/` trên đủ **4 tổ hợp theme × 2 ngôn ngữ**:
  1. `01_settings_2col_glass_dark.png` & `02_settings_2col_m3_light.png` (Settings 2 cột + tìm kiếm không dấu + responsive hẹp).
  2. `03_win10_frameless_border_check.png` (Viền hairline 1px, ẩn khi Maximize, cửa sổ phụ `shadow: false` sạch viền xám).
  3. `04_backup_and_diagnostics.png` (Auto-Backup list, thanh dung lượng DB, `integrity_check`).
  4. `05_bulk_actions_and_templates.png` (Multi-Select Bulk Action Pill + Tạo task từ Template).
  5. `06_wikilinks_and_image_lightbox.png` (Dán ảnh WebP + Lightbox + Backlinks `[[...]]`).
  6. `07_onboarding_and_whats_new.png` (Onboarding 30s + What's New v1.0.0).
- **Đóng gói Release `v1.0.0`:** Chạy xanh toàn bộ unit tests, dọn sạch `test-artifacts/`, cập nhật `README.md` & bộ ảnh chụp mới nhất, xuất bộ cài `.msi` / `-setup.exe` kèm chữ ký `.sig` và `latest.json`.