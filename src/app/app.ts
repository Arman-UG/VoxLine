import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ArchitectureView } from './components/architecture-view';
import { DictateView } from './components/dictate-view';
import { DictionaryView } from './components/dictionary-view';
import { HistoryView } from './components/history-view';
import { LandingView } from './components/landing-view';
import { cleanTranscript, joinTranscriptSegments } from './core/cleanup';
import {
  SPEECH_LANGUAGES,
  STYLE_MODES,
  type NavView,
  type TranscriptEntry,
} from './core/models';
import { AppInstall } from './core/install';
import { FloatingWidget } from './core/pip';
import { SpeechEngine } from './core/speech';
import { StorageStore } from './core/storage';

interface NavItem {
  id: NavView;
  label: string;
  icon: string;
}

@Component({
  selector: 'app-root',
  imports: [MatIconModule, LandingView, DictateView, HistoryView, DictionaryView, ArchitectureView],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:keydown)': 'onWindowKeydown($event)',
    '(window:keyup)': 'onWindowKeyup($event)',
  },
})
export class App {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly install = inject(AppInstall);
  readonly store = inject(StorageStore);
  readonly speech = inject(SpeechEngine);
  readonly floating = inject(FloatingWidget);

  readonly pageMode = signal<'landing' | 'studio'>('landing');
  readonly activeView = signal<NavView>('dictate');
  readonly rawSegments = signal<string[]>([]);
  readonly rawText = computed(() => joinTranscriptSegments(this.rawSegments()));
  readonly mobileMenuOpen = signal<boolean>(false);
  readonly toastMessage = signal<string | null>(null);

  readonly languages = SPEECH_LANGUAGES;
  readonly navItems: readonly NavItem[] = [
    { id: 'dictate', label: 'Dictate', icon: 'mic' },
    { id: 'history', label: 'History', icon: 'history' },
    { id: 'dictionary', label: 'Dictionary', icon: 'menu_book' },
    { id: 'architecture', label: 'How it works', icon: 'architecture' },
  ];

  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private holdKeyActive = false;
  private lastSavedSignature = '';

  readonly currentTitle = computed(() => {
    switch (this.activeView()) {
      case 'dictate':
        return 'Dictation studio';
      case 'history':
        return 'History';
      case 'dictionary':
        return 'Dictionary';
      case 'architecture':
        return 'How it works';
    }
  });

  readonly cleanedSnapshot = computed(() => {
    const s = this.store.settings();
    return cleanTranscript(this.rawText(), {
      mode: s.mode,
      removeFillers: s.removeFillers,
      removeStutters: s.removeStutters,
      applyCommands: s.applyCommands,
      applySelfCorrections: s.applySelfCorrections,
      autoPunctuate: s.autoPunctuate,
      dictionary: this.store.dictionary(),
    });
  });

  readonly activeModeLabel = computed(() => {
    const id = this.store.settings().mode;
    return STYLE_MODES.find((m) => m.id === id)?.label ?? id;
  });

  readonly totalWordsSaved = computed(() =>
    this.store.history().reduce((sum, entry) => sum + entry.wordCount, 0)
  );

  readonly pillElapsed = computed(() => {
    const total = this.speech.elapsedSeconds();
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  });

  constructor() {
    if (this.isBrowser) {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1' || this.install.isInstalled()) {
        this.pageMode.set('studio');
      }
    }

    effect(() => {
      const result = this.cleanedSnapshot();
      const interim = this.speech.interimText();
      const preview = interim
        ? (result.cleaned ? `${result.cleaned} ${interim}` : interim)
        : result.cleaned;

      this.floating.sync({
        isListening: this.speech.isListening(),
        elapsedSeconds: this.speech.elapsedSeconds(),
        modeLabel: this.activeModeLabel(),
        cleanedPreview: preview,
        wordCount: result.stats.cleanWordCount,
        pushToTalk: this.store.settings().pushToTalk,
      });
    });
  }

  openStudio(): void {
    this.pageMode.set('studio');
    if (this.isBrowser) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  openLanding(): void {
    this.pageMode.set('landing');
    this.mobileMenuOpen.set(false);
    if (this.isBrowser) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  selectView(view: NavView): void {
    this.activeView.set(view);
    this.mobileMenuOpen.set(false);
  }

  onLanguageChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.updateSettings({ language: select.value });
    if (this.speech.isListening()) {
      this.speech.stop();
      this.startListening({ keepExisting: true });
    }
    this.showToast(`Language set to ${select.value}`);
  }

  toggleMic(): void {
    if (this.speech.isListening()) {
      this.speech.stop();
    } else {
      this.activeView.set('dictate');
      this.startListening();
    }
  }

  async toggleFloatingWidget(): Promise<void> {
    if (this.floating.isFloatingOpen()) {
      this.floating.close();
      return;
    }

    const result = this.cleanedSnapshot();
    const widgetMode = await this.floating.open(
      {
        isListening: this.speech.isListening(),
        elapsedSeconds: this.speech.elapsedSeconds(),
        modeLabel: this.activeModeLabel(),
        cleanedPreview: result.cleaned,
        wordCount: result.stats.cleanWordCount,
        pushToTalk: this.store.settings().pushToTalk,
      },
      {
        onToggleMic: () => this.toggleMic(),
        onCopy: () => void this.copyCurrentCleaned(),
        onClear: () => this.clearCurrentText(),
        onKeydown: (e: KeyboardEvent) => this.onWindowKeydown(e),
        onKeyup: (e: KeyboardEvent) => this.onWindowKeyup(e),
      }
    );

    if (widgetMode === 'pip') {
      this.showToast('Floating widget opened on top');
    } else {
      this.showToast('Compact floating bar enabled');
    }
  }

  async floatAndListen(): Promise<void> {
    if (this.floating.isFloatingOpen()) {
      this.floating.close();
      return;
    }

    // Start mic synchronously in the click handler before awaiting PiP so both stay inside the user gesture.
    this.activeView.set('dictate');
    if (!this.speech.isListening()) {
      this.startListening();
    }

    const result = this.cleanedSnapshot();
    const widgetMode = await this.floating.open(
      {
        isListening: this.speech.isListening(),
        elapsedSeconds: this.speech.elapsedSeconds(),
        modeLabel: this.activeModeLabel(),
        cleanedPreview: result.cleaned,
        wordCount: result.stats.cleanWordCount,
        pushToTalk: this.store.settings().pushToTalk,
      },
      {
        onToggleMic: () => this.toggleMic(),
        onCopy: () => void this.copyCurrentCleaned(),
        onClear: () => this.clearCurrentText(),
        onKeydown: (e: KeyboardEvent) => this.onWindowKeydown(e),
        onKeyup: (e: KeyboardEvent) => this.onWindowKeyup(e),
      }
    );

    if (widgetMode === 'pip') {
      this.showToast('Floating widget opened & listening');
    } else {
      this.showToast('Compact floating bar enabled & listening');
    }
  }

  async copyCurrentCleaned(): Promise<void> {
    const cleaned = this.cleanedSnapshot().cleaned;
    const interim = this.speech.interimText().trim();
    const text = interim ? (cleaned ? `${cleaned} ${interim}` : interim) : cleaned;
    if (!text) return;
    const copied = await this.floating.copyText(text);
    if (copied) {
      this.floating.flashCopied();
      this.showToast('Copied cleaned text to clipboard');
    } else {
      this.showToast('Press Ctrl+C to copy your text');
    }
  }

  setRawText(value: string): void {
    this.rawSegments.set(value.trim() ? [value] : []);
  }

  clearCurrentText(): void {
    if (this.speech.isListening()) {
      this.speech.stop();
    }
    this.rawSegments.set([]);
    this.lastSavedSignature = '';
    this.showToast('Transcript cleared');
  }

  private startListening(options?: { keepExisting?: boolean }): void {
    this.speech.flushPendingStop();
    const s = this.store.settings();
    const prevSegments = this.rawSegments();
    const prevRaw = joinTranscriptSegments(prevSegments);
    const shouldClear = !options?.keepExisting && s.clearOnNewSession && prevRaw.trim().length > 0;

    if (shouldClear) {
      if (s.autoSaveOnStop) {
        this.saveCurrentToHistoryIfNeeded(prevRaw, 1);
      }
      this.rawSegments.set([]);
      this.lastSavedSignature = '';
    }

    const started = this.speech.start(s.language, {
      onFinalChunk: (chunk) => {
        this.rawSegments.update((segments) => [...segments, chunk]);
      },
      onInterimChange: () => {
        // Rendered directly from speech.interimText() signal
      },
      onStop: (durationSeconds) => {
        void this.handleStopActions(durationSeconds);
      },
    });

    if (!started && shouldClear) {
      // Restore the prior transcript if the mic could not start (e.g., permission blocked).
      this.rawSegments.set(prevSegments);
    }
  }

  private saveCurrentToHistoryIfNeeded(raw: string, durationSeconds: number): boolean {
    const trimmedRaw = raw.trim();
    if (!trimmedRaw || trimmedRaw === this.lastSavedSignature) return false;
    const s = this.store.settings();
    const res = cleanTranscript(raw, {
      mode: s.mode,
      removeFillers: s.removeFillers,
      removeStutters: s.removeStutters,
      applyCommands: s.applyCommands,
      applySelfCorrections: s.applySelfCorrections,
      autoPunctuate: s.autoPunctuate,
      dictionary: this.store.dictionary(),
    });
    if (!res.cleaned) return false;
    this.store.addHistoryEntry({
      rawText: raw,
      cleanedText: res.cleaned,
      mode: s.mode,
      language: s.language,
      wordCount: res.stats.cleanWordCount,
      fillersRemoved: res.stats.fillersRemoved,
      durationSeconds: Math.max(1, durationSeconds),
    });
    this.lastSavedSignature = trimmedRaw;
    return true;
  }

  private async handleStopActions(durationSeconds: number): Promise<void> {
    const raw = this.rawText();
    if (!raw.trim()) return;
    const s = this.store.settings();
    const res = this.cleanedSnapshot();

    const saved = s.autoSaveOnStop ? this.saveCurrentToHistoryIfNeeded(raw, durationSeconds) : false;

    if (s.autoCopyOnStop && res.cleaned) {
      const copied = await this.floating.copyText(res.cleaned);
      if (copied) {
        this.floating.flashCopied();
        this.showToast(
          saved
            ? 'Copied & saved to history'
            : 'Stopped and copied cleaned text'
        );
      } else if (saved) {
        this.showToast('Saved to history');
      }
    } else if (saved) {
      this.showToast('Saved to history');
    }
  }

  onRestoreEntry(entry: TranscriptEntry): void {
    this.setRawText(entry.rawText || entry.cleanedText);
    this.store.updateSettings({ mode: entry.mode });
    this.activeView.set('dictate');
    this.showToast('Opened transcript in studio');
  }

  onWindowKeydown(event: KeyboardEvent): void {
    // Conflict-free trigger sent by the optional Windows AutoHotkey helper (VoxLineHotkey.ahk).
    if (event.code === 'F15') {
      event.preventDefault();
      if (event.repeat) return;
      if (this.pageMode() !== 'studio') {
        this.openStudio();
        this.activeView.set('dictate');
        this.startListening();
        return;
      }
      this.toggleMic();
      return;
    }

    if (this.pageMode() !== 'studio') return;
    // Ctrl+Space works as a comfortable 2-key shortcut on Windows/Linux/Mac;
    // Shift is optional so Ctrl+Shift+Space keeps working too, and Mac avoids Cmd+Space (Spotlight).
    const isCtrlSpace = event.ctrlKey && !event.altKey && event.code === 'Space';
    const isMetaShiftSpace =
      event.metaKey && event.shiftKey && !event.altKey && event.code === 'Space';
    if (!isCtrlSpace && !isMetaShiftSpace) return;
    event.preventDefault();

    if (this.store.settings().pushToTalk) {
      if (!event.repeat && !this.holdKeyActive) {
        this.holdKeyActive = true;
        if (!this.speech.isListening()) {
          this.activeView.set('dictate');
          this.startListening();
        }
      }
    } else if (!event.repeat) {
      this.toggleMic();
    }
  }

  onWindowKeyup(event: KeyboardEvent): void {
    if (!this.holdKeyActive) return;
    if (
      event.code === 'Space' ||
      event.key === 'Control' ||
      event.key === 'Shift' ||
      event.key === 'Meta'
    ) {
      this.holdKeyActive = false;
      if (this.store.settings().pushToTalk && this.speech.isListening()) {
        this.speech.stop();
      }
    }
  }

  showToast(message: string): void {
    this.toastMessage.set(message);
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.toastMessage.set(null);
      this.toastTimer = null;
    }, 2600);
  }
}
