# Ferro Board v1.3.0 — Autonomous AI, MCP Pet & DevOps Powerhouse Plan

> **Workspace:** `D:\Project\Ferro Board`  
> **Target Version:** `1.3.0` (nâng cấp từ `1.2.0`, hoàn thiện chuỗi tiến hóa `v1.1.0 → v1.2.0 → v1.3.0`)  
> **Trọng tâm:** **(1) Unified AI Provider Hub** (Local AI Ollama/LM Studio + BYOK Cloud API Gemini/Claude/ChatGPT kèm hướng dẫn kết nối trực quan), **(2) `ferro-mcp.exe` + Local Bridge + Bộ Test MCP 3 Tầng** (Antigravity, Claude Code, Codex), **(3) Pet Chat 2 Chiều & AI Agent Mission Control (Human-in-the-Loop)**, **(4) AI Architect (Docs/Spec → Project Graph)**, và **(5) Git-Driven & Power Automations (Safe CLI Hooks & Webhooks)**.

---

## 0. Nguyên tắc An toàn, Kiến trúc & Coding Hygiene (Bắt buộc cho mọi Stage)

1. **Đồng bộ phiên bản `1.3.0`:** Cập nhật đồng bộ tại `package.json`, `src-tauri/tauri.conf.json`, và `src-tauri/Cargo.toml` (kèm crate mới `ferro-mcp`).
2. **Bảo toàn 100% `OpenBoard.sqlite` & Export v17:**
   - Tuyệt đối không `ALTER TABLE` phá vỡ 20 bảng lõi.
   - Dữ liệu mở rộng mới của v1.3.0 lưu ở bảng phụ `ferro_*` (`CREATE TABLE IF NOT EXISTS`): `ferro_agent_runs`, `ferro_agent_steps`, `ferro_pet_chat_history`, `ferro_git_automation_state`, `ferro_cli_hook_trust`.
   - Mọi API key (Gemini, Claude, OpenAI) và Webhook Secret/Token **bắt buộc lưu trong Windows Credential Manager (`keyring`)**, tuyệt đối không ghi plain text vào SQLite, file JSON hay log runtime.
3. **Tận dụng skill `ponytail` có kiểm soát:**
   - Kích hoạt 4 skill: **`material-expressive-skill`**, **`apple-design`**, **`agent-desktop`**, và **`ponytail`**.
   - Dùng `ponytail` để tổ chức gọn gàng các module mới (`AiProvider`, `McpBridge`, `PetChatController`, `AiArchitect`, `SafeCliRunner`); **không** tự ý refactor lan sang các module v1.0–v1.2 đang ổn định.
4. **Chuẩn Windows 10/11, React 19 & Song ngữ:**
   - Đầy đủ **4 tổ hợp giao diện** (`Liquid Glass` / `M3 Expressive` × `Dark` / `Light`), **song ngữ `vi` / `en`**, gắn `data-tour-id` cho Changelog Demo Engine.
   - Selector Zustand v5 trả primitive hoặc bọc `useShallow`; chỉ animate thuộc tính GPU (`transform`, `opacity`, `clip-path`).
5. **Triển khai cuốn chiếu:** Chạy xanh `cargo test --workspace`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run test`, và `npm --prefix frontend run build` sau mỗi Stage.

---

## Stage 1 — Unified AI Provider Hub (Local AI + BYOK Cloud API + Hướng dẫn Kết nối)

### 1.1. Tầng `AiProvider` Thống nhất trong Rust (`src-tauri/src/ai/`)
- Xây dựng trait `AiProvider` hỗ trợ streaming & structured JSON cho cả 2 nhóm:
  1. **Local AI:** **Ollama** (`http://127.0.0.1:11434`) & **LM Studio** (`http://127.0.0.1:1234/v1`) — tự động quét danh sách model đang có trên máy.
  2. **BYOK Cloud API (API của người dùng):** **Google Gemini** (Gemini API), **Anthropic Claude**, và **OpenAI (ChatGPT)**.
- Lưu cấu hình provider đang chọn (`active_provider`, `model`, `base_url`) trong AppData; lưu API key bảo mật trong OS `keyring` (redacted 100% khỏi mọi log lỗi).

### 1.2. Giao diện `Settings -> AI & Kết nối` kèm Hướng dẫn Trực quan (VI/EN)
- Chia rõ 3 tab/khối trong `Settings -> AI & Kết nối`:
  1. **MCP Agents (Antigravity, Claude Code, Codex)** *(chi tiết ở Stage 2)*.
  2. **Local AI (Ollama / LM Studio):** Chọn preset, ô nhập Endpoint, dropdown chọn Model, nút **Kiểm tra kết nối (Test Connection)** hiển thị độ trễ (ms), kèm khung **Hướng dẫn cài đặt nhanh 3 bước** (cách tải Ollama/LM Studio, kéo model nhẹ khuyến nghị, bật server cục bộ).
  3. **API của bạn (BYOK — Gemini / Claude / ChatGPT):** Thẻ chọn nhà cung cấp, ô nhập API Key (có nút ẩn/hiện, lưu vào `keyring`), chọn Model, nút **Kiểm tra kết nối**, kèm **Hướng dẫn lấy & gắn API Key rõ ràng từng bước** (link trang tạo key chính thức + lưu ý bảo mật lưu cục bộ trên máy).

---

## Stage 2 — `ferro-mcp.exe` (Stdio MCP Server) & Local Authenticated Bridge

### 2.1. Binary Cầu nối Độc lập `ferro-mcp.exe` (`crates/ferro-mcp/`)
- Tách thành binary Rust riêng trong workspace (khởi động `< 5ms`), giao tiếp chuẩn **MCP JSON-RPC 2.0 qua `stdio`**.
- **Quy tắc sống còn:** Tuyệt đối **0 byte log/debug ra `stdout`** (100% log đẩy sang `stderr` hoặc file log riêng trong AppData) để không bao giờ làm gãy gói tin MCP của Antigravity, Claude Code hay Codex.

### 2.2. Local Authenticated Bridge & WAL Fallback (`src-tauri/src/mcp_bridge.rs`)
- Khi Ferro Board GUI đang chạy: bật local HTTP/IPC bridge tại `127.0.0.1:<random_port>` kèm **random Bearer Token** ghi vào `%LOCALAPPDATA%\FerroBoard\mcp-bridge.json` (tự xóa khi thoát app).
- `ferro-mcp.exe` chuyển tiếp lệnh qua Bridge → Ferro Board thực thi trong `VaultContext` hiện tại → phát `FerroDomainEvent` cập nhật **UI & Pet real-time `< 50ms`**.
- **Fallback khi GUI đang đóng:** Các lệnh đọc/ghi Task & Docs vẫn thao tác thẳng vào `OpenBoard.sqlite` chế độ WAL (`busy_timeout = 5000ms`), còn lời nhắn cho Pet được xếp vào hàng đợi để bật lên ngay khi mở app.

### 2.3. Bộ MCP Tools Chuẩn Phẳng (Tương thích Gemini, Claude, GPT)
- Toàn bộ JSON Schema phẳng (tránh `oneOf`/`anyOf` lồng sâu):
  - **Giao tiếp qua Pet:** `ferro_pet_say` (nói + đổi `mood` + chip `[[CODE]]`), `ferro_pet_ask` (hỏi người dùng qua bong bóng Pet có nút chọn nhanh / ô trả lời, chờ phản hồi có timeout), `ferro_pet_status` (đổi trạng thái/tiến độ %).
  - **Theo dõi & Thao tác công việc:** `ferro_workspace_briefing`, `ferro_task_list`, `ferro_task_get`, `ferro_task_upsert`, `ferro_focus_control`, `ferro_docs_read`.
  - **Mission Control:** `ferro_agent_claim_task`, `ferro_agent_report_step`, `ferro_agent_submit_review`, `ferro_agent_get_feedback`.
- **1-Click Config Installer trong Settings:** Tự merge cấu hình chuẩn cho **Antigravity** (`mcp_config.json`), **Claude Code** (`.mcp.json`), **Codex** (`~/.codex/config.toml`) kèm nút **Test MCP ngay trong app** (spawn `ferro-mcp.exe`, chạy handshake và cho Pet nhảy lên chào xác nhận).

---

## Stage 3 — Pet Chat 2 Chiều & AI Agent Mission Control (Human-in-the-Loop)

### 3.1. Giao diện Chat Trực tiếp với Pet (`PetChatPopover.tsx`)
- Bấm vào Pet (cả khi đậu trong App lẫn khi nổi **Always-on-Top**) để mở khung **Pet Chat** gọn gàng (Liquid Glass / M3 Expressive):
  - **Chat với AI (Local AI hoặc BYOK API):** Hỏi đáp tự nhiên về công việc hôm nay (*"Hôm nay nên làm gì trước?"*, *"Tóm tắt tiến độ dự án FB"*, *"Tạo giúp tôi 3 task ôn thi ngày mai"*). Pet tự động lấy ngữ cảnh gọn của Vault hiện tại (Top Focus, Overdue, Docs outline) và hỗ trợ thực thi hành động nhanh (có xác nhận nhẹ) ngay trong khung chat.
  - **Hỏi – Đáp 2 chiều với MCP Agent (`ferro_pet_ask`):** Khi Antigravity / Claude Code / Codex gọi `ferro_pet_ask`, Pet tự bật bong bóng kèm nút chọn nhanh hoặc ô nhập trả lời → gửi kết quả tức thì về cho Agent đang chờ.
  - **An toàn Windows Focus & IME:** Khi mở ô nhập Chat trên cửa sổ phụ `companion`, tự động cấp focus tạm thời cho cửa sổ để gõ tiếng Việt UniKey/EVKey mượt mà, và nhả focus khi đóng popover.

### 3.2. AI Agent Mission Control (`frontend/src/features/mission-control/MissionControlView.tsx`)
- Màn hình tập trung theo dõi toàn bộ AI Agent đang chạy trong Vault hiện tại:
  - Danh sách phiên chạy (`running`, `waiting_user`, `needs_review`, `approved`), timeline log từng bước (`ferro_agent_steps`).
  - **Local Git Diff Viewer:** Đọc trực tiếp diff từ `.git` cục bộ của nhánh/commit liên quan ngay trong thẻ Review.
  - **Human-in-the-Loop:** Nút **Approve** (đẩy thẻ sang `Done` + kích hoạt hook hậu kiểm) và **Trả về sửa tiếp** (nhập góp ý lưu lại để Agent đọc qua `ferro_agent_get_feedback`).

---

## Stage 4 — AI Architect (Docs/Spec → Full Project Graph)

### 4.1. Luồng Chuyển đổi Spec → Graph (`frontend/src/features/architect/`)
- Chọn trực tiếp 1 tài liệu từ **Local Markdown Docs Hub** (đọc `ferro_doc_outline_cache` v1.2) hoặc dán đoạn mô tả/PRD bất kỳ.
- Gọi **Unified AI Provider** (Local AI hoặc BYOK API đang bật) với prompt có cấu trúc + **JSON Repair** (xử lý markdown fence / trailing comma của model nhỏ 7B–8B) + **Rust Schema Validator**.

### 4.2. Dry-Run Preview & 1 Transaction Nguyên tử
- Tuyệt đối không ghi thẳng kết quả AI vào DB: hiển thị màn hình **Dry-Run Preview** dạng cây **Epic → Tasks → Subtasks → Dây nối `Blocks` → Ước lượng ngày Gantt** (tự động kiểm tra chống chu trình vòng).
- Người dùng được sửa tên, bỏ tick thẻ thừa rồi bấm **Áp dụng** → ghi toàn bộ trong **1 SQLite Transaction + 1 bước Undo duy nhất** (tùy chọn tự chèn ngược chip sống `[[CODE]]` về đúng dòng trong file `.md` gốc).

---

## Stage 5 — Git-Driven Automations & Power Automations (Safe CLI Hooks & Webhooks)

### 5.1. Git-Driven Automations (100% Offline)
- Nối `FerroDomainEvent::GitHeadChanged` và `GitCommitDetected` (v1.1) vào Rule Engine:
  - Checkout nhánh chứa mã thẻ (`feat/fb-42-...`) → tự chuyển thẻ sang **In Progress**.
  - Commit nhắc mã thẻ → tự ghi log hoạt động.
  - Merge nhánh vào nhánh chính (`main` / `master`) → tự chuyển thẻ sang **Done** hoặc **Needs Review**.
- **Chống bão `git pull` / `git rebase`:** Lưu `last_processed_oid` theo từng `(vault_id, repo_path)` trong `ferro_git_automation_state`, gom debounce và chỉ kích hoạt trên commit mới phát sinh.

### 5.2. Power Automations (Safe CLI Hooks & Webhooks)
- **Local CLI / Script Hooks (`src-tauri/src/safe_cli.rs`):**
  - **Chống Command Injection:** Truyền toàn bộ ngữ cảnh (`FERRO_TASK_ID`, `FERRO_TASK_TITLE`, `FERRO_VAULT_ID`, `FERRO_BRANCH`) qua **Environment Variables** hoặc mảng `argv` riêng — tuyệt đối không nối chuỗi vào `cmd /C`.
  - **Chống RCE xuyên thiết bị Sync:** Mọi CLI Hook đồng bộ từ máy khác mặc định ở trạng thái **`Chưa tin cậy / Đang tắt`** cho đến khi người dùng trên máy hiện tại bấm **Tin cậy & Bật** (lưu SHA-256 hash nội dung lệnh theo máy tại `ferro_cli_hook_trust`).
  - Có **timeout cứng (mặc định 30s)**, kill sạch process tree khi hủy, và hiển thị `stdout`/`stderr` trực tiếp trong Nhật ký Automation.
- **Webhook Actions:** Preset chuẩn cho **Telegram, Discord, Slack** và Custom JSON; lưu Bot Token / Webhook URL trong OS `keyring`; hỗ trợ bounded retry (tối đa 3 lần, exponential backoff).

---

## Stage 6 — Interactive Changelog `v1_3.ts`, Bộ Test MCP 3 Tầng & Kiểm toán (`agent-desktop`)

### 6.1. Interactive Changelog `v1_3.ts` (Ephemeral RAM Sandbox — 0% Phụ thuộc)
- Bổ sung mốc **`v1.3.0`** kèm kịch bản Demo chạy hoàn toàn trên RAM (không cần cài sẵn Ollama, API key hay repo Git thật):
  1. **Pet Chat & MCP Q&A Demo:** Giả lập Agent hỏi qua Pet và người dùng bấm trả lời.
  2. **AI Architect Demo:** Giả lập bóc tách Spec mẫu thành cây Task + Dependency trên Dry-Run Preview.
  3. **Mission Control & Git Automation Demo:** Giả lập Agent nộp Diff vào *Needs Review* và sự kiện Merge nhánh.

### 6.2. Chiến lược Kiểm thử MCP 3 Tầng (Bắt buộc PASS 100%)
- **Tầng 1 — Automated MCP Protocol Harness (`cargo test` + integration test):**
  - Spawn trực tiếp `ferro-mcp.exe`, chạy trọn chuỗi JSON-RPC (`initialize` → `notifications/initialized` → `tools/list` → `tools/call`).
  - Xác minh: `stdout` 100% JSON-RPC sạch (0 byte log rác), schema phẳng hợp lệ, chạy song song **3 kết nối đồng thời** (giả lập Antigravity + Claude Code + Codex), test đổi Vault nóng (`switch_vault`) không ghi nhầm dữ liệu, và test đủ 2 trạng thái *GUI đang mở* vs *GUI đang đóng*.
- **Tầng 2 — Live UI + Pet E2E Test (MCP Client thật + `agent-desktop`):**
  - Bật Ferro Board trên DB cô lập → MCP harness gọi `ferro_pet_say`, `ferro_pet_status`, `ferro_pet_ask`, `ferro_agent_submit_review` → `agent-desktop` kiểm chứng Pet hiện đúng nội dung, bấm trả lời trên bong bóng Pet và xác nhận MCP Client nhận về đúng chuỗi phản hồi.
- **Tầng 3 — Real Client Smoke Test trên máy (Antigravity / Codex CLI):**
  - Chạy 1-Click Config cho Antigravity, thực hiện lệnh thực tế *"Kiểm tra việc hôm nay rồi báo qua Pet"* để xác nhận vòng lặp đầu-cuối ngoài đời thật.

### 6.3. Visual Audit & Đóng gói `v1.3.0`
- Chụp đủ 6 ảnh bằng chứng vào `test-artifacts/screenshots/v1.3.0/`:
  1. `01_ai_settings_local_byok_guides.png` (Settings AI với Local AI, BYOK Gemini/Claude/ChatGPT & hướng dẫn kết nối).
  2. `02_mcp_hub_1click_and_test.png` (MCP Hub 1-Click cho Antigravity/Claude Code/Codex + kết quả Test MCP).
  3. `03_pet_chat_and_mcp_ask.png` (Khung Pet Chat 2 chiều + bong bóng `ferro_pet_ask` từ Agent).
  4. `04_mission_control_diff_review.png` (Mission Control với log Agent, Local Git Diff & nút Approve/Reject).
  5. `05_ai_architect_dryrun_graph.png` (AI Architect Dry-Run Preview cây Epic/Task/Dependency).
  6. `06_git_cli_automations_and_changelog.png` (Rule Git/CLI/Webhook + Changelog v1.3.0 Sandbox Demo).
- Xác nhận `app-runtime.log` sạch (0 panic, 0 lỗi IPC, 0 rò rỉ API key), đóng sạch mọi cửa sổ phụ & tiến trình `ferro-mcp.exe` khi Quit, dọn `test-artifacts/` và đóng gói bản `v1.3.0`.