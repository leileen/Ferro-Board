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
  const [sbTableGroup, setSbTableGroup] = useState<'none' | 'status'>('status');
  const [sbDocText, setSbDocText] = useState('Draft the Multi-Vault rollout checklist');
  const [sbDocChip, setSbDocChip] = useState<string | null>(null);
  const [sbFrameOffset, setSbFrameOffset] = useState(0);
  const [sbStickies, setSbStickies] = useState<string[]>(['Brainstorm API schema', 'Verify Win 10 glass parity']);
  const [sbAskReply, setSbAskReply] = useState<string | null>(null);
  const [sbMissionStatus, setSbMissionStatus] = useState<'needs_review' | 'approved' | 'changes_requested'>('needs_review');
  const [sbArchIncluded, setSbArchIncluded] = useState<Record<string, boolean>>({ T1: true, T2: true, T3: true });
  const [sbGitMerged, setSbGitMerged] = useState(false);
  const [sbLanStep, setSbLanStep] = useState<0 | 1 | 2>(0);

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

          {sandboxKind === 'virtual-table' ? (
            <div className="flex flex-col gap-3 rounded-[var(--fb-radius-card)] p-3 text-xs" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{isVi ? 'Nhóm theo:' : 'Group by:'}</span>
                <select
                  value={sbTableGroup}
                  onChange={(e) => setSbTableGroup(e.target.value as 'none' | 'status')}
                  className="fb-input h-7 px-2 text-xs"
                >
                  <option value="status">{isVi ? 'Trạng thái' : 'Status'}</option>
                  <option value="none">{isVi ? 'Không nhóm' : 'None'}</option>
                </select>
              </div>
              <div className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--fb-card-border)' }}>
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr style={{ background: 'var(--fb-surface-container-highest)' }}>
                      <th className="px-2.5 py-1.5 text-left">Code</th>
                      <th className="px-2.5 py-1.5 text-left">{isVi ? 'Tiêu đề' : 'Title'}</th>
                      <th className="px-2.5 py-1.5 text-left">{isVi ? 'Trạng thái' : 'Status'}</th>
                      <th className="px-2.5 py-1.5 text-right">{isVi ? 'Ước lượng ($)' : 'Est ($)'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { code: 'DEMO-1', title: 'Vault Hot-Swap', status: 'done', cost: 1200 },
                      { code: 'DEMO-2', title: 'Virtual Table 120fps', status: 'doing', cost: 1800 },
                      { code: 'DEMO-3', title: 'Markdown Docs Hub', status: 'todo', cost: 2400 },
                    ]
                      .sort((a, b) => (sbTableGroup === 'status' ? a.status.localeCompare(b.status) : 0))
                      .map((r) => (
                        <tr key={r.code} style={{ borderTop: '1px solid var(--fb-divider-color)' }}>
                          <td className="tabular-nums px-2.5 py-1.5 font-semibold" style={{ color: 'var(--fb-primary)' }}>{r.code}</td>
                          <td className="px-2.5 py-1.5">{r.title}</td>
                          <td className="px-2.5 py-1.5">{r.status}</td>
                          <td className="tabular-nums px-2.5 py-1.5 text-right">${r.cost.toLocaleString()}</td>
                        </tr>
                      ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ background: 'var(--fb-surface-container-highest)', fontWeight: 600 }}>
                      <td className="px-2.5 py-1.5 tabular-nums">Count: 3</td>
                      <td className="px-2.5 py-1.5 tabular-nums">% Done: 33.3%</td>
                      <td className="px-2.5 py-1.5 tabular-nums">Avg: $1,800</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">Sum: $5,400</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : null}

          {sandboxKind === 'notion-docs' ? (
            <div className="flex flex-col gap-3 rounded-[var(--fb-radius-card)] p-4 text-xs" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="flex items-center justify-between gap-2 text-[11px] opacity-75">
                <span>YAML Frontmatter: <code>tags: [spec, v1.2]</code></span>
                <Badge variant="outline" className="text-[10px]">RAM-Only</Badge>
              </div>
              <input
                type="text"
                value={sbDocText}
                onChange={(e) => setSbDocText(e.target.value)}
                className="fb-input h-9 px-3 text-xs"
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setSbDocChip('DEMO-5')}
                >
                  {isVi ? '✦ Tạo thành Task (Ctrl+Shift+T)' : '✦ Extract Task (Ctrl+Shift+T)'}
                </Button>
                {sbDocChip ? (
                  <Badge variant="accent" className="px-2 py-0.5 text-[11px]">
                    [[{sbDocChip}]] {sbDocText}
                  </Badge>
                ) : null}
              </div>
            </div>
          ) : null}

          {sandboxKind === 'spatial-whiteboard' ? (
            <div className="flex flex-col gap-3 rounded-[var(--fb-radius-card)] p-4 text-xs" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setSbFrameOffset((o) => (o >= 120 ? 0 : o + 40))}
                >
                  {isVi ? 'Kéo Group Frame (+40px GPU)' : 'Shift Group Frame (+40px GPU)'}
                </Button>
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={() => setSbStickies((s) => [...s, `Sticky #${s.length + 1}`])}
                >
                  {isVi ? '+ Thêm Sticky Note' : '+ Add Sticky Note'}
                </Button>
              </div>
              <div className="relative h-36 overflow-hidden rounded-xl border" style={{ borderColor: 'var(--fb-card-border)' }}>
                <div
                  className="absolute left-3 top-3 flex flex-wrap gap-2 rounded-xl border-2 border-dashed p-3 transition-transform"
                  style={{
                    borderColor: '#6366f1',
                    background: 'rgba(99,102,241,0.1)',
                    transform: `translate3d(${sbFrameOffset}px, 0, 0)`,
                  }}
                >
                  <div className="w-full text-[10px] font-semibold">Group Frame · v1.2</div>
                  {sbStickies.slice(0, 4).map((note, idx) => (
                    <div
                      key={`${note}-${idx}`}
                      className="rounded-lg border px-2.5 py-1.5 text-[11px] shadow-sm"
                      style={{
                        background: 'rgba(254,240,138,0.85)',
                        color: '#1e293b',
                        borderColor: '#eab308',
                      }}
                    >
                      {note}
                    </div>
                  ))}
                </div>
              </div>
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

          {sandboxKind === 'v13-pet-chat-mcp' ? (
            <div className="flex flex-col gap-3 rounded-[var(--fb-radius-card)] p-4 text-xs" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="rounded-xl p-3" style={{ background: 'var(--fb-primary-container)', color: 'var(--fb-on-primary-container)' }}>
                <div className="mb-1 font-semibold">Antigravity (ferro_pet_ask)</div>
                <p className="m-0 mb-2">
                  {isVi ? 'Nên ưu tiên sửa lỗi UI trước hay viết test MCP trước?' : 'Should I fix the UI polish or add MCP tests first?'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {(isVi ? ['Viết test MCP trước', 'Sửa UI trước'] : ['MCP tests first', 'UI polish first']).map((opt) => (
                    <Button key={opt} variant={sbAskReply === opt ? 'primary' : 'secondary'} size="sm" onClick={() => setSbAskReply(opt)}>
                      {opt}
                    </Button>
                  ))}
                </div>
              </div>
              {sbAskReply ? (
                <div className="rounded-xl p-3" style={{ background: 'var(--fb-surface-container-high)' }}>
                  {isVi
                    ? `Đã gửi về Agent qua MCP: "${sbAskReply}" (0ms RAM demo)`
                    : `Sent back to Agent via MCP: "${sbAskReply}" (0ms RAM demo)`}
                </div>
              ) : null}
            </div>
          ) : null}

          {sandboxKind === 'v13-mission-control' ? (
            <div className="flex flex-col gap-3 rounded-[var(--fb-radius-card)] p-4 text-xs" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="flex items-center justify-between">
                <span className="font-semibold">Claude Code · feat/fb-42-mcp-bridge</span>
                <Badge variant={sbMissionStatus === 'approved' ? 'success' : sbMissionStatus === 'changes_requested' ? 'warning' : 'accent'}>
                  {sbMissionStatus}
                </Badge>
              </div>
              <pre className="m-0 rounded-xl p-2.5 font-mono text-[11px]" style={{ background: 'var(--fb-surface-container-low)' }}>
                <div style={{ color: '#22c55e' }}>+ pub fn constant_time_eq(a: &amp;[u8], b: &amp;[u8]) -&gt; bool</div>
                <div style={{ color: '#ef4444' }}>- if token == expected_token {'{'}</div>
              </pre>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" size="sm" onClick={() => setSbMissionStatus('changes_requested')}>
                  {isVi ? 'Trả về sửa tiếp' : 'Request Changes'}
                </Button>
                <Button variant="primary" size="sm" onClick={() => setSbMissionStatus('approved')}>
                  {isVi ? 'Approve & Done' : 'Approve & Done'}
                </Button>
              </div>
            </div>
          ) : null}

          {sandboxKind === 'v13-ai-architect' ? (
            <div className="flex flex-col gap-2.5 rounded-[var(--fb-radius-card)] p-4 text-xs" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="flex items-center justify-between">
                <span className="font-semibold">Dry-Run Preview: Epic v1.3 Launch</span>
                <Badge variant="success">DAG Cycle-Free</Badge>
              </div>
              {[
                { id: 'T1', title: 'Local MCP Bridge Schema', deps: 'root' },
                { id: 'T2', title: 'Mission Control Diff Viewer', deps: 'blocked by T1' },
                { id: 'T3', title: 'Git Merge Automation Guard', deps: 'blocked by T2' },
              ].map((row) => (
                <label key={row.id} className="flex items-center justify-between gap-2 rounded-lg p-2" style={{ background: 'var(--fb-surface-container-low)' }}>
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(sbArchIncluded[row.id])}
                      onChange={(e) => setSbArchIncluded((prev) => ({ ...prev, [row.id]: e.target.checked }))}
                    />
                    <span className="font-mono font-semibold">{row.id}</span>
                    <span>{row.title}</span>
                  </span>
                  <Badge variant="outline" className="text-[10px]">{row.deps}</Badge>
                </label>
              ))}
            </div>
          ) : null}

          {sandboxKind === 'v14-lan-sync-hub' ? (
            <div className="flex flex-col gap-3 rounded-[var(--fb-radius-card)] p-4 text-xs" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { idx: 0 as const, label: isVi ? '1. Ghép đôi QR' : '1. QR Pair' },
                    { idx: 1 as const, label: isVi ? '2. Sửa Offline (3 máy)' : '2. Offline Edits (3 devices)' },
                    { idx: 2 as const, label: isVi ? '3. Hội tụ HLC' : '3. HLC Convergence' },
                  ].map((st) => (
                    <Button
                      key={st.idx}
                      variant={sbLanStep === st.idx ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => setSbLanStep(st.idx)}
                    >
                      {st.label}
                    </Button>
                  ))}
                </div>
                <Badge variant="success" dot>
                  {sbLanStep === 2 ? (isVi ? 'Checksum 3/3 khớp' : '3/3 Checksums match') : 'TLS SPKI Pinning'}
                </Badge>
              </div>

              {sbLanStep === 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {[
                    { name: 'PC Hub (Windows)', role: '192.168.1.10:27443', info: 'mDNS _ferroboard._tcp.local.' },
                    { name: 'Pixel 9 Pro (Phone)', role: 'TTL 60s · Single-use QR', info: 'ACL: [Personal]' },
                    { name: 'iPad Pro (Tablet)', role: 'TLS sha256:9f2a…', info: 'ACL: [Personal, Work]' },
                  ].map((d) => (
                    <div key={d.name} className="rounded-xl p-3" style={{ background: 'var(--fb-surface-container-low)' }}>
                      <div className="font-semibold">{d.name}</div>
                      <div className="mt-0.5 font-mono text-[10px]" style={{ color: 'var(--fb-primary)' }}>{d.role}</div>
                      <div className="mt-1 text-[10px]" style={{ color: 'var(--fb-on-surface-variant)' }}>{d.info}</div>
                    </div>
                  ))}
                </div>
              ) : null}

              {sbLanStep === 1 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="rounded-xl p-3" style={{ background: 'var(--fb-surface-container-low)' }}>
                    <div className="font-semibold">PC Hub</div>
                    <div className="mt-1 text-[11px]">• {isVi ? 'Xóa Task FB-9 (Tombstone)' : 'Delete FB-9 (Tombstone)'}</div>
                    <div className="text-[11px]">• {isVi ? 'Sửa spec.md (nhánh PC)' : 'Edit spec.md (PC)'}</div>
                  </div>
                  <div className="rounded-xl p-3" style={{ background: 'var(--fb-surface-container-low)' }}>
                    <div className="font-semibold">Pixel 9 Pro</div>
                    <div className="mt-1 text-[11px]">• {isVi ? 'Đổi tiêu đề FB-1 → "Ship LAN"' : 'Rename FB-1 → "Ship LAN"'}</div>
                    <div className="text-[11px]">• {isVi ? 'Sửa spec.md (nhánh Phone)' : 'Edit spec.md (Phone)'}</div>
                  </div>
                  <div className="rounded-xl p-3" style={{ background: 'var(--fb-surface-container-low)' }}>
                    <div className="font-semibold">iPad Pro</div>
                    <div className="mt-1 text-[11px]">• {isVi ? 'Đánh dấu FB-1 → Done' : 'Mark FB-1 → Done'}</div>
                    <div className="text-[11px]">• {isVi ? 'Tải ảnh WebP (SHA-256)' : 'Fetch WebP Blob (SHA-256)'}</div>
                  </div>
                </div>
              ) : null}

              {sbLanStep === 2 ? (
                <div className="flex flex-col gap-2 rounded-xl p-3" style={{ background: 'var(--fb-surface-container-low)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      {isVi ? 'Kết quả hội tụ (0 echo loop, 0 automation spam)' : 'Convergence result (0 echo loops, 0 automation spam)'}
                    </span>
                    <span className="font-mono text-[10px]" style={{ color: '#16a34a' }}>sha256:e4b8…a91c</span>
                  </div>
                  <div className="text-[11px]">✓ <strong>FB-1</strong>: Title = <code>&quot;Ship LAN&quot;</code> + Status = <code>Done</code> (Field-Level LWW)</div>
                  <div className="text-[11px]">✓ <strong>FB-9</strong>: {isVi ? 'Đã xóa vĩnh viễn trên cả 3 máy (Tombstone)' : 'Deleted on all 3 devices (Tombstone)'}</div>
                  <div className="text-[11px]">✓ <strong>Docs</strong>: <code>spec (Conflict - Pixel 9 Pro 2027-01-02).md</code> (YAML Frontmatter preserved)</div>
                  <div className="text-[11px]">✓ <strong>Blobs</strong>: {isVi ? 'Tải qua HTTPS GET + đối chiếu SHA-256 (không đi qua WS)' : 'Transferred over HTTPS GET + SHA-256 verified (never WS)'}</div>
                </div>
              ) : null}

              <div className="flex justify-end">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setSbLanStep((prev) => ((prev + 1) % 3) as 0 | 1 | 2)}
                >
                  <ArrowRight size={13} />
                  {sbLanStep === 2 ? (isVi ? 'Chạy lại Demo' : 'Replay Demo') : (isVi ? 'Bước tiếp theo' : 'Next step')}
                </Button>
              </div>
            </div>
          ) : null}

          {sandboxKind === 'v13-git-power-automations' ? (
            <div className="flex flex-col gap-3 rounded-[var(--fb-radius-card)] p-4 text-xs" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {sbGitMerged
                    ? isVi ? 'FB-42 đã tự chuyển sang DONE sau khi merge vào main!' : 'FB-42 auto-moved to DONE after merge into main!'
                    : isVi ? 'Nhánh feat/fb-42-bridge đang ở trạng thái In Progress.' : 'Branch feat/fb-42-bridge is currently In Progress.'}
                </span>
                <Button variant="primary" size="sm" onClick={() => setSbGitMerged((v) => !v)}>
                  {sbGitMerged ? (isVi ? 'Đặt lại Demo' : 'Reset Demo') : (isVi ? 'Giả lập Git Merge → main' : 'Simulate Git Merge → main')}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="success">Anti-Pull-Storm: last_processed_oid</Badge>
                <Badge variant="outline">CLI Hook: Trust SHA-256</Badge>
                <Badge variant="outline">Webhook: Keyring Sealed</Badge>
              </div>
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
