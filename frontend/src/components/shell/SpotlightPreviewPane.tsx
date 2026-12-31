import type { ReactNode } from 'react';
import { Calendar, CheckSquare, FileText, History, Paperclip, Tag } from 'lucide-react';

import { Badge } from '@/design-system/primitives';
import { useT } from '@/i18n';
import type { SpotlightHistoryHit, SpotlightTaskHit } from '@/lib/types';

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="rounded px-1 py-0.5 font-mono text-[11px]"
          style={{ background: 'var(--fb-surface-container-highest)' }}
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**')) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*')) {
      parts.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (match[2] && match[3]) {
      parts.push(
        <span
          key={key++}
          className="underline decoration-dotted"
          style={{ color: 'var(--fb-primary)' }}
        >
          {match[2]}
        </span>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

/** Lightweight read-only Markdown preview (never mounts CodeMirror). */
function ReadOnlyMarkdown({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const nodes: ReactNode[] = [];
  let inCode = false;
  let codeLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      if (inCode) {
        nodes.push(
          <pre
            key={`code-${i}`}
            className="my-1.5 overflow-x-auto rounded-lg p-2.5 font-mono text-[11px] leading-relaxed"
            style={{ background: 'var(--fb-surface-container-highest)' }}
          >
            <code>{codeLines.join('\n')}</code>
          </pre>,
        );
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    if (!line.trim()) {
      nodes.push(<div key={`sp-${i}`} className="h-1.5" />);
    } else if (line.startsWith('### ')) {
      nodes.push(
        <h4 key={`h3-${i}`} className="m-0 mt-2 text-xs font-semibold">
          {renderInlineMarkdown(line.slice(4))}
        </h4>,
      );
    } else if (line.startsWith('## ')) {
      nodes.push(
        <h3 key={`h2-${i}`} className="m-0 mt-2 text-[13px] font-semibold">
          {renderInlineMarkdown(line.slice(3))}
        </h3>,
      );
    } else if (line.startsWith('# ')) {
      nodes.push(
        <h2 key={`h1-${i}`} className="m-0 mt-1 text-sm font-bold">
          {renderInlineMarkdown(line.slice(2))}
        </h2>,
      );
    } else if (/^[-*]\s+\[[ xX]\]\s+/.test(line)) {
      const checked = /^[-*]\s+\[[xX]\]/.test(line);
      nodes.push(
        <div key={`chk-${i}`} className="flex items-start gap-1.5 text-xs">
          <span
            className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border text-[9px]"
            style={{
              borderColor: checked ? 'var(--fb-primary)' : 'var(--fb-outline)',
              background: checked ? 'var(--fb-primary)' : 'transparent',
              color: 'var(--fb-on-primary)',
            }}
          >
            {checked ? '✓' : ''}
          </span>
          <span className={checked ? 'line-through opacity-70' : ''}>
            {renderInlineMarkdown(line.replace(/^[-*]\s+\[[ xX]\]\s+/, ''))}
          </span>
        </div>,
      );
    } else if (/^[-*]\s+/.test(line)) {
      nodes.push(
        <div key={`li-${i}`} className="flex items-start gap-1.5 text-xs">
          <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-current opacity-60" />
          <span>{renderInlineMarkdown(line.replace(/^[-*]\s+/, ''))}</span>
        </div>,
      );
    } else {
      nodes.push(
        <p key={`p-${i}`} className="m-0 text-xs leading-relaxed">
          {renderInlineMarkdown(line)}
        </p>,
      );
    }
  }

  return <div className="flex flex-col gap-1">{nodes}</div>;
}

interface SpotlightPreviewPaneProps {
  taskHit: SpotlightTaskHit | null;
  historyHit: SpotlightHistoryHit | null;
  commandLabel?: string;
  commandHint?: string;
}

export function SpotlightPreviewPane({
  taskHit,
  historyHit,
  commandLabel,
  commandHint,
}: SpotlightPreviewPaneProps) {
  const t = useT();

  if (taskHit) {
    const { task } = taskHit;
    return (
      <div className="flex h-full flex-col gap-3 overflow-y-auto p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="tabular-nums text-[10px]">
            {taskHit.projectKey}-{task.number}
          </Badge>
          <Badge variant="accent" className="text-[10px]">
            {t(`status.${task.status}` as 'status.todo')}
          </Badge>
          {task.priority !== 'none' ? (
            <Badge
              variant={
                task.priority === 'urgent'
                  ? 'danger'
                  : task.priority === 'high'
                    ? 'warning'
                    : 'default'
              }
              className="text-[10px]"
            >
              {t(`priority.${task.priority}` as 'priority.high')}
            </Badge>
          ) : null}
          <span
            className="ml-auto text-[10px]"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {taskHit.projectName}
          </span>
        </div>

        <h3
          className="m-0 text-sm font-semibold leading-snug"
          style={{ color: 'var(--fb-on-surface)' }}
        >
          {task.title}
        </h3>

        <div
          className="flex flex-wrap items-center gap-3 text-[11px]"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {task.due_date ? (
            <span className="tabular-nums inline-flex items-center gap-1">
              <Calendar size={11} />
              {task.due_date}
            </span>
          ) : null}
          {taskHit.subtaskTotal > 0 ? (
            <span className="tabular-nums inline-flex items-center gap-1">
              <CheckSquare size={11} />
              {taskHit.subtaskDone}/{taskHit.subtaskTotal}
            </span>
          ) : null}
          {taskHit.attachmentNames.length > 0 ? (
            <span className="inline-flex items-center gap-1">
              <Paperclip size={11} />
              {taskHit.attachmentNames.length}
            </span>
          ) : null}
        </div>

        {taskHit.labels.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1">
            <Tag size={11} style={{ color: 'var(--fb-on-surface-variant)' }} />
            {taskHit.labels.map((label) => (
              <Badge key={label} variant="default" className="px-2 py-0 text-[10px]">
                {label}
              </Badge>
            ))}
          </div>
        ) : null}

        <div
          className="h-px w-full"
          style={{ background: 'var(--fb-divider-color, var(--fb-outline-variant))' }}
        />

        <div className="flex-1">
          {task.notes.trim() ? (
            <ReadOnlyMarkdown content={task.notes} />
          ) : (
            <p
              className="m-0 text-xs italic"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('spotlight.noNotes')}
            </p>
          )}
        </div>

        {taskHit.attachmentNames.length > 0 ? (
          <div
            className="flex flex-col gap-1 pt-2"
            style={{ borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))' }}
          >
            <span
              className="text-[10px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('spotlight.matchField.attachment')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {taskHit.attachmentNames.map((name) => (
                <Badge key={name} variant="outline" className="gap-1 text-[10px]">
                  <FileText size={10} />
                  {name}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  if (historyHit) {
    return (
      <div className="flex h-full flex-col gap-3 p-4">
        <div className="flex items-center gap-2">
          <History size={14} style={{ color: 'var(--fb-primary)' }} />
          <Badge variant="outline" className="tabular-nums text-[10px]">
            {historyHit.taskKey}
          </Badge>
          <span
            className="text-[10px]"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {new Date(historyHit.at).toLocaleString()}
          </span>
        </div>
        <h3 className="m-0 text-sm font-semibold">{historyHit.taskTitle}</h3>
        <div
          className="rounded-xl p-3 text-xs"
          style={{ background: 'var(--fb-surface-container)' }}
        >
          <div className="mb-1 text-[10px] font-semibold uppercase opacity-75">
            {historyHit.field} · {historyHit.actor || 'user'}
          </div>
          {historyHit.oldValue ? (
            <div className="line-through opacity-65">{historyHit.oldValue}</div>
          ) : null}
          <div className="mt-1 font-medium">{historyHit.newValue || '—'}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      {commandLabel ? (
        <>
          <p className="m-0 text-sm font-semibold">{commandLabel}</p>
          {commandHint ? (
            <Badge variant="outline" className="text-[10px]">
              {commandHint}
            </Badge>
          ) : null}
        </>
      ) : (
        <p
          className="m-0 text-xs"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {t('spotlight.previewEmpty')}
        </p>
      )}
    </div>
  );
}
