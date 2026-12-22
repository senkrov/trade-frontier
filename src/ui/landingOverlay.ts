import {
  MAX_PASSWORD_UTF8_BYTES,
  MAYOR_NAME_MAX_LENGTH,
  MAYOR_NAME_MIN_LENGTH,
  MAYOR_NAME_RULE_TEXT,
  isValidMayorName,
  type AccountSummary,
  type MayorNameCheckResponse,
} from '../core';
import { icon } from './icons';
import { APP_VERSION } from './settingsStore';

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const utf8Encoder = new TextEncoder();
const AVAILABILITY_DEBOUNCE_MS = 200;

/**
 * Handcrafted woodland-gold heraldic crest for the Trade Frontier title screen.
 * Depicts a compass-diamond crest framing a frontier gable roof and twin golden wheat sprigs.
 */
const FRONTIER_CREST_SVG = `
<svg class="landing-crest-svg" viewBox="0 0 88 58" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="tf-crest-gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff5d2" />
      <stop offset="55%" stop-color="#f0cb73" />
      <stop offset="100%" stop-color="#c38735" />
    </linearGradient>
    <linearGradient id="tf-crest-fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#27392f" />
      <stop offset="100%" stop-color="#141f1a" />
    </linearGradient>
  </defs>
  <!-- Left & right wheat flourishes -->
  <g stroke="url(#tf-crest-gold)" stroke-width="1.35" stroke-linecap="round" fill="none" opacity="0.88">
    <path d="M23 36 C15 35 9 30 6 22" />
    <path d="M65 36 C73 35 79 30 82 22" />
  </g>
  <g fill="url(#tf-crest-gold)" opacity="0.92">
    <ellipse cx="14.5" cy="31.5" rx="3.4" ry="1.5" transform="rotate(-24 14.5 31.5)" />
    <ellipse cx="10.2" cy="26.8" rx="3.2" ry="1.4" transform="rotate(-48 10.2 26.8)" />
    <ellipse cx="19.5" cy="34.5" rx="3.1" ry="1.4" transform="rotate(-12 19.5 34.5)" />
    <ellipse cx="73.5" cy="31.5" rx="3.4" ry="1.5" transform="rotate(24 73.5 31.5)" />
    <ellipse cx="77.8" cy="26.8" rx="3.2" ry="1.4" transform="rotate(48 77.8 26.8)" />
    <ellipse cx="68.5" cy="34.5" rx="3.1" ry="1.4" transform="rotate(12 68.5 34.5)" />
  </g>
  <!-- Outer compass shield -->
  <path
    d="M44 5 L64 16 L61 39 L44 52 L27 39 L24 16 Z"
    fill="url(#tf-crest-fill)"
    stroke="url(#tf-crest-gold)"
    stroke-width="2"
    stroke-linejoin="round"
  />
  <path
    d="M44 9.2 L60 18.2 L57.6 36.8 L44 47.4 L30.4 36.8 L28 18.2 Z"
    fill="none"
    stroke="rgba(240, 207, 134, 0.34)"
    stroke-width="1"
    stroke-linejoin="round"
  />
  <!-- Sunburst star above roof -->
  <path d="M44 13.5 L45.3 17 L48.8 18.2 L45.3 19.4 L44 22.9 L42.7 19.4 L39.2 18.2 L42.7 17 Z" fill="url(#tf-crest-gold)" />
  <!-- Homestead gable roof & sunlit doorway -->
  <path
    d="M32.5 30 L44 21.8 L55.5 30"
    fill="none"
    stroke="url(#tf-crest-gold)"
    stroke-width="2.2"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <path
    d="M36 29.8 V38.5 H52 V29.8"
    fill="rgba(240, 207, 134, 0.14)"
    stroke="url(#tf-crest-gold)"
    stroke-width="1.5"
    stroke-linejoin="round"
  />
  <rect x="41.8" y="32.4" width="4.4" height="6.1" rx="2.1" fill="url(#tf-crest-gold)" />
</svg>`;

/**
 * Pure helper returning clear, specific inline validation feedback for a Mayor Name.
 */
export function describeMayorNameError(raw: string): string {
  if (raw.length === 0) {
    return MAYOR_NAME_RULE_TEXT;
  }
  if (/[^A-Za-z]/.test(raw)) {
    return 'Letters A–Z only — no spaces, numbers, or symbols';
  }
  if (raw.length < MAYOR_NAME_MIN_LENGTH) {
    return `At least ${MAYOR_NAME_MIN_LENGTH} letters needed (${MAYOR_NAME_MIN_LENGTH}–${MAYOR_NAME_MAX_LENGTH} A–Z)`;
  }
  if (raw.length > MAYOR_NAME_MAX_LENGTH) {
    return `Maximum ${MAYOR_NAME_MAX_LENGTH} letters (${MAYOR_NAME_MIN_LENGTH}–${MAYOR_NAME_MAX_LENGTH} A–Z)`;
  }
  return MAYOR_NAME_RULE_TEXT;
}

type AvailabilityState =
  | { readonly kind: 'empty' }
  | { readonly kind: 'invalid'; readonly message: string }
  | { readonly kind: 'checking'; readonly mayorName: string }
  | { readonly kind: 'available'; readonly mayorName: string }
  | { readonly kind: 'taken'; readonly mayorName: string }
  | { readonly kind: 'error'; readonly mayorName: string; readonly message: string };

export interface LandingOverlayCallbacks {
  readonly onSignIn: (mayorName: string, password: string) => Promise<void>;
  readonly onRegister: (mayorName: string, password: string) => Promise<void>;
  readonly onCheckMayorName: (mayorName: string) => Promise<MayorNameCheckResponse>;
  readonly onLogout: () => Promise<void>;
  readonly onRetryConnect: () => Promise<void>;
  readonly onSettings: () => void;
  readonly onUiSound?: (kind: 'open' | 'close' | 'tap' | 'error') => void;
}

export type LandingViewState =
  | { readonly mode: 'checking' }
  | {
      readonly mode: 'title';
      readonly notice?: string;
    }
  | {
      readonly mode: 'auth';
      readonly defaultTab?: 'signin' | 'register';
      readonly notice?: string;
    }
  | {
      readonly mode: 'offline_retry';
      readonly account: AccountSummary;
      readonly errorMessage: string;
    };

export class LandingOverlay {
  public readonly el: HTMLElement;
  private readonly callbacks: LandingOverlayCallbacks;

  private viewState: LandingViewState = { mode: 'checking' };
  private authTab: 'signin' | 'register' = 'signin';
  private busy = false;
  private errorMsg = '';

  // Keep draft values across error re-renders (passphrase is NEVER trimmed)
  private draftMayorName = '';
  private draftPassword = '';
  private showPassword = false;

  // Debounced live Mayor Name availability state for Create Town tab
  private availability: AvailabilityState = { kind: 'empty' };
  private availDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private availCheckSeq = 0;

  constructor(callbacks: LandingOverlayCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'landing-overlay';

    // Prevent clicks/scrolls inside overlay from panning the 3D background camera
    this.el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    this.el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

    this.el.addEventListener('click', (e) => {
      void this.handleClick(e);
    });
    this.el.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleFormSubmit(e.target as HTMLFormElement);
    });
    const handleFieldEvent = (e: Event) => {
      const target = e.target as HTMLInputElement | null;
      if (!target) return;
      if (target.name === 'mayorName') {
        this.draftMayorName = target.value;
        this.updateMayorCountDom();
        if (this.authTab === 'register') {
          this.scheduleMayorNameCheck(this.draftMayorName);
        } else {
          this.updateMayorInputTone();
        }
        this.syncSubmitButtonState();
      } else if (target.name === 'password') {
        // NEVER trim or filter passphrase characters
        this.draftPassword = target.value;
        if (this.authTab === 'register') {
          this.updatePasswordStatusDom();
        }
        this.syncSubmitButtonState();
      }
    };
    this.el.addEventListener('input', handleFieldEvent);
    // Password managers (Android AutofillService, Samsung Pass, Bitwarden, 1Password)
    // frequently fill fields programmatically and emit 'change' alongside or instead of 'input'.
    this.el.addEventListener('change', handleFieldEvent);

    this.render();
  }

  public getMode(): LandingViewState['mode'] {
    return this.viewState.mode;
  }

  public setState(next: LandingViewState): void {
    this.cancelAvailabilityCheck();
    this.viewState = next;
    this.busy = false;
    this.errorMsg =
      (next.mode === 'auth' || next.mode === 'title') && next.notice ? next.notice : '';
    if (next.mode === 'auth' && next.defaultTab) {
      this.authTab = next.defaultTab;
    }
    this.render();
    if (next.mode === 'auth' && this.authTab === 'register' && this.draftMayorName.length > 0) {
      this.scheduleMayorNameCheck(this.draftMayorName);
    }
  }

  public openAuth(tab: 'signin' | 'register'): void {
    this.cancelAvailabilityCheck();
    this.viewState = { mode: 'auth', defaultTab: tab };
    this.authTab = tab;
    this.errorMsg = '';
    this.render();
    if (tab === 'register' && this.draftMayorName.length > 0) {
      this.scheduleMayorNameCheck(this.draftMayorName);
    }
    this.focusPrimaryInputOnDesktop();
  }

  public returnToTitle(): void {
    if (this.busy) return;
    this.cancelAvailabilityCheck();
    this.viewState = { mode: 'title' };
    this.errorMsg = '';
    this.render();
  }

  /**
   * Handles global Escape key while the landing overlay is visible.
   * Returns `true` if Escape backed out of the Login/Register panel to the Title Screen.
   */
  public handleEscape(): boolean {
    if (!this.isVisible() || this.busy) return false;
    if (this.viewState.mode === 'auth') {
      this.callbacks.onUiSound?.('close');
      this.returnToTitle();
      return true;
    }
    return false;
  }

  public setAuthTab(tab: 'signin' | 'register'): void {
    this.cancelAvailabilityCheck();
    this.authTab = tab;
    this.errorMsg = '';
    this.render();
    if (tab === 'register' && this.draftMayorName.length > 0) {
      this.scheduleMayorNameCheck(this.draftMayorName);
    }
    this.focusPrimaryInputOnDesktop();
  }

  public show(): void {
    this.el.classList.remove('hidden');
  }

  public hide(): void {
    this.cancelAvailabilityCheck();
    this.el.classList.add('hidden');
  }

  public isVisible(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public setModalSuppressed(suppressed: boolean): void {
    this.el.classList.toggle('is-modal-suppressed', suppressed);
  }

  private focusPrimaryInputOnDesktop(): void {
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(pointer: coarse)').matches) return;
    const selector =
      this.draftMayorName.length > 0 && this.authTab === 'signin'
        ? 'input[name="password"]'
        : 'input[name="mayorName"]';
    const input = this.el.querySelector<HTMLInputElement>(selector);
    if (input) {
      requestAnimationFrame(() => {
        if (!this.isVisible() || this.viewState.mode !== 'auth') return;
        input.focus();
      });
    }
  }

  private cancelAvailabilityCheck(): void {
    if (this.availDebounceTimer) {
      clearTimeout(this.availDebounceTimer);
      this.availDebounceTimer = null;
    }
    this.availCheckSeq += 1;
  }

  private scheduleMayorNameCheck(
    raw: string,
    debounceMs = AVAILABILITY_DEBOUNCE_MS,
  ): void {
    this.cancelAvailabilityCheck();
    if (raw.length === 0) {
      this.availability = { kind: 'empty' };
      this.updateAvailabilityDom();
      this.syncSubmitButtonState();
      return;
    }
    if (!isValidMayorName(raw)) {
      this.availability = { kind: 'invalid', message: describeMayorNameError(raw) };
      this.updateAvailabilityDom();
      this.syncSubmitButtonState();
      return;
    }

    const seq = this.availCheckSeq;
    this.availability = { kind: 'checking', mayorName: raw };
    this.updateAvailabilityDom();
    this.syncSubmitButtonState();

    this.availDebounceTimer = setTimeout(() => {
      this.availDebounceTimer = null;
      void this.runMayorNameCheck(raw, seq);
    }, debounceMs);
  }

  private async runMayorNameCheck(mayorName: string, seq: number): Promise<void> {
    try {
      const resp = await this.callbacks.onCheckMayorName(mayorName);
      if (seq !== this.availCheckSeq) return;
      if (!resp.valid) {
        this.availability = {
          kind: 'invalid',
          message: resp.reason ?? describeMayorNameError(mayorName),
        };
      } else if (resp.available) {
        this.availability = { kind: 'available', mayorName };
      } else {
        this.availability = { kind: 'taken', mayorName };
      }
    } catch {
      if (seq !== this.availCheckSeq) return;
      this.availability = {
        kind: 'error',
        mayorName,
        message: 'Could not verify Mayor Name — tap to retry',
      };
    }
    this.updateAvailabilityDom();
    this.syncSubmitButtonState();
  }

  private availabilityMarkup(): { readonly cls: string; readonly html: string } {
    const a = this.availability;
    switch (a.kind) {
      case 'empty':
        return {
          cls: 'auth-avail is-hint',
          html: `<span>${MAYOR_NAME_RULE_TEXT}</span>`,
        };
      case 'invalid':
        return {
          cls: 'auth-avail is-invalid',
          html: `<span>✕ ${esc(a.message)}</span>`,
        };
      case 'checking':
        return {
          cls: 'auth-avail is-checking',
          html: `<span class="auth-avail-dot" aria-hidden="true"></span><span>Checking "${esc(a.mayorName)}"…</span>`,
        };
      case 'available':
        return {
          cls: 'auth-avail is-available',
          html: `<span>✓ "${esc(a.mayorName)}" is available</span>`,
        };
      case 'taken':
        return {
          cls: 'auth-avail is-taken',
          html: `<span>✕ "${esc(a.mayorName)}" is already taken</span>`,
        };
      case 'error':
        return {
          cls: 'auth-avail is-invalid is-clickable',
          html: `<button type="button" class="auth-avail-retry" data-act="retry-check">✕ ${esc(a.message)}</button>`,
        };
    }
  }

  private passwordStatusMarkup(): { readonly cls: string; readonly html: string } {
    if (this.draftPassword.length === 0) {
      return {
        cls: 'auth-avail hidden',
        html: '',
      };
    }
    const bytes = utf8Encoder.encode(this.draftPassword).byteLength;
    if (bytes > MAX_PASSWORD_UTF8_BYTES) {
      return {
        cls: 'auth-avail is-invalid',
        html: `<span>✕ Passphrase must be at most ${MAX_PASSWORD_UTF8_BYTES} bytes</span>`,
      };
    }
    return {
      cls: 'auth-avail hidden',
      html: '',
    };
  }

  private mayorInputToneClass(): string {
    if (this.authTab !== 'register') return '';
    if (this.availability.kind === 'available') return 'is-valid';
    if (
      this.availability.kind === 'invalid' ||
      this.availability.kind === 'taken'
    ) {
      return 'is-invalid';
    }
    return '';
  }

  private updateMayorInputTone(): void {
    const wrap = this.el.querySelector<HTMLElement>('[data-mayor-wrap]');
    if (!wrap) return;
    wrap.classList.remove('is-valid', 'is-invalid');
    const cls = this.mayorInputToneClass();
    if (cls) wrap.classList.add(cls);
  }

  private updateMayorCountDom(): void {
    const countEl = this.el.querySelector<HTMLElement>('[data-mayor-count]');
    if (!countEl) return;
    const len = this.draftMayorName.length;
    countEl.textContent = `${len}/${MAYOR_NAME_MAX_LENGTH}`;
    countEl.classList.toggle(
      'is-ok',
      len >= MAYOR_NAME_MIN_LENGTH &&
        len <= MAYOR_NAME_MAX_LENGTH &&
        !/[^A-Za-z]/.test(this.draftMayorName),
    );
    countEl.classList.toggle(
      'is-bad',
      len > MAYOR_NAME_MAX_LENGTH || /[^A-Za-z]/.test(this.draftMayorName),
    );
  }

  private updateAvailabilityDom(): void {
    const el = this.el.querySelector<HTMLElement>('[data-mayor-status]');
    if (el) {
      const { cls, html } = this.availabilityMarkup();
      el.className = cls;
      el.innerHTML = html;
    }
    this.updateMayorInputTone();
  }

  private updatePasswordStatusDom(): void {
    const el = this.el.querySelector<HTMLElement>('[data-pw-status]');
    const wrap = this.el.querySelector<HTMLElement>('[data-pw-wrap]');
    const { cls, html } = this.passwordStatusMarkup();
    if (el) {
      el.className = cls;
      el.innerHTML = html;
    }
    if (wrap) {
      const bytes = utf8Encoder.encode(this.draftPassword).byteLength;
      wrap.classList.toggle('is-invalid', bytes > MAX_PASSWORD_UTF8_BYTES);
      wrap.classList.toggle(
        'is-valid',
        this.draftPassword.length >= 1 && bytes <= MAX_PASSWORD_UTF8_BYTES,
      );
    }
  }

  private isSubmitDisabled(): boolean {
    if (this.busy) return true;
    if (this.authTab === 'register') {
      return (
        this.availability.kind !== 'available' ||
        this.availability.mayorName !== this.draftMayorName ||
        this.draftPassword.length < 1 ||
        utf8Encoder.encode(this.draftPassword).byteLength > MAX_PASSWORD_UTF8_BYTES
      );
    }
    return false;
  }

  private syncSubmitButtonState(): void {
    const btn = this.el.querySelector<HTMLButtonElement>('[data-auth-submit]');
    if (btn) {
      btn.disabled = this.isSubmitDisabled();
    }
  }

  private render(): void {
    const st = this.viewState;
    this.el.classList.toggle('is-title-mode', st.mode === 'title');
    this.el.classList.toggle('is-auth-mode', st.mode === 'auth');
    this.el.classList.toggle(
      'is-dialog-mode',
      st.mode === 'auth' || st.mode === 'checking' || st.mode === 'offline_retry',
    );

    if (st.mode === 'title') {
      this.el.innerHTML = `
        <div class="landing-top-chrome">
          <span class="landing-ver-pill" aria-label="Version ${APP_VERSION}">v${APP_VERSION}</span>
          <button type="button" class="hud-icon-btn landing-chrome-btn" data-act="settings" aria-label="Settings" title="Settings">
            ${icon('gear')}
          </button>
        </div>

        <main class="landing-hero" aria-label="Trade Frontier Title Screen">
          <div class="landing-crest" aria-hidden="true">${FRONTIER_CREST_SVG}</div>
          <h1 class="landing-title landing-hero-title">Trade Frontier</h1>
          <div class="landing-flourish" aria-hidden="true"><span></span></div>

          ${this.errorMsg ? `<div class="auth-error landing-hero-notice" role="alert">${esc(this.errorMsg)}</div>` : ''}

          <div class="landing-cta-row">
            <button type="button" class="insp-btn insp-btn-primary landing-cta-btn landing-cta-primary" data-open-auth="register">
              ${icon('hammer')}<span>Create Town</span>
            </button>
            <button type="button" class="insp-btn landing-cta-btn landing-cta-secondary" data-open-auth="signin">
              ${icon('townhall')}<span>Log In</span>
            </button>
          </div>
        </main>
      `;
      return;
    }

    if (st.mode === 'checking') {
      this.el.innerHTML = `
        <div class="landing-card landing-dialog-card" role="status" aria-live="polite">
          <div class="landing-head">
            <h1 class="landing-title landing-auth-title">Trade Frontier</h1>
            <div class="landing-flourish" aria-hidden="true"><span></span></div>
          </div>
          <div class="landing-body">
            <div class="landing-checking">
              <span class="landing-spinner" aria-hidden="true"></span>
              <span>Connecting to Trade Frontier…</span>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (st.mode === 'offline_retry') {
      this.el.innerHTML = `
        <div class="landing-card landing-dialog-card" role="dialog" aria-modal="true" aria-label="Reconnect to Trade Frontier">
          <div class="landing-auth-head">
            <span class="landing-head-spacer" aria-hidden="true"></span>
            <div class="landing-auth-title-group">
              <h1 class="landing-title landing-auth-title">Trade Frontier</h1>
              <p class="landing-auth-sub">Connection Interrupted</p>
            </div>
            <button type="button" class="landing-head-btn" data-act="settings" aria-label="Settings" title="Settings">
              ${icon('gear')}
            </button>
          </div>
          <div class="landing-body">
            <div class="landing-account-pill">
              <div class="landing-account-badge">${icon('crown')}<span>Saved Mayor Session</span></div>
              <div class="landing-account-name">${esc(st.account.mayorName)}</div>
            </div>
            <div class="auth-error" role="alert">${icon('wifi')}<span>${esc(this.errorMsg || st.errorMessage)}</span></div>
            <div class="landing-stack">
              <button type="button" class="insp-btn insp-btn-primary landing-btn-wide" data-act="retry" ${this.busy ? 'disabled' : ''}>
                ${this.busy ? '<span class="landing-spinner is-btn" aria-hidden="true"></span>' : icon('wifi')}<span>${this.busy ? 'Reconnecting…' : 'Retry Connection'}</span>
              </button>
              <button type="button" class="insp-btn insp-btn-ghost landing-btn-wide" data-act="logout" ${this.busy ? 'disabled' : ''}>
                ${icon('logout')}<span>Switch Mayor / Log Out</span>
              </button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    // Focused Auth view: Log In / Create Town over dimmed live 3D village
    const isReg = this.authTab === 'register';
    const avail = this.availabilityMarkup();
    const pwStatus = this.passwordStatusMarkup();
    const submitDisabled = this.isSubmitDisabled();
    const mayorTone = this.mayorInputToneClass();
    const mayorLen = this.draftMayorName.length;
    const mayorCountOk =
      mayorLen >= MAYOR_NAME_MIN_LENGTH &&
      mayorLen <= MAYOR_NAME_MAX_LENGTH &&
      !/[^A-Za-z]/.test(this.draftMayorName);
    const mayorCountBad =
      mayorLen > MAYOR_NAME_MAX_LENGTH || /[^A-Za-z]/.test(this.draftMayorName);
    const pwBytes = utf8Encoder.encode(this.draftPassword).byteLength;
    const pwTone = !isReg
      ? ''
      : pwBytes > MAX_PASSWORD_UTF8_BYTES
        ? 'is-invalid'
        : this.draftPassword.length >= 1
          ? 'is-valid'
          : '';

    this.el.innerHTML = `
      <div class="landing-card landing-dialog-card is-auth-card" role="dialog" aria-modal="true" aria-label="${isReg ? 'Create Town' : 'Log In to Trade Frontier'}">
        <div class="landing-auth-head">
          <button type="button" class="landing-head-btn" data-act="back-to-title" aria-label="Back to Title" title="Back to Title" ${this.busy ? 'disabled' : ''}>
            ${icon('arrowLeft')}
          </button>
          <div class="landing-auth-title-group">
            <h1 class="landing-title landing-auth-title">Trade Frontier</h1>
          </div>
          <button type="button" class="landing-head-btn" data-act="settings" aria-label="Settings" title="Settings">
            ${icon('gear')}
          </button>
        </div>

        <div class="landing-body">
          <div class="auth-tabs" role="tablist">
            <button type="button" role="tab" class="auth-tab ${!isReg ? 'is-active' : ''}" data-authtab="signin" aria-selected="${!isReg}">Log In</button>
            <button type="button" role="tab" class="auth-tab ${isReg ? 'is-active' : ''}" data-authtab="register" aria-selected="${isReg}">Create Town</button>
          </div>

          ${this.errorMsg ? `<div class="auth-error" role="alert">${icon('hungry')}<span>${esc(this.errorMsg)}</span></div>` : ''}

          <form
            id="tf-auth-form"
            class="auth-form"
            method="post"
            action="https://tf.senkrov.com/api/auth/${isReg ? 'register' : 'login'}"
            autocomplete="on"
            novalidate
          >
            <div class="auth-grid">
              <div class="auth-field">
                <label class="auth-field-label-row" for="tf-auth-mayor">
                  <span>Mayor Name</span>
                  ${
                    isReg
                      ? `<span class="auth-char-count ${mayorCountOk ? 'is-ok' : ''} ${mayorCountBad ? 'is-bad' : ''}" data-mayor-count>${mayorLen}/${MAYOR_NAME_MAX_LENGTH}</span>`
                      : ''
                  }
                </label>
                <div class="auth-input-wrap ${mayorTone}" data-mayor-wrap>
                  <span class="auth-input-ico" aria-hidden="true">${icon('crown')}</span>
                  <input
                    id="tf-auth-mayor"
                    type="text"
                    name="mayorName"
                    value="${esc(this.draftMayorName)}"
                    placeholder="3–12 letters (e.g. Alden)"
                    minlength="${MAYOR_NAME_MIN_LENGTH}"
                    maxlength="${MAYOR_NAME_MAX_LENGTH}"
                    inputmode="text"
                    enterkeyhint="next"
                    autocorrect="off"
                    spellcheck="false"
                    autocapitalize="off"
                    autocomplete="username"
                    required
                  />
                </div>
                ${
                  isReg
                    ? `<div class="${avail.cls}" data-mayor-status aria-live="polite">${avail.html}</div>`
                    : ''
                }
              </div>

              <div class="auth-field auth-field-password">
                <label class="auth-field-label-row" for="tf-auth-password">
                  <span>Passphrase</span>
                </label>
                <div class="auth-input-wrap auth-password-wrap ${pwTone}" data-pw-wrap>
                  <span class="auth-input-ico" aria-hidden="true">${icon('lock')}</span>
                  <input
                    id="tf-auth-password"
                    type="${this.showPassword ? 'text' : 'password'}"
                    name="password"
                    value="${esc(this.draftPassword)}"
                    placeholder="${isReg ? 'Choose a passphrase' : 'Enter passphrase'}"
                    enterkeyhint="done"
                    autocomplete="${isReg ? 'new-password' : 'current-password'}"
                    autocorrect="off"
                    spellcheck="false"
                    autocapitalize="off"
                    required
                  />
                  <button
                    type="button"
                    class="auth-pw-toggle"
                    data-act="toggle-pw"
                    aria-label="${this.showPassword ? 'Hide passphrase' : 'Show passphrase'}"
                    aria-pressed="${this.showPassword}"
                  >${icon(this.showPassword ? 'eyeOff' : 'eye')}</button>
                </div>
                ${
                  isReg
                    ? `<div class="${pwStatus.cls}" data-pw-status aria-live="polite">${pwStatus.html}</div>`
                    : ''
                }
              </div>
            </div>

            <div class="auth-submit-row">
              <button type="submit" class="insp-btn insp-btn-primary landing-btn-wide landing-submit-btn" data-auth-submit ${submitDisabled ? 'disabled' : ''}>
                ${
                  this.busy
                    ? '<span class="landing-spinner is-btn" aria-hidden="true"></span>'
                    : icon(isReg ? 'hammer' : 'townhall')
                }<span>${this.busy ? (isReg ? 'Creating Town…' : 'Logging In…') : isReg ? 'Create Town' : 'Log In'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  private togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
    const input = this.el.querySelector<HTMLInputElement>('input[name="password"]');
    const btn = this.el.querySelector<HTMLButtonElement>('[data-act="toggle-pw"]');
    if (input) {
      const selStart = input.selectionStart;
      const selEnd = input.selectionEnd;
      input.type = this.showPassword ? 'text' : 'password';
      if (selStart !== null && selEnd !== null) {
        try {
          input.setSelectionRange(selStart, selEnd);
        } catch {
          // Ignore selection range errors on unsupported inputs
        }
      }
    }
    if (btn) {
      btn.setAttribute('aria-label', this.showPassword ? 'Hide passphrase' : 'Show passphrase');
      btn.setAttribute('aria-pressed', String(this.showPassword));
      btn.innerHTML = icon(this.showPassword ? 'eyeOff' : 'eye');
    }
  }

  private async handleClick(e: MouseEvent): Promise<void> {
    const t = e.target as HTMLElement;

    // Clicking the dimmed backdrop outside the Auth dialog returns smoothly to Title Screen
    if (t === this.el && this.viewState.mode === 'auth' && !this.busy) {
      this.callbacks.onUiSound?.('close');
      this.returnToTitle();
      return;
    }

    const openAuthBtn = t.closest<HTMLElement>('[data-open-auth]');
    if (openAuthBtn && !this.busy) {
      const targetTab = openAuthBtn.dataset.openAuth === 'register' ? 'register' : 'signin';
      this.callbacks.onUiSound?.('open');
      this.openAuth(targetTab);
      return;
    }

    const tabBtn = t.closest<HTMLElement>('[data-authtab]');
    if (tabBtn && !this.busy) {
      const nextTab = tabBtn.dataset.authtab === 'register' ? 'register' : 'signin';
      if (nextTab !== this.authTab) {
        if (!tabBtn.classList.contains('auth-tab')) {
          this.callbacks.onUiSound?.('tap');
        }
        this.setAuthTab(nextTab);
      }
      return;
    }

    const actBtn = t.closest<HTMLElement>('[data-act]');
    if (!actBtn) return;
    const act = actBtn.dataset.act;

    if (act === 'toggle-pw') {
      this.callbacks.onUiSound?.('tap');
      this.togglePasswordVisibility();
      return;
    }
    if (act === 'retry-check') {
      this.callbacks.onUiSound?.('tap');
      this.scheduleMayorNameCheck(this.draftMayorName, 0);
      return;
    }

    if (this.busy) return;

    if (act === 'back-to-title') {
      this.callbacks.onUiSound?.('close');
      this.returnToTitle();
    } else if (act === 'settings') {
      this.callbacks.onSettings();
    } else if (act === 'logout') {
      this.busy = true;
      this.render();
      try {
        await this.callbacks.onLogout();
      } finally {
        this.busy = false;
      }
    } else if (act === 'retry') {
      this.busy = true;
      this.errorMsg = '';
      this.render();
      try {
        await this.callbacks.onRetryConnect();
      } catch (err) {
        this.errorMsg = err instanceof Error ? err.message : 'Unable to reach server.';
        this.callbacks.onUiSound?.('error');
      } finally {
        this.busy = false;
        this.render();
      }
    }
  }

  private async handleFormSubmit(form: HTMLFormElement): Promise<void> {
    if (this.busy) return;
    const mayorName =
      (form.elements.namedItem('mayorName') as HTMLInputElement | null)?.value ?? '';
    // NEVER .trim() passphrase! Leading/trailing spaces are valid characters.
    const password =
      (form.elements.namedItem('password') as HTMLInputElement | null)?.value ?? '';

    this.draftMayorName = mayorName;
    this.draftPassword = password;

    if (!isValidMayorName(mayorName)) {
      this.errorMsg = `Mayor Name must be ${MAYOR_NAME_RULE_TEXT}.`;
      this.callbacks.onUiSound?.('error');
      this.render();
      return;
    }
    if (password.length < 1) {
      this.errorMsg = 'Passphrase is required.';
      this.callbacks.onUiSound?.('error');
      this.render();
      return;
    }
    if (utf8Encoder.encode(password).byteLength > MAX_PASSWORD_UTF8_BYTES) {
      this.errorMsg = `Passphrase must be at most ${MAX_PASSWORD_UTF8_BYTES} bytes.`;
      this.callbacks.onUiSound?.('error');
      this.render();
      return;
    }
    if (this.authTab === 'register') {
      if (this.availability.kind !== 'available' || this.availability.mayorName !== mayorName) {
        this.errorMsg =
          this.availability.kind === 'taken'
            ? `"${mayorName}" is already taken.`
            : 'Please choose an available Mayor Name first.';
        this.callbacks.onUiSound?.('error');
        this.render();
        return;
      }
    }

    this.busy = true;
    this.errorMsg = '';
    // Keep the live <form> and <input> nodes mounted during submission so Android WebView's
    // AutofillManager and browser password managers can inspect the submitted credentials
    // and offer to save/update them cleanly.
    this.updateAuthBusyDom();

    try {
      if (this.authTab === 'register') {
        await this.callbacks.onRegister(mayorName, password);
      } else {
        await this.callbacks.onSignIn(mayorName, password);
      }
      await this.tryStorePasswordCredential(mayorName, password);
      this.draftPassword = '';
      this.showPassword = false;
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : 'Authentication failed.';
      this.callbacks.onUiSound?.('error');
      this.busy = false;
      this.render();
      if (this.authTab === 'register' && this.draftMayorName.length > 0) {
        this.scheduleMayorNameCheck(this.draftMayorName, 0);
      }
    }
  }

  private updateAuthBusyDom(): void {
    const errEl = this.el.querySelector<HTMLElement>('.auth-error');
    if (errEl && !this.errorMsg) {
      errEl.remove();
    }
    const isReg = this.authTab === 'register';
    const btn = this.el.querySelector<HTMLButtonElement>('[data-auth-submit]');
    if (btn) {
      btn.disabled = this.isSubmitDisabled();
      btn.innerHTML = `${
        this.busy
          ? '<span class="landing-spinner is-btn" aria-hidden="true"></span>'
          : icon(isReg ? 'hammer' : 'townhall')
      }<span>${this.busy ? (isReg ? 'Creating Town…' : 'Logging In…') : isReg ? 'Create Town' : 'Log In'}</span>`;
    }
  }

  private async tryStorePasswordCredential(mayorName: string, password: string): Promise<void> {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    const win = window as unknown as {
      PasswordCredential?: new (data: {
        id: string;
        password: string;
        name?: string;
      }) => Credential;
    };
    if (typeof win.PasswordCredential !== 'function' || !navigator.credentials?.store) {
      return;
    }
    try {
      const cred = new win.PasswordCredential({
        id: mayorName,
        password,
        name: mayorName,
      });
      await navigator.credentials.store(cred);
    } catch {
      // Best-effort browser/WebView password manager save hint
    }
  }
}
