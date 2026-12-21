import { useEffect, useRef, useState } from 'react';
import { CloudMoon, Eye, EyeOff, KeyRound, Lock, Moon, ShieldCheck, Sun, Waves } from 'lucide-react';
import { THEME_META, type ThemeMode } from '../utils/themeSchedule';
import { unlockVault } from '../utils/cryptoVault';

interface PasswordGateProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onUnlocked: () => void;
}

export function PasswordGate({ theme, onToggleTheme, onUnlocked }: PasswordGateProps) {
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [remember, setRemember] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = password.trim();
    if (!trimmed) {
      setErrorMsg('请输入访问密码。');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    const res = await unlockVault(trimmed, remember);
    setSubmitting(false);
    if (res.ok) {
      setPassword('');
      onUnlocked();
    } else {
      setErrorMsg(res.error || '访问密码不正确，请重试。');
      inputRef.current?.select();
    }
  };

  return (
    <div className="gate-shell">
      <div className="gate-topbar">
        <div className="brand">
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
          <span className="brand__name">光学刷题工作台</span>
        </div>

        <button
          type="button"
          className="theme-cycle-btn"
          aria-label={`当前主题：${THEME_META[theme].label}，点击切换四套主题`}
          title={`当前主题：${THEME_META[theme].label} · 点击循环切换四套主题`}
          onClick={onToggleTheme}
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
      </div>

      <main className="gate-stage">
        <section className="panel panel--framed gate-card" aria-labelledby="gate-title">
          <div className="gate-card__head">
            <span className="gate-lock-badge" aria-hidden="true">
              <Lock size={18} />
            </span>
            <div>
              <h1 id="gate-title" className="gate-card__title">
                输入访问密码以解锁题库与 120 份加密原书切片
              </h1>
              <p className="gate-card__desc">
                站内托管主报告、三篇投稿稿件、65 篇参考文献与 45 份补课教材讲义，全部 PDF 均经 AES-256-GCM 加密，验证密码后于本地浏览器内存中解密渲染。
              </p>
            </div>
          </div>

          <form className="gate-form" onSubmit={handleSubmit}>
            <div className="gate-field">
              <label className="gate-label" htmlFor="vault-password-input">
                工作台访问密码
              </label>
              <div className="gate-input-wrap">
                <input
                  ref={inputRef}
                  id="vault-password-input"
                  type={showPwd ? 'text' : 'password'}
                  className="gate-input mono"
                  autoComplete="current-password"
                  placeholder="请输入科研工作台密码"
                  value={password}
                  disabled={submitting}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={showPwd ? '隐藏密码' : '显示密码'}
                  onClick={() => setShowPwd((v) => !v)}
                >
                  {showPwd ? (
                    <EyeOff size={15} aria-hidden="true" />
                  ) : (
                    <Eye size={15} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <label className="gate-remember">
              <input
                type="checkbox"
                checked={remember}
                disabled={submitting}
                onChange={(e) => setRemember(e.target.checked)}
              />
              <span>记住当前设备解锁状态，可随时在顶栏一键重新锁定</span>
            </label>

            {errorMsg && (
              <div className="gate-error" role="alert">
                {errorMsg}
              </div>
            )}

            <button type="submit" className="btn btn--primary gate-submit" disabled={submitting}>
              <KeyRound size={15} aria-hidden="true" />
              <span>{submitting ? '正在派生密钥并校验…' : '解锁进入刷题与溯源工作台'}</span>
            </button>
          </form>

          <div className="gate-foot">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>PBKDF2-SHA256 210,000 轮密钥派生 + AES-256-GCM 认证加密，仓库与缓存均不保存明文 PDF。</span>
          </div>
        </section>
      </main>
    </div>
  );
}
