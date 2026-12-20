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
import { LibraryView } from './components/LibraryView';
import { MockExamBank, type BankTab } from './components/MockExamBank';
import { PasswordGate } from './components/PasswordGate';
import { ProofMapView } from './components/ProofMapView';
import { ProvenanceDrawer } from './components/ProvenanceDrawer';
import { ProgressRing, SkeletonCards, ToastNotice } from './components/UiPrimitives';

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
    title: '9 套卷 119 道证明与诊断题，支持单题翻页、答题卡、乱序重刷与原书切片溯源',
    icon: BookOpenCheck,
  },
  {
    id: 'proofmap',
    label: '证明链导览',
    shortLabel: '证明链',
    title: '按 A1、A2、A3 命题引理依赖关系逐层跳转刷题与原文定位',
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

function readInitialView(): AppView {
  if (typeof window === 'undefined') return 'mockbank';
  const v = new URLSearchParams(window.location.search).get('view');
  if (v === 'proofmap' || v === 'library' || v === 'mockbank') return v;
  return 'mockbank';
}

type PaletteItem =
  | { kind: 'question'; id: string; title: string; meta: string }
  | { kind: 'paper'; id: number; title: string; meta: string }
  | { kind: 'doc'; id: string; title: string; meta: string };

export function App() {
  const [themeState, setThemeState] = useState<EffectiveThemeResult>(() => loadEffectiveTheme());
  const theme: ThemeMode = themeState.theme;
  const [authReady, setAuthReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [view, setView] = useState<AppView>(() => readInitialView());
  const [dataset, setDataset] = useState<StudyDataset | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [practice, setPractice] = useState<PracticeState>(() => loadPracticeState());
  const [drawerTarget, setDrawerTarget] = useState<DrawerTarget | null>(null);
  const [jumpQuestionId, setJumpQuestionId] = useState<string | null>(null);
  const [seedBankTab, setSeedBankTab] = useState<BankTab | undefined>(undefined);
  const [seedPaperId, setSeedPaperId] = useState<number | undefined>(undefined);
  const [seedJumpNonce, setSeedJumpNonce] = useState(0);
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

  // Sync data-theme + meta theme-color across all 4 themes
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_META[theme].themeColor);
    }
  }, [theme]);

  // Automatic Beijing-time (UTC+8) 4-theme schedule watcher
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
            `北京时间 ${next.scheduled.timeLabel}（${next.scheduled.slotLabel}），已自动切换至：${THEME_META[next.theme].label}`,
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

  // Prompt-type SW update listener
  useEffect(() => {
    const onSwUpdate = (e: Event) => {
      const worker = (e as CustomEvent<{ worker?: ServiceWorker }>).detail?.worker ?? null;
      if (worker) setSwWaitingWorker(worker);
    };
    window.addEventListener('optics-sw-update', onSwUpdate);
    return () => window.removeEventListener('optics-sw-update', onSwUpdate);
  }, []);

  // Scroll state for topbar elevation
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Restore vault session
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

  // Load question bank JSON after unlock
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

  // Global keyboard shortcuts: Ctrl/Cmd+K, ?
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

  // Live topbar progress metrics
  const topbarStats = useMemo(() => {
    const total = dataset?.summary.totalQuestions ?? 119;
    let done = 0;
    let dueSrs = 0;
    const nowTs = Date.now();
    if (dataset) {
      for (const q of dataset.questions) {
        if (
          practice.doneKeys[q.id] ||
          practice.submittedKeys[q.id] ||
          practice.selfRatings[q.id]
        ) {
          done += 1;
        }
        const due = practice.srsNextDue[q.id];
        if (due !== undefined && due <= nowTs) dueSrs += 1;
      }
    }
    const latestAcc =
      practice.paperSubmissions.length > 0
        ? practice.paperSubmissions[practice.paperSubmissions.length - 1].accuracyPct
        : null;
    return { total, done, dueSrs, latestAcc };
  }, [dataset, practice]);

  // Command palette items
  const paletteItems = useMemo<PaletteItem[]>(() => {
    const kw = quickQuery.trim().toLowerCase();
    const out: PaletteItem[] = [];
    if (dataset) {
      dataset.papers
        .filter(
          (p) =>
            !kw ||
            p.code.toLowerCase().includes(kw) ||
            p.title.toLowerCase().includes(kw) ||
            p.track.toLowerCase().includes(kw),
        )
        .slice(0, kw ? 4 : 3)
        .forEach((p) => {
          out.push({
            kind: 'paper',
            id: p.id,
            title: `${p.code} · ${p.title}`,
            meta: `专题套卷 · ${p.track} · ${p.questionCount} 题`,
          });
        });

      dataset.questions
        .filter(
          (q) =>
            !kw ||
            q.id.toLowerCase().includes(kw) ||
            q.title.toLowerCase().includes(kw) ||
            q.moduleTag.toLowerCase().includes(kw) ||
            q.proofNode.toLowerCase().includes(kw),
        )
        .slice(0, kw ? 7 : 4)
        .forEach((q) => {
          out.push({
            kind: 'question',
            id: q.id,
            title: `${q.id} · ${q.title}`,
            meta: `${q.type} · ${q.moduleTag} · ${q.proofNode}`,
          });
        });
    }

    PDF_CATALOG.filter(
      (d) =>
        !kw ||
        d.shortTitle.toLowerCase().includes(kw) ||
        d.title.toLowerCase().includes(kw) ||
        d.authorOrMeta.toLowerCase().includes(kw),
    )
      .slice(0, kw ? 6 : 3)
      .forEach((d) => {
        out.push({
          kind: 'doc',
          id: d.id,
          title: d.shortTitle,
          meta: `加密原书 PDF · ${d.subGroup} · ${d.pages} 页`,
        });
      });

    return out;
  }, [quickQuery, dataset]);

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
      ? `手动切换中（北京时间 ${sch.timeLabel}）`
      : `按北京时间 ${sch.timeLabel} 自动生效（${sch.slotLabel}）`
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
            <span className="brand__mark" aria-hidden="true">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none">
                <path d="M2 12h4M18 12h4" stroke="currentColor" strokeWidth="2" />
                <rect x="7" y="4" width="2.4" height="5.5" fill="currentColor" />
                <rect x="7" y="14.5" width="2.4" height="5.5" fill="currentColor" />
                <path
                  d="M11 12c1.6-5.5 3.1-5.5 4.4 0 1.2 4.5 2.1 4.5 2.6 0"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </span>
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
              aria-label="打开全局快搜与直达（快捷键 Ctrl+K）"
              title="打开全局快搜与直达（Ctrl/⌘ K）"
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
                title="点击前往今日待复习错题"
              >
                今日待复习 {topbarStats.dueSrs} 题
              </button>
            )}

            <button
              type="button"
              className="progress-widget"
              onClick={() => switchView('mockbank')}
              title={`已练习 ${topbarStats.done}/${topbarStats.total} 题`}
            >
              <ProgressRing value={topbarStats.done} max={topbarStats.total} size={20} />
              <span className="progress-widget__text num">
                {topbarStats.done}/{topbarStats.total}
              </span>
              {topbarStats.latestAcc !== null && (
                <>
                  <span className="progress-widget__sep">·</span>
                  <span className="progress-widget__acc num">{topbarStats.latestAcc}%</span>
                </>
              )}
            </button>

            <button
              type="button"
              className="icon-btn topbar-help-btn"
              onClick={() => setShortcutsOpen(true)}
              aria-label="键盘快捷键速查（按 ?）"
              title="键盘快捷键速查（?）"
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
            <SkeletonCards count={4} label="正在加载 119 道光学证明题库与溯源索引…" />
          )}

          {dataset && view === 'mockbank' && (
            <MockExamBank
              dataset={dataset}
              practice={practice}
              onChangePractice={handleChangePractice}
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

      {/* Mobile Bottom Navigation Bar */}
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

      {/* Ctrl+K Command Palette Modal (matching DS Exam Studio) */}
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
                placeholder="搜题号、定理名、A1/A2/A3 专题或 120 份原书 PDF，例如：分支点、拉盖尔、刀口、Steck…"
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
                        <span className="palette-item__title">{item.title}</span>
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
                  ['Ctrl / ⌘ + K', '打开全局快搜与直达面板，直达题目、套卷或 120 份原书 PDF'],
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
