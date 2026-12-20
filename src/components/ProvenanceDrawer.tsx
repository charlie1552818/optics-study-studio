import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Maximize2,
  Scissors,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PDF_CATALOG_BY_ID } from '../data/pdfCatalog.generated';
import type { DrawerTarget } from '../types/study';
import { downloadDecryptedPdf } from '../utils/cryptoVault';
import { EncryptedPdfCanvas } from './EncryptedPdfCanvas';
import { EncryptedPdfRegionClip } from './EncryptedPdfRegionClip';
import { RichMathMarkdown } from './RichMathMarkdown';

interface ProvenanceDrawerProps {
  target: DrawerTarget | null;
  onClose: () => void;
}

export function ProvenanceDrawer({ target, onClose }: ProvenanceDrawerProps) {
  const [mode, setMode] = useState<'clip' | 'full'>('clip');
  const [pageNum, setPageNum] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1);
  const [nativeFallback, setNativeFallback] = useState(false);
  const [pageInput, setPageInput] = useState('1');
  const [downloading, setDownloading] = useState(false);

  const doc = target ? PDF_CATALOG_BY_ID[target.docId] : null;

  useEffect(() => {
    if (!target || !doc) return;
    const hasClip = target.y0 !== undefined && target.y1 !== undefined;
    setMode(target.initialMode === 'clip' && hasClip ? 'clip' : 'full');
    setPageNum(target.page);
    setPageInput(String(target.page));
    setTotalPages(doc.pages);
    setZoom(1);
    setNativeFallback(false);
  }, [target, doc]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  if (!target || !doc) return null;

  const hasClip = target.y0 !== undefined && target.y1 !== undefined;

  const goPage = (next: number) => {
    const clamped = Math.max(1, Math.min(totalPages, next));
    setPageNum(clamped);
    setPageInput(String(clamped));
  };

  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom((z) => {
      const next = e.deltaY < 0 ? z + 0.15 : z - 0.15;
      return Math.round(Math.max(0.6, Math.min(2.6, next)) * 100) / 100;
    });
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadDecryptedPdf(doc.pdfUrl, `${doc.id}.pdf`);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="drawer-scrim" onClick={onClose} role="dialog" aria-modal="true" aria-label="原书溯源阅读抽屉">
      <aside className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <div className="drawer-head__info">
            <div className="drawer-head__badges">
              {target.role && <span className={`role-chip role-chip--${target.role}`}>{target.role}</span>}
              <span className="meta-chip mono">
                p.{pageNum} / {totalPages}
              </span>
              <span className="meta-chip mono">{doc.sizeMb} MB</span>
            </div>
            <h2 className="drawer-head__title">{doc.shortTitle}</h2>
            <p className="drawer-head__sub">{doc.authorOrMeta}</p>
          </div>

          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭溯源面板">
            <X size={18} />
          </button>
        </header>

        {(target.whyRelevant || target.quote) && (
          <div className="drawer-context">
            {target.whyRelevant && (
              <div className="drawer-context__why">
                <span className="drawer-context__tag">关联知识依据</span>
                <RichMathMarkdown content={target.whyRelevant} inline />
              </div>
            )}
            {target.quote && <p className="drawer-context__quote mono">“{target.quote}”</p>}
          </div>
        )}

        <div className="drawer-toolbar">
          <div className="drawer-toolbar__group">
            {hasClip && (
              <button
                type="button"
                className={mode === 'clip' ? 'btn btn--primary btn--sm' : 'btn btn--secondary btn--sm'}
                onClick={() => {
                  setMode('clip');
                  goPage(target.page);
                }}
              >
                <Scissors size={14} />
                <span>原书精准切片</span>
              </button>
            )}
            <button
              type="button"
              className={mode === 'full' ? 'btn btn--primary btn--sm' : 'btn btn--secondary btn--sm'}
              onClick={() => setMode('full')}
            >
              <Maximize2 size={14} />
              <span>整页高清阅读</span>
            </button>
          </div>

          <div className="drawer-toolbar__group">
            {mode === 'full' && (
              <>
                <button
                  type="button"
                  className="icon-btn icon-btn--sm"
                  disabled={pageNum <= 1}
                  onClick={() => goPage(pageNum - 1)}
                  title="上一页"
                >
                  <ChevronLeft size={15} />
                </button>
                <form
                  className="page-jump-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = Number.parseInt(pageInput, 10);
                    if (Number.isFinite(parsed)) goPage(parsed);
                  }}
                >
                  <input
                    className="page-jump-input mono"
                    value={pageInput}
                    onChange={(e) => setPageInput(e.target.value)}
                    aria-label="跳转页码"
                  />
                  <span className="mono page-jump-total">/ {totalPages}</span>
                </form>
                <button
                  type="button"
                  className="icon-btn icon-btn--sm"
                  disabled={pageNum >= totalPages}
                  onClick={() => goPage(pageNum + 1)}
                  title="下一页"
                >
                  <ChevronRight size={15} />
                </button>
              </>
            )}

            <button
              type="button"
              className="icon-btn icon-btn--sm"
              onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
              title="缩小"
            >
              <ZoomOut size={15} />
            </button>
            <button
              type="button"
              className="btn btn--quiet btn--sm mono"
              onClick={() => setZoom(1)}
              title="重置缩放"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="icon-btn icon-btn--sm"
              onClick={() => setZoom((z) => Math.min(2.6, Math.round((z + 0.15) * 100) / 100))}
              title="放大"
            >
              <ZoomIn size={15} />
            </button>

            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={downloading}
              onClick={handleDownload}
              title="解密并下载原书 PDF"
            >
              <Download size={14} />
              <span>{downloading ? '解密中…' : '下载'}</span>
            </button>
          </div>
        </div>

        <div className="drawer-body" onWheel={handleWheel}>
          {mode === 'clip' && hasClip ? (
            <div className="clip-wrapper">
              <EncryptedPdfRegionClip
                pdfUrl={doc.pdfUrl}
                pageNum={target.page}
                y0={target.y0!}
                y1={target.y1!}
                zoom={zoom}
                docTitle={doc.shortTitle}
              />
              <div className="clip-footer">
                <FileText size={14} />
                <span>
                  当前展示原书第 {target.page} 页局部定理切片，支持 Ctrl+滚轮缩放，点击上方“整页高清阅读”可前后自由翻页。
                </span>
              </div>
            </div>
          ) : (
            <EncryptedPdfCanvas
              pdfUrl={doc.pdfUrl}
              pageNum={pageNum}
              zoom={zoom}
              docTitle={doc.shortTitle}
              nativeFallback={nativeFallback}
              onToggleNative={setNativeFallback}
              onLoadedPageCount={(n) => setTotalPages(n)}
            />
          )}
        </div>
      </aside>
    </div>
  );
}
