# Ferro Board — Technical Specification & Phased Roadmap

> **Workspace:** `D:\Project\Ferro Board`  
> **Reference Source (MIT):** `D:\Project\Ferro Board\openboard-0.3.0`  
> **Architecture:** Rust Core (`openboard-0.3.0/core`) + Tauri v2 + Web UI (Dual Design System: **Material 3 Expressive** & **Liquid Glass**)

---

## 1. Mục tiêu & Nguyên tắc Cốt lõi

**Ferro Board** là phiên bản tái xây dựng hợp nhất của OpenBoard 0.3.0 nhằm giải quyết sự phân mảnh 3 codebase UI (SwiftUI / WinUI 3 / GTK 4), giữ trọn sức mạnh của lõi Rust gốc và nâng cấp trải nghiệm người dùng thành bản **Superset** (hội tụ điểm mạnh của cả macOS, Windows, Linux và mở khóa các tính năng ẩn trong `core/`).

### Ràng buộc bất di bất dịch (Non-Negotiables)
1. **Kế thừa trực tiếp `core/` (Không viết lại domain logic):** Tái sử dụng `openboard-0.3.0/core/` làm crate `ferro-core` với `default-features = false` (tắt `uniffi`). Giữ nguyên 100% tương thích định dạng `OpenBoard.sqlite` (20 bảng, SQLite WAL, `BEGIN IMMEDIATE`) và JSON Export v17.
2. **Tuân thủ giấy phép MIT:** Giữ nguyên thông báo bản quyền và file `LICENSE` của OpenBoard gốc trong repo.
3. **Không đi vòng qua FFI JSON:** Tầng `src-tauri` gọi trực tiếp API Rust (`Store`, `model`, `connector`, `git`, `transfer`, `attachments`) thông qua `#[tauri::command]` và `serde`, bỏ qua `ffi.rs`.
4. **Hỗ trợ Dual Design System ngay từ nền móng:** Cho phép chuyển đổi mượt mà giữa **Material 3 Expressive** (sử dụng skill `material-expressive-skill`) và **Liquid Glass** (sử dụng skill `apple-design`) thông qua hệ thống Design Tokens tách biệt, không hardcode style vào component nghiệp vụ.
5. **An toàn với AI Agent & Bộ gõ tiếng Việt:**
   - Phải có cơ chế `ReloadGuard` khi nhận sự kiện Live Reload (`PRAGMA data_version` mỗi 1s) để không làm rơi thao tác kéo thả hoặc text đang nhập dở.
   - Markdown Live Preview bắt buộc tương thích hoàn toàn với IME tiếng Việt (UniKey/EVKey, Telex/VNI) — không nhảy con trỏ, không cắt dấu.

---

## 2. Kiến trúc Hệ thống

```text
D:\Project\Ferro Board\
├── openboard-0.3.0/          # Mã nguồn tham chiếu gốc (chỉ đọc, không sửa trực tiếp)
├── Cargo.toml                # Cargo Workspace root
├── crates/
│   └── ferro-core/           # Copy/kế thừa từ openboard-0.3.0/core (tắt uniffi mặc định)
├── src-tauri/                # Tauri v2 Backend
│   ├── src/
│   │   ├── main.rs
│   │   ├── lib.rs            # Khởi tạo AppState, plugins, window effects
│   │   ├── commands/         # Tauri commands chia theo domain (projects, tasks, cycles, time, git, connectors, settings)
│   │   ├── watcher.rs        # Background loop poll PRAGMA data_version (1s) -> emit event
│   │   └── platform.rs       # Mica/Acrylic (Win11), Vibrancy (macOS), User PATH, reveal file
│   └── tauri.conf.json
└── frontend/                 # React + TypeScript + Vite + Tailwind CSS
    ├── src/
    │   ├── design-system/
    │   │   ├── tokens/       # CSS variables cho m3-expressive.css & liquid-glass.css
    │   │   ├── primitives/   # Button, Card, Dialog, Sheet, Input, Badge, Tabs...
    │   │   └── ThemeProvider.tsx
    │   ├── features/         # board, task-panel, home, overview, cycles, time-tracking, connectors, settings
    │   ├── stores/           # Zustand store + ReloadGuard + Presentation mutex (chỉ 1 overlay/lúc)
    │   └── lib/tauri.ts      # Typed invoke wrappers khớp với src-tauri/src/commands
    └── package.json
```

### Tech Stack Frontend Đề xuất
- **Framework:** React 19 + TypeScript + Vite
- **Styling:** Tailwind CSS v4 + CSS Custom Properties (`data-design-system="m3-expressive" | "liquid-glass"`, `data-theme="light" | "dark"`)
- **State Management:** Zustand (nhẹ, dễ cài đặt `ReloadGuard` và `Presentation` mutex)
- **Markdown Live Preview:** CodeMirror 6 (hoặc TipTap) với cấu hình composition-safe cho IME tiếng Việt + syntax highlighting 14 ngôn ngữ
- **Drag & Drop:** `@dnd-kit/core` (hoặc `@pragmatic-drag-and-drop`) kết hợp spring motion cho kéo thẻ Kanban, tách biệt hoàn toàn với Tauri native file drop cho file đính kèm

---

## 3. Đặc tả Hệ thống Giao diện Kép (Dual Design System)

Mọi component UI trong `frontend/src/design-system/primitives/` **bắt buộc** chỉ đọc token từ CSS variables và thích ứng theo thuộc tính `data-design-system` trên thẻ `<html>`.

| Tiêu chí | Mode 1: **Material 3 Expressive** (`material-expressive-skill`) | Mode 2: **Liquid Glass** (`apple-design`) |
|---|---|---|
| **Màu sắc & Bề mặt** | Dynamic tonal palette sinh từ 3 màu `SpaceTheme` của từng project; phân tầng `surface-container-lowest` → `highest` rõ ràng. | Nền trong suốt đa tầng (`backdrop-filter: blur() saturate()`), kết hợp Mica (Win 11) / Vibrancy (macOS), viền specular mảnh (`1px solid rgba(255,255,255,0.18)`). |
| **Hình khối (Shape)** | Bo góc biểu cảm (large/extra-large radii cho card, pill-shape cho nút/chip, hình dạng biến đổi khi active). | Bo góc squircle/continuous mượt, mật độ thông tin tinh gọn, phân cấp không gian bằng độ mờ và bóng đổ mềm. |
| **Chuyển động (Motion)** | Spring physics nảy, giàu năng lượng (expressive spatial & effects springs) khi kéo thẻ, mở sheet, chuyển tab. | Chuyển động vật lý mượt, trọng lượng nhẹ, ưu tiên cảm giác trượt/nổi tự nhiên kiểu Apple HIG. |
| **Typography** | Scale rõ ràng, độ tương phản cao giữa Display/Title và Body (Inter / Variable font). | Phân cấp tinh tế kiểu San Francisco / Inter, tracking chặt ở tiêu đề lớn, số liệu dùng `tabular-nums`. |

---

## 4. Lộ trình Triển khai 5 Giai đoạn

### Phase 0: Workspace & `ferro-core` Integration
**Mục tiêu:** Dựng khung Cargo Workspace + Tauri v2, nhúng thành công `openboard-0.3.0/core/` và xác minh đọc/ghi `OpenBoard.sqlite` thật.
- **Công việc chính:**
  1. Khởi tạo Cargo Workspace tại `D:\Project\Ferro Board`.
  2. Sao chép `openboard-0.3.0/core/` sang `crates/ferro-core/`, cấu hình `default-features = false` (tắt `uniffi`), giữ `rusqlite` bundled cho Windows/Linux. Chạy `cargo test -p ferro-core` đảm bảo 100% test gốc pass.
  3. Khởi tạo `src-tauri` (Tauri v2) + `frontend/` (React + TS + Vite + Tailwind).
  4. Xây dựng `AppState` giữ kết nối `Store` an toàn luồng (`Mutex`/`Arc`) và viết 5 command mẫu (`list_projects`, `list_tasks`, `create_task`, `update_task`, `health_check`).
  5. Viết `watcher.rs` poll `PRAGMA data_version` mỗi 1 giây và emit sự kiện `db:changed` xuống frontend.
- **Tiêu chí nghiệm thu (DoD):** App Tauri mở được cửa sổ, tải được dữ liệu từ `sample-data.json` (hoặc file `OpenBoard.sqlite` hiện có), thêm task từ CLI/DB ngoài thì UI tự nhận sự kiện `db:changed`.

---

### Phase 1: Design System Foundation & App Shell
**Mục tiêu:** Hoàn thiện bộ Design System kép bằng 2 skill `material-expressive-skill` & `apple-design` và dựng khung ứng dụng hoàn chỉnh.
- **Công việc chính:**
  1. Áp dụng **`material-expressive-skill`** để định nghĩa `m3-expressive.css` (color tokens, tonal surfaces, expressive shapes, spring curves) và style cho bộ primitives.
  2. Áp dụng **`apple-design`** để định nghĩa `liquid-glass.css` (glass materials, specular borders, blur hierarchy, Apple HIG spacing) và tích hợp hiệu ứng cửa sổ nền (Mica/Acrylic trên Windows 11, Vibrancy trên macOS).
  3. Dựng **Custom Titlebar** (kéo cửa sổ, nút điều khiển, nút chuyển nhanh `M3 Expressive` ↔ `Liquid Glass` và `Light` ↔ `Dark`).
  4. Dựng **Sidebar** (danh sách Project, Pin, chuyển chế độ Home / Overview / Board, thu gọn gọn gàng cho màn hình hẹp `<1100px`).
  5. Port hệ thống **SpaceTheme** (3 màu theo project + procedural grain nhẹ) để cả 2 design system đều phản hồi theo màu project.
  6. Dựng **Command Palette (`Ctrl+K` / `Cmd+K`)** và `Presentation` mutex (đảm bảo chỉ mở 1 modal/overlay tại 1 thời điểm).
- **Tiêu chí nghiệm thu (DoD):** Chuyển đổi qua lại giữa `Material 3 Expressive` và `Liquid Glass` (cả Light & Dark) tức thì không vỡ layout; sidebar, titlebar và Command Palette hoạt động mượt.

---

### Phase 2: Core Kanban, Drag & Drop & Task Panel
**Mục tiêu:** Đạt trạng thái MVP dùng được hàng ngày — thao tác bảng Kanban mượt và soạn thảo Task không lỗi bộ gõ tiếng Việt.
- **Công việc chính:**
  1. Xây dựng đầy đủ Tauri commands cho `Task`, `Lane`, `Label`, `Module`, `Attachment`, `History` (`task_change`).
  2. Dựng **Board View** (Kanban + Swimlanes) và **List View**, bộ lọc nhanh (status, priority, label, search).
  3. Cài đặt **Drag & Drop mượt** (kéo thẻ giữa các cột, sắp xếp thứ tự, kéo đổi vị trí cột) với hiệu ứng spring; tách biệt hoàn toàn với Tauri OS File Drop (kéo file từ Explorer/Finder vào task để đính kèm).
  4. Cài đặt **`ReloadGuard`** trong Zustand store: tự động hoãn áp dụng sự kiện `db:changed` khi người dùng đang kéo thẻ, đang đổi tên inline, hoặc đang gõ trong ô nhập liệu; tự đồng bộ lại ngay khi thao tác kết thúc.
  5. Dựng **Task Detail Panel** (Details, Subtasks cha/con, Attachments tối đa 100 MB, History timeline kèm nút `restore-change`).
  6. Dựng **Markdown Live Preview** (CodeMirror 6 / TipTap): hỗ trợ tiêu đề, bold/italic, checkbox `- [ ]`, fenced code block có nút Copy + tô màu cú pháp, và **test kỹ gõ tiếng Việt (UniKey/EVKey)** không nhảy con trỏ/mất dấu.
- **Tiêu chí nghiệm thu (DoD):** Kéo thả 100 card mượt không giật; gõ tiếng Việt có dấu liên tục trong Markdown Live Preview không lỗi; AI agent sửa DB qua CLI/MCP trong lúc đang kéo thẻ không làm văng trạng thái UI.

---

### Phase 3: Superset Features (Vượt trội bản gốc)
**Mục tiêu:** Hợp nhất tính năng mạnh nhất của bản Mac + Windows và mở khóa 2 tính năng ẩn trong `ferro-core`.
- **Công việc chính:**
  1. **Home View (4 kiểu từ macOS):** `Day`, `Week`, `Focus`, `Cards` (kèm quick-add & Undo).
  2. **Overview View (4 kiểu từ macOS):** `Tiles`, `Map`, `Story`, `Cards`.
  3. **Mở khóa Cycles (từ `ferro-core`):** Tạo/sửa/xóa Cycle, gán task vào Cycle, hiển thị thanh tiến độ sprint/cycle.
  4. **Mở khóa Time Tracking (từ `ferro-core`):** Nút Start/Stop timer ngay trên card/task panel, log time thủ công, xem danh sách `task_time_entry` và tổng thời gian.
  5. **Settings & Per-Project `boardPrefs` (từ Windows):** Giao diện Settings đa tab có thanh tìm kiếm & cuộn highlight đúng mục; lưu `boardPrefs` riêng theo từng project.
  6. **Connector Hub & Git Commit UI:** Quản lý danh sách Connector động từ manifest `connector.json`, cấu hình secrets qua Keychain (`ferro-core`), hiển thị Git commits liên kết task.
  7. **Onboarding & Shortcuts Dialog:** Màn hình chào mừng cho lần đầu mở app (chọn Design System yêu thích: Material 3 Expressive hoặc Liquid Glass) và bảng phím tắt.
- **Tiêu chí nghiệm thu (DoD):** Toàn bộ tính năng Cycles và Time Tracking đọc/ghi chuẩn vào `OpenBoard.sqlite`; Home/Overview chuyển đổi mượt ở cả 2 Design System.

---

### Phase 4: Native Polish, CLI/MCP & Packaging
**Mục tiêu:** Hoàn thiện tích hợp hệ điều hành, bản địa hóa và đóng gói phát hành.
- **Công việc chính:**
  1. **Windows CLI & MCP:** Đóng gói binary CLI/MCP (hoặc giữ mô hình thin launcher từ `openboard_thin.rs`) kèm nút bật/tắt thêm vào User `PATH` trong Settings.
  2. **Backup Scheduler:** Tự động sao lưu mỗi ngày (giữ 14 bản gần nhất kèm attachments), hỗ trợ Import/Export JSON v17 và Import Jira/Linear CSV, GitHub JSON.
  3. **L10n (Đa ngôn ngữ):** Tối thiểu `en` và `vi` hoàn chỉnh (cấu trúc sẵn để nạp thêm `ar` RTL, `es`, `pt-BR`, `uk`, `zh-Hans`).
  4. **Kiểm thử & Tối ưu:** Đo RAM/CPU idle, kiểm thử HiDPI, kiểm thử tương thích ngược mở file DB từ OpenBoard 0.3.0 gốc.
  5. **Đóng gói:** Tạo bộ cài Windows (`.msi` / `.exe` NSIS), macOS (`.dmg`), Linux (`.AppImage` / `.deb`).
- **Tiêu chí nghiệm thu (DoD):** Cài đặt sạch trên máy mới, mở được DB của OpenBoard 0.3.0, chạy song song GUI + MCP Server với AI agent ổn định không lỗi lock DB.