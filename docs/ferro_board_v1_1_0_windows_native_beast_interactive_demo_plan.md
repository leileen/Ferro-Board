# Ferro Board v1.1.0 — Windows Native Beast & Interactive Demo Implementation Plan

> **Workspace:** `D:\Project\Ferro Board`  
> **Target Version:** `1.1.0` (nâng cấp từ `1.0.0`, mở đầu chuỗi tiến hóa `v1.1.0 → v1.2.0 → v1.3.0`)  
> **Trọng tâm:** **(1) 5 Lớp Đóng Móng Kiến Trúc** (sẵn sàng cho Multi-Vaults v1.2 & Autonomous AI/CLI v1.3), **(2) Cửa sổ Changelog 2 cột & Hệ thống Demo Tính năng Tương tác**, **(3) Custom Fields Core + Gantt Timeline & Auto-Cascade**, **(4) Local Git Live-Binding v1 + Agent Live Telemetry v1**, và **(5) Windows Native Deep Work Engine** (Liquid Glass Drop Shelf, Context Tracking cục bộ, Focus Assist DND, Web Audio Soundscape).

---

## 0. Nguyên tắc An toàn, Kiến trúc & Coding Hygiene (Bắt buộc cho mọi Stage)

1. **Đồng bộ phiên bản `1.1.0`:** Cập nhật đồng bộ tại `package.json`, `src-tauri/tauri.conf.json`, và `src-tauri/Cargo.toml`.
2. **Bảo toàn 100% `OpenBoard.sqlite` & Export v17:**
   - Tuyệt đối không `ALTER TABLE` phá vỡ 20 bảng lõi.
   - Toàn bộ dữ liệu mở rộng lưu ở bảng phụ `ferro_*` (`CREATE TABLE IF NOT EXISTS`) có index chuẩn: `ferro_custom_field_defs`, `ferro_custom_field_values`, `ferro_task_schedule`, `ferro_git_links`, `ferro_focus_telemetry`.
3. **Tận dụng skill `ponytail` để giữ code gọn gàng:**
   - Kích hoạt và tận dụng skill **`ponytail`** ở những vị trí phù hợp (tách module sạch, refactor boilerplate lặp lại, chuẩn hóa helper/hooks, giữ hàm ngắn gọn dễ đọc và dễ bảo trì cho các bản `v1.2` / `v1.3`), song song với `material-expressive-skill`, `apple-design`, và `agent-desktop`.
4. **Chuẩn Windows 10/11 & WebView2 GPU:**
   - Duy trì đầy đủ chốt chặn Win 10/11 từ v1.0.0 (`RtlGetVersion`, `shadow: false` cho cửa sổ phụ trong suốt, `scale_factor()` cho đa màn hình, `DefaultBackgroundColor` chống nháy trắng).
   - React 19 + Zustand v5: selector chỉ trả về primitive hoặc bọc `useShallow`; tách vùng update liên tục bằng `React.memo`; hỗ trợ đủ **4 tổ hợp theme** (`Liquid Glass` / `M3 Expressive` × `Dark` / `Light`) và **song ngữ `vi` / `en`**.
5. **Quy ước `data-tour-id` bắt buộc:** Mọi thành phần UI chính từ v1.1 trở đi phải gắn thuộc tính ổn định `data-tour-id="feature.element"` để Tour Engine bám theo chính xác ở mọi theme/ngôn ngữ.
6. **Triển khai cuốn chiếu:** Sau mỗi Stage bắt buộc chạy xanh `cargo test --workspace`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run test`, và `npm --prefix frontend run build`.

---

## Stage 1 — 5 Lớp Đóng Móng Kiến Trúc (Chuẩn bị cho v1.2 & v1.3)

### 1.1. Hot-Swappable `VaultContext` (`src-tauri/src/vault.rs`) — Dọn đường cho Multi-Vaults v1.2
- Bọc tầng quản lý DB và đường dẫn dữ liệu trong `VaultContext { vault_id, root_dir, db_path, attachments_dir, backups_dir, pool }` quản lý qua `Arc<RwLock<VaultContext>>` (mặc định `vault_id = "default"`).
- Mọi command mới ở v1.1 (Custom Fields, Gantt Schedule, Git Links, Drop Shelf attachments) truy xuất DB/thư mục thông qua `VaultContext` thay vì hardcode đường dẫn toàn cục.

### 1.2. Internal Domain Event Bus (`ferro-core/src/events.rs`) — Dọn đường cho Automations v1.3
- Định nghĩa kênh broadcast nội bộ `FerroDomainEvent` (`tokio::sync::broadcast`) với các sự kiện chuẩn hóa:
  - `TaskUpdated { task_id, fields }`
  - `GitHeadChanged { project_id, branch }`
  - `GitCommitDetected { project_id, task_code, sha, message }`
  - `AgentRunStateChanged { agent_id, task_id, status, step_summary }`
  - `FocusSessionChanged { active, task_id }`
- Kết nối cầu nối (bridge) từ `FerroDomainEvent` ra Tauri Event cho Frontend mà không làm rối logic nghiệp vụ.

### 1.3. `WindowCoordinator` Tập trung (`src-tauri/src/window_coordinator.rs`)
- Gom quản lý toàn bộ cửa sổ phụ (`widget`, `quick-capture`, và `drop-shelf` mới) vào 1 coordinator duy nhất:
  - Tính toán tọa độ `work_area` chuẩn theo `monitor.scale_factor()` (đa màn hình DPI khác nhau).
  - Ép `shadow: false` trên Win 10 cho cửa sổ trong suốt; đảm bảo đóng sạch mọi cửa sổ khi Quit từ System Tray.

### 1.4. Schema Mở rộng `ferro_*` (Sẵn sàng cho Virtual Table 120fps v1.2)
- `ferro_custom_field_defs (id, project_id, name, field_type, options_json, position, created_at)` — hỗ trợ 8 kiểu: `number`, `currency`, `select`, `multi_select`, `date_range`, `url`, `checkbox`, `progress`.
- `ferro_custom_field_values (task_id, field_id, value_text, value_num, value_json, updated_at)` — đánh composite index `(task_id, field_id)` và `(field_id, value_num)`.
- Xây sẵn hàm **batch-load** `get_custom_fields_for_tasks(task_ids: Vec<String>)` để chặn lỗi N+1 query cho cả Gantt (v1.1) lẫn Virtual Table 2.000+ dòng (v1.2).
- `ferro_task_schedule (task_id, start_date, end_date, updated_at)` dùng chung bảng dependency `Blocks` của Spatial Graph.
- `ferro_git_links (project_id, repo_path, auto_scan, branch_prefix)` và `ferro_focus_telemetry (id, session_id, app_name, category, duration_secs, recorded_at)`.

---

## Stage 2 — Cửa sổ Changelog 2 Cột & Hệ thống Demo Tính năng Tương tác

### 2.1. Declarative Changelog & Tour Registry (`frontend/src/features/changelog/registry/`)
- Tách dữ liệu theo từng phiên bản (`v1_0.ts`, `v1_1.ts`, dễ dàng nối thêm `v1_2.ts`, `v1_3.ts`) với song ngữ **VI/EN**.
- Mỗi mục tính năng khai báo: `id`, `version`, `category` (`new` | `improved` | `windows-native`), `title`, `summary`, và `demoConfig` thuộc 1 trong 3 chế độ:
  1. **`spotlight-tour`:** Điều hướng tới màn hình thật, bám theo `data-tour-id`, hướng dẫn 3–5 bước.
  2. **`ephemeral-sandbox`:** Dựng bộ dữ liệu mẫu hoàn toàn trong RAM (hiện dải banner *"Chế độ Demo an toàn — Dữ liệu thật không bị thay đổi"*) để người dùng kéo thả Gantt Auto-Cascade, sửa Custom Fields, Bulk Edit thoải mái rồi dọn sạch khi thoát.
  3. **`live-simulator`:** Cho tính năng Win32 ngoài cửa sổ (*Drop Shelf*, *Ambient Soundscape*, *Focus Assist*) — kích hoạt bản thử 15 giây an toàn kèm nút *"Giả lập kéo thả"* ngay trong cửa sổ.

### 2.2. Cửa sổ Changelog 2 Cột (`ChangelogModal.tsx`)
- Bố cục Master–Detail đồng bộ với Settings v1.0:
  - **Cột trái:** Timeline phiên bản (`v1.1.0 — Mới`, `v1.0.0`, `v0.1.8`…) + bộ lọc (*Tất cả*, *Có Demo tương tác*, *Chưa xem*).
  - **Cột phải:** Danh sách Feature Cards (Liquid Glass / M3 Expressive) với nút nổi bật **`▶ Demo hướng dẫn`** / **`✨ Dùng thử ngay`**.
- Điểm truy cập: tự mở 1 lần sau khi cập nhật lên `v1.1.0`, icon hộp quà có chấm sáng trên Top Bar, mục *Changelog & Hướng dẫn* trong Settings, và lệnh `Ctrl+K → "Demo ..."`.

### 2.3. Spotlight Tour Overlay (`SpotlightTourOverlay.tsx`)
- Render qua **Portal** ở tầng cao nhất, cắt vùng sáng quanh phần tử `data-tour-id` đang trỏ tới (tự động `scrollIntoView` nếu phần tử nằm ngoài vùng nhìn, bám lại tọa độ qua `ResizeObserver` / `scroll` listener).
- Hỗ trợ phím `→` / `←` / `Esc` để điều khiển hoặc thoát nhanh bất cứ lúc nào.

---

## Stage 3 — Custom Fields Core + Gantt Timeline & Auto-Cascade

### 3.1. Custom Fields Core (`frontend/src/features/custom-fields/`)
- Cho phép cấu hình danh sách Custom Fields theo từng Project (trong *Project Settings* hoặc nút `+ Thêm trường` ngay trong `TaskDetailPanel`).
- Hiển thị & sửa trực tiếp các trường tùy biến trong `TaskDetailPanel` (có `ReloadGuard`), hỗ trợ hiển thị tối đa 2–3 trường tóm tắt dạng badge gọn trên thẻ Board/List.

### 3.2. Gantt / Roadmap Timeline (`frontend/src/features/gantt/GanttView.tsx`, `React.lazy`)
- Thêm tab **Timeline (Gantt)** trên thanh điều hướng chính, hỗ trợ zoom trục thời gian: **Tuần (Week) · Tháng (Month) · Quý (Quarter)**.
- Hiển thị thanh tiến độ `start_date → due_date` theo từng Task/Project, vẽ dây nối **Dependency (`Blocks`)** dùng chung dữ liệu với Spatial Graph, kèm vạch đỏ ngày hôm nay (**Today Line**).
- Kéo trực tiếp thân thanh để dời lịch hoặc kéo 2 đầu thanh để đổi thời lượng (mượt 60fps bằng `transform`, chỉ commit xuống SQLite khi `pointerup`).

### 3.3. Thuật toán Auto-Cascade (Đẩy lùi dây chuyền an toàn)
- Khi người dùng kéo lùi `due_date` của Task A vượt quá `start_date` của các Task B, C… đang bị A chặn (`A blocks B`):
  - Chạy duyệt đồ thị có hướng (BFS/Topological + **kiểm tra chống vòng lặp Cycle Guard**) để tính danh sách các thẻ bị ảnh hưởng và độ trễ tương ứng.
  - Hiện hộp thoại/pill xác nhận nhanh: *"Đẩy lùi dây chuyền X thẻ phụ thuộc thêm Y ngày?"* (có tùy chọn bỏ qua cuối tuần nếu cần).
  - Gom toàn bộ thay đổi của cả chuỗi thẻ thành **1 bước Undo nguyên tử duy nhất** trong `useUndoStore` (kèm CAS Guard).

---

## Stage 4 — Local Git Live-Binding v1 & Agent Live Telemetry v1

### 4.1. Local Git Live-Binding v1 (`src-tauri/src/git_binding.rs`)
- **0ms, 100% Offline, không cần GitHub Token:** Gắn 1 Project vào thư mục repo Git cục bộ trên máy (`D:\Project\...`).
- Đọc trực tiếp trạng thái `.git` (nhánh hiện tại, danh sách commit gần nhất chứa mã thẻ như `FB-42` theo regex không phân biệt hoa thường) chạy bất đồng bộ trên worker thread (`spawn_blocking` + timeout an toàn để không bao giờ treo UI trên repo lớn).
- Theo dõi nhẹ file `.git/HEAD` và `.git/refs/heads/` (debounce `500ms`) để phát `FerroDomainEvent::GitHeadChanged` / `GitCommitDetected`.
- **UI trong `TaskDetailPanel`:**
  - Khu vực **Git Activity:** hiển thị nhánh liên quan và các commit gần nhất gắn mã thẻ.
  - Nút **`1-Click Create Branch`** (tạo nhánh theo mẫu `feat/fb-42-slug`, có kiểm tra working tree sạch hay đang có thay đổi trước khi checkout) và nút **Mở thư mục / Mở trong IDE**.

### 4.2. Agent Live Telemetry v1 (`src-tauri/src/mcp_telemetry.rs` & UI)
- Mở rộng giao thức MCP Hub hiện có thêm endpoint/event cập nhật trạng thái hoạt động của AI Agent (`agent_name`, `task_id`, `status: running | waiting | done`, `current_step`, `started_at`).
- Trên thẻ Board/List/Home: hiển thị **Live Pulse Pill** tinh tế cho biết AI Agent nào đang xử lý thẻ đó và đã chạy được bao lâu.
- Trong `TaskDetailPanel`: hiện ngăn **Agent Live Log** (chỉ đọc, tự cuộn xuống bước mới nhất) — tạo tiền đề trực tiếp cho luồng **Human-in-the-Loop Approve/Reject** ở v1.3.0.

---

## Stage 5 — Windows Native Deep Work Engine & Kiểm thử Toàn diện (`agent-desktop`)

### 5.1. Liquid Glass Drop Shelf (`src-tauri/src/drop_shelf.rs` & `?mode=drop-shelf`)
- Cửa sổ trong suốt `alwaysOnTop` neo ở giữa mép trên màn hình (mặc định ẩn hoàn toàn, `visible: false`).
- **Chống kích hoạt nhầm khi bấm Tab trình duyệt (Chrome/Edge/VS Code):**
  - Chỉ kích hoạt trồi xuống khi phát hiện **người dùng đang kéo thả (OLE Drag / chuột trái đang giữ di chuyển tới mép trên)** HOẶC khi bấm phím tắt nhanh (vd `Alt+Shift+D`), tuyệt đối không tự bung xuống mỗi khi rê chuột bình thường lên thanh tab.
- Cho phép thả file, ảnh chụp, hoặc URL vào 2 vùng: **Tạo Task mới** hoặc **Đính kèm vào Task đang Focus** (tự nén WebP nếu là ảnh, tái sử dụng pipeline v1.0).

### 5.2. Auto Context Tracking & Windows Focus Assist (100% Local Privacy)
- **Opt-in tuyệt đối (mặc định TẮT, bật trong `Settings -> Tập trung & Thông báo`):**
  - Khi đang trong phiên Focus, Rust poll nhẹ tên tiến trình cửa sổ đang active (`GetForegroundWindow` + `QueryFullProcessImageNameW`, tần suất `3–5 giây/lần`, **không đọc tiêu đề riêng tư hay nội dung cửa sổ**, không gửi ra ngoài).
  - Người dùng phân loại nhanh danh sách app: *Làm việc* (`Code.exe`, `idea64.exe`, `figma.exe`…) vs *Xao nhãng* (`steam.exe`, …) để tính **Deep Work Ratio (%)** hiển thị trong *Insights* và *Daily Review*.
  - Nhắc nhẹ (không spam, tối đa 1 lần mỗi 5 phút) nếu mở app xao nhãng quá 30 giây trong lúc Focus.
- **Windows Focus Assist (DND):** Tùy chọn tự động bật chế độ Không làm phiền khi bắt đầu phiên Focus và trả lại trạng thái cũ khi kết thúc (fallback an toàn nếu chính sách Windows chặn).

### 5.3. Ambient Soundscape (Web Audio API — 0MB File Âm Thanh)
- Bộ tổng hợp âm thanh tập trung thuần **Web Audio API** (Brown Noise, Pink Noise, Mưa rơi mềm, Không gian tĩnh) kèm thanh trượt âm lượng, tự **fade-in** mượt khi bắt đầu Pomodoro và **fade-out** khi nghỉ Break hoặc tạm dừng.

### 5.4. Kiểm thử, Audit & Đóng gói `v1.1.0`
- **Unit & Integration Tests:**
  - `cargo test --workspace`: test `VaultContext`, `FerroDomainEvent`, batch-load Custom Fields, thuật toán Gantt Auto-Cascade (kèm cycle guard), và parser Git commit/branch.
  - Vitest: test Tour Registry, Ephemeral Sandbox cleanup (xác nhận 0 thay đổi vào store thật), và Web Audio controller.
- **E2E & Visual Audit bằng `agent-desktop` (DB cô lập):**
  - Build release (`npx --yes @tauri-apps/cli@2 build --no-bundle`) và chụp ảnh kiểm chứng vào `test-artifacts/screenshots/v1.1.0/`:
    1. `01_changelog_2col_and_demo.png` (Cửa sổ Changelog 2 cột + nút Demo).
    2. `02_spotlight_tour_sandbox.png` (Spotlight Tour đang hướng dẫn trong Ephemeral Sandbox).
    3. `03_gantt_timeline_cascade.png` (Màn hình Gantt Timeline + dây nối Dependency + hộp thoại Auto-Cascade).
    4. `04_custom_fields_and_git_binding.png` (TaskDetailPanel với Custom Fields, Git commits/branch & Agent Live Telemetry).
    5. `05_drop_shelf_and_soundscape.png` (Drop Shelf mép trên màn hình & bộ điều khiển Ambient Soundscape).
  - Xác nhận `app-runtime.log` sạch (0 panic, 0 lỗi IPC), đóng sạch mọi cửa sổ phụ khi Quit, dọn `test-artifacts/` và đóng gói bản `v1.1.0`.