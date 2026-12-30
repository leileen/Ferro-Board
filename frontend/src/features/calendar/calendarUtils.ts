import type { Cycle } from '@/lib/types';

export interface CalendarDay {
  date: Date;
  iso: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export interface CycleWeekBar {
  cycle: Cycle;
  startCol: number; // 0..6
  spanCols: number; // 1..7
  isClippedStart: boolean;
  isClippedEnd: boolean;
}

export function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalIsoDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  const dt = new Date(y, m, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m || dt.getDate() !== d) {
    return null;
  }
  return dt;
}

export function addDays(date: Date, delta: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + delta);
  return next;
}

export function addMonths(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

/** Returns the Monday starting the week that contains `date`. */
export function startOfIsoWeek(date: Date): Date {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const jsDay = local.getDay(); // 0=Sun..6=Sat
  const offset = jsDay === 0 ? -6 : 1 - jsDay;
  return addDays(local, offset);
}

export function getMonthGrid(anchorDate: Date, todayIsoStr: string): CalendarDay[][] {
  const firstOfMonth = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
  const lastOfMonth = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0);
  const start = startOfIsoWeek(firstOfMonth);
  const weeks: CalendarDay[][] = [];
  let cursor = start;

  while (weeks.length < 6) {
    const week: CalendarDay[] = [];
    for (let i = 0; i < 7; i += 1) {
      const iso = toLocalIsoDate(cursor);
      week.push({
        date: cursor,
        iso,
        dayOfMonth: cursor.getDate(),
        inCurrentMonth: cursor.getMonth() === anchorDate.getMonth(),
        isToday: iso === todayIsoStr,
      });
      cursor = addDays(cursor, 1);
    }
    weeks.push(week);
    if (cursor > lastOfMonth && weeks.length >= 4) {
      break;
    }
  }

  return weeks;
}

export function getWeekGrid(anchorDate: Date, todayIsoStr: string): CalendarDay[] {
  const start = startOfIsoWeek(anchorDate);
  const days: CalendarDay[] = [];
  for (let i = 0; i < 7; i += 1) {
    const dt = addDays(start, i);
    const iso = toLocalIsoDate(dt);
    days.push({
      date: dt,
      iso,
      dayOfMonth: dt.getDate(),
      inCurrentMonth: dt.getMonth() === anchorDate.getMonth(),
      isToday: iso === todayIsoStr,
    });
  }
  return days;
}

export function computeCycleBarsForWeek(
  week: CalendarDay[],
  cycles: Cycle[],
): CycleWeekBar[] {
  if (week.length < 7) return [];
  const weekStart = week[0].iso;
  const weekEnd = week[6].iso;
  const bars: CycleWeekBar[] = [];

  for (const cycle of cycles) {
    if (!cycle.start_date || !cycle.end_date) continue;
    if (cycle.end_date < weekStart || cycle.start_date > weekEnd) continue;

    const clampedStart = cycle.start_date < weekStart ? weekStart : cycle.start_date;
    const clampedEnd = cycle.end_date > weekEnd ? weekEnd : cycle.end_date;

    const startCol = Math.max(0, week.findIndex((d) => d.iso === clampedStart));
    const endIdx = week.findIndex((d) => d.iso === clampedEnd);
    const endCol = endIdx >= 0 ? endIdx : 6;
    const spanCols = Math.max(1, endCol - startCol + 1);

    bars.push({
      cycle,
      startCol,
      spanCols,
      isClippedStart: cycle.start_date < weekStart,
      isClippedEnd: cycle.end_date > weekEnd,
    });
  }

  return bars;
}

export function formatCalendarHeader(
  anchorDate: Date,
  mode: 'month' | 'week',
  locale: 'en' | 'vi',
): string {
  const intlLocale = locale === 'vi' ? 'vi-VN' : 'en-US';
  if (mode === 'month') {
    return new Intl.DateTimeFormat(intlLocale, {
      month: 'long',
      year: 'numeric',
    }).format(anchorDate);
  }
  const week = getWeekGrid(anchorDate, toLocalIsoDate(new Date()));
  const first = week[0].date;
  const last = week[6].date;
  const fmtShort = new Intl.DateTimeFormat(intlLocale, {
    month: 'short',
    day: 'numeric',
  });
  return `${fmtShort.format(first)} – ${fmtShort.format(last)}, ${last.getFullYear()}`;
}
