import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

interface DocumentPictureInPictureLike {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
  window?: Window | null;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureLike;
  }
}

export interface FloatingWidgetCallbacks {
  onToggleMic: () => void;
  onCopy: () => void;
  onClear: () => void;
  onKeydown?: (event: KeyboardEvent) => void;
  onKeyup?: (event: KeyboardEvent) => void;
}

export interface FloatingWidgetState {
  isListening: boolean;
  elapsedSeconds: number;
  modeLabel: string;
  cleanedPreview: string;
  wordCount: number;
  pushToTalk: boolean;
}

@Injectable({ providedIn: 'root' })
export class FloatingWidget {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private pipWindow: Window | null = null;
  private statusEl: HTMLElement | null = null;
  private timerEl: HTMLElement | null = null;
  private previewEl: HTMLElement | null = null;
  private micBtnEl: HTMLButtonElement | null = null;
  private copyBtnEl: HTMLButtonElement | null = null;
  private metaEl: HTMLElement | null = null;

  readonly isPipSupported = signal<boolean>(false);
  readonly isFloatingOpen = signal<boolean>(false);
  readonly isCompactFallback = signal<boolean>(false);

  constructor() {
    if (this.isBrowser) {
      this.isPipSupported.set(
        typeof window.documentPictureInPicture?.requestWindow === 'function'
      );
    }
  }

  async open(state: FloatingWidgetState, callbacks: FloatingWidgetCallbacks): Promise<'pip' | 'fallback'> {
    if (!this.isBrowser) return 'fallback';

    if (this.pipWindow && !this.pipWindow.closed) {
      this.pipWindow.focus();
      this.sync(state);
      return 'pip';
    }

    const pip = window.documentPictureInPicture;
    if (!pip || typeof pip.requestWindow !== 'function') {
      this.isCompactFallback.set(true);
      this.isFloatingOpen.set(true);
      return 'fallback';
    }

    try {
      const win = await pip.requestWindow({ width: 360, height: 220 });
      this.pipWindow = win;
      this.buildPipDocument(win, state, callbacks);
      if (callbacks.onKeydown) {
        const kd = callbacks.onKeydown;
        win.addEventListener('keydown', (e: KeyboardEvent) => kd(e));
      }
      if (callbacks.onKeyup) {
        const ku = callbacks.onKeyup;
        win.addEventListener('keyup', (e: KeyboardEvent) => ku(e));
      }
      win.addEventListener('pagehide', () => {
        this.clearRefs();
        this.isFloatingOpen.set(false);
      });
      this.isCompactFallback.set(false);
      this.isFloatingOpen.set(true);
      return 'pip';
    } catch {
      this.isCompactFallback.set(true);
      this.isFloatingOpen.set(true);
      return 'fallback';
    }
  }

  close(): void {
    if (this.pipWindow && !this.pipWindow.closed) {
      this.pipWindow.close();
    }
    this.clearRefs();
    this.isCompactFallback.set(false);
    this.isFloatingOpen.set(false);
  }

  sync(state: FloatingWidgetState): void {
    if (!this.pipWindow || this.pipWindow.closed) return;

    if (this.statusEl) {
      this.statusEl.textContent = state.isListening ? 'Listening...' : 'Ready';
      this.statusEl.style.color = state.isListening ? '#dc2626' : '#059669';
    }

    if (this.timerEl) {
      const mins = Math.floor(state.elapsedSeconds / 60);
      const secs = state.elapsedSeconds % 60;
      this.timerEl.textContent = state.isListening
        ? `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
        : state.modeLabel;
    }

    if (this.micBtnEl) {
      this.micBtnEl.textContent = state.isListening ? 'Stop' : 'Speak';
      this.micBtnEl.style.background = state.isListening ? '#dc2626' : '#059669';
    }

    if (this.copyBtnEl) {
      this.copyBtnEl.disabled = !state.cleanedPreview.trim();
      this.copyBtnEl.style.opacity = state.cleanedPreview.trim() ? '1' : '0.45';
    }

    if (this.previewEl) {
      if (state.cleanedPreview.trim()) {
        this.previewEl.textContent = state.cleanedPreview;
        this.previewEl.style.color = '#111827';
      } else {
        this.previewEl.textContent = state.pushToTalk
          ? 'Hold Alt+Space or click Speak to dictate over any app.'
          : 'Click Speak or press Alt+Space. Text auto-copies on stop.';
        this.previewEl.style.color = '#6b7280';
      }
    }

    if (this.metaEl) {
      this.metaEl.textContent = `${state.wordCount} words · VoxLine`;
    }
  }

  private clearRefs(): void {
    this.pipWindow = null;
    this.statusEl = null;
    this.timerEl = null;
    this.previewEl = null;
    this.micBtnEl = null;
    this.copyBtnEl = null;
    this.metaEl = null;
  }

  private buildPipDocument(
    win: Window,
    state: FloatingWidgetState,
    callbacks: FloatingWidgetCallbacks
  ): void {
    const doc = win.document;
    doc.title = 'VoxLine';

    const style = doc.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        font-family: system-ui, -apple-system, sans-serif;
        background: #ffffff;
        color: #111827;
        height: 100vh;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 12px 14px;
        gap: 10px;
      }
      .top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
        font-weight: 600;
      }
      .meta-right {
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 11px;
        color: #6b7280;
        font-weight: 500;
      }
      .preview {
        flex: 1;
        overflow-y: auto;
        font-size: 13px;
        line-height: 1.5;
        white-space: pre-wrap;
        padding: 8px 10px;
        border-radius: 10px;
        border: 1px solid #e5e7eb;
        background: #f9fafb;
      }
      .bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      button {
        border: none;
        cursor: pointer;
        border-radius: 8px;
        font-size: 12px;
        font-weight: 600;
        padding: 7px 12px;
        transition: opacity 150ms ease;
      }
      button.primary {
        color: #ffffff;
        background: #059669;
        min-width: 74px;
      }
      button.secondary {
        color: #374151;
        background: #ffffff;
        border: 1px solid #d1d5db;
        padding: 6px 10px;
      }
      button:disabled {
        cursor: not-allowed;
      }
      .foot {
        font-size: 11px;
        color: #6b7280;
        font-variant-numeric: tabular-nums;
      }
    `;
    doc.head.appendChild(style);

    const top = doc.createElement('div');
    top.className = 'top';
    const status = doc.createElement('span');
    this.statusEl = status;
    const timer = doc.createElement('span');
    timer.className = 'meta-right';
    this.timerEl = timer;
    top.appendChild(status);
    top.appendChild(timer);

    const preview = doc.createElement('div');
    preview.className = 'preview';
    this.previewEl = preview;

    const bar = doc.createElement('div');
    bar.className = 'bar';
    const foot = doc.createElement('span');
    foot.className = 'foot';
    this.metaEl = foot;

    const actions = doc.createElement('div');
    actions.className = 'actions';

    const clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'secondary';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', () => callbacks.onClear());

    const copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'secondary';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', () => callbacks.onCopy());
    this.copyBtnEl = copyBtn;

    const micBtn = doc.createElement('button');
    micBtn.type = 'button';
    micBtn.className = 'primary';
    micBtn.addEventListener('click', () => callbacks.onToggleMic());
    this.micBtnEl = micBtn;

    actions.appendChild(clearBtn);
    actions.appendChild(copyBtn);
    actions.appendChild(micBtn);

    bar.appendChild(foot);
    bar.appendChild(actions);

    doc.body.appendChild(top);
    doc.body.appendChild(preview);
    doc.body.appendChild(bar);

    this.sync(state);
  }
}
