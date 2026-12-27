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

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgIcon(doc: Document, paths: readonly string[], size = 15): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = doc.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

function fallbackExecCopy(doc: Document, text: string): boolean {
  try {
    const area = doc.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    area.style.opacity = '0';
    doc.body.appendChild(area);
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = doc.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

@Injectable({ providedIn: 'root' })
export class FloatingWidget {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private pipWindow: Window | null = null;
  private statusDotEl: HTMLElement | null = null;
  private statusLabelEl: HTMLElement | null = null;
  private metaEl: HTMLElement | null = null;
  private pillEl: HTMLButtonElement | null = null;
  private pillTextEl: HTMLElement | null = null;
  private previewEl: HTMLElement | null = null;
  private copyBtnEl: HTMLButtonElement | null = null;
  private clearBtnEl: HTMLButtonElement | null = null;
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;
  private showingCopied = false;
  private lastState: FloatingWidgetState | null = null;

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

  async open(
    state: FloatingWidgetState,
    callbacks: FloatingWidgetCallbacks
  ): Promise<'pip' | 'fallback'> {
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
      const win = await pip.requestWindow({ width: 320, height: 148 });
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

  async copyText(text: string): Promise<boolean> {
    if (!this.isBrowser || !text) return false;

    // Document PiP holds focus when its Copy button is clicked, so write via the PiP window first.
    const pipWin = this.pipWindow && !this.pipWindow.closed ? this.pipWindow : null;
    if (pipWin) {
      try {
        if (pipWin.navigator?.clipboard?.writeText) {
          await pipWin.navigator.clipboard.writeText(text);
          return true;
        }
      } catch {
        // try execCommand in PiP window
      }
      if (fallbackExecCopy(pipWin.document, text)) {
        return true;
      }
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall through to legacy textarea copy
    }

    return fallbackExecCopy(document, text);
  }

  flashCopied(): void {
    if (!this.pipWindow || this.pipWindow.closed) return;
    this.showingCopied = true;
    if (this.statusDotEl) {
      this.statusDotEl.style.background = '#34d399';
      this.statusDotEl.style.boxShadow = '0 0 0 3px rgba(52, 211, 153, 0.25)';
    }
    if (this.statusLabelEl) {
      this.statusLabelEl.textContent = 'Copied!';
      this.statusLabelEl.style.color = '#34d399';
    }
    if (this.copyBtnEl) {
      this.copyBtnEl.style.borderColor = '#10b981';
      this.copyBtnEl.style.color = '#34d399';
      this.copyBtnEl.style.background = 'rgba(16, 185, 129, 0.14)';
    }
    if (this.copiedTimer !== null) {
      clearTimeout(this.copiedTimer);
    }
    this.copiedTimer = setTimeout(() => {
      this.copiedTimer = null;
      this.showingCopied = false;
      if (this.statusLabelEl) {
        this.statusLabelEl.style.color = '#e4e4e7';
      }
      if (this.copyBtnEl) {
        this.copyBtnEl.style.borderColor = 'rgba(255, 255, 255, 0.14)';
        this.copyBtnEl.style.color = '#d4d4d8';
        this.copyBtnEl.style.background = 'rgba(255, 255, 255, 0.05)';
      }
      if (this.lastState) {
        this.sync(this.lastState);
      }
    }, 1500);
  }

  sync(state: FloatingWidgetState): void {
    this.lastState = state;
    if (!this.pipWindow || this.pipWindow.closed) return;

    const hasText = Boolean(state.cleanedPreview.trim());

    if (!this.showingCopied) {
      if (this.statusDotEl) {
        this.statusDotEl.style.background = state.isListening ? '#ef4444' : '#10b981';
        this.statusDotEl.style.boxShadow = state.isListening
          ? '0 0 0 3px rgba(239, 68, 68, 0.25)'
          : 'none';
      }

      if (this.statusLabelEl) {
        this.statusLabelEl.textContent = state.isListening ? 'Listening' : 'Ready';
        this.statusLabelEl.style.color = '#e4e4e7';
      }
    }

    if (this.metaEl) {
      if (state.isListening) {
        const mins = Math.floor(state.elapsedSeconds / 60);
        const secs = state.elapsedSeconds % 60;
        this.metaEl.textContent = `${mins}:${String(secs).padStart(2, '0')}`;
      } else {
        this.metaEl.textContent =
          state.wordCount > 0 ? `${state.modeLabel} · ${state.wordCount}w` : state.modeLabel;
      }
    }

    if (this.pillEl) {
      this.pillEl.dataset['listening'] = state.isListening ? 'true' : 'false';
      this.pillEl.setAttribute(
        'aria-label',
        state.isListening ? 'Stop dictation' : 'Start dictation'
      );
    }

    if (this.pillTextEl) {
      this.pillTextEl.textContent = state.isListening ? 'Stop' : 'Speak';
    }

    if (this.copyBtnEl) {
      this.copyBtnEl.disabled = !hasText;
      this.copyBtnEl.style.opacity = hasText ? '1' : '0.35';
    }

    if (this.clearBtnEl) {
      this.clearBtnEl.disabled = !hasText;
      this.clearBtnEl.style.opacity = hasText ? '1' : '0.35';
    }

    if (this.previewEl) {
      if (hasText) {
        this.previewEl.textContent = state.cleanedPreview.replace(/\s+/g, ' ').trim();
        this.previewEl.style.color = '#e4e4e7';
      } else {
        this.previewEl.textContent = state.pushToTalk
          ? 'Click Speak or hold Ctrl+Shift+Space · auto-copies'
          : 'Click Speak or press Ctrl+Shift+Space · auto-copies';
        this.previewEl.style.color = '#71717a';
      }
    }
  }

  private clearRefs(): void {
    if (this.copiedTimer !== null) {
      clearTimeout(this.copiedTimer);
      this.copiedTimer = null;
    }
    this.showingCopied = false;
    this.pipWindow = null;
    this.statusDotEl = null;
    this.statusLabelEl = null;
    this.metaEl = null;
    this.pillEl = null;
    this.pillTextEl = null;
    this.previewEl = null;
    this.copyBtnEl = null;
    this.clearBtnEl = null;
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
        font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        user-select: none;
      }
      body {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 12px 16px 14px;
        gap: 10px;
      }
      .top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 11.5px;
      }
      .status {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-weight: 600;
        color: #e4e4e7;
      }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 9999px;
        background: #10b981;
      }
      .meta {
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 11px;
        color: #a1a1aa;
        font-variant-numeric: tabular-nums;
      }
      .controls {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
      }
      .pill {
        flex: 1;
        height: 40px;
        border-radius: 9999px;
        background: #09090b;
        border: 1.5px solid rgba(255, 255, 255, 0.24);
        color: #f4f4f5;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        cursor: pointer;
        font-size: 13px;
        font-weight: 600;
        letter-spacing: -0.01em;
        transition: border-color 160ms ease, background 160ms ease, box-shadow 160ms ease;
      }
      .pill:hover {
        border-color: rgba(255, 255, 255, 0.45);
        background: #111114;
      }
      .pill[data-listening="true"] {
        background: #071912;
        border-color: #10b981;
        box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.2);
      }
      .bars {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        height: 16px;
      }
      .bar {
        width: 2.5px;
        height: 6px;
        border-radius: 9999px;
        background: #a1a1aa;
        transition: height 150ms ease, background 150ms ease;
      }
      .pill[data-listening="true"] .bar {
        height: 14px;
        background: #34d399;
        transform-origin: center;
        animation: wave 0.85s ease-in-out infinite;
      }
      .bar:nth-child(2) { animation-delay: 0.12s; }
      .bar:nth-child(3) { animation-delay: 0.24s; }
      .bar:nth-child(4) { animation-delay: 0.08s; }
      .bar:nth-child(5) { animation-delay: 0.2s; }
      .icon-btn {
        width: 36px;
        height: 36px;
        flex-shrink: 0;
        border-radius: 9999px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(255, 255, 255, 0.05);
        color: #d4d4d8;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background 150ms ease, border-color 150ms ease;
      }
      .icon-btn:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.14);
        border-color: rgba(255, 255, 255, 0.3);
      }
      .icon-btn:disabled {
        cursor: not-allowed;
      }
      .preview {
        font-size: 11.5px;
        line-height: 1.35;
        color: #71717a;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        text-align: center;
      }
      @keyframes wave {
        0%, 100% { transform: scaleY(0.32); opacity: 0.72; }
        50% { transform: scaleY(1); opacity: 1; }
      }
    `;
    doc.head.appendChild(style);

    const top = doc.createElement('div');
    top.className = 'top';

    const status = doc.createElement('div');
    status.className = 'status';
    const dot = doc.createElement('span');
    dot.className = 'dot';
    const statusLabel = doc.createElement('span');
    status.appendChild(dot);
    status.appendChild(statusLabel);
    this.statusDotEl = dot;
    this.statusLabelEl = statusLabel;

    const meta = doc.createElement('span');
    meta.className = 'meta';
    this.metaEl = meta;

    top.appendChild(status);
    top.appendChild(meta);

    const controls = doc.createElement('div');
    controls.className = 'controls';

    const clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'icon-btn';
    clearBtn.setAttribute('aria-label', 'Clear text');
    clearBtn.appendChild(
      createSvgIcon(doc, ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'], 15)
    );
    clearBtn.addEventListener('click', () => callbacks.onClear());
    this.clearBtnEl = clearBtn;

    const pill = doc.createElement('button');
    pill.type = 'button';
    pill.className = 'pill';
    pill.addEventListener('click', () => callbacks.onToggleMic());

    const bars = doc.createElement('span');
    bars.className = 'bars';
    bars.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 5; i++) {
      const b = doc.createElement('span');
      b.className = 'bar';
      bars.appendChild(b);
    }

    const pillText = doc.createElement('span');
    this.pillTextEl = pillText;
    pill.appendChild(bars);
    pill.appendChild(pillText);
    this.pillEl = pill;

    const copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'icon-btn';
    copyBtn.setAttribute('aria-label', 'Copy cleaned text');
    copyBtn.appendChild(
      createSvgIcon(
        doc,
        [
          'M9 9h10v10H9z',
          'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
        ],
        15
      )
    );
    copyBtn.addEventListener('click', () => callbacks.onCopy());
    this.copyBtnEl = copyBtn;

    controls.appendChild(clearBtn);
    controls.appendChild(pill);
    controls.appendChild(copyBtn);

    const preview = doc.createElement('p');
    preview.className = 'preview';
    this.previewEl = preview;

    doc.body.appendChild(top);
    doc.body.appendChild(controls);
    doc.body.appendChild(preview);

    this.sync(state);
  }
}
