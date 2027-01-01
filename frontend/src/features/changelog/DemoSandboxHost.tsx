import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  FileText,
  Image as ImageIcon,
  Link2,
  RotateCcw,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

import { Badge, Button } from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import { useDemoSandboxStore } from '@/stores/useDemoSandboxStore';

import { pickText } from './registry';
import { sharedSoundscape } from '@/features/focus/soundscape';

function daysBetween(start: string, end: string): number {
  const s = Date.parse(`${start}T00:00:00Z`);
  const e = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 1;
  return Math.max(1, Math.round((e - s) / 86_400_000) + 1);
}

/**
 * Hosts Ephemeral RAM Sandbox demos & 15-second Live Mini-Simulators.
 * Strictly isolated in memory: ZERO writes to OpenBoard.sqlite.
 */
export function DemoSandboxHost() {
  const locale = useLocaleStore((s) => s.locale);
  const activeFeature = useDemoSandboxStore((s) => s.activeFeature);
  const mode = useDemoSandboxStore((s) => s.mode);
  const sandboxTasks = useDemoSandboxStore((s) => s.sandboxTasks);
  const sandboxUndoStack = useDemoSandboxStore((s) => s.sandboxUndoStack);
  const sandboxFieldDefs = useDemoSandboxStore((s) => s.sandboxFieldDefs);
  const sandboxFieldValues = useDemoSandboxStore((s) => s.sandboxFieldValues);
  const simulatorCountdown = useDemoSandboxStore((s) => s.simulatorCountdown);
  const simulatorEvents = useDemoSandboxStore((s) => s.simulatorEvents);

  const exitDemo = useDemoSandboxStore((s) => s.exitDemo);
  const updateSandboxFieldValue = useDemoSandboxStore((s) => s.updateSandboxFieldValue);
  const applySandboxCascade = useDemoSandboxStore((s) => s.applySandboxCascade);
  const undoSandboxCascade = useDemoSandboxStore((s) => s.undoSandboxCascade);
  const tickSimulator = useDemoSandboxStore((s) => s.tickSimulator);
  const triggerSimulatedDrop = useDemoSandboxStore((s) => s.triggerSimulatedDrop);

  const [previewMuted, setPreviewMuted] = useState(true);
  const [previewScene, setPreviewScene] = useState<'off' | 'brown' | 'pink' | 'rain' | 'cafe'>('brown');

  useEffect(() => {
    if (mode !== 'ephemeral-sandbox' && mode !== 'live-simulator') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        exitDemo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, exitDemo]);

  useEffect(() => {
    if (mode !== 'live-simulator') return;
    const id = window.setInterval(() => {
      const current = useDemoSandboxStore.getState().simulatorCountdown;
      if (current <= 1) {
        useDemoSandboxStore.getState().tickSimulator();
        window.clearInterval(id);
      } else {
        tickSimulator();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode, tickSimulator]);

  useEffect(() => {
    if (!activeFeature || mode !== 'live-simulator') {
      setPreviewMuted(true);
      sharedSoundscape.stop(true);
    }
    return () => {
      sharedSoundscape.stop(true);
    };
  }, [activeFeature, mode]);

  if (!activeFeature || (mode !== 'ephemeral-sandbox' && mode !== 'live-simulator')) {
    return null;
  }
  if (typeof document === 'undefined') return null;

  const isVi = locale === 'vi';
  const sandboxKind = activeFeature.demoConfig.sandboxKind;
  const simulatorKind = activeFeature.demoConfig.simulatorKind;

  return createPortal(
    <div
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{
        zIndex: 9400,
        background: 'rgba(10, 14, 24, 0.45)',
        backdropFilter: 'blur(8px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) exitDemo();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="flex max-h-[calc(100vh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-[var(--fb-radius-dialog,18px)] shadow-2xl sm:max-h-[calc(100vh-2.5rem)]"
        style={{
          background: 'var(--fb-surface-container-low, var(--fb-surface))',
          border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
          color: 'var(--fb-on-surface)',
        }}
      >
        {/* Safe Demo Mode Banner */}
        <div
          data-tour-id="demo.sandbox-banner"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium"
          style={{
            background: 'var(--fb-primary-container)',
            color: 'var(--fb-on-primary-container)',
          }}
        >
          <span className="flex items-center gap-2">
            <ShieldCheck size={15} />
            <span>
              {isVi
                ? 'Chế độ Demo an toàn — Dữ liệu thật không bị thay đổi (Ephemeral RAM Sandbox)'
                : 'Safe Demo Mode — Real data is untouched (Ephemeral RAM Sandbox)'}
            </span>
          </span>
          <div className="flex items-center gap-2">
            {mode === 'live-simulator' ? (
              <Badge variant="outline" className="tabular-nums text-[10px]">
                {simulatorCountdown}s
              </Badge>
            ) : null}
            <Button variant="ghost" size="sm" onClick={exitDemo} className="h-7 px-2 text-xs">
              <X size={13} />
              {isVi ? 'Thoát (Esc)' : 'Exit (Esc)'}
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
          <div>
            <h3 className="m-0 text-sm font-semibold">
              {pickText(activeFeature.title, locale)}
            </h3>
            <p
              className="m-0 mt-1 text-xs"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {pickText(activeFeature.summary, locale)}
            </p>
          </div>

          {sandboxKind === 'gantt-cascade' ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => applySandboxCascade('sb-1', 3)}
                  >
                    <ArrowRight size={13} />
                    {isVi
                      ? 'Đẩy lùi DEMO-1 thêm +3 ngày (Auto-Cascade)'
                      : 'Shift DEMO-1 +3 days (Auto-Cascade)'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={sandboxUndoStack.length === 0}
                    onClick={undoSandboxCascade}
                  >
                    <RotateCcw size={13} />
                    {isVi
                      ? `Undo nguyên tử (${sandboxUndoStack.length})`
                      : `Atomic Undo (${sandboxUndoStack.length})`}
                  </Button>
                </div>
                <Badge variant="outline" className="text-[10px]">
                  Blocks: DEMO-1 → DEMO-2 → DEMO-3 → DEMO-4
                </Badge>
              </div>

              <div
                className="flex flex-col gap-2 rounded-[var(--fb-radius-card)] p-3"
                style={{ background: 'var(--fb-surface-container)' }}
              >
                {sandboxTasks.map((task) => {
                  const baseMs = Date.parse('2027-01-01T00:00:00Z');
                  const offsetDays = Math.max(
                    0,
                    Math.round((Date.parse(`${task.startDate}T00:00:00Z`) - baseMs) / 86_400_000),
                  );
                  const spanDays = daysBetween(task.startDate, task.dueDate);
                  return (
                    <div
                      key={task.id}
                      className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-3"
                    >
                      <div className="min-w-0">
                        <div className="tabular-nums text-[10px] font-semibold" style={{ color: 'var(--fb-primary)' }}>
                          {task.key}
                        </div>
                        <div className="truncate text-xs">{task.title}</div>
                      </div>
                      <div className="relative h-7 rounded-md" style={{ background: 'var(--fb-surface-container-highest)' }}>
                        <div
                          className="absolute top-1 bottom-1 flex items-center rounded px-2 text-[10px] font-medium whitespace-nowrap"
                          style={{
                            left: `${Math.min(72, offsetDays * 2.7)}%`,
                            width: `${Math.max(18, spanDays * 2.7)}%`,
                            background: 'var(--fb-primary)',
                            color: 'var(--fb-on-primary)',
                            transition: 'left 220ms ease, width 220ms ease',
                          }}
                        >
                          {task.startDate.slice(5)} → {task.dueDate.slice(5)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {sandboxKind === 'custom-fields' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {sandboxFieldDefs.map((field) => {
                const val = sandboxFieldValues[field.id];
                return (
                  <label
                    key={field.id}
                    className="flex flex-col gap-1.5 rounded-[var(--fb-radius-card)] p-3 text-xs"
                    style={{ background: 'var(--fb-surface-container)' }}
                  >
                    <span className="font-semibold">{field.name}</span>
                    {field.fieldType === 'select' ? (
                      <select
                        value={String(val ?? '')}
                        onChange={(e) => updateSandboxFieldValue(field.id, e.target.value)}
                        className="fb-input h-8 px-2 text-xs"
                      >
                        {(field.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : field.fieldType === 'checkbox' ? (
                      <input
                        type="checkbox"
                        checked={Boolean(val)}
                        onChange={(e) => updateSandboxFieldValue(field.id, e.target.checked)}
                        className="h-4 w-4"
                      />
                    ) : field.fieldType === 'progress' ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Number(val ?? 0)}
                          onChange={(e) => updateSandboxFieldValue(field.id, Number(e.target.value))}
                          className="flex-1"
                        />
                        <span className="tabular-nums w-9 text-right text-[11px]">{Number(val ?? 0)}%</span>
                      </div>
                    ) : (
                      <input
                        type="number"
                        value={Number(val ?? 0)}
                        onChange={(e) => updateSandboxFieldValue(field.id, Number(e.target.value))}
                        className="fb-input h-8 px-2 text-xs tabular-nums"
                      />
                    )}
                  </label>
                );
              })}
            </div>
          ) : null}

          {simulatorKind === 'drop-shelf' ? (
            <div className="flex flex-col gap-3">
              <div
                className="flex flex-wrap items-center justify-center gap-3 rounded-2xl p-4"
                style={{
                  background: 'var(--fb-surface-container)',
                  border: '1px dashed var(--fb-primary)',
                }}
              >
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => triggerSimulatedDrop('image', 'new-task')}
                >
                  <ImageIcon size={13} />
                  {isVi ? 'Giả lập thả ảnh → Tạo Task' : 'Simulate Image Drop → New Task'}
                </Button>
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={() => triggerSimulatedDrop('url', 'focus-task')}
                >
                  <Link2 size={13} />
                  {isVi ? 'Giả lập thả URL → Task Focus' : 'Simulate URL Drop → Focus Task'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => triggerSimulatedDrop('file', 'focus-task')}
                >
                  <FileText size={13} />
                  {isVi ? 'Giả lập thả file PDF' : 'Simulate PDF Drop'}
                </Button>
              </div>
              {simulatorEvents.length > 0 ? (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {simulatorEvents.map((ev) => (
                    <li
                      key={ev.id}
                      className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs"
                      style={{ background: 'var(--fb-surface-container)' }}
                    >
                      <span className="truncate font-medium">{ev.label}</span>
                      <Badge variant={ev.target === 'new-task' ? 'accent' : 'success'} className="text-[10px]">
                        {ev.target === 'new-task'
                          ? isVi
                            ? 'Tạo Task mới (RAM)'
                            : 'New Task (RAM)'
                          : isVi
                            ? 'Đính kèm Focus (RAM)'
                            : 'Attach Focus (RAM)'}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {simulatorKind === 'deep-work-soundscape' ? (
            <div className="flex flex-col gap-3 rounded-[var(--fb-radius-card)] p-4" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(['off', 'brown', 'pink', 'rain', 'cafe'] as const).map((scene) => (
                    <Button
                      key={scene}
                      variant={previewScene === scene ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => {
                        setPreviewScene(scene);
                        const muted = scene === 'off';
                        setPreviewMuted(muted);
                        if (muted) sharedSoundscape.stop(true);
                        else sharedSoundscape.play(scene, 40);
                      }}
                    >
                      {scene.toUpperCase()}
                    </Button>
                  ))}
                </div>
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={() =>
                    setPreviewMuted((m) => {
                      const next = !m;
                      if (next || previewScene === 'off') sharedSoundscape.stop(true);
                      else sharedSoundscape.play(previewScene, 40);
                      return next;
                    })
                  }
                >
                  {previewMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  {previewMuted ? (isVi ? 'Đang tắt tiếng' : 'Muted') : (isVi ? 'Đang mô phỏng' : 'Previewing')}
                </Button>
              </div>
              <p className="m-0 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {isVi
                  ? 'Bộ tổng hợp Web Audio API chạy 100% cục bộ (0MB file âm thanh) và tự đóng AudioContext khi dừng hoặc thoát.'
                  : 'Web Audio API synthesizer runs 100% locally (0MB assets) and cleanly closes AudioContext on stop or exit.'}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
