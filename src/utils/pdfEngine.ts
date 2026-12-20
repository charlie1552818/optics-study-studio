import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  clearEncryptedCacheForUrl,
  fetchAndDecryptPdf,
  onVaultLock,
  type VaultLoadProgress,
} from './cryptoVault';

type PdfJsModule = typeof import('pdfjs-dist');
export type PdfDocProxy = Awaited<ReturnType<PdfJsModule['getDocument']>['promise']>;
type PdfWorkerInstance = InstanceType<PdfJsModule['PDFWorker']>;

let pdfjsPromise: Promise<PdfJsModule> | null = null;
let sharedWorker: PdfWorkerInstance | null = null;

export interface PdfDocEntry {
  promise: Promise<PdfDocProxy>;
  progress: VaultLoadProgress;
  listeners: Set<(p: VaultLoadProgress) => void>;
}

const docCache = new Map<string, PdfDocEntry>();

onVaultLock(() => {
  docCache.forEach((entry) => {
    entry.promise
      .then((doc) => doc.cleanup())
      .catch(() => {});
  });
  docCache.clear();
});

async function getPdfJs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      return mod;
    });
  }
  return pdfjsPromise;
}

function getSharedWorker(pdfjs: PdfJsModule): PdfWorkerInstance {
  if (!sharedWorker || sharedWorker.destroyed) {
    sharedWorker = new pdfjs.PDFWorker();
  }
  return sharedWorker;
}

function emitProgress(entry: PdfDocEntry, next: VaultLoadProgress) {
  entry.progress = next;
  entry.listeners.forEach((fn) => fn(next));
}

export function acquirePdfDocEntry(encUrl: string): PdfDocEntry {
  const existing = docCache.get(encUrl);
  if (existing) return existing;

  const entry: PdfDocEntry = {
    progress: { phase: 'engine', loaded: 0, total: 0 },
    listeners: new Set(),
    promise: Promise.resolve(null as unknown as PdfDocProxy),
  };

  entry.promise = (async () => {
    const [pdfjs, plainBytes] = await Promise.all([
      getPdfJs(),
      fetchAndDecryptPdf(encUrl, (p) => emitProgress(entry, p)),
    ]);
    emitProgress(entry, {
      phase: 'parsing',
      loaded: plainBytes.byteLength,
      total: plainBytes.byteLength,
    });
    const worker = getSharedWorker(pdfjs);
    const task = pdfjs.getDocument({
      data: plainBytes,
      worker,
      cMapUrl: './pdfjs-cmaps/',
      cMapPacked: true,
      standardFontDataUrl: './pdfjs-standard-fonts/',
      wasmUrl: './pdfjs-wasm/',
      useWasm: true,
    });
    return await task.promise;
  })();

  entry.promise.catch(() => {
    if (docCache.get(encUrl) === entry) {
      docCache.delete(encUrl);
    }
  });

  docCache.set(encUrl, entry);
  return entry;
}

export function hasCachedPdfDoc(encUrl: string): boolean {
  return docCache.has(encUrl);
}

export function evictPdfDoc(encUrl: string): void {
  docCache.delete(encUrl);
  void clearEncryptedCacheForUrl(encUrl);
}
