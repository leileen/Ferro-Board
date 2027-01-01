import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ImageOff, Link2 } from 'lucide-react';

import { Badge } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { AttachmentImageData, Project, TaskItem } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';

import { ImageLightbox } from './ImageLightbox';
import {
  extractInlineImageKeys,
  extractWikilinkCodes,
  findBacklinks,
  resolveTaskByCode,
} from './wikilinks';

interface TaskNotesEnhancementsProps {
  task: TaskItem;
  notes: string;
  allTasks: TaskItem[];
  projects: Project[];
}

export function TaskNotesEnhancements({
  task,
  notes,
  allTasks,
  projects,
}: TaskNotesEnhancementsProps) {
  const t = useT();
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const [images, setImages] = useState<Record<string, AttachmentImageData>>({});
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const projectsById = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const currentCode = useMemo(() => {
    const pk = projectsById.get(task.project_id)?.key ?? 'TASK';
    return `${pk}-${task.number}`;
  }, [projectsById, task.project_id, task.number]);

  const imageKeys = useMemo(() => extractInlineImageKeys(notes), [notes]);
  const wikilinkCodes = useMemo(() => extractWikilinkCodes(notes), [notes]);
  const backlinks = useMemo(
    () => findBacklinks(task.id, currentCode, allTasks, projectsById),
    [task.id, currentCode, allTasks, projectsById],
  );

  useEffect(() => {
    if (imageKeys.length === 0) return;
    let active = true;
    for (const key of imageKeys) {
      if (images[key]) continue;
      void api.readAttachmentImageData(key).then((data) => {
        if (active) {
          setImages((prev) => ({ ...prev, [key]: data }));
        }
      });
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageKeys.join(',')]);

  if (imageKeys.length === 0 && wikilinkCodes.length === 0 && backlinks.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3 pt-1">
      {/* Inline Pasted Images Gallery + Missing Local File Placeholder */}
      {imageKeys.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {imageKeys.map((key) => {
            const info = images[key];
            if (!info) {
              return (
                <div
                  key={key}
                  className="flex h-20 w-28 items-center justify-center rounded-[var(--fb-radius-input)] text-[10px]"
                  style={{
                    background: 'var(--fb-surface-container)',
                    color: 'var(--fb-on-surface-variant)',
                  }}
                >
                  Loading…
                </div>
              );
            }
            if (!info.exists || !info.dataUrl) {
              return (
                <div
                  key={key}
                  className="flex max-w-[14rem] items-center gap-2 rounded-[var(--fb-radius-input)] px-3 py-2 text-[11px]"
                  style={{
                    background: 'var(--fb-surface-container)',
                    border: '1px dashed var(--fb-outline-variant)',
                    color: 'var(--fb-on-surface-variant)',
                  }}
                >
                  <ImageOff size={14} className="shrink-0" />
                  <span>{t('notes.imageMissingLocal')}</span>
                </div>
              );
            }
            return (
              <button
                key={key}
                type="button"
                onClick={() => setLightbox({ src: info.dataUrl!, alt: key })}
                className="group relative h-20 w-28 cursor-pointer overflow-hidden rounded-[var(--fb-radius-input)] border p-0"
                style={{
                  borderColor: 'var(--fb-outline-variant)',
                  background: 'var(--fb-surface-container)',
                }}
                aria-label={t('notes.openLightbox')}
              >
                <img
                  src={info.dataUrl}
                  alt={key}
                  className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                />
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Outgoing Wikilinks Chips with NON-RECURSIVE Hover Preview */}
      {wikilinkCodes.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="flex items-center gap-1 text-[11px] font-medium"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            <Link2 size={11} />
            {t('wikilinks.links')}:
          </span>
          {wikilinkCodes.map((code) => {
            const target = resolveTaskByCode(code, allTasks, projectsById);
            const broken = !target;
            return (
              <div
                key={code}
                className="relative"
                onMouseEnter={() => {
                  if (target) setHoveredCode(code);
                }}
                onMouseLeave={() => setHoveredCode((prev) => (prev === code ? null : prev))}
              >
                <button
                  type="button"
                  disabled={broken}
                  onClick={() => {
                    if (target) openOverlay({ kind: 'task-sheet', taskId: target.id });
                  }}
                  className="fb-btn inline-flex items-center gap-1 rounded-[var(--fb-radius-badge)] border px-2 py-0.5 font-mono text-[11px]"
                  style={{
                    cursor: broken ? 'not-allowed' : 'pointer',
                    background: broken
                      ? 'var(--fb-surface-container)'
                      : 'var(--fb-primary-container)',
                    color: broken
                      ? 'var(--fb-on-surface-variant)'
                      : 'var(--fb-on-primary-container)',
                    borderColor: broken ? 'var(--fb-outline-variant)' : 'transparent',
                    textDecoration: broken ? 'line-through' : 'none',
                    opacity: broken ? 0.65 : 1,
                  }}
                  title={broken ? t('wikilinks.broken') : target.title}
                >
                  {code}
                  {!broken ? <ArrowUpRight size={10} /> : null}
                </button>

                {/* Non-recursive static preview card (pointer-events: none prevents nested hover) */}
                {hoveredCode === code && target ? (
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute bottom-7 left-0 z-40 w-60 rounded-[var(--fb-radius-input)] p-2.5 text-left text-xs"
                    style={{
                      background: 'var(--fb-overlay-bg, var(--fb-surface-container-lowest))',
                      border: '1px solid var(--fb-outline-variant)',
                      boxShadow: 'var(--fb-shadow-elevated)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-semibold" style={{ color: 'var(--fb-primary)' }}>
                        {code}
                      </span>
                      <Badge variant="outline" className="px-1.5 py-0 text-[9px]">
                        {t(`status.${target.status}` as const)}
                      </Badge>
                    </div>
                    <div className="mt-1 line-clamp-2 font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                      {target.title}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Backlinks Section */}
      {backlinks.length > 0 ? (
        <div
          className="flex flex-col gap-1.5 rounded-[var(--fb-radius-input)] p-2.5"
          style={{ background: 'var(--fb-surface-container)' }}
        >
          <span
            className="text-[11px] font-semibold"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {t('wikilinks.backlinksTitle')} ({backlinks.length})
          </span>
          <div className="flex flex-wrap gap-1.5">
            {backlinks.map((bl) => (
              <button
                key={bl.task.id}
                type="button"
                onClick={() => openOverlay({ kind: 'task-sheet', taskId: bl.task.id })}
                className="fb-btn inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--fb-radius-badge)] border px-2 py-1 text-[11px]"
                style={{
                  background: 'var(--fb-card-bg)',
                  borderColor: 'var(--fb-outline-variant)',
                  color: 'var(--fb-on-surface)',
                }}
              >
                <span className="font-mono text-[10px] font-semibold" style={{ color: 'var(--fb-primary)' }}>
                  {bl.code}
                </span>
                <span className="max-w-[14rem] truncate">{bl.task.title}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <ImageLightbox
        src={lightbox?.src ?? null}
        alt={lightbox?.alt}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
}
