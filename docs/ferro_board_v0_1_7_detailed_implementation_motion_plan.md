# Ferro Board v0.1.7 — Detailed Implementation & Motion Plan

> **Workspace:** `D:\Project\Ferro Board`  
> **Target Version:** `0.1.7` (nâng cấp từ `0.1.6`)  
> **Trọng tâm:** **(1) Daily Ergonomics** (Smart Quick Add Việt/Anh dùng chung Main + Quick Capture, Saved Views, Inline & Hover Actions, Global Delta Undo/Redo có CAS Guard), **(2) Completeness** (Daily Review đồng bộ Time-Blocking, Spotlight Search 2 cột có trọng số & bỏ dấu, Split View xuyên khung), và **(3) Flagship Motion Graphic** (Biểu đồ nâng/hạ nội suy mượt tách bạch pha resize, dây nối Bezier cập nhật qua `ref`, Physics Drag & Drop, Specular Rim cục bộ, Portal Morphing an toàn).

---

## 0. Nguyên tắc An toàn, Kiến trúc & Guardrails (Bắt buộc cho mọi Stage)

1. **Bảo toàn 100% tương thích `OpenBoard.sqlite` & Export v17:**
   - Tuyệt đối không `ALTER TABLE` lên 20 bảng lõi của OpenBoard.
   - Dữ liệu mở rộng mới (**Saved Views**, **Split View prefs**, **Daily Review state**) lưu tách biệt ở bảng phụ `ferro_*` (`CREATE TABLE IF NOT EXISTS`) hoặc file JSON trong `app_data_dir`.
2. **An toàn Zustand v5 + React 19:**
   - Mọi store mới (`useUndoStore`, `useSavedViewsStore`, `useSplitViewStore`) **tuyệt đối không** trả về object/array mới trực tiếp trong selector; luôn trả về primitive hoặc bọc bằng `useShallow`.
3. **Đồng bộ Version & Dual Design System:**
   - Cập nhật `0.1.7` đồng bộ tại `package.json`, `src-tauri/tauri.conf.json`, và `src-tauri/Cargo.toml`.
   - Hỗ trợ đầy đủ cả **4 tổ hợp** (`Material 3 Expressive Light/Dark`, `Liquid Glass Light/Dark`) và song ngữ **Tiếng Việt (`vi`) / English (`en`)**.
   - Đăng ký mọi modal/overlay mới vào `usePresentationStore` để giữ nguyên luật **Single-Overlay Mutex**.
   - Modal/drawer Liquid Glass luôn render qua **Portal** (không đặt dưới phần tử cha có `transform` để tránh mất `backdrop-filter`).
4. **Kiểm soát JS Bundle & Ngân sách GPU Motion (60–120fps trên WebView2):**
   - Tách `React.lazy` + `Suspense` cho `DailyReview`, `SplitView`, và khung preview nặng của Spotlight.
   - Chỉ animate `transform`, `opacity`, `clip-path`, và `stroke-dashoffset`. Tuyệt đối không animate `height`, `width`, `top`, `left`, hoặc `backdrop-filter` liên tục.
   - **Motion Budget:** Tổng thời lượng choreography khi mở trang **$\le 420\text{ms}$**. Tôn trọng tuyệt đối `prefers-reduced-motion: reduce`.
5. **Thứ tự triển khai bắt buộc (Incremental Safety):**
   - Hoàn thiện **Stage 3 (Split View & Root Drag Coordinator)** **trước** khi triển khai **Stage 4 (Physics Drag Tilt & Flagship Motion Graphic)** để tránh viết lại hệ thống kéo thả 2 lần.
   - Sau mỗi Stage, bắt buộc chạy xanh `cargo test --workspace`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run test`, và `npm --prefix frontend run build` rồi mới chuyển sang Stage kế tiếp.

---

## Stage 1 — Core Logic & Data Contracts (Không đụng CSS phức tạp)

### 1.1. Global Delta Undo / Redo Engine (`useUndoStore`) + CAS Guard
- **Kiến trúc Delta mức trường:**
  - Lưu tối đa **25 bước** trong RAM theo phiên làm việc (tự động `clear()` sạch khi người dùng đổi DB, chạy Import Wizard hoặc Restore Folder Bundle).
  - Gom các thao tác hàng loạt (Bulk Actions, Daily Review Rollover) thành **1 bước Undo duy nhất**.
- **Compare-And-Swap (CAS) Guard (Chống ghi đè dữ liệu từ AI Agent / Sync / Widget):**
  - Mỗi Undo entry lưu kèm `expected_after` (hoặc `updated_at`) của các trường liên quan.
  - Trước khi thực thi Undo, đối chiếu trạng thái hiện tại trong DB: chỉ hoàn tác nếu dữ liệu chưa bị thay đổi bởi nguồn ngoài. Nếu phát hiện xung đột, hiển thị Toast cảnh báo nhẹ (*"Thẻ vừa được cập nhật từ nguồn khác, không thể hoàn tác tự động"*) thay vì ghi đè mù quáng.
- **Chống kích hoạt dây chuyền & Bảo vệ Attachments:**
  - Mọi lệnh Undo/Redo truyền cờ `is_undo_redo = true` xuống backend để **không kích hoạt lại Local Automations hay sinh trùng Recurring Task**.
  - Khi xóa thẻ có file đính kèm, giữ tạm metadata (soft-delete) trong thời gian Toast hoàn tác còn mở (10–15 giây); chỉ xóa file vật lý trong `attachments/` sau khi Toast hết hạn hoặc khi đóng app.

### 1.2. Shared Pure NLP Parser (`frontend/src/lib/smartTaskParser.ts`)
- Viết dưới dạng **pure function** không phụ thuộc UI hay Zustand store (nhận vào `text`, `referenceNow`, `projects`, `labels` → trả về `parsedResult` + `tokenSpans`) để dùng chung 100% cho cả **Main Window** lẫn cửa sổ phụ **Quick Capture**.
- **Quy tắc phân tích an toàn:**
  - Chuẩn hóa **Unicode NFC** trước khi chạy regex (tránh lệch NFC/NFD khi dán text hoặc gõ dấu).
  - Hỗ trợ **tiếng Việt có dấu & không dấu** (`hôm nay`/`hom nay`, `ngày mai`/`ngay mai`, `tuần sau`, `t2..t7`/`cn`) và **English** (`today`, `tomorrow`, `next week`, `mon..sun`).
  - Nhận diện độ ưu tiên (`!urgent`, `!high`, `!medium`, `!low`, `!1..4`) và nhãn (`#Bug`, `#Feature` — ưu tiên khớp nhãn đã tồn tại để tránh bắt nhầm `#12` trong `"Review PR #12"`).
  - **Local Timezone:** Mọi mốc ngày tương đối tính theo giờ địa phương (tuyệt đối không dùng `toISOString().slice(0, 10)` gây lệch 1 ngày trong khung `00:00–07:00` `+07:00`).

### 1.3. Saved Views Storage (`src-tauri/src/commands/saved_views.rs`)
- Lưu tại `app_data_dir/saved-views.json` (hoặc bảng phụ `ferro_saved_views`).
- Các mốc ngày động (`Hôm nay`, `Quá hạn`, `7 ngày tới`) lưu dưới dạng **biểu thức tương đối** thay vì ngày cứng.
- Cơ chế kiểm tra tham chiếu an toàn khi Project, Label hoặc Cycle bị xóa (hiển thị cảnh báo nhẹ thay vì crash bộ lọc).

### 1.4. Spotlight Weighted & Diacritic-Insensitive Search (`src-tauri/src/commands/search.rs`)
- Mở rộng tìm kiếm từ `search.rs` của `ferro-core` xuyên qua: Tiêu đề, Mã thẻ, Subtasks, Labels, Markdown Body, tên Attachments, và History (`task_change`).
- **Chuẩn hóa bỏ dấu tiếng Việt (Diacritic-insensitive):** Gõ `"bao cao"` khớp chính xác `"Báo cáo"`.
- **Xếp hạng theo trọng số (Ranking):** `Mã/Tiêu đề khớp chính xác` > `Tiêu đề chứa từ khóa` > `Subtasks/Labels` > `Markdown Body` > `Attachments` > `History` (giới hạn tối đa **5 kết quả lịch sử gần nhất** để không nhiễu danh sách).

---

## Stage 2 — Daily Ergonomics & Completeness UI

### 2.1. Smart Quick Add (Main Window & Quick Capture)
- Tích hợp `smartTaskParser.ts` vào ô `+ New Task` và cửa sổ phụ **Quick Capture (`Ctrl+Shift+Space`)**.
- **An toàn IME tuyệt đối:** Không sửa trực tiếp chuỗi trong `<input>` khi đang ghép dấu (`compositionstart` → `compositionend`). Hiển thị các chip thuộc tính bóc tách ở thanh preview phía dưới, cho phép bấm `×` trên từng chip để trả lại thành chữ thường.
- Cửa sổ **Quick Capture** lắng nghe sự kiện `ferro:state-changed` và làm mới danh sách Project/Label mỗi khi cửa sổ được focus.

### 2.2. Saved Views trên Sidebar
- Cho phép bấm **"Lưu bộ lọc (Save View)"** từ bất kỳ tổ hợp filter nào để ghim thành mục riêng trên Sidebar (có icon, tên tùy chỉnh, sửa/xóa nhanh).

### 2.3. Quick Inline & Hover Actions
- Thanh thao tác nhanh góc phải thẻ (**Start/Pause Timer**, **Đổi Priority**, **Đổi Due Date**) đặt dạng `position: absolute` overlay để không làm giật chiều cao thẻ, hiển thị cho cả `:hover` lẫn `:focus-within` (hỗ trợ bàn phím).
- Tách bạch drag threshold (`~5px`) với click mở Panel; hỗ trợ **Double-click** hoặc nhấn **`F2`** để sửa tiêu đề inline.
- Mọi ô sửa inline mới đều gắn vào **`ReloadGuard`** để cập nhật từ CLI/AI Agent không làm mất chữ đang gõ dở.

### 2.4. Global Undo / Redo Shortcut & Action Toast
- Tự động vô hiệu hóa `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` khi focus đang ở `<input>`, `<textarea>`, `[contenteditable]`, hoặc `.cm-editor` (CodeMirror).
- Hiển thị Action Toast gọn gàng kèm nút **Hoàn tác (Undo)** sau các thao tác xóa, đổi cột hàng loạt, hoặc Daily Rollover.

### 2.5. Daily Review / End-of-Day Ritual (`React.lazy`)
- Modal tổng kết cuối ngày mở từ Home View, Sidebar hoặc Command Palette (`Ctrl+K`):
  - Gom **Focus Time** theo khung `00:00–23:59` Local Timezone (khử các phiên thời gian chồng lấp).
  - Lọc các thẻ `due_date <= today && status != done` (loại project đã lưu trữ và thẻ Recurring gốc để tránh đẻ trùng), cho người dùng tick chọn trước khi bấm **1-click Dời sang ngày mai (Rollover)** hoặc **Đẩy về Backlog**.
- **Đồng bộ Time-Blocking:** Khi Rollover thẻ sang ngày mai, tự động kiểm tra các Time-Block chưa hoàn thành trong hôm nay của thẻ đó — mặc định hiển thị tùy chọn *"Gỡ khung giờ hôm nay (để xếp lại ngày mai)"* (hoặc dời cùng ngày) và gom toàn bộ vào **1 bước Undo duy nhất**.

### 2.6. Spotlight Global Search (`Ctrl+K` 2 cột)
- Debounce tìm kiếm `100–150ms`, hủy request cũ bằng sequence ID.
- Cột **Live Preview** bên phải dùng trình render **Markdown chỉ đọc nhẹ** (tuyệt đối không mount CodeMirror khi lướt phím mũi tên lên/xuống). Tuân thủ Single-Overlay Mutex (`usePresentationStore`).

---

## Stage 3 — Split View & Root Drag Coordinator

### 3.1. Bố cục Split View (`React.lazy`)
- Nút **Split View** trên Topbar và phím tắt **`Ctrl+\`** để chia đôi màn hình (kéo chỉnh tỷ lệ `30%–70%`), ví dụ trái là **Board / Backlog**, phải là **Calendar / Time-Blocking**.
- Khóa bề rộng tối thiểu **`>= 420px`/khung**; tự động gộp về 1 khung khi viewport `< ~1000px`.
- **Xử lý màn hình laptop Windows Scaling 125%/150% (`1366–1536px`):** Khi đang bật Split View, `TaskDetailPanel` chuyển sang mở dạng **floating modal/overlay** có backdrop mờ thay vì đẩy (squeeze) làm vỡ 2 khung phía sau.

### 3.2. Active Pane & Keyboard Focus
- Theo dõi `activePane` (`left` | `right`) cập nhật theo `pointerdown` / `focusin`, có viền focus tinh tế để người dùng biết phím tắt (`J/K/H/L`, `1–4`, `C`) đang tác động vào khung nào.
- Thêm phím tắt **`Alt+←` / `Alt+→`** để chuyển nhanh giữa 2 khung. Đảm bảo namespace DOM `id` riêng cho từng khung để không trùng ID.

### 3.3. Root Drag Coordinator (Kéo thả xuyên 2 khung)
- Gom chung cả 2 khung dưới **1 Root Drag Coordinator** duy nhất để kéo thả thẻ từ Board/Backlog bên trái sang Calendar/Time-Blocking bên phải (và ngược lại).
- Tính lại bounding rect chính xác theo từng scroll container độc lập và hỗ trợ **auto-scroll** mượt khi kéo gần mép trên/dưới của khung đích.

---

## Stage 4 — Flagship Motion Graphic (Cả M3 Expressive & Liquid Glass)

### 4.1. Trung tâm Token Chuyển động (`frontend/src/design-system/motion.ts`)
- **`MOTION_SPRINGS`:**
  - `m3-expressive`: Expressive Spatial Spring (`stiffness: 400, damping: 28, mass: 0.9`).
  - `liquid-glass`: Fluid Damped Spring (`stiffness: 320, damping: 32, mass: 1.0`).
- **`RollingNumber`:** Component cuộn số mượt dùng `font-variant-numeric: tabular-nums` cho KPI cards, badge đếm số task đầu cột, Pomodoro và Daily Review; tự động hủy `requestAnimationFrame` cũ nếu giá trị đổi liên tục.

### 4.2. Biểu đồ Nâng lên / Hạ xuống (`Insights` & `Overview`)
- **Tách bạch đổi dữ liệu vs Resize khung chứa:**
  - Khi **đổi dữ liệu** (đổi filter `7d`/`30d`/`90d` hoặc đổi Project): nội suy mượt (`280–350ms`) từ **giá trị cũ → giá trị mới** (không reset giật về 0).
  - Khi **kéo thanh chia Split View hoặc resize cửa sổ**: cập nhật hình học tức thì (`transition: none` trong pha resize) để tránh giật cục và mờ nét ở Windows Scaling 125%/150%.
- **Bar / Column Charts (Time Distribution):** Không đặt `scaleY` trực tiếp lên thẻ chứa chữ hoặc `border-radius` cần giữ nguyên; dùng lớp fill/mask riêng (`clip-path: inset(...)` hoặc `transform-origin: bottom`), tách nhãn số/tooltip ra ngoài vùng scale.
- **Line & Area Charts (Cycle Burndown):** Đường tiến độ dùng `pathLength="1"` + `stroke-dashoffset` (`~400ms`), vùng tô nền mở rộng bằng `clip-path: inset(0 100% 0 0)` → `inset(0 0 0 0)`.
- **Activity Heatmap:** **Không** animate riêng lẻ từng ô trong 365 ô (tránh tụt FPS); chỉ fade nguyên khối hoặc animate theo cụm tháng trong ngân sách $\le 420\text{ms}$. Không đặt `backdrop-filter` lên từng ô Heatmap; tooltip throttle qua `requestAnimationFrame`.

### 4.3. Spatial Graph Edges, Physics Drag & Specular Light
- **Spatial Graph Connected Edges:**
  - Cập nhật thuộc tính `d` của dây SVG **trực tiếp qua `ref` trong `requestAnimationFrame`** khi kéo node (không set React state mỗi frame).
  - Vùng bắt nam châm (`24–32px`) vào port đích kèm phản hồi màu đỏ ngay trước khi thả nếu DFS phát hiện vòng lặp.
  - Hiệu ứng dòng chảy nét đứt **chỉ chạy** trên dây `hover`, `selected`, hoặc `Critical Path`, và tự tạm dừng khi `document.hidden === true`.
- **Physics-based Drag & Drop (Gắn lên Root Drag Coordinator ở Stage 3):**
  - Drag ghost bắt buộc `pointer-events: none`, phóng nhẹ `scale(1.03)`, nghiêng theo vận tốc ngang (`velocity-based tilt`, clamp trong `[-4deg, +4deg]`), dọn `will-change` ngay sau khi thả.
- **Shared-Element Morphing (M3 Expressive):**
  - Chạy qua lớp Portal `position: fixed` ở pha **mở (enter)**; ở pha **đóng (exit)** chỉ morph ngược nếu phần tử gốc vẫn nằm trong viewport, còn lại fallback về `scale + fade` gọn gàng.
- **Mouse-Tracking Specular Light (Riêng Liquid Glass):**
  - Cập nhật `--mx`/`--my` cục bộ trên đúng card/nút đang hover qua `requestAnimationFrame` (**tuyệt đối không** gắn lên `:root`), gỡ listener khi rời chuột, tự tắt trên thiết bị cảm ứng hoặc `prefers-reduced-motion`.
- **Micro-interactions:** SVG path draw (`stroke-dashoffset`) khi tick hoàn thành Task/Subtask; shape morphing nhẹ khi nhấn giữ nút chính ở M3 Expressive.

---

## Stage 5 — Profiling, Bundle Audit, `agent-desktop` Self-Audit & Release

### Tầng 1: Unit Tests & Bundle Audit
- `cargo test --workspace` (kèm test Spotlight weighted ranking + bỏ dấu tiếng Việt, Saved Views, CAS Undo guard).
- `npm --prefix frontend run typecheck && npm --prefix frontend run test && npm --prefix frontend run build`:
  - Unit test `smartTaskParser.ts` (tiếng Việt có/không dấu, tiếng Anh, `#12` không bắt nhầm label, case biên `00:00–07:00` `+07:00`).
  - Unit test `useUndoStore` (delta-based, CAS conflict, batch bulk action, cờ `is_undo_redo`).
  - Đối chiếu kích thước `dist/assets/index-*.js` để đảm bảo entry bundle vẫn gọn nhẹ nhờ `React.lazy`.

### Tầng 2: E2E & Đánh giá Toàn diện bằng `agent-desktop` (DB cô lập)
Kiểm thử trên cả **4 tổ hợp theme** (M3/Liquid Glass × Light/Dark) và chụp ảnh lưu vào `test-artifacts/screenshots/v0.1.7/`:
1. **Insights Charts & Resize:** Đổi filter `7d`/`30d`/`90d` xác nhận cột nâng/hạ mượt không méo góc bo, Heatmap mượt 60fps (`01_insights_charts.png`).
2. **Spatial Graph Connected Drag:** Kéo node cập nhật dây Bezier mượt qua `ref`, cảnh báo vòng lặp DFS (`02_graph_connected_drag.png`).
3. **Smart Quick Add & Saved Views:** Gõ `"Fix UI ngày mai !high #Bug"` trên cả Main & Quick Capture xác nhận chip preview giống nhau; lưu & mở 1 Saved View (`03_smart_add_saved_view.png`).
4. **Split View & `TaskDetailPanel` Modal Fallback:** Mở Split View (`Board` + `Time-Blocking`) ở viewport `1366px`, mở `TaskDetailPanel` xác nhận hiện dạng floating modal không ép vỡ 2 khung (`04_split_view.png`).
5. **Daily Review & Spotlight 2 cột:** Mở `Daily Review` kiểm tra Rollover đồng bộ Time-Block; mở `Ctrl+K` gõ tiếng Việt không dấu kiểm tra Live Preview read-only bên phải (`05_daily_review.png`, `06_spotlight_search.png`).
- **Kiểm thử thủ công bắt buộc (IME):** Tự gõ trực tiếp bằng **UniKey / EVKey** vào **Smart Quick Add** và **Inline Rename** để xác nhận không gãy dấu tiếng Việt.

### Tầng 3: Dọn dẹp & Đóng gói Release `v0.1.7`
- Kiểm tra trạng thái khóa ký `tauri-plugin-updater` trước khi đóng gói `.msi` / `-setup.exe` (nếu vẫn dùng placeholder thì xử lý override đồng bộ như v0.1.3 để không lỗi build).
- Đóng sạch mọi process test, xóa `test-artifacts/`, cập nhật `README.md`, và xuất báo cáo tổng kết.