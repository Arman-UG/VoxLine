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
import { cleanTranscript } from './core/cleanup';
import {
  SPEECH_LANGUAGES,
  STYLE_MODES,
  type NavView,
  type TranscriptEntry,
} from './core/models';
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
  readonly store = inject(StorageStore);
  readonly speech = inject(SpeechEngine);
  readonly floating = inject(FloatingWidget);

  readonly pageMode = signal<'landing' | 'studio'>('landing');
  readonly activeView = signal<NavView>('dictate');
  readonly rawText = signal<string>('');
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
      if (params.get('autostart') === '1') {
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
      this.startListening();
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

  async copyCurrentCleaned(): Promise<void> {
    const text = this.cleanedSnapshot().cleaned;
    if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(text);
      this.showToast('Copied cleaned text to clipboard');
    } catch {
      this.showToast('Press Ctrl+C to copy your text');
    }
  }

  clearCurrentText(): void {
    if (this.speech.isListening()) {
      this.speech.stop();
    }
    this.rawText.set('');
    this.showToast('Transcript cleared');
  }

  private startListening(): void {
    const lang = this.store.settings().language;
    this.speech.start(lang, {
      onFinalChunk: (chunk) => {
        this.rawText.update((curr) => (curr.trim() ? `${curr.trim()} ${chunk}` : chunk));
      },
      onInterimChange: () => {
        // Rendered directly from speech.interimText() signal
      },
      onStop: (durationSeconds) => {
        void this.handleStopActions(durationSeconds);
      },
    });
  }

  private async handleStopActions(durationSeconds: number): Promise<void> {
    const raw = this.rawText();
    if (!raw.trim()) return;
    const s = this.store.settings();
    const res = this.cleanedSnapshot();

    if (s.autoSaveOnStop && res.cleaned) {
      this.store.addHistoryEntry({
        rawText: raw,
        cleanedText: res.cleaned,
        mode: s.mode,
        language: s.language,
        wordCount: res.stats.cleanWordCount,
        fillersRemoved: res.stats.fillersRemoved,
        durationSeconds: Math.max(1, durationSeconds),
      });
    }

    if (s.autoCopyOnStop && res.cleaned && typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(res.cleaned);
        this.showToast(
          s.autoSaveOnStop
            ? 'Copied & saved to history'
            : 'Stopped and copied cleaned text'
        );
      } catch {
        if (s.autoSaveOnStop) {
          this.showToast('Saved to history');
        }
      }
    } else if (s.autoSaveOnStop && res.cleaned) {
      this.showToast('Saved to history');
    }
  }

  onRestoreEntry(entry: TranscriptEntry): void {
    this.rawText.set(entry.rawText || entry.cleanedText);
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
    if (!(event.altKey && event.code === 'Space')) return;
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
    if (event.code === 'Space' || event.key === 'Alt') {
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
