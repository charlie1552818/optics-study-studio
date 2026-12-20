import { useEffect, useRef, useState } from 'react';
import {
  createDecryptedPdfBlobUrl,
  revokeDecryptedPdfBlobUrl,
  type VaultLoadProgress,
} from '../utils/cryptoVault';
import { acquirePdfDocEntry, evictPdfDoc, hasCachedPdfDoc } from '../utils/pdfEngine';

function formatMb(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${mb.toFixed(1)} MB` : `${mb.toFixed(2)} MB`;
}

interface EncryptedPdfCanvasProps {
  pdfUrl: string;
  pageNum: number;
  zoom: number;
  docTitle: string;
  nativeFallback: boolean;
  onToggleNative: (next: boolean) => void;
  onLoadedPageCount?: (count: number) => void;
}

export function EncryptedPdfCanvas({
  pdfUrl,
  pageNum,
  zoom,
  docTitle,
  nativeFallback,
  onToggleNative,
  onLoadedPageCount,
}: EncryptedPdfCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderedDocRef = useRef<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [progress, setProgress] = useState<VaultLoadProgress>({
    phase: 'engine',
    loaded: 0,
    total: 0,
  });
  const [reloadNonce, setReloadNonce] = useState(0);
  const [nativeBlobUrl, setNativeBlobUrl] = useState<string | null>(null);
  const [nativeError, setNativeError] = useState<string | null>(null);
  const [stageWidth, setStageWidth] = useState<number>(0);

  useEffect(() => {
    if (nativeFallback) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const styles = window.getComputedStyle(wrap);
      const padX =
        (Number.parseFloat(styles.paddingLeft) || 0) +
        (Number.parseFloat(styles.paddingRight) || 0);
      return Math.max(280, Math.floor(wrap.clientWidth - padX - 4));
    };
    setStageWidth(measure());
    let timer: number | null = null;
    const obs = new ResizeObserver(() => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => setStageWidth(measure()), 90);
    });
    obs.observe(wrap);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      obs.disconnect();
    };
  }, [nativeFallback]);

  useEffect(() => {
    if (!nativeFallback) {
      setNativeBlobUrl(null);
      setNativeError(null);
      return;
    }
    let cancelled = false;
    let created: string | null = null;
    createDecryptedPdfBlobUrl(pdfUrl)
      .then((u) => {
        if (cancelled) {
          revokeDecryptedPdfBlobUrl(u);
          return;
        }
        created = u;
        setNativeBlobUrl(u);
      })
      .catch((err) => {
        if (!cancelled) setNativeError(err instanceof Error ? err.message : '原生预览解密失败');
      });
    return () => {
      cancelled = true;
      if (created) revokeDecryptedPdfBlobUrl(created);
    };
  }, [nativeFallback, pdfUrl, reloadNonce]);

  useEffect(() => {
    if (nativeFallback) return;
    let cancelled = false;
    let activeTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let scratchCanvas: HTMLCanvasElement | null = null;
    let unsub: (() => void) | null = null;
    let overlayTimer: number | null = null;

    const sameDoc = renderedDocRef.current === pdfUrl && hasCachedPdfDoc(pdfUrl);
    if (!sameDoc) {
      setStatus('loading');
    } else {
      overlayTimer = window.setTimeout(() => {
        if (!cancelled) setStatus('loading');
      }, 320);
    }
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
        onLoadedPageCount?.(doc.numPages);
        setProgress((prev) => ({ ...prev, phase: 'rendering' }));

        const safePage = Math.max(1, Math.min(doc.numPages, pageNum));
        const page = await doc.getPage(safePage);
        if (cancelled) return;

        const canvas = canvasRef.current;
        const wrap = wrapRef.current;
        if (!canvas || !wrap) return;

        const baseVp = page.getViewport({ scale: 1 });
        const availW = stageWidth > 0 ? stageWidth : Math.max(280, wrap.clientWidth - 32);
        const baseDisplayW = Math.min(availW, 1020);
        const fitScale = (baseDisplayW / baseVp.width) * zoom;
        const viewport = page.getViewport({ scale: fitScale });

        const dpr = Math.max(1, window.devicePixelRatio || 1);
        const cssW = Math.round(viewport.width * dpr) / dpr;
        const cssH = Math.round(viewport.height * dpr) / dpr;
        const desiredScale = dpr <= 1.05 ? 2.5 : Math.min(dpr * 1.8, 3.2);
        const maxSide = 4800;
        const outputScale = Math.max(1, Math.min(desiredScale, maxSide / Math.max(cssW, cssH, 1)));

        const backingW = Math.max(1, Math.round(cssW * outputScale));
        const backingH = Math.max(1, Math.round(cssH * outputScale));
        const transform = [backingW / viewport.width, 0, 0, backingH / viewport.height, 0, 0];

        const scratch = document.createElement('canvas');
        scratch.width = backingW;
        scratch.height = backingH;
        scratchCanvas = scratch;
        const sctx = scratch.getContext('2d', { alpha: false });
        if (!sctx) return;

        const task = page.render({
          canvas: scratch,
          canvasContext: sctx,
          viewport,
          transform,
          background: 'rgb(255, 255, 255)',
        });
        activeTask = task;
        await task.promise;
        if (cancelled) return;

        canvas.width = backingW;
        canvas.height = backingH;
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return;
        ctx.drawImage(scratch, 0, 0);

        renderedDocRef.current = pdfUrl;
        if (!cancelled) setStatus('ready');
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '页面渲染失败';
        if (msg.toLowerCase().includes('cancel')) return;
        setErrorMsg(msg);
        setStatus('error');
      } finally {
        if (overlayTimer !== null) window.clearTimeout(overlayTimer);
        if (unsub) unsub();
        if (scratchCanvas) {
          scratchCanvas.width = 0;
          scratchCanvas.height = 0;
        }
      }
    })();

    return () => {
      cancelled = true;
      if (overlayTimer !== null) window.clearTimeout(overlayTimer);
      if (unsub) unsub();
      if (activeTask) {
        try {
          activeTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfUrl, pageNum, zoom, stageWidth, reloadNonce, nativeFallback, onLoadedPageCount]);

  const handleRetry = () => {
    evictPdfDoc(pdfUrl);
    onToggleNative(false);
    setReloadNonce((n) => n + 1);
  };

  if (nativeFallback) {
    return (
      <div className="pdf-stage pdf-stage--native">
        <div className="pdf-native-strip">
          <span>浏览器原生预览，本地内存已解密，第 {pageNum} 页</span>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => onToggleNative(false)}
          >
            切回高清画布
          </button>
        </div>
        {nativeError ? (
          <div className="pdf-error-box" role="alert">
            <p className="pdf-error-title">{nativeError}</p>
            <button type="button" className="btn btn--primary btn--sm" onClick={handleRetry}>
              重试解密
            </button>
          </div>
        ) : nativeBlobUrl ? (
          <iframe
            key={`${nativeBlobUrl}#${pageNum}`}
            title={`${docTitle} 第 ${pageNum} 页原生预览`}
            className="pdf-native-iframe"
            src={`${nativeBlobUrl}#page=${pageNum}&view=FitH`}
          />
        ) : (
          <div className="pdf-overlay">
            <div className="pdf-load-box">正在解密并准备原生预览…</div>
          </div>
        )}
      </div>
    );
  }

  const pct =
    progress.phase === 'decrypting' || progress.phase === 'parsing' || progress.phase === 'rendering'
      ? 100
      : progress.total > 0
        ? Math.min(99, Math.round((progress.loaded / progress.total) * 100))
        : null;

  const label =
    progress.phase === 'rendering'
      ? `正在渲染第 ${pageNum} 页…`
      : progress.phase === 'decrypting'
        ? '正在本地内存解密 AES-256-GCM 密文…'
        : progress.phase === 'downloading' && progress.total > 0
          ? `正在加载加密原书 ${formatMb(progress.loaded)} / ${formatMb(progress.total)}`
          : '正在准备高清画布…';

  return (
    <div ref={wrapRef} className={zoom > 1 ? 'pdf-stage pdf-stage--zoomed' : 'pdf-stage'}>
      {status === 'loading' && (
        <div className="pdf-overlay">
          <div className="pdf-load-box" role="status" aria-live="polite">
            <div className="pdf-load-head">
              <span>{label}</span>
              {pct !== null && <span className="mono">{pct}%</span>}
            </div>
            <div className="pdf-load-track">
              <div
                className={pct !== null ? 'pdf-load-fill' : 'pdf-load-fill pdf-load-fill--indeterminate'}
                style={pct !== null ? { transform: `scaleX(${Math.max(0.06, pct / 100)})` } : undefined}
              />
            </div>
          </div>
        </div>
      )}

      {status === 'error' && (
        <div className="pdf-error-box" role="alert">
          <p className="pdf-error-title">PDF 渲染失败：{errorMsg}</p>
          <div className="pdf-load-actions">
            <button type="button" className="btn btn--primary btn--sm" onClick={handleRetry}>
              重试渲染
            </button>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => onToggleNative(true)}>
              切换浏览器原生预览
            </button>
          </div>
        </div>
      )}

      <div className="pdf-page-frame">
        <canvas
          ref={canvasRef}
          aria-label={`${docTitle} 第 ${pageNum} 页`}
          className={status === 'ready' ? 'pdf-canvas' : 'pdf-canvas pdf-canvas--loading'}
        />
      </div>
    </div>
  );
}
