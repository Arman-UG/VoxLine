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
  private pillEl: HTMLButtonElement | null = null;
  private timerEl: HTMLElement | null = null;
  private hintEl: HTMLElement | null = null;
  private copyBtnEl: HTMLButtonElement | null = null;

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
      const win = await pip.requestWindow({ width: 260, height: 84 });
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

    if (this.pillEl) {
      this.pillEl.dataset['listening'] = state.isListening ? 'true' : 'false';
      this.pillEl.setAttribute(
        'aria-label',
        state.isListening ? 'Stop dictation' : 'Start dictation'
      );
      this.pillEl.title = state.isListening
        ? 'Listening — click to stop & copy'
        : state.pushToTalk
          ? 'Click or hold Alt+Space to dictate'
          : 'Click or press Alt+Space to dictate';
    }

    if (this.timerEl) {
      const mins = Math.floor(state.elapsedSeconds / 60);
      const secs = state.elapsedSeconds % 60;
      this.timerEl.textContent = `${String(mins).padStart(1, '0')}:${String(secs).padStart(2, '0')}`;
    }

    if (this.copyBtnEl) {
      const hasText = Boolean(state.cleanedPreview.trim());
      this.copyBtnEl.disabled = !hasText;
      this.copyBtnEl.style.opacity = hasText ? '1' : '0.35';
    }

    if (this.hintEl) {
      if (state.isListening) {
        this.hintEl.textContent = 'Click pill to stop';
      } else if (state.wordCount > 0) {
        this.hintEl.textContent = `${state.wordCount} words ready`;
      } else {
        this.hintEl.textContent = state.modeLabel;
      }
    }
  }

  private clearRefs(): void {
    this.pipWindow = null;
    this.pillEl = null;
    this.timerEl = null;
    this.hintEl = null;
    this.copyBtnEl = null;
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
      html, body {
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #141416;
        color: #f4f4f5;
        font-family: system-ui, -apple-system, sans-serif;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
        user-select: none;
      }
      .row {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }
      .pill {
        position: relative;
        width: 112px;
        height: 34px;
        border-radius: 9999px;
        background: #060607;
        border: 1.5px solid rgba(255, 255, 255, 0.36);
        box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.7), 0 6px 18px rgba(0, 0, 0, 0.45);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        cursor: pointer;
        transition: border-color 180ms ease, box-shadow 180ms ease, width 180ms ease, background 180ms ease;
      }
      .pill:hover {
        border-color: rgba(255, 255, 255, 0.65);
        background: #0b0b0d;
      }
      .pill[data-listening="true"] {
        width: 138px;
        border-color: #10b981;
        box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.25), 0 6px 22px rgba(16, 185, 129, 0.22);
      }
      .bars {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 3px;
        height: 16px;
        opacity: 0;
        transition: opacity 180ms ease;
      }
      .pill:hover .bars {
        opacity: 0.78;
      }
      .pill[data-listening="true"] .bars {
        opacity: 1;
      }
      .bar {
        width: 2.5px;
        height: 14px;
        border-radius: 9999px;
        background: #f4f4f5;
        transform: scaleY(0.28);
        transform-origin: center;
      }
      .pill[data-listening="true"] .bar {
        background: #34d399;
        animation: wave 0.85s ease-in-out infinite;
      }
      .bar:nth-child(2) { animation-delay: 0.12s; }
      .bar:nth-child(3) { animation-delay: 0.24s; }
      .bar:nth-child(4) { animation-delay: 0.08s; }
      .bar:nth-child(5) { animation-delay: 0.28s; }
      .bar:nth-child(6) { animation-delay: 0.16s; }
      .bar:nth-child(7) { animation-delay: 0.34s; }
      .timer {
        display: none;
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 11px;
        font-weight: 600;
        color: #d4d4d8;
        font-variant-numeric: tabular-nums;
        margin-left: 6px;
      }
      .pill[data-listening="true"] .timer {
        display: inline;
      }
      .icon-btn {
        width: 26px;
        height: 26px;
        border-radius: 9999px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        background: rgba(255, 255, 255, 0.06);
        color: #d4d4d8;
        font-size: 11px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        opacity: 0;
        transition: opacity 160ms ease, background 160ms ease;
      }
      body:hover .icon-btn,
      .icon-btn:focus-visible {
        opacity: 1;
      }
      .icon-btn:hover {
        background: rgba(255, 255, 255, 0.16);
      }
      .icon-btn:disabled {
        cursor: not-allowed;
      }
      .hint {
        font-size: 10px;
        color: rgba(212, 212, 216, 0.55);
        letter-spacing: 0.01em;
        opacity: 0;
        transition: opacity 160ms ease;
      }
      body:hover .hint {
        opacity: 1;
      }
      @keyframes wave {
        0%, 100% { transform: scaleY(0.32); opacity: 0.7; }
        50% { transform: scaleY(1); opacity: 1; }
      }
    `;
    doc.head.appendChild(style);

    const row = doc.createElement('div');
    row.className = 'row';

    const clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'icon-btn';
    clearBtn.title = 'Clear text';
    clearBtn.setAttribute('aria-label', 'Clear text');
    clearBtn.textContent = '×';
    clearBtn.addEventListener('click', () => callbacks.onClear());

    const pill = doc.createElement('button');
    pill.type = 'button';
    pill.className = 'pill';
    pill.addEventListener('click', () => callbacks.onToggleMic());
    this.pillEl = pill;

    const bars = doc.createElement('span');
    bars.className = 'bars';
    bars.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 7; i++) {
      const b = doc.createElement('span');
      b.className = 'bar';
      bars.appendChild(b);
    }
    pill.appendChild(bars);

    const timer = doc.createElement('span');
    timer.className = 'timer';
    pill.appendChild(timer);
    this.timerEl = timer;

    const copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'icon-btn';
    copyBtn.title = 'Copy cleaned text';
    copyBtn.setAttribute('aria-label', 'Copy cleaned text');
    copyBtn.textContent = '⧉';
    copyBtn.addEventListener('click', () => callbacks.onCopy());
    this.copyBtnEl = copyBtn;

    row.appendChild(clearBtn);
    row.appendChild(pill);
    row.appendChild(copyBtn);

    const hint = doc.createElement('span');
    hint.className = 'hint';
    this.hintEl = hint;

    doc.body.appendChild(row);
    doc.body.appendChild(hint);

    this.sync(state);
  }
}
