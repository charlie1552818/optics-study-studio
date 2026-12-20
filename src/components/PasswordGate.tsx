import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import type { ThemeMode } from '../utils/storage';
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
        <div className="brand-link">
          <span className="brand-stamp" aria-hidden="true">
            OS
          </span>
          <span className="brand-copy">
            <span className="brand-title">光学衍射证明与刷题工作台</span>
            <span className="brand-sub">Optics Study Studio</span>
          </span>
        </div>

        <button
          type="button"
          className="icon-btn"
          aria-label={theme === 'dark' ? '切换浅色纸面模式' : '切换深色炭纸模式'}
          title={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}
          onClick={onToggleTheme}
        >
          {theme === 'dark' ? (
            <Sun size={16} aria-hidden="true" />
          ) : (
            <Moon size={16} aria-hidden="true" />
          )}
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
