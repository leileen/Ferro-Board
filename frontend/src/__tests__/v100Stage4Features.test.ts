import { describe, expect, it } from 'vitest';

import {
  extractInlineImageKeys,
  extractWikilinkCodes,
  findBacklinks,
  resolveTaskByCode,
} from '@/features/task-panel/wikilinks';
import type { Project, TaskItem } from '@/lib/types';

function mockProject(id: string, key: string): Project {
  return {
    id,
    name: key,
    notes: '',
    archived: false,
    sort_order: 1,
    created_at: 0,
    key,
    icon: '',
    color: '#5856D6',
    theme_colors: [],
    theme_mode: 'auto',
    theme_intensity: 50,
    theme_grain: 0,
  };
}

function mockTask(id: string, projectId: string, number: number, title: string, notes: string): TaskItem {
  return {
    id,
    project_id: projectId,
    lane_id: 'l1',
    number,
    title,
    notes,
    status: 'todo',
    priority: 'none',
    due_date: null,
    sort_order: number,
    created_at: 0,
    completed_at: null,
    commit_id: null,
    commit_date: null,
    label_ids: [],
    kind: 'task',
    cycle_id: null,
    module_id: null,
    archived_at: null,
    agent: '',
    agent_session: '',
    parent_id: null,
  };
}

describe('v1.0.0 Stage 4: Wikilinks, Backlinks & Inline Image Extraction', () => {
  it('extracts unique wikilink codes and inline ferro-att image keys', () => {
    const md =
      'Related to [[fb-12]] and [[FB-12]] plus [[API-9]].\n' +
      '![shot](ferro-att://0123456789abcdef0123456789abcdef.webp)\n' +
      '![dup](ferro-att://0123456789abcdef0123456789abcdef.webp)';

    expect(extractWikilinkCodes(md)).toEqual(['FB-12', 'API-9']);
    expect(extractInlineImageKeys(md)).toEqual(['0123456789abcdef0123456789abcdef.webp']);
  });

  it('resolves wikilinks, handles broken links safely, and computes backlinks', () => {
    const projects = new Map<string, Project>([['p1', mockProject('p1', 'FB')]]);
    const t1 = mockTask('t1', 'p1', 15, 'Target task', 'Root spec');
    const t2 = mockTask('t2', 'p1', 16, 'Caller task', 'Depends on [[FB-15]] and [[FB-999]]');
    const t3 = mockTask('t3', 'p1', 17, 'Archived caller', 'Mentions [[FB-15]]');
    t3.archived_at = 12345;
    const all = [t1, t2, t3];

    expect(resolveTaskByCode('fb-15', all, projects)?.id).toBe('t1');
    expect(resolveTaskByCode('FB-999', all, projects)).toBeNull();

    const backlinks = findBacklinks(t1.id, 'FB-15', all, projects);
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0].code).toBe('FB-16');
    expect(backlinks[0].task.id).toBe('t2');
  });
});
