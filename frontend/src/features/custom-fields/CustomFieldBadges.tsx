import { memo } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { Badge } from '@/design-system/primitives';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

/**
 * Displays up to 3 compact custom property badges on Board/List cards.
 * Uses batch-loaded store values + useShallow to guarantee zero N+1 queries.
 */
export const CustomFieldBadges = memo(function CustomFieldBadges({
  taskId,
}: {
  taskId: string;
}) {
  const defs = useWorkspaceStore(
    useShallow((s) => s.customFieldDefs.filter((d) => d.showOnCard).slice(0, 3)),
  );
  const values = useWorkspaceStore((s) => s.customFieldValues[taskId]);

  if (defs.length === 0 || !values || values.length === 0) return null;

  const chips: { id: string; label: string }[] = [];
  for (const def of defs) {
    const val = values.find((v) => v.fieldId === def.id);
    if (!val) continue;
    let display = '';
    if (def.fieldType === 'currency' && val.valueNum !== null) {
      display = `$${val.valueNum.toLocaleString()}`;
    } else if (def.fieldType === 'number' && val.valueNum !== null) {
      display = `${def.name}: ${val.valueNum}`;
    } else if (def.fieldType === 'progress' && val.valueNum !== null) {
      display = `${Math.round(val.valueNum)}%`;
    } else if (def.fieldType === 'checkbox' && val.valueNum !== null) {
      display = val.valueNum >= 0.5 ? `✓ ${def.name}` : '';
    } else if (def.fieldType === 'select' && val.valueText) {
      display = val.valueText;
    } else if (def.fieldType === 'multi_select' && val.valueJson) {
      try {
        const arr = JSON.parse(val.valueJson) as string[];
        if (arr.length > 0) display = arr.slice(0, 2).join(', ');
      } catch {
        // ignore
      }
    }
    if (display) {
      chips.push({ id: def.id, label: display });
    }
    if (chips.length >= 3) break;
  }

  if (chips.length === 0) return null;

  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {chips.map((c) => (
        <Badge key={c.id} variant="outline" className="px-1.5 py-0 text-[9px] tabular-nums">
          {c.label}
        </Badge>
      ))}
    </div>
  );
});
