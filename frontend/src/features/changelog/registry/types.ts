import type { WorkspaceView } from '@/lib/types';

export interface BiText {
  vi: string;
  en: string;
}

export type ChangelogCategory = 'new' | 'improved' | 'windows-native';

export type DemoMode = 'spotlight-tour' | 'ephemeral-sandbox' | 'live-simulator';

export interface TourStep {
  id: string;
  targetId: string;
  title: BiText;
  body: BiText;
  view?: WorkspaceView;
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'center';
}

export type SandboxKind =
  | 'custom-fields'
  | 'gantt-cascade'
  | 'virtual-table'
  | 'notion-docs'
  | 'spatial-whiteboard'
  | 'v13-pet-chat-mcp'
  | 'v13-ai-architect'
  | 'v13-mission-control'
  | 'v13-git-power-automations'
  | 'v14-lan-sync-hub';
export type SimulatorKind = 'drop-shelf' | 'deep-work-soundscape';

export interface DemoConfig {
  mode: DemoMode;
  ctaLabel: BiText;
  steps?: TourStep[];
  sandboxKind?: SandboxKind;
  simulatorKind?: SimulatorKind;
  durationSecs?: number;
}

export interface ChangelogFeature {
  id: string;
  version: string;
  category: ChangelogCategory;
  title: BiText;
  summary: BiText;
  demoConfig: DemoConfig;
}

export interface ChangelogVersion {
  version: string;
  releasedAt: string;
  badge?: BiText;
  title: BiText;
  subtitle: BiText;
  features: ChangelogFeature[];
}

export function pickText(text: BiText, locale: 'vi' | 'en'): string {
  return locale === 'vi' ? text.vi : text.en;
}
