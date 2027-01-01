# Ferro Board v1.2.0 — All-in-One Local Workspace Implementation Plan

> **Workspace:** `D:\Project\Ferro Board`
>
> **Target Version:** `1.2.0` (nâng cấp từ `1.1.0`, bước thứ 2 trong chuỗi `v1.1.0 → v1.2.0 → v1.3.0`)
>
> **Trọng tâm:** **(1) Multi-Vaults Engine & Giao diện Vault Switcher (`Ctrl+Shift+W`)**, **(2) Virtual Table / Spreadsheet View (120fps)**, **(3) Local Markdown Docs Hub với Trình soạn thảo Block kiểu Notion (đồng bộ 2 chiều `.md` + Doc ↔ Task)**, **(4) Spatial Whiteboard** (Frames, Sticky Notes, Images), và **(5) Cập nhật Interactive Changelog `v1_2.ts` & Đóng móng cho AI Architect v1.3.0**.

---

## 0. Nguyên tắc An toàn, Kiến trúc & Coding Hygiene (Bắt buộc cho mọi Stage)

1. **Đồng bộ phiên bản `1.2.0`:** Cập nhật đồng bộ tại `package.json`, `src-tauri/tauri.conf.json`, và `src-tauri/Cargo.toml`.
2. **Bảo toàn 100% `OpenBoard.sqlite` & Export v17:**
   - Tuyệt đối không `ALTER TABLE` phá vỡ 20 bảng lõi.
   - Dữ liệu mở rộng mới của v1.2.0 lưu ở bảng phụ `ferro_*` (`CREATE TABLE IF NOT EXISTS`): `ferro_table_views`, `ferro_doc_links`, `ferro_doc_outline_cache`, `ferro_canvas_items`, `ferro_canvas_edges`.
   - Danh sách Vault lưu tại file trung tâm `app_data_dir/vaults-registry.json` (tách biệt hoàn toàn khỏi DB của từng Vault).
3. **Tận dụng skill `ponytail` có kiểm soát:**
   - Kích hoạt 4 skill: **`material-expressive-skill`**, **`apple-design`**, **`agent-desktop`**, và **`ponytail`**.
   - Dùng `ponytail` để giữ các module mới (`VaultManager`, `VirtualTableEngine`, `NotionBlockSerializer`, `CanvasState`) gọn gàng, sạch boilerplate; **không** refactor lan sang các module v1.0 / v1.1 đang ổn định.
4. **Chuẩn Windows 10/11, React 19 & Song ngữ:**
   - Mọi màn hình mới tuân thủ đủ **4 tổ hợp giao diện** (`Liquid Glass` / `M3 Expressive` × `Dark` / `Light`), **song ngữ `vi` / `en`**, và gắn `data-tour-id` đầy đủ cho Changelog Demo Engine.
   - Selector Zustand v5 trả về primitive hoặc bọc `useShallow`; chỉ animate thuộc tính GPU (`transform`, `opacity`, `clip-path`).
5. **Triển khai cuốn chiếu:** Chạy xanh `cargo test --workspace`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run test`, và `npm --prefix frontend run build` sau mỗi Stage.

---

## Stage 1 — Multi-Vaults Engine & Giao diện Vault Switcher (`Ctrl+Shift+W`)

### 1.1. Hot-Swap `VaultManager` trong Rust (`src-tauri/src/vault.rs`)
- Mở rộng `VaultContext` (đã đóng móng từ v1.1.0) thành `VaultManager` hỗ trợ quản lý nhiều Vault độc lập (`vaults-registry.json`): mỗi Vault có `id`, `name`, `icon`, `accent_color`, `root_dir`, `db_path`, `attachments_dir`, `backups_dir`, `sync_config`, `last_opened_at`.
- **Quy trình `switch_vault(target_vault_id)` nguyên tử (Chống rò rỉ lock & lẫn dữ liệu):**
  1. Tạm dừng File Watcher (Docs/Git), Zero-Server Sync, Automations và Pomodoro của Vault cũ (tự lưu log thời gian đang chạy nếu có).
  2. Chạy `PRAGMA wal_checkpoint(TRUNCATE)` và đóng sạch connection pool của Vault cũ (tuyệt đối không giữ `RwLockGuard` qua `.await`).
  3. Mở kết nối SQLite + chạy migration bảng phụ `ferro_*` cho Vault đích, nạp cấu hình Accent Color & Sync riêng của Vault đó.
  4. Cập nhật ngữ cảnh **MCP Hub** (`active_vault_id`) để AI Agent luôn thao tác đúng Vault đang mở.
  5. Phát `FerroDomainEvent::VaultSwitched { vault_id }` → Tauri Event `ferro:vault-switched` đồng bộ lại toàn bộ cửa sổ (`main`, `widget`, `quick-capture`, `drop-shelf`) và xóa sạch Undo Stack trong RAM.

### 1.2. Giao diện Vault Switcher (`VaultSwitcherModal.tsx` & Sidebar Pill)
- **Sidebar Vault Pill:** Đặt ở đỉnh Sidebar (thay thế hoặc tích hợp ngay dưới tiêu đề app), hiển thị **Icon + Tên Vault + Chấm màu Accent**; click mở nhanh dropdown hoặc phím tắt **`Ctrl+Shift+W`** mở **Vault Switcher Modal** (render qua Portal).
- **Vault Switcher Modal (Liquid Glass / M3 Expressive):**
  - Ô tìm kiếm nhanh Vault + điều hướng bàn phím `↑ / ↓ / Enter`.
  - Danh sách thẻ Vault trực quan: hiển thị Icon, màu Accent, đường dẫn thư mục, số lượng Project / Task đang mở, và huy hiệu trạng thái Sync.
  - **Hành động quản lý:** Nút **`+ Tạo Vault mới`** (chọn tên, icon, màu Accent, thư mục lưu), **`Mở thư mục Vault có sẵn`**, **`Đổi tên / Đổi màu`**, và **`Gỡ khỏi danh sách`** (không xóa file trên ổ cứng trừ khi người dùng xác nhận rõ).

---

## Stage 2 — Virtual Table / Spreadsheet View (120fps)

### 2.1. Virtual Grid & Tích hợp `FieldAdapter` (`frontend/src/features/table/TableView.tsx`, `React.lazy`)
- Thêm tab **Bảng dữ liệu (Table)** trên thanh điều hướng chính, dùng virtualization cho cả hàng (hỗ trợ mượt **2.000+ dòng**) lẫn cuộn ngang nhiều cột.
- Cắm trực tiếp vào hàm **batch-load Custom Fields** (`get_custom_fields_for_tasks`) từ v1.1.0 để hiển thị đồng bộ:
  - Cột hệ thống: `Code`, `Title` (ghim cố định bên trái — **Sticky Column**), `Status`, `Priority`, `Due Date`, `Cycle`, `Labels`.
  - Cột tùy biến: `Number`, `Currency`, `Select`, `Multi-select`, `Checkbox`, `URL`, `Progress`, `Date Range`.
- Lưu cấu hình hiển thị cột (ẩn/hiện, thứ tự, độ rộng cột khi kéo resize) theo từng Project vào `ferro_table_views`.

### 2.2. Thao tác Bàn phím Chuẩn Excel & Inline Edit
- Hỗ trợ di chuyển ô bằng `↑ ↓ ← →`, `Tab` / `Shift+Tab`, bấm `Enter` hoặc gõ thẳng để sửa ô tại chỗ, `Esc` hủy sửa.
- **IME-Safe (UniKey/EVKey):** Khi đang gõ tiếng Việt (`isComposing === true`), không để phím mũi tên/Enter cắt ngang chuỗi đang gõ; mọi thao tác sửa đều gắn `ReloadGuard` và hỗ trợ **Undo (`Ctrl+Z`)**.

### 2.3. Group By & Footer Aggregation
- Thanh công cụ bảng cho phép **Group By** theo `Status`, `Priority`, `Cycle`, hoặc bất kỳ trường `Select` nào (có nút thu gọn/mở rộng từng nhóm).
- **Chân nhóm & Chân bảng (Footer Row):** Cho phép chọn phép tính nhanh cho từng cột số/tiền tệ/tiến độ: **`Sum`**, **`Avg`**, **`Min`**, **`Max`**, **`Count`**, hoặc **`% Hoàn thành`** (`tabular-nums`).

---

## Stage 3 — Local Markdown Docs Hub & Trình soạn thảo Block kiểu Notion

### 3.1. Kiến trúc Trình soạn thảo Block kiểu Notion (`frontend/src/features/docs/NotionBlockEditor.tsx`)
- Xây dựng trình soạn thảo WYSIWYG dạng Block hiện đại (dùng nền **TipTap / ProseMirror** hoặc engine tương đương nhẹ, lazy-loaded) mang lại cảm giác gõ mượt như Notion trên cả 4 theme:
  - **Slash Command Menu (`/`):** Gõ `/` ở đầu dòng mở menu kính nổi chọn nhanh Block:
    - *Văn bản & Cấu trúc:* `Heading 1 / 2 / 3`, `Bullet List`, `Numbered List`, `To-do Checklist`, `Toggle List (Khối đóng mở)`, `Quote`, `Divider`.
    - *Nâng cao:* `Callout Box` (chọn icon + màu nền), `Code Block` (syntax highlight + chọn ngôn ngữ), `Simple Table`, `Image` (dán `Ctrl+V` nén WebP dùng lại pipeline v1.0).
    - *Liên kết Ferro:* `/task` (tạo Task mới hoặc nhúng chip Task sống `[[FB-42]]`).
  - **Block Handle & Floating Toolbar:**
    - Di chuột vào mép trái mỗi block hiện nút **`+`** (thêm block) và **`⋮⋮` Drag Handle** (kéo thả đổi thứ tự block mượt mà hoặc bấm để đổi loại block / nhân bản / xóa).
    - Bôi đen chữ hiện **Floating Formatting Bar** (In đậm, Nghiêng, Gạch ngang, Code, Link, Màu chữ, và nút nổi bật **`✦ Tạo thành Task`**).

### 3.2. Đồng bộ 2 Chiều File `.md` Cục bộ (`src-tauri/src/docs_hub.rs`)
- Mỗi Project có ngăn **Docs** gồm cây thư mục tài liệu (hỗ trợ thư mục con, kéo thả sắp xếp, tìm kiếm nhanh).
- Mặc định lưu file `.md` trong `vault/docs/<project_code>/`, đồng thời cho phép **Liên kết thư mục ngoài** (ví dụ `D:\Project\MyApp\docs`) để sửa song song bằng VS Code / Obsidian.
- **Bộ chuyển đổi Markdown 2 chiều sạch (`MarkdownBlockSerializer`):**
  - Chuyển đổi chuẩn giữa Block kiểu Notion và Markdown chuẩn (GFM: `#`, `- [ ]`, `> [!NOTE]` cho Callout, `<details>` cho Toggle, `[[FB-42]]` cho Task chip) — giữ nguyên cấu trúc file `.md` sạch đẹp khi mở ngoài app.
  - Theo dõi thay đổi từ ổ cứng qua `notify` watcher (debounce `400ms`, so sánh hash nội dung để **chống vòng lặp tự ghi đè** khi chính app vừa lưu file).
- **Doc ↔ Task 2 Chiều:**
  - Bôi đen bất kỳ dòng nào → bấm **`Ctrl+Shift+T`** (hoặc nút trên Floating Bar) tạo Task thật trên Board và nhúng lại chip sống `[[CODE]]` ngay tại dòng đó.
  - Chip sống hiển thị trạng thái (chấm màu / dấu tick) đồng bộ real-time khi Task đổi trạng thái trên Board/Gantt/Table; bấm vào chip mở nhanh `TaskDetailPanel`.

### 3.3. Document Section Indexing (Đóng móng cho AI Architect v1.3.0)
- Mỗi khi lưu hoặc quét file `.md`, Rust trích xuất nhẹ cấu trúc mục lục (`#`, `##`, `###`, checklist) lưu vào `ferro_doc_outline_cache` và phát `FerroDomainEvent::DocSaved` — sẵn sàng để **AI Architect (v1.3.0)** đọc trực tiếp Spec/PRD sinh Epic & Tasks.

---

## Stage 4 — Spatial Whiteboard (Nâng cấp Spatial Graph)

### 4.1. Mở rộng Spatial Graph thành Canvas Tự do (`frontend/src/features/graph/`)
- Giữ nguyên 100% đồ thị phụ thuộc `Blocks` hiện có, bổ sung chế độ **Whiteboard Mode** dùng chung 1 không gian vô tận:
  - **Group Frames:** Khung gom nhóm có tiêu đề & màu nền mờ; khi kéo Group Frame, tự động kéo theo toàn bộ Task/Sticky Note nằm bên trong khung.
  - **Sticky Notes:** Ghi chú vuông/chữ nhật màu pastel thích ứng cả Dark & Light mode, double-click sửa chữ trực tiếp.
  - **Image / Diagram Cards:** Dán ảnh `Ctrl+V` hoặc kéo thả ảnh vào Canvas (nén WebP cục bộ), hỗ trợ kéo góc đổi kích thước.
  - **Free Edges:** Kéo dây nối có nhãn tùy chọn giữa Sticky Note / Image với bất kỳ Task thật nào.
- Lưu toàn bộ đối tượng mở rộng vào `ferro_canvas_items` và `ferro_canvas_edges` (không đụng 20 bảng lõi).

### 4.2. Trải nghiệm Canvas 60fps
- Thanh công cụ nổi tối giản ở đáy màn hình (*Select, Pan, Frame, Sticky Note, Image, Connect, Zoom to Fit*), **Mini-map** thu gọn ở góc dưới phải, **Snap-to-Grid**, hỗ trợ **Undo/Redo** cho thao tác di chuyển/tạo/xóa, và **Viewport Culling** (chỉ render các node nằm trong khung nhìn + lề đệm).

---

## Stage 5 — Interactive Changelog `v1_2.ts`, Stress Test & Kiểm toán (`agent-desktop`)

### 5.1. Cập nhật Interactive Changelog & Demo Sandbox (`v1_2.ts`)
- Bổ sung mốc **`v1.2.0 — All-in-One Workspace`** vào `TourRegistry` (song ngữ VI/EN) kèm 4 kịch bản Demo tương tác:
  1. **Vault Switcher Tour (`spotlight-tour`):** Hướng dẫn mở `Ctrl+Shift+W` và cách tách không gian làm việc.
  2. **Virtual Table & Group By (`ephemeral-sandbox`):** Dữ liệu mẫu trong RAM cho người dùng thử Group By, sửa ô bằng bàn phím và xem Sum/Avg chân cột.
  3. **Notion-style Docs ↔ Task (`ephemeral-sandbox`):** Tài liệu mẫu cho người dùng gõ `/` mở Slash Menu và bôi đen 1 dòng bấm `Ctrl+Shift+T` biến thành Task chip sống.
  4. **Spatial Whiteboard (`ephemeral-sandbox`):** Cho phép tạo Sticky Note, kéo Group Frame gom cụm mà không làm bẩn DB thật.

### 5.2. Kiểm thử Toàn diện & Đóng gói `v1.2.0`
- **Unit Tests:**
  - `cargo test --workspace`: test `switch_vault()` WAL checkpoint & giải phóng lock, `MarkdownBlockSerializer` round-trip, chống vòng lặp watcher Docs, và `ferro_canvas_*` CRUD.
  - Vitest: test `TableView` aggregation (`Sum/Avg/Min/Max`), điều hướng bàn phím, và `NotionBlockEditor` Slash Command / Task extraction.
- **E2E & Visual Audit bằng `agent-desktop` (DB cô lập):**
  - Build release (`npx --yes @tauri-apps/cli@2 build --no-bundle`) và chụp đủ 6 ảnh bằng chứng vào `test-artifacts/screenshots/v1.2.0/`:
    1. `01_vault_switcher_modal.png` (Vault Switcher `Ctrl+Shift+W` với nhiều Vault, màu Accent & thống kê).
    2. `02_virtual_table_groupby_sum.png` (Virtual Table 120fps đang Group By + Sum/Avg chân cột + Custom Fields).
    3. `03_notion_docs_slash_and_task_chip.png` (Trình soạn thảo Docs kiểu Notion đang mở Slash Menu `/` + chip Task sống `[[...]]`).
    4. `04_spatial_whiteboard_frames.png` (Spatial Whiteboard với Group Frame, Sticky Notes, Image Card & dây nối).
    5. `05_changelog_v12_demo_sandbox.png` (Changelog v1.2.0 & Ephemeral Sandbox Demo).
    6. `06_themes_win10_parity_check.png` (Kiểm tra chuẩn 4 chế độ giao diện & song ngữ VI/EN).
  - Xác nhận `app-runtime.log` sạch (0 panic, 0 lỗi IPC), đóng sạch mọi cửa sổ phụ khi Quit, dọn `test-artifacts/` và đóng gói bản `v1.2.0`.