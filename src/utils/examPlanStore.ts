const EXAM_DATE_KEY = 'optics-study-exam-date-v1';

export function loadExamDate(): string {
  try {
    const val = window.localStorage.getItem(EXAM_DATE_KEY);
    return val && /^\d{4}-\d{2}-\d{2}$/.test(val) ? val : '';
  } catch {
    return '';
  }
}

export function saveExamDate(dateStr: string): void {
  try {
    if (!dateStr) {
      window.localStorage.removeItem(EXAM_DATE_KEY);
    } else {
      window.localStorage.setItem(EXAM_DATE_KEY, dateStr);
    }
  } catch {
    // ignore storage errors
  }
}

export function getDaysUntilExam(examDate: string, now = new Date()): number | null {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return null;
  const [y, m, d] = examDate.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
}

export interface DailyStudyPlan {
  daysLeft: number;
  tracksPerDay: number;
  setsPerDay: number;
  dueSrsToday: number;
  summary: string;
}

export function computeDailyPlan(
  daysLeft: number,
  weakTracksCount: number,
  remainingSetsCount: number,
  dueSrsToday: number,
): DailyStudyPlan {
  const effectiveDays = Math.max(1, daysLeft);
  const tracksPerDay = Math.max(1, Math.ceil(Math.max(1, weakTracksCount) / effectiveDays));
  const setsPerDay = Math.max(1, Math.ceil(Math.max(1, remainingSetsCount) / effectiveDays));
  const summary =
    daysLeft <= 0
      ? '临近答辩或考核：优先过一遍错题本、100 分全真模拟卷与证明链导览。'
      : `每日建议：攻克 ${tracksPerDay} 个薄弱专题 + 完成 ${setsPerDay} 套专题卷${dueSrsToday > 0 ? ` + 清空今日 ${dueSrsToday} 道到期错题` : ''}。`;
  return {
    daysLeft,
    tracksPerDay,
    setsPerDay,
    dueSrsToday,
    summary,
  };
}
