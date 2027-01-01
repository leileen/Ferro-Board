import type { ChangelogVersion } from './types';

export const V1_2_CHANGELOG: ChangelogVersion = {
  version: '1.2.0',
  releasedAt: '2027-01-01',
  title: {
    vi: 'All-in-One Local Workspace',
    en: 'All-in-One Local Workspace',
  },
  subtitle: {
    vi: 'Multi-Vaults độc lập, Virtual Table 120fps, Local Markdown Docs kiểu Notion & Spatial Whiteboard.',
    en: 'Isolated Multi-Vaults, 120fps Virtual Table, Notion-style Local Markdown Docs & Spatial Whiteboard.',
  },
  features: [
    {
      id: 'v12-vault-switcher',
      version: '1.2.0',
      category: 'new',
      title: {
        vi: 'Multi-Vaults & Vault Switcher (Ctrl+Shift+W)',
        en: 'Multi-Vaults & Vault Switcher (Ctrl+Shift+W)',
      },
      summary: {
        vi: 'Tách biệt hoàn toàn DB OpenBoard.sqlite, attachments/, Sync E2E và ngữ cảnh MCP Hub giữa các Vault. Chuyển đổi nguyên tử qua Ctrl+Shift+W mà không rò rỉ dữ liệu hay lock.',
        en: 'Fully isolate OpenBoard.sqlite, attachments/, E2E Sync, and MCP Hub context per Vault. Hot-swap atomically via Ctrl+Shift+W with zero lock leaks or cross-vault writes.',
      },
      demoConfig: {
        mode: 'spotlight-tour',
        ctaLabel: {
          vi: 'Hướng dẫn Vault Switcher',
          en: 'Tour Vault Switcher',
        },
        steps: [
          {
            id: 'step-vault-pill',
            targetId: 'sidebar.vault-pill',
            placement: 'right',
            title: {
              vi: 'Chuyển nhanh Vault ngay trên Sidebar',
              en: 'Quick-switch Vaults from Sidebar',
            },
            body: {
              vi: 'Bấm vào pill Vault này hoặc nhấn Ctrl+Shift+W từ bất kỳ đâu để tạo Vault mới, đổi màu Accent, hoặc mở thư mục Vault có sẵn.',
              en: 'Click this Vault pill or press Ctrl+Shift+W from anywhere to create a Vault, customize its Accent color, or open an existing folder.',
            },
          },
        ],
      },
    },
    {
      id: 'v12-virtual-table',
      version: '1.2.0',
      category: 'new',
      title: {
        vi: 'Virtual Table / Spreadsheet View (120fps)',
        en: 'Virtual Table / Spreadsheet View (120fps)',
      },
      summary: {
        vi: 'Lưới ảo hóa hỗ trợ 2.000+ dòng với Custom Fields v1.1, ghim cột trái, kéo giãn cột, Group By, Footer Aggregation (Sum/Avg/Min/Max/Count/% Xong) và khóa IME tiếng Việt an toàn.',
        en: 'Virtualized 2,000+ row grid wired directly to v1.1 Custom Fields with sticky left columns, resize, Group By, Footer Aggregation (Sum/Avg/Min/Max/Count/% Done), and Vietnamese IME-safe editing.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'virtual-table',
        ctaLabel: {
          vi: 'Thử nghiệm Bảng (RAM)',
          en: 'Try Table (RAM)',
        },
      },
    },
    {
      id: 'v12-notion-docs',
      version: '1.2.0',
      category: 'new',
      title: {
        vi: 'Local Markdown Docs Hub & Block Editor kiểu Notion',
        en: 'Local Markdown Docs Hub & Notion-Style Block Editor',
      },
      summary: {
        vi: 'Đồng bộ 2 chiều với file .md thật, giữ nguyên YAML Frontmatter, Slash Menu (/), kéo thả Block, bảo vệ chống vòng lặp SHA-256 và trích xuất Task sống [[CODE]] bằng Ctrl+Shift+T.',
        en: 'Two-way sync with real local .md files, verbatim YAML Frontmatter, Slash Menu (/), draggable blocks, SHA-256 watcher loop guard, and live [[CODE]] Task extraction via Ctrl+Shift+T.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'notion-docs',
        ctaLabel: {
          vi: 'Thử nghiệm Docs ↔ Task',
          en: 'Try Docs ↔ Task',
        },
      },
    },
    {
      id: 'v12-spatial-whiteboard',
      version: '1.2.0',
      category: 'improved',
      title: {
        vi: 'Spatial Whiteboard (Group Frames, Stickies, Images)',
        en: 'Spatial Whiteboard (Group Frames, Stickies, Images)',
      },
      summary: {
        vi: 'Nâng cấp không gian Spatial Graph: Group Frame kéo GPU 60fps với 1 bước Undo nguyên tử, Sticky Notes thích ứng Sáng/Tối, dán ảnh WebP (Ctrl+V), Free Edges, Mini-map & Viewport Culling.',
        en: 'Upgrades Spatial Graph with 60fps GPU Group Frame drag & 1-step atomic Undo, adaptive Sticky Notes, WebP image paste (Ctrl+V), Free Edges, Mini-map & Viewport Culling.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'spatial-whiteboard',
        ctaLabel: {
          vi: 'Thử nghiệm Whiteboard',
          en: 'Try Whiteboard',
        },
      },
    },
  ],
};
