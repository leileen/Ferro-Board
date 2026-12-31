# Ferro Board v0.1.5 — Detailed Implementation & QA Plan

> **Workspace:** `D:\Project\Ferro Board`  
> **Target Version:** `0.1.5` (nâng cấp từ `0.1.4`)  
> **Phạm vi:** 5 trụ cột đột phá — **(1) Spatial Dependency Graph (Canvas View)**, **(2) Local Workflow Automations**, **(3) Time-Blocking Timeline**, **(4) Zero-Server Sync (HLC/LWW + E2E Encryption)**, **(5) Floating Desktop Widget**.

---

## 0. Nguyên tắc An toàn & Guardrails (Bắt buộc cho mọi Stage)

1. **Bảo toàn 100% tương thích `OpenBoard.sqlite` & Export v17:**
   - Tuyệt đối không `ALTER TABLE` lên 20 bảng lõi của OpenBoard.
   - Dữ liệu mở rộng mới (**Canvas node positions**, **Automation rules**, **Time-block slots**, **Sync config**, **Widget prefs**) lưu tách biệt ở file JSON trong `app_data_dir` (hoặc bảng phụ `ferro_*` với `CREATE TABLE IF NOT EXISTS`).
2. **Giữ nhẹ Entry Bundle JS:**
   - Bắt buộc dùng `React.lazy` + `Suspense` cho `GraphView` (Canvas) và `TimeBlockingView` để không làm phình chunk khởi động.
3. **Đồng bộ Version & Tauri v2 Capabilities:**
   - Cập nhật `0.1.5` đồng bộ tại `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`.
   - Khai báo đầy đủ quyền trong `src-tauri/capabilities/default.json` cho cửa sổ phụ (`widget` window: `core:window:*`, `always-on-top`, `start-dragging`, v.v.).
4. **Dual Design System & Song ngữ:**
   - Toàn bộ giao diện mới tuân thủ CSS Design Tokens cho cả **Material 3 Expressive** và **Liquid Glass** (Light/Dark), đầy đủ bản dịch **Tiếng Việt (`vi`)** và **English (`en`)**.
   - Giữ nguyên luật **Single-Overlay Mutex** trong `usePresentationStore`.
5. **Triển khai cuốn chiếu an toàn:**
   - Sau mỗi Stage, bắt buộc chạy xanh `cargo test --workspace`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run test` rồi mới sang Stage kế tiếp.

---

## Stage 1 — Spatial Dependency Graph (Canvas View)

### 1.1. Lưu trữ tọa độ & Backend (`src-tauri/src/commands/graph.rs`)
- Lưu vị trí node `(task_id -> { x, y })` theo từng `project_id` tại `app_data_dir/graph-layout.json`.
- Expose Tauri commands:
  - `get_project_graph(project_id)`: trả về danh sách nodes (tasks + trạng thái + priority + vị trí đã lưu) và edges (từ bảng `item_link` của `ferro-core`).
  - `save_graph_layout(project_id, positions)`: lưu tọa độ node (gọi với debounce `400ms` từ frontend).
  - `compute_critical_path(project_id)`: thuật toán tìm đường găng (Longest Path trên DAG của các cạnh `blocks` chưa hoàn thành) trả về danh sách `node_ids` và `edge_ids` đang gây nghẽn.

### 1.2. Frontend Canvas (`features/graph/GraphView.tsx` — Lazy-loaded)
- Thêm mục **Graph / Bản đồ** vào Sidebar và Command Palette (`Ctrl+K`).
- **Tương tác Pan & Zoom mượt 60fps:**
  - Dùng SVG + CSS `transform: translate3d(...) scale(...)` thuần (hoặc thư viện nhẹ như `@xyflow/react` nếu đã tối ưu chunk) hỗ trợ kéo nền để Pan, lăn chuột (`Ctrl + Wheel`) để Zoom (`0.25x` → `2.0x`), nút **Fit to View**, và **Auto-Layout** (xếp tầng theo thứ tự phụ thuộc topological sort).
- **Tương tác Node & Dây liên kết:**
  - Kéo thả node tự do trên canvas; click đúp node để mở `TaskDetailPanel`.
  - Kéo từ chấm nối (port) của node A sang node B để gọi trực tiếp `add_task_link(A, B, "blocks")` (kế thừa bộ DFS chống vòng lặp từ v0.1.4).
  - Nút bật/tắt **Highlight Critical Path**: làm nổi bật chuỗi công việc nghẽn bằng đường dây phát sáng (Liquid Glass) hoặc viền đậm (M3 Expressive).

---

## Stage 2 — Local Workflow Automations (If This, Then That)

### 2.1. Automation Engine (`src-tauri/src/automation.rs` & `commands/automations.rs`)
- Lưu danh sách luật tại `app_data_dir/automations.json` (theo `project_id` hoặc toàn cục).
- **Cấu trúc luật (`AutomationRule`):**
  - `id`, `name`, `enabled`, `project_id?`
  - **Triggers hỗ trợ:**
    1. `all_subtasks_done`: Khi toàn bộ subtask của 1 task đều chuyển sang `done`.
    2. `task_moved_to_lane(lane_id_or_status)`: Khi task được chuyển sang 1 cột/trạng thái cụ thể (vd: `done`, `doing`).
    3. `task_created_in_lane(lane_id_or_status)`: Khi tạo mới task trong cột cụ thể.
    4. `priority_or_label_changed(priority?, label?)`: Khi gắn nhãn hoặc đổi mức ưu tiên.
  - **Actions hỗ trợ:**
    1. `move_to_lane(target_lane_id)`
    2. `stop_active_timer()` (dừng Time Tracking & ghi log ngay lập tức)
    3. `assign_active_cycle()` (gán vào Cycle đang chạy)
    4. `set_priority(priority)` / `add_label(label)`
    5. `send_notification(message)`
- **Cơ chế chống vòng lặp vô hạn (Anti-Recursion Guard — BẮT BUỘC):**
  - Truyền `execution_depth: u8` (tối đa `MAX_DEPTH = 3`) và `visited_rule_ids: HashSet<String>` trong mỗi chuỗi thực thi. Nếu vượt ngưỡng hoặc gặp lại rule đã chạy trong cùng sự kiện → dừng ngay và ghi log cảnh báo.
  - Ghi nhận lịch sử chạy gần nhất (`last_run_at`, `run_count`) để người dùng theo dõi.

### 2.2. Frontend Rule Builder (`Settings -> Automations` hoặc `Project Settings`)
- Cung cấp sẵn **4 Preset Luật 1-click** để người dùng bật ngay:
  1. *Xong hết Subtasks → Chuyển sang Review/Done*.
  2. *Kéo sang Done → Tự động dừng Timer & ghi log*.
  3. *Gắn Priority Urgent → Gửi thông báo Desktop*.
  4. *Tạo việc ở In Progress → Tự gán vào Cycle hiện tại*.
- Giao diện tạo luật trực quan dạng câu tự nhiên: **"Khi [Trigger] → Thì [Action]"**, kèm công tắc bật/tắt từng luật và Toast nhẹ thông báo khi luật vừa tự động chạy (kèm nút Undo nếu áp dụng).

---

## Stage 3 — Time-Blocking Timeline (Lập lịch theo khung giờ)

### 3.1. Lưu trữ & Backend (`src-tauri/src/commands/timeblocks.rs`)
- Lưu khung giờ dự kiến tại `app_data_dir/timeblocks.json`:
  - Schema `TimeBlock`: `id`, `task_id`, `date` (`YYYY-MM-DD` theo Local Timezone), `start_minute` (`0..1439`, bội số 15 phút), `duration_minutes` (mặc định `60`).
- Expose commands: `list_time_blocks(start_date, end_date)`, `upsert_time_block(...)`, `delete_time_block(id)`, và `get_planned_vs_actual(date_range)` (đối chiếu tổng phút `TimeBlock` với tổng phút `task_time_entry` thực tế từ `ferro-core`).

### 3.2. Frontend (`features/calendar/TimeBlockingView.tsx` — Tích hợp thành tab trong Calendar View)
- Trong **Calendar View**, thêm chế độ xem thứ 3 bên cạnh `Month` / `Week`: **Time-Block (Lịch giờ)**.
- **Bố cục 2 cột:**
  - **Cột trái (Backlog / Today's Tasks):** Danh sách Task chưa xếp khung giờ để kéo thả trực tiếp sang trục thời gian.
  - **Cột phải (Trục giờ 06:00 → 23:00):**
    - Hỗ trợ xem **1 ngày (Daily)** hoặc **3/5/7 ngày**.
    - Kéo thả thẻ Task vào ô giờ bất kỳ (snap theo bước 15 phút); kéo cạnh dưới khối để giãn/thu thời lượng.
    - Đường chỉ thị thời gian thực (**Current Time Indicator** — vạch đỏ/accent chạy theo giờ hiện tại).
- **Thanh đối chiếu Planned vs Actual:**
  - Hiển thị ngay phía trên trục giờ: *Dự kiến: 4h 30m · Thực tế: 3h 45m* kèm thanh tiến độ trực quan.

---

## Stage 4 — Zero-Server Sync (HLC/LWW + E2E Encryption)

### 4.1. Kiến trúc Sync Engine (`src-tauri/src/sync_engine.rs` & `commands/sync.rs`)
- Tận dụng trực tiếp cơ chế **Change Feed (`feed.rs`) + Apply (`apply.rs`) + HLC/LWW (`clock.rs`)** đã có sẵn trong `crates/ferro-core`.
- **Cơ chế đồng bộ qua thư mục Cloud (OneDrive / Google Drive / Dropbox / Syncthing):**
  - Người dùng chọn 1 thư mục đồng bộ bất kỳ (`sync_folder_path`) qua Tauri Folder Dialog.
  - **Định danh thiết bị (`device_id`):** Sinh UUID ổn định lưu trong config cục bộ; mỗi thiết bị chỉ ghi vào file feed riêng của mình (`<sync_folder>/feeds/<device_id>.ferro-feed` hoặc các gói delta theo timestamp) để **tuyệt đối tránh lỗi xung đột file (conflict copy)** của OneDrive/Dropbox.
  - **Ghi nguyên tử (Atomic Write):** Luôn ghi ra file tạm `.tmp` rồi `rename` sang file đích để không bao giờ để lại file hỏng giữa chừng khi đang upload.
  - **Đọc & Gộp tự động:** Dùng `notify` file watcher (debounce `1.5s`) + kiểm tra định kỳ `30s` để phát hiện feed mới từ thiết bị khác → giải mã (nếu bật E2E) → gọi `ferro-core` apply LWW → phát sự kiện `db:changed` làm mới UI (tôn trọng `ReloadGuard`).
- **Tùy chọn Mã hóa đầu cuối (E2E Encryption):**
  - Nếu người dùng bật E2E và đặt **Sync Passphrase**:
    - Dùng **Argon2id** (kèm `salt` lưu trong header file sync) để dẫn xuất khóa 256-bit.
    - Mã hóa payload bằng **AES-256-GCM** (kèm `nonce` ngẫu nhiên mỗi lần ghi).
    - Lưu passphrase an toàn trong Windows Credential Manager qua crate `keyring` đã có sẵn trong `ferro-core`.

### 4.2. Frontend (`Settings -> Sync`)
- Giao diện cấu hình rõ ràng:
  - Chọn thư mục đồng bộ, bật/tắt Auto-Sync, nút **Sync Now (Đồng bộ ngay)**.
  - Bật/tắt **Mã hóa E2E** + nhập/đổi Passphrase (có cảnh báo mất passphrase không thể khôi phục dữ liệu đã mã hóa).
  - Hiển thị trạng thái: *Đã đồng bộ lúc HH:MM*, danh sách thiết bị đã thấy, và log đồng bộ gần nhất.

---

## Stage 5 — Floating Desktop Widget (Widget nổi trên Windows)

### 5.1. Cửa sổ phụ Tauri v2 (`src-tauri/src/widget.rs` & `tauri.conf.json`)
- Cấu hình thêm 1 cửa sổ phụ có label `widget` (khởi tạo ẩn mặc định, mở khi người dùng bật):
  - `decorations: false`, `transparent: true`, `alwaysOnTop: true`, `skipTaskbar: true`, `resizable: true` (kích thước mặc định `320×420`, min `260×240`).
  - Hỗ trợ lưu vị trí `(x, y)` và kích thước cuối cùng của Widget để mở lại đúng góc màn hình người dùng thích.
- Tích hợp nút bật/tắt **Desktop Widget** vào:
  - **System Tray menu** (*Hiện/Ẩn Desktop Widget*).
  - **Topbar / Command Palette** (`Ctrl+K` → *Toggle Desktop Widget*).
  - **`Settings -> General`** (kèm tùy chọn *Mở Widget khi khởi động cùng hệ thống* và *Độ trong suốt Widget*).

### 5.2. Frontend Widget (`frontend/src/widget/WidgetApp.tsx`)
- Dùng route/entry nhẹ riêng (`index.html?mode=widget`) chia sẻ chung Design Tokens (**Liquid Glass** & **M3 Expressive**) và lắng nghe chung sự kiện `db:changed` / `timer:updated` từ Rust backend.
- **Nội dung siêu gọn & thực dụng:**
  - **Header kéo được (`data-tauri-drag-region`):** Tiêu đề *Today's Focus*, nút ghim (`Always on Top`), nút mở app chính, nút đóng ẩn Widget.
  - **Thanh Pomodoro / Active Timer:** Hiển thị đồng hồ đếm trực tiếp (`tabular-nums`) + nút **Play / Pause / Stop**.
  - **Top 3–5 Task ưu tiên hôm nay:** Tick hoàn thành trực tiếp ngay trên Widget (cập nhật tức thì sang DB & kích hoạt Automation nếu có).
  - **Ô thêm nhanh 1 dòng** ở đáy Widget để gõ tiêu đề + `Enter` tạo ngay Task mới.

---

## 6. Kiểm thử Toàn diện & Phát hành (QA & Release)

### Tầng 1: Unit & Integration Tests
- `cargo test --workspace`: bổ sung test cho:
  - `compute_critical_path` trên DAG nhiều nhánh.
  - Automation Engine: xác nhận `MAX_DEPTH` chặn vòng lặp vô hạn (`Rule A -> Rule B -> Rule A`).
  - Sync Engine: round-trip mã hóa/giải mã AES-256-GCM + Argon2id, ghi nguyên tử và gộp LWW giữa 2 `device_id` giả lập trên 2 file SQLite tạm.
- `npm --prefix frontend run typecheck && npm --prefix frontend run test && npm --prefix frontend run build` (xác nhận entry chunk vẫn gọn nhẹ nhờ `React.lazy`).

### Tầng 2: E2E Desktop Testing bằng `agent-desktop` (DB cô lập)
Chụp ảnh bằng chứng vào `test-artifacts/screenshots/v0.1.5/`:
1. **Graph View:** Mở Canvas, xác nhận hiển thị node + đường nối `blocks`, bật *Critical Path* (`01_graph_view.png`).
2. **Automations:** Bật preset *Kéo sang Done → Dừng Timer*, bật timer 1 task rồi kéo sang Done → xác nhận timer tự dừng và ghi log (`02_automations.png`).
3. **Time-Blocking:** Kéo 1 task vào khung `09:00–10:30` trên lịch giờ, xác nhận lưu bền vững và hiện đối chiếu Planned vs Actual (`03_time_blocking.png`).
4. **Zero-Server Sync:** Chọn 1 thư mục tạm `test-artifacts/sync-dir/`, bật E2E Encryption, bấm *Sync Now* → xác nhận sinh file feed đã mã hóa (không đọc được plaintext JSON) (`04_zero_server_sync.png`).
5. **Floating Widget:** Bật Widget từ app chính, xác nhận cửa sổ phụ hiển thị Top tasks + Timer ở chế độ Liquid Glass / M3 Expressive (`05_desktop_widget.png`).

### Tầng 3: Dọn dẹp & Đóng gói
- Đóng sạch mọi tiến trình test (`ferro-board.exe`), dọn `test-artifacts/`, cập nhật `README.md`.
- Build bản đóng gói `.msi` / `-setup.exe` (nếu đã cài `TAURI_SIGNING_PRIVATE_KEY` thì xuất luôn `.sig` và `latest.json` cho Auto-Updater).