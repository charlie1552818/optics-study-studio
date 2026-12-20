import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  GitBranch,
  Library,
  Lock,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { PDF_CATALOG } from './data/pdfCatalog.generated';
import type { AppView, DrawerTarget, PracticeState, StudyDataset } from './types/study';
import { lockVault, onVaultLock, tryRestoreVaultSession } from './utils/cryptoVault';
import {
  loadPracticeState,
  loadTheme,
  savePracticeState,
  saveTheme,
  type ThemeMode,
} from './utils/storage';
import { LibraryView } from './components/LibraryView';
import { MockExamBank } from './components/MockExamBank';
import { PasswordGate } from './components/PasswordGate';
import { ProofMapView } from './components/ProofMapView';
import { ProvenanceDrawer } from './components/ProvenanceDrawer';

function readInitialView(): AppView {
  if (typeof window === 'undefined') return 'mockbank';
  const v = new URLSearchParams(window.location.search).get('view');
  if (v === 'proofmap' || v === 'library' || v === 'mockbank') return v;
  return 'mockbank';
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [authReady, setAuthReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [view, setView] = useState<AppView>(() => readInitialView());
  const [dataset, setDataset] = useState<StudyDataset | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [practice, setPractice] = useState<PracticeState>(() => loadPracticeState());
  const [drawerTarget, setDrawerTarget] = useState<DrawerTarget | null>(null);
  const [jumpQuestionId, setJumpQuestionId] = useState<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');

  useEffect(() => {
    saveTheme(theme);
  }, [theme]);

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
        setQuickOpen((v) => !v);
      } else if (e.key === 'Escape' && quickOpen) {
        setQuickOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickOpen]);

  const switchView = useCallback((next: AppView) => {
    setView(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', next);
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore history errors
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

  const quickResults = useMemo(() => {
    const kw = quickQuery.trim().toLowerCase();
    if (!kw || !dataset) return { qs: [], docs: [] };
    const qs = dataset.questions
      .filter(
        (q) =>
          q.id.toLowerCase().includes(kw) ||
          q.title.toLowerCase().includes(kw) ||
          q.moduleTag.toLowerCase().includes(kw) ||
          q.proofNode.toLowerCase().includes(kw),
      )
      .slice(0, 8);
    const docs = PDF_CATALOG.filter(
      (d) =>
        d.shortTitle.toLowerCase().includes(kw) ||
        d.title.toLowerCase().includes(kw) ||
        d.authorOrMeta.toLowerCase().includes(kw),
    ).slice(0, 6);
    return { qs, docs };
  }, [quickQuery, dataset]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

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
      <PasswordGate
        theme={theme}
        onToggleTheme={toggleTheme}
        onUnlocked={() => setUnlocked(true)}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar__inner">
          <div className="brand-link" onClick={() => switchView('mockbank')} role="button" tabIndex={0}>
            <span className="brand-stamp" aria-hidden="true">
              OS
            </span>
            <span className="brand-copy">
              <span className="brand-title">光学衍射证明与刷题工作台</span>
              <span className="brand-sub">Optics Study Studio · A1 / A2 / A3</span>
            </span>
          </div>

          <nav className="topnav" aria-label="主功能导航">
            <button
              type="button"
              className={view === 'mockbank' ? 'topnav__btn topnav__btn--active' : 'topnav__btn'}
              onClick={() => switchView('mockbank')}
            >
              <BookOpenCheck size={15} />
              <span>在线刷题</span>
            </button>
            <button
              type="button"
              className={view === 'proofmap' ? 'topnav__btn topnav__btn--active' : 'topnav__btn'}
              onClick={() => switchView('proofmap')}
            >
              <GitBranch size={15} />
              <span>证明链导览</span>
            </button>
            <button
              type="button"
              className={view === 'library' ? 'topnav__btn topnav__btn--active' : 'topnav__btn'}
              onClick={() => switchView('library')}
            >
              <Library size={15} />
              <span>120 份原书直读库</span>
            </button>
          </nav>

          <div className="topbar__actions">
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => setQuickOpen(true)}
              title="全局检索题目与教材文献 (Ctrl+K)"
            >
              <Search size={14} />
              <span className="hide-mobile">全局检索</span>
              <kbd className="kbd mono hide-mobile">Ctrl K</kbd>
            </button>

            <button
              type="button"
              className="icon-btn"
              aria-label={theme === 'dark' ? '切换浅色纸面模式' : '切换深色炭纸模式'}
              onClick={toggleTheme}
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <button
              type="button"
              className="btn btn--quiet btn--sm"
              onClick={() => lockVault()}
              title="锁定加密文档库并清除内存密钥"
            >
              <Lock size={14} />
              <span className="hide-mobile">锁定</span>
            </button>
          </div>
        </div>
      </header>

      <main className="main-stage">
        {dataError && (
          <div className="panel pdf-error-box" role="alert">
            <p className="pdf-error-title">{dataError}</p>
          </div>
        )}

        {!dataset && !dataError && (
          <div className="panel empty-state">正在加载全稿证明题库与溯源索引…</div>
        )}

        {dataset && view === 'mockbank' && (
          <MockExamBank
            dataset={dataset}
            practice={practice}
            onChangePractice={handleChangePractice}
            onOpenDrawer={setDrawerTarget}
            jumpQuestionId={jumpQuestionId}
            onClearJump={() => setJumpQuestionId(null)}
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
      </main>

      <ProvenanceDrawer target={drawerTarget} onClose={() => setDrawerTarget(null)} />

      {/* Mobile Bottom Navigation Bar (< 860px) */}
      <nav className="mobile-bottom-nav" aria-label="移动端底部主导航">
        <button
          type="button"
          className={view === 'mockbank' ? 'mobile-nav-btn mobile-nav-btn--active' : 'mobile-nav-btn'}
          onClick={() => switchView('mockbank')}
        >
          <BookOpenCheck size={18} />
          <span>在线刷题</span>
        </button>
        <button
          type="button"
          className={view === 'proofmap' ? 'mobile-nav-btn mobile-nav-btn--active' : 'mobile-nav-btn'}
          onClick={() => switchView('proofmap')}
        >
          <GitBranch size={18} />
          <span>证明链</span>
        </button>
        <button
          type="button"
          className={view === 'library' ? 'mobile-nav-btn mobile-nav-btn--active' : 'mobile-nav-btn'}
          onClick={() => switchView('library')}
        >
          <Library size={18} />
          <span>原书库</span>
        </button>
      </nav>

      {/* Ctrl+K Quick Jump Modal */}
      {quickOpen && (
        <div className="modal-scrim" onClick={() => setQuickOpen(false)} role="dialog" aria-modal="true">
          <div className="panel panel--framed quick-modal" onClick={(e) => e.stopPropagation()}>
            <div className="quick-modal__bar">
              <Search size={16} />
              <input
                autoFocus
                type="search"
                className="quick-modal__input"
                placeholder="检索 119 道题或 120 份原书 PDF，例如：分支点、帕德、等高弦、刀口、Steck…"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
              />
              <button type="button" className="icon-btn icon-btn--sm" onClick={() => setQuickOpen(false)}>
                <X size={15} />
              </button>
            </div>

            <div className="quick-modal__body">
              {!quickQuery.trim() ? (
                <p className="quick-modal__hint">输入关键词即可快速直达对应证明步题或打开原书 PDF。</p>
              ) : (
                <>
                  {quickResults.qs.length > 0 && (
                    <div className="quick-group">
                      <div className="quick-group__title">匹配题目</div>
                      {quickResults.qs.map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          className="quick-row"
                          onClick={() => {
                            setQuickOpen(false);
                            handleJumpQuestion(q.id);
                          }}
                        >
                          <span className="mono quick-row__id">{q.id}</span>
                          <span className="quick-row__text">{q.title}</span>
                          <span className="meta-chip">{q.type}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {quickResults.docs.length > 0 && (
                    <div className="quick-group">
                      <div className="quick-group__title">匹配原书与文献 PDF</div>
                      {quickResults.docs.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className="quick-row"
                          onClick={() => {
                            setQuickOpen(false);
                            setDrawerTarget({
                              docId: d.id,
                              page: 1,
                              initialMode: 'full',
                            });
                          }}
                        >
                          <span className="mono quick-row__id">{d.pages}p</span>
                          <span className="quick-row__text">{d.shortTitle}</span>
                          <span className="meta-chip">{d.subGroup}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {quickResults.qs.length === 0 && quickResults.docs.length === 0 && (
                    <p className="quick-modal__hint">未找到匹配结果，请更换关键词重试。</p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
