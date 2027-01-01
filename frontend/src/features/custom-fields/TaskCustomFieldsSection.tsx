import { useState } from 'react';
import { Plus, SlidersHorizontal } from 'lucide-react';

import { Button } from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import type { CustomFieldDef, CustomFieldValue } from '@/lib/types';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { CustomFieldsManager } from './CustomFieldsManager';

function parseOptions(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function parseJsonObj(raw: string | null): { start?: string; end?: string } {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as { start?: string; end?: string };
  } catch {
    return {};
  }
}

export function TaskCustomFieldsSection({
  taskId,
  projectId,
}: {
  taskId: string;
  projectId: string;
}) {
  const locale = useLocaleStore((s) => s.locale);
  const isVi = locale === 'vi';
  const defs = useWorkspaceStore((s) => s.customFieldDefs);
  const values = useWorkspaceStore((s) => s.customFieldValues[taskId]);
  const setFieldValue = useWorkspaceStore((s) => s.setCustomFieldValue);
  const beginMutation = useWorkspaceStore((s) => s.beginMutation);
  const endMutation = useWorkspaceStore((s) => s.endMutation);
  const [showAdd, setShowAdd] = useState(false);

  const valMap = new Map<string, CustomFieldValue>(
    (values ?? []).map((v) => [v.fieldId, v]),
  );

  const commit = async (
    fieldId: string,
    text: string | null,
    num: number | null,
    json: string | null,
  ) => {
    beginMutation(`cf-${taskId}-${fieldId}`);
    try {
      await setFieldValue(taskId, fieldId, text, num, json);
    } finally {
      endMutation(`cf-${taskId}-${fieldId}`);
    }
  };

  return (
    <section
      data-tour-id="task.custom-fields"
      className="flex flex-col gap-2.5 rounded-[var(--fb-radius-card)] p-3"
      style={{
        background: 'var(--fb-surface-container)',
        border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold">
          <SlidersHorizontal size={13} style={{ color: 'var(--fb-primary)' }} />
          {isVi ? 'Thuộc tính tùy biến (Custom Fields)' : 'Custom Properties'}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-[11px]"
          onClick={() => setShowAdd((v) => !v)}
        >
          <Plus size={11} />
          {isVi ? 'Thêm trường' : 'Add Field'}
        </Button>
      </div>

      {showAdd ? (
        <div
          className="rounded-lg p-2.5"
          style={{ background: 'var(--fb-surface-container-low)' }}
        >
          <CustomFieldsManager projectId={projectId} compact />
        </div>
      ) : null}

      {defs.length === 0 ? (
        <p className="m-0 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
          {isVi
            ? 'Chưa có trường tùy biến nào. Bấm "+ Thêm trường" để tạo.'
            : 'No custom fields yet. Click "+ Add Field" to create one.'}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {defs.map((def: CustomFieldDef) => {
            const val = valMap.get(def.id);
            const opts = parseOptions(def.optionsJson);
            return (
              <div
                key={def.id}
                className="flex flex-col gap-1 rounded-lg p-2 text-xs"
                style={{ background: 'var(--fb-surface-container-low)' }}
              >
                <span className="text-[10px] font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {def.name}
                </span>

                {def.fieldType === 'checkbox' ? (
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={(val?.valueNum ?? 0) >= 0.5}
                      onChange={(e) =>
                        void commit(def.id, null, e.target.checked ? 1 : 0, null)
                      }
                    />
                    <span>{(val?.valueNum ?? 0) >= 0.5 ? (isVi ? 'Có' : 'Yes') : (isVi ? 'Không' : 'No')}</span>
                  </label>
                ) : def.fieldType === 'progress' ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      defaultValue={Math.round(val?.valueNum ?? 0)}
                      onPointerUp={(e) =>
                        void commit(def.id, null, Number((e.target as HTMLInputElement).value), null)
                      }
                      onChange={(e) =>
                        void commit(def.id, null, Number(e.target.value), null)
                      }
                      className="flex-1"
                    />
                    <span className="tabular-nums w-9 text-right text-[10px]">
                      {Math.round(val?.valueNum ?? 0)}%
                    </span>
                  </div>
                ) : def.fieldType === 'select' ? (
                  <select
                    value={val?.valueText ?? ''}
                    onChange={(e) => void commit(def.id, e.target.value || null, null, null)}
                    className="fb-input h-7 px-2 text-xs"
                  >
                    <option value="">—</option>
                    {opts.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : def.fieldType === 'multi_select' ? (
                  <div className="flex flex-wrap gap-1">
                    {opts.map((opt) => {
                      const activeList = parseOptions(val?.valueJson ?? '[]');
                      const selected = activeList.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            const next = selected
                              ? activeList.filter((x) => x !== opt)
                              : [...activeList, opt];
                            void commit(def.id, null, null, JSON.stringify(next));
                          }}
                          className="cursor-pointer rounded-full border px-2 py-0.5 text-[10px]"
                          style={{
                            background: selected ? 'var(--fb-primary-container)' : 'transparent',
                            color: selected ? 'var(--fb-on-primary-container)' : 'var(--fb-on-surface-variant)',
                            borderColor: selected ? 'var(--fb-primary)' : 'var(--fb-outline-variant)',
                          }}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : def.fieldType === 'date_range' ? (
                  (() => {
                    const range = parseJsonObj(val?.valueJson ?? null);
                    return (
                      <div className="grid grid-cols-2 gap-1">
                        <input
                          type="date"
                          value={range.start ?? ''}
                          onChange={(e) =>
                            void commit(
                              def.id,
                              null,
                              null,
                              JSON.stringify({ start: e.target.value || null, end: range.end ?? null }),
                            )
                          }
                          className="fb-input h-7 px-1 text-[10px]"
                        />
                        <input
                          type="date"
                          value={range.end ?? ''}
                          onChange={(e) =>
                            void commit(
                              def.id,
                              null,
                              null,
                              JSON.stringify({ start: range.start ?? null, end: e.target.value || null }),
                            )
                          }
                          className="fb-input h-7 px-1 text-[10px]"
                        />
                      </div>
                    );
                  })()
                ) : def.fieldType === 'url' ? (
                  <input
                    type="url"
                    defaultValue={val?.valueText ?? ''}
                    placeholder="https://..."
                    onBlur={(e) => {
                      const trimmed = e.target.value.trim();
                      if (trimmed && /^https?:\/\//i.test(trimmed)) {
                        void commit(def.id, trimmed, null, null);
                      }
                    }}
                    className="fb-input h-7 px-2 text-xs"
                  />
                ) : (
                  <input
                    type="number"
                    step="any"
                    defaultValue={val?.valueNum ?? ''}
                    placeholder={def.fieldType === 'currency' ? '$ 0' : '0'}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      void commit(def.id, null, v === '' ? null : Number(v), null);
                    }}
                    className="fb-input h-7 px-2 text-xs tabular-nums"
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
