import {
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  type FeedbackScreenshotMime,
  type FeedbackScreenshotPayload,
} from '../core';

export interface EncodedFeedbackScreenshot {
  readonly payload: FeedbackScreenshotPayload;
  readonly previewDataUrl: string;
  readonly sizeBytes: number;
}

const TARGET_MAX_SCREENSHOT_BYTES = Math.min(260_000, FEEDBACK_SCREENSHOT_MAX_BYTES - 20_000);

function parseDataUrl(dataUrl: string): {
  readonly mimeType: FeedbackScreenshotMime;
  readonly base64: string;
  readonly sizeBytes: number;
} | null {
  const match = dataUrl.match(/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const mimeType = match[1] as FeedbackScreenshotMime;
  const base64 = match[2]!;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const sizeBytes = Math.floor((base64.length * 3) / 4) - padding;
  return { mimeType, base64, sizeBytes };
}

function drawScaled(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxEdge: number,
): HTMLCanvasElement {
  const scale = Math.min(1, maxEdge / Math.max(1, srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }
  ctx.fillStyle = '#121617';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

export function encodeCanvasToScreenshot(
  sourceCanvas: HTMLCanvasElement,
): EncodedFeedbackScreenshot {
  const attempts: ReadonlyArray<{
    readonly maxEdge: number;
    readonly mime: FeedbackScreenshotMime;
    readonly quality: number;
  }> = [
    { maxEdge: 1280, mime: 'image/webp', quality: 0.8 },
    { maxEdge: 1280, mime: 'image/webp', quality: 0.64 },
    { maxEdge: 1280, mime: 'image/jpeg', quality: 0.78 },
    { maxEdge: 1024, mime: 'image/webp', quality: 0.58 },
    { maxEdge: 1024, mime: 'image/jpeg', quality: 0.64 },
    { maxEdge: 800, mime: 'image/jpeg', quality: 0.54 },
  ];

  let best: EncodedFeedbackScreenshot | null = null;
  let lastEdge = -1;
  let workingCanvas = sourceCanvas;

  for (const step of attempts) {
    if (step.maxEdge !== lastEdge) {
      workingCanvas = drawScaled(
        sourceCanvas,
        sourceCanvas.width,
        sourceCanvas.height,
        step.maxEdge,
      );
      lastEdge = step.maxEdge;
    }

    const dataUrl = workingCanvas.toDataURL(step.mime, step.quality);
    const parsed = parseDataUrl(dataUrl);
    if (!parsed) continue;
    // Browsers without WebP encoding silently fall back to PNG; skip PNG fallback if huge
    if (step.mime === 'image/webp' && parsed.mimeType !== 'image/webp') {
      continue;
    }

    const candidate: EncodedFeedbackScreenshot = {
      payload: {
        mimeType: parsed.mimeType,
        width: workingCanvas.width,
        height: workingCanvas.height,
        dataBase64: parsed.base64,
      },
      previewDataUrl: dataUrl,
      sizeBytes: parsed.sizeBytes,
    };

    if (!best || candidate.sizeBytes < best.sizeBytes) {
      best = candidate;
    }

    if (candidate.sizeBytes <= TARGET_MAX_SCREENSHOT_BYTES) {
      return candidate;
    }
  }

  if (best && best.sizeBytes <= FEEDBACK_SCREENSHOT_MAX_BYTES) {
    return best;
  }
  throw new Error('Image is too large to attach. Try cropping or taking a smaller screenshot.');
}

export async function compressImageBlobToScreenshot(
  blob: Blob,
): Promise<EncodedFeedbackScreenshot> {
  if (!blob.type.startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPEG, or WebP).');
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image file.'));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width < 1 || height < 1) {
      throw new Error('Image appears to be empty.');
    }

    const canvas = drawScaled(img, width, height, 1280);
    return encodeCanvasToScreenshot(canvas);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
