import type { ChangelogVersion } from './types';

export const V1_3_CHANGELOG: ChangelogVersion = {
  version: '1.3.0',
  releasedAt: '2027-01-01',
  badge: {
    vi: 'Mới nhất',
    en: 'Latest',
  },
  title: {
    vi: 'Autonomous AI, MCP Pet & DevOps Powerhouse',
    en: 'Autonomous AI, MCP Pet & DevOps Powerhouse',
  },
  subtitle: {
    vi: 'Standalone ferro-mcp.exe, Unified AI (Local + BYOK), Pet Chat 2 chiều, Mission Control, AI Architect & Git/CLI Automations.',
    en: 'Standalone ferro-mcp.exe, Unified AI (Local + BYOK), 2-way Pet Chat, Mission Control, AI Architect & Git/CLI Automations.',
  },
  features: [
    {
      id: 'v13-pet-chat-mcp',
      version: '1.3.0',
      category: 'new',
      title: {
        vi: 'ferro-mcp.exe & Pet Chat 2 Chiều (Antigravity / Claude / Codex)',
        en: 'ferro-mcp.exe & 2-Way Pet Chat (Antigravity / Claude / Codex)',
      },
      summary: {
        vi: 'Binary Rust độc lập khởi động <5ms, 13 công cụ phẳng, Local Authenticated Bridge + SQLite WAL fallback khi đóng GUI. Hỗ trợ hỏi-đáp 2 chiều qua bong bóng Pet (ferro_pet_ask) và gõ tiếng Việt IME mượt mà.',
        en: 'Standalone Rust binary (<5ms cold start) with 13 flat MCP tools, authenticated localhost Bridge + WAL fallback when GUI is closed, and live 2-way Pet Q&A (ferro_pet_ask) with Windows IME support.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'v13-pet-chat-mcp',
        ctaLabel: {
          vi: 'Thử Pet Chat & MCP Q&A',
          en: 'Try Pet Chat & MCP Q&A',
        },
      },
    },
    {
      id: 'v13-mission-control',
      version: '1.3.0',
      category: 'new',
      title: {
        vi: 'Mission Control (Human-in-the-Loop Git Diff Review)',
        en: 'Mission Control (Human-in-the-Loop Git Diff Review)',
      },
      summary: {
        vi: 'Theo dõi từng bước Agent chạy trong Vault hiện tại, soi Local Git Diff trực tiếp, bấm Approve đẩy thẻ sang Done hoặc Trả về sửa tiếp để Agent đọc qua ferro_agent_get_feedback.',
        en: 'Track live Agent runs per Vault, inspect Local Git Diffs inline, Approve to move tasks to Done, or request changes back to the Agent via ferro_agent_get_feedback.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'v13-mission-control',
        ctaLabel: {
          vi: 'Thử Mission Control (RAM)',
          en: 'Try Mission Control (RAM)',
        },
      },
    },
    {
      id: 'v13-ai-architect',
      version: '1.3.0',
      category: 'new',
      title: {
        vi: 'Unified AI Providers (Local + BYOK) & AI Architect',
        en: 'Unified AI Providers (Local + BYOK) & AI Architect',
      },
      summary: {
        vi: 'Hỗ trợ Ollama, LM Studio, Gemini, Claude & OpenAI (khóa key 100% trong OS keyring). AI Architect biến Docs Hub/Spec thành bản nháp Dry-Run Epic/Task/Blocks (chống chu trình vòng) và ghi trong 1 transaction.',
        en: 'Supports Ollama, LM Studio, Gemini, Claude & OpenAI (keys sealed in OS keyring). AI Architect converts Docs Hub/Specs into DAG-validated Dry-Run graphs committed in 1 atomic transaction.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'v13-ai-architect',
        ctaLabel: {
          vi: 'Thử AI Architect (RAM)',
          en: 'Try AI Architect (RAM)',
        },
      },
    },
    {
      id: 'v13-git-power-automations',
      version: '1.3.0',
      category: 'windows-native',
      title: {
        vi: 'Git-Driven & Power Automations (Safe CLI Hooks + Webhooks)',
        en: 'Git-Driven & Power Automations (Safe CLI Hooks + Webhooks)',
      },
      summary: {
        vi: 'Tự chuyển cột khi checkout nhánh/merge vào main (chống bão git pull qua last_processed_oid). CLI Hook chạy trực tiếp bằng env vars với cổng SHA-256 Trust-per-Machine + Webhook Telegram/Discord/Slack.',
        en: 'Auto-transition cards on branch checkout and merge to main (pull-storm guarded by last_processed_oid), Trust-per-Machine CLI hooks via env vars, and keyring-backed Telegram/Discord/Slack webhooks.',
      },
      demoConfig: {
        mode: 'ephemeral-sandbox',
        sandboxKind: 'v13-git-power-automations',
        ctaLabel: {
          vi: 'Thử Git & CLI Automation',
          en: 'Try Git & CLI Automation',
        },
      },
    },
  ],
};
