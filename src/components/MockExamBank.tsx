import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  Eye,
  FileDown,
  FileText,
  Grid2x2,
  History,
  Layers,
  List,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Search,
  Send,
  Shuffle,
  Star,
  Timer,
  TrendingUp,
  Upload,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  DrawerTarget,
  PaperSubmission,
  PracticeState,
  ProvenanceAnchor,
  QuestionType,
  SelfRating,
  StudyDataset,
  StudyQuestion,
} from '../types/study';
import { computeNextSrsDue } from '../utils/storage';
import {
  buildShuffledOptions,
  getSessionShuffleSalt,
  remapShuffledAnswerMarkdown,
} from '../utils/optionShuffle';
import { RichMathMarkdown } from './RichMathMarkdown';
import {
  EmptyState,
  MobileSheet,
  PaperCombobox,
  ScrollStrip,
  ToastNotice,
  ToggleSwitch,
  UsageTipPopover,
} from './UiPrimitives';

export type BankTab = 'paper' | 'custom' | 'srs' | 'wrong' | 'bookmark' | 'browse';
type QuizRuleMode = 'instant' | 'exam';

interface ReinforceEntry {
  uid: string;
  question: StudyQuestion;
  role: 'retry' | 'related';
  tag: string;
  repeatIndex?: number;
}

interface ReinforceAttempt {
  selected: string[];
  submitted: boolean;
  rating?: SelfRating;
  note?: string;
  showAns?: boolean;
}

interface DisplaySlot {
  uid: string;
  question: StudyQuestion;
  isReinforce: boolean;
  reinforceEntry?: ReinforceEntry;
}

interface MockExamBankProps {
  dataset: StudyDataset;
  practice: PracticeState;
  onChangePractice: (updater: (prev: PracticeState) => PracticeState) => void;
  onOpenDrawer: (target: DrawerTarget) => void;
  jumpQuestionId: string | null;
  onClearJump: () => void;
  initialTab?: BankTab;
  initialPaperId?: number;
  initialJumpNonce?: number;
  onQuizFocusChange: (focused: boolean) => void;
}

const RATING_LABELS: Record<SelfRating, string> = {
  mastered: '已掌握',
  fuzzy: '有点模糊',
  missed: '不会（加入错题）',
};

function isMcq(q: StudyQuestion): boolean {
  return (q.type === '单选题' || q.type === '多选题') && q.options.length > 0;
}

function isExactMatch(selected: string[], answerKeys: string[]): boolean {
  if (!answerKeys.length || !selected.length) return false;
  return [...selected].sort().join('') === [...answerKeys].sort().join('');
}

function getGradeResult(
  q: StudyQuestion,
  practice: PracticeState,
): 'ungraded' | 'correct' | 'wrong' {
  if (!isMcq(q)) return 'ungraded';
  const sel = practice.selectedOptions[q.id] ?? [];
  if (!practice.submittedKeys[q.id] || sel.length === 0) return 'ungraded';
  return isExactMatch(sel, q.answerKeys) ? 'correct' : 'wrong';
}

function isQuestionWrong(q: StudyQuestion, practice: PracticeState): boolean {
  if (isMcq(q)) {
    return getGradeResult(q, practice) === 'wrong';
  }
  return practice.selfRatings[q.id] === 'missed';
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function downloadTextFile(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function AccuracyTrendChart({
  submissions,
  onStartFirstRound,
}: {
  submissions: PaperSubmission[];
  onStartFirstRound: () => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const ordered = submissions.slice(-15);

  if (ordered.length === 0) {
    return (
      <EmptyState
        icon={<TrendingUp size={22} />}
        title="还没有交卷记录"
        description="完成任意一轮刷题并在右侧答题卡点击「结算并记入历次正确率」，即可在这里查看历次提升曲线。"
        action={
          <button type="button" className="btn btn--primary btn--sm" onClick={onStartFirstRound}>
            <Play size={14} aria-hidden="true" />
            <span>开始第一轮</span>
          </button>
        }
      />
    );
  }

  const W = 720;
  const H = 204;
  const padL = 44;
  const padR = 24;
  const padT = 26;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const xOf = (idx: number) =>
    ordered.length === 1 ? padL + innerW / 2 : padL + (idx / (ordered.length - 1)) * innerW;
  const yOf = (pct: number) => padT + innerH * (1 - Math.max(0, Math.min(100, pct)) / 100);

  const pts = ordered.map((s, i) => ({ x: xOf(i), y: yOf(s.accuracyPct), sub: s, idx: i + 1 }));
  const linePath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    pts.length > 1
      ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : '';
  const hovered = hoverIdx !== null ? pts[hoverIdx] : null;

  return (
    <div className="accuracy-chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="accuracy-chart-svg" role="img" aria-label="历次刷题正确率走势图">
        <defs>
          <linearGradient id="opticsAccGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 60, 85, 100].map((v) => {
          const y = yOf(v);
          const stroke =
            v === 85
              ? 'var(--color-success)'
              : v === 60
                ? 'var(--color-warning)'
                : 'var(--color-border)';
          return (
            <g key={v}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke={stroke}
                strokeWidth={v === 60 || v === 85 ? 1.1 : 0.9}
                strokeDasharray={v === 60 || v === 85 ? '4 4' : undefined}
                opacity={v === 60 || v === 85 ? 0.65 : 0.9}
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="10.5"
                fill="var(--color-text-3)"
                fontFamily="var(--font-mono)"
              >
                {v}%
              </text>
            </g>
          );
        })}

        <text x={W - padR} y={yOf(85) - 5} textAnchor="end" fontSize="10" fill="var(--color-success)">
          优秀线 85%
        </text>
        <text x={W - padR} y={yOf(60) - 5} textAnchor="end" fontSize="10" fill="var(--color-warning)">
          及格线 60%
        </text>

        {areaPath && <path d={areaPath} fill="url(#opticsAccGrad)" />}
        {pts.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {pts.map((p, i) => (
          <g
            key={p.sub.id}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHoverIdx(i)}
            onMouseLeave={() => setHoverIdx(null)}
          >
            <circle
              cx={p.x}
              cy={p.y}
              r={hoverIdx === i ? 7 : 5}
              fill="var(--color-accent)"
              stroke="var(--color-surface)"
              strokeWidth="2.2"
            />
            <text
              x={p.x}
              y={Math.max(14, p.y - 11)}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="700"
              fill="var(--color-text)"
              fontFamily="var(--font-mono)"
            >
              {p.sub.accuracyPct}%
            </text>
            <text x={p.x} y={H - 12} textAnchor="middle" fontSize="10" fill="var(--color-text-3)">
              第{p.idx}次
            </text>
          </g>
        ))}
      </svg>
      {hovered && (
        <div className="accuracy-chart-tip num">
          {hovered.sub.paperTitle} · 第 {hovered.sub.round ?? 1} 轮 · 正确率 {hovered.sub.accuracyPct}% ·{' '}
          {formatTime(hovered.sub.ts)}
        </div>
      )}
    </div>
  );
}

export function MockExamBank({
  dataset,
  practice,
  onChangePractice,
  onOpenDrawer,
  jumpQuestionId,
  onClearJump,
  initialTab,
  initialPaperId,
  initialJumpNonce,
  onQuizFocusChange,
}: MockExamBankProps) {
  const [bankTab, setBankTab] = useState<BankTab>('paper');
  const [selectedPaperId, setSelectedPaperId] = useState<number>(dataset.papers[0]?.id ?? 1);
  const [quizRuleMode, setQuizRuleMode] = useState<QuizRuleMode>('instant');
  const [curIndex, setCurIndex] = useState<number>(0);
  const [typeFilter, setTypeFilter] = useState<'all' | QuestionType>('all');
  const [showDashboard, setShowDashboard] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [showAnswerMap, setShowAnswerMap] = useState<Record<string, boolean>>({});
  const [retryNonceMap, setRetryNonceMap] = useState<Record<string, number>>({});
  const [historyExpandedUid, setHistoryExpandedUid] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [lastSubmission, setLastSubmission] = useState<PaperSubmission | null>(null);
  const [lastSubmissionElapsedSec, setLastSubmissionElapsedSec] = useState<number | null>(null);

  // Dynamic wrong-question reinforcement queue
  const [reinforceQueue, setReinforceQueue] = useState<ReinforceEntry[]>([]);
  const [reinforceAttempts, setReinforceAttempts] = useState<Record<string, ReinforceAttempt>>({});

  // Wrong / SRS redo session unlock state
  const [tabRedoAnswered, setTabRedoAnswered] = useState<Record<string, boolean>>({});
  const [retainedReviewIds, setRetainedReviewIds] = useState<string[]>([]);
  const [reviewRedoNonce, setReviewRedoNonce] = useState(0);

  // Custom quiz builder state
  const allTracks = useMemo(
    () => Array.from(new Set(dataset.papers.map((p) => p.track))),
    [dataset.papers],
  );
  const [customTracks, setCustomTracks] = useState<string[]>(allTracks);
  const [customOnlyObj, setCustomOnlyObj] = useState(false);
  const [customShuffle, setCustomShuffle] = useState(true);
  const [customCount, setCustomCount] = useState<number>(20);
  const [customSessionId, setCustomSessionId] = useState<number>(1001);
  const [customSessionIds, setCustomSessionIds] = useState<string[]>([]);
  const [customSessionTitle, setCustomSessionTitle] = useState<string>('自由组卷冲刺');
  const [browseReturnActive, setBrowseReturnActive] = useState(false);

  // Browse tab state
  const [browseTrack, setBrowseTrack] = useState<string>('all');
  const [browseType, setBrowseType] = useState<'all' | QuestionType>('all');
  const [browseDiff, setBrowseDiff] = useState<'all' | '基础' | '进阶' | '困难'>('all');
  const [browseOnlyWrong, setBrowseOnlyWrong] = useState(false);
  const [browseOnlyBookmarked, setBrowseOnlyBookmarked] = useState(false);
  const [browseQuery, setBrowseQuery] = useState('');
  const [browsePage, setBrowsePage] = useState(1);

  // Exam countdown timer
  const [timerDurationMin, setTimerDurationMin] = useState<number>(60);
  const [timerRemainingSec, setTimerRemainingSec] = useState<number>(60 * 60);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

  const sessionSalt = useMemo(() => getSessionShuffleSalt(), []);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const quizAreaRef = useRef<HTMLDivElement | null>(null);
  const autoSubmitRef = useRef<() => void>(() => undefined);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 2500);
  };

  const qById = useMemo(() => new Map(dataset.questions.map((q) => [q.id, q])), [dataset.questions]);
  const paperById = useMemo(() => new Map(dataset.papers.map((p) => [p.id, p])), [dataset.papers]);

  // Respond to external jump from App (SRS pill / Command Palette / ProofMap)
  useEffect(() => {
    if (!initialJumpNonce) return;
    if (initialTab) setBankTab(initialTab);
    if (initialPaperId !== undefined) setSelectedPaperId(initialPaperId);
    setTypeFilter('all');
    setCurIndex(0);
    setReinforceQueue([]);
    setReinforceAttempts({});
    setLastSubmission(null);
  }, [initialJumpNonce, initialTab, initialPaperId]);

  useEffect(() => {
    if (!jumpQuestionId) return;
    const targetQ = qById.get(jumpQuestionId);
    if (!targetQ) return;
    const pqs = dataset.questions.filter((q) => q.paperId === targetQ.paperId);
    const idx = Math.max(
      0,
      pqs.findIndex((q) => q.id === targetQ.id),
    );
    setBankTab('paper');
    setSelectedPaperId(targetQ.paperId);
    setTypeFilter('all');
    setReinforceQueue([]);
    setReinforceAttempts({});
    setCurIndex(idx);
    setLastSubmission(null);
    onClearJump();
    window.setTimeout(() => {
      quizAreaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }, [jumpQuestionId, qById, dataset.questions, onClearJump]);

  const nowTs = Date.now();

  const wrongQuestions = useMemo(
    () => dataset.questions.filter((q) => isQuestionWrong(q, practice)),
    [dataset.questions, practice],
  );

  const bookmarkedQuestions = useMemo(
    () => dataset.questions.filter((q) => Boolean(practice.bookmarkedKeys[q.id])),
    [dataset.questions, practice.bookmarkedKeys],
  );

  const srsDueQuestions = useMemo(
    () =>
      dataset.questions
        .filter((q) => {
          const due = practice.srsNextDue[q.id];
          return due !== undefined && due <= nowTs;
        })
        .sort((a, b) => (practice.srsNextDue[a.id] ?? 0) - (practice.srsNextDue[b.id] ?? 0)),
    [dataset.questions, practice.srsNextDue, nowTs],
  );

  const paperDoneCounts = useMemo(() => {
    const out: Record<number, number> = {};
    for (const p of dataset.papers) {
      out[p.id] = p.questionIds.filter(
        (id) =>
          Boolean(practice.doneKeys[id]) ||
          Boolean(practice.submittedKeys[id]) ||
          Boolean(practice.selfRatings[id]),
      ).length;
    }
    return out;
  }, [dataset.papers, practice]);

  const isReviewRedoTab = bankTab === 'wrong' || bankTab === 'srs';

  // Active deck info
  const activeDeckInfo = useMemo(() => {
    if (bankTab === 'paper') {
      const p = paperById.get(selectedPaperId) ?? dataset.papers[0];
      return { deckId: p?.id ?? 1, title: p ? `${p.code} · ${p.title}` : '套卷刷题', paper: p };
    }
    if (bankTab === 'custom') {
      return { deckId: customSessionId, title: customSessionTitle, paper: undefined };
    }
    if (bankTab === 'srs') {
      return { deckId: -2, title: '今日 SRS 到期复习队列', paper: undefined };
    }
    if (bankTab === 'wrong') {
      return { deckId: -1, title: '错题本专项消灭', paper: undefined };
    }
    if (bankTab === 'bookmark') {
      return { deckId: -3, title: '收藏夹重点精练', paper: undefined };
    }
    return { deckId: 0, title: '全库检索', paper: undefined };
  }, [bankTab, selectedPaperId, paperById, dataset.papers, customSessionId, customSessionTitle]);

  const currentRound = practice.paperRounds[activeDeckInfo.deckId] ?? 1;

  // Base active questions list
  const activeQuestions = useMemo(() => {
    let base: StudyQuestion[] = [];
    if (bankTab === 'paper') {
      base = dataset.questions.filter((q) => q.paperId === selectedPaperId);
    } else if (bankTab === 'custom') {
      base = customSessionIds
        .map((id) => qById.get(id))
        .filter((x): x is StudyQuestion => Boolean(x));
    } else if (bankTab === 'wrong') {
      const ids = new Set([...wrongQuestions.map((q) => q.id), ...retainedReviewIds]);
      base = dataset.questions.filter((q) => ids.has(q.id));
    } else if (bankTab === 'srs') {
      const ids = new Set([...srsDueQuestions.map((q) => q.id), ...retainedReviewIds]);
      base = dataset.questions.filter((q) => ids.has(q.id));
    } else if (bankTab === 'bookmark') {
      base = bookmarkedQuestions;
    }

    if (typeFilter !== 'all') {
      base = base.filter((q) => q.type === typeFilter);
    }
    return base;
  }, [
    bankTab,
    dataset.questions,
    selectedPaperId,
    customSessionIds,
    qById,
    wrongQuestions,
    srsDueQuestions,
    retainedReviewIds,
    bookmarkedQuestions,
    typeFilter,
  ]);

  // Combined slots = activeQuestions + dynamic reinforcement queue
  const displaySlots = useMemo<DisplaySlot[]>(() => {
    const baseSlots: DisplaySlot[] = activeQuestions.map((q) => ({
      uid: `base-${q.id}`,
      question: q,
      isReinforce: false,
    }));
    const reinfSlots: DisplaySlot[] = reinforceQueue.map((entry) => ({
      uid: entry.uid,
      question: entry.question,
      isReinforce: true,
      reinforceEntry: entry,
    }));
    return [...baseSlots, ...reinfSlots];
  }, [activeQuestions, reinforceQueue]);

  const safeIndex = Math.max(0, Math.min(curIndex, Math.max(0, displaySlots.length - 1)));
  const currentSlot = displaySlots[safeIndex] ?? null;
  const currentQ = currentSlot?.question ?? null;
  const isReinforceSlot = Boolean(currentSlot?.isReinforce);
  const retryLocal = currentSlot && isReinforceSlot ? reinforceAttempts[currentSlot.uid] : undefined;
  const isFreshRedoSlot = Boolean(
    currentQ && !isReinforceSlot && isReviewRedoTab && !tabRedoAnswered[currentQ.id],
  );

  // Shuffled options for current question
  const currentShuffled = useMemo(() => {
    if (!currentQ || currentQ.options.length === 0) return null;
    const retryNonce =
      (retryNonceMap[currentQ.id] ?? 0) +
      (isReviewRedoTab ? reviewRedoNonce + 1 : 0) +
      (isReinforceSlot ? 7 : 0);
    return buildShuffledOptions(
      currentQ.options,
      (o) => o.key,
      (o) => o.text,
      currentQ.id,
      currentRound,
      retryNonce,
      sessionSalt,
      currentQ.type,
      true,
    );
  }, [currentQ, retryNonceMap, isReviewRedoTab, reviewRedoNonce, isReinforceSlot, currentRound, sessionSalt]);

  // Report quiz focus mode to App
  useEffect(() => {
    onQuizFocusChange(bankTab !== 'browse' && displaySlots.length > 0);
  }, [bankTab, displaySlots.length, onQuizFocusChange]);

  // Track resume progress on paper mode
  useEffect(() => {
    if (bankTab === 'paper' && activeDeckInfo.paper) {
      const paperId = activeDeckInfo.paper.id;
      const paperTitle = activeDeckInfo.paper.title;
      const questionIdx = Math.min(safeIndex, Math.max(0, activeQuestions.length - 1));
      if (
        practice.lastResume?.paperId !== paperId ||
        practice.lastResume?.questionIdx !== questionIdx
      ) {
        onChangePractice((prev) => ({
          ...prev,
          lastResume: { paperId, paperTitle, questionIdx, updatedAt: Date.now() },
        }));
      }
    }
  }, [
    bankTab,
    activeDeckInfo.paper,
    safeIndex,
    activeQuestions.length,
    practice.lastResume?.paperId,
    practice.lastResume?.questionIdx,
    onChangePractice,
  ]);

  // Countdown timer tick in exam mode
  useEffect(() => {
    if (quizRuleMode !== 'exam' || !timerRunning) return;
    const id = window.setInterval(() => {
      setTimerRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setTimerRunning(false);
          autoSubmitRef.current();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [quizRuleMode, timerRunning]);

  // Prev / Next paper navigation info
  const paperNavInfo = useMemo(() => {
    const idx = dataset.papers.findIndex((p) => p.id === selectedPaperId);
    const prevPaper = idx > 0 ? dataset.papers[idx - 1] : null;
    const nextPaper = idx >= 0 && idx < dataset.papers.length - 1 ? dataset.papers[idx + 1] : null;
    const paper = dataset.papers[idx] ?? dataset.papers[0];
    const firstAnchor = dataset.questions
      .filter((q) => q.paperId === paper?.id)
      .flatMap((q) => q.provenance)
      .find((a) => a.role === '主报告原文');
    return { prevPaper, nextPaper, paper, firstAnchor };
  }, [dataset.papers, dataset.questions, selectedPaperId]);

  const appendReinforcement = (missedQs: StudyQuestion[]) => {
    if (missedQs.length === 0) return;
    setReinforceQueue((prev) => {
      const next = [...prev];
      const existingRetryCount = new Map<string, number>();
      const existingRelatedIds = new Set<string>();
      for (const e of next) {
        if (e.role === 'retry') {
          existingRetryCount.set(e.question.id, (existingRetryCount.get(e.question.id) ?? 0) + 1);
        } else {
          existingRelatedIds.add(e.question.id);
        }
      }

      for (const mq of missedQs) {
        const rep = (existingRetryCount.get(mq.id) ?? 0) + 1;
        existingRetryCount.set(mq.id, rep);
        next.push({
          uid: `reinf-retry-${mq.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          question: mq,
          role: 'retry',
          tag: mq.moduleTag,
          repeatIndex: rep,
        });

        // Add 1 related same-module question if available
        const related = dataset.questions.find(
          (cand) =>
            cand.id !== mq.id &&
            cand.moduleTag === mq.moduleTag &&
            !existingRelatedIds.has(cand.id) &&
            !activeQuestions.some((aq) => aq.id === cand.id),
        );
        if (related) {
          existingRelatedIds.add(related.id);
          next.push({
            uid: `reinf-rel-${related.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            question: related,
            role: 'related',
            tag: related.moduleTag,
          });
        }
      }
      return next;
    });
  };

  // Option pick handler
  const handlePickOption = (origKey: string) => {
    if (!currentQ || !currentSlot) return;
    const isMulti = currentQ.answerKeys.length > 1;

    if (isReinforceSlot) {
      const cur = reinforceAttempts[currentSlot.uid] ?? { selected: [], submitted: false };
      if (cur.submitted) return;
      const nextSel = isMulti
        ? cur.selected.includes(origKey)
          ? cur.selected.filter((k) => k !== origKey)
          : [...cur.selected, origKey].sort()
        : [origKey];
      const autoGrade = !isMulti;
      const ok = autoGrade ? isExactMatch(nextSel, currentQ.answerKeys) : false;
      setReinforceAttempts((prev) => ({
        ...prev,
        [currentSlot.uid]: { ...cur, selected: nextSel, submitted: autoGrade },
      }));
      if (autoGrade && !ok) {
        appendReinforcement([currentQ]);
        showToast('强化题仍错，已在答题卡末尾再追加 1 遍重刷');
      } else if (autoGrade && ok) {
        showToast('强化巩固答对！');
      }
      return;
    }

    if (!isFreshRedoSlot && practice.submittedKeys[currentQ.id]) return;

    const prevSel = isFreshRedoSlot ? [] : practice.selectedOptions[currentQ.id] ?? [];
    const nextSel = isMulti
      ? prevSel.includes(origKey)
        ? prevSel.filter((k) => k !== origKey)
        : [...prevSel, origKey].sort()
      : [origKey];

    const shouldGradeNow = !isMulti && (quizRuleMode === 'instant' || isReviewRedoTab);
    const isOk = shouldGradeNow ? isExactMatch(nextSel, currentQ.answerKeys) : false;

    if (isReviewRedoTab && shouldGradeNow) {
      setRetainedReviewIds((prev) => (prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]));
      setTabRedoAnswered((prev) => ({ ...prev, [currentQ.id]: true }));
    }

    onChangePractice((prev) => {
      const nextState: PracticeState = {
        ...prev,
        selectedOptions: { ...prev.selectedOptions, [currentQ.id]: nextSel },
      };
      if (shouldGradeNow) {
        const srs = computeNextSrsDue(isOk ? 'correct' : 'wrong', prev.srsStreak[currentQ.id] ?? 0);
        nextState.submittedKeys = { ...prev.submittedKeys, [currentQ.id]: true };
        nextState.doneKeys = { ...prev.doneKeys, [currentQ.id]: true };
        nextState.srsNextDue = { ...prev.srsNextDue, [currentQ.id]: srs.nextDue };
        nextState.srsStreak = { ...prev.srsStreak, [currentQ.id]: srs.nextStreak };
        nextState.attemptHistory = {
          ...prev.attemptHistory,
          [currentQ.id]: [
            { ts: Date.now(), mode: quizRuleMode, selected: nextSel, isCorrect: isOk },
            ...(prev.attemptHistory[currentQ.id] ?? []),
          ],
        };
      }
      return nextState;
    });

    if (shouldGradeNow && !isOk) {
      appendReinforcement([currentQ]);
      showToast('已加入错题本，并在答题卡末尾追加原题重刷与同模块强化');
    } else if (shouldGradeNow && isOk && isReviewRedoTab) {
      showToast('错题重做答对！本题已消灭');
    }
  };

  const handleSubmitMulti = () => {
    if (!currentQ || !currentSlot) return;
    if (isReinforceSlot) {
      const cur = reinforceAttempts[currentSlot.uid];
      if (!cur || cur.selected.length === 0) return;
      const ok = isExactMatch(cur.selected, currentQ.answerKeys);
      setReinforceAttempts((prev) => ({
        ...prev,
        [currentSlot.uid]: { ...cur, submitted: true },
      }));
      if (!ok) {
        appendReinforcement([currentQ]);
        showToast('多选强化仍错，文末已追加 1 遍重刷');
      }
      return;
    }

    const picked = practice.selectedOptions[currentQ.id] ?? [];
    if (picked.length === 0) return;
    const ok = isExactMatch(picked, currentQ.answerKeys);
    if (isReviewRedoTab) {
      setRetainedReviewIds((prev) => (prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]));
      setTabRedoAnswered((prev) => ({ ...prev, [currentQ.id]: true }));
    }
    onChangePractice((prev) => {
      const srs = computeNextSrsDue(ok ? 'correct' : 'wrong', prev.srsStreak[currentQ.id] ?? 0);
      return {
        ...prev,
        submittedKeys: { ...prev.submittedKeys, [currentQ.id]: true },
        doneKeys: { ...prev.doneKeys, [currentQ.id]: true },
        srsNextDue: { ...prev.srsNextDue, [currentQ.id]: srs.nextDue },
        srsStreak: { ...prev.srsStreak, [currentQ.id]: srs.nextStreak },
        attemptHistory: {
          ...prev.attemptHistory,
          [currentQ.id]: [
            { ts: Date.now(), mode: quizRuleMode, selected: picked, isCorrect: ok },
            ...(prev.attemptHistory[currentQ.id] ?? []),
          ],
        },
      };
    });
    if (!ok) {
      appendReinforcement([currentQ]);
      showToast('多选答错，已入错题本并追加强化巩固');
    }
  };

  const handleRateSubjective = (rating: SelfRating) => {
    if (!currentQ || !currentSlot) return;
    if (isReinforceSlot) {
      const cur = reinforceAttempts[currentSlot.uid] ?? { selected: [], submitted: false };
      setReinforceAttempts((prev) => ({
        ...prev,
        [currentSlot.uid]: { ...cur, rating, submitted: true, showAns: true },
      }));
      if (rating === 'missed') {
        appendReinforcement([currentQ]);
      }
      return;
    }

    if (isReviewRedoTab) {
      setRetainedReviewIds((prev) => (prev.includes(currentQ.id) ? prev : [...prev, currentQ.id]));
      setTabRedoAnswered((prev) => ({ ...prev, [currentQ.id]: true }));
    }
    setShowAnswerMap((m) => ({ ...m, [currentQ.id]: true }));
    onChangePractice((prev) => {
      const outcome = rating === 'mastered' ? 'correct' : rating === 'fuzzy' ? 'fuzzy' : 'wrong';
      const srs = computeNextSrsDue(outcome, prev.srsStreak[currentQ.id] ?? 0);
      return {
        ...prev,
        selfRatings: { ...prev.selfRatings, [currentQ.id]: rating },
        doneKeys: { ...prev.doneKeys, [currentQ.id]: true },
        srsNextDue: { ...prev.srsNextDue, [currentQ.id]: srs.nextDue },
        srsStreak: { ...prev.srsStreak, [currentQ.id]: srs.nextStreak },
        attemptHistory: {
          ...prev.attemptHistory,
          [currentQ.id]: [
            { ts: Date.now(), mode: quizRuleMode, selfRating: rating },
            ...(prev.attemptHistory[currentQ.id] ?? []),
          ],
        },
      };
    });
    if (rating === 'missed') {
      appendReinforcement([currentQ]);
      showToast('已标记不会并加入错题本与文末强化');
    } else if (rating === 'mastered' && isReviewRedoTab) {
      showToast('推导题已标记掌握！');
    }
  };

  const handleResetCurrentQuestion = () => {
    if (!currentQ || !currentSlot) return;
    if (isReinforceSlot) {
      setReinforceAttempts((prev) => {
        const next = { ...prev };
        delete next[currentSlot.uid];
        return next;
      });
      setRetryNonceMap((prev) => ({ ...prev, [currentQ.id]: (prev[currentQ.id] ?? 0) + 1 }));
      showToast('已重置本道强化题并重新乱序选项');
      return;
    }

    onChangePractice((prev) => {
      const nextSub = { ...prev.submittedKeys };
      const nextSel = { ...prev.selectedOptions };
      const nextRate = { ...prev.selfRatings };
      delete nextSub[currentQ.id];
      delete nextSel[currentQ.id];
      delete nextRate[currentQ.id];
      return {
        ...prev,
        submittedKeys: nextSub,
        selectedOptions: nextSel,
        selfRatings: nextRate,
      };
    });
    if (isReviewRedoTab) {
      setTabRedoAnswered((prev) => {
        const next = { ...prev };
        delete next[currentQ.id];
        return next;
      });
    }
    setRetryNonceMap((prev) => ({ ...prev, [currentQ.id]: (prev[currentQ.id] ?? 0) + 1 }));
    setShowAnswerMap((m) => ({ ...m, [currentQ.id]: false }));
    showToast('已重置本题并重新乱序选项，请重新作答');
  };

  // Keyboard navigation: Left/Right + A-D / 1-4
  useEffect(() => {
    if (bankTab === 'browse' || !currentQ || !currentSlot) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurIndex((i) => Math.min(displaySlots.length - 1, i + 1));
        return;
      }

      if (isMcq(currentQ) && currentShuffled) {
        const lockedNow = isReinforceSlot
          ? Boolean(retryLocal?.submitted)
          : isFreshRedoSlot
            ? false
            : Boolean(practice.submittedKeys[currentQ.id]);
        if (lockedNow) return;
        const upper = e.key.toUpperCase();
        const numMap: Record<string, number> = { '1': 0, '2': 1, '3': 2, '4': 3 };
        let origKey: string | null = null;
        if (upper in { A: 1, B: 1, C: 1, D: 1 }) {
          if (currentShuffled.displayToOrig[upper]) origKey = currentShuffled.displayToOrig[upper];
        } else if (e.key in numMap) {
          const entry = currentShuffled.entries[numMap[e.key]];
          if (entry) origKey = entry.originalKey;
        }
        if (origKey) {
          e.preventDefault();
          handlePickOption(origKey);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bankTab,
    currentQ,
    currentSlot,
    currentShuffled,
    isReinforceSlot,
    isFreshRedoSlot,
    retryLocal,
    practice.submittedKeys,
    displaySlots.length,
    quizRuleMode,
    currentRound,
  ]);

  // Dashboard & live sheet stats
  const dashboardStats = useMemo(() => {
    const subs = practice.paperSubmissions;
    const totalRounds = subs.length;
    const avgAcc =
      totalRounds > 0
        ? Math.round(subs.reduce((sum, s) => sum + s.accuracyPct, 0) / totalRounds)
        : null;
    const bestAcc = totalRounds > 0 ? Math.max(...subs.map((s) => s.accuracyPct)) : null;
    const latestAcc = totalRounds > 0 ? subs[subs.length - 1].accuracyPct : null;

    let totalAttemptedUnique = 0;
    for (const q of dataset.questions) {
      if (
        practice.doneKeys[q.id] ||
        practice.submittedKeys[q.id] ||
        practice.selfRatings[q.id] ||
        (practice.attemptHistory[q.id]?.length ?? 0) > 0
      ) {
        totalAttemptedUnique += 1;
      }
    }

    let deckObjTotal = 0;
    let deckObjDone = 0;
    let deckObjCorrect = 0;
    let deckObjWrong = 0;
    let deckObjPending = 0;
    let deckSubjTotal = 0;
    let deckSubjDone = 0;
    let deckSubjMastered = 0;
    let deckSubjFuzzy = 0;
    let deckSubjMissed = 0;
    let deckSubjUnrated = 0;

    for (const q of activeQuestions) {
      const isFresh = isReviewRedoTab && !tabRedoAnswered[q.id];
      if (isMcq(q)) {
        deckObjTotal += 1;
        if (!isFresh) {
          const g = getGradeResult(q, practice);
          const picked = (practice.selectedOptions[q.id]?.length ?? 0) > 0;
          if (g === 'correct') {
            deckObjDone += 1;
            deckObjCorrect += 1;
          } else if (g === 'wrong') {
            deckObjDone += 1;
            deckObjWrong += 1;
          } else if (picked) {
            deckObjPending += 1;
          }
        }
      } else {
        deckSubjTotal += 1;
        if (!isFresh) {
          const r = practice.selfRatings[q.id];
          const hasDraft = (practice.selfDrafts[q.id]?.trim().length ?? 0) > 0;
          const markedDone =
            Boolean(r) || Boolean(practice.doneKeys[q.id]) || hasDraft || Boolean(showAnswerMap[q.id]);
          if (markedDone) deckSubjDone += 1;
          if (r === 'mastered') deckSubjMastered += 1;
          else if (r === 'fuzzy') deckSubjFuzzy += 1;
          else if (r === 'missed') deckSubjMissed += 1;
          else if (markedDone) deckSubjUnrated += 1;
        }
      }
    }

    const deckGradedCorrect = deckObjCorrect + deckSubjMastered;
    const deckGradedWrong = deckObjWrong + deckSubjMissed;
    const deckGradedFuzzy = deckSubjFuzzy;
    const deckGradedTotal = deckGradedCorrect + deckGradedWrong + deckGradedFuzzy;
    const deckLiveAccPct =
      deckGradedTotal > 0 ? Math.round((deckGradedCorrect / deckGradedTotal) * 100) : null;
    const deckTotalDone = deckObjDone + deckObjPending + deckSubjDone;

    return {
      totalRounds,
      avgAcc,
      bestAcc,
      latestAcc,
      totalAttemptedUnique,
      deckObjTotal,
      deckObjDone,
      deckObjCorrect,
      deckObjWrong,
      deckObjPending,
      deckGradedCorrect,
      deckGradedWrong,
      deckGradedFuzzy,
      deckLiveAccPct,
      deckSubjTotal,
      deckSubjDone,
      deckSubjMastered,
      deckSubjFuzzy,
      deckSubjMissed,
      deckSubjUnrated,
      deckTotalDone,
    };
  }, [dataset.questions, practice, activeQuestions, showAnswerMap, isReviewRedoTab, tabRedoAnswered]);

  // Weak-spot stats by type and track
  const weakSpotStats = useMemo(() => {
    type Bucket = {
      key: string;
      label: string;
      total: number;
      attempted: number;
      correct: number;
      wrong: number;
      accPct: number | null;
      questionIds: string[];
      wrongIds: string[];
    };
    const typeMap = new Map<string, Bucket>();
    const trackMap = new Map<string, Bucket>();
    const getBucket = (m: Map<string, Bucket>, k: string, label: string) => {
      let b = m.get(k);
      if (!b) {
        b = { key: k, label, total: 0, attempted: 0, correct: 0, wrong: 0, accPct: null, questionIds: [], wrongIds: [] };
        m.set(k, b);
      }
      return b;
    };

    for (const q of dataset.questions) {
      const p = paperById.get(q.paperId);
      const trackLabel = p?.track ?? q.moduleTag;
      const tb = getBucket(typeMap, q.type, q.type);
      const tr = getBucket(trackMap, trackLabel, trackLabel);
      const g = getGradeResult(q, practice);
      const r = practice.selfRatings[q.id];
      const ok = g === 'correct' || r === 'mastered';
      const err = g === 'wrong' || r === 'missed' || r === 'fuzzy';
      for (const b of [tb, tr]) {
        b.total += 1;
        b.questionIds.push(q.id);
        if (ok) {
          b.attempted += 1;
          b.correct += 1;
        } else if (err) {
          b.attempted += 1;
          b.wrong += 1;
          b.wrongIds.push(q.id);
        }
      }
    }

    const finalize = (m: Map<string, Bucket>) =>
      Array.from(m.values())
        .map((b) => ({
          ...b,
          accPct: b.attempted > 0 ? Math.round((b.correct / b.attempted) * 100) : null,
        }))
        .sort((a, b) => {
          if (a.accPct !== null && b.accPct !== null) return a.accPct - b.accPct;
          if (a.accPct !== null) return -1;
          if (b.accPct !== null) return 1;
          return b.total - a.total;
        });

    return { byType: finalize(typeMap), byTrack: finalize(trackMap) };
  }, [dataset.questions, paperById, practice]);

  const deckWrongQuestions = useMemo(
    () => activeQuestions.filter((q) => isQuestionWrong(q, practice)),
    [activeQuestions, practice],
  );

  // Actions: submit round, start new round, drill wrong, custom quiz, export/import
  const handleStartNewRound = (deckId: number, ids: string[]) => {
    const idSet = new Set(ids);
    onChangePractice((prev) => {
      const prune = <T,>(rec: Record<string, T>) => {
        const next: Record<string, T> = {};
        for (const [k, v] of Object.entries(rec)) {
          if (!idSet.has(k)) next[k] = v;
        }
        return next;
      };
      return {
        ...prev,
        selectedOptions: prune(prev.selectedOptions),
        submittedKeys: prune(prev.submittedKeys),
        selfRatings: prune(prev.selfRatings),
        paperRounds: { ...prev.paperRounds, [deckId]: (prev.paperRounds[deckId] ?? 1) + 1 },
      };
    });
    setReinforceQueue([]);
    setReinforceAttempts({});
    setLastSubmission(null);
    setShowAnswerMap({});
    setCurIndex(0);
    showToast(`已开启第 ${currentRound + 1} 轮重刷，选项已重新乱序`);
  };

  const handleDrillIds = (ids: string[], label: string, fromBrowse = false) => {
    const picked = ids.map((id) => qById.get(id)).filter((x): x is StudyQuestion => Boolean(x));
    if (picked.length === 0) return;
    const nextSid = customSessionId + 1;
    setCustomSessionId(nextSid);
    setCustomSessionIds(picked.map((q) => q.id));
    setCustomSessionTitle(label);
    setTypeFilter('all');
    setBrowseReturnActive(fromBrowse);
    setReinforceQueue([]);
    setReinforceAttempts({});
    setBankTab('custom');
    setCurIndex(0);
    setLastSubmission(null);
    setShowAnswerMap({});
    window.setTimeout(() => {
      quizAreaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleGenerateCustomQuiz = () => {
    const trackSet = new Set(customTracks);
    let pool = dataset.questions.filter((q) => {
      const tr = paperById.get(q.paperId)?.track ?? '';
      return trackSet.has(tr);
    });
    if (customOnlyObj) pool = pool.filter((q) => isMcq(q));
    if (customShuffle) pool = shuffleArray(pool);
    const picked = customCount > 0 ? pool.slice(0, customCount) : pool;
    if (picked.length === 0) {
      showToast('当前筛选条件下没有可抽取的题目');
      return;
    }
    const label = `自由组卷冲刺（${picked.length} 题）`;
    handleDrillIds(picked.map((q) => q.id), label, false);
    showToast(`已生成 ${picked.length} 题冲刺卷`);
  };

  const handleSubmitRoundNow = () => {
    if (activeQuestions.length === 0) return;
    const elapsed =
      quizRuleMode === 'exam' ? Math.max(1, timerDurationMin * 60 - timerRemainingSec) : null;
    setTimerRunning(false);

    let objCorrect = 0;
    let objTotal = 0;
    let openMastered = 0;
    let openRated = 0;
    const wrongIds: string[] = [];
    const missedQs: StudyQuestion[] = [];

    onChangePractice((prev) => {
      const nextSub = { ...prev.submittedKeys };
      const nextDone = { ...prev.doneKeys };
      const nextDue = { ...prev.srsNextDue };
      const nextStreak = { ...prev.srsStreak };

      for (const q of activeQuestions) {
        if (isMcq(q)) {
          objTotal += 1;
          const sel = prev.selectedOptions[q.id] ?? [];
          nextSub[q.id] = true;
          if (sel.length > 0) nextDone[q.id] = true;
          const ok = isExactMatch(sel, q.answerKeys);
          if (ok) {
            objCorrect += 1;
          } else {
            wrongIds.push(q.id);
            if (sel.length > 0) missedQs.push(q);
          }
          const srs = computeNextSrsDue(ok ? 'correct' : 'wrong', prev.srsStreak[q.id] ?? 0);
          nextDue[q.id] = srs.nextDue;
          nextStreak[q.id] = srs.nextStreak;
        } else {
          const rt = prev.selfRatings[q.id];
          if (rt) {
            openRated += 1;
            if (rt === 'mastered') openMastered += 1;
            else {
              wrongIds.push(q.id);
              if (rt === 'missed') missedQs.push(q);
            }
          }
        }
      }

      const denom = objTotal + openRated;
      const num = objCorrect + openMastered;
      const acc = denom > 0 ? Math.round((num / denom) * 100) : 0;

      const record: PaperSubmission = {
        id: `sub-${Date.now()}`,
        paperId: activeDeckInfo.deckId,
        paperTitle: activeDeckInfo.title,
        round: currentRound,
        ts: Date.now(),
        objectiveCorrect: objCorrect,
        objectiveTotal: objTotal,
        openMastered,
        openRated,
        accuracyPct: acc,
        wrongQuestionIds: wrongIds,
      };
      setLastSubmission(record);
      setLastSubmissionElapsedSec(elapsed);
      return {
        ...prev,
        submittedKeys: nextSub,
        doneKeys: nextDone,
        srsNextDue: nextDue,
        srsStreak: nextStreak,
        paperSubmissions: [...prev.paperSubmissions, record],
      };
    });

    const rev: Record<string, boolean> = {};
    activeQuestions.forEach((q) => {
      rev[q.id] = true;
    });
    setShowAnswerMap((prev) => ({ ...prev, ...rev }));
    if (missedQs.length > 0 && !isReviewRedoTab) {
      appendReinforcement(missedQs);
    }
    showToast(`已结算第 ${currentRound} 轮并记入正确率曲线`);
  };
  autoSubmitRef.current = handleSubmitRoundNow;

  const handleExportWrongBook = () => {
    if (wrongQuestions.length === 0) {
      showToast('错题本目前为空');
      return;
    }
    const lines = [
      `# 光学衍射证明刷题错题本（${new Date().toISOString().slice(0, 10)}）`,
      '',
      `共 ${wrongQuestions.length} 道错题。`,
      '',
    ];
    for (const q of wrongQuestions) {
      lines.push(`## ${q.id} · ${q.title}`);
      lines.push(`- 题型：${q.type} · 模块：${q.moduleTag} · 节点：${q.proofNode}`);
      lines.push('');
      lines.push(q.stemMarkdown);
      lines.push('');
      if (q.options.length > 0) {
        for (const o of q.options) lines.push(`- **${o.key}.** ${o.text}`);
        lines.push('');
      }
      lines.push('**标准解答：**');
      lines.push(q.answerMarkdown);
      lines.push('');
      lines.push('---');
      lines.push('');
    }
    downloadTextFile(`optics-wrong-book-${new Date().toISOString().slice(0, 10)}.md`, lines.join('\n'));
    showToast(`已导出错题本 Markdown（共 ${wrongQuestions.length} 题）`);
  };

  const handleExportBackup = () => {
    downloadTextFile(
      `optics-study-progress-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(practice, null, 2),
    );
    showToast('已导出本地刷题进度备份 JSON');
  };

  const handleImportBackup: React.ChangeEventHandler<HTMLInputElement> = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Partial<PracticeState>;
        onChangePractice((prev) => ({ ...prev, ...parsed }));
        showToast('已导入学习进度备份');
      } catch {
        showToast('备份文件格式无法解析');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCopyTutorPrompt = async () => {
    if (!currentQ) return;
    const opts = currentQ.options.map((o) => `${o.key}. ${o.text}`).join('\n');
    const provs = currentQ.provenance
      .map((p) => `- [${p.role}] ${p.docTitle} p.${p.page}: ${p.whyRelevant}`)
      .join('\n');
    const prompt = [
      `请作为光学与数学物理助教，帮我深度拆解以下题目：`,
      `【题号与定位】${currentQ.id} · ${currentQ.moduleTag} · ${currentQ.proofNode}`,
      `【标题】${currentQ.title}`,
      `【题干】\n${currentQ.stemMarkdown}`,
      opts ? `【选项】\n${opts}` : '',
      `【参考解答】\n${currentQ.answerMarkdown}`,
      provs ? `【原书与文献溯源】\n${provs}` : '',
      `请逐步解释核心物理图像、每一步数学变形的依据，以及常见误区。`,
    ]
      .filter(Boolean)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(prompt);
      showToast('已复制精讲提问词，可直接粘贴深挖本题');
    } catch {
      showToast('复制失败，请检查剪贴板权限');
    }
  };

  const openProvenance = (anchor: ProvenanceAnchor, initialMode: 'clip' | 'full') => {
    onOpenDrawer({
      docId: anchor.docId,
      page: anchor.page,
      y0: anchor.y0,
      y1: anchor.y1,
      initialMode,
      role: anchor.role,
      whyRelevant: anchor.whyRelevant,
      quote: anchor.quote,
    });
  };

  // Browse list
  const browseList = useMemo(() => {
    const kw = browseQuery.trim().toLowerCase();
    return dataset.questions.filter((q) => {
      const tr = paperById.get(q.paperId)?.track ?? '';
      if (browseTrack !== 'all' && tr !== browseTrack) return false;
      if (browseType !== 'all' && q.type !== browseType) return false;
      if (browseDiff !== 'all' && q.difficulty !== browseDiff) return false;
      if (browseOnlyWrong && !isQuestionWrong(q, practice)) return false;
      if (browseOnlyBookmarked && !practice.bookmarkedKeys[q.id]) return false;
      if (!kw) return true;
      return (
        q.id.toLowerCase().includes(kw) ||
        q.title.toLowerCase().includes(kw) ||
        q.stemMarkdown.toLowerCase().includes(kw) ||
        q.answerMarkdown.toLowerCase().includes(kw) ||
        q.moduleTag.toLowerCase().includes(kw) ||
        q.proofNode.toLowerCase().includes(kw) ||
        q.provenance.some((p) => p.docTitle.toLowerCase().includes(kw))
      );
    });
  }, [
    dataset.questions,
    paperById,
    browseTrack,
    browseType,
    browseDiff,
    browseOnlyWrong,
    browseOnlyBookmarked,
    browseQuery,
    practice,
  ]);

  // Shared Answer Sheet renderer (used in Desktop Right Rail AND Mobile Bottom Sheet)
  const renderAnswerSheet = (onSelectCell?: () => void) => {
    const totalPct =
      activeQuestions.length > 0
        ? Math.round((dashboardStats.deckTotalDone / activeQuestions.length) * 100)
        : 0;

    return (
      <div className="sheet-card">
        <div className="sheet-card__head">
          <div>
            <strong>答题卡</strong>
            <span className="sheet-card__sub num">
              {activeQuestions.length} 题
              {reinforceQueue.length > 0 ? ` + ${reinforceQueue.length} 强化` : ''} · 第 {currentRound} 轮
            </span>
          </div>
          {activeQuestions.length > 0 && (
            <span className="badge badge--accent num">
              已做 {dashboardStats.deckTotalDone}/{activeQuestions.length}
            </span>
          )}
        </div>

        {activeQuestions.length > 0 && (
          <div className="sheet-live-acc num" aria-label="本卷实时正确率">
            <span className="sheet-live-acc__ok">对 {dashboardStats.deckGradedCorrect} 题</span>
            <span className="sheet-live-acc__sep">·</span>
            <span className="sheet-live-acc__err">错 {dashboardStats.deckGradedWrong} 题</span>
            {dashboardStats.deckGradedFuzzy > 0 && (
              <>
                <span className="sheet-live-acc__sep">·</span>
                <span className="sheet-live-acc__fuzzy">模糊 {dashboardStats.deckGradedFuzzy}</span>
              </>
            )}
            <strong
              className={
                dashboardStats.deckLiveAccPct === null
                  ? 'sheet-live-acc__pct'
                  : dashboardStats.deckLiveAccPct >= 80
                    ? 'sheet-live-acc__pct sheet-live-acc__pct--good'
                    : dashboardStats.deckLiveAccPct >= 60
                      ? 'sheet-live-acc__pct sheet-live-acc__pct--mid'
                      : 'sheet-live-acc__pct sheet-live-acc__pct--bad'
              }
            >
              实时 {dashboardStats.deckLiveAccPct !== null ? `${dashboardStats.deckLiveAccPct}%` : '—'}
            </strong>
          </div>
        )}

        {activeQuestions.length > 0 && (
          <div className="sheet-progress">
            <div className="mini-progress mini-progress--md">
              <span className="mini-progress__fill" style={{ width: `${totalPct}%` }} />
            </div>
            {(dashboardStats.deckSubjTotal > 0 || dashboardStats.deckObjPending > 0) && (
              <div className="sheet-progress__meta num">
                {dashboardStats.deckObjTotal > 0 && (
                  <span>
                    客观 {dashboardStats.deckObjDone + dashboardStats.deckObjPending}/
                    {dashboardStats.deckObjTotal}
                  </span>
                )}
                {dashboardStats.deckSubjTotal > 0 && (
                  <span>
                    推导 {dashboardStats.deckSubjDone}/{dashboardStats.deckSubjTotal}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        <div className="sheet-grid">
          {activeQuestions.map((q, idx) => {
            const obj = isMcq(q);
            const isFresh = isReviewRedoTab && !tabRedoAnswered[q.id];
            const grade = isFresh ? 'ungraded' : getGradeResult(q, practice);
            const picked = isFresh ? false : (practice.selectedOptions[q.id]?.length ?? 0) > 0;
            const rating = isFresh ? undefined : practice.selfRatings[q.id];
            const hasDraft = (practice.selfDrafts[q.id]?.trim().length ?? 0) > 0;
            const subjDoneRaw =
              !obj &&
              !isFresh &&
              (Boolean(practice.doneKeys[q.id]) || hasDraft || Boolean(showAnswerMap[q.id]));

            const isOk = grade === 'correct' || rating === 'mastered';
            const isWrong = grade === 'wrong' || rating === 'missed';
            const isFuzzy = !isOk && !isWrong && rating === 'fuzzy';
            const isSubjDone = !isOk && !isWrong && !isFuzzy && subjDoneRaw;
            const isPending = !isOk && !isWrong && !isFuzzy && !isSubjDone && picked;
            const isCurrent = idx === safeIndex;

            let cls = 'sheet-cell num';
            if (isCurrent) cls += ' sheet-cell--active';
            if (isOk) cls += ' sheet-cell--ok';
            else if (isWrong) cls += ' sheet-cell--wrong';
            else if (isFuzzy) cls += ' sheet-cell--fuzzy';
            else if (isSubjDone) cls += ' sheet-cell--done';
            else if (isPending) cls += ' sheet-cell--picked';

            return (
              <button
                key={`${q.id}-${idx}`}
                type="button"
                className={cls}
                onClick={() => {
                  setCurIndex(idx);
                  onSelectCell?.();
                }}
                aria-label={`第 ${idx + 1} 题（${q.type}）`}
                title={`${q.id} · ${q.title}`}
              >
                <span className="sheet-cell__num">{idx + 1}</span>
                {isOk && <Check size={10} className="sheet-cell__mark" aria-hidden="true" />}
                {isWrong && <X size={10} className="sheet-cell__mark" aria-hidden="true" />}
                {isFuzzy && (
                  <span className="sheet-cell__glyph" aria-hidden="true">
                    ~
                  </span>
                )}
                {isSubjDone && (
                  <span className="sheet-cell__glyph sheet-cell__glyph--done" aria-hidden="true">
                    ✎
                  </span>
                )}
                {isPending && <span className="sheet-cell__dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        {/* Dynamic Wrong-Question Reinforcement Queue */}
        {reinforceQueue.length > 0 && (() => {
          const retryTotal = reinforceQueue.filter((e) => e.role === 'retry').length;
          const relTotal = reinforceQueue.length - retryTotal;
          let relCounter = 0;
          return (
            <div className="sheet-reinforce-block" aria-label="错题强化追加题号">
              <div className="sheet-reinforce-block__head">
                <span className="sheet-reinforce-block__title num">
                  <Zap size={12} aria-hidden="true" />
                  错题强化追加（重 {retryTotal} · 关 {relTotal}）
                </span>
                <button
                  type="button"
                  className="btn btn--ghost btn--xs"
                  onClick={() => {
                    setReinforceQueue([]);
                    setReinforceAttempts({});
                    if (safeIndex >= activeQuestions.length) {
                      setCurIndex(Math.max(0, activeQuestions.length - 1));
                    }
                    showToast('已清空本轮错题强化追加队列');
                  }}
                >
                  清空
                </button>
              </div>
              <div className="sheet-grid sheet-grid--unbounded">
                {reinforceQueue.map((entry, rIdx) => {
                  const slotIndex = activeQuestions.length + rIdx;
                  const q = entry.question;
                  const st = reinforceAttempts[entry.uid];
                  let isOk = false;
                  let isWrong = false;
                  let isFuzzy = false;
                  if (st?.submitted) {
                    if (isMcq(q)) {
                      isOk = isExactMatch(st.selected, q.answerKeys);
                      isWrong = !isOk;
                    } else if (st.rating === 'mastered') isOk = true;
                    else if (st.rating === 'missed') isWrong = true;
                    else if (st.rating === 'fuzzy') isFuzzy = true;
                  }
                  const isRetry = entry.role === 'retry';
                  if (!isRetry) relCounter += 1;
                  const badgeLabel = isRetry
                    ? entry.repeatIndex
                      ? `重${entry.repeatIndex}`
                      : '重'
                    : `关${relCounter}`;

                  let cls = `sheet-cell sheet-cell--reinforce ${
                    isRetry ? 'sheet-cell--reinf-retry' : 'sheet-cell--reinf-rel'
                  } num`;
                  if (slotIndex === safeIndex) cls += ' sheet-cell--active';
                  if (isOk) cls += ' sheet-cell--ok';
                  else if (isWrong) cls += ' sheet-cell--wrong';
                  else if (isFuzzy) cls += ' sheet-cell--fuzzy';

                  return (
                    <button
                      key={entry.uid}
                      type="button"
                      className={cls}
                      onClick={() => {
                        setCurIndex(slotIndex);
                        onSelectCell?.();
                      }}
                      title={`${badgeLabel} · ${q.id} · ${q.title}`}
                    >
                      <span className="sheet-cell__num">{badgeLabel}</span>
                      {isOk && <Check size={10} className="sheet-cell__mark" aria-hidden="true" />}
                      {isWrong && <X size={10} className="sheet-cell__mark" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        <div className="sheet-legend" aria-label="答题卡状态图例">
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--ok">✓</span>正确/掌握
          </span>
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--wrong">✕</span>错误/不会
          </span>
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--fuzzy">~</span>模糊
          </span>
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--done">✎</span>已作答
          </span>
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--picked">•</span>待交
          </span>
          <span className="sheet-legend__item">
            <span className="sheet-legend__dot sheet-legend__dot--cur" />当前
          </span>
        </div>

        <div className="sheet-actions">
          <button
            type="button"
            className="btn btn--primary btn--full"
            onClick={() => {
              handleSubmitRoundNow();
              onSelectCell?.();
            }}
          >
            <Send size={15} aria-hidden="true" />
            <span>{quizRuleMode === 'exam' ? '整卷交卷并计分' : '结算并记入历次正确率'}</span>
          </button>

          {!isReviewRedoTab && deckWrongQuestions.length > 0 && (
            <button
              type="button"
              className="btn btn--accent-outline btn--full"
              onClick={() => {
                handleDrillIds(
                  deckWrongQuestions.map((q) => q.id),
                  `错题重做 · ${activeDeckInfo.title}（${deckWrongQuestions.length} 题）`,
                );
                onSelectCell?.();
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>重做本卷错题（{deckWrongQuestions.length} 题）</span>
            </button>
          )}

          {isReviewRedoTab ? (
            <button
              type="button"
              className="btn btn--secondary btn--full"
              onClick={() => {
                setTabRedoAnswered({});
                setRetainedReviewIds([]);
                setShowAnswerMap({});
                setReviewRedoNonce((n) => n + 1);
                setReinforceQueue([]);
                setReinforceAttempts({});
                setCurIndex(0);
                onSelectCell?.();
                showToast('已重置本页错题重做队列并重新乱序选项');
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>重刷本页全部错题（重新乱序）</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--secondary btn--full"
              onClick={() => {
                handleStartNewRound(
                  activeDeckInfo.deckId,
                  activeQuestions.map((q) => q.id),
                );
                onSelectCell?.();
              }}
            >
              <Play size={14} aria-hidden="true" />
              <span>开第 {currentRound + 1} 轮重刷</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mock-page">
      <ToastNotice message={toastMsg} />

      {/* Page Header (matching DS Exam Studio) */}
      <header className="page-header">
        <div className="page-header__main">
          <h1>在线刷题</h1>
          <p className="page-header__sub">
            {dataset.summary.totalPapers} 套专题卷共 {dataset.summary.totalQuestions} 题（客观{' '}
            {(dataset.summary.typeCounts['单选题'] ?? 0) + (dataset.summary.typeCounts['多选题'] ?? 0)}{' '}
            题 · 推导与诊断{' '}
            {(dataset.summary.typeCounts['推导步题'] ?? 0) +
              (dataset.summary.typeCounts['实验诊断题'] ?? 0)}{' '}
            题 · {dataset.summary.totalProvenanceLinks} 处原书切片溯源），支持单题翻页、答题卡与多轮乱序重刷。
          </p>
        </div>
        <div className="page-header__meta">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => setShowDashboard((v) => !v)}
          >
            <TrendingUp size={14} aria-hidden="true" />
            <span>{showDashboard ? '收起曲线' : `正确率曲线（${dashboardStats.totalRounds}）`}</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={handleExportWrongBook}
            title="将错题本导出为 Markdown 文件"
          >
            <FileDown size={14} aria-hidden="true" />
            <span>导出错题 (.md)</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={handleExportBackup}
            title="导出本地刷题进度与草稿记录"
          >
            <Download size={14} aria-hidden="true" />
            <span>导出进度</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => importInputRef.current?.click()}
            title="导入之前导出的 JSON 进度备份"
          >
            <Upload size={14} aria-hidden="true" />
            <span>导入备份</span>
          </button>
          <UsageTipPopover summary="支持即时判分与整卷模考双模式；键盘 A–D 或 1–4 可快速作答，← / → 切换上一题与下一题。右侧答题卡或手机端底部答题卡可随时跳转任意题号并查看实时正确率，每题下方均附原书精准切片按钮。" />
          <input
            ref={importInputRef}
            type="file"
            accept="application/json"
            className="visually-hidden"
            onChange={handleImportBackup}
          />
        </div>
      </header>

      {/* Slim Stats Bar OR Expanded 5-KPI + Trend Chart + Weak-Spot Analysis */}
      {dashboardStats.totalRounds === 0 && !showDashboard ? (
        <div className="slim-stats-bar" aria-label="刷题进度摘要">
          <div className="slim-stats-bar__info num">
            <TrendingUp size={15} aria-hidden="true" />
            <span>
              已刷覆盖 <strong>{dashboardStats.totalAttemptedUnique}</strong> /{' '}
              <strong>{dataset.summary.totalQuestions}</strong> 题 · 错题本{' '}
              <strong>{wrongQuestions.length}</strong> 题
              {srsDueQuestions.length > 0 ? ` · 今日待复习 ${srsDueQuestions.length} 题` : ''}
            </span>
          </div>
          <div className="btn-group">
            {practice.lastResume &&
              (practice.lastResume.paperId !== selectedPaperId || bankTab !== 'paper') && (
                <button
                  type="button"
                  className="btn btn--secondary btn--xs"
                  onClick={() => {
                    setBankTab('paper');
                    setSelectedPaperId(practice.lastResume!.paperId);
                    setCurIndex(practice.lastResume!.questionIdx);
                  }}
                >
                  继续上次（PAPER {String(practice.lastResume.paperId).padStart(2, '0')}）
                </button>
              )}
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              onClick={() => setShowDashboard(true)}
            >
              展开统计与走势图
            </button>
          </div>
        </div>
      ) : (
        <section className="dashboard-panel" aria-label="刷题统计与正确率走势">
          <div className="kpi-grid kpi-grid--5">
            <div className="kpi-tile">
              <span className="kpi-tile__icon kpi-tile__icon--info" aria-hidden="true">
                <ClipboardCheck size={18} />
              </span>
              <div className="kpi-tile__body">
                <span className="kpi-tile__val num">
                  {dashboardStats.totalAttemptedUnique} / {dataset.summary.totalQuestions}
                </span>
                <span className="kpi-tile__label">已刷总覆盖</span>
              </div>
            </div>
            <div className="kpi-tile">
              <span className="kpi-tile__icon kpi-tile__icon--accent" aria-hidden="true">
                <Layers size={18} />
              </span>
              <div className="kpi-tile__body">
                <span className="kpi-tile__val num">{dashboardStats.totalRounds}</span>
                <span className="kpi-tile__label">已交卷轮次</span>
              </div>
            </div>
            <div className="kpi-tile">
              <span className="kpi-tile__icon kpi-tile__icon--success" aria-hidden="true">
                <CheckCircle2 size={18} />
              </span>
              <div className="kpi-tile__body">
                <span className="kpi-tile__val num">
                  {dashboardStats.latestAcc !== null ? `${dashboardStats.latestAcc}%` : '—'}
                </span>
                <span className="kpi-tile__label">最近一次正确率</span>
              </div>
            </div>
            <div className="kpi-tile">
              <span className="kpi-tile__icon kpi-tile__icon--info" aria-hidden="true">
                <TrendingUp size={18} />
              </span>
              <div className="kpi-tile__body">
                <span className="kpi-tile__val num">
                  {dashboardStats.avgAcc !== null
                    ? `${dashboardStats.avgAcc}% / ${dashboardStats.bestAcc}%`
                    : '—'}
                </span>
                <span className="kpi-tile__label">历史平均 / 最高</span>
              </div>
            </div>
            <div className="kpi-tile">
              <span className="kpi-tile__icon kpi-tile__icon--warn" aria-hidden="true">
                <AlertTriangle size={18} />
              </span>
              <div className="kpi-tile__body">
                <span className="kpi-tile__val num">{wrongQuestions.length}</span>
                <span className="kpi-tile__label">当前错题待消灭</span>
              </div>
            </div>
          </div>

          {showDashboard && (
            <div className="dashboard-panel__chart">
              <AccuracyTrendChart
                submissions={practice.paperSubmissions}
                onStartFirstRound={() => {
                  setBankTab('paper');
                  quizAreaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              />

              <div className="weak-analysis-grid" aria-label="题型与专题方向弱项分析">
                <div className="weak-panel">
                  <div className="weak-panel__head">
                    <strong>按题型正确率分析</strong>
                    <span className="weak-panel__hint">优先专练薄弱题型</span>
                  </div>
                  <div className="weak-panel__list">
                    {weakSpotStats.byType.map((row) => (
                      <div key={row.key} className="weak-row">
                        <div className="weak-row__main">
                          <span className="weak-row__label">{row.label}</span>
                          <span className="weak-row__meta num">
                            {row.attempted > 0
                              ? `对 ${row.correct}/${row.attempted}（${row.accPct}%）· 共 ${row.total} 题`
                              : `未作答 · 共 ${row.total} 题`}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() => {
                            const rest = shuffleArray(
                              row.questionIds.filter((id) => !row.wrongIds.includes(id)),
                            );
                            const picked = [...row.wrongIds, ...rest].slice(0, 20);
                            handleDrillIds(picked, `专练 · ${row.label}（${picked.length} 题）`);
                          }}
                        >
                          专练这一类
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="weak-panel">
                  <div className="weak-panel__head">
                    <strong>按专题方向正确率分析</strong>
                    <span className="weak-panel__hint">A1 / A2 / A3 与实验诊断</span>
                  </div>
                  <div className="weak-panel__list">
                    {weakSpotStats.byTrack.map((row) => (
                      <div key={row.key} className="weak-row">
                        <div className="weak-row__main">
                          <span className="weak-row__label">{row.label}</span>
                          <span className="weak-row__meta num">
                            {row.attempted > 0
                              ? `对 ${row.correct}/${row.attempted}（${row.accPct}%）· 共 ${row.total} 题`
                              : `未作答 · 共 ${row.total} 题`}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() => {
                            const rest = shuffleArray(
                              row.questionIds.filter((id) => !row.wrongIds.includes(id)),
                            );
                            const picked = [...row.wrongIds, ...rest].slice(0, 20);
                            handleDrillIds(picked, `专练 · ${row.label}（${picked.length} 题）`);
                          }}
                        >
                          专练这一类
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Underline Subtabs + Instant/Exam Segmented Control */}
      <div className="subtabs-bar" ref={quizAreaRef}>
        <ScrollStrip role="tablist" ariaLabel="刷题入口模式" className="underline-tabs-strip">
          {(
            [
              ['paper', '按套卷刷题', dataset.papers.length],
              ['custom', '自由组卷冲刺', null],
              ['srs', '今日复习', srsDueQuestions.length],
              ['wrong', '错题本', wrongQuestions.length],
              ['bookmark', '收藏夹', bookmarkedQuestions.length],
              ['browse', '全库检索', dataset.summary.totalQuestions],
            ] as Array<[BankTab, string, number | null]>
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              className="underline-tab"
              aria-selected={bankTab === id}
              onClick={() => {
                setBankTab(id);
                setBrowseReturnActive(false);
                if (id !== 'browse') {
                  setTypeFilter('all');
                  setCurIndex(0);
                  setReinforceQueue([]);
                  setReinforceAttempts({});
                  setLastSubmission(null);
                }
              }}
            >
              <span>{label}</span>
              {count !== null && <span className="underline-tab__count num">{count}</span>}
            </button>
          ))}
        </ScrollStrip>

        {bankTab !== 'browse' && (
          <div className="segmented" role="group" aria-label="判分方式">
            <button
              type="button"
              className="segmented__btn"
              aria-pressed={quizRuleMode === 'instant'}
              onClick={() => setQuizRuleMode('instant')}
            >
              即时判分
            </button>
            <button
              type="button"
              className="segmented__btn"
              aria-pressed={quizRuleMode === 'exam'}
              onClick={() => setQuizRuleMode('exam')}
            >
              整卷模考
            </button>
          </div>
        )}
      </div>

      {/* Mode A: Paper Selector Bar (Prev / Searchable Combobox / Next / Open Source PDF) */}
      {bankTab === 'paper' && (
        <div className="paper-picker-bar">
          <div className="paper-picker-nav">
            <button
              type="button"
              className="btn btn--secondary btn--sm paper-picker-nav__step"
              disabled={!paperNavInfo.prevPaper}
              title={paperNavInfo.prevPaper ? `切到上一套：${paperNavInfo.prevPaper.title}` : '已是第一套'}
              onClick={() => {
                if (!paperNavInfo.prevPaper) return;
                setSelectedPaperId(paperNavInfo.prevPaper.id);
                setCurIndex(0);
                setReinforceQueue([]);
                setReinforceAttempts({});
                setLastSubmission(null);
              }}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>上一套</span>
            </button>

            <div className="paper-picker-bar__combo">
              <PaperCombobox
                papers={dataset.papers}
                selectedPaperId={selectedPaperId}
                paperRounds={practice.paperRounds}
                paperDoneCounts={paperDoneCounts}
                onSelectPaper={(id) => {
                  setSelectedPaperId(id);
                  setCurIndex(0);
                  setReinforceQueue([]);
                  setReinforceAttempts({});
                  setLastSubmission(null);
                }}
              />
            </div>

            <button
              type="button"
              className="btn btn--secondary btn--sm paper-picker-nav__step"
              disabled={!paperNavInfo.nextPaper}
              title={paperNavInfo.nextPaper ? `切到下一套：${paperNavInfo.nextPaper.title}` : '已是最后一套'}
              onClick={() => {
                if (!paperNavInfo.nextPaper) return;
                setSelectedPaperId(paperNavInfo.nextPaper.id);
                setCurIndex(0);
                setReinforceQueue([]);
                setReinforceAttempts({});
                setLastSubmission(null);
              }}
            >
              <span>下一套</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>

          {paperNavInfo.firstAnchor && (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => openProvenance(paperNavInfo.firstAnchor!, 'full')}
            >
              <FileText size={14} aria-hidden="true" />
              <span>查看专题报告原页 p.{paperNavInfo.firstAnchor.page}</span>
            </button>
          )}
        </div>
      )}

      {/* Mode B: Custom Quiz Builder */}
      {bankTab === 'custom' && (
        <section className="surface-card exam100-panel" aria-label="自由组卷冲刺设置">
          <div className="exam100-panel__head">
            <div>
              <h3 className="exam100-panel__title">
                <Shuffle size={15} aria-hidden="true" />
                <span>自由组卷冲刺</span>
              </h3>
              <p className="exam100-panel__sub">
                按 A1、A2、A3 或实验诊断方向自由勾选题源并随机抽取，支持即时判分与整卷计时模考。
              </p>
            </div>
            <button type="button" className="btn btn--primary btn--sm" onClick={handleGenerateCustomQuiz}>
              <Play size={14} aria-hidden="true" />
              <span>生成冲刺卷</span>
            </button>
          </div>
          <div className="chip-row" style={{ marginBottom: '12px' }}>
            {allTracks.map((tr) => {
              const active = customTracks.includes(tr);
              return (
                <button
                  key={tr}
                  type="button"
                  className={active ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                  onClick={() =>
                    setCustomTracks((prev) =>
                      prev.includes(tr)
                        ? prev.length > 1
                          ? prev.filter((x) => x !== tr)
                          : prev
                        : [...prev, tr],
                    )
                  }
                >
                  {tr}
                </button>
              );
            })}
          </div>
          <div className="exam100-panel__controls">
            <ToggleSwitch
              checked={customOnlyObj}
              onChange={setCustomOnlyObj}
              label="仅抽选择题（自动判分）"
            />
            <ToggleSwitch checked={customShuffle} onChange={setCustomShuffle} label="随机打乱题序" />
            <div className="btn-group">
              <span className="section-hint">题量：</span>
              {[10, 20, 30, 0].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  className={customCount === cnt ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                  onClick={() => setCustomCount(cnt)}
                >
                  {cnt === 0 ? '全部' : `${cnt} 题`}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Exam Mode Countdown Timer */}
      {bankTab !== 'browse' && quizRuleMode === 'exam' && (
        <div className="exam-timer-bar" role="region" aria-label="整卷模考计时器">
          <div className="exam-timer-bar__left">
            <Timer size={16} aria-hidden="true" />
            <strong>整卷模考倒计时</strong>
            <span
              className={
                timerRemainingSec <= 300
                  ? 'exam-timer-readout exam-timer-readout--warn num'
                  : 'exam-timer-readout num'
              }
            >
              {formatCountdown(timerRemainingSec)}
            </span>
          </div>
          <div className="btn-group">
            <select
              className="select-input"
              aria-label="选择模考时长"
              value={timerDurationMin}
              disabled={timerRunning}
              onChange={(e) => {
                const mins = Number(e.target.value);
                setTimerDurationMin(mins);
                setTimerRemainingSec(mins * 60);
              }}
            >
              {[30, 60, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m} 分钟
                </option>
              ))}
            </select>
            <button
              type="button"
              className={timerRunning ? 'btn btn--secondary btn--sm' : 'btn btn--primary btn--sm'}
              onClick={() => setTimerRunning((r) => !r)}
            >
              {timerRunning ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              <span>{timerRunning ? '暂停' : '开始计时'}</span>
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setTimerRunning(false);
                setTimerRemainingSec(timerDurationMin * 60);
              }}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>重置</span>
            </button>
          </div>
        </div>
      )}

      {/* Submission Result Banner */}
      {lastSubmission && bankTab !== 'browse' && (
        <section className="role-card role-card--answer submission-banner" aria-label="本轮交卷成绩单">
          <div className="submission-banner__top">
            <div className="submission-banner__title">
              <Award size={18} aria-hidden="true" />
              <strong>
                {lastSubmission.paperTitle} · 第 {lastSubmission.round ?? 1} 轮成绩单
              </strong>
            </div>
            <div className="badge-row">
              <span
                className={
                  lastSubmission.accuracyPct >= 85
                    ? 'badge badge--success num'
                    : lastSubmission.accuracyPct >= 60
                      ? 'badge badge--accent num'
                      : 'badge badge--error num'
                }
              >
                正确率 {lastSubmission.accuracyPct}%（选择 {lastSubmission.objectiveCorrect}/
                {lastSubmission.objectiveTotal}
                {lastSubmission.openRated > 0
                  ? ` · 推导掌握 ${lastSubmission.openMastered}/${lastSubmission.openRated}`
                  : ''}
                ）
              </span>
              {lastSubmissionElapsedSec !== null && (
                <span className="badge num">
                  <Clock size={12} aria-hidden="true" />
                  用时 {formatCountdown(lastSubmissionElapsedSec)}
                </span>
              )}
            </div>
          </div>
          <div className="btn-group">
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() =>
                handleStartNewRound(
                  activeDeckInfo.deckId,
                  activeQuestions.map((q) => q.id),
                )
              }
            >
              <Play size={14} aria-hidden="true" />
              <span>开第 {currentRound + 1} 轮再刷一遍</span>
            </button>
            {lastSubmission.wrongQuestionIds.length > 0 && (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() =>
                  handleDrillIds(
                    lastSubmission.wrongQuestionIds,
                    `消灭本轮错题（${lastSubmission.wrongQuestionIds.length} 题）`,
                  )
                }
              >
                重刷本轮 {lastSubmission.wrongQuestionIds.length} 道错题
              </button>
            )}
          </div>
        </section>
      )}

      {/* Wrong / SRS Redo Banner */}
      {isReviewRedoTab && activeQuestions.length > 0 && (
        <div className="reinforce-banner wrong-redo-banner" role="region" aria-label="错题重做控制栏">
          <div className="reinforce-banner__main">
            <RotateCcw size={16} aria-hidden="true" />
            <span>
              <strong>错题重做模式已自动解锁：</strong>
              所有选项已自动解锁并重新乱序，直接点击选项即可重做；本次已重做{' '}
              <strong className="num">
                {Object.keys(tabRedoAnswered).length}/{activeQuestions.length}
              </strong>{' '}
              题。
            </span>
          </div>
          <button
            type="button"
            className="btn btn--primary btn--xs"
            onClick={() => {
              setTabRedoAnswered({});
              setRetainedReviewIds([]);
              setShowAnswerMap({});
              setReviewRedoNonce((n) => n + 1);
              setReinforceQueue([]);
              setReinforceAttempts({});
              setCurIndex(0);
              showToast('已重新乱序本页错题队列');
            }}
          >
            重新乱序再刷一轮
          </button>
        </div>
      )}

      {/* Type quick filter strip above quiz layout */}
      {bankTab !== 'browse' && (
        <div className="chip-row" style={{ marginBottom: '12px' }}>
          {(['all', '单选题', '多选题', '推导步题', '实验诊断题'] as const).map((t) => (
            <button
              key={t}
              type="button"
              className={typeFilter === t ? 'chip chip--active chip--sm' : 'chip chip--sm'}
              onClick={() => {
                setTypeFilter(t);
                setCurIndex(0);
              }}
            >
              {t === 'all' ? '全部题型' : t}
            </button>
          ))}
        </div>
      )}

      {/* Interactive Single-Question Quiz Workbench + Right Rail Answer Sheet */}
      {bankTab !== 'browse' && (
        <>
          {displaySlots.length === 0 ? (
            <EmptyState
              icon={bankTab === 'wrong' ? <CheckCircle2 size={24} /> : <Layers size={24} />}
              title={
                typeFilter !== 'all'
                  ? `当前队列下暂无「${typeFilter}」`
                  : bankTab === 'custom'
                    ? '还未生成冲刺卷'
                    : bankTab === 'srs'
                      ? '今日待复习错题已全部清空'
                      : bankTab === 'wrong'
                        ? '错题本目前为空'
                        : '收藏夹暂无题目'
              }
              description={
                typeFilter !== 'all'
                  ? '可切回「全部题型」查看完整题目。'
                  : bankTab === 'custom'
                    ? '在上方勾选方向与题量后，一键抽取冲刺卷。'
                    : '去套卷刷题中挑战一轮，答错或收藏的题目会自动归集到这里。'
              }
              action={
                typeFilter !== 'all' ? (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => {
                      setTypeFilter('all');
                      setCurIndex(0);
                    }}
                  >
                    显示全部题型
                  </button>
                ) : bankTab === 'custom' ? (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={handleGenerateCustomQuiz}
                  >
                    <Shuffle size={14} aria-hidden="true" />
                    <span>快速生成 20 题随机冲刺卷</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => {
                      setBankTab('paper');
                      setTypeFilter('all');
                    }}
                  >
                    返回套卷刷题
                  </button>
                )
              }
            />
          ) : (
            <div className="quiz-layout">
              {currentQ && currentSlot && (
                <section className="quiz-main" aria-label="当前刷题作答区">
                  {/* Question Meta Header */}
                  <header className="quiz-card-head">
                    <div className="badge-row">
                      {browseReturnActive && bankTab === 'custom' && (
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() => {
                            setBrowseReturnActive(false);
                            setBankTab('browse');
                          }}
                        >
                          <ArrowLeft size={13} aria-hidden="true" />
                          <span>返回全库检索</span>
                        </button>
                      )}
                      {currentSlot.isReinforce && currentSlot.reinforceEntry && (
                        <span
                          className={
                            currentSlot.reinforceEntry.role === 'retry'
                              ? 'badge badge--reinf-retry'
                              : 'badge badge--reinf-rel'
                          }
                        >
                          <Zap size={11} aria-hidden="true" />
                          {currentSlot.reinforceEntry.role === 'retry' ? '原题重刷' : '同模块关联'} ·{' '}
                          {currentSlot.reinforceEntry.tag}
                        </span>
                      )}
                      <span className="badge badge--accent num">{currentQ.id}</span>
                      <span className="badge num">第 {currentRound} 轮</span>
                      <span className="badge">{currentQ.type}</span>
                      <span className="badge">{currentQ.moduleTag}</span>
                      <span className="badge">{currentQ.proofNode}</span>
                      <span
                        className={
                          currentQ.difficulty === '困难'
                            ? 'badge badge--error'
                            : currentQ.difficulty === '进阶'
                              ? 'badge badge--warning'
                              : 'badge badge--success'
                        }
                      >
                        {currentQ.difficulty}
                      </span>
                    </div>

                    <div className="btn-group">
                      <button
                        type="button"
                        className={
                          practice.bookmarkedKeys[currentQ.id]
                            ? 'icon-btn icon-btn--active'
                            : 'icon-btn'
                        }
                        aria-pressed={Boolean(practice.bookmarkedKeys[currentQ.id])}
                        aria-label={practice.bookmarkedKeys[currentQ.id] ? '取消收藏' : '收藏本题'}
                        title={practice.bookmarkedKeys[currentQ.id] ? '已收藏（点击取消）' : '收藏本题'}
                        onClick={() =>
                          onChangePractice((prev) => ({
                            ...prev,
                            bookmarkedKeys: {
                              ...prev.bookmarkedKeys,
                              [currentQ.id]: !prev.bookmarkedKeys[currentQ.id],
                            },
                          }))
                        }
                      >
                        <Star
                          size={17}
                          fill={practice.bookmarkedKeys[currentQ.id] ? 'currentColor' : 'none'}
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="重做本题并重新乱序选项"
                        title="重做本题（重新乱序选项）"
                        onClick={handleResetCurrentQuestion}
                      >
                        <RotateCcw size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </header>

                  {/* Original Stem Card */}
                  <div className="role-card role-card--question">
                    <div className="role-card__meta">
                      <div className="badge-row">
                        <span className="badge badge--ink num">
                          {currentSlot.isReinforce
                            ? `强化 +${safeIndex - activeQuestions.length + 1} / ${reinforceQueue.length}`
                            : `原题 · 第 ${safeIndex + 1} / ${activeQuestions.length} 题`}
                        </span>
                        {currentShuffled && (
                          <span className="badge">
                            <Shuffle size={12} aria-hidden="true" />
                            {currentShuffled.isShuffled ? '选项已自动乱序' : '原卷选项顺序'}
                          </span>
                        )}
                      </div>
                      <span className="kbd-tip">快捷键：A–D / 1–4 作答 · ← / → 切题</span>
                    </div>
                    <h2 className="q-stem-title">
                      <RichMathMarkdown content={currentQ.title} inline />
                    </h2>
                    <div className="exam-rich">
                      <RichMathMarkdown content={currentQ.stemMarkdown} />
                    </div>
                  </div>

                  {/* Selectable Option Cards */}
                  {isMcq(currentQ) && currentShuffled && (() => {
                    const isMulti = currentQ.answerKeys.length > 1;
                    const sel = isReinforceSlot
                      ? retryLocal?.selected ?? []
                      : isFreshRedoSlot
                        ? []
                        : practice.selectedOptions[currentQ.id] ?? [];
                    const submitted = isReinforceSlot
                      ? Boolean(retryLocal?.submitted)
                      : isFreshRedoSlot
                        ? false
                        : Boolean(practice.submittedKeys[currentQ.id]);
                    const gradeNow: 'ungraded' | 'correct' | 'wrong' = isReinforceSlot
                      ? !submitted || sel.length === 0
                        ? 'ungraded'
                        : isExactMatch(sel, currentQ.answerKeys)
                          ? 'correct'
                          : 'wrong'
                      : isFreshRedoSlot
                        ? 'ungraded'
                        : getGradeResult(currentQ, practice);
                    const showGraded =
                      submitted ||
                      (isReinforceSlot
                        ? Boolean(retryLocal?.showAns)
                        : Boolean(showAnswerMap[currentQ.id]));
                    const selDisplayLabels = sel
                      .map((k) => currentShuffled.origToDisplay[k] ?? k)
                      .sort();
                    const ansDisplayLabels = currentQ.answerKeys
                      .map((k) => currentShuffled.origToDisplay[k] ?? k)
                      .sort();

                    return (
                      <div className="option-list" role="group" aria-label="题目选项">
                        {currentShuffled.entries.map(({ item: opt, originalKey, displayKey }) => {
                          const picked = sel.includes(originalKey);
                          const isKey = currentQ.answerKeys.includes(originalKey);
                          let cls = 'option-card';
                          if (submitted) cls += ' option-card--locked';
                          if (showGraded && isKey) cls += ' option-card--correct';
                          else if (showGraded && picked && !isKey) cls += ' option-card--wrong';
                          else if (picked) cls += ' option-card--selected';

                          return (
                            <button
                              key={`${originalKey}-${displayKey}`}
                              type="button"
                              className={cls}
                              disabled={submitted}
                              aria-pressed={picked}
                              onClick={() => handlePickOption(originalKey)}
                            >
                              <span className="option-card__bubble">{displayKey}</span>
                              <span className="option-card__text">
                                <RichMathMarkdown content={opt.text} inline />
                              </span>
                              {showGraded && isKey && (
                                <span className="option-card__status option-card__status--ok">
                                  <CheckCircle2 size={18} aria-hidden="true" />
                                </span>
                              )}
                              {showGraded && picked && !isKey && (
                                <span className="option-card__status option-card__status--err">
                                  <XCircle size={18} aria-hidden="true" />
                                </span>
                              )}
                            </button>
                          );
                        })}

                        {submitted && (
                          <div className="option-lock-bar" role="status">
                            <span
                              className={
                                gradeNow === 'correct'
                                  ? 'badge badge--success'
                                  : gradeNow === 'wrong'
                                    ? 'badge badge--error'
                                    : 'badge'
                              }
                            >
                              {gradeNow === 'correct'
                                ? `回答正确（你选了 ${selDisplayLabels.join('')}）`
                                : `答错了（你选 ${selDisplayLabels.join('')} · 正确 ${ansDisplayLabels.join('')}）`}
                            </span>
                            <button
                              type="button"
                              className="btn btn--ghost btn--xs"
                              onClick={handleResetCurrentQuestion}
                            >
                              <RotateCcw size={13} aria-hidden="true" />
                              <span>重做本题（重新乱序）</span>
                            </button>
                          </div>
                        )}

                        {isMulti &&
                          !submitted &&
                          (quizRuleMode === 'instant' || isReinforceSlot || isReviewRedoTab) && (
                            <button
                              type="button"
                              className="btn btn--primary btn--sm"
                              style={{ alignSelf: 'flex-start' }}
                              disabled={sel.length === 0}
                              onClick={handleSubmitMulti}
                            >
                              提交多选答案（已选：{selDisplayLabels.join('') || '无'}）
                            </button>
                          )}
                      </div>
                    );
                  })()}

                  {/* Subjective / Derivation / Experiment Diagnosis Area */}
                  {!isMcq(currentQ) && (() => {
                    const subjRating = isReinforceSlot
                      ? retryLocal?.rating
                      : isFreshRedoSlot
                        ? undefined
                        : practice.selfRatings[currentQ.id];
                    const subjDraft = isReinforceSlot
                      ? retryLocal?.note ?? ''
                      : practice.selfDrafts[currentQ.id] ?? '';
                    const subjShowAns = isReinforceSlot
                      ? Boolean(retryLocal?.showAns)
                      : Boolean(showAnswerMap[currentQ.id]);
                    const subjDone =
                      Boolean(subjRating) || subjDraft.trim().length > 0 || subjShowAns;

                    return (
                      <div className="practice-draft-wrap">
                        <div className="practice-draft-head">
                          <span className="section-hint">
                            推导草稿与诊断作答区（输入内容自动保存并在答题卡标注）
                          </span>
                          {subjRating === 'mastered' ? (
                            <span className="badge badge--success">✓ 已掌握</span>
                          ) : subjRating === 'fuzzy' ? (
                            <span className="badge badge--warning">~ 有点模糊</span>
                          ) : subjRating === 'missed' ? (
                            <span className="badge badge--error">✕ 不会（已入错题本）</span>
                          ) : subjDone ? (
                            <span className="badge badge--accent">✎ 已作答（可点下方自评）</span>
                          ) : null}
                        </div>
                        <textarea
                          className="textarea"
                          rows={4}
                          placeholder="写下你的推导关键步骤、放缩不等式或实验验证方案，再展开标准解答自评掌握度…"
                          value={subjDraft}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (isReinforceSlot) {
                              setReinforceAttempts((prev) => ({
                                ...prev,
                                [currentSlot.uid]: {
                                  ...(prev[currentSlot.uid] ?? { selected: [], submitted: false }),
                                  note: val,
                                },
                              }));
                            } else {
                              onChangePractice((prev) => ({
                                ...prev,
                                selfDrafts: { ...prev.selfDrafts, [currentQ.id]: val },
                                doneKeys: val.trim()
                                  ? { ...prev.doneKeys, [currentQ.id]: true }
                                  : prev.doneKeys,
                              }));
                            }
                          }}
                        />
                        <div className="practice-draft-actions">
                          <button
                            type="button"
                            className="btn btn--primary btn--sm"
                            onClick={() => {
                              const willOpen = !subjShowAns;
                              if (isReinforceSlot) {
                                setReinforceAttempts((prev) => ({
                                  ...prev,
                                  [currentSlot.uid]: {
                                    ...(prev[currentSlot.uid] ?? { selected: [], submitted: false }),
                                    showAns: willOpen,
                                    submitted: willOpen || Boolean(prev[currentSlot.uid]?.submitted),
                                  },
                                }));
                              } else {
                                setShowAnswerMap((m) => ({ ...m, [currentQ.id]: willOpen }));
                                if (willOpen) {
                                  onChangePractice((prev) => ({
                                    ...prev,
                                    doneKeys: { ...prev.doneKeys, [currentQ.id]: true },
                                  }));
                                }
                              }
                            }}
                          >
                            <Eye size={14} aria-hidden="true" />
                            <span>{subjShowAns ? '隐藏标准解答' : '查看标准解答与推导'}</span>
                          </button>

                          <div className="btn-group">
                            {(['mastered', 'fuzzy', 'missed'] as SelfRating[]).map((r) => (
                              <button
                                key={r}
                                type="button"
                                className={subjRating === r ? 'chip chip--active chip--sm' : 'chip chip--sm'}
                                onClick={() => handleRateSubjective(r)}
                              >
                                {RATING_LABELS[r]}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Peek Answer for unsubmitted MCQ */}
                  {isMcq(currentQ) &&
                    !(isReinforceSlot
                      ? retryLocal?.submitted
                      : !isFreshRedoSlot && practice.submittedKeys[currentQ.id]) &&
                    !(isReinforceSlot ? retryLocal?.showAns : showAnswerMap[currentQ.id]) && (
                      <div>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => {
                            if (isReinforceSlot) {
                              setReinforceAttempts((prev) => ({
                                ...prev,
                                [currentSlot.uid]: {
                                  ...(prev[currentSlot.uid] ?? { selected: [], submitted: false }),
                                  showAns: true,
                                },
                              }));
                            } else {
                              setShowAnswerMap((m) => ({ ...m, [currentQ.id]: true }));
                            }
                          }}
                        >
                          <Eye size={14} aria-hidden="true" />
                          <span>提前偷看解析</span>
                        </button>
                      </div>
                    )}

                  {/* Revealed Standard Solution Card */}
                  {((isReinforceSlot
                    ? Boolean(retryLocal?.showAns) || (isMcq(currentQ) && Boolean(retryLocal?.submitted))
                    : Boolean(showAnswerMap[currentQ.id]) ||
                      (!isFreshRedoSlot && isMcq(currentQ) && Boolean(practice.submittedKeys[currentQ.id])))) && (() => {
                    const displayedAns = currentShuffled?.isShuffled
                      ? remapShuffledAnswerMarkdown(
                          currentQ.answerMarkdown,
                          currentShuffled.origToDisplay,
                        )
                      : currentQ.answerMarkdown;
                    return (
                      <div className="role-card role-card--answer">
                        <div className="role-card__meta">
                          <span className="badge badge--success">标准解答与推导过程</span>
                          {currentShuffled?.isShuffled && currentQ.answerKeys.length > 0 && (
                            <span className="badge badge--success num">
                              本轮对应正确选项：
                              {currentQ.answerKeys
                                .map((k) => currentShuffled.origToDisplay[k] ?? k)
                                .sort()
                                .join('')}
                              （原卷 {currentQ.answerKeys.join('')}）
                            </span>
                          )}
                        </div>
                        <RichMathMarkdown content={displayedAns} />
                      </div>
                    );
                  })()}

                  {/* Provenance Cards (Direct Encrypted PDF Clip & Full Page Reader) */}
                  {currentQ.provenance.length > 0 && (
                    <section className="prov-box" aria-label="本题原书与文献溯源">
                      <div className="prov-box__head">
                        <span className="prov-box__title">
                          <BookOpen size={15} aria-hidden="true" />
                          <span>原书、讲义与报告页码溯源（{currentQ.provenance.length} 处直连 PDF）</span>
                        </span>
                        <button
                          type="button"
                          className="btn btn--secondary btn--xs"
                          onClick={() => void handleCopyTutorPrompt()}
                        >
                          <Copy size={12} aria-hidden="true" />
                          <span>复制精讲提问词</span>
                        </button>
                      </div>
                      <div className="prov-grid">
                        {currentQ.provenance.map((anchor, idx) => (
                          <div key={`${anchor.docId}-${anchor.page}-${idx}`} className="prov-card">
                            <div className="prov-card__top">
                              <span className={`role-chip role-chip--${anchor.role}`}>{anchor.role}</span>
                              <span className="meta-chip mono">
                                p.{anchor.page} / {anchor.totalPages}
                              </span>
                            </div>
                            <div className="prov-card__title">{anchor.docTitle}</div>
                            <p className="prov-card__why">
                              <RichMathMarkdown content={anchor.whyRelevant} inline />
                            </p>
                            <div className="prov-card__actions">
                              <button
                                type="button"
                                className="btn btn--primary btn--xs"
                                onClick={() => openProvenance(anchor, 'clip')}
                              >
                                <Scissors size={12} aria-hidden="true" />
                                <span>原书切片定位</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn--secondary btn--xs"
                                onClick={() => openProvenance(anchor, 'full')}
                              >
                                <FileText size={12} aria-hidden="true" />
                                <span>整页阅读</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Per-question Collapsible Attempt History */}
                  {(practice.attemptHistory[currentQ.id]?.length ?? 0) > 0 && (() => {
                    const hist = practice.attemptHistory[currentQ.id];
                    const isOpen = historyExpandedUid === currentSlot.uid;
                    return (
                      <div className="history-box">
                        <button
                          type="button"
                          className="history-spoiler-btn"
                          aria-expanded={isOpen}
                          onClick={() => setHistoryExpandedUid(isOpen ? null : currentSlot.uid)}
                        >
                          <span className="history-spoiler-btn__left num">
                            <History size={13} aria-hidden="true" />
                            <span>
                              历史作答 {hist.length} 次 · {isOpen ? '点击收起' : '默认折叠防剧透'}
                            </span>
                          </span>
                          {isOpen ? (
                            <ChevronUp size={14} aria-hidden="true" />
                          ) : (
                            <ChevronDown size={14} aria-hidden="true" />
                          )}
                        </button>
                        {isOpen && (
                          <ul className="attempt-list">
                            {hist.slice(0, 6).map((h, i) => (
                              <li key={i} className="attempt-list__row">
                                <span className="attempt-list__time num">{formatTime(h.ts)}</span>
                                {h.selected && (
                                  <span
                                    className={
                                      h.isCorrect
                                        ? 'badge badge--xs badge--success'
                                        : 'badge badge--xs badge--error'
                                    }
                                  >
                                    原卷选 {h.selected.join('')} · {h.isCorrect ? '✓' : '✕'}
                                  </span>
                                )}
                                {h.selfRating && (
                                  <span className="badge badge--xs">{RATING_LABELS[h.selfRating]}</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })()}

                  {/* Desktop Prev / Next Footer */}
                  <footer className="quiz-nav-footer">
                    <button
                      type="button"
                      className="btn btn--secondary"
                      disabled={safeIndex <= 0}
                      onClick={() => setCurIndex((i) => Math.max(0, i - 1))}
                    >
                      <ArrowLeft size={15} aria-hidden="true" />
                      <span>上一题</span>
                    </button>
                    <span className="pager-count num">
                      {safeIndex + 1} / {displaySlots.length}
                    </span>
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={safeIndex >= displaySlots.length - 1}
                      onClick={() => setCurIndex((i) => Math.min(displaySlots.length - 1, i + 1))}
                    >
                      <span>下一题</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  </footer>
                </section>
              )}

              {/* Desktop Sticky Right Rail: 答题卡 */}
              <aside className="quiz-rail desktop-only-rail" aria-label="本轮题号答题卡">
                {renderAnswerSheet()}
              </aside>

              {/* Mobile Sticky Bottom Quiz Bar + 答题卡 Sheet */}
              <div className="mobile-quiz-bar">
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  disabled={safeIndex <= 0}
                  onClick={() => setCurIndex((i) => Math.max(0, i - 1))}
                >
                  <ArrowLeft size={15} aria-hidden="true" />
                  <span>上一题</span>
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setMobileSheetOpen(true)}
                >
                  <Grid2x2 size={15} aria-hidden="true" />
                  <span className="num">
                    {safeIndex + 1} / {displaySlots.length} · 答题卡
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  disabled={safeIndex >= displaySlots.length - 1}
                  onClick={() => setCurIndex((i) => Math.min(displaySlots.length - 1, i + 1))}
                >
                  <span>下一题</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>

              <MobileSheet
                open={mobileSheetOpen}
                title={`答题卡（${displaySlots.length} 题）`}
                variant="sheet"
                onClose={() => setMobileSheetOpen(false)}
              >
                {renderAnswerSheet(() => setMobileSheetOpen(false))}
              </MobileSheet>
            </div>
          )}
        </>
      )}

      {/* Mode F: Full Bank Search & Browse */}
      {bankTab === 'browse' && (
        <div className="browse-section">
          <div className="toolbar-row">
            <ScrollStrip role="group" ariaLabel="按方向筛选题库" className="toolbar-row__strip">
              <button
                type="button"
                className={browseTrack === 'all' ? 'chip chip--active' : 'chip'}
                onClick={() => {
                  setBrowseTrack('all');
                  setBrowsePage(1);
                }}
              >
                全部方向
              </button>
              {allTracks.map((tr) => (
                <button
                  key={tr}
                  type="button"
                  className={browseTrack === tr ? 'chip chip--active' : 'chip'}
                  onClick={() => {
                    setBrowseTrack(tr);
                    setBrowsePage(1);
                  }}
                >
                  {tr}
                </button>
              ))}
            </ScrollStrip>

            <div className="toolbar-row__right">
              <select
                className="select-input"
                aria-label="按题型筛选"
                value={browseType}
                onChange={(e) => {
                  setBrowseType(e.target.value as 'all' | QuestionType);
                  setBrowsePage(1);
                }}
              >
                <option value="all">全部题型</option>
                <option value="单选题">单选题</option>
                <option value="多选题">多选题</option>
                <option value="推导步题">推导步题</option>
                <option value="实验诊断题">实验诊断题</option>
              </select>

              <select
                className="select-input"
                aria-label="按难度筛选"
                value={browseDiff}
                onChange={(e) => {
                  setBrowseDiff(e.target.value as 'all' | '基础' | '进阶' | '困难');
                  setBrowsePage(1);
                }}
              >
                <option value="all">全部难度</option>
                <option value="基础">基础</option>
                <option value="进阶">进阶</option>
                <option value="困难">困难</option>
              </select>

              <div className="search-field" style={{ width: '240px' }}>
                <Search size={14} className="search-field__icon" aria-hidden="true" />
                <input
                  type="search"
                  className="search-field__input"
                  placeholder="搜题干、定理或教材作者…"
                  value={browseQuery}
                  onChange={(e) => {
                    setBrowseQuery(e.target.value);
                    setBrowsePage(1);
                  }}
                />
                {browseQuery && (
                  <button
                    type="button"
                    className="icon-btn icon-btn--xs"
                    aria-label="清空搜索"
                    onClick={() => {
                      setBrowseQuery('');
                      setBrowsePage(1);
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="browse-toggle-bar">
            <button
              type="button"
              className={browseOnlyWrong ? 'chip chip--active chip--sm' : 'chip chip--sm'}
              onClick={() => {
                setBrowseOnlyWrong((v) => !v);
                setBrowsePage(1);
              }}
            >
              <span>仅错题</span>
              <span className="chip__count num">{wrongQuestions.length}</span>
            </button>
            <button
              type="button"
              className={browseOnlyBookmarked ? 'chip chip--active chip--sm' : 'chip chip--sm'}
              onClick={() => {
                setBrowseOnlyBookmarked((v) => !v);
                setBrowsePage(1);
              }}
            >
              <span>仅收藏</span>
              <span className="chip__count num">{bookmarkedQuestions.length}</span>
            </button>
          </div>

          <div className="results-summary-bar">
            <span className="badge num">
              <List size={13} aria-hidden="true" />
              匹配 {browseList.length} 题 · 第 {browsePage} /{' '}
              {Math.max(1, Math.ceil(browseList.length / 15))} 页
            </span>
            <div className="btn-group">
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={browsePage <= 1}
                onClick={() => setBrowsePage((p) => p - 1)}
              >
                上一页
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={browsePage >= Math.ceil(browseList.length / 15)}
                onClick={() => setBrowsePage((p) => p + 1)}
              >
                下一页
              </button>
            </div>
          </div>

          {browseList.length === 0 ? (
            <EmptyState
              icon={<Bookmark size={22} />}
              title="没有找到匹配的题目"
              description="试试清空关键词或放宽方向、题型和难度筛选。"
            />
          ) : (
            <div className="result-stack">
              {browseList.slice((browsePage - 1) * 15, browsePage * 15).map((q) => (
                <article key={q.id} className="result-card">
                  <div className="browse-card-head">
                    <div className="badge-row">
                      <span className="badge badge--accent num">{q.id}</span>
                      <span className="badge">{q.type}</span>
                      <span className="badge">{q.moduleTag}</span>
                      <span className="badge">{q.proofNode}</span>
                      {q.answerKeys.length > 0 && (
                        <span className="badge badge--success">标答 {q.answerKeys.join('')}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn btn--primary btn--xs"
                      onClick={() => handleDrillIds([q.id], `单题精练 · ${q.id}`, true)}
                    >
                      <Play size={12} aria-hidden="true" />
                      <span>单题刷本题</span>
                    </button>
                  </div>
                  <h3 className="q-stem-title" style={{ fontSize: 'var(--text-15)', marginTop: '6px' }}>
                    <RichMathMarkdown content={q.title} inline />
                  </h3>
                  <RichMathMarkdown content={q.stemMarkdown} />
                  {q.provenance.length > 0 && (
                    <div className="source-chip-row" style={{ marginTop: '8px' }}>
                      {q.provenance.slice(0, 3).map((anc, i) => (
                        <button
                          key={`${anc.docId}-${i}`}
                          type="button"
                          className="source-chip"
                          onClick={() => openProvenance(anc, 'clip')}
                        >
                          <Scissors size={12} aria-hidden="true" />
                          <span>
                            {anc.docTitle} p.{anc.page}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
