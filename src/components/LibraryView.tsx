import { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Library,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PDF_CATALOG, type PdfCatalogDoc } from '../data/pdfCatalog.generated';
import { downloadDecryptedPdf } from '../utils/cryptoVault';
import { EncryptedPdfCanvas } from './EncryptedPdfCanvas';

type LibGroup = 'reports' | 'study' | 'refs';

export function LibraryView() {
  const [group, setGroup] = useState<LibGroup>('study');
  const [query, setQuery] = useState('');
  const [activeDoc, setActiveDoc] = useState<PdfCatalogDoc>(
    () => PDF_CATALOG.find((d) => d.id === 'report-main-78p') || PDF_CATALOG[0],
  );
  const [pageNum, setPageNum] = useState(1);
  const [totalPages, setTotalPages] = useState(activeDoc.pages);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1);
  const [nativeFallback, setNativeFallback] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const counts = useMemo(
    () => ({
      reports: PDF_CATALOG.filter((d) => d.group === 'reports').length,
      study: PDF_CATALOG.filter((d) => d.group === 'study').length,
      refs: PDF_CATALOG.filter((d) => d.group === 'refs').length,
    }),
    [],
  );

  const groupedDocs = useMemo(() => {
    const kw = query.trim().toLowerCase();
    const list = PDF_CATALOG.filter((d) => {
      if (d.group !== group) return false;
      if (!kw) return true;
      return (
        d.shortTitle.toLowerCase().includes(kw) ||
        d.title.toLowerCase().includes(kw) ||
        d.authorOrMeta.toLowerCase().includes(kw) ||
        d.subGroup.toLowerCase().includes(kw)
      );
    });
    const map = new Map<string, PdfCatalogDoc[]>();
    for (const d of list) {
      const arr = map.get(d.subGroup) || [];
      arr.push(d);
      map.set(d.subGroup, arr);
    }
    return Array.from(map.entries());
  }, [group, query]);

  const selectDoc = (doc: PdfCatalogDoc) => {
    setActiveDoc(doc);
    setPageNum(1);
    setPageInput('1');
    setTotalPages(doc.pages);
    setZoom(1);
    setNativeFallback(false);
  };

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
      await downloadDecryptedPdf(activeDoc.pdfUrl, `${activeDoc.id}.pdf`);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="library-layout">
      <aside className="panel library-sidebar">
        <div className="library-sidebar__head">
          <Library size={16} />
          <strong>全套 120 份加密原书库</strong>
        </div>

        <div className="lib-tabs">
          <button
            type="button"
            className={group === 'reports' ? 'lib-tab lib-tab--active' : 'lib-tab'}
            onClick={() => setGroup('reports')}
          >
            报告与论文 <span className="mono">{counts.reports}</span>
          </button>
          <button
            type="button"
            className={group === 'study' ? 'lib-tab lib-tab--active' : 'lib-tab'}
            onClick={() => setGroup('study')}
          >
            补课教材讲义 <span className="mono">{counts.study}</span>
          </button>
          <button
            type="button"
            className={group === 'refs' ? 'lib-tab lib-tab--active' : 'lib-tab'}
            onClick={() => setGroup('refs')}
          >
            项目参考文献 <span className="mono">{counts.refs}</span>
          </button>
        </div>

        <div className="lib-search-wrap">
          <Search size={14} />
          <input
            type="search"
            className="lib-search-input"
            placeholder="筛选书名、作者或专题…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="lib-list">
          {groupedDocs.map(([subGroup, items]) => (
            <div key={subGroup} className="lib-group">
              <div className="lib-group__title">
                <span>{subGroup}</span>
                <span className="mono">{items.length}</span>
              </div>
              {items.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  className={doc.id === activeDoc.id ? 'lib-item lib-item--active' : 'lib-item'}
                  onClick={() => selectDoc(doc)}
                >
                  <span className="lib-item__title">{doc.shortTitle}</span>
                  <span className="lib-item__meta mono">
                    {doc.pages}p · {doc.sizeMb} MB
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </aside>

      <section className="panel library-reader">
        <header className="reader-head">
          <div className="reader-head__info">
            <h2 className="reader-head__title">{activeDoc.title}</h2>
            <p className="reader-head__sub">{activeDoc.authorOrMeta}</p>
          </div>

          <div className="drawer-toolbar__group">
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

            <button
              type="button"
              className="icon-btn icon-btn--sm"
              onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
              title="缩小"
            >
              <ZoomOut size={15} />
            </button>
            <button type="button" className="btn btn--quiet btn--sm mono" onClick={() => setZoom(1)}>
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
            >
              <Download size={14} />
              <span>{downloading ? '解密中…' : '下载 PDF'}</span>
            </button>
          </div>
        </header>

        <div className="reader-body" onWheel={handleWheel}>
          <EncryptedPdfCanvas
            pdfUrl={activeDoc.pdfUrl}
            pageNum={pageNum}
            zoom={zoom}
            docTitle={activeDoc.shortTitle}
            nativeFallback={nativeFallback}
            onToggleNative={setNativeFallback}
            onLoadedPageCount={(n) => setTotalPages(n)}
          />
        </div>
      </section>
    </div>
  );
}
