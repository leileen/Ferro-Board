# Ferro Board — Bộ Prompt Hướng dẫn Coding Agent

> **Cách dùng:**
> 1. Luôn dán **Master Prompt** vào đầu phiên làm việc mới (hoặc đặt vào `.cursorrules` / `CLAUDE.md` / `AGENTS.md` tại `D:\Project\Ferro Board`).
> 2. Chạy lần lượt từ **Phase 0** đến **Phase 4**. Chỉ chuyển sang Phase tiếp theo sau khi agent vượt qua mục **Self-Verification**.

---

## Master Prompt (System Context — Dùng cho mọi Phase)

```text
Bạn là Senior Rust + Tauri v2 + Frontend UI Engineer đang xây dựng dự án **Ferro Board** tại workspace `D:\Project\Ferro Board`.

### Ngữ cảnh & Quy tắc Bắt buộc
1. **Nguồn tham chiếu gốc:** Thư mục `D:\Project\Ferro Board\openboard-0.3.0` chứa mã nguồn đầy đủ (MIT) của OpenBoard 0.3.0. KHÔNG sửa trực tiếp các file trong `openboard-0.3.0/`. Hãy kế thừa `openboard-0.3.0/core/` sang `crates/ferro-core/` và giữ nguyên thông báo bản quyền MIT.
2. **Đọc đặc tả trước khi code:** Luôn đọc `D:\Project\Ferro Board\specs.md` để bám sát kiến trúc, ràng buộc và tiêu chí nghiệm thu của từng giai đoạn.
3. **Không viết lại lõi nghiệp vụ:** Mọi logic SQLite WAL, HLC/LWW, Task/Project/Lane/Cycle/TimeTracking/Connector/Git đều dùng trực tiếp từ `crates/ferro-core` (tắt feature `uniffi`). Tầng `src-tauri` gọi trực tiếp API Rust qua `#[tauri::command]`, KHÔNG đi vòng qua `ffi.rs`.
4. **Sử dụng Skills cho Giao diện (BẮT BUỘC):**
   - Mọi công việc liên quan đến chế độ **Material 3 Expressive** (tokens, màu sắc động, shape, spring motion, components) BẮT BUỘC phải kích hoạt và tuân thủ skill `material-expressive-skill`.
   - Mọi công việc liên quan đến chế độ **Liquid Glass** (glassmorphism, backdrop blur, specular borders, hierarchy, Apple HIG spacing) BẮT BUỘC phải kích hoạt và tuân thủ skill `apple-design`.
   - Tuyệt đối không hardcode màu sắc/radius/shadow trong feature components; chỉ dùng CSS Design Tokens chuyển đổi qua `data-design-system="m3-expressive" | "liquid-glass"` và `data-theme="light" | "dark"`.
5. **Tiêu chuẩn kiểm chứng:** Trước khi báo hoàn thành bất kỳ task nào, phải tự chạy lệnh build/test (`cargo check`, `cargo test`, `npm run build` / `tsc --noEmit`) và xác nhận không có lỗi biên dịch.
```

---

## Prompt Phase 0: Workspace & `ferro-core` Integration

```text
Hãy thực hiện **Phase 0** trong `specs.md` tại `D:\Project\Ferro Board`.

### Nhiệm vụ cụ thể
1. Khảo sát nhanh `openboard-0.3.0/core/Cargo.toml` và `openboard-0.3.0/core/src/lib.rs` để nắm chính xác các public API của `Store` và `model`.
2. Dựng Cargo Workspace tại root `D:\Project\Ferro Board`:
   - Sao chép `openboard-0.3.0/core/` sang `crates/ferro-core/` (giữ nguyên `LICENSE` MIT).
   - Cấu hình `ferro-core` trong workspace với `default-features = false` (tắt `uniffi`) để tránh kéo phụ thuộc FFI thừa.
3. Khởi tạo dự án Tauri v2 (`src-tauri/`) và Frontend (`frontend/` dùng React + TypeScript + Vite + Tailwind CSS v4 + Zustand).
4. Trong `src-tauri/`:
   - Tạo `AppState` quản lý kết nối `ferro_core::Store` an toàn luồng.
   - Viết bộ command khởi đầu: `health_check`, `list_projects`, `list_tasks`, `create_task`, `update_task`.
   - Viết `watcher.rs` chạy nền poll `PRAGMA data_version` mỗi 1 giây và emit sự kiện `db:changed` xuống frontend khi DB thay đổi từ bên ngoài.
5. Trong `frontend/`:
   - Tạo `src/lib/tauri.ts` chứa typed wrappers cho 5 command trên và listener cho `db:changed`.
   - Tạo màn hình smoke-test đơn giản hiển thị danh sách projects/tasks và nút tạo task mới để chứng minh luồng Frontend ↔ Tauri ↔ `ferro-core` ↔ SQLite hoạt động.

### Self-Verification (Bắt buộc chạy trước khi báo xong)
- `cargo test -p ferro-core --no-default-features` pass 100%.
- `cargo check --workspace` không lỗi.
- `frontend` chạy `npm run build` thành công không lỗi TypeScript.
- Báo cáo ngắn gọn danh sách file đã tạo và cách chạy `tauri dev`.
```

---

## Prompt Phase 1: Design System Foundation & App Shell

```text
Hãy thực hiện **Phase 1** trong `specs.md` tại `D:\Project\Ferro Board`.

### Yêu cầu kích hoạt Skills (BẮT BUỘC)
- Sử dụng skill **`material-expressive-skill`** để thiết kế toàn bộ token, surface elevation, expressive shapes và motion cho chế độ **Material 3 Expressive** (`frontend/src/design-system/tokens/m3-expressive.css`).
- Sử dụng skill **`apple-design`** để thiết kế toàn bộ token, translucent glass layers, specular borders, typography và spatial hierarchy cho chế độ **Liquid Glass** (`frontend/src/design-system/tokens/liquid-glass.css`).

### Nhiệm vụ cụ thể
1. Xây dựng `ThemeProvider.tsx` quản lý:
   - `designSystem`: `'m3-expressive' | 'liquid-glass'`
   - `colorMode`: `'light' | 'dark' | 'system'`
   - `spaceTheme`: 3 màu chủ đạo của project hiện tại (tham khảo logic pha màu trong `openboard-0.3.0/windows/src/OpenBoard.App/ThemeBackdrop.cs`).
2. Xây dựng bộ UI Primitives trong `frontend/src/design-system/primitives/`: `Button`, `Card`, `Input`, `Dialog`, `Sheet`, `Badge`, `Tabs`, `Tooltip`, `Switch`. Mỗi component phải đẹp chuẩn mực ở **cả 2 chế độ** `m3-expressive` và `liquid-glass` mà không cần viết component trùng lặp.
3. Cấu hình Tauri window (`src-tauri/tauri.conf.json` & `platform.rs`) hỗ trợ custom titlebar (`decorations: false`) và hiệu ứng nền Mica/Acrylic (Windows 11) / Vibrancy (macOS) khi bật `Liquid Glass`.
4. Dựng App Shell:
   - **Custom Titlebar:** vùng kéo cửa sổ, nút chuyển nhanh `M3 Expressive ↔ Liquid Glass` và `Light ↔ Dark`, nút minimize/maximize/close.
   - **Sidebar:** danh sách Project, mục Pin, chuyển view (Home / Overview / Board / Cycles), tự động thu gọn khi chiều rộng `< 1100px`.
   - **Command Palette (`Ctrl+K` / `Cmd+K`)** và Zustand `Presentation` mutex (đảm bảo tại 1 thời điểm chỉ mở tối đa 1 modal/sheet/palette).

### Self-Verification
- `npm run build` và `cargo check --workspace` pass không lỗi.
- Kiểm tra không có màu sắc/bo góc hardcode trong App Shell; đổi `data-design-system` lập tức biến đổi hoàn toàn diện mạo giữa Material 3 Expressive và Liquid Glass.
```

---

## Prompt Phase 2: Core Kanban, Drag & Drop & Task Panel

```text
Hãy thực hiện **Phase 2** trong `specs.md` tại `D:\Project\Ferro Board`.
Tiếp tục tuân thủ chặt chẽ 2 skill **`material-expressive-skill`** và **`apple-design`** cho toàn bộ UI mới.

### Nhiệm vụ cụ thể
1. **Backend (`src-tauri/src/commands/`):** Mở rộng Tauri commands đầy đủ cho `Lane`, `Task` (bao gồm subtasks `parent_id`, reorder, move lane), `Label`, `Attachment` (tối đa 100 MB), và `History` (`list_task_changes`, `restore_change`). Tham khảo `openboard-0.3.0/core/src/store.rs`.
2. **Board & List Views:**
   - Dựng Kanban Board (hỗ trợ Swimlanes) và List View.
   - Thanh lọc nhanh (search, priority, label, assignee/claim status).
   - Cài đặt **Drag & Drop** mượt cho card/lane (dùng `@dnd-kit/core` hoặc `@pragmatic-drag-and-drop` với spring animation). Tách biệt hoàn toàn với Tauri native file drop để kéo file từ OS vào task đính kèm.
3. **`ReloadGuard` (Quan trọng):**
   - Trong Zustand store, thêm trạng thái `isMutatingUI` (`isDragging`, `isInlineRenaming`, `isEditingText`).
   - Khi nhận sự kiện `db:changed` từ `watcher.rs` trong lúc `isMutatingUI === true`, lưu cờ `pendingReload = true` và chỉ đồng bộ lại dữ liệu ngay khi thao tác kết thúc.
4. **Task Detail Panel & Markdown Live Preview:**
   - Dựng panel chi tiết Task (Details, Subtasks cha/con, Attachments, History timeline + nút Restore).
   - Tích hợp **Markdown Live Preview** (CodeMirror 6 hoặc TipTap): hỗ trợ `#` heading, `**bold**`, `- [ ]` checkbox, fenced code block có nút Copy và syntax highlighting.
   - **Bắt buộc xử lý IME composition (`compositionstart` / `compositionend`)** để gõ tiếng Việt (UniKey/EVKey, Telex/VNI) không bị nhảy con trỏ hoặc mất dấu khi ẩn/hiện cú pháp Markdown.

### Self-Verification
- `cargo test --workspace` và `npm run build` pass.
- Kiểm tra `ReloadGuard` có unit test hoặc logic rõ ràng không làm mất trạng thái đang drag/edit.
- Kiểm tra kỹ phần IME composition handling trong Markdown editor.
```

---

## Prompt Phase 3: Superset Features (Home, Overview, Cycles, Time Tracking, Connectors)

```text
Hãy thực hiện **Phase 3** trong `specs.md` tại `D:\Project\Ferro Board`.
Tiếp tục áp dụng **`material-expressive-skill`** và **`apple-design`** cho toàn bộ màn hình mới.

### Nhiệm vụ cụ thể
1. **Home View (4 chế độ):** `Day`, `Week`, `Focus`, `Cards` (kèm quick-add task và Undo). Tham khảo cấu trúc từ `openboard-0.3.0/mac/`.
2. **Overview View (4 chế độ):** `Tiles`, `Map`, `Story`, `Cards`.
3. **Mở khóa Cycles (từ `ferro-core`):**
   - Expose Tauri commands cho Cycle CRUD từ `ferro_core::Store`.
   - Dựng màn hình Cycles hiển thị danh sách sprint/cycle, ngày bắt đầu/kết thúc, thanh tiến độ và danh sách task thuộc cycle.
4. **Mở khóa Time Tracking (từ `ferro-core`):**
   - Expose Tauri commands cho `start_timer`, `stop_timer`, `log_time`, `list_time`.
   - Thêm nút Start/Stop timer ngay trên Task Card và Task Detail Panel, hiển thị đồng hồ chạy trực tiếp (`tabular-nums`) và bảng lịch sử log time.
5. **Settings, `boardPrefs` & Connector Hub:**
   - Màn hình Settings đa tab có ô tìm kiếm + tự cuộn highlight mục phù hợp.
   - Lưu `boardPrefs` riêng theo từng project (tham khảo `openboard-0.3.0/windows/`).
   - Giao diện quản lý Connectors đọc từ manifest `connector.json`, cấu hình secrets qua Keychain của `ferro-core`, và hiển thị Git Commits liên kết task.
6. **Onboarding & Shortcuts Dialog:**
   - Màn hình chào mừng cho lần đầu mở app cho phép chọn ngay phong cách yêu thích (**Material 3 Expressive** hoặc **Liquid Glass**).

### Self-Verification
- `cargo check --workspace` và `npm run build` pass.
- Xác nhận Cycles và Time Tracking ghi dữ liệu thật xuống SQLite và đọc lại được sau khi khởi động lại app.
```

---

## Prompt Phase 4: Native Polish, CLI/MCP & Packaging

```text
Hãy thực hiện **Phase 4** trong `specs.md` tại `D:\Project\Ferro Board`.

### Nhiệm vụ cụ thể
1. **CLI & MCP Server tích hợp:**
   - Tận dụng `ferro-core` CLI/MCP (tham khảo `openboard-0.3.0/core/src/bin/openboard_thin.rs` cho Windows để tránh lỗi stdio của `windows_subsystem = "windows"`).
   - Thêm nút bật/tắt thêm `ferroboard` vào User `PATH` trong Settings (Windows).
2. **Backup & Import/Export:**
   - Tự động backup hàng ngày (giữ tối đa 14 bản gần nhất kèm attachments).
   - Nối UI cho Export/Import JSON v17 và Import Jira CSV / Linear CSV / GitHub JSON đã có sẵn trong `ferro-core`.
3. **Bản địa hóa (L10n):**
   - Hoàn thiện tối thiểu 2 ngôn ngữ `en` và `vi` (có thể tham khảo bộ từ vựng trong `openboard-0.3.0/windows/` và `openboard-0.3.0/linux/src/vi.rs`).
4. **Đóng gói & Kiểm thử cuối:**
   - Cấu hình `tauri.conf.json` để build bộ cài sạch (Windows NSIS/MSI, macOS DMG, Linux AppImage/deb).
   - Kiểm tra mở trực tiếp một file `OpenBoard.sqlite` tạo từ OpenBoard 0.3.0 gốc để xác nhận tương thích ngược 100%.

### Self-Verification
- Chạy `cargo test --workspace`, `npm run build`, và `npm run tauri build` thành công.
- Liệt kê các artifact build tạo ra và báo cáo kích thước thực tế.
```