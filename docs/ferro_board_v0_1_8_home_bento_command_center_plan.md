# Ferro Board v0.1.8 — Home Bento Command Center Implementation Plan

> **Workspace:** `D:\Project\Ferro Board`  
> **Target Version:** `0.1.8` (nâng cấp từ `0.1.7`)  
> **Mục tiêu:** Thiết kế lại toàn diện màn hình **Home** thành **Bento Command Center (2 cột `65% / 35%`)**, triệt tiêu lỗi "bức tường Overdue", lỗi viền lồng viền (box-in-box) và khoảng trống dư thừa, đồng thời tối ưu hiệu năng WebView2 cho cả **4 chế độ giao diện** (`Liquid Glass` / `M3 Expressive` × `Dark` / `Light`) và song ngữ **Tiếng Việt (`vi`) / English (`en`)**.

---

## 0. Nguyên tắc An toàn & Guardrails (Bắt buộc cho mọi Stage)

1. **Đồng bộ phiên bản:** Cập nhật `0.1.8` tại `package.json`, `src-tauri/tauri.conf.json`, và `src-tauri/Cargo.toml`.
2. **Không phá vỡ `OpenBoard.sqlite` & lõi `ferro-core`:** Không `ALTER TABLE` lên 20 bảng gốc; toàn bộ dữ liệu Home (Tasks, Overdue, Time-Blocks, Pomodoro, Cycle, MCP status) đọc từ các store và Tauri commands đã có sẵn ở v0.1.4–v0.1.7.
3. **An toàn React 19 + Zustand v5 (Chống re-render dây chuyền):**
   - Tuyệt đối không trả về object/array mới trực tiếp trong selector Zustand (luôn trả về primitive hoặc bọc `useShallow`).
   - **Tách biệt hoàn toàn** nhánh render của đồng hồ Pomodoro (tick mỗi `1s`) khỏi danh sách Task bên cột trái bằng `React.memo` và subscription cục bộ để tránh re-render toàn trang Home mỗi giây.
4. **Chuẩn GPU Motion & Liquid Glass trên WebView2:**
   - Chỉ animate `transform`, `opacity`, `stroke-dashoffset`, `clip-path`.
   - Ánh sáng **Specular Highlight** (`--mx`/`--my`) chỉ gắn cục bộ trên `.bento-card` đang hover qua `requestAnimationFrame` ở chế độ `Liquid Glass` (tuyệt đối không gắn lên `:root`, tự tắt với `prefers-reduced-motion`).
   - Mọi modal (Daily Review, Spotlight, Task Detail) luôn render qua **Portal** ngoài các container có `transform` để không làm mất `backdrop-filter`.
5. **Triển khai cuốn chiếu:** Sau mỗi Stage, chạy xanh `npm --prefix frontend run typecheck`, `npm --prefix frontend run test`, `npm --prefix frontend run build` (và `cargo test --workspace` nếu có sửa Rust) trước khi sang Stage tiếp theo.

---

## Stage 1 — Kiến trúc Khung Bento, Header & Smart Quick Add Island

### 1.1. Dọn trùng lặp Sidebar & Nâng cấp Greeting Header
- **Sidebar:** Gỡ nút `Daily Review` bị lặp ở đáy Sidebar (giữ duy nhất 1 nút CTA nổi bật trên Header trang Home và trong Command Palette `Ctrl+K`), giữ gọn `Settings` + trạng thái `SQLite WAL Ready`.
- **Greeting Header (`HomeHeader.tsx`):**
  - Chào theo khung giờ địa phương (`Good morning / afternoon / evening` & bản dịch `vi`), ngày hiện tại (`tabular-nums`), tổng số task đang mở (`openCount`), và badge lĩnh vực người dùng đã chọn từ Onboarding.
  - **Animated Segmented Pill (`Day | Week | Focus | Cards`):** Dùng viên kính trượt (**Sliding Lens**) tính toán `offsetLeft` + `offsetWidth` bằng `transform: translateX(...)` (cập nhật lại khi đổi theme/ngôn ngữ/resize).
  - Nút **`Daily Review`** nổi bật cạnh Segmented Pill.

### 1.2. Smart Quick Add Island (`HomeQuickAdd.tsx`)
- Tái sử dụng pure module `smartTaskParser.ts` (từ v0.1.7) để phân tích tiếng Việt/Anh (`ngày mai`, `tomorrow`, `!high`, `#Label`, `@Project`).
- **Hành vi đóng/mở gọn gàng:**
  - Mặc định thu gọn thành 1 thanh đảo kính nổi gọn gàng (Chọn Project + Ô nhập + Nút `+ Add`), **ẩn dòng Tip** để giảm nhiễu thị giác.
  - Khi người dùng focus hoặc gõ chữ, thanh mở rộng mượt mà hiển thị **NLP Preview Chips** (có nút `×` để hủy từng chip trả về chữ thường) + dòng Tip ngắn.
  - **IME-Safe:** Không ghi đè chuỗi trong `<input>` khi `isComposing === true` (UniKey/EVKey).
  - Khi submit: thêm Task mới, phát Toast kèm nút **Hoàn tác (`Ctrl+Z`)**.

### 1.3. Responsive 2-Column Bento Grid
- Cấu trúc `grid-template-columns: minmax(0, 1.85fr) minmax(300px, 1fr)`, `max-width: 1380px`, `gap: 20px`.
- Tự động chuyển về **1 cột** khi bề rộng vùng nội dung `< 1040px` (bao gồm trường hợp người dùng đang bật **Split View** ở v0.1.7 để không bị ép bẹp 2 cột).

---

## Stage 2 — Cột trái: Action Stream (Triệt tiêu Box-in-Box & Bức tường Overdue)

### 2.1. Project Context Filter Pills (`HomeProjectFilters.tsx`)
- Dãy pill lọc nhanh ngay đầu cột trái: `All` + từng Project đang hoạt động (kèm chấm màu Project và bộ đếm `tabular-nums`).
- Cho phép click lọc tức thì toàn bộ cột trái (Overdue, Top 3 Focus, Danh sách Today/Week/Cards) mà không cần rời trang Home.

### 2.2. Smart Overdue Triage Banner (`HomeOverdueBanner.tsx`)
- **Mặc định thu gọn** thành 1 thanh cảnh báo tinh tế (gradient đỏ-cam dịu) khi có task quá hạn:
  - Hiển thị badge số lượng quá hạn (`tabular-nums`) + tóm tắt số project bị ảnh hưởng.
  - 2 nút hành động 1-click: **`Triage in Daily Review`** (mở thẳng Daily Review) và **`Expand ▼`**.
- **Khi mở rộng:** Hiển thị danh sách quá hạn bên trong 1 Grouped Card liền mạch, kèm nút **`Move all to Today`** — gom toàn bộ thao tác dời ngày thành **1 bước Undo duy nhất** trong `useUndoStore` (có CAS Guard).
- Tự động ẩn khi không có việc quá hạn hoặc khi người dùng chuyển sang tab **`Focus`**.

### 2.3. Top 3 Focus Today (`HomeTopFocus.tsx`)
- Lưới 3 thẻ mini nổi bật (`repeat(3, minmax(0, 1fr))`), tự động chọn Top 3 việc ưu tiên cao nhất hôm nay (hoặc việc người dùng ghim Focus):
  - Thanh chỉ báo màu Project dọc `3.5px` ở cạnh trái, mã thẻ, thời lượng dự kiến, và nút **`▶ Focus`** nạp thẳng thẻ vào Pomodoro bên cột phải và bắt đầu đếm giờ.

### 2.4. Unified Grouped Task Container (`HomeTaskList.tsx`)
- **Loại bỏ hoàn toàn lỗi viền lồng viền (box-in-box):** Bọc toàn bộ danh sách vào **1 đảo kính / M3 card duy nhất**, các dòng phân tách nhau bằng đường hairline siêu mảnh (`1px`).
- **Cấu trúc mỗi dòng Task (`HomeTaskRow.tsx`):**
  - Nút tick tròn có hiệu ứng vẽ dấu tích SVG (`stroke-dashoffset`).
  - **Chấm màu Project ngay bên trái tiêu đề** để quét mắt nhận diện ngữ cảnh tức thì.
  - Tiêu đề (hỗ trợ **Double-click** hoặc **`F2`** sửa inline gắn `ReloadGuard`), pill Label, chấm Priority, và cụm mã thẻ + hạn chót căn phải (`tabular-nums`).
  - **Hover / Focus-Within Inline Actions (Zero Layout Shift):** Lớp overlay `position: absolute` bên phải hiển thị nhanh **`▶ Focus`**, **`Tomorrow`**, **`Priority`** mà không làm nhảy chiều cao dòng.
- **Hỗ trợ đủ 4 chế độ xem:**
  - `Day`: Danh sách gom nhóm `Today & Upcoming`.
  - `Week`: Chia nhóm theo ngày/tuần (`Today` / `Upcoming This Week`).
  - `Focus`: Ẩn Overdue & Upcoming, chỉ giữ Top 3 Focus + hàng đợi Today.
  - `Cards`: Lưới Bento 2 cột cho những người thích xem dạng thẻ.

---

## Stage 3 — Cột phải: Living Context Rail

### 3.1. Focus & Pomodoro Card (`HomePomodoroCard.tsx` — `React.memo`)
- Kết nối trực tiếp với **Pomodoro / Time Tracking Store** hiện có (không tạo bộ đếm song song gây lệch state với Topbar hay Floating Widget).
- Hiển thị vòng tròn tiến độ SVG, đồng hồ `tabular-nums`, tiêu đề Task đang tập trung, preset `25/5` & `50/10`, và nút **Start / Pause / Reset**.

### 3.2. Mini Today's Agenda (`HomeMiniTimeline.tsx`)
- Hiển thị lát cắt khung giờ trong ngày (mặc định cửa sổ **6 giờ linh hoạt** quanh giờ hiện tại, ví dụ từ `currentHour - 1` đến `currentHour + 5`, hoặc cố định `08:00–20:00` có thể cuộn nhẹ).
- Đường chỉ thị thời gian thực (**Now Line**) cập nhật mỗi `60s` theo Local Timezone (tự tạm dừng khi `document.hidden === true`).
- Hiển thị các `TimeBlock` hôm nay (đọc từ store Time-Blocking v0.1.5); cho phép **click vào ô giờ trống** để xếp nhanh việc ưu tiên tiếp theo của Today vào khung giờ đó (kèm Undo Toast).

### 3.3. Today's Pulse & Cycle Card (`HomePulseCard.tsx`)
- **Active Cycle Ring:** Vòng tròn phần trăm hoàn thành Cycle đang chạy + chỉ số hôm nay (`X / Y done · Xh Ym focus` tính theo `00:00–23:59` Local Timezone).
- **7-Day GPU Sparkline:** Biểu đồ 7 cột ngày trong tuần dùng `transform: scaleY(...)` trên lớp fill bên trong track có `overflow: hidden` + `border-radius` (giữ nguyên bo góc không bị méo).
- **MCP / AI Agent Status Pill:** Hiển thị trạng thái kết nối `ferroboard.exe` / số lượng AI Agent đang active (click để mở nhanh `Agent Activity Feed` hoặc `Settings -> CLI & MCP`).

---

## Stage 4 — Motion Polish, Accessibility & Kiểm thử Toàn diện (`agent-desktop`)

### Tầng 1: Unit & Build Verification
- Chạy `npm --prefix frontend run typecheck`, `npm --prefix frontend run test`, `npm --prefix frontend run build` (xác nhận entry JS bundle không tăng đột biến).
- Bổ sung unit test cho: logic gom nhóm Overdue/Today/Upcoming, `Move all to Today` batch Undo, và đồng bộ `HomePomodoroCard` với timer store.

### Tầng 2: E2E & Visual Audit bằng `agent-desktop` (DB cô lập)
Chụp ảnh bằng chứng vào `test-artifacts/screenshots/v0.1.8/` trên đủ **4 tổ hợp giao diện**:
1. `01_home_bento_glass_dark.png` & `02_home_bento_glass_light.png` (Liquid Glass Dark/Light — kiểm tra độ tách lớp, specular rim, Overdue banner thu gọn).
2. `03_home_bento_m3_dark.png` & `04_home_bento_m3_light.png` (M3 Expressive Dark/Light — kiểm tra tonal surface, bo góc `26px`, không có viền thừa).
3. `05_home_overdue_expanded_and_cards.png` (Kiểm tra mở rộng Overdue, chuyển tab `Cards` & `Week`).
4. `06_home_narrow_responsive.png` (Kiểm tra viewport `< 1040px` / Split View tự gộp về 1 cột mượt mà không tràn ngang).
- **Kiểm thử thủ công bắt buộc:** Gõ trực tiếp tiếng Việt bằng **UniKey / EVKey** vào **Smart Quick Add** và **Inline Rename** để xác nhận không gãy dấu IME.

### Tầng 3: Dọn dẹp & Đóng gói
- Đóng sạch process test, xóa `test-artifacts/`, cập nhật ảnh Home mới vào `docs/screenshots/` và `README.md`.
- Build bản release `.msi` / `-setup.exe` (xử lý khóa ký updater đồng bộ).