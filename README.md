<p align="center">
  <img src="docs/logo.png" width="84" height="84" alt="Ferro Board Logo" />
</p>

<h1 align="center">Ferro Board</h1>

A fast, **local-first Kanban & Task Manager** built with **Rust**, **Tauri v2**, and **React 19** — inheriting the battle-tested `openboard-core` engine with a unified Dual Design System (**Material 3 Expressive** & **Liquid Glass**).

[![Rust](https://img.shields.io/badge/Rust-1.91%2B-000000?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=0A0A0A)](https://react.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## Visual Showcase

Switch instantaneously between **Material 3 Expressive** (borderless tonal surfaces, bold rounded geometry) and **Liquid Glass** (ambient mesh backdrop, translucent floating glass islands, specular rims) in both Light and Dark modes.

| Material 3 Expressive — Light | Material 3 Expressive — Dark |
| :---: | :---: |
| ![Material 3 Expressive Light](docs/screenshots/m3-expressive-light.png) | ![Material 3 Expressive Dark](docs/screenshots/m3-expressive-dark.png) |

| Liquid Glass — Light | Liquid Glass — Dark |
| :---: | :---: |
| ![Liquid Glass Light](docs/screenshots/liquid-glass-light.png) | ![Liquid Glass Dark](docs/screenshots/liquid-glass-dark.png) |

### Guided Onboarding & Deep Personalization

| Interactive Onboarding | Wallpaper, Blur & Glass Intensity |
| :---: | :---: |
| ![Onboarding Design System Picker](docs/screenshots/onboarding-design-system.png) | ![Settings Personalization](docs/screenshots/settings-personalization.png) |

---

## Key Features

- **Dual Design System**
  - Instant live toggle between **Material 3 Expressive** and **Liquid Glass** (`Light`, `Dark`, or `System`).
  - Dynamic **Accent Color** presets & custom hex with automated **WCAG AA** contrast guarantees, plus per-project **SpaceTheme** palettes.
  - **6 offline SVG wallpapers** + custom local image import (copied safely into app storage, up to 25 MB) with real-time **Blur**, **Dim / Scrim**, and **Opacity** sliders.
  - Optical **Liquid Glass Intensity** presets (`Clear`, `Standard`, `Tinted`) with live blur, surface translucency, and specular rim controls.

- **Complete Task Management**
  - Multiple workspace views: **Home** (personalized daily focus), **Overview** (cross-project progress), **Board** (**Kanban**, **Swimlanes**, and **List** views), and **Cycles** (time-boxed sprints).
  - Rich Task Detail Panel: **Subtasks**, **Time Tracking** (live timer + manual duration logs), **Attachments** (drag-and-drop up to 100 MB), **Task Links & Dependencies**, **Change History** with restore, and **Git Commit Resolution**.
  - Smooth drag-and-drop across lanes and swimlanes powered by `@dnd-kit`.
  - Fast **Command Palette** (`Ctrl+K` / `Cmd+K`) to search items, jump between views/projects, and run actions.

- **IME-Friendly Markdown Live Preview**
  - Built on **CodeMirror 6** with live preview and raw Markdown toggle.
  - Tested for reliable IME composition (including **Vietnamese** Telex/VNI and CJK input).

- **Local-First & AI-Ready**
  - Stored locally in **SQLite WAL** with zero cloud lock-in and automatic daily **JSON v17** backups (retaining the latest 14 snapshots).
  - **Live Reload** watches `PRAGMA data_version` and uses a `ReloadGuard` mutation lock so background CLI or AI agent updates refresh the UI without interrupting drags or edits.
  - Ships with the **`ferroboard` CLI** and built-in **MCP Server** (`ferroboard mcp`) so AI agents (Claude, Cursor, Windsurf, VS Code) and scripts can inspect and update boards directly.
  - **MCP Hub & Agent Activity Feed (v0.1.4):** 1-Click MCP config generator & safe `.bak` merge installer (merging only `ferro-board` with properly escaped Windows paths + Copy JSON), topbar active claim badge, and live Agent Activity drawer with **Release Claim** & 1-click **Undo**.
  - **Local AI Helper (v0.1.4):** 100% private & offline Ollama / LM Studio integration via Rust `reqwest` backend (zero WebView2 CORS issues, explicit timeout, graceful offline handling) supporting **AI Task Breakdown** and **AI Weekly / Cycle Reports**.
  - Import/export **OpenBoard JSON v17**, **Folder Bundles** (`data.json` + `attachments/` with pre-import auto-backup & path traversal protection), plus **Jira / Linear CSV** and **GitHub JSON** importers.
  - **Task Dependencies (v0.1.4):** `Blocks`, `Blocked by`, and `Relates to` links with Rust DFS cycle detection, `Blocked` card badges, and non-blocking drag-to-In-Progress warning toasts.
  - **Task Templates & Recurring Tasks (v0.1.4):** Stored outside the 20 core SQLite tables (`templates.json` / `recurrence.json`) to preserve 100% v17 compatibility, with idempotent `spawned_from_task_id` deduplication and safe month-end clamping (29/30/31).
  - **Insights & Analytics Dashboard (v0.1.4):** Lazy-loaded pure SVG dashboard featuring KPI summary cards, Cycle Burndown, Time Distribution (by Project & Label), and 6-month Activity Heatmap — all aggregated in Rust using your local timezone.
  - **Connectors** runtime with OS keychain-backed secret storage (`keyring`).

- **Onboarding, Quick Guide & Localization**
  - 4-step **Onboarding** wizard followed by a 5-step interactive **Quick Guide** (re-openable anytime from **Settings → General** or `Ctrl+K`).
  - Full **English / Vietnamese** (`en` / `vi`) bilingual UI with verified key parity.
  - Optional **Launch at Startup** on Windows desktop builds.

---

## Architecture

Ferro Board uses a clean 3-tier architecture where a single Rust core powers both the desktop app and the CLI / MCP Server:

```text
┌────────────────────────────────────────────────────────────────┐
│  frontend/  (React 19 · TypeScript · Tailwind v4 · Zustand)    │
│  Dual Design System · CodeMirror 6 · @dnd-kit · i18n (EN / VI) │
└──────────────────────────────┬─────────────────────────────────┘
                               │  Tauri v2 IPC + db:changed events
┌──────────────────────────────▼─────────────────────────────────┐
│  src-tauri/  (Tauri v2 Shell)                                  │
│  Window vibrancy · Settings JSON · Daily backups · DB watcher  │
│  Autostart (Windows) · File dialogs · Command handlers         │
└──────────────────────────────┬─────────────────────────────────┘
                               │  Rust crate dependency
┌──────────────────────────────▼─────────────────────────────────┐
│  crates/ferro-core/  (Headless Rust Core + CLI + MCP Server)   │
│  SQLite WAL · Domain model · History · HLC/LWW · Connectors    │
│  ferroboard / openboard binaries · JSON v17 import/export      │
└────────────────────────────────────────────────────────────────┘
```

---

## Getting Started

### Prerequisites

- **Rust** `1.91+` ([rustup.rs](https://rustup.rs/))
- **Node.js** `20+` and `npm`
- **Tauri v2 platform prerequisites:**
  - **Windows:** Microsoft Edge **WebView2** Runtime (pre-installed on Windows 10/11) and Visual Studio C++ Build Tools.
  - **macOS / Linux:** Standard [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/).

### Development

```bash
# 1. Install frontend dependencies
npm --prefix frontend install

# 2. Launch the Tauri desktop app in dev mode (with hot reload)
npx @tauri-apps/cli@2 dev
```

### Testing & Type Checking

```bash
# Run all Rust tests (ferro-core, ferro-board, openboard_thin)
cargo test --workspace

# Type-check frontend TypeScript
npm --prefix frontend run typecheck

# Run frontend unit tests (Vitest)
npm --prefix frontend run test
```

### Production Build

```bash
# Build frontend bundle only
npm --prefix frontend run build

# Build the desktop application (add --no-bundle to skip installers)
npx @tauri-apps/cli@2 build

# Run the standalone CLI / MCP Server
cargo run -p ferro-core --bin ferroboard -- --help
cargo run -p ferro-core --bin ferroboard -- mcp
```

### Signed Releases & Auto-Updater

Ferro Board `v0.1.3` includes **Calendar View**, **Pomodoro / Focus Mode** (offline Web Audio chime + automatic time tracking), **Jira / Linear / GitHub Import Wizard**, **Multi-Select Bulk Action Bar & Keyboard-First Navigation**, and **In-App Auto-Updater** (`tauri-plugin-updater`).

See [docs/RELEASE.md](docs/RELEASE.md) for the 3-step signing setup with `tauri signer generate` and `TAURI_SIGNING_PRIVATE_KEY`.

---

## Credits & License

Ferro Board builds its Rust domain core (`crates/ferro-core`) upon **[OpenBoard](https://github.com/igorsyrbu/openboard)** (`igorsyrbu/openboard`), originally released under the MIT License. All original copyright notices are preserved.

Licensed under the [MIT License](LICENSE).
