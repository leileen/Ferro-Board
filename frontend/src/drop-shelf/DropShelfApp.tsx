import { useEffect, useState } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { FolderPlus, Paperclip, Sparkles, X } from 'lucide-react';

import * as api from '@/lib/tauri';
import { useFocusStore } from '@/stores/useFocusStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export default function DropShelfApp() {
  const [hoverZone, setHoverZone] = useState<'new-task' | 'attach-focus' | null>(null);
  const [status, setStatus] = useState<string>('');
  const focusTaskId = useFocusStore((s) => s.taskId);
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);

  useEffect(() => {
    document.documentElement.setAttribute('data-window', 'drop-shelf');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void api.hideDropShelf();
      }
    };
    window.addEventListener('keydown', onKey);
    let unlistenVault: (() => void) | undefined;
    void api
      .onVaultSwitched((payload) => {
        useFocusStore.getState().reset();
        useWorkspaceStore.getState().resetForVaultSwitch();
        setStatus(`Vault: ${payload.name}`);
        window.setTimeout(() => setStatus(''), 1400);
      })
      .then((fn) => {
        unlistenVault = fn;
      });
    return () => {
      window.removeEventListener('keydown', onKey);
      unlistenVault?.();
    };
  }, []);

  useEffect(() => {
    if (!api.isTauri()) return;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === 'enter' || event.payload.type === 'over') {
          const x = event.payload.position.x;
          const mid = window.innerWidth / 2;
          setHoverZone(x < mid ? 'new-task' : 'attach-focus');
        } else if (event.payload.type === 'leave') {
          setHoverZone(null);
        } else if (event.payload.type === 'drop') {
          const x = event.payload.position.x;
          const mode = x < window.innerWidth / 2 ? 'new-task' : 'attach-focus';
          setHoverZone(null);
          const paths = event.payload.paths;
          void (async () => {
            for (const p of paths) {
              try {
                const res = await api.dropShelfIngestItem({
                  mode,
                  kind: 'file',
                  content: p,
                  taskId: focusTaskId,
                  projectId: activeProjectId,
                });
                setStatus(res.message);
              } catch (err) {
                setStatus(err instanceof Error ? err.message : String(err));
              }
            }
            window.setTimeout(() => {
              setStatus('');
              void api.hideDropShelf();
            }, 900);
          })();
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => unlisten?.();
  }, [focusTaskId, activeProjectId]);

  const handleHtmlDrop = async (
    e: React.DragEvent,
    mode: 'new-task' | 'attach-focus',
  ) => {
    e.preventDefault();
    setHoverZone(null);
    const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    if (!url.trim()) return;
    const isUrl = /^https?:\/\//i.test(url.trim());
    try {
      const res = await api.dropShelfIngestItem({
        mode,
        kind: isUrl ? 'url' : 'text',
        content: url.trim(),
        taskId: focusTaskId,
        projectId: activeProjectId,
      });
      setStatus(res.message);
      window.setTimeout(() => {
        setStatus('');
        void api.hideDropShelf();
      }, 850);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div
      className="flex h-screen w-screen items-center justify-center p-2"
      style={{ background: 'transparent' }}
    >
      <div
        className="flex h-full w-full flex-col gap-2 rounded-2xl px-3 py-2.5 shadow-xl"
        style={{
          background: 'rgba(24, 28, 40, 0.82)',
          color: '#f8fafc',
          border: '1px solid rgba(255, 255, 255, 0.22)',
          backdropFilter: 'blur(26px) saturate(165%)',
        }}
      >
        <div className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 font-semibold">
            <Sparkles size={12} className="text-indigo-300" />
            <span>{status || 'Ferro Drop Shelf · Alt+Shift+D'}</span>
          </span>
          <button
            type="button"
            onClick={() => void api.hideDropShelf()}
            aria-label="Hide Drop Shelf"
            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border-0 bg-white/10 text-white hover:bg-white/20"
          >
            <X size={11} />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-2 gap-2">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setHoverZone('new-task');
            }}
            onDragLeave={() => setHoverZone(null)}
            onDrop={(e) => void handleHtmlDrop(e, 'new-task')}
            className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed text-[11px] font-medium transition-transform"
            style={{
              borderColor: hoverZone === 'new-task' ? '#818cf8' : 'rgba(255,255,255,0.28)',
              background: hoverZone === 'new-task' ? 'rgba(99,102,241,0.32)' : 'rgba(255,255,255,0.06)',
              transform: hoverZone === 'new-task' ? 'scale(1.02)' : 'scale(1)',
            }}
          >
            <FolderPlus size={16} />
            <span>Tạo Task mới</span>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setHoverZone('attach-focus');
            }}
            onDragLeave={() => setHoverZone(null)}
            onDrop={(e) => void handleHtmlDrop(e, 'attach-focus')}
            className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed text-[11px] font-medium transition-transform"
            style={{
              borderColor: hoverZone === 'attach-focus' ? '#34d399' : 'rgba(255,255,255,0.28)',
              background: hoverZone === 'attach-focus' ? 'rgba(16,185,129,0.28)' : 'rgba(255,255,255,0.06)',
              transform: hoverZone === 'attach-focus' ? 'scale(1.02)' : 'scale(1)',
            }}
          >
            <Paperclip size={16} />
            <span>Đính kèm Focus</span>
          </div>
        </div>
      </div>
    </div>
  );
}
