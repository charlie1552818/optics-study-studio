import { useEffect, useRef, useState } from 'react';
import { acquirePdfDocEntry, evictPdfDoc } from '../utils/pdfEngine';
import type { VaultLoadProgress } from '../utils/cryptoVault';

interface EncryptedPdfRegionClipProps {
  pdfUrl: string;
  pageNum: number;
  y0: number;
  y1: number;
  zoom?: number;
  docTitle: string;
}

function formatMb(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${mb.toFixed(1)} MB` : `${mb.toFixed(2)} MB`;
}

export function EncryptedPdfRegionClip({
  pdfUrl,
  pageNum,
  y0,
  y1,
  zoom = 1,
  docTitle,
}: EncryptedPdfRegionClipProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);
  const [progress, setProgress] = useState<VaultLoadProgress>({
    phase: 'engine',
    loaded: 0,
    total: 0,
  });

  useEffect(() => {
    let cancelled = false;
    let activeTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let unsub: (() => void) | null = null;

    setStatus('loading');
    setErrorMsg('');

    (async () => {
      try {
        const entry = acquirePdfDocEntry(pdfUrl);
        setProgress(entry.progress);
        const onProg = (p: VaultLoadProgress) => {
          if (!cancelled) setProgress(p);
        };
        entry.listeners.add(onProg);
        unsub = () => entry.listeners.delete(onProg);

        const doc = await entry.promise;
        if (cancelled) return;

        const safePage = Math.max(1, Math.min(doc.numPages, pageNum));
        const page = await doc.getPage(safePage);
        if (cancelled) return;

        const canvas = canvasRef.current;
        const host = hostRef.current;
        if (!canvas || !host) return;

        const baseVp = page.getViewport({ scale: 1 });
        const safeY0 = Math.max(0, Math.min(0.95, y0));
        const safeY1 = Math.max(safeY0 + 0.08, Math.min(1, y1));
        const x0 = 0.02;
        const x1 = 0.98;

        const cropX = x0 * baseVp.width;
        const cropY = safeY0 * baseVp.height;
        const cropW = (x1 - x0) * baseVp.width;
        const cropH = (safeY1 - safeY0) * baseVp.height;

        const availW = Math.max(300, host.clientWidth - 4);
        const cssScale = Math.max(0.65, (availW / cropW) * zoom);
        const rawDpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2.5);
        const maxSide = 4400;
        const capFactor = Math.min(1, maxSide / Math.max(cropW * cssScale * rawDpr, cropH * cssScale * rawDpr, 1));
        const renderScale = cssScale * rawDpr * capFactor;

        const pxW = Math.max(1, Math.ceil(cropW * renderScale));
        const pxH = Math.max(1, Math.ceil(cropH * renderScale));
        canvas.width = pxW;
        canvas.height = pxH;
        canvas.style.width = `${Math.max(1, Math.floor(cropW * cssScale))}px`;
        canvas.style.height = `${Math.max(1, Math.floor(cropH * cssScale))}px`;

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, pxW, pxH);

        const viewport = page.getViewport({ scale: renderScale });
        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform: [1, 0, 0, 1, -cropX * renderScale, -cropY * renderScale],
          background: 'rgb(255, 255, 255)',
        });
        activeTask = task;
        await task.promise;
        if (!cancelled) {
          setStatus('ready');
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '原书切片渲染失败';
        if (msg.toLowerCase().includes('cancel')) return;
        setErrorMsg(msg);
        setStatus('error');
      } finally {
        if (unsub) unsub();
      }
    })();

    return () => {
      cancelled = true;
      if (unsub) unsub();
      if (activeTask) {
        try {
          activeTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfUrl, pageNum, y0, y1, zoom, retryNonce]);

  const progressText =
    progress.phase === 'downloading' && progress.total > 0
      ? `正在加载原书密文 ${formatMb(progress.loaded)} / ${formatMb(progress.total)}`
      : progress.phase === 'decrypting'
        ? '正在本地内存解密原书…'
        : `正在渲染第 ${pageNum} 页定理切片…`;

  return (
    <div ref={hostRef} className="clip-stage">
      {status === 'loading' && (
        <div className="clip-loading" role="status" aria-live="polite">
          <div className="skeleton-line" style={{ width: '64%' }} />
          <div className="skeleton-line" style={{ width: '92%' }} />
          <div className="skeleton-line" style={{ width: '78%' }} />
          <span className="clip-loading__label mono">{progressText}</span>
        </div>
      )}

      {status === 'error' && (
        <div className="pdf-error-box" role="alert">
          <p className="pdf-error-title">切片加载失败：{errorMsg}</p>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => {
              evictPdfDoc(pdfUrl);
              setRetryNonce((n) => n + 1);
            }}
          >
            重试加载
          </button>
        </div>
      )}

      <canvas
        ref={canvasRef}
        aria-label={`${docTitle} 第 ${pageNum} 页原书切片`}
        className={status === 'ready' ? 'clip-canvas' : 'clip-canvas clip-canvas--loading'}
      />
    </div>
  );
}
