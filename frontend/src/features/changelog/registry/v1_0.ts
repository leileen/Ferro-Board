import type { ChangelogVersion } from './types';

export const V1_0_CHANGELOG: ChangelogVersion = {
  version: '1.0.0',
  releasedAt: '2026-12-20',
  title: {
    vi: 'Phiên bản Flagship Windows Native',
    en: 'Flagship Windows Native Release',
  },
  subtitle: {
    vi: 'Thiết kế kép Liquid Glass / M3 Expressive, Cài đặt 2 cột, Sao lưu WAL an toàn và Liên kết Wikilinks.',
    en: 'Dual Liquid Glass / M3 Expressive themes, 2-column Settings, WAL-safe backups, and Wikilinks.',
  },
  features: [
    {
      id: 'v10-dual-theme',
      version: '1.0.0',
      category: 'improved',
      title: {
        vi: 'Dual Design System (Liquid Glass & M3 Expressive)',
        en: 'Dual Design System (Liquid Glass & M3 Expressive)',
      },
      summary: {
        vi: 'Chuyển đổi tức thì giữa kính lỏng Liquid Glass và Material 3 Expressive trên cả Sáng/Tối.',
        en: 'Switch instantly between Liquid Glass and Material 3 Expressive in both Light and Dark modes.',
      },
      demoConfig: {
        mode: 'spotlight-tour',
        ctaLabel: { vi: 'Demo hướng dẫn', en: 'Guided Tour' },
        steps: [
          {
            id: 'v10-ds-switch',
            targetId: 'topbar.design-system',
            title: { vi: 'Đổi hệ thống thiết kế', en: 'Switch Design System' },
            body: {
              vi: 'Bấm vào nút này để luân chuyển giữa Liquid Glass và M3 Expressive bất cứ lúc nào.',
              en: 'Click here to toggle between Liquid Glass and M3 Expressive at any time.',
            },
            placement: 'bottom',
          },
          {
            id: 'v10-ds-mode',
            targetId: 'topbar.theme-mode',
            title: { vi: 'Chế độ Sáng / Tối', en: 'Light / Dark Mode' },
            body: {
              vi: 'Mọi thành phần đều được tối ưu tương phản WCAG AA trên cả 4 tổ hợp giao diện.',
              en: 'Every component meets contrast targets across all 4 theme combinations.',
            },
            placement: 'bottom',
          },
        ],
      },
    },
    {
      id: 'v10-spatial-graph',
      version: '1.0.0',
      category: 'new',
      title: {
        vi: 'Spatial Dependency Graph & Critical Path',
        en: 'Spatial Dependency Graph & Critical Path',
      },
      summary: {
        vi: 'Trực quan hóa quan hệ chặn (Blocks) và đường găng của dự án theo thời gian thực.',
        en: 'Visualize blocking dependencies and the critical path across your project in real time.',
      },
      demoConfig: {
        mode: 'spotlight-tour',
        ctaLabel: { vi: 'Demo hướng dẫn', en: 'Guided Tour' },
        steps: [
          {
            id: 'v10-graph-nav',
            targetId: 'sidebar.nav-graph',
            view: 'graph',
            title: { vi: 'Màn hình Spatial Graph', en: 'Spatial Graph View' },
            body: {
              vi: 'Dữ liệu Blocks từ đồ thị này được dùng chung trực tiếp với Gantt Timeline ở v1.1.0.',
              en: 'Blocks edges here are shared directly with the v1.1.0 Gantt Timeline.',
            },
            placement: 'right',
          },
        ],
      },
    },
  ],
};
