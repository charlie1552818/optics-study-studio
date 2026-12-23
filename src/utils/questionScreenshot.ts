import { domToBlob } from 'modern-screenshot';

export interface QuestionCaptureMeta {
  questionId: string;
  isMcq: boolean;
  isSubmitted: boolean;
  selectedDisplayLabels: string[];
  draftText?: string;
}

export interface QuestionCaptureOutcome {
  mode: 'clipboard' | 'download';
  bytes: number;
}

function triggerPngDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}

export async function renderQuestionScreenshotBlob(
  sourceEl: HTMLElement,
  meta: QuestionCaptureMeta,
): Promise<Blob> {
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with currently available fonts
    }
  }

  const rect = sourceEl.getBoundingClientRect();
  const contentWidth = Math.max(320, Math.round(rect.width));
  const pad = 22;

  const rootStyle = getComputedStyle(document.documentElement);
  const bgColor = rootStyle.getPropertyValue('--color-canvas').trim() || '#FAF6EC';

  const stage = document.createElement('div');
  stage.className = 'quiz-capture-stage';
  stage.style.position = 'fixed';
  stage.style.left = '-100000px';
  stage.style.top = '0';
  stage.style.width = `${contentWidth + pad * 2}px`;
  stage.style.padding = `${pad}px`;
  stage.style.boxSizing = 'border-box';
  stage.style.backgroundColor = bgColor;
  stage.style.pointerEvents = 'none';
  stage.style.zIndex = '-1';

  const clone = sourceEl.cloneNode(true) as HTMLElement;
  clone.style.width = `${contentWidth}px`;

  // Remove interactive buttons, shortcut hints, and any marked non-screenshot controls
  clone.querySelectorAll('[data-capture-exclude="true"]').forEach((node) => node.remove());

  // Remove empty containers left behind after stripping excluded nodes
  clone.querySelectorAll('.practice-draft-head').forEach((head) => {
    if (head.children.length === 0 && !head.textContent?.trim()) {
      head.remove();
    }
  });

  // Expand subjective/derivation textarea into full-height non-clipped text block
  const textareas = clone.querySelectorAll('textarea');
  textareas.forEach((ta) => {
    const rawDraft = meta.draftText ?? ta.value ?? '';
    const trimmed = rawDraft.trim();

    const box = document.createElement('div');
    box.className = 'quiz-capture-draft';

    const label = document.createElement('div');
    label.className = 'quiz-capture-draft__label';
    label.textContent = '我的作答';

    const body = document.createElement('div');
    body.className = trimmed
      ? 'quiz-capture-draft__body'
      : 'quiz-capture-draft__body quiz-capture-draft__body--empty';
    body.textContent = trimmed ? rawDraft : '尚未填写作答内容';

    box.appendChild(label);
    box.appendChild(body);
    ta.replaceWith(box);
  });

  // For unsubmitted MCQ (exam mode or before clicking submit), show explicit selection summary
  if (meta.isMcq && !meta.isSubmitted) {
    const statusRow = document.createElement('div');
    statusRow.className = 'quiz-capture-status';

    const pill = document.createElement('span');
    if (meta.selectedDisplayLabels.length > 0) {
      pill.className = 'badge badge--accent';
      pill.textContent = `我的作答 · 已选 ${meta.selectedDisplayLabels.join('、')}`;
    } else {
      pill.className = 'badge';
      pill.textContent = '我的作答 · 尚未作答';
    }
    statusRow.appendChild(pill);

    const optList = clone.querySelector('.option-list');
    if (optList) {
      optList.appendChild(statusRow);
    } else {
      clone.appendChild(statusRow);
    }
  }

  // Ensure all embedded figures/tables finish loading and decoding before rasterizing PNG
  const imgs = Array.from(clone.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      img.loading = 'eager';
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        });
      }
      if (typeof img.decode === 'function') {
        try {
          await img.decode();
        } catch {
          // ignore decode errors on already painted images
        }
      }
    }),
  );

  // Ensure display math blocks do not draw scrollbars inside static PNG
  clone.querySelectorAll<HTMLElement>('.math-display').forEach((el) => {
    el.style.overflowX = 'hidden';
  });

  stage.appendChild(clone);
  const host = sourceEl.parentElement ?? document.body;
  host.appendChild(stage);

  try {
    await nextFrame();
    const scale = Math.min(2, Math.max(1.5, window.devicePixelRatio || 2));
    const blob = await domToBlob(stage, {
      scale,
      backgroundColor: bgColor,
      type: 'image/png',
      features: {
        copyScrollbar: false,
      },
    });
    if (!blob || blob.size === 0) {
      throw new Error('Generated PNG blob is empty');
    }
    return blob;
  } finally {
    stage.remove();
  }
}

export async function copyQuestionScreenshot(
  sourceEl: HTMLElement,
  meta: QuestionCaptureMeta,
): Promise<QuestionCaptureOutcome> {
  // Start rendering immediately while still inside the user click gesture
  const blobPromise = renderQuestionScreenshotBlob(sourceEl, meta);

  const canWriteClipboard =
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function' &&
    typeof ClipboardItem !== 'undefined';

  if (canWriteClipboard) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
      const blob = await blobPromise;
      return { mode: 'clipboard', bytes: blob.size };
    } catch {
      // Wait for blob first: if rendering failed, propagate render error immediately
      const resolvedBlob = await blobPromise;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': resolvedBlob })]);
        return { mode: 'clipboard', bytes: resolvedBlob.size };
      } catch {
        triggerPngDownload(resolvedBlob, `optics-${meta.questionId}.png`);
        return { mode: 'download', bytes: resolvedBlob.size };
      }
    }
  }

  const blob = await blobPromise;
  triggerPngDownload(blob, `optics-${meta.questionId}.png`);
  return { mode: 'download', bytes: blob.size };
}
