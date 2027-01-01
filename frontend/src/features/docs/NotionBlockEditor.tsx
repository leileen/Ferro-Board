import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Bold,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  GripVertical,
  Italic,
  Plus,
  Sparkles,
  Strikethrough,
  Trash2,
} from 'lucide-react';

import { Badge, Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { Project, TaskItem } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useToastStore } from '@/stores/useToastStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { CODE_LANGUAGES } from '@/features/task-panel/codeLanguages';

import {
  createBlockId,
  createEmptyBlock,
  extractTaskCodes,
  filterSlashCommands,
  type DocBlock,
  type DocBlockType,
  type ParsedDocument,
} from './markdownSerializer';

interface NotionBlockEditorProps {
  project: Project;
  docPath: string;
  document: ParsedDocument;
  onChange: (next: ParsedDocument) => void;
  onExtractTask: (title: string, blockId: string) => Promise<string | null>;
}

const CALLOUT_COLORS: Record<string, { bg: string; border: string; badge: string }> = {
  NOTE: { bg: 'rgba(59,130,246,0.1)', border: '#3b82f6', badge: 'NOTE' },
  TIP: { bg: 'rgba(16,185,129,0.1)', border: '#10b981', badge: 'TIP' },
  WARNING: { bg: 'rgba(245,158,11,0.12)', border: '#f59e0b', badge: 'WARNING' },
  IMPORTANT: { bg: 'rgba(139,92,246,0.12)', border: '#8b5cf6', badge: 'IMPORTANT' },
};

const STATUS_DOT: Record<string, string> = {
  backlog: '#8d92ac',
  todo: '#6366f1',
  doing: '#0ea5e9',
  done: '#10b981',
};

function CodeBlockLangHint({ language }: { language: string }) {
  const [loadedName, setLoadedName] = useState<string | null>(null);

  useEffect(() => {
    const lang = language.trim().toLowerCase();
    if (!lang || lang === 'plaintext' || lang === 'text') {
      setLoadedName(null);
      return;
    }
    let active = true;
    const desc = CODE_LANGUAGES.find(
      (d) =>
        d.name.toLowerCase() === lang ||
        d.alias.some((a) => a.toLowerCase() === lang),
    );
    if (!desc) {
      setLoadedName(null);
      return;
    }
    // Lazy-loads ONLY the grammar for the language actually used in this block.
    void desc.load().then(() => {
      if (active) setLoadedName(desc.name);
    });
    return () => {
      active = false;
    };
  }, [language]);

  return (
    <span className="text-[10px] opacity-65">
      {loadedName ? `${loadedName} grammar ready` : language || 'plain'}
    </span>
  );
}

function ImagePreview({ src, alt }: { src: string; alt: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!src) return;
    if (!src.startsWith('ferro-att://')) {
      setDataUrl(src);
      return;
    }
    const key = src.slice('ferro-att://'.length);
    let active = true;
    void api.readAttachmentImageData(key).then((res) => {
      if (active && res.exists && res.dataUrl) {
        setDataUrl(res.dataUrl);
      }
    });
    return () => {
      active = false;
    };
  }, [src]);

  if (!src) {
    return (
      <div className="rounded-lg border border-dashed px-3 py-4 text-center text-xs opacity-65">
        Paste an image (Ctrl+V) or enter a `ferro-att://` URL
      </div>
    );
  }
  return dataUrl ? (
    <img src={dataUrl} alt={alt} className="max-h-[420px] max-w-full rounded-lg border object-contain" style={{ borderColor: 'var(--fb-card-border)' }} />
  ) : (
    <div className="rounded-lg px-3 py-2 text-xs opacity-65">Loading image: {alt}…</div>
  );
}

interface SortableBlockRowProps {
  block: DocBlock;
  index: number;
  projectKey: string;
  taskByCode: Map<string, TaskItem>;
  onUpdate: (id: string, patch: Partial<DocBlock>) => void;
  onInsertAfter: (id: string, type?: DocBlockType) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onSlashOpen: (blockId: string, query: string) => void;
  onSlashClose: () => void;
  onEnterSplit: (blockId: string) => void;
  onOpenTask: (taskId: string) => void;
  onPasteImage: (blockId: string, file: File) => void;
  onSelectionChange: (blockId: string, selectedText: string, rect: DOMRect | null) => void;
  onExtractShortcut: (blockId: string, text: string) => void;
  slashActive: boolean;
  onSlashKey: (e: React.KeyboardEvent) => boolean;
}

function SortableBlockRow({
  block,
  index,
  projectKey,
  taskByCode,
  onUpdate,
  onInsertAfter,
  onDuplicate,
  onDelete,
  onSlashOpen,
  onSlashClose,
  onEnterSplit,
  onOpenTask,
  onPasteImage,
  onSelectionChange,
  onExtractShortcut,
  slashActive,
  onSlashKey,
}: SortableBlockRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: block.id });
  const [menuOpen, setMenuOpen] = useState(false);

  const chipCodes = useMemo(() => extractTaskCodes(block.text || ''), [block.text]);

  const handleTextChange = (nextText: string) => {
    onUpdate(block.id, { text: nextText });
    if (block.type === 'paragraph' && nextText.startsWith('/')) {
      onSlashOpen(block.id, nextText.slice(1));
    } else if (slashActive) {
      onSlashClose();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (slashActive && onSlashKey(e)) return;

    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.shiftKey && e.key.toLowerCase() === 't') {
      e.preventDefault();
      const target = e.currentTarget;
      const selected = target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0).trim();
      onExtractShortcut(block.id, selected || block.text.trim());
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && block.type !== 'code' && block.type !== 'table' && block.type !== 'callout') {
      e.preventDefault();
      onEnterSplit(block.id);
    } else if (e.key === 'Backspace' && block.text === '' && index > 0 && block.type === 'paragraph') {
      e.preventDefault();
      onDelete(block.id);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          onPasteImage(block.id, file);
          return;
        }
      }
    }
  };

  const handleSelect = (e: React.SyntheticEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    const target = e.currentTarget;
    const start = target.selectionStart ?? 0;
    const end = target.selectionEnd ?? 0;
    if (end > start) {
      const text = target.value.slice(start, end);
      onSelectionChange(block.id, text, target.getBoundingClientRect());
    } else {
      onSelectionChange(block.id, '', null);
    }
  };

  const calloutStyle = CALLOUT_COLORS[block.calloutKind ?? 'NOTE'] ?? CALLOUT_COLORS.NOTE;

  const textClass =
    block.type === 'heading1'
      ? 'text-2xl font-bold tracking-tight'
      : block.type === 'heading2'
        ? 'text-xl font-semibold tracking-tight'
        : block.type === 'heading3'
          ? 'text-base font-semibold'
          : block.type === 'quote'
            ? 'italic opacity-90'
            : 'text-sm leading-relaxed';

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.45 : 1,
      }}
      className="group relative flex items-start gap-1.5 rounded-lg py-0.5 pl-12 pr-2"
    >
      {/* Left-margin Block Handles (+ and ⋮⋮ Drag Handle) */}
      <div className="absolute left-0 top-1 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <button
          type="button"
          title="Add block"
          onClick={() => onInsertAfter(block.id, 'paragraph')}
          className="flex h-6 w-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 opacity-65 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          <Plus size={13} />
        </button>
        <button
          type="button"
          title="Drag to reorder / Click for menu"
          {...attributes}
          {...listeners}
          onClick={() => setMenuOpen((v) => !v)}
          className="flex h-6 w-5 cursor-grab items-center justify-center rounded border-0 bg-transparent p-0 opacity-65 hover:bg-black/10 hover:opacity-100 active:cursor-grabbing dark:hover:bg-white/10"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          <GripVertical size={13} />
        </button>
      </div>

      {menuOpen ? (
        <div
          className="absolute left-10 top-7 flex w-44 flex-col gap-0.5 rounded-xl p-1.5 text-xs shadow-xl"
          style={{
            zIndex: 60,
            background: 'var(--fb-surface-container-lowest, var(--fb-surface))',
            border: '1px solid var(--fb-card-border)',
            backdropFilter: 'blur(20px)',
          }}
        >
          {(['paragraph', 'heading1', 'heading2', 'heading3', 'checklist', 'callout', 'code', 'toggle'] as DocBlockType[]).map((bt) => (
            <button
              key={bt}
              type="button"
              onClick={() => {
                onUpdate(block.id, { type: bt });
                setMenuOpen(false);
              }}
              className="flex cursor-pointer items-center rounded px-2 py-1 text-left capitalize hover:bg-black/5 dark:hover:bg-white/10"
              style={{ border: 0, background: 'transparent', color: 'var(--fb-on-surface)' }}
            >
              Turn into {bt.replace('_', ' ')}
            </button>
          ))}
          <div className="my-1 h-px" style={{ background: 'var(--fb-divider-color)' }} />
          <button
            type="button"
            onClick={() => {
              onDuplicate(block.id);
              setMenuOpen(false);
            }}
            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10"
            style={{ border: 0, background: 'transparent', color: 'var(--fb-on-surface)' }}
          >
            <Copy size={12} /> Duplicate
          </button>
          <button
            type="button"
            onClick={() => {
              onDelete(block.id);
              setMenuOpen(false);
            }}
            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-left text-rose-500 hover:bg-rose-500/10"
            style={{ border: 0, background: 'transparent' }}
          >
            <Trash2 size={12} /> Delete
          </button>
        </div>
      ) : null}

      {/* Block Body */}
      <div className="min-w-0 flex-1">
        {block.type === 'divider' ? (
          <hr className="my-3 border-0 border-t" style={{ borderColor: 'var(--fb-divider-color, var(--fb-outline-variant))' }} />
        ) : block.type === 'checklist' ? (
          <div className="flex items-start gap-2.5 py-0.5">
            <input
              type="checkbox"
              checked={Boolean(block.checked)}
              onChange={(e) => onUpdate(block.id, { checked: e.target.checked })}
              className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[var(--fb-primary)]"
            />
            <input
              type="text"
              value={block.text}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              onSelect={handleSelect}
              placeholder="To-do item…"
              className="w-full border-0 bg-transparent text-sm outline-none"
              style={{
                color: 'var(--fb-on-surface)',
                textDecoration: block.checked ? 'line-through' : 'none',
                opacity: block.checked ? 0.6 : 1,
              }}
            />
          </div>
        ) : block.type === 'bullet_list' || block.type === 'numbered_list' ? (
          <div className="flex items-start gap-2.5 py-0.5">
            <span className="mt-0.5 w-4 shrink-0 select-none text-center text-sm font-semibold opacity-65">
              {block.type === 'bullet_list' ? '•' : `${index + 1}.`}
            </span>
            <input
              type="text"
              value={block.text}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              onSelect={handleSelect}
              placeholder="List item…"
              className="w-full border-0 bg-transparent text-sm outline-none"
              style={{ color: 'var(--fb-on-surface)' }}
            />
          </div>
        ) : block.type === 'toggle' ? (
          <div className="rounded-lg px-2 py-1" style={{ background: 'var(--fb-surface-container-low)' }}>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onUpdate(block.id, { open: !block.open })}
                className="flex h-5 w-5 cursor-pointer items-center justify-center border-0 bg-transparent p-0"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {block.open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              <input
                type="text"
                value={block.text}
                onChange={(e) => onUpdate(block.id, { text: e.target.value })}
                placeholder="Toggle title…"
                className="w-full border-0 bg-transparent text-sm font-semibold outline-none"
                style={{ color: 'var(--fb-on-surface)' }}
              />
            </div>
            {block.open ? (
              <textarea
                rows={Math.max(2, (block.body ?? '').split('\n').length)}
                value={block.body ?? ''}
                onChange={(e) => onUpdate(block.id, { body: e.target.value })}
                placeholder="Toggle content…"
                className="mt-1.5 w-full resize-y border-0 bg-transparent pl-6 text-xs leading-relaxed outline-none"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              />
            ) : null}
          </div>
        ) : block.type === 'callout' ? (
          <div
            className="flex flex-col gap-1.5 rounded-xl px-3.5 py-2.5"
            style={{
              background: calloutStyle.bg,
              borderLeft: `3px solid ${calloutStyle.border}`,
            }}
          >
            <div className="flex items-center gap-2">
              <select
                value={block.calloutKind ?? 'NOTE'}
                onChange={(e) =>
                  onUpdate(block.id, {
                    calloutKind: e.target.value as 'NOTE' | 'TIP' | 'WARNING' | 'IMPORTANT',
                  })
                }
                className="cursor-pointer rounded border-0 bg-transparent text-[10px] font-bold outline-none"
                style={{ color: calloutStyle.border }}
              >
                <option value="NOTE">NOTE</option>
                <option value="TIP">TIP</option>
                <option value="WARNING">WARNING</option>
                <option value="IMPORTANT">IMPORTANT</option>
              </select>
            </div>
            <textarea
              rows={Math.max(1, (block.text || '').split('\n').length)}
              value={block.text}
              onChange={(e) => onUpdate(block.id, { text: e.target.value })}
              onKeyDown={handleKeyDown}
              onSelect={handleSelect}
              placeholder="Write a callout note…"
              className="w-full resize-none border-0 bg-transparent text-sm leading-relaxed outline-none"
              style={{ color: 'var(--fb-on-surface)' }}
            />
          </div>
        ) : block.type === 'code' ? (
          <div
            className="overflow-hidden rounded-xl border"
            style={{
              background: 'rgba(15, 23, 42, 0.92)',
              borderColor: 'var(--fb-card-border)',
              color: '#e2e8f0',
            }}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px]">
              <div className="flex items-center gap-2">
                <Code2 size={12} className="opacity-70" />
                <select
                  value={block.language ?? 'typescript'}
                  onChange={(e) => onUpdate(block.id, { language: e.target.value })}
                  className="cursor-pointer rounded border-0 bg-transparent text-[11px] font-medium text-sky-300 outline-none"
                >
                  {['plaintext', 'typescript', 'javascript', 'rust', 'python', 'sql', 'json', 'yaml', 'bash', 'css', 'html'].map((l) => (
                    <option key={l} value={l} className="bg-slate-900 text-slate-100">{l}</option>
                  ))}
                </select>
              </div>
              <CodeBlockLangHint language={block.language ?? ''} />
            </div>
            <textarea
              rows={Math.max(3, block.text.split('\n').length)}
              value={block.text}
              onChange={(e) => onUpdate(block.id, { text: e.target.value })}
              placeholder="// Code snippet…"
              spellCheck={false}
              className="w-full resize-y border-0 bg-transparent p-3 font-mono text-xs leading-relaxed text-slate-100 outline-none"
            />
          </div>
        ) : block.type === 'table' ? (
          <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--fb-card-border)' }}>
            <table className="w-full border-collapse text-xs">
              <tbody>
                {(block.rows ?? [['Col 1', 'Col 2']]).map((row, rIdx) => (
                  <tr key={rIdx} style={{ background: rIdx === 0 ? 'var(--fb-surface-container)' : 'transparent' }}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="border p-1" style={{ borderColor: 'var(--fb-divider-color)' }}>
                        <input
                          type="text"
                          value={cell}
                          onChange={(e) => {
                            const nextRows = (block.rows ?? []).map((r, ri) =>
                              ri === rIdx ? r.map((cv, ci) => (ci === cIdx ? e.target.value : cv)) : r,
                            );
                            onUpdate(block.id, { rows: nextRows });
                          }}
                          className={`w-full border-0 bg-transparent px-1.5 py-0.5 text-xs outline-none ${rIdx === 0 ? 'font-semibold' : ''}`}
                          style={{ color: 'var(--fb-on-surface)' }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center gap-2 border-t px-2 py-1 text-[10px]" style={{ borderColor: 'var(--fb-divider-color)' }}>
              <button
                type="button"
                onClick={() => {
                  const rows = block.rows ?? [['Col 1', 'Col 2']];
                  onUpdate(block.id, { rows: [...rows, rows[0].map(() => '')] });
                }}
                className="cursor-pointer border-0 bg-transparent p-0 font-medium opacity-75 hover:opacity-100"
                style={{ color: 'var(--fb-primary)' }}
              >
                + Row
              </button>
              <button
                type="button"
                onClick={() => {
                  const rows = block.rows ?? [['Col 1']];
                  onUpdate(block.id, { rows: rows.map((r, i) => [...r, i === 0 ? `Col ${r.length + 1}` : '']) });
                }}
                className="cursor-pointer border-0 bg-transparent p-0 font-medium opacity-75 hover:opacity-100"
                style={{ color: 'var(--fb-primary)' }}
              >
                + Column
              </button>
            </div>
          </div>
        ) : block.type === 'image' ? (
          <div className="flex flex-col gap-1.5 py-1" onPaste={handlePaste}>
            <ImagePreview src={block.src ?? ''} alt={block.alt ?? 'image'} />
            <input
              type="text"
              value={block.alt ?? ''}
              onChange={(e) => onUpdate(block.id, { alt: e.target.value })}
              placeholder="Caption…"
              className="w-full border-0 bg-transparent text-center text-[11px] opacity-70 outline-none"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            />
          </div>
        ) : (
          <div
            className={block.type === 'quote' ? 'border-l-2 pl-3' : ''}
            style={block.type === 'quote' ? { borderColor: 'var(--fb-primary)' } : undefined}
          >
            <textarea
              rows={1}
              value={block.text}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              onSelect={handleSelect}
              placeholder={
                block.type === 'heading1'
                  ? 'Heading 1'
                  : block.type === 'heading2'
                    ? 'Heading 2'
                    : block.type === 'heading3'
                      ? 'Heading 3'
                      : "Type '/' for commands, or Ctrl+Shift+T to create a Task…"
              }
              className={`w-full resize-none overflow-hidden border-0 bg-transparent outline-none ${textClass}`}
              style={{ color: 'var(--fb-on-surface)' }}
            />
          </div>
        )}

        {/* Live [[CODE]] Task Chips synced in real-time with useWorkspaceStore */}
        {chipCodes.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1.5">
            {chipCodes.map((code) => {
              const matched = taskByCode.get(code.toUpperCase());
              const color = matched ? (STATUS_DOT[matched.status] ?? '#8d92ac') : '#8d92ac';
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    if (matched) onOpenTask(matched.id);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-transform hover:scale-[1.02]"
                  style={{
                    background: 'var(--fb-primary-container)',
                    color: 'var(--fb-on-primary-container)',
                    borderColor: 'var(--fb-card-border)',
                  }}
                  title={matched ? `${matched.title} (${matched.status})` : `Unresolved code (${projectKey})`}
                >
                  {matched?.status === 'done' ? (
                    <Check size={10} color="#10b981" />
                  ) : (
                    <span className="h-2 w-2 rounded-full" style={{ background: color }} />
                  )}
                  <span className="tabular-nums font-semibold">[[{code}]]</span>
                  {matched ? <span className="max-w-[160px] truncate opacity-85">{matched.title}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function NotionBlockEditor({
  project,
  docPath,
  document: doc,
  onChange,
  onExtractTask,
}: NotionBlockEditorProps) {
  const t = useT();
  const allTasks = useWorkspaceStore((s) => s.allTasks);
  const projects = useWorkspaceStore((s) => s.projects);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const [slashState, setSlashState] = useState<{
    blockId: string;
    query: string;
    selectedIdx: number;
  } | null>(null);
  const [floatingBar, setFloatingBar] = useState<{
    blockId: string;
    text: string;
    top: number;
    left: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const taskByCode = useMemo(() => {
    const keyByProjId = new Map(projects.map((p) => [p.id, p.key.toUpperCase()]));
    const map = new Map<string, TaskItem>();
    for (const item of allTasks) {
      const k = keyByProjId.get(item.project_id);
      if (k) map.set(`${k}-${item.number}`, item);
    }
    return map;
  }, [allTasks, projects]);

  const slashItems = useMemo(
    () => (slashState ? filterSlashCommands(slashState.query) : []),
    [slashState],
  );

  const updateBlock = useCallback(
    (id: string, patch: Partial<DocBlock>) => {
      onChange({
        ...doc,
        blocks: doc.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
      });
    },
    [doc, onChange],
  );

  const insertAfter = useCallback(
    (id: string, type: DocBlockType = 'paragraph') => {
      const idx = doc.blocks.findIndex((b) => b.id === id);
      const next = createEmptyBlock(type);
      const blocks = [...doc.blocks];
      blocks.splice(idx < 0 ? blocks.length : idx + 1, 0, next);
      onChange({ ...doc, blocks });
    },
    [doc, onChange],
  );

  const duplicateBlock = useCallback(
    (id: string) => {
      const idx = doc.blocks.findIndex((b) => b.id === id);
      if (idx < 0) return;
      const copy = { ...doc.blocks[idx], id: createBlockId() };
      const blocks = [...doc.blocks];
      blocks.splice(idx + 1, 0, copy);
      onChange({ ...doc, blocks });
    },
    [doc, onChange],
  );

  const deleteBlock = useCallback(
    (id: string) => {
      const remaining = doc.blocks.filter((b) => b.id !== id);
      onChange({
        ...doc,
        blocks: remaining.length > 0 ? remaining : [createEmptyBlock('paragraph')],
      });
    },
    [doc, onChange],
  );

  const applySlashCommand = useCallback(
    async (cmdType: DocBlockType | 'task') => {
      if (!slashState) return;
      const blockId = slashState.blockId;
      setSlashState(null);
      if (cmdType === 'task') {
        const title = window.prompt(t('docs.extractPrompt'))?.trim();
        if (!title) {
          updateBlock(blockId, { text: '' });
          return;
        }
        const code = await onExtractTask(title, blockId);
        if (code) {
          updateBlock(blockId, { type: 'paragraph', text: `${title} [[${code}]]` });
        }
        return;
      }
      const template = createEmptyBlock(cmdType);
      updateBlock(blockId, { ...template, id: blockId });
    },
    [slashState, t, updateBlock, onExtractTask],
  );

  const handleSlashKey = useCallback(
    (e: React.KeyboardEvent): boolean => {
      if (!slashState || slashItems.length === 0) return false;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashState((s) => (s ? { ...s, selectedIdx: (s.selectedIdx + 1) % slashItems.length } : s));
        return true;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashState((s) =>
          s ? { ...s, selectedIdx: (s.selectedIdx - 1 + slashItems.length) % slashItems.length } : s,
        );
        return true;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        void applySlashCommand(slashItems[slashState.selectedIdx].type);
        return true;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashState(null);
        return true;
      }
      return false;
    },
    [slashState, slashItems, applySlashCommand],
  );

  const handlePasteImage = useCallback(
    async (blockId: string, file: File) => {
      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        const res = await api.pasteDocImage(Array.from(buf), file.name || 'doc-image.png');
        const idx = doc.blocks.findIndex((b) => b.id === blockId);
        const imgBlock: DocBlock = {
          id: createBlockId(),
          type: 'image',
          text: '',
          alt: res.filename,
          src: `ferro-att://${res.storageKey}`,
        };
        const blocks = [...doc.blocks];
        blocks.splice(idx < 0 ? blocks.length : idx + 1, 0, imgBlock);
        onChange({ ...doc, blocks });
      } catch (err) {
        useToastStore.getState().pushToast({
          tone: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [doc, onChange],
  );

  const wrapSelection = (markerLeft: string, markerRight = markerLeft) => {
    if (!floatingBar) return;
    const block = doc.blocks.find((b) => b.id === floatingBar.blockId);
    if (!block) return;
    const nextText = block.text.replace(floatingBar.text, `${markerLeft}${floatingBar.text}${markerRight}`);
    updateBlock(block.id, { text: nextText });
    setFloatingBar(null);
  };

  const handleExtractFromBar = async () => {
    if (!floatingBar) return;
    const { blockId, text } = floatingBar;
    setFloatingBar(null);
    const code = await onExtractTask(text, blockId);
    if (code) {
      const block = doc.blocks.find((b) => b.id === blockId);
      if (block) {
        updateBlock(blockId, { text: `${block.text} [[${code}]]` });
      }
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = doc.blocks.findIndex((b) => b.id === active.id);
    const newIndex = doc.blocks.findIndex((b) => b.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onChange({ ...doc, blocks: arrayMove(doc.blocks, oldIndex, newIndex) });
  };

  return (
    <div ref={containerRef} className="relative mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-6" data-doc-path={docPath}>
      {/* Compact YAML Frontmatter Properties Bar */}
      {doc.frontmatterFields.length > 0 ? (
        <div
          className="flex flex-col gap-1.5 rounded-xl px-4 py-3 text-xs"
          data-tour-id="docs.properties-bar"
          style={{
            background: 'var(--fb-surface-container-low)',
            border: '1px solid var(--fb-card-border)',
          }}
        >
          <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide opacity-60">
            Properties
          </div>
          {doc.frontmatterFields.map((field, idx) => (
            <div key={field.key} className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-2">
              <span className="truncate font-medium opacity-75">{field.key}</span>
              <input
                type="text"
                value={field.value}
                onChange={(e) => {
                  const nextFields = doc.frontmatterFields.map((f, i) =>
                    i === idx ? { ...f, value: e.target.value } : f,
                  );
                  onChange({
                    ...doc,
                    frontmatterFields: nextFields,
                    frontmatterDirty: true,
                  });
                }}
                className="rounded border-0 bg-transparent px-1.5 py-0.5 text-xs outline-none focus:bg-black/5 dark:focus:bg-white/10"
                style={{ color: 'var(--fb-on-surface)' }}
              />
            </div>
          ))}
        </div>
      ) : null}

      {/* Floating Formatting & Task Extraction Toolbar */}
      {floatingBar ? (
        <div
          className="fixed flex items-center gap-0.5 rounded-xl px-1.5 py-1 shadow-2xl"
          style={{
            zIndex: 90,
            top: Math.max(12, floatingBar.top - 42),
            left: Math.max(12, floatingBar.left),
            background: 'var(--fb-surface-container-lowest, var(--fb-surface))',
            border: '1px solid var(--fb-card-border)',
            backdropFilter: 'blur(24px)',
          }}
        >
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => wrapSelection('**')}>
            <Bold size={12} />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => wrapSelection('*')}>
            <Italic size={12} />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => wrapSelection('~~')}>
            <Strikethrough size={12} />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => wrapSelection('`')}>
            <Code2 size={12} />
          </Button>
          <div className="mx-1 h-4 w-px" style={{ background: 'var(--fb-divider-color)' }} />
          <Button variant="primary" size="sm" className="h-7 px-2 text-[11px]" onClick={() => void handleExtractFromBar()}>
            <Sparkles size={11} />
            {t('docs.createTaskFromSelection')}
          </Button>
        </div>
      ) : null}

      {/* Sortable Blocks */}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={doc.blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-1">
            {doc.blocks.map((block, index) => (
              <SortableBlockRow
                key={block.id}
                block={block}
                index={index}
                projectKey={project.key}
                taskByCode={taskByCode}
                onUpdate={updateBlock}
                onInsertAfter={insertAfter}
                onDuplicate={duplicateBlock}
                onDelete={deleteBlock}
                onSlashOpen={(blockId, query) => setSlashState({ blockId, query, selectedIdx: 0 })}
                onSlashClose={() => setSlashState(null)}
                onEnterSplit={(id) => insertAfter(id, 'paragraph')}
                onOpenTask={(taskId) => openOverlay({ kind: 'task-sheet', taskId })}
                onPasteImage={(id, file) => void handlePasteImage(id, file)}
                onSelectionChange={(blockId, text, rect) => {
                  if (!text || !rect) setFloatingBar(null);
                  else setFloatingBar({ blockId, text, top: rect.top, left: rect.left });
                }}
                onExtractShortcut={(blockId, text) => {
                  if (!text) return;
                  void onExtractTask(text, blockId).then((code) => {
                    if (code) {
                      const b = doc.blocks.find((x) => x.id === blockId);
                      if (b) updateBlock(blockId, { text: `${b.text} [[${code}]]` });
                    }
                  });
                }}
                slashActive={slashState?.blockId === block.id}
                onSlashKey={handleSlashKey}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {/* Slash Command Floating Menu (/) */}
      {slashState && slashItems.length > 0 ? (
        <div
          className="fixed bottom-16 left-1/2 flex w-72 max-h-72 -translate-x-1/2 flex-col gap-0.5 overflow-y-auto rounded-2xl p-1.5 shadow-2xl"
          data-tour-id="docs.slash-menu"
          style={{
            zIndex: 95,
            background: 'var(--fb-surface-container-lowest, var(--fb-surface))',
            border: '1px solid var(--fb-card-border)',
            backdropFilter: 'blur(26px)',
          }}
        >
          {slashItems.map((cmd, idx) => (
            <button
              key={cmd.id}
              type="button"
              onMouseEnter={() => setSlashState((s) => (s ? { ...s, selectedIdx: idx } : s))}
              onClick={() => void applySlashCommand(cmd.type)}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs"
              style={{
                border: 0,
                background: idx === slashState.selectedIdx ? 'var(--fb-nav-active-bg)' : 'transparent',
                color: idx === slashState.selectedIdx ? 'var(--fb-nav-active-fg)' : 'var(--fb-on-surface)',
              }}
            >
              <span className="flex flex-col">
                <span className="font-semibold">{cmd.label}</span>
                <span className="text-[10px] opacity-70">{cmd.description}</span>
              </span>
              {cmd.type === 'task' ? <Badge variant="accent" className="text-[9px]">[[CODE]]</Badge> : null}
            </button>
          ))}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => {
          const last = doc.blocks[doc.blocks.length - 1];
          if (last) insertAfter(last.id, 'paragraph');
        }}
        className="mt-2 flex w-fit cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-transparent px-3 py-1.5 text-xs opacity-55 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/5"
        style={{ color: 'var(--fb-on-surface-variant)' }}
      >
        <Plus size={13} />
        {t('docs.addBlock')}
      </button>
    </div>
  );
}
