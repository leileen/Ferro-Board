import type { Project, TaskItem } from '@/lib/types';

export interface BacklinkItem {
  task: TaskItem;
  code: string;
}

const WIKILINK_REGEX = /\[\[([A-Za-z0-9_-]{1,16}-\d+)\]\]/g;
const INLINE_IMAGE_REGEX = /!\[[^\]]*\]\(ferro-att:\/\/([a-f0-9]{32}\.[a-z0-9]+)\)/gi;

export function extractWikilinkCodes(markdown: string): string[] {
  if (!markdown) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of markdown.matchAll(WIKILINK_REGEX)) {
    const code = match[1].toUpperCase();
    if (!seen.has(code)) {
      seen.add(code);
      out.push(code);
    }
  }
  return out;
}

export function extractInlineImageKeys(markdown: string): string[] {
  if (!markdown) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of markdown.matchAll(INLINE_IMAGE_REGEX)) {
    const key = match[1].toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

export function findBacklinks(
  targetTaskId: string,
  targetCode: string,
  allTasks: TaskItem[],
  projectsById: Map<string, Project>,
): BacklinkItem[] {
  const normalizedTarget = targetCode.toUpperCase();
  const results: BacklinkItem[] = [];
  for (const task of allTasks) {
    if (task.id === targetTaskId || task.archived_at) continue;
    const codes = extractWikilinkCodes(task.notes);
    if (codes.includes(normalizedTarget)) {
      const pk = projectsById.get(task.project_id)?.key ?? 'TASK';
      results.push({ task, code: `${pk}-${task.number}` });
    }
  }
  return results;
}

export function resolveTaskByCode(
  code: string,
  allTasks: TaskItem[],
  projectsById: Map<string, Project>,
): TaskItem | null {
  const normalized = code.trim().toUpperCase();
  for (const task of allTasks) {
    if (task.archived_at) continue;
    const pk = (projectsById.get(task.project_id)?.key ?? '').toUpperCase();
    if (`${pk}-${task.number}` === normalized) {
      return task;
    }
  }
  return null;
}
