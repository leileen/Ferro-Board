# Ferro Board v0.1.9 — Ferro Companion (Desktop Pet) Implementation Plan

> **Workspace:** `D:\Project\Ferro Board`  
> **Target Version:** `0.1.9` (nâng cấp từ `0.1.8`)  
> **Mục tiêu:** Xây dựng trợ lý đồng hành **Ferro Companion** (3 biến thể: **Ferro Orb**, **Ferro Bot**, **Ferro Cat**; 8 trạng thái; 3 tính cách lời thoại) hoạt động liền mạch ở cả 2 chế độ: **Đậu góc dưới trái trong App** (nhắc việc & Mini Briefing) và **Always-on-Top ngoài màn hình Desktop** khi bật Focus/Pomodoro.

---

## 0. Nguyên tắc An toàn & Guardrails (Bắt buộc cho mọi Stage)

1. **Đồng bộ phiên bản:** Cập nhật `0.1.9` đồng bộ tại `package.json`, `src-tauri/tauri.conf.json`, và `src-tauri/Cargo.toml`.
2. **Bảo toàn 100% `OpenBoard.sqlite` & lõi `ferro-core`:** Không `ALTER TABLE` lên 20 bảng lõi. Cấu hình Companion lưu riêng tại `app_data_dir/companion-prefs.json` (`skin`, `persona`, `enabled`, `autoPopOnFocus`, `ghostMode`, `localAiBriefing`, `corner`, `lastPosition`).
3. **Zero-CPU khi Idle & Chuẩn GPU Motion:**
   - Dựng toàn bộ 3 biến thể Pet bằng **Procedural SVG + CSS GPU Animation** (`transform`, `opacity`, `stroke-dashoffset`), tự ăn theo biến `--accent` và cả **4 chế độ giao diện** (`Liquid Glass` / `M3 Expressive` × `Dark` / `Light`).
   - Tự động tạm dừng vòng lặp eye-tracking & animation khi `document.hidden === true` hoặc khi hệ thống bật `prefers-reduced-motion: reduce`.
4. **Không spam IPC mỗi giây:** Cửa sổ `companion` và cửa sổ `main` chỉ đồng bộ trạng thái Timer qua Tauri Event (`ferro:timer-sync`) tại các mốc chuyển đổi (`start`, `pause`, `resume`, `plus5`, `reset`, `done`), sau đó tự tick đồng hồ cục bộ theo mốc `started_at` / `remaining_secs`.
5. **An toàn React 19 + Zustand v5:** Không trả về object/array mới trực tiếp trong selector; tách riêng component đếm giờ bằng `React.memo`.
6. **Triển khai cuốn chiếu:** Chạy xanh `cargo test --workspace`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run test`, `npm --prefix frontend run build` sau mỗi Stage.

---

## Stage 1 — Cửa sổ Companion Tauri v2, Capabilities & Multi-Monitor Safety (Rust)

### 1.1. Cấu hình cửa sổ phụ (`src-tauri/tauri.conf.json` & `src-tauri/src/companion.rs`)
- Khai báo cửa sổ `companion` (khởi tạo `visible: false` mặc định):
  - `decorations: false`, `transparent: true`, `alwaysOnTop: true`, `skipTaskbar: true`, `shadow: false`, `resizable: false`, `focus: false`.
  - Route riêng siêu nhẹ: `index.html?mode=companion`.
- Khai báo đầy đủ quyền cho cửa sổ `companion` trong `src-tauri/capabilities/` (di chuyển cửa sổ, `set_ignore_cursor_events`, `set_always_on_top`, `outer_position`, `available_monitors`, và các IPC commands cần thiết).

### 1.2. Quản lý vị trí, Hít 4 góc & Multi-Monitor Clamp (`companion.rs`)
- Expose Tauri commands:
  - `get_companion_prefs()` / `save_companion_prefs(prefs)`
  - `show_companion()` / `hide_companion()` / `toggle_companion_sleep()`
  - `set_companion_ignore_cursor(ignore: bool)` (phục vụ click-through vùng trong suốt và Ghost Mode).
  - `snap_companion_to_corner(corner: "tl" | "tr" | "bl" | "br")`: tính toán tọa độ theo `available_monitors()` (xử lý chuẩn **Physical vs Logical DPI** của Windows Scaling 100%/125%/150%), đảm bảo không bao giờ bay ra ngoài màn hình khi người dùng rút màn hình rời.
- **Đóng app sạch sẽ:** Khi chọn **Quit** từ System Tray, đóng sạch cả `main`, `widget` và `companion` (0 process nền sót lại).

---

## Stage 2 — Procedural SVG Pet Engine & Bộ não Lời thoại (Frontend)

### 2.1. Shared Pet Avatar (`frontend/src/features/companion/PetAvatar.tsx`)
- Tích hợp trọn vẹn **3 biến thể** từ bản demo đã duyệt:
  1. **`orb` (Ferro Orb — Mặc định):** Giọt thủy tinh lỏng có viền sáng specular ở **Liquid Glass**; tự biến hình hữu cơ ở **M3 Expressive** (Tròn bình thường → Bo vuông `squircle` khi Focus → Bông hoa xoay khi Hoàn thành).
  2. **`bot` (Ferro Bot — Tech/Dev):** Khung máy bo tròn + visor kính cong mắt LED + ăng-ten nổi báo tín hiệu MCP.
  3. **`cat` (Ferro Cat — Tối giản):** Dáng vector thanh lịch, đuôi vẫy mềm và tai giật nhẹ tự nhiên.
- **8 trạng thái & Đạo cụ đi kèm:**
  - `normal` (mắt theo chuột 60fps giới hạn biên `[-5.5px, +5.5px]`), `focus` (tai nghe + vòng tiến độ SVG), `break` (ly cà phê bốc khói + mắt cười), `overdue` (giọt mồ hôi + mắt lo lắng), `celebrate` (bật nhảy + lấp lánh), `mcp` (hào quang nét đứt + huy hiệu tia sét AI Agent), `sleep` (thụt nửa thân xuống mép + chữ `Zz`), `ghost` (mờ 30%).

### 2.2. Bộ não Lời thoại 2 Tầng (`companionDialogue.ts`)
- **Tầng 1 — Contextual Rule Engine (100% Offline, song ngữ `vi` / `en`):**
  - Đọc dữ liệu thật: giờ trong ngày, Top 3 Focus, số lượng Overdue, thời gian Focus đã trôi qua, và trạng thái MCP Agent.
  - Hỗ trợ **3 tính cách (Persona):** `zen` (Tối giản), `friendly` (Đồng hành), `coach` (Nghiêm khắc hài hước).
  - Bộ **Milestone Nudges** tự tắt sau 4 giây tại các mốc: 50% phiên Focus, 25p / 45p / 60p tập trung liên tục, hết phiên Pomodoro, và cảnh báo nhẹ nếu quên tắt Timer quá 90 phút.
- **Tầng 2 — Local AI Briefing (Tùy chọn, dùng lại hạ tầng Ollama/LM Studio v0.1.4):**
  - Nút **"Hỏi Ferro hôm nay làm gì?"** trong Mini Briefing Popover → gửi tóm tắt Top 5 task + hạn chót cho Local AI, trả về lời khuyên 2 câu ngắn gọn; tự động fallback về Rule Engine nếu Local AI offline hoặc quá timeout `5s`.

---

## Stage 3 — Tích hợp 2 Chế độ: Trong App & Always-on-Top Desktop

### 3.1. Chế độ Trong App (`InAppCompanion.tsx`)
- Đậu gọn ở góc dưới trái vùng nội dung của Main Window (tự ẩn khi người dùng đang bật cửa sổ Always-on-Top bên ngoài để không hiện 2 con pet cùng lúc).
- **Morning / Daily Briefing:** Khi vừa mở app, hiện bong bóng thoại 1–2 dòng điểm tin việc hôm nay (tự thu gọn sau 6 giây hoặc khi click ra ngoài).
- **Mini Briefing Popover:** Bấm vào Pet mở popover liệt kê **Top 3 việc trọng tâm hôm nay** kèm nút **▶ Tập trung**, nút mở **Tổng kết ngày**, và nút **Hỏi Local AI**.
- **Phản ứng sống:** Lắng nghe sự kiện hoàn thành task (chuyển sang `celebrate` 3 giây), nhắc nhẹ mở Daily Review sau `17:30` nếu còn việc tồn.

### 3.2. Chế độ Always-on-Top ngoài Desktop (`frontend/src/companion/CompanionApp.tsx`)
- Tự động bật lên (nếu bật `autoPopOnFocus`) ngay khi người dùng bấm **Start Focus / Pomodoro** từ Home, Board, hoặc Mini Briefing.
- **Hiển thị siêu gọn:** Thân Pet + vòng tiến độ SVG + **Focus Pill** (`tabular-nums` hiển thị thời gian đã trôi qua hoặc còn lại). Di chuột vào mới hiện tên task và 3 nút nhỏ: **`Tạm dừng`**, **`+5p`**, **`Xong`**.
- **Kéo thả hít 4 góc:** Kéo trực tiếp thân Pet để di chuyển; thả tay tự hít nam châm vào góc gần nhất (`tl`, `tr`, `bl`, `br`) và tự đảo chiều Focus Pill sang trái/phải cho khỏi tràn mép màn hình.
- **Chống làm phiền:**
  - **Ghost Mode:** Mờ 30% + bật click-through cho vùng nền.
  - **Sleep / Peek Mode:** Thụt nửa đầu xuống mép dưới màn hình khi đang share screen họp hoặc xem video.

---

## Stage 4 — Settings, System Tray & Kiểm thử Toàn diện (`agent-desktop`)

### 4.1. Cài đặt & System Tray
- Thêm mục **`Settings -> Companion (Trợ lý Pet)`**:
  - Bộ chọn Skin trực quan (**Ferro Orb / Ferro Bot / Ferro Cat**) có khung xem trước trực tiếp.
  - Bộ chọn Persona (**Zen / Đồng hành / Coach**).
  - Các công tắc: *Bật Ferro Companion*, *Tự nổi Always-on-Top khi Focus*, *Chế độ bóng ma (Ghost Mode)*, *Bật gợi ý bằng Local AI*, và tùy chọn phối hợp với **Floating Widget** (dùng Pet / dùng Widget / cả hai).
- Cập nhật **System Tray menu**: thêm *Hiện/Ẩn Ferro Companion* và *Chế độ Ngủ (Peek)*.

### 4.2. Kiểm thử & Đóng gói
- **Unit tests:** `cargo test --workspace` (test multi-monitor clamp & prefs) và Vitest (test `companionDialogue.ts` đủ 3 persona × 8 state × VI/EN, test đồng bộ timer).
- **E2E & Visual Audit bằng `agent-desktop` (DB cô lập):**
  - Chụp ảnh bằng chứng vào `test-artifacts/screenshots/v0.1.9/`:
    1. `01_companion_in_app_briefing.png` (Pet đậu góc trái + Mini Briefing Popover).
    2. `02_companion_ontop_focus.png` (Cửa sổ Always-on-Top đang chạy Focus Pill + tai nghe).
    3. `03_companion_settings_skins.png` (Màn hình `Settings -> Companion` đổi qua lại 3 skin & 2 Design System).
  - Xác nhận `app-runtime.log` sạch 0 lỗi IPC/panic, đóng sạch cả `main` và `companion` khi Quit.