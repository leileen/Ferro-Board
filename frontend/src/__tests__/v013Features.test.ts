import { beforeEach, describe, expect, it } from 'vitest';

import {
  computeCycleBarsForWeek,
  getMonthGrid,
  getWeekGrid,
  toLocalIsoDate,
} from '@/features/calendar/calendarUtils';
import { isEditableTarget } from '@/features/board/useBoardKeyboardNav';
import { useBoardSelectionStore } from '@/stores/useBoardSelectionStore';
import { useFocusStore } from '@/stores/useFocusStore';
import type { Cycle } from '@/lib/types';

describe('calendarUtils', () => {
  it('builds a 7-column Monday-first month grid containing today', () => {
    const anchor = new Date(2026, 11, 15); // Dec 2026
    const todayIso = '2026-12-30';
    const grid = getMonthGrid(anchor, todayIso);

    expect(grid.length).toBeGreaterThanOrEqual(4);
    expect(grid.length).toBeLessThanOrEqual(6);
    for (const week of grid) {
      expect(week.length).toBe(7);
      expect(week[0].date.getDay()).toBe(1); // Monday
      expect(week[6].date.getDay()).toBe(0); // Sunday
    }
    const allDays = grid.flat();
    expect(allDays.some((d) => d.iso === todayIso && d.isToday)).toBe(true);
    expect(toLocalIsoDate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('computes overlapping cycle banner spans clipped to the visible week', () => {
    const week = getWeekGrid(new Date(2026, 11, 30), '2026-12-30');
    const cycles: Cycle[] = [
      {
        id: 'c1',
        project_id: 'p1',
        name: 'Sprint 14',
        start_date: '2026-12-20',
        end_date: '2026-12-30',
        sort_order: 0,
      },
      {
        id: 'c2',
        project_id: 'p1',
        name: 'Future Sprint',
        start_date: '2027-02-01',
        end_date: '2027-02-14',
        sort_order: 1,
      },
    ];
    const bars = computeCycleBarsForWeek(week, cycles);
    expect(bars.length).toBe(1);
    expect(bars[0].cycle.name).toBe('Sprint 14');
    expect(bars[0].isClippedStart).toBe(true);
    expect(bars[0].isClippedEnd).toBe(false);
    expect(bars[0].startCol).toBe(0);
    expect(bars[0].spanCols).toBe(3); // Mon Dec 28, Tue Dec 29, Wed Dec 30
  });
});

describe('useBoardSelectionStore', () => {
  beforeEach(() => {
    useBoardSelectionStore.getState().clearSelection();
    useBoardSelectionStore.getState().setFocusedTask(null);
  });

  it('toggles individual selections and selects ranges within a lane', () => {
    const store = useBoardSelectionStore.getState();
    store.toggleSelect('t1');
    expect(useBoardSelectionStore.getState().selectedIds).toEqual(['t1']);

    store.selectRange(['t1', 't2', 't3', 't4'], 't3');
    expect(useBoardSelectionStore.getState().selectedIds).toEqual([
      't1',
      't2',
      't3',
    ]);

    store.toggleSelect('t2');
    expect(useBoardSelectionStore.getState().selectedIds).toEqual(['t1', 't3']);

    store.pruneMissing(new Set(['t3', 't9']));
    expect(useBoardSelectionStore.getState().selectedIds).toEqual(['t3']);

    store.clearSelection();
    expect(useBoardSelectionStore.getState().selectedIds).toEqual([]);
  });
});

describe('isEditableTarget keyboard guard', () => {
  it('safely returns false for null/non-element targets', () => {
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget(undefined as unknown as EventTarget)).toBe(false);
  });
});

describe('useFocusStore timer lifecycle', () => {
  beforeEach(() => {
    useFocusStore.setState({
      taskId: null,
      phase: 'work',
      status: 'idle',
      workMinutes: 25,
      breakMinutes: 5,
      remainingSeconds: 1500,
      elapsedWorkSeconds: 0,
      completedSessions: 0,
      lastLoggedSeconds: null,
      lastLoggedTaskId: null,
    });
  });

  it('switches presets, ticks down, and emits completion event at zero', () => {
    const store = useFocusStore.getState();
    store.setPreset(50, 10);
    expect(useFocusStore.getState().remainingSeconds).toBe(3000);

    useFocusStore.setState({ workMinutes: 1 });
    store.start('task-1');
    useFocusStore.setState({ remainingSeconds: 2, elapsedWorkSeconds: 58 });
    expect(useFocusStore.getState().status).toBe('running');
    expect(useFocusStore.getState().tick()).toBeNull();
    expect(useFocusStore.getState().remainingSeconds).toBe(1);

    const completion = useFocusStore.getState().tick();
    expect(completion).toEqual({
      phase: 'work',
      taskId: 'task-1',
      elapsedWorkSeconds: 60,
    });
    expect(useFocusStore.getState().phase).toBe('break');
    expect(useFocusStore.getState().completedSessions).toBe(1);

    useFocusStore.getState().skipBreak();
    expect(useFocusStore.getState().phase).toBe('work');
    expect(useFocusStore.getState().status).toBe('idle');
  });
});
