import {
  FEEDBACK_MESSAGE_MAX_LENGTH,
  type FeedbackCategory,
  type FeedbackScreenshotPayload,
} from '../core';
import {
  compressImageBlobToScreenshot,
  encodeCanvasToScreenshot,
  type EncodedFeedbackScreenshot,
} from './feedbackCapture';
import { icon } from './icons';
import { APP_VERSION } from './settingsStore';

export interface FeedbackModalSubmitData {
  readonly category: FeedbackCategory;
  readonly message: string;
  readonly screenshot: FeedbackScreenshotPayload | null;
}

export interface FeedbackModalCallbacks {
  readonly onCaptureScreen: () => Promise<HTMLCanvasElement | null>;
  readonly onSubmit: (data: FeedbackModalSubmitData) => Promise<void>;
  readonly onClose?: () => void;
}

function formatKb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export class FeedbackModal {
  public readonly el: HTMLElement;
  private readonly callbacks: FeedbackModalCallbacks;
  private readonly catBtns: Readonly<Record<FeedbackCategory, HTMLButtonElement>>;
  private readonly textareaEl: HTMLTextAreaElement;
  private readonly counterEl: HTMLElement;
  private readonly dropzoneEl: HTMLElement;
  private readonly attachActionsEl: HTMLElement;
  private readonly snapBtn: HTMLButtonElement;
  private readonly uploadBtn: HTMLButtonElement;
  private readonly fileInputEl: HTMLInputElement;
  private readonly previewEl: HTMLElement;
  private readonly previewImgEl: HTMLImageElement;
  private readonly previewMetaEl: HTMLElement;
  private readonly removeImgBtn: HTMLButtonElement;
  private readonly errorEl: HTMLElement;
  private readonly submitBtn: HTMLButtonElement;

  private category: FeedbackCategory = 'idea';
  private attachment: EncodedFeedbackScreenshot | null = null;
  private busy = false;
  private snapping = false;
  private readonly onWindowPasteBound: (e: ClipboardEvent) => void;

  constructor(callbacks: FeedbackModalCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'modal-backdrop hidden';
    this.el.id = 'modal-feedback';
    this.el.innerHTML = `
      <div class="modal-card feedback-card tf-panel" role="dialog" aria-modal="true" aria-labelledby="feedback-modal-title">
        <div class="modal-header">
          <div class="modal-title" id="feedback-modal-title">${icon('feedback')}<span>Send Feedback</span></div>
        </div>
        <form class="modal-body feedback-body ui-no-scrollbar" id="feedback-form" novalidate>
          <div class="feedback-section">
            <div class="settings-label">Category</div>
            <div class="feedback-cat-seg" role="radiogroup" aria-label="Feedback Category">
              <button type="button" class="seg-btn feedback-cat-btn is-active" data-cat="idea" role="radio" aria-checked="true">Idea</button>
              <button type="button" class="seg-btn feedback-cat-btn" data-cat="bug" role="radio" aria-checked="false">Bug</button>
              <button type="button" class="seg-btn feedback-cat-btn" data-cat="confusing" role="radio" aria-checked="false">Confusing</button>
            </div>
          </div>

          <div class="feedback-section">
            <div class="settings-label-row">
              <label class="settings-label" for="feedback-message">Your Note</label>
              <span class="feedback-counter" id="feedback-counter">0 / ${FEEDBACK_MESSAGE_MAX_LENGTH}</span>
            </div>
            <textarea
              id="feedback-message"
              class="feedback-textarea"
              rows="4"
              maxlength="${FEEDBACK_MESSAGE_MAX_LENGTH}"
              placeholder="Share a bug, an idea you'd like to see, or anything that felt confusing..."
              autocomplete="off"
            ></textarea>
          </div>

          <div class="feedback-section">
            <div class="settings-label-row">
              <span class="settings-label">Screenshot <span class="feedback-optional">(Optional)</span></span>
            </div>
            <div class="feedback-dropzone" id="feedback-dropzone">
              <div class="feedback-attach-actions" id="feedback-attach-actions">
                <button type="button" class="insp-btn feedback-attach-btn" id="btn-feedback-snap">
                  ${icon('camera')}<span>Snap Game Screen</span>
                </button>
                <button type="button" class="insp-btn feedback-attach-btn" id="btn-feedback-upload">
                  ${icon('upload')}<span>Upload Image</span>
                </button>
                <input type="file" id="feedback-file-input" class="hidden" accept="image/png,image/jpeg,image/webp,image/*" />
              </div>
              <div class="feedback-paste-hint">Tip: You can also paste (&#8984;V / Ctrl+V) or drop a screenshot here.</div>
              <div class="feedback-preview hidden" id="feedback-preview">
                <img class="feedback-preview-img" id="feedback-preview-img" alt="Attached screenshot preview" />
                <div class="feedback-preview-info">
                  <span class="feedback-preview-meta" id="feedback-preview-meta"></span>
                  <button type="button" class="insp-btn insp-btn-ghost is-danger feedback-remove-btn" id="btn-feedback-remove-img">
                    ${icon('trash')}<span>Remove</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="feedback-auto-note">
            Automatically includes v${APP_VERSION}, town stats, and recent errors.
          </div>

          <div class="feedback-error hidden" id="feedback-error" role="alert"></div>

          <button type="submit" class="insp-btn insp-btn-primary feedback-submit-btn" id="btn-feedback-submit" disabled>
            Send Feedback
          </button>
        </form>
      </div>
    `;

    this.catBtns = {
      idea: this.el.querySelector('[data-cat="idea"]') as HTMLButtonElement,
      bug: this.el.querySelector('[data-cat="bug"]') as HTMLButtonElement,
      confusing: this.el.querySelector('[data-cat="confusing"]') as HTMLButtonElement,
    };
    this.textareaEl = this.el.querySelector('#feedback-message') as HTMLTextAreaElement;
    this.counterEl = this.el.querySelector('#feedback-counter') as HTMLElement;
    this.dropzoneEl = this.el.querySelector('#feedback-dropzone') as HTMLElement;
    this.attachActionsEl = this.el.querySelector('#feedback-attach-actions') as HTMLElement;
    this.snapBtn = this.el.querySelector('#btn-feedback-snap') as HTMLButtonElement;
    this.uploadBtn = this.el.querySelector('#btn-feedback-upload') as HTMLButtonElement;
    this.fileInputEl = this.el.querySelector('#feedback-file-input') as HTMLInputElement;
    this.previewEl = this.el.querySelector('#feedback-preview') as HTMLElement;
    this.previewImgEl = this.el.querySelector('#feedback-preview-img') as HTMLImageElement;
    this.previewMetaEl = this.el.querySelector('#feedback-preview-meta') as HTMLElement;
    this.removeImgBtn = this.el.querySelector('#btn-feedback-remove-img') as HTMLButtonElement;
    this.errorEl = this.el.querySelector('#feedback-error') as HTMLElement;
    this.submitBtn = this.el.querySelector('#btn-feedback-submit') as HTMLButtonElement;

    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener('click', (e) => this.handleClick(e));

    const form = this.el.querySelector('#feedback-form') as HTMLFormElement;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleSubmit();
    });

    this.textareaEl.addEventListener('input', () => {
      this.setError('');
      this.syncUiState();
    });

    this.textareaEl.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void this.handleSubmit();
      }
    });

    this.snapBtn.addEventListener('click', () => {
      void this.handleSnapScreen();
    });

    this.uploadBtn.addEventListener('click', () => {
      if (this.busy || this.snapping) return;
      this.fileInputEl.value = '';
      this.fileInputEl.click();
    });

    this.fileInputEl.addEventListener('change', () => {
      const file = this.fileInputEl.files?.[0];
      if (file) {
        void this.handleAttachBlob(file);
      }
    });

    this.removeImgBtn.addEventListener('click', () => {
      if (this.busy) return;
      this.attachment = null;
      this.setError('');
      this.syncUiState();
    });

    // Drag-and-drop image support (great for macOS Finder / desktop screenshots)
    this.dropzoneEl.addEventListener('dragover', (e) => {
      if (this.busy || this.snapping) return;
      e.preventDefault();
      this.dropzoneEl.classList.add('is-dragover');
    });
    this.dropzoneEl.addEventListener('dragleave', () => {
      this.dropzoneEl.classList.remove('is-dragover');
    });
    this.dropzoneEl.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dropzoneEl.classList.remove('is-dragover');
      if (this.busy || this.snapping) return;
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        void this.handleAttachBlob(file);
      }
    });

    // Clipboard paste (Cmd+V / Ctrl+V) image support while modal is open
    this.onWindowPasteBound = (e: ClipboardEvent) => {
      if (!this.isOpen() || this.busy || this.snapping) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i]!;
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void this.handleAttachBlob(blob);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', this.onWindowPasteBound);
  }

  public open(): void {
    this.setError('');
    this.syncUiState();
    this.el.classList.remove('hidden');
    // Auto-focus textarea on desktop pointers (avoid popping soft keyboard unexpectedly on mobile)
    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches) {
      requestAnimationFrame(() => this.textareaEl.focus());
    }
  }

  public isOpen(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public isBusy(): boolean {
    return this.busy;
  }

  public hide(): void {
    const wasOpen = this.isOpen();
    this.dropzoneEl.classList.remove('is-dragover');
    this.el.classList.add('hidden');
    if (wasOpen) this.callbacks.onClose?.();
  }

  public dispose(): void {
    window.removeEventListener('paste', this.onWindowPasteBound);
  }

  public resetDraft(): void {
    this.category = 'idea';
    this.textareaEl.value = '';
    this.attachment = null;
    this.fileInputEl.value = '';
    this.setError('');
    this.syncUiState();
  }

  private setCategory(next: FeedbackCategory): void {
    this.category = next;
    for (const key of ['idea', 'bug', 'confusing'] as const) {
      const btn = this.catBtns[key];
      const active = key === next;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    }
  }

  private setError(msg: string): void {
    if (!msg) {
      this.errorEl.textContent = '';
      this.errorEl.classList.add('hidden');
      return;
    }
    this.errorEl.textContent = msg;
    this.errorEl.classList.remove('hidden');
  }

  private syncUiState(): void {
    this.setCategory(this.category);
    const len = this.textareaEl.value.length;
    this.counterEl.textContent = `${len} / ${FEEDBACK_MESSAGE_MAX_LENGTH}`;

    const hasImg = this.attachment !== null;
    this.attachActionsEl.classList.toggle('hidden', hasImg);
    this.previewEl.classList.toggle('hidden', !hasImg);
    const hintEl = this.dropzoneEl.querySelector('.feedback-paste-hint');
    hintEl?.classList.toggle('hidden', hasImg);

    if (this.attachment) {
      this.previewImgEl.src = this.attachment.previewDataUrl;
      this.previewMetaEl.textContent = `${this.attachment.payload.width}×${this.attachment.payload.height} · ${formatKb(this.attachment.sizeBytes)}`;
    } else {
      this.previewImgEl.removeAttribute('src');
      this.previewMetaEl.textContent = '';
    }

    const canSend =
      !this.busy &&
      !this.snapping &&
      this.textareaEl.value.trim().length > 0;
    this.submitBtn.disabled = !canSend;
    this.submitBtn.textContent = this.busy ? 'Sending…' : 'Send Feedback';
    this.snapBtn.disabled = this.busy || this.snapping;
    this.uploadBtn.disabled = this.busy || this.snapping;
    this.removeImgBtn.disabled = this.busy;
    this.textareaEl.disabled = this.busy;
  }

  private handleClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    if (t === this.el || t.closest('[data-close]')) {
      if (!this.busy) this.hide();
      return;
    }
    const cat = t.closest<HTMLElement>('[data-cat]')?.dataset.cat;
    if (cat === 'idea' || cat === 'bug' || cat === 'confusing') {
      if (!this.busy) {
        this.setCategory(cat);
      }
    }
  }

  private async handleSnapScreen(): Promise<void> {
    if (this.busy || this.snapping) return;
    this.snapping = true;
    this.setError('');
    this.syncUiState();
    try {
      const canvas = await this.callbacks.onCaptureScreen();
      if (!canvas) {
        this.setError('Could not capture the game screen. Try uploading a screenshot instead.');
        return;
      }
      this.attachment = encodeCanvasToScreenshot(canvas);
    } catch (err) {
      this.setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not capture the game screen.',
      );
    } finally {
      this.snapping = false;
      this.syncUiState();
    }
  }

  private async handleAttachBlob(blob: Blob): Promise<void> {
    if (this.busy || this.snapping) return;
    this.snapping = true;
    this.setError('');
    this.syncUiState();
    try {
      this.attachment = await compressImageBlobToScreenshot(blob);
    } catch (err) {
      this.setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not attach image.',
      );
    } finally {
      this.snapping = false;
      this.syncUiState();
    }
  }

  private async handleSubmit(): Promise<void> {
    if (this.busy || this.snapping) return;
    const trimmed = this.textareaEl.value.trim();
    if (!trimmed) {
      this.setError('Please write a short note before sending.');
      return;
    }

    this.busy = true;
    this.setError('');
    this.syncUiState();
    try {
      await this.callbacks.onSubmit({
        category: this.category,
        message: trimmed,
        screenshot: this.attachment?.payload ?? null,
      });
      this.busy = false;
      this.resetDraft();
      this.hide();
    } catch (err) {
      this.busy = false;
      this.setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not send feedback. Please try again.',
      );
      this.syncUiState();
    }
  }
}
