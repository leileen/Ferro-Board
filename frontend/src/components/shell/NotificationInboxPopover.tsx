import { useEffect, useState } from 'react';
import { Bell, CheckCheck, Clock, Play, Trash2 } from 'lucide-react';

import { Badge, Button, Dialog } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { formatTimestamp } from '@/lib/format';
import * as api from '@/lib/tauri';
import type { InboxNotification } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';

interface NotificationInboxPopoverProps {
  onUnreadChange?: (count: number) => void;
}

export function NotificationInboxPopover({
  onUnreadChange,
}: NotificationInboxPopoverProps) {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const isOpen = activeOverlay?.kind === 'notification-inbox';
  const [items, setItems] = useState<InboxNotification[]>([]);

  const sync = (next: InboxNotification[]) => {
    setItems(next);
    onUnreadChange?.(next.filter((x) => !x.read).length);
  };

  useEffect(() => {
    void api.listNotifications().then(sync);
    let unlisten: (() => void) | undefined;
    void api
      .onNotification((ntf) => {
        setItems((prev) => {
          const next = [ntf, ...prev].slice(0, 50);
          onUnreadChange?.(next.filter((x) => !x.read).length);
          return next;
        });
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isOpen) {
      void api.listNotifications().then(sync);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const unreadCount = items.filter((x) => !x.read).length;

  return (
    <Dialog
      open={isOpen}
      onClose={closeOverlay}
      title={t('inbox.title')}
      maxWidth="30rem"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <Badge variant={unreadCount > 0 ? 'accent' : 'outline'} className="tabular-nums">
            {t('inbox.unreadCount', { count: unreadCount })}
          </Badge>
          {unreadCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void api.markAllNotificationsRead().then(sync)}
            >
              <CheckCheck size={13} />
              {t('inbox.markAllRead')}
            </Button>
          ) : null}
        </div>

        {items.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center gap-2 rounded-[var(--fb-radius-card)] p-8 text-center"
            style={{
              background: 'var(--fb-surface-container)',
              color: 'var(--fb-on-surface-variant)',
            }}
          >
            <Bell size={22} opacity={0.55} />
            <p className="m-0 text-xs">{t('inbox.empty')}</p>
          </div>
        ) : (
          <ul className="m-0 flex max-h-[54vh] list-none flex-col gap-2 overflow-y-auto p-0">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-2 rounded-[var(--fb-radius-card)] p-3 text-xs"
                style={{
                  background: item.read
                    ? 'var(--fb-surface-container)'
                    : 'color-mix(in oklab, var(--fb-primary-container) 35%, var(--fb-surface-container))',
                  border: item.read
                    ? '1px solid transparent'
                    : '1px solid var(--fb-primary)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                      {item.title}
                    </div>
                    <p
                      className="m-0 mt-0.5 text-[11px] leading-snug"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {item.body}
                    </p>
                    <span
                      className="tabular-nums mt-1 block text-[10px]"
                      style={{ color: 'var(--fb-on-surface-variant)', opacity: 0.78 }}
                    >
                      {formatTimestamp(item.createdAt)}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0"
                    aria-label={t('common.delete')}
                    onClick={() => void api.dismissNotification(item.id).then(sync)}
                  >
                    <Trash2 size={12} />
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {item.taskId ? (
                    <Button
                      variant="primary"
                      size="sm"
                      className="h-7 px-2.5 text-[11px]"
                      onClick={() => {
                        void api.markNotificationRead(item.id).then(sync);
                        openOverlay({ kind: 'focus-mode', taskId: item.taskId ?? undefined });
                      }}
                    >
                      <Play size={11} />
                      {t('inbox.startFocus')}
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-7 px-2.5 text-[11px]"
                    onClick={() => void api.snoozeNotification(item.id, 15).then(sync)}
                  >
                    <Clock size={11} />
                    {t('inbox.snooze15')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
