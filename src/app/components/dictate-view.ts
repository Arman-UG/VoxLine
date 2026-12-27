import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { cleanTranscript } from '../core/cleanup';
import { STYLE_MODES, type StyleMode, type VoiceSample } from '../core/models';
import { FloatingWidget } from '../core/pip';
import { SpeechEngine } from '../core/speech';
import { StorageStore, VOICE_SAMPLES } from '../core/storage';
import { WaveformCanvas } from './waveform-canvas';

@Component({
  selector: 'app-dictate-view',
  imports: [MatIconModule, WaveformCanvas],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto max-w-5xl space-y-6 pb-10">
      <!-- Error notice -->
      @if (speech.errorMessage(); as error) {
        <div
          role="alert"
          class="flex items-start justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <div class="flex items-start gap-2.5">
            <mat-icon class="mt-0.5 !h-5 !w-5 !text-[20px] text-red-600">error_outline</mat-icon>
            <p class="leading-relaxed">{{ error }}</p>
          </div>
          <button
            type="button"
            (click)="speech.clearError()"
            class="shrink-0 whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium text-red-800 hover:bg-red-100"
            aria-label="Dismiss speech notice"
          >
            Dismiss
          </button>
        </div>
      }

      <!-- Browser compatibility notice when Web Speech API is absent -->
      @if (!speech.isSupported() && !speech.errorMessage()) {
        <div
          class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <div class="flex items-center gap-2.5">
            <mat-icon class="!h-5 !w-5 !text-[20px] text-amber-600">info</mat-icon>
            <p>
              Live microphone dictation requires Chrome, Edge, or Safari. You can still type, paste, or load a sample below to run the instant cleanup engine.
            </p>
          </div>
        </div>
      }

      <!-- Primary Recording Studio Surface -->
      <section class="rounded-2xl border border-neutral-200 bg-white">
        <!-- Top studio control strip -->
        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-100 px-6 py-4">
          <div class="flex flex-wrap items-center gap-1 rounded-lg bg-neutral-100 p-1" role="tablist" aria-label="Output style mode">
            @for (mode of styleModes; track mode.id) {
              <button
                type="button"
                role="tab"
                [attr.aria-selected]="settings().mode === mode.id"
                (click)="setMode(mode.id)"
                class="whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
                [class]="
                  settings().mode === mode.id
                    ? 'bg-white text-neutral-900 shadow-sm'
                    : 'text-neutral-600 hover:text-neutral-900'
                "
                [title]="mode.description"
              >
                {{ mode.label }}
              </button>
            }
          </div>

          <div class="flex items-center gap-2 text-xs text-neutral-500">
            <span class="hidden sm:inline">{{ activeModeDescription() }}</span>
            <span class="hidden text-neutral-300 sm:inline" aria-hidden="true">·</span>
            <button
              type="button"
              (click)="showCompare.set(!showCompare())"
              class="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors"
              [class]="
                showCompare()
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50'
              "
              [attr.aria-pressed]="showCompare()"
            >
              <mat-icon class="!h-4 !w-4 !text-[16px]">compare_arrows</mat-icon>
              Compare raw
            </button>
          </div>
        </div>

        <!-- Live Transcript / Output Canvas -->
        <div class="px-6 py-6">
          @if (showCompare()) {
            <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div class="flex flex-col">
                <div class="mb-2 flex items-center justify-between text-xs text-neutral-500">
                  <label for="raw-transcript-input" class="font-medium text-neutral-700">Raw speech input</label>
                  <span class="font-mono tabular-nums">{{ cleanupResult().stats.rawWordCount }} words</span>
                </div>
                <textarea
                  id="raw-transcript-input"
                  [value]="rawText()"
                  (input)="onRawInput($event)"
                  placeholder="Speak with the mic or type/paste rough speech like 'um hey team uh let's meet monday actually make that tuesday'..."
                  class="min-h-[240px] w-full resize-y rounded-xl border border-neutral-200 bg-neutral-50/60 p-4 text-[15px] leading-relaxed text-neutral-800 placeholder:text-neutral-400 focus:border-emerald-500 focus:bg-white focus:outline-none"
                ></textarea>
              </div>

              <div class="flex flex-col">
                <div class="mb-2 flex items-center justify-between text-xs text-neutral-500">
                  <span class="font-medium text-neutral-900">Cleaned output</span>
                  <span class="font-mono tabular-nums">{{ cleanupResult().stats.cleanWordCount }} words</span>
                </div>
                <div
                  data-testid="cleaned-output"
                  class="min-h-[240px] w-full rounded-xl border border-neutral-200 bg-white p-4 text-[15px] leading-relaxed text-neutral-900"
                >
                  @if (displayCleanedText()) {
                    <span class="whitespace-pre-wrap">{{ displayCleanedText() }}</span>
                  } @else {
                    <span class="text-neutral-400">Your polished text appears here instantaneously as you speak or type.</span>
                  }
                </div>
              </div>
            </div>
          } @else {
            <div>
              <div class="mb-2 flex items-center justify-between text-xs text-neutral-500">
                <span class="font-medium text-neutral-900">
                  @if (speech.isListening()) {
                    Live dictation
                  } @else {
                    Cleaned output
                  }
                </span>
                <div class="flex items-center gap-2 font-mono tabular-nums">
                  <span>{{ cleanupResult().stats.cleanWordCount }} words</span>
                  @if (cleanupResult().stats.fillersRemoved > 0) {
                    <span class="text-neutral-300" aria-hidden="true">·</span>
                    <span class="text-emerald-700">{{ cleanupResult().stats.fillersRemoved }} fillers removed</span>
                  }
                  @if (cleanupResult().stats.replacementsApplied > 0) {
                    <span class="text-neutral-300" aria-hidden="true">·</span>
                    <span class="text-emerald-700">{{ cleanupResult().stats.replacementsApplied }} replaced</span>
                  }
                </div>
              </div>

              <div
                data-testid="cleaned-output"
                class="min-h-[200px] w-full text-[17px] leading-[1.7] text-neutral-900"
              >
                @if (displayCleanedText()) {
                  <span class="whitespace-pre-wrap">{{ displayCleanedText() }}</span>
                  @if (speech.interimText()) {
                    <span class="text-neutral-400"> {{ speech.interimText() }}</span>
                  }
                } @else if (speech.interimText()) {
                  <span class="text-neutral-400">{{ speech.interimText() }}</span>
                } @else {
                  <div class="flex min-h-[180px] flex-col items-start justify-center gap-3 text-neutral-500">
                    <p class="max-w-lg text-[16px] leading-relaxed text-neutral-600">
                      Hit <strong class="font-semibold text-neutral-900">Start dictation</strong> or
                      {{ settings().pushToTalk ? 'hold' : 'tap' }}
                      <kbd class="rounded border border-neutral-300 bg-neutral-50 px-1.5 py-0.5 font-mono text-xs text-neutral-700">Ctrl+Space</kbd>
                      when VoxLine is focused{{ settings().pushToTalk ? '' : ' (tap again to stop)' }}. Fillers, stutters, punctuation, and your custom dictionary are cleaned locally.
                    </p>
                    <div class="flex flex-wrap items-center gap-2 pt-1 text-xs">
                      <span class="text-neutral-400">Try a sample:</span>
                      @for (sample of samples; track sample.id) {
                        <button
                          type="button"
                          (click)="loadSample(sample)"
                          class="whitespace-nowrap shrink-0 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-100"
                        >
                          {{ sample.label }}
                        </button>
                      }
                    </div>
                  </div>
                }
              </div>
            </div>
          }
        </div>

        <!-- Integrated Mic & Waveform Bar -->
        <div class="flex flex-col gap-4 border-t border-neutral-100 bg-neutral-50/50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex min-w-0 flex-1 items-center gap-4">
            <button
              type="button"
              (click)="toggleMic.emit()"
              class="inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-5 text-sm font-medium text-white transition-colors"
              [class]="
                speech.isListening()
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              "
              [attr.aria-label]="speech.isListening() ? 'Stop dictation' : 'Start dictation'"
            >
              <mat-icon class="!h-5 !w-5 !text-[20px]">
                {{ speech.isListening() ? 'stop' : 'mic' }}
              </mat-icon>
              <span>{{ speech.isListening() ? 'Stop listening' : 'Start dictation' }}</span>
            </button>

            <div class="min-w-0 flex-1">
              <app-waveform-canvas [active]="speech.isListening()" />
            </div>

            @if (speech.isListening()) {
              <span class="shrink-0 font-mono text-xs font-medium tabular-nums text-red-600">
                {{ formatElapsed(speech.elapsedSeconds()) }}
              </span>
            }
          </div>

          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              (click)="copyCleaned()"
              [disabled]="!displayCleanedText()"
              class="inline-flex h-10 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-800 transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <mat-icon class="!h-4 !w-4 !text-[16px]">content_copy</mat-icon>
              Copy
            </button>

            <button
              type="button"
              (click)="saveCurrent()"
              [disabled]="!displayCleanedText()"
              class="inline-flex h-10 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-800 transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <mat-icon class="!h-4 !w-4 !text-[16px]">bookmark_add</mat-icon>
              Save
            </button>

            <button
              type="button"
              (click)="downloadTxt()"
              [disabled]="!displayCleanedText()"
              class="inline-flex h-10 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Download cleaned text file"
            >
              <mat-icon class="!h-4 !w-4 !text-[16px]">download</mat-icon>
            </button>

            <button
              type="button"
              (click)="clearText()"
              [disabled]="!rawText() && !speech.interimText()"
              class="inline-flex h-10 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Clear current transcript"
            >
              <mat-icon class="!h-4 !w-4 !text-[16px]">delete_outline</mat-icon>
            </button>
          </div>
        </div>
      </section>

      <!-- Compact metrics strip -->
      <section class="grid grid-cols-2 divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div class="px-5 py-4">
          <p class="text-xs text-neutral-500">Clean words</p>
          <p class="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-900">
            {{ cleanupResult().stats.cleanWordCount }}
          </p>
        </div>
        <div class="px-5 py-4">
          <p class="text-xs text-neutral-500">Fillers &amp; stutters cut</p>
          <p class="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-900">
            {{ cleanupResult().stats.fillersRemoved + cleanupResult().stats.stuttersRemoved }}
          </p>
        </div>
        <div class="px-5 py-4">
          <p class="text-xs text-neutral-500">Dictionary fixes</p>
          <p class="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-900">
            {{ cleanupResult().stats.replacementsApplied }}
          </p>
        </div>
        <div class="px-5 py-4">
          <p class="text-xs text-neutral-500">Est. typing saved</p>
          <p class="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-700">
            {{ cleanupResult().stats.estimatedTypingSecondsSaved }}s
          </p>
        </div>
      </section>

      <!-- Deterministic cleanup rules & quick voice commands -->
      <section class="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div class="rounded-xl border border-neutral-200 bg-white p-6">
          <h2 class="font-display text-sm font-semibold text-neutral-900">Instant cleanup rules</h2>
          <p class="mt-1 text-xs text-neutral-500">Zero API cost. Everything runs locally on your device.</p>

          <div class="mt-4 divide-y divide-neutral-100">
            <label class="flex cursor-pointer items-center justify-between gap-4 py-2.5 text-sm text-neutral-800">
              <span>Remove filler words (um, uh, you know, I mean)</span>
              <input
                type="checkbox"
                [checked]="settings().removeFillers"
                (change)="toggleOption('removeFillers')"
                class="h-4 w-4 accent-emerald-600"
              />
            </label>
            <label class="flex cursor-pointer items-center justify-between gap-4 py-2.5 text-sm text-neutral-800">
              <span>Fix repeated word stutters (the the, I I)</span>
              <input
                type="checkbox"
                [checked]="settings().removeStutters"
                (change)="toggleOption('removeStutters')"
                class="h-4 w-4 accent-emerald-600"
              />
            </label>
            <label class="flex cursor-pointer items-center justify-between gap-4 py-2.5 text-sm text-neutral-800">
              <span>Voice commands (comma, period, new paragraph)</span>
              <input
                type="checkbox"
                [checked]="settings().applyCommands"
                (change)="toggleOption('applyCommands')"
                class="h-4 w-4 accent-emerald-600"
              />
            </label>
            <label class="flex cursor-pointer items-center justify-between gap-4 py-2.5 text-sm text-neutral-800">
              <span>Resolve self-corrections (actually make that…)</span>
              <input
                type="checkbox"
                [checked]="settings().applySelfCorrections"
                (change)="toggleOption('applySelfCorrections')"
                class="h-4 w-4 accent-emerald-600"
              />
            </label>
            <label class="flex cursor-pointer items-center justify-between gap-4 py-2.5 text-sm text-neutral-800">
              <span>Auto-copy cleaned text when dictation stops</span>
              <input
                type="checkbox"
                [checked]="settings().autoCopyOnStop"
                (change)="toggleOption('autoCopyOnStop')"
                class="h-4 w-4 accent-emerald-600"
              />
            </label>
            <label class="flex cursor-pointer items-center justify-between gap-4 py-2.5 text-sm text-neutral-800">
              <span>Auto-save each session to history</span>
              <input
                type="checkbox"
                [checked]="settings().autoSaveOnStop"
                (change)="toggleOption('autoSaveOnStop')"
                class="h-4 w-4 accent-emerald-600"
              />
            </label>
            <label class="flex cursor-pointer items-center justify-between gap-4 py-2.5 text-sm text-neutral-800">
              <span>Start fresh on each new dictation (keeps prior turn in History)</span>
              <input
                type="checkbox"
                [checked]="settings().clearOnNewSession"
                (change)="toggleOption('clearOnNewSession')"
                class="h-4 w-4 accent-emerald-600"
              />
            </label>
            <label class="flex cursor-pointer items-center justify-between gap-4 py-2.5 text-sm text-neutral-800">
              <span>Hold-to-talk mode (leave off to tap Ctrl+Space hands-free)</span>
              <input
                type="checkbox"
                [checked]="settings().pushToTalk"
                (change)="toggleOption('pushToTalk')"
                class="h-4 w-4 accent-emerald-600"
              />
            </label>
          </div>

          <div class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-neutral-50/80 px-3.5 py-2.5">
            <p class="text-xs leading-relaxed text-neutral-600">
              <kbd class="rounded border border-neutral-300 bg-white px-1 py-0.5 font-mono text-[11px] text-neutral-800">Ctrl+Space</kbd> works only when VoxLine is focused. For global <kbd class="rounded border border-neutral-300 bg-white px-1 py-0.5 font-mono text-[11px] text-neutral-800">Win+Alt</kbd> (hold) &amp; <kbd class="rounded border border-neutral-300 bg-white px-1 py-0.5 font-mono text-[11px] text-neutral-800">Win+Alt+Space</kbd> (toggle) in any Windows app, run the helper.
            </p>
            <a
              href="/downloads/VoxLineHotkey.ahk"
              download="VoxLineHotkey.ahk"
              class="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-800 transition-colors hover:border-neutral-400 hover:bg-neutral-50"
            >
              <mat-icon class="!h-4 !w-4 !text-[16px] text-emerald-700">keyboard</mat-icon>
              Get Windows Hotkey (.ahk)
            </a>
          </div>
        </div>

        <div class="rounded-xl border border-neutral-200 bg-white p-6">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-display text-sm font-semibold text-neutral-900">Spoken command cheatsheet</h2>
            <span class="text-xs text-neutral-500">Say naturally while speaking</span>
          </div>

          <dl class="mt-4 divide-y divide-neutral-100 text-sm">
            <div class="flex items-center justify-between py-2.5">
              <dt class="font-mono text-xs text-neutral-700">"comma" / "period"</dt>
              <dd class="text-xs text-neutral-500">Inserts , or .</dd>
            </div>
            <div class="flex items-center justify-between py-2.5">
              <dt class="font-mono text-xs text-neutral-700">"question mark" / "exclamation mark"</dt>
              <dd class="text-xs text-neutral-500">Inserts ? or !</dd>
            </div>
            <div class="flex items-center justify-between py-2.5">
              <dt class="font-mono text-xs text-neutral-700">"new line" / "new paragraph"</dt>
              <dd class="text-xs text-neutral-500">Line or paragraph break</dd>
            </div>
            <div class="flex items-center justify-between py-2.5">
              <dt class="font-mono text-xs text-neutral-700">"bullet point"</dt>
              <dd class="text-xs text-neutral-500">Starts a new list item</dd>
            </div>
            <div class="flex items-center justify-between py-2.5">
              <dt class="font-mono text-xs text-neutral-700">"actually make that Tuesday"</dt>
              <dd class="text-xs text-neutral-500">Replaces previous word</dd>
            </div>
          </dl>

          @if (cleanupResult().appliedChanges.length > 0) {
            <div class="mt-4 border-t border-neutral-100 pt-3">
              <p class="text-xs font-medium text-neutral-700">Applied in this transcript</p>
              <p class="mt-1 text-xs leading-relaxed text-neutral-500">
                {{ cleanupResult().appliedChanges.join(' · ') }}
              </p>
            </div>
          }
        </div>
      </section>
    </div>
  `,
})
export class DictateView {
  private readonly store = inject(StorageStore);
  private readonly floating = inject(FloatingWidget);
  readonly speech = inject(SpeechEngine);

  readonly rawText = input.required<string>();
  readonly rawTextChange = output<string>();
  readonly toggleMic = output<void>();
  readonly savedEntry = output<string>();
  readonly notify = output<string>();

  readonly styleModes = STYLE_MODES;
  readonly samples = VOICE_SAMPLES;
  readonly showCompare = signal(false);

  readonly settings = this.store.settings;

  readonly cleanupResult = computed(() => {
    const s = this.settings();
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

  readonly displayCleanedText = computed(() => this.cleanupResult().cleaned);

  readonly activeModeDescription = computed(() => {
    const current = this.settings().mode;
    return STYLE_MODES.find((m) => m.id === current)?.description ?? '';
  });

  setMode(mode: StyleMode): void {
    this.store.updateSettings({ mode });
  }

  toggleOption(
    key:
      | 'removeFillers'
      | 'removeStutters'
      | 'applyCommands'
      | 'applySelfCorrections'
      | 'autoCopyOnStop'
      | 'autoSaveOnStop'
      | 'clearOnNewSession'
      | 'pushToTalk'
  ): void {
    const curr = this.settings()[key];
    this.store.updateSettings({ [key]: !curr });
  }

  onRawInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement;
    this.rawTextChange.emit(target.value);
  }

  loadSample(sample: VoiceSample): void {
    this.store.updateSettings({ mode: sample.mode });
    this.rawTextChange.emit(sample.rawText);
    this.showCompare.set(true);
    this.notify.emit(`Loaded "${sample.label}" sample`);
  }

  clearText(): void {
    if (this.speech.isListening()) {
      this.speech.stop();
    }
    this.rawTextChange.emit('');
    this.notify.emit('Transcript cleared');
  }

  async copyCleaned(): Promise<void> {
    const text = this.displayCleanedText();
    if (!text) return;
    const copied = await this.floating.copyText(text);
    if (copied) {
      this.floating.flashCopied();
      this.notify.emit('Copied cleaned text to clipboard');
    } else {
      this.notify.emit('Press Ctrl+C to copy your text');
    }
  }

  saveCurrent(): void {
    const cleaned = this.displayCleanedText();
    if (!cleaned) return;
    const stats = this.cleanupResult().stats;
    const s = this.settings();
    const record = this.store.addHistoryEntry({
      rawText: this.rawText(),
      cleanedText: cleaned,
      mode: s.mode,
      language: s.language,
      wordCount: stats.cleanWordCount,
      fillersRemoved: stats.fillersRemoved,
      durationSeconds: Math.max(1, this.speech.elapsedSeconds() || Math.round(stats.cleanWordCount / 2.3)),
    });
    this.savedEntry.emit(record.id);
    this.notify.emit('Saved to local history');
  }

  downloadTxt(): void {
    const text = this.displayCleanedText();
    if (!text || typeof document === 'undefined') return;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voxline-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    this.notify.emit('Downloaded .txt transcript');
  }

  formatElapsed(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
}
