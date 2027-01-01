import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';

import * as api from '@/lib/tauri';
import type { CanvasItem } from '@/lib/types';

import { STICKY_PALETTE } from './whiteboardUtils';

interface WhiteboardItemCardProps {
  item: CanvasItem;
  isDark: boolean;
  selected: boolean;
  connectMode: boolean;
  registerRef: (id: string, el: HTMLDivElement | null) => void;
  onPointerDown: (e: React.PointerEvent, item: CanvasItem) => void;
  onSelect: (id: string) => void;
  onUpdate: (item: CanvasItem) => void;
  onDelete: (id: string) => void;
  onStartFreeConnect: (e: React.PointerEvent, sourceId: string) => void;
}

export function WhiteboardItemCard({
  item,
  isDark,
  selected,
  connectMode,
  registerRef,
  onPointerDown,
  onSelect,
  onUpdate,
  onDelete,
  onStartFreeConnect,
}: WhiteboardItemCardProps) {
  const [editing, setEditing] = useState(false);
  const [imgUrl, setImgUrl] = useState<string | null>(null);

  useEffect(() => {
    if (item.kind !== 'image' || !item.storageKey) return;
    let active = true;
    void api.readAttachmentImageData(item.storageKey).then((res) => {
      if (active && res.exists && res.dataUrl) {
        setImgUrl(res.dataUrl);
      }
    });
    return () => {
      active = false;
    };
  }, [item.kind, item.storageKey]);

  if (item.kind === 'frame') {
    const accent = item.color || '#6366f1';
    return (
      <div
        ref={(el) => registerRef(item.id, el)}
        data-wb-item="frame"
        data-wb-item-id={item.id}
        onPointerDown={(e) => onPointerDown(e, item)}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(item.id);
        }}
        className="group absolute rounded-2xl border-2 border-dashed"
        style={{
          left: 0,
          top: 0,
          width: `${item.width}px`,
          height: `${item.height}px`,
          transform: `translate3d(${item.x}px, ${item.y}px, 0)`,
          borderColor: selected ? accent : `${accent}80`,
          background: isDark ? `${accent}14` : `${accent}0d`,
          zIndex: 1,
        }}
      >
        <div
          className="flex h-8 cursor-move items-center justify-between gap-2 rounded-t-2xl px-3 text-xs font-semibold"
          style={{ color: isDark ? '#e2e8f0' : '#1e293b' }}
        >
          {editing ? (
            <input
              autoFocus
              type="text"
              value={item.title}
              onChange={(e) => onUpdate({ ...item, title: e.target.value })}
              onBlur={() => setEditing(false)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter' || e.key === 'Escape') setEditing(false);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="w-48 rounded border bg-transparent px-1.5 py-0.5 text-xs outline-none"
              style={{ borderColor: accent }}
            />
          ) : (
            <span
              className="truncate"
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditing(true);
              }}
            >
              {item.title || 'Group Frame'}
            </span>
          )}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDelete(item.id);
            }}
            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 opacity-0 group-hover:opacity-75 hover:opacity-100"
            style={{ color: 'inherit' }}
            title="Delete frame"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>
    );
  }

  if (item.kind === 'sticky') {
    const pal = STICKY_PALETTE.find((p) => p.id === item.color) ?? STICKY_PALETTE[0];
    return (
      <div
        ref={(el) => registerRef(item.id, el)}
        data-wb-item="sticky"
        data-wb-item-id={item.id}
        onPointerDown={(e) => onPointerDown(e, item)}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(item.id);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setEditing(true);
        }}
        className="group absolute flex flex-col justify-between rounded-xl border p-3 shadow-md"
        style={{
          left: 0,
          top: 0,
          width: `${item.width}px`,
          height: `${item.height}px`,
          transform: `translate3d(${item.x}px, ${item.y}px, 0)`,
          background: isDark ? pal.dark : pal.light,
          borderColor: selected ? 'var(--fb-primary)' : pal.border,
          borderWidth: selected ? 2 : 1,
          color: isDark ? '#f8fafc' : '#1e293b',
          backdropFilter: isDark ? 'blur(12px)' : undefined,
          cursor: connectMode ? 'crosshair' : 'move',
          zIndex: 4,
        }}
      >
        {editing ? (
          <textarea
            autoFocus
            value={item.content}
            onChange={(e) => onUpdate({ ...item, content: e.target.value })}
            onBlur={() => setEditing(false)}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Escape') setEditing(false);
            }}
            className="h-full w-full resize-none border-0 bg-transparent text-xs leading-relaxed outline-none"
            style={{ color: 'inherit' }}
          />
        ) : (
          <div className="whitespace-pre-wrap break-words text-xs leading-relaxed">
            {item.content || 'Double-click to edit note…'}
          </div>
        )}

        <div className="mt-1 flex items-center justify-between gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <div className="flex items-center gap-1">
            {STICKY_PALETTE.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={c.id}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate({ ...item, color: c.id });
                }}
                className="h-3.5 w-3.5 cursor-pointer rounded-full border border-black/20 p-0"
                style={{ background: c.border }}
              />
            ))}
          </div>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDelete(item.id);
            }}
            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 opacity-75 hover:opacity-100"
            style={{ color: 'inherit' }}
          >
            <Trash2 size={11} />
          </button>
        </div>

        {/* Free-edge output port */}
        <button
          type="button"
          onPointerDown={(e) => onStartFreeConnect(e, item.id)}
          title="Drag to connect"
          className="absolute -right-2 top-1/2 h-4 w-4 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-white opacity-0 transition-opacity group-hover:opacity-100"
          style={{ background: pal.border }}
        />
      </div>
    );
  }

  // Image / Diagram Card
  return (
    <div
      ref={(el) => registerRef(item.id, el)}
      data-wb-item="image"
      data-wb-item-id={item.id}
      onPointerDown={(e) => onPointerDown(e, item)}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(item.id);
      }}
      className="group absolute flex flex-col overflow-hidden rounded-xl border shadow-lg"
      style={{
        left: 0,
        top: 0,
        width: `${item.width}px`,
        height: `${item.height}px`,
        transform: `translate3d(${item.x}px, ${item.y}px, 0)`,
        background: 'var(--fb-surface-container-lowest, var(--fb-surface))',
        borderColor: selected ? 'var(--fb-primary)' : 'var(--fb-card-border)',
        borderWidth: selected ? 2 : 1,
        cursor: 'move',
        zIndex: 3,
      }}
    >
      <div className="flex h-7 shrink-0 items-center justify-between px-2.5 text-[10px] font-medium" style={{ borderBottom: '1px solid var(--fb-divider-color)' }}>
        <span className="truncate opacity-80">{item.title || 'Diagram'}</span>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(item.id);
          }}
          className="flex h-4 w-4 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 opacity-0 group-hover:opacity-80 hover:opacity-100"
          style={{ color: 'inherit' }}
        >
          <Trash2 size={10} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-1.5">
        {imgUrl ? (
          <img src={imgUrl} alt={item.title || 'diagram'} draggable={false} className="max-h-full max-w-full rounded object-contain" />
        ) : (
          <span className="text-[11px] opacity-50">Image loading…</span>
        )}
      </div>
      <button
        type="button"
        onPointerDown={(e) => onStartFreeConnect(e, item.id)}
        title="Drag to connect"
        className="absolute -right-2 top-1/2 h-4 w-4 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-white opacity-0 transition-opacity group-hover:opacity-100"
        style={{ background: 'var(--fb-primary)' }}
      />
    </div>
  );
}
