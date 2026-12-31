import type { Priority, Project, TaskLabel } from './types';

export type SmartTokenKind = 'date' | 'priority' | 'label' | 'project';

export interface SmartTokenSpan {
  id: string;
  kind: SmartTokenKind;
  raw: string;
  start: number;
  end: number;
  value: string;
  displayLabel: string;
}

export interface SmartTaskParseOptions {
  referenceNow?: Date;
  labels?: Pick<TaskLabel, 'id' | 'name' | 'color'>[];
  projects?: Pick<Project, 'id' | 'name' | 'key'>[];
  suppressedTokenIds?: string[];
}

export interface SmartTaskParseResult {
  rawText: string;
  cleanTitle: string;
  dueDate: string | null;
  priority: Priority | null;
  labelIds: string[];
  projectId: string | null;
  tokens: SmartTokenSpan[];
}

const DIACRITIC_MAP: Record<string, string> = {
  à: 'a', á: 'a', ạ: 'a', ả: 'a', ã: 'a',
  â: 'a', ầ: 'a', ấ: 'a', ậ: 'a', ẩ: 'a', ẫ: 'a',
  ă: 'a', ằ: 'a', ắ: 'a', ặ: 'a', ẳ: 'a', ẵ: 'a',
  è: 'e', é: 'e', ẹ: 'e', ẻ: 'e', ẽ: 'e',
  ê: 'e', ề: 'e', ế: 'e', ệ: 'e', ể: 'e', ễ: 'e',
  ì: 'i', í: 'i', ị: 'i', ỉ: 'i', ĩ: 'i',
  ò: 'o', ó: 'o', ọ: 'o', ỏ: 'o', õ: 'o',
  ô: 'o', ồ: 'o', ố: 'o', ộ: 'o', ổ: 'o', ỗ: 'o',
  ơ: 'o', ờ: 'o', ớ: 'o', ợ: 'o', ở: 'o', ỡ: 'o',
  ù: 'u', ú: 'u', ụ: 'u', ủ: 'u', ũ: 'u',
  ư: 'u', ừ: 'u', ứ: 'u', ự: 'u', ử: 'u', ữ: 'u',
  ỳ: 'y', ý: 'y', ỵ: 'y', ỷ: 'y', ỹ: 'y',
  đ: 'd',
};

/**
 * Pure diacritic-insensitive Vietnamese + ASCII lowercase normalizer.
 * Handles both NFC and NFD Unicode input safely.
 */
export function foldVietnamese(input: string): string {
  const nfc = input.normalize('NFC').toLowerCase();
  let out = '';
  for (const ch of nfc) {
    if (ch >= '\u0300' && ch <= '\u036f') continue;
    out += DIACRITIC_MAP[ch] ?? ch;
  }
  return out;
}

/** Strictly uses local wall-clock timezone (never toISOString()). */
export function formatLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addLocalDays(base: Date, days: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

/**
 * Returns the next occurrence of targetDay (0=Sun..6=Sat), strictly 1..7 days ahead.
 */
function nextWeekday(base: Date, targetDay: number): Date {
  const current = base.getDay();
  let delta = (targetDay - current + 7) % 7;
  if (delta === 0) delta = 7;
  return addLocalDays(base, delta);
}

const PRIORITY_TOKEN_MAP: Record<string, Priority> = {
  urgent: 'urgent',
  '1': 'urgent',
  khan: 'urgent',
  p1: 'urgent',
  high: 'high',
  '2': 'high',
  cao: 'high',
  p2: 'high',
  medium: 'medium',
  med: 'medium',
  '3': 'medium',
  tb: 'medium',
  p3: 'medium',
  low: 'low',
  '4': 'low',
  thap: 'low',
  p4: 'low',
};

const WEEKDAY_MAP: Record<string, number> = {
  cn: 0,
  sun: 0,
  sunday: 0,
  t2: 1,
  mon: 1,
  monday: 1,
  t3: 2,
  tue: 2,
  tuesday: 2,
  t4: 3,
  wed: 3,
  wednesday: 3,
  t5: 4,
  thu: 4,
  thursday: 4,
  t6: 5,
  fri: 5,
  friday: 5,
  t7: 6,
  sat: 6,
  saturday: 6,
};

interface DateRule {
  pattern: RegExp;
  resolve: (match: RegExpExecArray, now: Date) => { iso: string; display: string } | null;
}

const DATE_RULES: DateRule[] = [
  {
    pattern: /(^|\s)(\d{4}-\d{2}-\d{2})(?=\s|$)/gi,
    resolve: (m) => {
      const iso = m[2];
      const [yy, mm, dd] = iso.split('-').map(Number);
      const check = new Date(yy, mm - 1, dd);
      if (
        check.getFullYear() !== yy ||
        check.getMonth() !== mm - 1 ||
        check.getDate() !== dd
      ) {
        return null;
      }
      return { iso, display: iso };
    },
  },
  {
    pattern: /(^|\s)(hom nay|hôm nay|today)(?=\s|$)/gi,
    resolve: (_m, now) => {
      const iso = formatLocalIsoDate(addLocalDays(now, 0));
      return { iso, display: iso };
    },
  },
  {
    pattern: /(^|\s)(ngay mai|ngày mai|tomorrow|tmr)(?=\s|$)/gi,
    resolve: (_m, now) => {
      const iso = formatLocalIsoDate(addLocalDays(now, 1));
      return { iso, display: iso };
    },
  },
  {
    pattern: /(^|\s)(ngay kia|ngày kia)(?=\s|$)/gi,
    resolve: (_m, now) => {
      const iso = formatLocalIsoDate(addLocalDays(now, 2));
      return { iso, display: iso };
    },
  },
  {
    pattern: /(^|\s)(tuan sau|tuần sau|next week)(?=\s|$)/gi,
    resolve: (_m, now) => {
      const iso = formatLocalIsoDate(addLocalDays(now, 7));
      return { iso, display: iso };
    },
  },
  {
    pattern: /(^|\s)(chu nhat|chủ nhật|thu\s*[2-7]|thứ\s*[2-7])(?=\s|$)/gi,
    resolve: (m, now) => {
      const folded = foldVietnamese(m[2]).replace(/\s+/g, '');
      let day: number | undefined;
      if (folded === 'chunhat') day = 0;
      else {
        const num = Number(folded.replace('thu', ''));
        if (num >= 2 && num <= 7) day = num - 1;
      }
      if (day === undefined) return null;
      const iso = formatLocalIsoDate(nextWeekday(now, day));
      return { iso, display: iso };
    },
  },
  {
    pattern: /(^|\s)(t[2-7]|cn|mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday|sun|sunday)(?=\s|$)/gi,
    resolve: (m, now) => {
      const key = foldVietnamese(m[2]);
      const day = WEEKDAY_MAP[key];
      if (day === undefined) return null;
      const iso = formatLocalIsoDate(nextWeekday(now, day));
      return { iso, display: iso };
    },
  },
];

function overlaps(a: SmartTokenSpan, bStart: number, bEnd: number): boolean {
  return a.start < bEnd && bStart < a.end;
}

/**
 * Shared pure NLP task parser used by Main Window and Quick Capture.
 * Normalizes NFC first, uses local timezone exclusively, and avoids false
 * `#12` label captures unless a label literally named `"12"` exists.
 */
export function parseSmartTaskInput(
  rawText: string,
  options: SmartTaskParseOptions = {},
): SmartTaskParseResult {
  const text = rawText.normalize('NFC');
  const now = options.referenceNow ?? new Date();
  const labels = options.labels ?? [];
  const projects = options.projects ?? [];
  const suppressed = new Set(options.suppressedTokenIds ?? []);

  const rawTokens: SmartTokenSpan[] = [];
  const claim = (span: SmartTokenSpan) => {
    if (rawTokens.some((existing) => overlaps(existing, span.start, span.end))) {
      return false;
    }
    rawTokens.push(span);
    return true;
  };

  // 1. Priority tokens (!urgent, !high, !medium, !low, !1..4, VI aliases)
  const prioRegex = /(^|\s)!([^\s]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = prioRegex.exec(text)) !== null) {
    const raw = m[2];
    const folded = foldVietnamese(raw);
    const prio = PRIORITY_TOKEN_MAP[folded];
    if (!prio) continue;
    const start = m.index + m[1].length;
    const end = start + 1 + raw.length;
    const id = `priority:${start}:${end}:${prio}`;
    claim({
      id,
      kind: 'priority',
      raw: text.slice(start, end),
      start,
      end,
      value: prio,
      displayLabel: prio,
    });
  }

  // 2. Label tokens (#Name) — only match existing labels to avoid PR #12 false positives
  if (labels.length > 0) {
    const labelMap = new Map<string, Pick<TaskLabel, 'id' | 'name' | 'color'>>();
    for (const lbl of labels) {
      labelMap.set(foldVietnamese(lbl.name), lbl);
    }
    const lblRegex = /(^|\s)#([^\s#,.;:!?]+)/gi;
    while ((m = lblRegex.exec(text)) !== null) {
      const candidate = m[2];
      const matched = labelMap.get(foldVietnamese(candidate));
      if (!matched) continue;
      const start = m.index + m[1].length;
      const end = start + 1 + candidate.length;
      const id = `label:${start}:${end}:${matched.id}`;
      claim({
        id,
        kind: 'label',
        raw: text.slice(start, end),
        start,
        end,
        value: matched.id,
        displayLabel: matched.name,
      });
    }
  }

  // 3. Project tokens (@KEY or @name)
  if (projects.length > 0) {
    const projectMap = new Map<string, Pick<Project, 'id' | 'name' | 'key'>>();
    for (const proj of projects) {
      projectMap.set(foldVietnamese(proj.key), proj);
      projectMap.set(foldVietnamese(proj.name).replace(/\s+/g, '-'), proj);
      projectMap.set(foldVietnamese(proj.name).replace(/\s+/g, ''), proj);
    }
    const projRegex = /(^|\s)@([^\s@,.;:!?]+)/gi;
    while ((m = projRegex.exec(text)) !== null) {
      const candidate = m[2];
      const matched = projectMap.get(foldVietnamese(candidate));
      if (!matched) continue;
      const start = m.index + m[1].length;
      const end = start + 1 + candidate.length;
      const id = `project:${start}:${end}:${matched.id}`;
      claim({
        id,
        kind: 'project',
        raw: text.slice(start, end),
        start,
        end,
        value: matched.id,
        displayLabel: matched.name,
      });
    }
  }

  // 4. Relative & explicit local dates (first match wins)
  let foundDate = false;
  for (const rule of DATE_RULES) {
    if (foundDate) break;
    rule.pattern.lastIndex = 0;
    while ((m = rule.pattern.exec(text)) !== null) {
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      if (rawTokens.some((existing) => overlaps(existing, start, end))) {
        continue;
      }
      const resolved = rule.resolve(m, now);
      if (!resolved) continue;
      const id = `date:${start}:${end}:${resolved.iso}`;
      if (
        claim({
          id,
          kind: 'date',
          raw: text.slice(start, end),
          start,
          end,
          value: resolved.iso,
          displayLabel: resolved.display,
        })
      ) {
        foundDate = true;
        break;
      }
    }
  }

  rawTokens.sort((a, b) => a.start - b.start);

  const activeTokens = rawTokens.filter((tok) => !suppressed.has(tok.id));

  let priority: Priority | null = null;
  let dueDate: string | null = null;
  let projectId: string | null = null;
  const labelIds: string[] = [];

  for (const tok of activeTokens) {
    if (tok.kind === 'priority' && priority === null) {
      priority = tok.value as Priority;
    } else if (tok.kind === 'date' && dueDate === null) {
      dueDate = tok.value;
    } else if (tok.kind === 'project' && projectId === null) {
      projectId = tok.value;
    } else if (tok.kind === 'label' && !labelIds.includes(tok.value)) {
      labelIds.push(tok.value);
    }
  }

  // Build clean title by stripping only active (non-suppressed) token spans
  let clean = '';
  let cursor = 0;
  for (const tok of activeTokens) {
    clean += text.slice(cursor, tok.start);
    cursor = tok.end;
  }
  clean += text.slice(cursor);
  const cleanTitle = clean.replace(/\s+/g, ' ').trim();

  return {
    rawText: text,
    cleanTitle: cleanTitle || text.trim(),
    dueDate,
    priority,
    labelIds,
    projectId,
    tokens: activeTokens,
  };
}
