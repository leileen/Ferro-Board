# Ferro Board v0.1.4 — Detailed Implementation & QA Plan

> **Workspace:** `D:\Project\Ferro Board`  
> **Target Version:** `0.1.4` (nâng cấp từ `0.1.3`)  
> **Phạm vi:** 4 trụ cột nâng cấp lớn — **(1) MCP Hub & Local AI Helper**, **(2) Task Dependencies & Folder Bundle**, **(3) Task Templates & Recurring Tasks**, **(4) Insights & Analytics Dashboard**.

---

## 0. Nguyên tắc An toàn & Guardrails (Bắt buộc cho mọi Stage)

1. **Bảo toàn 100% tương thích `OpenBoard.sqlite`:**
   - Ưu tiên tối đa tái sử dụng các bảng và API đã có sẵn trong `crates/ferro-core` (`item_link`, `task_change`, `agent_claim`, `transfer` folder bundle, `cycle`, `task_time_entry`).
   - Với dữ liệu mở rộng chưa có cột riêng trong schema gốc (như **Task Templates**, **Recurring Rules**, cấu hình **Local AI**), lưu ở file cấu hình riêng của Ferro Board (`app_data_dir/ferro-extensions.json` hoặc `useSettingsStore`) thay vì `ALTER TABLE` phá vỡ tương thích ngược với OpenBoard 0.3.0.
2. **Đồng bộ phiên bản & Quyền Tauri v2:**
   - Cập nhật `0.1.4` tại `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`.
   - Khai báo đầy đủ quyền trong `src-tauri/capabilities/default.json` (đặc biệt quyền HTTP tới `http://localhost:*` / `http://127.0.0.1:*` nếu gọi Local AI từ backend Rust).
3. **Chuẩn UI/UX kép & Song ngữ:**
   - Mọi màn hình/modal mới phải sử dụng CSS Design Tokens để hiển thị đẹp ở cả **Material 3 Expressive** và **Liquid Glass** (Light & Dark), hỗ trợ đầy đủ **Tiếng Việt (`vi`)** và **English (`en`)**.
   - Đăng ký mọi modal/drawer mới vào `usePresentationStore` để giữ nguyên luật **Single-Overlay Mutex**.
4. **Quy tắc triển khai theo từng Stage (Incremental Safety):**
   - Hoàn thành, chạy `cargo test --workspace`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run test` xanh hoàn toàn ở **Stage hiện tại** rồi mới chuyển sang **Stage tiếp theo**.

---

## Stage 1 — Hạng mục 1: MCP Hub & Local AI Helper

### 1.1. 1-Click MCP Config (Cursor, Claude Desktop, Windsurf, VS Code)
- **Backend (`src-tauri/src/commands/mcp.rs`):**
  - `get_mcp_environment()`: tự động dò đường dẫn tuyệt đối tới binary `ferroboard.exe` (CLI/MCP) và đường dẫn file SQLite hiện tại.
  - `generate_mcp_config(client: "cursor" | "claude" | "windsurf" | "vscode")`: trả về chuỗi JSON cấu hình MCP chuẩn (kèm biến môi trường DB nếu cần).
  - `install_mcp_config(client)`: hỗ trợ tự động đọc-gộp-ghi (safe JSON merge, có tạo bản `.bak` trước khi ghi) vào file cấu hình mặc định của từng IDE/App trên Windows (ví dụ `%APPDATA%\Claude\claude_desktop_config.json`, `%USERPROFILE%\.cursor\mcp.json`), hoặc cho phép bấm **Copy JSON** 1 click.
- **Frontend (`Settings -> CLI & MCP`):**
  - Card chọn nhanh Client (icon + tên), nút **Copy Config** và nút **Auto-Configure** (có trạng thái xác nhận thành công / đã cấu hình).

### 1.2. Agent Activity Feed (Trạm theo dõi AI Agent)
- **Backend (`src-tauri/src/commands/agent_feed.rs`):**
  - `list_active_agent_claims()`: truy vấn các task đang bị AI agent giữ (`agent_claim` / `claim_key` trong `ferro-core`).
  - `list_agent_activity(limit)`: lấy danh sách `task_change` gần nhất có nguồn thay đổi từ `cli` / `mcp` / agent.
  - `release_agent_claim(task_id)`: cho phép người dùng chủ động giải phóng claim nếu AI agent bị treo giữa chừng.
- **Frontend (`features/mcp-hub/AgentActivityDrawer.tsx` hoặc tab trong `CLI & MCP` + badge trên Topbar):**
  - Hiển thị trực tiếp các Task AI đang xử lý (kèm nút **Release Claim**), dòng thời gian các thay đổi AI vừa thực hiện, và nút **Hoàn tác (`restore_change`)** nhanh cho từng thay đổi.

### 1.3. Local AI Helper (Ollama / LM Studio — 100% Privacy & Offline)
- **Backend (`src-tauri/src/commands/local_ai.rs`):**
  - Gọi HTTP từ Rust (dùng `reqwest` hoặc HTTP client nhẹ, timeout rõ ràng `30s`) tới endpoint người dùng cấu hình (mặc định Ollama `http://127.0.0.1:11434/api/chat` hoặc OpenAI-compatible LM Studio `http://127.0.0.1:1234/v1/chat/completions`) — tránh lỗi CORS trên WebView2.
  - `test_local_ai_connection(config)`: kiểm tra kết nối và lấy danh sách model hiện có trên máy.
  - `ai_breakdown_task(task_id)`: gửi tiêu đề + mô tả Task cho model local với system prompt ép trả về JSON mảng 3–7 subtasks ngắn gọn; parse an toàn (có fallback tách dòng nếu model trả markdown list).
  - `ai_weekly_summary(project_id, cycle_id?)`: gom các task hoàn thành trong 7 ngày qua (hoặc trong Cycle) và sinh bản tóm tắt tiến độ dạng Markdown để người dùng copy báo cáo.
- **Frontend:**
  - Cấu hình trong `Settings -> Local AI` (bật/tắt, Provider Preset Ollama/LM Studio, Base URL, Model name, nút *Test Connection*).
  - Trong `TaskDetailPanel` (mục Subtasks): nút **"Chẻ nhỏ bằng AI (AI Breakdown)"** → hiển thị danh sách subtask đề xuất cho người dùng tick chọn trước khi lưu thật vào DB.
  - Trong `Overview` / `Cycles`: nút **"Tổng hợp báo cáo AI"** → mở modal hiển thị bản tóm tắt kèm nút Copy Markdown.
- **Edge Cases cần chặn:**
  - Nếu Ollama/LM Studio chưa bật hoặc timeout → hiển thị thông báo hướng dẫn thân thiện, tuyệt đối không làm treo UI.

---

## Stage 2 — Hạng mục 2: Task Dependencies & Folder Bundle

### 2.1. Task Dependencies (`Blocks` / `Blocked by` / `Relates to`)
- **Backend (`src-tauri/src/commands/links.rs`):**
  - Tận dụng trực tiếp bảng `item_link` đã có sẵn trong `crates/ferro-core`.
  - Expose các command: `list_task_links(task_id)`, `add_task_link(from_id, to_id, link_type)`, `remove_task_link(link_id)`.
  - **Chặn vòng lặp phụ thuộc (Cycle Detection):** Khi thêm quan hệ `blocks` / `blocked_by`, chạy DFS kiểm tra trước ở Rust để cấm `A blocks B` và `B blocks A` (hoặc tự chặn chính nó `A blocks A`), trả về lỗi rõ ràng.
- **Frontend:**
  - Trong `TaskDetailPanel`: thêm mục **Liên kết / Dependencies** cho phép tìm kiếm task khác trong project để gắn `Blocks`, `Blocked by`, hoặc `Relates to`; click vào link để nhảy thẳng sang task đó.
  - Trên **Kanban Card**: hiển thị badge nhỏ cảnh báo đỏ/cam (`Blocked`) nếu task có ít nhất 1 task chặn chưa hoàn thành (`status != done`).
  - **Cảnh báo thông minh khi kéo thả:** Khi người dùng kéo một task đang bị `Blocked` sang cột `In Progress`, hiển thị Toast cảnh báo nhẹ (*"Task này đang bị chặn bởi OB-xx"*) — vẫn cho phép kéo (non-blocking UX) để không gây ức chế.

### 2.2. Folder Bundle Export / Import (Kèm toàn bộ Attachments)
- **Backend (`src-tauri/src/commands/transfer.rs`):**
  - Tận dụng cơ chế folder bundle đã có trong `crates/ferro-core/src/transfer.rs`.
  - Expose: `export_folder_bundle(target_dir)` và `import_folder_bundle(source_dir)`.
  - **An toàn đường dẫn (Security):** Kiểm tra `source_dir` hợp lệ (có manifest/JSON v17), ngăn chặn path traversal (`../`) khi copy file đính kèm vào thư mục `attachments/`.
- **Frontend (`Settings -> Backups & Data`):**
  - Bổ sung 2 nút cạnh Export JSON hiện tại: **Xuất gói thư mục (Export Folder Bundle)** và **Nhập gói thư mục (Import Folder Bundle)** dùng Tauri Folder Dialog, hiển thị rõ số lượng project, task và file đính kèm đã xuất/nhập.

---

## Stage 3 — Hạng mục 3: Task Templates & Recurring Tasks

### 3.1. Task Templates (Mẫu công việc)
- **Lưu trữ (`app_data_dir/templates.json` qua `src-tauri/src/commands/templates.rs`):**
  - Schema `TaskTemplate`: `id`, `name`, `description_markdown`, `default_priority`, `default_labels[]`, `default_subtasks[]`.
  - Tích hợp sẵn 3 mẫu mặc định (có bản dịch `vi`/`en`): **Bug Report**, **Feature Spec**, **Kế hoạch nội dung (Content Plan)**.
- **Frontend:**
  - Quản lý (Tạo / Sửa / Xóa) mẫu trong `Settings -> Templates` (hoặc nút *Lưu làm mẫu* ngay từ một Task hiện có trong `TaskDetailPanel`).
  - Trong hộp thoại **Tạo Task mới** (và Quick Capture): thêm dropdown **"Chọn từ mẫu / From Template"** — chọn xong tự điền sẵn mô tả Markdown, mức ưu tiên, nhãn và tự tạo luôn danh sách Subtasks sau khi lưu Task.

### 3.2. Recurring Tasks (Công việc lặp lại)
- **Lưu trữ (`app_data_dir/recurrence.json` ánh xạ theo `task_id`):**
  - Schema `RecurrenceRule`: `frequency` (`daily` | `weekly` | `monthly`), `interval` (mặc định `1`), `next_due_date`, `last_generated_for_completion_at` (chống tạo trùng).
- **Cơ chế kích hoạt an toàn (Idempotent Trigger):**
  - Khi một Task có `RecurrenceRule` chuyển trạng thái sang `done` (từ bất kỳ đâu: kéo thả Board, tick List, hoặc `TaskDetailPanel`):
    - Kiểm tra `last_generated_for_completion_at` để đảm bảo **không sinh trùng nhiều thẻ** nếu người dùng lỡ kéo ra rồi kéo lại `done`.
    - Tự động tạo 1 Task mới (clone tiêu đề, mô tả, labels, priority, subtasks ở trạng thái chưa làm) với `due_date` cộng thêm theo chu kỳ lặp, đặt ở cột đầu tiên (`To Do` / `Backlog`), đồng thời chuyển `RecurrenceRule` sang Task mới tạo.
    - Hiện Toast thông báo kèm nút **Undo** nếu người dùng muốn hủy thẻ vừa tự sinh.
- **Frontend:**
  - Trong `TaskDetailPanel`: thêm mục **Lặp lại / Repeat** (Không lặp / Hàng ngày / Hàng tuần / Hàng tháng).
  - Trên **Kanban Card & Calendar View**: hiển thị icon lặp lại (`↻`) tinh tế cạnh ngày đến hạn.

---

## Stage 4 — Hạng mục 4: Insights & Analytics Dashboard

### 4.1. Backend Aggregation (`src-tauri/src/commands/insights.rs`)
- Viết hàm tổng hợp nhanh trực tiếp bằng SQLite query trên `ferro-core` (không tải toàn bộ dữ liệu thô lên JS để tính):
  - `get_cycle_burndown(cycle_id)`: trả về chuỗi điểm theo ngày (`date`, `ideal_remaining`, `actual_remaining`) từ ngày bắt đầu đến kết thúc Cycle.
  - `get_time_analytics(project_id?, range_days: 7 | 30 | 90)`: tổng thời gian theo từng Project, từng Label, và tổng số phiên Pomodoro đã hoàn thành.
  - `get_activity_heatmap(year_or_days: 180)`: đếm số Task hoàn thành + số phút làm việc mỗi ngày để vẽ biểu đồ nhiệt (Activity Heatmap).

### 4.2. Frontend (`features/insights/InsightsView.tsx`)
- Thêm mục **Insights / Thống kê** vào Sidebar (giữa `Cycles` và `Calendar`) và Command Palette.
- **Giao diện đẹp chuẩn M3 Expressive & Liquid Glass (dùng SVG nhẹ / Recharts tùy biến theo CSS token, không kéo thư viện nặng):**
  1. **KPI Summary Cards (4 thẻ trên cùng):** Tổng việc hoàn thành tuần này, Tổng giờ làm việc (Time Tracking + Pomodoro), Chuỗi ngày đều tay (Current Streak), Tỷ lệ hoàn thành Cycle hiện tại.
  2. **Cycle Burndown Chart:** Chọn Cycle từ dropdown → vẽ đường tiến độ lý tưởng (nét đứt) vs thực tế (nét liền theo Accent Color), hover hiện tooltip chi tiết.
  3. **Time Distribution:** Biểu đồ cột/thanh ngang phân bổ thời gian theo Project & Label (dùng `tabular-nums`).
  4. **Productivity Heatmap (kiểu GitHub):** Lưới ô vuông 6 tháng gần nhất tô đậm dần theo mức độ hoàn thành công việc mỗi ngày, tương thích tốt cả Light & Dark.

---

## 5. Chiến lược Kiểm thử Toàn diện (QA & Self-Verification)

Sau khi hoàn thành cả 4 Stage, chạy đủ 3 tầng kiểm thử:

### Tầng 1: Unit & Integration Tests
- `cargo test --workspace`: bổ sung unit test cho:
  - Cycle Detection ở `add_task_link` (chặn `A -> B -> A`).
  - Idempotency của Recurring Task (chống tạo trùng).
  - JSON merge an toàn của `install_mcp_config`.
  - Aggregation query của `get_cycle_burndown` và `get_activity_heatmap`.
- `npm --prefix frontend run typecheck && npm --prefix frontend run test && npm --prefix frontend run build`.

### Tầng 2: E2E Desktop Testing bằng `agent-desktop` (DB cô lập)
Chụp ảnh bằng chứng vào `test-artifacts/screenshots/v0.1.4/`:
1. **MCP Hub & Local AI:** Mở `Settings -> CLI & MCP`, kiểm tra tạo JSON config cho Cursor/Claude; mở `Agent Activity Feed` sau khi chạy 1 lệnh từ `ferroboard.exe` CLI; mở `Settings -> Local AI` kiểm tra thông báo graceful khi chưa bật Ollama (`01_mcp_hub.png`).
2. **Dependencies & Folder Bundle:** Gắn `OB-1 blocks OB-2`, kiểm tra badge `Blocked` trên `OB-2`, kéo `OB-2` sang `In Progress` xác nhận hiện Toast cảnh báo; chạy **Export Folder Bundle** ra `test-artifacts/bundle-export/` và xác nhận có đủ file JSON + thư mục `attachments/` (`02_dependencies.png`).
3. **Templates & Recurring:** Tạo Task mới từ mẫu *Bug Report* xác nhận tự điền Markdown + Subtasks; gắn lặp lại `Hàng tuần` cho 1 Task, đánh dấu `Done` → xác nhận tự sinh Task kế tiếp với `due_date + 7 ngày` (`03_templates_recurring.png`).
4. **Insights Dashboard:** Mở màn hình **Insights** ở cả **Material 3 Expressive** và **Liquid Glass** (Light & Dark), xác nhận KPI cards, Cycle Burndown, Time Distribution và Heatmap hiển thị sắc nét, không tràn layout (`04_insights_m3.png`, `05_insights_glass.png`).

### Tầng 3: Dọn dẹp & Đóng gói
- Dọn sạch process test, xóa `test-artifacts/` sau khi kiểm tra xong (copy ảnh đẹp vào `docs/screenshots/` nếu cập nhật README).
- Cập nhật `README.md` mục tính năng mới của `v0.1.4`.
- Chạy `cd src-tauri; npx --yes @tauri-apps/cli@2 build` để xác nhận build đóng gói `.msi` / `-setup.exe` thành công không lỗi.