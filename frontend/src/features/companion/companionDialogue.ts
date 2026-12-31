import { aiCompanionBriefing } from '@/lib/tauri';
import type {
  CompanionBriefingResponse,
  CompanionPersona,
  PetState,
} from '@/lib/types';

export type FocusMilestone =
  | 'halfway'
  | '25m'
  | '45m'
  | '60m'
  | '90m_warn'
  | 'work_done'
  | 'break_done';

export interface DialogueContext {
  persona: CompanionPersona;
  locale: 'en' | 'vi';
  state: PetState;
  hour?: number;
  overdueCount?: number;
  dueTodayCount?: number;
  completedTodayCount?: number;
  topFocusTitles?: string[];
  focusElapsedMinutes?: number;
  mcpActiveCount?: number;
  ghostShortcut?: string;
}

function pickTopTask(ctx: DialogueContext): string {
  const first = ctx.topFocusTitles?.find((t) => t.trim().length > 0)?.trim();
  if (first) return first.length > 36 ? `${first.slice(0, 35)}…` : first;
  return ctx.locale === 'vi' ? 'việc trọng tâm' : 'your top task';
}

function timeGreeting(hour: number, locale: 'en' | 'vi'): string {
  if (locale === 'vi') {
    if (hour < 12) return 'Chào buổi sáng';
    if (hour < 18) return 'Chào buổi chiều';
    return 'Chào buổi tối';
  }
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function getCompanionDialogue(ctx: DialogueContext): string {
  const isVi = ctx.locale === 'vi';
  const p = ctx.persona;
  const hour = ctx.hour ?? new Date().getHours();
  const overdue = ctx.overdueCount ?? 0;
  const dueToday = ctx.dueTodayCount ?? 0;
  const completed = ctx.completedTodayCount ?? 0;
  const elapsed = ctx.focusElapsedMinutes ?? 0;
  const mcp = ctx.mcpActiveCount ?? 0;
  const top = pickTopTask(ctx);
  const sc = ctx.ghostShortcut ?? 'Alt+Shift+P';

  switch (ctx.state) {
    case 'focus':
      if (p === 'zen') {
        return isVi
          ? `Tập trung sâu: ${top} (${elapsed}p).`
          : `Deep focus: ${top} (${elapsed}m).`;
      }
      if (p === 'coach') {
        return isVi
          ? `Khoá mục tiêu "${top}"! Đã chạy ${elapsed}p, đừng buông nhịp.`
          : `Locked on "${top}"! ${elapsed}m in — keep the tempo.`;
      }
      return isVi
        ? `Đang đồng hành cùng bạn với "${top}" (${elapsed}p).`
        : `Focusing alongside you on "${top}" (${elapsed}m).`;

    case 'break':
      if (p === 'zen') {
        return isVi
          ? 'Nghỉ ngắn. Thả lỏng vai và hít thở chậm.'
          : 'Short pause. Drop your shoulders and breathe slow.';
      }
      if (p === 'coach') {
        return isVi
          ? 'Nạp năng lượng 5 phút rồi quay lại bứt tốc!'
          : 'Quick 5m recharge, then come back sharp!';
      }
      return isVi
        ? 'Làm ngụm cà phê ấm và nghỉ mắt chút nhé.'
        : 'Sip something warm and rest your eyes for a bit.';

    case 'overdue':
      if (p === 'zen') {
        return isVi
          ? `${overdue} việc quá hạn. Chọn 1 việc để giải quyết trước.`
          : `${overdue} overdue task(s). Clear one calmly first.`;
      }
      if (p === 'coach') {
        return isVi
          ? `${overdue} việc trễ hạn rồi! Dọn dứt điểm từng cái ngay.`
          : `${overdue} overdue! Knock them off the board now.`;
      }
      return isVi
        ? `Có ${overdue} việc quá hạn rồi, mình xử lý từng cái nhé.`
        : `${overdue} task(s) are overdue — let's clear them together.`;

    case 'celebrate':
      if (p === 'zen') {
        return isVi
          ? `Hoàn tất. Hôm nay đã xong ${Math.max(1, completed)} việc.`
          : `Complete. ${Math.max(1, completed)} done today.`;
      }
      if (p === 'coach') {
        return isVi
          ? `Chuẩn bài! Đã chốt ${Math.max(1, completed)} việc — giữ đà này!`
          : `Boom! ${Math.max(1, completed)} down — keep that streak alive!`;
      }
      return isVi
        ? `Tuyệt vời! Bạn vừa hoàn thành xong 1 việc rồi.`
        : `Awesome! You just finished another task.`;

    case 'mcp':
      if (p === 'zen') {
        return isVi
          ? `${mcp || 1} AI agent đang xử lý tác vụ.`
          : `${mcp || 1} AI agent(s) working quietly.`;
      }
      if (p === 'coach') {
        return isVi
          ? `${mcp || 1} AI agent đang chạy hết công suất!`
          : `${mcp || 1} AI agent(s) running at full speed!`;
      }
      return isVi
        ? `Có ${mcp || 1} AI agent đang hỗ trợ bảng việc của bạn.`
        : `${mcp || 1} AI agent(s) are actively helping your board.`;

    case 'sleep':
      if (p === 'zen') {
        return isVi
          ? 'Đang ngủ yên. Bấm để đánh thức.'
          : 'Resting quietly. Click to wake.';
      }
      if (p === 'coach') {
        return isVi
          ? 'Chờ hiệu lệnh! Bấm để quay lại chế độ chiến.'
          : 'Standing by! Click to jump back in.';
      }
      return isVi
        ? 'Đang ngủ gật sát mép… bấm khi cần gọi mình nhé.'
        : 'Napping by the edge… click anytime to wake me.';

    case 'ghost':
      if (p === 'zen') {
        return isVi
          ? `Bóng ma đang bật (${sc} để hiện lại).`
          : `Ghost mode active (${sc} to reveal).`;
      }
      if (p === 'coach') {
        return isVi
          ? `Tàng hình! Nhấn ${sc} để triệu hồi lại.`
          : `Stealth on! Press ${sc} to summon back.`;
      }
      return isVi
        ? `Mình đang mờ đi cho gọn màn hình (${sc}).`
        : `Fading out of your way (${sc} to restore).`;

    case 'normal':
    default: {
      const greeting = timeGreeting(hour, ctx.locale);
      if (p === 'zen') {
        return isVi
          ? `${greeting}. ${dueToday} việc hôm nay · trọng tâm: ${top}.`
          : `${greeting}. ${dueToday} today · focus: ${top}.`;
      }
      if (p === 'coach') {
        return isVi
          ? `${greeting}! ${dueToday} mục tiêu hôm nay — mở màn "${top}" ngay!`
          : `${greeting}! ${dueToday} targets today — open with "${top}"!`;
      }
      return isVi
        ? `${greeting}! Hôm nay có ${dueToday} việc, bắt đầu với "${top}" nhé?`
        : `${greeting}! ${dueToday} task(s) today — start with "${top}"?`;
    }
  }
}

export function getMorningBriefing(ctx: Omit<DialogueContext, 'state'>): string {
  const overdue = ctx.overdueCount ?? 0;
  const dueToday = ctx.dueTodayCount ?? 0;
  const top = pickTopTask({ ...ctx, state: 'normal' });
  const isVi = ctx.locale === 'vi';
  const greeting = timeGreeting(ctx.hour ?? new Date().getHours(), ctx.locale);

  if (overdue > 0) {
    if (ctx.persona === 'zen') {
      return isVi
        ? `${greeting}. ${overdue} quá hạn, ${dueToday} hôm nay. Bắt đầu từ "${top}".`
        : `${greeting}. ${overdue} overdue, ${dueToday} today. Begin with "${top}".`;
    }
    if (ctx.persona === 'coach') {
      return isVi
        ? `${greeting}! ${overdue} việc trễ + ${dueToday} việc hôm nay — dứt điểm "${top}" trước!`
        : `${greeting}! ${overdue} overdue + ${dueToday} today — clear "${top}" first!`;
    }
    return isVi
      ? `${greeting}! Có ${overdue} việc quá hạn & ${dueToday} việc hôm nay. Thử "${top}" trước nhé?`
      : `${greeting}! ${overdue} overdue & ${dueToday} today. Want to start with "${top}"?`;
  }

  return getCompanionDialogue({ ...ctx, state: 'normal' });
}

export function getMilestoneNudge(
  milestone: FocusMilestone,
  persona: CompanionPersona,
  locale: 'en' | 'vi',
  taskTitle?: string | null,
): string {
  const isVi = locale === 'vi';
  const label = taskTitle?.trim() ? ` "${taskTitle.trim()}"` : '';

  switch (milestone) {
    case 'halfway':
      if (persona === 'zen') {
        return isVi ? 'Đã đi được nửa chặng. Giữ nhịp.' : 'Halfway there. Stay steady.';
      }
      if (persona === 'coach') {
        return isVi ? '50% rồi! Tăng tốc đoạn về đích!' : 'Halfway mark! Finish strong!';
      }
      return isVi ? 'Được nửa phiên rồi nè, rất ổn!' : 'Halfway through this session — nice flow!';

    case '25m':
      if (persona === 'zen') {
        return isVi ? '25 phút tập trung. Tốt lắm.' : '25 minutes of focus. Well kept.';
      }
      if (persona === 'coach') {
        return isVi ? 'Đạt mốc 25 phút! Chuẩn Pomodoro.' : '25m locked in! Solid Pomodoro pace.';
      }
      return isVi ? 'Bạn đã tập trung đủ 25 phút rồi đó!' : 'You hit 25 minutes of deep focus!';

    case '45m':
      if (persona === 'zen') {
        return isVi ? '45 phút liên tục. Thả lỏng hàm và vai.' : '45 minutes straight. Unclench and breathe.';
      }
      if (persona === 'coach') {
        return isVi ? '45 phút bền bỉ! Nhớ nhấp nước nhé.' : '45m strong! Grab a sip of water.';
      }
      return isVi ? '45 phút rồi, tuyệt ghê! Uống chút nước nhé.' : '45 minutes already! Take a quick sip.';

    case '60m':
      if (persona === 'zen') {
        return isVi ? 'Tròn 1 giờ tập trung. Cân nhắc nghỉ ngắn.' : 'One full hour. Consider a brief pause.';
      }
      if (persona === 'coach') {
        return isVi ? '60 phút thép! Nghỉ 5 phút giữ phong độ.' : '60 minutes of grit! Take 5 to stay sharp.';
      }
      return isVi ? 'Tròn 1 giờ tập trung rồi, nghỉ mắt 5p nhé!' : '1 full hour of focus — maybe rest your eyes?';

    case '90m_warn':
      if (persona === 'zen') {
        return isVi ? 'Hơn 90 phút. Kiểm tra nếu quên tắt đồng hồ.' : 'Over 90m running. Check if timer was forgotten.';
      }
      if (persona === 'coach') {
        return isVi ? 'Chạy quá 90 phút rồi! Tạm dừng hoặc nghỉ thôi!' : 'Over 90m elapsed! Pause or take a real break!';
      }
      return isVi ? 'Timer chạy hơn 90 phút rồi, bạn có quên tắt không?' : 'Timer has been running 90m+ — still focusing?';

    case 'work_done':
      if (persona === 'zen') {
        return isVi ? `Xong phiên${label}. Nghỉ ngơi ngắn.` : `Session complete${label}. Take a calm break.`;
      }
      if (persona === 'coach') {
        return isVi ? `Hết giờ${label}! Chốt điểm và nghỉ 5p!` : `Time! Logged${label} — take your break!`;
      }
      return isVi ? `Hết phiên tập trung${label} rồi! Nghỉ xíu nha.` : `Focus session done${label}! Time for a break.`;

    case 'break_done':
      if (persona === 'zen') {
        return isVi ? 'Hết giờ nghỉ. Sẵn sàng khi bạn muốn.' : 'Break complete. Ready when you are.';
      }
      if (persona === 'coach') {
        return isVi ? 'Hết giờ nghỉ! Quay lại guồng ngay!' : 'Break over! Back in the zone!';
      }
      return isVi ? 'Nạp pin xong rồi, làm tiếp hiệp nữa nhé?' : 'Recharged! Ready for another round?';
  }
}

export function evaluateFocusMilestone(
  prevElapsedSec: number,
  nextElapsedSec: number,
  totalWorkSec: number,
  fired: Set<FocusMilestone>,
): FocusMilestone | null {
  if (nextElapsedSec <= prevElapsedSec) return null;

  const check = (key: FocusMilestone, condition: boolean): FocusMilestone | null => {
    if (condition && !fired.has(key)) {
      fired.add(key);
      return key;
    }
    return null;
  };

  if (totalWorkSec >= 120) {
    const half = Math.floor(totalWorkSec / 2);
    const hitHalf = check('halfway', prevElapsedSec < half && nextElapsedSec >= half);
    if (hitHalf) return hitHalf;
  }

  return (
    check('90m_warn', prevElapsedSec < 5400 && nextElapsedSec >= 5400) ??
    check('60m', prevElapsedSec < 3600 && nextElapsedSec >= 3600) ??
    check('45m', prevElapsedSec < 2700 && nextElapsedSec >= 2700) ??
    check('25m', prevElapsedSec < 1500 && nextElapsedSec >= 1500)
  );
}

export function shouldShowDailyReviewNudge(
  now: Date,
  remainingTodayCount: number,
  alreadyNudgedDate: string | null,
): boolean {
  if (remainingTodayCount <= 0) return false;
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (alreadyNudgedDate === iso) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  return mins >= 17 * 60 + 30;
}

export async function requestBriefingWithFallback(params: {
  persona: CompanionPersona;
  locale: 'en' | 'vi';
  overdueCount: number;
  dueTodayCount: number;
  topTasks: string[];
  useLocalAi: boolean;
}): Promise<CompanionBriefingResponse> {
  const fallbackMsg = getMorningBriefing({
    persona: params.persona,
    locale: params.locale,
    overdueCount: params.overdueCount,
    dueTodayCount: params.dueTodayCount,
    topFocusTitles: params.topTasks,
  });

  if (!params.useLocalAi) {
    return { message: fallbackMsg, source: 'offline', error: null };
  }

  try {
    const res = await Promise.race<CompanionBriefingResponse>([
      aiCompanionBriefing(params),
      new Promise<CompanionBriefingResponse>((resolve) =>
        window.setTimeout(
          () =>
            resolve({
              message: fallbackMsg,
              source: 'fallback',
              error: 'Local AI timed out (5s).',
            }),
          5200,
        ),
      ),
    ]);
    if (!res.message?.trim()) {
      return { message: fallbackMsg, source: 'fallback', error: res.error };
    }
    return res;
  } catch (err) {
    return {
      message: fallbackMsg,
      source: 'fallback',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
