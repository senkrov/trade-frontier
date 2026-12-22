import type { AccountSummary } from '../core';
import type {
  GraphicsQualitySetting,
  ResolvedGraphicsTier,
} from '../render/qualityController';
import { icon, type IconName } from './icons';
import {
  APP_VERSION,
  DEFAULT_MUSIC_VOLUME,
  DEFAULT_SOUND_VOLUME,
  snapVolumeToStep,
  stepVolume,
  type UserSettings,
} from './settingsStore';

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const BELL_ICON_SVG = `<svg class="tf-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.5a5.5 5.5 0 0 0-5.5 5.5v3.4c0 1.2-.5 2.4-1.4 3.2l-.6.6h15l-.6-.6c-.9-.8-1.4-2-1.4-3.2V9A5.5 5.5 0 0 0 12 3.5z" fill="#dfc48a" stroke="#3a3020" stroke-width="1.35" stroke-linejoin="round"/><path d="M9.6 18.2a2.5 2.5 0 0 0 4.8 0" fill="none" stroke="#dfc48a" stroke-width="1.8" stroke-linecap="round"/></svg>`;

export interface SettingsModalCallbacks {
  readonly onUpdateSettings?: (next: UserSettings) => void;
  readonly onSettingsChanged?: (next: UserSettings) => void;
  readonly onToggleNotifications?: (nextEnabled: boolean) => Promise<boolean>;
  readonly onOpenFeedback?: () => void;
  readonly onLogout: () => void;
  readonly onDeleteTown?: (confirmName: string) => Promise<void>;
  readonly onClose?: () => void;
}

export interface SettingsOpenOptions {
  readonly settings: UserSettings;
  readonly account: AccountSummary | null;
  readonly resolvedGraphicsTier?: ResolvedGraphicsTier;
  readonly notificationsSupported?: boolean;
}

type SettingsView = 'main' | 'delete_step1' | 'delete_step2';

export class SettingsModal {
  public readonly el: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly callbacks: SettingsModalCallbacks;
  private settings: UserSettings = {
    graphicsQuality: 'auto',
    soundVolume: DEFAULT_SOUND_VOLUME,
    musicVolume: DEFAULT_MUSIC_VOLUME,
    soundEnabled: true,
    musicEnabled: true,
    notificationsEnabled: false,
  };
  private account: AccountSummary | null = null;
  private resolvedGraphicsTier: ResolvedGraphicsTier = 'hd';
  private notificationsSupported = false;
  private notificationsBusy = false;
  private view: SettingsView = 'main';
  private deleteConfirmInput = '';
  private deleteBusy = false;
  private deleteError = '';

  constructor(callbacks: SettingsModalCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('div');
    this.el.className = 'modal-backdrop hidden';
    this.el.id = 'modal-settings';
    this.el.innerHTML = `
      <div class="modal-card panel-wide-split modal-settings-split" role="dialog" aria-modal="true" aria-label="Settings">
        <div class="modal-header">
          <div class="settings-split-header-row">
            <h2 class="modal-title">${icon('gear')}<span>Settings</span></h2>
            <span class="rpg-slots-pill settings-ver-pill">v${APP_VERSION}</span>
          </div>
        </div>
        <div class="modal-body tf-split-body settings-split-body ui-no-scrollbar"></div>
      </div>
    `;
    this.titleEl = this.el.querySelector('.modal-title') as HTMLElement;
    this.bodyEl = this.el.querySelector('.modal-body') as HTMLElement;
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener('click', (e) => this.handleClick(e));
    this.el.addEventListener('input', (e) => this.handleInput(e));
    this.el.addEventListener('submit', (e) => {
      const form = e.target as HTMLFormElement | null;
      if (form?.dataset.deleteForm === '1') {
        e.preventDefault();
        void this.executeDeleteTown();
      }
    });
  }

  public open(opts: SettingsOpenOptions): void {
    const rawSoundVol =
      typeof opts.settings.soundVolume === 'number'
        ? snapVolumeToStep(opts.settings.soundVolume)
        : opts.settings.soundEnabled
          ? DEFAULT_SOUND_VOLUME
          : 0;
    const rawMusicVol =
      typeof opts.settings.musicVolume === 'number'
        ? snapVolumeToStep(opts.settings.musicVolume)
        : opts.settings.musicEnabled
          ? DEFAULT_MUSIC_VOLUME
          : 0;
    this.settings = {
      graphicsQuality: opts.settings.graphicsQuality,
      soundVolume: rawSoundVol,
      musicVolume: rawMusicVol,
      soundEnabled: rawSoundVol > 0,
      musicEnabled: rawMusicVol > 0,
      notificationsEnabled: opts.settings.notificationsEnabled === true,
    };
    this.account = opts.account;
    if (opts.resolvedGraphicsTier) {
      this.resolvedGraphicsTier = opts.resolvedGraphicsTier;
    }
    this.notificationsSupported = opts.notificationsSupported === true;
    this.notificationsBusy = false;
    this.view = 'main';
    this.deleteConfirmInput = '';
    this.deleteBusy = false;
    this.deleteError = '';
    this.render();
    this.el.classList.remove('hidden');
  }

  public refreshResolvedGraphicsTier(tier: ResolvedGraphicsTier): void {
    if (this.resolvedGraphicsTier === tier) return;
    this.resolvedGraphicsTier = tier;
    if (this.isOpen() && this.view === 'main') this.render();
  }

  private emitSettings(next: UserSettings): void {
    this.settings = next;
    this.callbacks.onUpdateSettings?.(next);
    this.callbacks.onSettingsChanged?.(next);
    this.render();
  }

  private doesDeleteNameMatch(): boolean {
    if (!this.account) return false;
    return (
      this.deleteConfirmInput.trim().toLowerCase() ===
      this.account.mayorName.toLowerCase()
    );
  }

  private render(): void {
    if (this.view === 'delete_step1' && this.account) {
      this.bodyEl.classList.add('is-delete-view');
      this.titleEl.innerHTML = `${icon('trash')}<span>Delete Town</span>`;
      this.bodyEl.innerHTML = `
        <div class="settings-delete-flow" data-delete-step="1">
          <div class="insp-alert is-danger settings-delete-warn">
            ${icon('trash')}
            <div>
              <strong>Permanently delete your town?</strong>
              <p>This permanently erases your town, Mayor account, pinned mayors, and trade offers from the database. Your Mayor Name (<strong>${esc(this.account.mayorName)}</strong>) will become available again. This cannot be undone.</p>
            </div>
          </div>
          <div class="settings-delete-actions">
            <button type="button" class="insp-btn insp-btn-ghost" data-act="delete-cancel">Cancel</button>
            <button type="button" class="insp-btn insp-btn-danger" data-act="delete-continue">Continue</button>
          </div>
        </div>
      `;
      return;
    }

    if (this.view === 'delete_step2' && this.account) {
      this.bodyEl.classList.add('is-delete-view');
      const mayorName = this.account.mayorName;
      const matches = this.doesDeleteNameMatch();
      this.titleEl.innerHTML = `${icon('trash')}<span>Confirm Deletion</span>`;
      this.bodyEl.innerHTML = `
        <form class="settings-delete-flow" data-delete-step="2" data-delete-form="1" novalidate>
          <p class="settings-delete-prompt">
            Type your Mayor Name <strong class="settings-delete-mayor">${esc(mayorName)}</strong> to permanently delete your town.
          </p>
          <label class="auth-field">
            <span>Mayor Name</span>
            <input
              type="text"
              name="confirmMayorName"
              value="${esc(this.deleteConfirmInput)}"
              placeholder="${esc(mayorName)}"
              autocomplete="off"
              autocorrect="off"
              spellcheck="false"
              autocapitalize="off"
              ${this.deleteBusy ? 'disabled' : ''}
            />
          </label>
          <div class="auth-error ${this.deleteError ? '' : 'hidden'}" data-delete-error="1">${esc(this.deleteError)}</div>
          <div class="settings-delete-actions">
            <button type="button" class="insp-btn insp-btn-ghost" data-act="delete-cancel" ${this.deleteBusy ? 'disabled' : ''}>Cancel</button>
            <button type="submit" class="insp-btn insp-btn-danger" data-delete-submit="1" ${!matches || this.deleteBusy ? 'disabled' : ''}>
              ${icon('trash')}<span>${this.deleteBusy ? 'Deleting…' : 'Delete Town'}</span>
            </button>
          </div>
        </form>
      `;
      return;
    }

    this.bodyEl.classList.remove('is-delete-view');
    this.titleEl.innerHTML = `${icon('gear')}<span>Settings</span>`;
    const q = this.settings.graphicsQuality;
    const autoTierLabel = this.resolvedGraphicsTier === 'hd' ? 'HD' : 'Eco';
    const qualityHint =
      q === 'auto'
        ? `Running ${autoTierLabel}`
        : q === 'hd'
          ? 'Shadows, AO & glow'
          : 'Smooth 60 FPS';

    const qualityBtn = (mode: GraphicsQualitySetting, label: string) => {
      const active = q === mode;
      return `<button type="button" class="seg-btn settings-quality-btn ${active ? 'is-active' : ''}" data-quality="${mode}" role="radio" aria-checked="${active}">${label}</button>`;
    };

    const volumeStepper = (
      key: 'sound' | 'music',
      label: string,
      ico: IconName,
      vol: number,
    ) => `
      <div class="settings-stepper-row">
        <span class="settings-toggle-left">${icon(ico)}<span>${label}</span></span>
        <div class="settings-stepper-ctrl" role="group" aria-label="${label} volume">
          <button type="button" class="settings-step-btn" data-act="${key}-minus" aria-label="Decrease ${label}" ${vol <= 0 ? 'disabled' : ''}>&minus;</button>
          <span class="settings-step-val ${vol === 0 ? 'is-off' : ''}">${vol === 0 ? 'Off' : `${vol}%`}</span>
          <button type="button" class="settings-step-btn" data-act="${key}-plus" aria-label="Increase ${label}" ${vol >= 100 ? 'disabled' : ''}>+</button>
        </div>
      </div>`;

    const graphicsCard = `
      <section class="tf-split-pane settings-pane-card ${this.account ? '' : 'is-grow'}">
        <div class="settings-label-row">
          <span class="settings-label">Graphics</span>
          <span class="settings-hint">${qualityHint}</span>
        </div>
        <div class="settings-quality-seg" role="radiogroup" aria-label="Graphics Quality">
          ${qualityBtn('auto', q === 'auto' ? `Auto (${autoTierLabel})` : 'Auto')}
          ${qualityBtn('eco', 'Eco')}
          ${qualityBtn('hd', 'HD')}
        </div>
      </section>`;

    const notifOn = this.settings.notificationsEnabled;
    const notificationsRow = this.notificationsSupported
      ? `
          <button
            type="button"
            class="settings-toggle-row settings-alerts-row"
            style="min-height:44px;padding:4px 9px 4px 10px;font-size:0.84rem"
            data-act="toggle-notifications"
            role="switch"
            aria-checked="${notifOn}"
            aria-label="Reminders — Upgrades and crops when away"
            title="Upgrades &amp; crops when away"
            ${this.notificationsBusy ? 'disabled' : ''}
          >
            <span class="settings-toggle-left">${BELL_ICON_SVG}<span>Reminders</span></span>
            <span class="settings-stepper-ctrl">
              <span class="settings-step-val ${notifOn ? '' : 'is-off'}" style="min-width:28px">${this.notificationsBusy ? '…' : notifOn ? 'On' : 'Off'}</span>
              <span class="tf-switch ${notifOn ? 'is-on' : ''}" aria-hidden="true"><span class="tf-switch-thumb"></span></span>
            </span>
          </button>`
      : '';

    const audioHeader = this.notificationsSupported
      ? `
        <div class="settings-label-row">
          <span class="settings-label">Audio &amp; Alerts</span>
          <span class="settings-hint">Upgrades &amp; crops when away</span>
        </div>`
      : `<div class="settings-label">Audio</div>`;

    const audioCard = `
      <section class="tf-split-pane settings-pane-card is-grow">
        ${audioHeader}
        <div class="settings-toggle-group">
          ${volumeStepper('sound', 'Sound', 'sound', this.settings.soundVolume)}
          ${volumeStepper('music', 'Music', 'music', this.settings.musicVolume)}
          ${notificationsRow}
        </div>
      </section>`;

    if (!this.account) {
      this.bodyEl.innerHTML = `
        <div class="tf-split-col">${graphicsCard}</div>
        <div class="tf-split-col">${audioCard}</div>
      `;
      return;
    }

    const feedbackCard = this.callbacks.onOpenFeedback
      ? `
      <section class="tf-split-pane settings-pane-card">
        <div class="settings-label">Feedback</div>
        <p class="settings-feedback-note">Share a bug, idea, or game screenshot.</p>
        <button type="button" class="insp-btn settings-feedback-btn" id="btn-settings-feedback" data-act="feedback">
          ${icon('feedback')}<span>Send Feedback</span>
        </button>
      </section>`
      : '';

    const accountCard = `
      <section class="tf-split-pane settings-pane-card settings-mayor-pane is-grow">
        <div class="settings-label">Mayor</div>
        <div class="account-summary-box">
          <strong>${esc(this.account.mayorName)}</strong>
          <button type="button" class="insp-btn insp-btn-ghost is-danger settings-logout-btn" data-act="logout">
            ${icon('logout')}<span>Log Out</span>
          </button>
        </div>
        <div class="settings-danger-sep">
          <button type="button" class="insp-btn insp-btn-ghost is-danger settings-delete-btn" data-act="delete-start">
            ${icon('trash')}<span>Delete Town</span>
          </button>
        </div>
      </section>`;

    this.bodyEl.innerHTML = `
      <div class="tf-split-col">
        ${graphicsCard}
        ${audioCard}
      </div>
      <div class="tf-split-col">
        ${feedbackCard}
        ${accountCard}
      </div>
    `;
  }

  private handleInput(e: Event): void {
    const target = e.target as HTMLInputElement | null;
    if (!target || target.name !== 'confirmMayorName') return;
    this.deleteConfirmInput = target.value;
    if (this.deleteError) {
      this.deleteError = '';
      const errEl = this.bodyEl.querySelector<HTMLElement>('[data-delete-error="1"]');
      if (errEl) {
        errEl.textContent = '';
        errEl.classList.add('hidden');
      }
    }
    const submitBtn = this.bodyEl.querySelector<HTMLButtonElement>('[data-delete-submit="1"]');
    if (submitBtn) {
      submitBtn.disabled = this.deleteBusy || !this.doesDeleteNameMatch();
    }
  }

  private async executeDeleteTown(): Promise<void> {
    if (this.deleteBusy || !this.account || !this.doesDeleteNameMatch()) return;
    if (!this.callbacks.onDeleteTown) return;
    const confirmName = this.deleteConfirmInput.trim();
    this.deleteBusy = true;
    this.deleteError = '';
    this.render();
    try {
      await this.callbacks.onDeleteTown(confirmName);
      this.deleteBusy = false;
      this.hide();
    } catch (err) {
      this.deleteBusy = false;
      this.deleteError =
        err instanceof Error && err.message
          ? err.message
          : 'Could not delete town. Please try again.';
      this.render();
    }
  }

  private async toggleNotifications(): Promise<void> {
    if (!this.notificationsSupported || this.notificationsBusy) return;
    const prevEnabled = this.settings.notificationsEnabled;
    const desired = !prevEnabled;
    if (!this.callbacks.onToggleNotifications) {
      this.emitSettings({ ...this.settings, notificationsEnabled: desired });
      return;
    }
    this.notificationsBusy = true;
    this.render();
    try {
      const resolved = await this.callbacks.onToggleNotifications(desired);
      const nextEnabled = resolved === true;
      this.notificationsBusy = false;
      if (nextEnabled !== this.settings.notificationsEnabled) {
        this.emitSettings({ ...this.settings, notificationsEnabled: nextEnabled });
      } else {
        this.render();
      }
    } catch {
      this.notificationsBusy = false;
      this.render();
    }
  }

  private handleClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    if (t === this.el || t.closest('[data-close]')) {
      if (!this.deleteBusy) this.hide();
      return;
    }
    const qRaw = t.closest<HTMLElement>('[data-quality]')?.dataset.quality;
    if (qRaw === 'auto' || qRaw === 'eco' || qRaw === 'hd') {
      if (this.settings.graphicsQuality !== qRaw) {
        this.emitSettings({ ...this.settings, graphicsQuality: qRaw });
      }
      return;
    }
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'sound-minus' || act === 'sound-plus') {
      const nextVol = stepVolume(this.settings.soundVolume, act === 'sound-plus' ? 1 : -1);
      if (nextVol !== this.settings.soundVolume) {
        this.emitSettings({
          ...this.settings,
          soundVolume: nextVol,
          soundEnabled: nextVol > 0,
        });
      }
      return;
    }
    if (act === 'music-minus' || act === 'music-plus') {
      const nextVol = stepVolume(this.settings.musicVolume, act === 'music-plus' ? 1 : -1);
      if (nextVol !== this.settings.musicVolume) {
        this.emitSettings({
          ...this.settings,
          musicVolume: nextVol,
          musicEnabled: nextVol > 0,
        });
      }
      return;
    }
    if (act === 'toggle-notifications') {
      void this.toggleNotifications();
      return;
    }
    if (act === 'feedback' && this.account && this.callbacks.onOpenFeedback) {
      this.hide(true);
      this.callbacks.onOpenFeedback();
      return;
    }
    if (act === 'logout') {
      this.hide();
      this.callbacks.onLogout();
      return;
    }
    if (act === 'delete-start' && this.account) {
      this.view = 'delete_step1';
      this.deleteConfirmInput = '';
      this.deleteError = '';
      this.render();
      return;
    }
    if (act === 'delete-continue' && this.account) {
      this.view = 'delete_step2';
      this.deleteConfirmInput = '';
      this.deleteError = '';
      this.render();
      const inputEl = this.bodyEl.querySelector<HTMLInputElement>('input[name="confirmMayorName"]');
      inputEl?.focus();
      return;
    }
    if (act === 'delete-cancel' && !this.deleteBusy) {
      this.view = 'main';
      this.deleteConfirmInput = '';
      this.deleteError = '';
      this.render();
    }
  }

  public isOpen(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public isBusy(): boolean {
    return this.deleteBusy;
  }

  public hide(silent = false): void {
    const wasOpen = this.isOpen();
    this.view = 'main';
    this.notificationsBusy = false;
    this.deleteConfirmInput = '';
    this.deleteBusy = false;
    this.deleteError = '';
    this.el.classList.add('hidden');
    if (wasOpen && !silent) this.callbacks.onClose?.();
  }
}
