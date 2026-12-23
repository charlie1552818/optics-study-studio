import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpenCheck,
  CloudMoon,
  FileText,
  GitBranch,
  Keyboard,
  Layers,
  Library,
  Lock,
  Moon,
  RefreshCw,
  Search,
  Sun,
  Waves,
  X,
} from 'lucide-react';
import { PDF_CATALOG } from './data/pdfCatalog.generated';
import type { AppView, DrawerTarget, PracticeState, StudyDataset } from './types/study';
import { lockVault, onVaultLock, tryRestoreVaultSession } from './utils/cryptoVault';
import { loadPracticeState, savePracticeState } from './utils/storage';
import {
  THEME_CYCLE,
  THEME_META,
  cycleThemeManually,
  loadEffectiveTheme,
  type EffectiveThemeResult,
  type ThemeMode,
} from './utils/themeSchedule';
import { loadExamDate, saveExamDate } from './utils/examPlanStore';
import {
  applySrsOutcome,
  isSrsDue,
  loadSrsState,
  saveSrsState,
  type SrsStateMap,
} from './utils/srsStore';
import { expandSearchQuery, scoreSmartText } from './utils/smartSearch';
import { isWeChatBrowser } from './utils/wechat';
import {
  buildNotesMarkdown,
  downloadTextFile,
  loadStoredReinforcementMap,
  parseUnifiedBackup,
  saveStoredReinforcementMap,
  serializeUnifiedBackup,
} from './utils/opticsReinforcement';
import { ExamCountdownPopover } from './components/ExamCountdownWidget';
import { LibraryView } from './components/LibraryView';
import { MockExamBank, type BankTab } from './components/MockExamBank';
import { PasswordGate } from './components/PasswordGate';
import { ProofMapView } from './components/ProofMapView';
import { ProvenanceDrawer } from './components/ProvenanceDrawer';
import { RichMathMarkdown } from './components/RichMathMarkdown';
import { SkeletonCards, ToastNotice } from './components/UiPrimitives';
import { WeChatNoticeBanner } from './components/WeChatNoticeBanner';

const NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  shortLabel: string;
  title: string;
  icon: typeof BookOpenCheck;
}> = [
  {
    id: 'mockbank',
    label: '在线刷题',
    shortLabel: '刷题',
    title: '17 套卷 237 道证明、全局流程与全图表考点题，支持单题翻页、答题卡、100 分组卷、错题强化与原书切片溯源',
    icon: BookOpenCheck,
  },
  {
    id: 'proofmap',
    label: '证明链导览',
    shortLabel: '证明链',
    title: '按远场主极大、菲涅尔缺级劈裂与光圈反演的逻辑依赖逐层跳转刷题与原文定位',
    icon: GitBranch,
  },
  {
    id: 'library',
    label: '120 份原书库',
    shortLabel: '原书库',
    title: '站内解密直读主报告、投稿论文、参考文献与补课教材讲义',
    icon: Library,
  },
];

function readInitialParams(): { view: AppView; tab?: BankTab } {
  if (typeof window === 'undefined') return { view: 'mockbank' };
  const params = new URLSearchParams(window.location.search);
  const v = params.get('view');
  const view: AppView =
    v === 'proofmap' || v === 'library' || v === 'mockbank' ? v : 'mockbank';
  const t = params.get('tab');
  const tab: BankTab | undefined =
    t === 'paper' ||
    t === 'core' ||
    t === 'exam100' ||
    t === 'custom' ||
    t === 'srs' ||
    t === 'wrong' ||
    t === 'bookmark' ||
    t === 'browse'
      ? t
      : undefined;
  return { view, tab };
}

type PaletteItem =
  | { kind: 'question'; id: string; title: string; meta: string; score: number }
  | { kind: 'paper'; id: number; title: string; meta: string; score: number }
  | { kind: 'doc'; id: string; title: string; meta: string; score: number };

function OpticsBrandMark() {
  return (
    <span className="brand__mark" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 64 64" fill="none">
        <rect x="2" y="2" width="60" height="60" stroke="currentColor" strokeWidth="4.5" />
        <rect x="10.5" y="10.25" width="4.5" height="9" fill="currentColor" />
        <rect x="10.5" y="26.5" width="4.5" height="11" fill="currentColor" />
        <rect x="10.5" y="44.75" width="4.5" height="9" fill="currentColor" />
        <path d="M 19 16 A 7 7 0 0 1 19 29.5" stroke="currentColor" strokeWidth="4" strokeLinecap="square" />
        <path d="M 27 12 A 14.5 14.5 0 0 1 27 34.5" stroke="currentColor" strokeWidth="4" strokeLinecap="square" />
        <path d="M 19 34.5 A 7 7 0 0 1 19 48" stroke="currentColor" strokeWidth="4" strokeLinecap="square" />
        <path d="M 27 29.5 A 14.5 14.5 0 0 1 27 52" stroke="currentColor" strokeWidth="4" strokeLinecap="square" />
        <rect x="43.25" y="12" width="9.5" height="8" stroke="currentColor" strokeWidth="4" />
        <rect x="38.5" y="26" width="16" height="12" fill="currentColor" />
        <rect x="43.25" y="44" width="9.5" height="8" stroke="currentColor" strokeWidth="4" />
      </svg>
    </span>
  );
}

export function App() {
  const initial = useMemo(() => readInitialParams(), []);
  const [themeState, setThemeState] = useState<EffectiveThemeResult>(() => loadEffectiveTheme());
  const theme: ThemeMode = themeState.theme;
  const [authReady, setAuthReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [view, setView] = useState<AppView>(initial.view);
  const [dataset, setDataset] = useState<StudyDataset | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [practice, setPractice] = useState<PracticeState>(() => loadPracticeState());
  const [srsState, setSrsState] = useState<SrsStateMap>(() => loadSrsState());
  const [examDate, setExamDate] = useState<string>(() => loadExamDate());
  const [wechatDismissed, setWechatDismissed] = useState<boolean>(() => !isWeChatBrowser());
  const [reinfReloadNonce, setReinfReloadNonce] = useState(0);
  const [drawerTarget, setDrawerTarget] = useState<DrawerTarget | null>(null);
  const [jumpQuestionId, setJumpQuestionId] = useState<string | null>(null);
  const [seedBankTab, setSeedBankTab] = useState<BankTab | undefined>(initial.tab);
  const [seedPaperId, setSeedPaperId] = useState<number | undefined>(undefined);
  const [seedJumpNonce, setSeedJumpNonce] = useState(initial.tab ? 1 : 0);
  const [mobileQuizFocus, setMobileQuizFocus] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickActiveIdx, setQuickActiveIdx] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [globalToast, setGlobalToast] = useState<string | null>(null);
  const [swWaitingWorker, setSwWaitingWorker] = useState<ServiceWorker | null>(null);
  const quickInputRef = useRef<HTMLInputElement | null>(null);

  const flashToast = useCallback((msg: string, ms = 2600) => {
    setGlobalToast(msg);
    window.setTimeout(() => setGlobalToast((cur) => (cur === msg ? null : cur)), ms);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_META[theme].themeColor);
    }
  }, [theme]);

  useEffect(() => {
    const syncByBeijingClock = () => {
      const next = loadEffectiveTheme();
      setThemeState((prev) => {
        if (prev.theme !== next.theme) {
          const root = document.documentElement;
          root.classList.add('theme-switching');
          root.setAttribute('data-theme', next.theme);
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => root.classList.remove('theme-switching'));
          });
          flashToast(
            `北京时间 ${next.scheduled.timeLabel} · ${next.scheduled.slotLabel}，已自动切换至：${THEME_META[next.theme].label}`,
            3000,
          );
          return next;
        }
        if (
          prev.isManual !== next.isManual ||
          prev.scheduled.slotKey !== next.scheduled.slotKey ||
          prev.scheduled.timeLabel !== next.scheduled.timeLabel
        ) {
          return next;
        }
        return prev;
      });
    };

    const timerId = window.setInterval(syncByBeijingClock, 20000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncByBeijingClock();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flashToast]);

  const handleToggleTheme = useCallback(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    const next = cycleThemeManually(themeState.theme);
    root.setAttribute('data-theme', next.theme);
    setThemeState(next);
    flashToast(
      next.isManual
        ? `已手动切换至：${THEME_META[next.theme].label}`
        : `已恢复当前北京时间自动主题：${THEME_META[next.theme].label}`,
    );
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => root.classList.remove('theme-switching'));
    });
  }, [themeState.theme, flashToast]);

  useEffect(() => {
    const onSwUpdate = (e: Event) => {
      const worker = (e as CustomEvent<{ worker?: ServiceWorker }>).detail?.worker ?? null;
      if (worker) setSwWaitingWorker(worker);
    };
    window.addEventListener('optics-sw-update', onSwUpdate);
    return () => window.removeEventListener('optics-sw-update', onSwUpdate);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    let active = true;
    tryRestoreVaultSession()
      .then((ok) => {
        if (active) {
          setUnlocked(ok);
          setAuthReady(true);
        }
      })
      .catch(() => {
        if (active) {
          setUnlocked(false);
          setAuthReady(true);
        }
      });
    const unsub = onVaultLock(() => {
      setUnlocked(false);
      setDrawerTarget(null);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    let active = true;
    fetch('./mock-exams.json')
      .then((r) => {
        if (!r.ok) throw new Error(`题库文件加载失败，状态码 ${r.status}`);
        return r.json() as Promise<StudyDataset>;
      })
      .then((d) => {
        if (active) setDataset(d);
      })
      .catch((err) => {
        if (active) setDataError(err instanceof Error ? err.message : '题库加载失败');
      });
    return () => {
      active = false;
    };
  }, [unlocked]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        setQuickOpen((v) => !v);
        return;
      }
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const el = e.target as HTMLElement | null;
        if (
          el &&
          (el.tagName === 'INPUT' ||
            el.tagName === 'TEXTAREA' ||
            el.tagName === 'SELECT' ||
            el.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        setQuickOpen(false);
        setShortcutsOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        if (quickOpen) setQuickOpen(false);
        if (shortcutsOpen) setShortcutsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickOpen, shortcutsOpen]);

  useEffect(() => {
    if (!quickOpen) return;
    setQuickActiveIdx(0);
    window.setTimeout(() => {
      quickInputRef.current?.focus();
      quickInputRef.current?.select();
    }, 20);
  }, [quickOpen]);

  useEffect(() => {
    if (view !== 'mockbank') setMobileQuizFocus(false);
  }, [view]);

  const switchView = useCallback((next: AppView) => {
    setView(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', next);
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore
    }
  }, []);

  const handleChangePractice = useCallback((updater: (prev: PracticeState) => PracticeState) => {
    setPractice((prev) => {
      const next = updater(prev);
      savePracticeState(next);
      return next;
    });
  }, []);

  const handleApplySrsOutcome = useCallback((questionId: string, isCorrect: boolean) => {
    setSrsState((prev) => {
      const next = applySrsOutcome(prev, questionId, isCorrect);
      saveSrsState(next);
      return next;
    });
  }, []);

  const handleChangeExamDate = useCallback((nextDate: string) => {
    setExamDate(nextDate);
    saveExamDate(nextDate);
  }, []);

  const handleExportUnifiedBackup = useCallback(() => {
    const json = serializeUnifiedBackup({
      practice,
      srsState,
      examDate,
      reinforcement: loadStoredReinforcementMap(),
    });
    downloadTextFile(
      `optics-study-backup-${new Date().toISOString().slice(0, 10)}.json`,
      json,
      'application/json;charset=utf-8',
    );
    flashToast('已导出完整进度备份 JSON，含刷题记录、SRS 周期、倒计时与强化队列');
  }, [practice, srsState, examDate, flashToast]);

  const handleImportUnifiedBackup = useCallback(
    (rawText: string): { ok: boolean; message: string } => {
      const parsed = parseUnifiedBackup(rawText);
      if (!parsed.ok) return { ok: false, message: parsed.message };
      if (parsed.practice) {
        setPractice((prev) => {
          const merged: PracticeState = {
            ...prev,
            ...parsed.practice,
            paperRounds: parsed.practice?.paperRounds ?? prev.paperRounds,
            paperSubmissions: parsed.practice?.paperSubmissions ?? prev.paperSubmissions,
          };
          savePracticeState(merged);
          return merged;
        });
      }
      if (parsed.srsState) {
        setSrsState(parsed.srsState);
        saveSrsState(parsed.srsState);
      }
      if (parsed.examDate !== undefined) {
        setExamDate(parsed.examDate);
        saveExamDate(parsed.examDate);
      }
      if (parsed.reinforcement) {
        saveStoredReinforcementMap(parsed.reinforcement);
        setReinfReloadNonce((n) => n + 1);
      }
      return { ok: true, message: parsed.message };
    },
    [],
  );

  const handleExportNotesMd = useCallback(() => {
    if (!dataset) {
      flashToast('题库尚未加载完成，请稍后重试');
      return;
    }
    const notedCount = dataset.questions.filter(
      (q) =>
        (practice.selfDrafts[q.id] || practice.selfNotes[q.id] || '').trim().length > 0 ||
        Boolean(practice.bookmarkedKeys[q.id]),
    ).length;
    if (notedCount === 0) {
      flashToast('当前还没有推导草稿笔记或收藏题目');
      return;
    }
    const md = buildNotesMarkdown(dataset.questions, practice, dataset.papers);
    downloadTextFile(`optics-study-notes-${new Date().toISOString().slice(0, 10)}.md`, md);
    flashToast(`已导出 ${notedCount} 道题的个人笔记与收藏 Markdown`);
  }, [dataset, practice, flashToast]);

  const handlePrintNotes = useCallback(() => {
    if (!dataset) {
      flashToast('题库尚未加载完成，请稍后重试');
      return;
    }
    const noted = dataset.questions.filter(
      (q) =>
        (practice.selfDrafts[q.id] || practice.selfNotes[q.id] || '').trim().length > 0 ||
        Boolean(practice.bookmarkedKeys[q.id]),
    );
    if (noted.length === 0) {
      flashToast('当前还没有可打印的个人笔记或收藏题目');
      return;
    }
    const win = window.open('', '_blank');
    if (!win) {
      flashToast('浏览器拦截了打印窗口，可改用「导出笔记 MD」');
      return;
    }
    const escapeHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const bodyHtml = noted
      .map((q, idx) => {
        const note = (practice.selfDrafts[q.id] || practice.selfNotes[q.id] || '').trim();
        return `<section style="margin-bottom:18px;padding-bottom:12px;border-bottom:1px solid #ddd;">
          <h3 style="margin:0 0 6px;font-size:15px;">${idx + 1}. [${escapeHtml(q.id)}] ${escapeHtml(q.title)}</h3>
          <div style="font-size:13px;color:#333;white-space:pre-wrap;margin-bottom:6px;">${escapeHtml(q.stemMarkdown)}</div>
          ${note ? `<div style="background:#f8f5ee;padding:8px 10px;border-left:3px solid #1c1b18;font-size:13px;white-space:pre-wrap;"><strong>我的笔记：</strong>\n${escapeHtml(note)}</div>` : ''}
        </section>`;
      })
      .join('');
    win.document.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>光学刷题笔记打印稿</title></head>
      <body style="font-family:system-ui,-apple-system,sans-serif;max-width:780px;margin:24px auto;padding:0 16px;color:#111;">
        <h1 style="font-size:20px;margin-bottom:4px;">光学衍射刷题笔记与收藏汇总</h1>
        <p style="font-size:12px;color:#666;margin-top:0;">打印日期：${new Date().toISOString().slice(0, 10)} · 共 ${noted.length} 题</p>
        ${bodyHtml}
      </body></html>`);
    win.document.close();
    win.focus();
    window.setTimeout(() => win.print(), 200);
  }, [dataset, practice, flashToast]);

  const handleJumpQuestion = useCallback(
    (qid: string) => {
      switchView('mockbank');
      setJumpQuestionId(qid);
    },
    [switchView],
  );

  const handleJumpToSrs = useCallback(() => {
    switchView('mockbank');
    setSeedBankTab('srs');
    setSeedJumpNonce((n) => n + 1);
  }, [switchView]);

  const handleJumpToPaper = useCallback(
    (paperId: number) => {
      switchView('mockbank');
      setSeedBankTab('paper');
      setSeedPaperId(paperId);
      setSeedJumpNonce((n) => n + 1);
    },
    [switchView],
  );

  // Live topbar progress, SRS due count, and weakest track stats
  const topbarStats = useMemo(() => {
    const total = dataset?.summary.totalQuestions ?? 237;
    let done = 0;
    let dueSrs = 0;
    const nowTs = Date.now();
    let weakTracksCount = 0;
    let weakestTrackLabel = 'Paper 01 · 基础引理';
    let weakestPaperId = dataset?.papers[0]?.id ?? 1;
    let remainingSetsCount = dataset?.papers.length ?? 17;

    if (dataset) {
      for (const q of dataset.questions) {
        if (
          practice.doneKeys[q.id] ||
          practice.submittedKeys[q.id] ||
          practice.selfRatings[q.id]
        ) {
          done += 1;
        }
        if (isSrsDue(srsState[q.id], nowTs)) {
          dueSrs += 1;
        }
      }

      let lowestRatio = 2;
      let remSets = 0;
      const trackStats = new Map<string, { done: number; total: number; firstPaperId: number }>();
      for (const p of dataset.papers) {
        const pDone = p.questionIds.filter(
          (id) =>
            Boolean(practice.doneKeys[id]) ||
            Boolean(practice.submittedKeys[id]) ||
            Boolean(practice.selfRatings[id]),
        ).length;
        if (pDone < p.questionCount) remSets += 1;
        const prev = trackStats.get(p.track) ?? { done: 0, total: 0, firstPaperId: p.id };
        prev.done += pDone;
        prev.total += p.questionCount;
        trackStats.set(p.track, prev);
      }
      remainingSetsCount = remSets;
      for (const [track, st] of trackStats.entries()) {
        const ratio = st.total > 0 ? st.done / st.total : 1;
        if (ratio < 0.8) weakTracksCount += 1;
        if (ratio < lowestRatio) {
          lowestRatio = ratio;
          weakestTrackLabel = track;
          weakestPaperId = st.firstPaperId;
        }
      }
    }

    const latestAcc =
      practice.paperSubmissions.length > 0
        ? `${practice.paperSubmissions[practice.paperSubmissions.length - 1].accuracyPct}%`
        : '—';

    return {
      total,
      done,
      dueSrs,
      latestAcc,
      weakTracksCount,
      weakestTrackLabel,
      weakestPaperId,
      remainingSetsCount,
    };
  }, [dataset, practice, srsState]);

  const paletteExpanded = useMemo(() => expandSearchQuery(quickQuery), [quickQuery]);

  const paletteItems = useMemo<PaletteItem[]>(() => {
    const hasQuery = paletteExpanded.terms.length > 0;
    const out: PaletteItem[] = [];
    if (dataset) {
      dataset.papers
        .map((p) => ({
          p,
          score: hasQuery
            ? scoreSmartText(`${p.code} ${p.title} ${p.subtitle} ${p.track}`, paletteExpanded)
            : 3,
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.p.id - b.p.id)
        .slice(0, hasQuery ? 4 : 3)
        .forEach(({ p, score }) => {
          out.push({
            kind: 'paper',
            id: p.id,
            title: `${p.code} · ${p.title}`,
            meta: `专题套卷 · ${p.track} · ${p.questionCount} 题`,
            score,
          });
        });

      dataset.questions
        .map((q) => ({
          q,
          score: hasQuery
            ? scoreSmartText(
                `${q.id} ${q.title} ${q.moduleTag} ${q.proofNode} ${q.stemMarkdown}`,
                paletteExpanded,
              )
            : 3,
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, hasQuery ? 7 : 4)
        .forEach(({ q, score }) => {
          out.push({
            kind: 'question',
            id: q.id,
            title: `${q.id} · ${q.title}`,
            meta: `${q.type} · ${q.moduleTag} · ${q.proofNode}`,
            score,
          });
        });
    }

    PDF_CATALOG.map((d) => ({
      d,
      score: hasQuery
        ? scoreSmartText(`${d.shortTitle} ${d.title} ${d.authorOrMeta} ${d.subGroup}`, paletteExpanded)
        : 3,
    }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, hasQuery ? 6 : 3)
      .forEach(({ d, score }) => {
        out.push({
          kind: 'doc',
          id: d.id,
          title: d.shortTitle,
          meta: `加密原书 PDF · ${d.subGroup} · ${d.pages} 页`,
          score,
        });
      });

    return out;
  }, [paletteExpanded, dataset]);

  useEffect(() => {
    setQuickActiveIdx(0);
  }, [quickQuery]);

  const runPaletteItem = useCallback(
    (item: PaletteItem) => {
      setQuickOpen(false);
      if (item.kind === 'question') {
        handleJumpQuestion(item.id);
      } else if (item.kind === 'paper') {
        handleJumpToPaper(item.id);
      } else {
        setDrawerTarget({ docId: item.id, page: 1, initialMode: 'full' });
      }
    },
    [handleJumpQuestion, handleJumpToPaper],
  );

  useEffect(() => {
    if (!quickOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setQuickActiveIdx((i) => Math.min(Math.max(0, paletteItems.length - 1), i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setQuickActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && paletteItems[quickActiveIdx]) {
        e.preventDefault();
        runPaletteItem(paletteItems[quickActiveIdx]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quickOpen, paletteItems, quickActiveIdx, runPaletteItem]);

  const isMac =
    typeof navigator !== 'undefined' &&
    /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

  if (!authReady) {
    return (
      <div className="gate-shell">
        <main className="gate-stage">
          <div className="panel gate-card">正在检查本地会话密钥状态…</div>
        </main>
      </div>
    );
  }

  if (!unlocked) {
    return (
      <>
        <ToastNotice message={globalToast} />
        <PasswordGate
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onUnlocked={() => setUnlocked(true)}
        />
      </>
    );
  }

  const nextTheme = THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length];
  const sch = themeState.scheduled;
  const themeTooltip = `当前：${THEME_META[theme].label} · ${
    themeState.isManual
      ? `手动切换中，北京时间 ${sch.timeLabel}`
      : `按北京时间 ${sch.timeLabel} 自动生效，${sch.slotLabel}`
  } · 点击切换至「${THEME_META[nextTheme].short}」`;

  return (
    <div className={mobileQuizFocus ? 'app-shell app-shell--quiz-focus' : 'app-shell'}>
      <ToastNotice message={globalToast} />

      <a className="skip-link" href="#main-workspace">
        跳至光学刷题工作区
      </a>

      <header className={scrolled ? 'topbar topbar--scrolled' : 'topbar'}>
        <div className="topbar__inner">
          <a
            href="?view=mockbank"
            className="brand"
            onClick={(e) => {
              e.preventDefault();
              switchView('mockbank');
            }}
          >
            <OpticsBrandMark />
            <span className="brand__name">光学刷题工作台</span>
          </a>

          <nav className="primary-tabs" role="tablist" aria-label="主视图导航">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const selected = view === item.id;
              return (
                <button
                  key={item.id}
                  id={`tab-${item.id}`}
                  type="button"
                  role="tab"
                  className="primary-tab"
                  aria-selected={selected}
                  aria-controls={`panel-${item.id}`}
                  title={item.title}
                  onClick={() => switchView(item.id)}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span className="primary-tab__full">{item.label}</span>
                  <span className="primary-tab__short">{item.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          <div className="topbar__actions">
            <button
              type="button"
              className="topbar-search-btn"
              onClick={() => setQuickOpen(true)}
              aria-label="打开全局快搜与直达，快捷键 Ctrl+K"
              title="打开全局快搜与直达，支持中英文同义词与缩写"
            >
              <Search size={15} aria-hidden="true" />
              <span className="topbar-search-btn__label">搜索</span>
              <kbd className="kbd-hint">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
            </button>

            {topbarStats.dueSrs > 0 && (
              <button
                type="button"
                className="srs-due-pill num"
                onClick={handleJumpToSrs}
                title="点击前往今日到期复习错题"
              >
                今日待复习 {topbarStats.dueSrs} 题
              </button>
            )}

            <ExamCountdownPopover
              doneCount={topbarStats.done}
              totalQuestions={topbarStats.total}
              latestRoundAcc={topbarStats.latestAcc}
              examDate={examDate}
              onChangeExamDate={handleChangeExamDate}
              weakTracksCount={topbarStats.weakTracksCount}
              weakestTrackLabel={topbarStats.weakestTrackLabel}
              remainingSetsCount={topbarStats.remainingSetsCount}
              dueSrsCount={topbarStats.dueSrs}
              onJumpToWeakest={() => handleJumpToPaper(topbarStats.weakestPaperId)}
              onJumpToProofMap={() => switchView('proofmap')}
              onExportNotesMd={handleExportNotesMd}
              onPrintNotes={handlePrintNotes}
              onExportBackup={handleExportUnifiedBackup}
            />

            <button
              type="button"
              className="icon-btn topbar-help-btn"
              onClick={() => setShortcutsOpen(true)}
              aria-label="键盘快捷键速查"
              title="键盘快捷键速查"
            >
              <Keyboard size={16} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="theme-cycle-btn"
              onClick={handleToggleTheme}
              aria-label={themeTooltip}
              title={themeTooltip}
            >
              {theme === 'suncoast' ? (
                <Waves size={16} aria-hidden="true" />
              ) : theme === 'suncoast-dark' ? (
                <CloudMoon size={16} aria-hidden="true" />
              ) : theme === 'light' ? (
                <Sun size={16} aria-hidden="true" />
              ) : (
                <Moon size={16} aria-hidden="true" />
              )}
              <span className="theme-cycle-btn__label">{THEME_META[theme].short}</span>
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={() => lockVault()}
              aria-label="锁定加密文档库"
              title="锁定加密文档库并清除内存密钥"
            >
              <Lock size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <WeChatNoticeBanner
        visible={!wechatDismissed}
        onDismiss={() => setWechatDismissed(true)}
        onExportBackup={handleExportUnifiedBackup}
      />

      <main id="main-workspace" className="workspace">
        <div
          id={`panel-${view}`}
          role="tabpanel"
          aria-labelledby={`tab-${view}`}
          className="workspace__panel"
        >
          {dataError && (
            <div className="panel pdf-error-box" role="alert">
              <p className="pdf-error-title">{dataError}</p>
            </div>
          )}

          {!dataset && !dataError && view !== 'library' && (
            <SkeletonCards count={4} label="正在加载 237 道光学题库与原图溯源索引…" />
          )}

          {dataset && view === 'mockbank' && (
            <MockExamBank
              dataset={dataset}
              practice={practice}
              srsState={srsState}
              onChangePractice={handleChangePractice}
              onApplySrsOutcome={handleApplySrsOutcome}
              onExportUnifiedBackup={handleExportUnifiedBackup}
              onImportUnifiedBackup={handleImportUnifiedBackup}
              reinfReloadNonce={reinfReloadNonce}
              onOpenDrawer={setDrawerTarget}
              jumpQuestionId={jumpQuestionId}
              onClearJump={() => setJumpQuestionId(null)}
              initialTab={seedBankTab}
              initialPaperId={seedPaperId}
              initialJumpNonce={seedJumpNonce}
              onQuizFocusChange={setMobileQuizFocus}
            />
          )}

          {dataset && view === 'proofmap' && (
            <ProofMapView
              dataset={dataset}
              practice={practice}
              onJumpQuestion={handleJumpQuestion}
              onOpenDrawer={setDrawerTarget}
            />
          )}

          {view === 'library' && <LibraryView />}
        </div>
      </main>

      <nav className="mobile-bottom-nav" role="tablist" aria-label="移动端主导航">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const selected = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              className="mobile-bottom-nav__btn"
              aria-selected={selected}
              aria-controls={`panel-${item.id}`}
              onClick={() => switchView(item.id)}
            >
              <Icon size={20} aria-hidden="true" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      <ProvenanceDrawer target={drawerTarget} onClose={() => setDrawerTarget(null)} />

      {/* Ctrl+K Command Palette Modal with Smart Optics Synonym Search */}
      {quickOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="全局快速检索与跳转"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuickOpen(false);
          }}
        >
          <div className="palette-modal">
            <div className="palette-modal__head">
              <Search size={17} className="search-field__icon" aria-hidden="true" />
              <input
                ref={quickInputRef}
                type="search"
                className="palette-modal__input"
                placeholder="搜题号、定理名、关键词或 120 份原书 PDF，例如：sinc、刀口、舒尔补、Steck…"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
              />
              {quickQuery && (
                <button
                  type="button"
                  className="icon-btn icon-btn--xs"
                  aria-label="清空搜索"
                  onClick={() => setQuickQuery('')}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
              <button type="button" className="btn btn--ghost btn--xs" onClick={() => setQuickOpen(false)}>
                ESC
              </button>
            </div>

            {paletteExpanded.expandedAliases.length > 0 && (
              <div className="smart-alias-hint" style={{ margin: '8px 14px 4px' }}>
                <span>已自动扩展同义词与缩写：</span>
                {paletteExpanded.expandedAliases.slice(0, 4).map((al) => (
                  <span key={al} className="badge badge--accent badge--xs">
                    {al}
                  </span>
                ))}
              </div>
            )}

            <div className="palette-modal__list" role="listbox" aria-label="快捷跳转结果">
              {paletteItems.length === 0 ? (
                <div className="combobox__empty">未找到匹配结果，请更换关键词重试</div>
              ) : (
                paletteItems.map((item, idx) => {
                  const active = idx === quickActiveIdx;
                  return (
                    <button
                      key={`${item.kind}-${item.id}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={active ? 'palette-item palette-item--active' : 'palette-item'}
                      onMouseEnter={() => setQuickActiveIdx(idx)}
                      onClick={() => runPaletteItem(item)}
                    >
                      <span className="palette-item__icon" aria-hidden="true">
                        {item.kind === 'paper' ? (
                          <Layers size={15} />
                        ) : item.kind === 'question' ? (
                          <BookOpenCheck size={15} />
                        ) : (
                          <FileText size={15} />
                        )}
                      </span>
                      <span className="palette-item__body">
                        <span className="palette-item__title">
                          <RichMathMarkdown content={item.title} inline />
                        </span>
                        <span className="palette-item__meta">{item.meta}</span>
                      </span>
                      <ArrowRight size={14} className="palette-item__go" aria-hidden="true" />
                    </button>
                  );
                })
              )}
            </div>

            <footer className="palette-modal__foot">
              <span>↑ ↓ 选择 · Enter 跳转 · Esc 关闭</span>
            </footer>
          </div>
        </div>
      )}

      {/* Shortcuts Help Modal */}
      {shortcutsOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="键盘快捷键速查"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShortcutsOpen(false);
          }}
        >
          <div className="shortcuts-modal">
            <header className="shortcuts-modal__head">
              <div className="btn-group">
                <Keyboard size={17} aria-hidden="true" />
                <strong>键盘快捷键速查</strong>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn--sm"
                aria-label="关闭快捷键弹窗"
                onClick={() => setShortcutsOpen(false)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>
            <div className="shortcuts-modal__body">
              {(
                [
                  ['Ctrl / ⌘ + K', '打开全局快搜与直达面板，支持中英文同义词、拼音缩写与 120 份原书 PDF'],
                  ['?', '打开或关闭键盘快捷键速查弹窗'],
                  ['A – D 或 1 – 4', '单题刷题模式下快速选择当前题选项'],
                  ['← / →', '切换上一题或下一题'],
                  ['Esc', '关闭当前弹窗、原书溯源抽屉或移动端答题卡'],
                ] as Array<[string, string]>
              ).map(([keys, desc]) => (
                <div key={keys} className="shortcut-row">
                  <kbd className="kbd-hint shortcut-row__key">{keys}</kbd>
                  <span className="shortcut-row__desc">{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Prompt-type SW Update Toast */}
      {swWaitingWorker && (
        <div className="sw-update-toast no-print" role="status" aria-live="polite">
          <span>发现新版本内容已就绪</span>
          <button
            type="button"
            className="btn btn--primary btn--xs"
            onClick={() => swWaitingWorker.postMessage({ type: 'SKIP_WAITING' })}
          >
            <RefreshCw size={13} aria-hidden="true" />
            <span>点击刷新</span>
          </button>
          <button
            type="button"
            className="icon-btn icon-btn--xs"
            aria-label="稍后刷新"
            onClick={() => setSwWaitingWorker(null)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
