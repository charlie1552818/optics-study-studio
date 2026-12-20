import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSearch,
  Layers,
  RotateCcw,
  Scissors,
  Shuffle,
  Sparkles,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  DrawerTarget,
  PracticeState,
  ProvenanceAnchor,
  QuestionType,
  SelfRating,
  StudyDataset,
  StudyQuestion,
} from '../types/study';
import { computeNextSrsDue } from '../utils/storage';
import { RichMathMarkdown } from './RichMathMarkdown';

type BankTab = 'papers' | 'wrong' | 'bookmarks' | 'srs' | 'search';
type PracticeMode = 'instant' | 'exam';

interface MockExamBankProps {
  dataset: StudyDataset;
  practice: PracticeState;
  onChangePractice: (updater: (prev: PracticeState) => PracticeState) => void;
  onOpenDrawer: (target: DrawerTarget) => void;
  jumpQuestionId: string | null;
  onClearJump: () => void;
}

function deterministicShuffle<T>(arr: T[], seedStr: string): T[] {
  const copy = [...arr];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i++) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function isMcq(q: StudyQuestion): boolean {
  return q.type === '单选题' || q.type === '多选题';
}

function arraysEqualAsSets(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

function isQuestionWrong(q: StudyQuestion, practice: PracticeState): boolean {
  if (isMcq(q)) {
    if (!practice.submittedKeys[q.id]) return false;
    const picked = practice.selectedOptions[q.id] || [];
    return picked.length > 0 && !arraysEqualAsSets(picked, q.answerKeys);
  }
  return practice.selfRatings[q.id] === 'missed' || practice.selfRatings[q.id] === 'fuzzy';
}

export function MockExamBank({
  dataset,
  practice,
  onChangePractice,
  onOpenDrawer,
  jumpQuestionId,
  onClearJump,
}: MockExamBankProps) {
  const [tab, setTab] = useState<BankTab>('papers');
  const [activePaperId, setActivePaperId] = useState<number>(1);
  const [mode, setMode] = useState<PracticeMode>('instant');
  const [shuffleOpts, setShuffleOpts] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'ALL' | QuestionType>('ALL');
  const [diffFilter, setDiffFilter] = useState<'ALL' | '基础' | '进阶' | '困难'>('ALL');
  const [searchText, setSearchText] = useState('');
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({});
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!jumpQuestionId) return;
    const targetQ = dataset.questions.find((q) => q.id === jumpQuestionId);
    if (!targetQ) return;
    setTab('papers');
    setActivePaperId(targetQ.paperId);
    setTypeFilter('ALL');
    setDiffFilter('ALL');
    setHighlightId(targetQ.id);
    window.setTimeout(() => {
      const el = document.getElementById(`q-card-${targetQ.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    window.setTimeout(() => setHighlightId(null), 2600);
    onClearJump();
  }, [jumpQuestionId, dataset.questions, onClearJump]);

  const nowTs = Date.now();

  const stats = useMemo(() => {
    let doneCount = 0;
    let objSubmitted = 0;
    let objCorrect = 0;
    let wrongCount = 0;
    let bookmarkCount = 0;
    let srsDueCount = 0;

    for (const q of dataset.questions) {
      if (practice.doneKeys[q.id]) doneCount++;
      if (practice.bookmarkedKeys[q.id]) bookmarkCount++;
      if (isQuestionWrong(q, practice)) wrongCount++;
      if (isMcq(q) && practice.submittedKeys[q.id]) {
        objSubmitted++;
        const picked = practice.selectedOptions[q.id] || [];
        if (arraysEqualAsSets(picked, q.answerKeys)) objCorrect++;
      }
      const due = practice.srsNextDue[q.id];
      if (due !== undefined && due <= nowTs) srsDueCount++;
    }
    const accuracyPct = objSubmitted > 0 ? Math.round((objCorrect / objSubmitted) * 100) : null;
    return { doneCount, objSubmitted, objCorrect, accuracyPct, wrongCount, bookmarkCount, srsDueCount };
  }, [dataset.questions, practice, nowTs]);

  const visibleQuestions = useMemo(() => {
    let pool: StudyQuestion[];
    if (tab === 'papers') {
      pool = dataset.questions.filter((q) => q.paperId === activePaperId);
    } else if (tab === 'wrong') {
      pool = dataset.questions.filter((q) => isQuestionWrong(q, practice));
    } else if (tab === 'bookmarks') {
      pool = dataset.questions.filter((q) => Boolean(practice.bookmarkedKeys[q.id]));
    } else if (tab === 'srs') {
      pool = dataset.questions
        .filter((q) => {
          const due = practice.srsNextDue[q.id];
          return due !== undefined && due <= nowTs;
        })
        .sort((a, b) => (practice.srsNextDue[a.id] || 0) - (practice.srsNextDue[b.id] || 0));
    } else {
      const kw = searchText.trim().toLowerCase();
      pool = kw
        ? dataset.questions.filter(
            (q) =>
              q.id.toLowerCase().includes(kw) ||
              q.title.toLowerCase().includes(kw) ||
              q.stemMarkdown.toLowerCase().includes(kw) ||
              q.moduleTag.toLowerCase().includes(kw) ||
              q.proofNode.toLowerCase().includes(kw) ||
              q.provenance.some((p) => p.docTitle.toLowerCase().includes(kw)),
          )
        : dataset.questions;
    }

    if (typeFilter !== 'ALL') {
      pool = pool.filter((q) => q.type === typeFilter);
    }
    if (diffFilter !== 'ALL') {
      pool = pool.filter((q) => q.difficulty === diffFilter);
    }
    return pool;
  }, [tab, activePaperId, dataset.questions, practice, typeFilter, diffFilter, searchText, nowTs]);

  const activePaper = useMemo(
    () => dataset.papers.find((p) => p.id === activePaperId) || dataset.papers[0],
    [dataset.papers, activePaperId],
  );

  const handleSelectOption = (q: StudyQuestion, optKey: string) => {
    onChangePractice((prev) => {
      const prevPicked = prev.selectedOptions[q.id] || [];
      let nextPicked: string[];
      if (q.type === '单选题') {
        nextPicked = [optKey];
      } else {
        nextPicked = prevPicked.includes(optKey)
          ? prevPicked.filter((k) => k !== optKey)
          : [...prevPicked, optKey].sort();
      }

      const nextState: PracticeState = {
        ...prev,
        selectedOptions: { ...prev.selectedOptions, [q.id]: nextPicked },
      };

      if (mode === 'instant' && q.type === '单选题') {
        const correct = arraysEqualAsSets(nextPicked, q.answerKeys);
        const srs = computeNextSrsDue(correct ? 'correct' : 'wrong', prev.srsStreak[q.id] || 0);
        nextState.submittedKeys = { ...prev.submittedKeys, [q.id]: true };
        nextState.doneKeys = { ...prev.doneKeys, [q.id]: true };
        nextState.srsNextDue = { ...prev.srsNextDue, [q.id]: srs.nextDue };
        nextState.srsStreak = { ...prev.srsStreak, [q.id]: srs.nextStreak };
        nextState.attemptHistory = {
          ...prev.attemptHistory,
          [q.id]: [
            ...(prev.attemptHistory[q.id] || []),
            { ts: Date.now(), mode: 'instant', selected: nextPicked, isCorrect: correct },
          ],
        };
      }
      return nextState;
    });
  };

  const handleSubmitSingleMcq = (q: StudyQuestion) => {
    const picked = practice.selectedOptions[q.id] || [];
    if (picked.length === 0) return;
    const correct = arraysEqualAsSets(picked, q.answerKeys);
    onChangePractice((prev) => {
      const srs = computeNextSrsDue(correct ? 'correct' : 'wrong', prev.srsStreak[q.id] || 0);
      return {
        ...prev,
        submittedKeys: { ...prev.submittedKeys, [q.id]: true },
        doneKeys: { ...prev.doneKeys, [q.id]: true },
        srsNextDue: { ...prev.srsNextDue, [q.id]: srs.nextDue },
        srsStreak: { ...prev.srsStreak, [q.id]: srs.nextStreak },
        attemptHistory: {
          ...prev.attemptHistory,
          [q.id]: [
            ...(prev.attemptHistory[q.id] || []),
            { ts: Date.now(), mode, selected: picked, isCorrect: correct },
          ],
        },
      };
    });
  };

  const handleRateOpen = (q: StudyQuestion, rating: SelfRating) => {
    setRevealedKeys((r) => ({ ...r, [q.id]: true }));
    onChangePractice((prev) => {
      const outcome = rating === 'mastered' ? 'correct' : rating === 'fuzzy' ? 'fuzzy' : 'wrong';
      const srs = computeNextSrsDue(outcome, prev.srsStreak[q.id] || 0);
      return {
        ...prev,
        selfRatings: { ...prev.selfRatings, [q.id]: rating },
        doneKeys: { ...prev.doneKeys, [q.id]: true },
        srsNextDue: { ...prev.srsNextDue, [q.id]: srs.nextDue },
        srsStreak: { ...prev.srsStreak, [q.id]: srs.nextStreak },
        attemptHistory: {
          ...prev.attemptHistory,
          [q.id]: [
            ...(prev.attemptHistory[q.id] || []),
            { ts: Date.now(), mode, selfRating: rating },
          ],
        },
      };
    });
  };

  const handleSubmitActivePaper = () => {
    const pqs = dataset.questions.filter((q) => q.paperId === activePaper.id);
    onChangePractice((prev) => {
      const nextSub = { ...prev.submittedKeys };
      const nextDone = { ...prev.doneKeys };
      const nextDue = { ...prev.srsNextDue };
      const nextStreak = { ...prev.srsStreak };
      let objCorrect = 0;
      let objTotal = 0;
      let openMastered = 0;
      let openRated = 0;
      const wrongIds: string[] = [];

      for (const q of pqs) {
        if (isMcq(q)) {
          objTotal++;
          const picked = prev.selectedOptions[q.id] || [];
          nextSub[q.id] = true;
          if (picked.length > 0) nextDone[q.id] = true;
          const ok = arraysEqualAsSets(picked, q.answerKeys);
          if (ok) {
            objCorrect++;
          } else {
            wrongIds.push(q.id);
          }
          const srs = computeNextSrsDue(ok ? 'correct' : 'wrong', prev.srsStreak[q.id] || 0);
          nextDue[q.id] = srs.nextDue;
          nextStreak[q.id] = srs.nextStreak;
        } else {
          const rt = prev.selfRatings[q.id];
          if (rt) {
            openRated++;
            if (rt === 'mastered') openMastered++;
            else wrongIds.push(q.id);
          }
        }
      }

      const acc = objTotal > 0 ? Math.round((objCorrect / objTotal) * 100) : 0;
      const record = {
        id: `sub-${Date.now()}`,
        paperId: activePaper.id,
        paperTitle: activePaper.title,
        ts: Date.now(),
        objectiveCorrect: objCorrect,
        objectiveTotal: objTotal,
        openMastered,
        openRated,
        accuracyPct: acc,
        wrongQuestionIds: wrongIds,
      };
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
    for (const q of pqs) rev[q.id] = true;
    setRevealedKeys((prev) => ({ ...prev, ...rev }));
  };

  const handleResetActivePaper = () => {
    const pqs = dataset.questions.filter((q) => q.paperId === activePaper.id);
    const ids = new Set(pqs.map((q) => q.id));
    onChangePractice((prev) => {
      const prune = <T,>(rec: Record<string, T>) => {
        const next: Record<string, T> = {};
        for (const [k, v] of Object.entries(rec)) {
          if (!ids.has(k)) next[k] = v;
        }
        return next;
      };
      return {
        ...prev,
        doneKeys: prune(prev.doneKeys),
        selectedOptions: prune(prev.selectedOptions),
        submittedKeys: prune(prev.submittedKeys),
        selfRatings: prune(prev.selfRatings),
      };
    });
    setRevealedKeys((prev) => {
      const next = { ...prev };
      ids.forEach((id) => delete next[id]);
      return next;
    });
  };

  const handleExportBackup = () => {
    const blob = new Blob([JSON.stringify(practice, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `optics-study-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleImportBackup: React.ChangeEventHandler<HTMLInputElement> = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Partial<PracticeState>;
        onChangePractice((prev) => ({ ...prev, ...parsed }));
      } catch {
        // ignore invalid file
      }
    };
    reader.readAsText(file);
    e.target.value = '';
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

  const recentSubmissions = practice.paperSubmissions.slice(-8);

  return (
    <div className="bank-layout">
      {/* KPI Overview Strip */}
      <section className="kpi-grid" aria-label="刷题进度统计">
        <div className="kpi-card">
          <span className="kpi-card__label">题库总规模</span>
          <strong className="kpi-card__val mono">{dataset.summary.totalQuestions}</strong>
          <span className="kpi-card__sub">
            {dataset.summary.totalPapers} 套卷 · 客观 {dataset.summary.typeCounts['单选题'] + dataset.summary.typeCounts['多选题']} 题
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-card__label">已练习进度</span>
          <strong className="kpi-card__val mono">
            {stats.doneCount} / {dataset.summary.totalQuestions}
          </strong>
          <span className="kpi-card__sub">
            完成率 {Math.round((stats.doneCount / Math.max(1, dataset.summary.totalQuestions)) * 100)}%
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-card__label">客观题正确率</span>
          <strong className="kpi-card__val mono">
            {stats.accuracyPct !== null ? `${stats.accuracyPct}%` : '—'}
          </strong>
          <span className="kpi-card__sub">
            已判 {stats.objSubmitted} 题 · 答对 {stats.objCorrect} 题
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-card__label">错题与待复习</span>
          <strong className="kpi-card__val mono">{stats.wrongCount}</strong>
          <span className="kpi-card__sub">
            SRS 到期 {stats.srsDueCount} 题 · 收藏 {stats.bookmarkCount} 题
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-card__label">原书页码溯源</span>
          <strong className="kpi-card__val mono">{dataset.summary.totalProvenanceLinks}</strong>
          <span className="kpi-card__sub">直连 {dataset.summary.uniqueDocsCited} 份本地教材文献</span>
        </div>
      </section>

      {/* Sub-navigation Tabs + Controls */}
      <section className="panel bank-toolbar">
        <div className="subtab-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'papers'}
            className={tab === 'papers' ? 'subtab subtab--active' : 'subtab'}
            onClick={() => setTab('papers')}
          >
            <Layers size={14} />
            <span>套卷刷题</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'wrong'}
            className={tab === 'wrong' ? 'subtab subtab--active' : 'subtab'}
            onClick={() => setTab('wrong')}
          >
            <XCircle size={14} />
            <span>错题本</span>
            <span className="pill-num mono">{stats.wrongCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'bookmarks'}
            className={tab === 'bookmarks' ? 'subtab subtab--active' : 'subtab'}
            onClick={() => setTab('bookmarks')}
          >
            <Bookmark size={14} />
            <span>收藏夹</span>
            <span className="pill-num mono">{stats.bookmarkCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'srs'}
            className={tab === 'srs' ? 'subtab subtab--active' : 'subtab'}
            onClick={() => setTab('srs')}
          >
            <Sparkles size={14} />
            <span>SRS 复习</span>
            <span className="pill-num mono">{stats.srsDueCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'search'}
            className={tab === 'search' ? 'subtab subtab--active' : 'subtab'}
            onClick={() => setTab('search')}
          >
            <FileSearch size={14} />
            <span>全库检索</span>
          </button>
        </div>

        <div className="bank-toolbar__controls">
          <div className="segmented">
            <button
              type="button"
              className={mode === 'instant' ? 'segmented__btn segmented__btn--active' : 'segmented__btn'}
              onClick={() => setMode('instant')}
            >
              即时判题
            </button>
            <button
              type="button"
              className={mode === 'exam' ? 'segmented__btn segmented__btn--active' : 'segmented__btn'}
              onClick={() => setMode('exam')}
            >
              整卷交卷
            </button>
          </div>

          <button
            type="button"
            className={shuffleOpts ? 'btn btn--primary btn--sm' : 'btn btn--secondary btn--sm'}
            onClick={() => setShuffleOpts((v) => !v)}
            title="随机打乱选择题选项顺序"
          >
            <Shuffle size={14} />
            <span>{shuffleOpts ? '选项已乱序' : '打乱选项'}</span>
          </button>

          <button type="button" className="btn btn--secondary btn--sm" onClick={handleExportBackup}>
            <Download size={14} />
            <span>导出进度</span>
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => importInputRef.current?.click()}
          >
            <Upload size={14} />
            <span>导入进度</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            onChange={handleImportBackup}
          />
        </div>
      </section>

      {/* Paper Selector Grid */}
      {tab === 'papers' && (
        <section className="paper-grid" aria-label="9 套专题试卷列表">
          {dataset.papers.map((paper) => {
            const pqs = dataset.questions.filter((q) => q.paperId === paper.id);
            const done = pqs.filter((q) => practice.doneKeys[q.id]).length;
            const pct = Math.round((done / Math.max(1, pqs.length)) * 100);
            const active = paper.id === activePaperId;
            return (
              <button
                key={paper.id}
                type="button"
                className={active ? 'paper-card paper-card--active' : 'paper-card'}
                onClick={() => setActivePaperId(paper.id)}
              >
                <div className="paper-card__top">
                  <span className="paper-card__code mono">{paper.code}</span>
                  <span className="paper-card__track">{paper.track}</span>
                </div>
                <strong className="paper-card__title">{paper.title}</strong>
                <p className="paper-card__sub">{paper.subtitle}</p>
                <div className="paper-card__foot">
                  <span className="mono">
                    {done}/{paper.questionCount} 题 · 选{paper.mcqCount} / 推{paper.openCount}
                  </span>
                  <span className="mono">{pct}%</span>
                </div>
                <div className="paper-card__bar">
                  <div className="paper-card__fill" style={{ width: `${pct}%` }} />
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* Search bar in search tab */}
      {tab === 'search' && (
        <div className="panel search-panel">
          <input
            type="search"
            className="search-input"
            placeholder="输入题号、定理名、符号、实验问题或教材作者名进行检索，例如：分支点、拉盖尔、刀口、Steck…"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>
      )}

      {/* Accuracy Trend Chart when submissions exist */}
      {recentSubmissions.length > 0 && tab === 'papers' && (
        <section className="panel trend-panel">
          <div className="trend-panel__head">
            <span className="trend-panel__title">整卷交卷正确率走势</span>
            <span className="mono trend-panel__meta">最近 {recentSubmissions.length} 次交卷记录</span>
          </div>
          <svg className="trend-svg" viewBox="0 0 560 92" role="img" aria-label="历史交卷正确率折线图">
            <line x1="28" y1="16" x2="544" y2="16" stroke="var(--color-border)" strokeDasharray="3 3" />
            <line x1="28" y1="46" x2="544" y2="46" stroke="var(--color-border)" strokeDasharray="3 3" />
            <line x1="28" y1="76" x2="544" y2="76" stroke="var(--color-border)" />
            <text x="4" y="20" className="trend-axis mono">100</text>
            <text x="10" y="50" className="trend-axis mono">50</text>
            <text x="16" y="80" className="trend-axis mono">0</text>
            {recentSubmissions.length > 1 && (
              <polyline
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth="2"
                points={recentSubmissions
                  .map((s, i) => {
                    const x = 42 + (i * 488) / Math.max(1, recentSubmissions.length - 1);
                    const y = 76 - (s.accuracyPct / 100) * 60;
                    return `${x},${y}`;
                  })
                  .join(' ')}
              />
            )}
            {recentSubmissions.map((s, i) => {
              const x =
                recentSubmissions.length === 1
                  ? 286
                  : 42 + (i * 488) / Math.max(1, recentSubmissions.length - 1);
              const y = 76 - (s.accuracyPct / 100) * 60;
              return (
                <g key={s.id}>
                  <circle cx={x} cy={y} r="4" fill="var(--color-accent)" />
                  <text x={x} y={y - 8} textAnchor="middle" className="trend-val mono">
                    P{s.paperId}:{s.accuracyPct}%
                  </text>
                </g>
              );
            })}
          </svg>
        </section>
      )}

      {/* Filter Strip & Active Paper Banner */}
      <section className="panel filter-strip">
        <div className="filter-strip__left">
          {tab === 'papers' && activePaper && (
            <div className="active-paper-info">
              <span className="mono active-paper-info__code">{activePaper.code}</span>
              <strong>{activePaper.title}</strong>
            </div>
          )}
          <div className="chip-row">
            {(['ALL', '单选题', '多选题', '推导步题', '实验诊断题'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={typeFilter === t ? 'filter-chip filter-chip--active' : 'filter-chip'}
                onClick={() => setTypeFilter(t)}
              >
                {t === 'ALL' ? '全部题型' : t}
              </button>
            ))}
          </div>
          <div className="chip-row">
            {(['ALL', '基础', '进阶', '困难'] as const).map((d) => (
              <button
                key={d}
                type="button"
                className={diffFilter === d ? 'filter-chip filter-chip--active' : 'filter-chip'}
                onClick={() => setDiffFilter(d)}
              >
                {d === 'ALL' ? '全部难度' : d}
              </button>
            ))}
          </div>
        </div>

        {tab === 'papers' && (
          <div className="filter-strip__actions">
            <button type="button" className="btn btn--primary btn--sm" onClick={handleSubmitActivePaper}>
              <CheckCircle2 size={14} />
              <span>整卷判分交卷</span>
            </button>
            <button type="button" className="btn btn--quiet btn--sm" onClick={handleResetActivePaper}>
              <RotateCcw size={14} />
              <span>重置当前套卷</span>
            </button>
          </div>
        )}
      </section>

      {/* Questions List */}
      <div className="question-list">
        {visibleQuestions.length === 0 ? (
          <div className="panel empty-state">
            <p>当前筛选条件下暂无题目。你可以切换上方套卷、放宽题型筛选，或在刷题后查看错题本与 SRS 复习队列。</p>
          </div>
        ) : (
          visibleQuestions.map((q) => {
            const mcq = isMcq(q);
            const picked = practice.selectedOptions[q.id] || [];
            const submitted = Boolean(practice.submittedKeys[q.id]);
            const isCorrect = mcq && submitted && arraysEqualAsSets(picked, q.answerKeys);
            const isWrong = mcq && submitted && !isCorrect;
            const rating = practice.selfRatings[q.id];
            const showAnswer = Boolean(revealedKeys[q.id]) || (mcq && submitted);
            const bookmarked = Boolean(practice.bookmarkedKeys[q.id]);
            const displayOpts = shuffleOpts ? deterministicShuffle(q.options, `${q.id}-shuffle`) : q.options;

            return (
              <article
                key={q.id}
                id={`q-card-${q.id}`}
                className={
                  highlightId === q.id
                    ? 'panel panel--framed q-card q-card--highlight'
                    : 'panel q-card'
                }
              >
                <header className="q-card__head">
                  <div className="q-card__badges">
                    <span className="q-id mono">{q.id}</span>
                    <span className={`type-badge type-badge--${q.type}`}>{q.type}</span>
                    <span className="meta-chip">{q.moduleTag}</span>
                    <span className="meta-chip">{q.proofNode}</span>
                    <span className={`diff-badge diff-badge--${q.difficulty}`}>{q.difficulty}</span>
                  </div>

                  <div className="q-card__head-actions">
                    {mcq && submitted && (
                      <span className={isCorrect ? 'verdict-pill verdict-pill--ok' : 'verdict-pill verdict-pill--err'}>
                        {isCorrect ? '回答正确' : `答错 · 答案 ${q.answerKeys.join('')}`}
                      </span>
                    )}
                    {!mcq && rating && (
                      <span
                        className={
                          rating === 'mastered'
                            ? 'verdict-pill verdict-pill--ok'
                            : rating === 'fuzzy'
                              ? 'verdict-pill verdict-pill--warn'
                              : 'verdict-pill verdict-pill--err'
                        }
                      >
                        {rating === 'mastered' ? '已掌握' : rating === 'fuzzy' ? '有点模糊' : '已入错题本'}
                      </span>
                    )}

                    <button
                      type="button"
                      className={bookmarked ? 'icon-btn icon-btn--active' : 'icon-btn'}
                      aria-label={bookmarked ? '取消收藏' : '加入收藏夹'}
                      onClick={() =>
                        onChangePractice((prev) => ({
                          ...prev,
                          bookmarkedKeys: { ...prev.bookmarkedKeys, [q.id]: !prev.bookmarkedKeys[q.id] },
                        }))
                      }
                    >
                      <Bookmark size={15} fill={bookmarked ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                </header>

                <h3 className="q-card__title">
                  <RichMathMarkdown content={q.title} inline />
                </h3>

                <div className="q-card__stem">
                  <RichMathMarkdown content={q.stemMarkdown} />
                </div>

                {/* MCQ Options */}
                {mcq && (
                  <div className="q-options">
                    {displayOpts.map((opt) => {
                      const selected = picked.includes(opt.key);
                      const isAns = q.answerKeys.includes(opt.key);
                      let cls = 'opt-btn';
                      if (submitted) {
                        if (isAns) cls += ' opt-btn--correct';
                        else if (selected && !isAns) cls += ' opt-btn--wrong';
                      } else if (selected) {
                        cls += ' opt-btn--selected';
                      }
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          className={cls}
                          onClick={() => handleSelectOption(q, opt.key)}
                        >
                          <span className="opt-btn__key mono">{opt.key}</span>
                          <span className="opt-btn__text">
                            <RichMathMarkdown content={opt.text} inline />
                          </span>
                        </button>
                      );
                    })}

                    {(q.type === '多选题' || mode === 'exam') && !submitted && (
                      <div className="q-mcq-submit">
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          disabled={picked.length === 0}
                          onClick={() => handleSubmitSingleMcq(q)}
                        >
                          提交判断此题
                        </button>
                        {q.type === '多选题' && (
                          <span className="q-hint">多选题可点选多个选项后再点击提交</span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Open Question Scratchpad + Self Rating */}
                {!mcq && (
                  <div className="q-open-box">
                    <textarea
                      className="q-draft-input"
                      rows={3}
                      placeholder="在此写下你的推导思路、关键步骤或实验设计要点（自动保存于本地）…"
                      value={practice.selfDrafts[q.id] || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChangePractice((prev) => ({
                          ...prev,
                          selfDrafts: { ...prev.selfDrafts, [q.id]: val },
                        }));
                      }}
                    />
                    <div className="q-open-actions">
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        onClick={() => setRevealedKeys((r) => ({ ...r, [q.id]: !r[q.id] }))}
                      >
                        {showAnswer ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        <span>{showAnswer ? '收起完整推导' : '展开完整推导与标准答案'}</span>
                      </button>

                      <div className="rating-group">
                        <span className="q-hint">自评：</span>
                        <button
                          type="button"
                          className={rating === 'mastered' ? 'rate-btn rate-btn--ok' : 'rate-btn'}
                          onClick={() => handleRateOpen(q, 'mastered')}
                        >
                          已掌握
                        </button>
                        <button
                          type="button"
                          className={rating === 'fuzzy' ? 'rate-btn rate-btn--warn' : 'rate-btn'}
                          onClick={() => handleRateOpen(q, 'fuzzy')}
                        >
                          有点模糊
                        </button>
                        <button
                          type="button"
                          className={rating === 'missed' ? 'rate-btn rate-btn--err' : 'rate-btn'}
                          onClick={() => handleRateOpen(q, 'missed')}
                        >
                          不会·加错题
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Toolbar beneath options */}
                <div className="q-card__midbar">
                  {mcq && (
                    <button
                      type="button"
                      className="btn btn--quiet btn--sm"
                      onClick={() => setRevealedKeys((r) => ({ ...r, [q.id]: !r[q.id] }))}
                    >
                      {showAnswer ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      <span>{showAnswer ? '隐藏解析' : '直接查看解析与溯源'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn--quiet btn--sm"
                    onClick={() => setOpenNotes((n) => ({ ...n, [q.id]: !n[q.id] }))}
                  >
                    <span>
                      {practice.selfNotes[q.id] ? '编辑个人笔记 · 已记录' : '添加个人笔记'}
                    </span>
                  </button>
                  {isWrong && (
                    <span className="q-wrong-hint">已自动记入错题本并安排 SRS 即时复测</span>
                  )}
                </div>

                {/* Personal Note Box */}
                {openNotes[q.id] && (
                  <div className="q-note-wrap">
                    <textarea
                      className="q-draft-input"
                      rows={2}
                      placeholder="记录易错点、公式记忆法或和导师讨论的问题…"
                      value={practice.selfNotes[q.id] || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChangePractice((prev) => ({
                          ...prev,
                          selfNotes: { ...prev.selfNotes, [q.id]: val },
                        }));
                      }}
                    />
                  </div>
                )}

                {/* Answer & Provenance */}
                {showAnswer && (
                  <div className="q-answer-panel">
                    <div className="q-answer-panel__head">参考答案与完整推导过程</div>
                    <RichMathMarkdown content={q.answerMarkdown} />
                  </div>
                )}

                {/* Provenance Anchors — always directly accessible */}
                <div className="prov-box">
                  <div className="prov-box__head">
                    <BookOpen size={14} />
                    <span>教材 · 讲义 · 文献精准溯源</span>
                    <span className="mono prov-box__count">{q.provenance.length} 处原书直达</span>
                  </div>
                  <div className="prov-grid">
                    {q.provenance.map((anchor, idx) => (
                      <div key={`${q.id}-prov-${idx}`} className="prov-card">
                        <div className="prov-card__top">
                          <span className={`role-chip role-chip--${anchor.role}`}>{anchor.role}</span>
                          <span className="prov-card__page mono">
                            p.{anchor.page} / {anchor.totalPages}
                          </span>
                        </div>
                        <div className="prov-card__title">{anchor.docTitle}</div>
                        <div className="prov-card__why">
                          <RichMathMarkdown content={anchor.whyRelevant} inline />
                        </div>
                        <div className="prov-card__actions">
                          <button
                            type="button"
                            className="btn btn--primary btn--xs"
                            onClick={() => openProvenance(anchor, 'clip')}
                          >
                            <Scissors size={12} />
                            <span>查看原书切片</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn--secondary btn--xs"
                            onClick={() => openProvenance(anchor, 'full')}
                          >
                            <BookOpen size={12} />
                            <span>整页阅读</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
