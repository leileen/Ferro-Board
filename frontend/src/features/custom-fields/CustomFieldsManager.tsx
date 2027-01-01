import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';

import { Badge, Button, Input } from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import type { CustomFieldDef, CustomFieldType } from '@/lib/types';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const FIELD_TYPES: { id: CustomFieldType; vi: string; en: string }[] = [
  { id: 'number', vi: 'Số', en: 'Number' },
  { id: 'currency', vi: 'Tiền tệ ($)', en: 'Currency ($)' },
  { id: 'select', vi: 'Chọn một (Select)', en: 'Select' },
  { id: 'multi_select', vi: 'Chọn nhiều (Multi)', en: 'Multi-Select' },
  { id: 'date_range', vi: 'Khoảng ngày', en: 'Date Range' },
  { id: 'url', vi: 'Đường dẫn (URL)', en: 'URL' },
  { id: 'checkbox', vi: 'Hộp kiểm', en: 'Checkbox' },
  { id: 'progress', vi: 'Tiến độ (%)', en: 'Progress (%)' },
];

export function CustomFieldsManager({
  projectId,
  compact = false,
}: {
  projectId: string;
  compact?: boolean;
}) {
  const locale = useLocaleStore((s) => s.locale);
  const isVi = locale === 'vi';
  const defs = useWorkspaceStore((s) => s.customFieldDefs);
  const upsertDef = useWorkspaceStore((s) => s.upsertCustomFieldDef);
  const deleteDef = useWorkspaceStore((s) => s.deleteCustomFieldDef);

  const [name, setName] = useState('');
  const [fieldType, setFieldType] = useState<CustomFieldType>('select');
  const [optionsText, setOptionsText] = useState('P0, P1, P2');
  const [showOnCard, setShowOnCard] = useState(true);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const opts =
      fieldType === 'select' || fieldType === 'multi_select'
        ? JSON.stringify(
            optionsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          )
        : '[]';
    await upsertDef({
      id: '',
      projectId,
      name: name.trim(),
      fieldType,
      optionsJson: opts,
      position: defs.length,
      showOnCard,
      createdAt: 0,
    });
    setName('');
  };

  return (
    <div className="flex flex-col gap-3">
      {!compact && defs.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {defs.map((def: CustomFieldDef) => (
            <li
              key={def.id}
              className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
              style={{ background: 'var(--fb-surface-container)' }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-semibold">{def.name}</span>
                <Badge variant="outline" className="text-[10px]">
                  {def.fieldType}
                </Badge>
                {def.showOnCard ? (
                  <Badge variant="accent" className="text-[9px]">
                    {isVi ? 'Hiện trên thẻ' : 'On card'}
                  </Badge>
                ) : null}
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => void deleteDef(def.id)}
                aria-label={isVi ? 'Xóa trường' : 'Delete field'}
              >
                <Trash2 size={12} />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <form onSubmit={(e) => void handleAdd(e)} className="flex flex-col gap-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Input
            placeholder={isVi ? 'Tên trường mới (vd: Ngân sách)...' : 'Field name (e.g. Budget)...'}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <select
            value={fieldType}
            onChange={(e) => setFieldType(e.target.value as CustomFieldType)}
            className="fb-input h-9 px-2.5 text-xs"
          >
            {FIELD_TYPES.map((ft) => (
              <option key={ft.id} value={ft.id}>
                {isVi ? ft.vi : ft.en}
              </option>
            ))}
          </select>
        </div>

        {(fieldType === 'select' || fieldType === 'multi_select') ? (
          <Input
            placeholder={isVi ? 'Các lựa chọn, phân cách dấu phẩy' : 'Options, comma separated'}
            value={optionsText}
            onChange={(e) => setOptionsText(e.target.value)}
          />
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
            <input
              type="checkbox"
              checked={showOnCard}
              onChange={(e) => setShowOnCard(e.target.checked)}
            />
            {isVi ? 'Hiển thị tóm tắt trên thẻ Board/List' : 'Show summary badge on cards'}
          </label>
          <Button variant="primary" size="sm" type="submit">
            <Plus size={12} />
            {isVi ? 'Thêm trường' : 'Add Field'}
          </Button>
        </div>
      </form>
    </div>
  );
}
