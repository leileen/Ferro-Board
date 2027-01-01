import type { ChangelogVersion } from './types';

export const V1_1_CHANGELOG: ChangelogVersion = {
  version: '1.1.0',
  releasedAt: '2027-01-01',
  badge: { vi: 'Mới', en: 'New' },
  title: {
    vi: 'Windows Native Beast & Interactive Demo Engine',
    en: 'Windows Native Beast & Interactive Demo Engine',
  },
  subtitle: {
    vi: 'Móng kiến trúc VaultContext + EventBus, Custom Fields, Gantt Auto-Cascade, Local Git Live-Binding, Agent Telemetry và Deep Work Engine.',
    en: 'VaultContext + EventBus foundation, Custom Fields, Gantt Auto-Cascade, Local Git Live-Binding, Agent Telemetry, and Deep Work Engine.',
  },
  features: [
    {
      id: 'v11-changelog-engine',
      version: '1.1.0',
      category: 'new',
      title: {
        vi: 'Cửa sổ Changelog 2 cột & Spotlight Tour',
        en: '2-Column Changelog & Spotlight Tour',
      },
      summary: {
        vi: 'Khám phá tính năng mới ngay trong ứng dụng với hướng dẫn bám tọa độ data-tour-id và phím ←/→/Esc.',
        en: 'Explore new releases inside the app with ResizeObserver-backed Spotlight Tours and ←/→/Esc shortcuts.',
      },
      demoConfig: {
        mode: 'spotlight-tour',
        ctaLabel: { vi: 'Demo hướng dẫn', en: 'Guided Tour' },
        steps: [
          {
            id: 'tour-changelog-btn',
            targetId: 'topbar.changelog',
            title: { vi: 'Hộp quà Changelog & Demo', en: 'Changelog & Demo Gift Icon' },
            body: {
              vi: 'Bấm biểu tượng hộp quà bất cứ lúc nào để mở lại bảng cập nhật và chạy demo tương tác.',
              en: 'Click this gift button anytime to reopen release notes and launch interactive demos.',
            },
            placement: 'bottom',
          },
          {
            id: 'tour-gantt-tab',
            targetId: 'sidebar.nav-gantt',
            title: { vi: 'Tab Timeline (Gantt) mới', en: 'New Timeline (Gantt) Tab' },
            body: {
              vi: 'Xem lộ trình đa tuần/tháng/quý và kéo thả đẩy lùi dây chuyền Auto-Cascade.',
              en: 'Track multi-week/month/quarter schedules with drag-to-reschedule Auto-Cascade.',
            },
            placement: 'right',
          },
          {
            id: 'tour-agent-btn',
            targetId: 'topbar.agent',
            title: { vi: 'Giám sát AI Agent (MCP)', en: 'AI Agent Telemetry (MCP)' },
            body: {
              vi: 'Theo dõi trạng thái các AI Agent đang xử lý công việc theo thời gian thực.',
              en: 'Monitor AI agents actively working on your tasks in real time.',
            },
            placement: 'bottom',
          },
        ],
      },
    },
    {
      id: 'v11-custom-fields',
      version: '1.1.0',
      category: 'new',
      title: {
        vi: 'Custom Fields Core (8 kiểu dữ liệu)',
        en: 'Custom Fields Core (8 Property Types)',
      },
      summary: {
        vi: 'Số, Tiền tệ, Select, Multi-Select, Date Range, URL, Checkbox và Progress với batch-load chống N+1 query.',
        en: 'Number, Currency, Select, Multi-Select, Date Range, URL, Checkbox, and Progress with zero-N+1 batch loading.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'custom-fields',
        ctaLabel: { vi: 'Dùng thử ngay', en: 'Try Live Sandbox' },
      },
    },
    {
      id: 'v11-gantt-cascade',
      version: '1.1.0',
      category: 'new',
      title: {
        vi: 'Gantt Timeline & Auto-Cascade (1 bước Undo)',
        en: 'Gantt Timeline & Auto-Cascade (1-Step Undo)',
      },
      summary: {
        vi: 'Dùng chung dữ liệu Blocks của Spatial Graph, có Cycle Guard chống lặp vô hạn và gom toàn bộ chuỗi đẩy lùi vào 1 Undo nguyên tử.',
        en: 'Shares Blocks edges from Spatial Graph, guards against cycles, and wraps the entire cascade into 1 atomic Undo.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'gantt-cascade',
        ctaLabel: { vi: 'Dùng thử ngay', en: 'Try Live Sandbox' },
      },
    },
    {
      id: 'v11-git-telemetry',
      version: '1.1.0',
      category: 'new',
      title: {
        vi: 'Local Git Live-Binding & Agent Telemetry v1',
        en: 'Local Git Live-Binding & Agent Telemetry v1',
      },
      summary: {
        vi: 'Đọc trực tiếp .git cục bộ (0ms, offline), nút 1-Click Create Branch an toàn (kiểm tra dirty tree) và Live Pulse Pill cho AI Agent.',
        en: 'Zero-latency offline .git reading, safe 1-Click Create Branch (with dirty-tree guard), and live AI Agent pulse pills.',
      },
      demoConfig: {
        mode: 'spotlight-tour',
        ctaLabel: { vi: 'Demo hướng dẫn', en: 'Guided Tour' },
        steps: [
          {
            id: 'git-board-nav',
            targetId: 'sidebar.nav-board',
            view: 'board',
            title: { vi: 'Live Pulse Pill trên thẻ công việc', en: 'Live Pulse Pill on Task Cards' },
            body: {
              vi: 'Khi AI Agent báo trạng thái qua MCP, thẻ công việc sẽ hiển thị chấm nhịp và thời gian chạy trực tiếp.',
              en: 'When an AI agent reports status via MCP, the task card shows a live pulse badge and elapsed time.',
            },
            placement: 'right',
          },
          {
            id: 'git-agent-topbar',
            targetId: 'topbar.agent',
            title: { vi: 'Ngăn Agent Live Log', en: 'Agent Live Log Drawer' },
            body: {
              vi: 'Mở nhanh danh sách claim và bước thực thi mới nhất; mở từng Task để xem Git Activity & tạo nhánh.',
              en: 'Inspect active claims and latest steps here; open any task to view Git Activity and create branches.',
            },
            placement: 'bottom',
          },
        ],
      },
    },
    {
      id: 'v11-drop-shelf',
      version: '1.1.0',
      category: 'windows-native',
      title: {
        vi: 'Liquid Glass Drop Shelf (Win 10/11)',
        en: 'Liquid Glass Drop Shelf (Win 10/11)',
      },
      summary: {
        vi: 'Khay thả nổi mép trên màn hình, chỉ trượt xuống khi đang kéo file hoặc nhấn Alt+Shift+D — không cản click thanh tab.',
        en: 'Top-edge floating drop shelf that slides down only during real drags or Alt+Shift+D — never blocks browser tabs.',
      },
      demoConfig: {
        mode: 'live-simulator',
        simulatorKind: 'drop-shelf',
        durationSecs: 15,
        ctaLabel: { vi: 'Chạy giả lập', en: 'Run 15s Simulator' },
      },
    },
    {
      id: 'v11-deep-work-soundscape',
      version: '1.1.0',
      category: 'windows-native',
      title: {
        vi: 'Deep Work Engine, Focus Assist & Soundscape',
        en: 'Deep Work Engine, Focus Assist & Soundscape',
      },
      summary: {
        vi: 'Context Tracking opt-in (100% cục bộ), Windows DND tự khôi phục, và Web Audio Soundscape (Brown, Pink, Rain, Cafe) 0MB.',
        en: 'Opt-in local Context Tracking, restorable Windows Focus Assist DND, and zero-asset Web Audio Soundscape.',
      },
      demoConfig: {
        mode: 'live-simulator',
        simulatorKind: 'deep-work-soundscape',
        durationSecs: 15,
        ctaLabel: { vi: 'Nghe thử ngay', en: 'Try Soundscape' },
      },
    },
  ],
};
