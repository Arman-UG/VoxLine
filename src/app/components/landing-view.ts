import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { cleanTranscript } from '../core/cleanup';
import { AppInstall } from '../core/install';
import { STYLE_MODES, type StyleMode } from '../core/models';
import { STARTER_DICTIONARY } from '../core/storage';

interface DemoPreset {
  id: string;
  label: string;
  mode: StyleMode;
  raw: string;
}

const DEMO_PRESETS: readonly DemoPreset[] = [
  {
    id: 'demo-prompt',
    label: 'Coding prompt',
    mode: 'prompt',
    raw: 'refactor the next js api handler um step one validate the request body step two handle timeout errors cleanly finally return a clean json response',
  },
  {
    id: 'demo-email',
    label: 'Email draft',
    mode: 'email',
    raw: 'hey sarah um just wanted to share uh the the updated launch timeline for monday actually make that tuesday comma feel free to reply to my email thanks arman',
  },
  {
    id: 'demo-bullets',
    label: 'Meeting notes',
    mode: 'bullets',
    raw: 'first review the uh onboarding flow second test wisper flow replacement on chrome third check the mobile menu finally publish the free web link',
  },
  {
    id: 'demo-clean',
    label: 'Everyday note',
    mode: 'clean',
    raw: 'um honestly i am so tired of hitting word limits comma you know question mark i want something fast comma zero cost comma and easy to paste new line my signoff',
  },
];

@Component({
  selector: 'app-landing-view',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:keydown.escape)': 'onEscape()',
  },
  template: `
    <div class="min-h-screen bg-[#fafafa] text-neutral-900">
      <!-- Strict 3-Zone Top Bar -->
      <header class="sticky top-0 z-30 border-b border-neutral-200/80 bg-[#fafafa]/90 backdrop-blur-md">
        <div class="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-5 sm:px-8">
          <a
            href="#top"
            class="flex items-center gap-2 font-display text-lg font-bold tracking-tight text-neutral-900 whitespace-nowrap shrink-0"
          >
            <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white" aria-hidden="true">
              <mat-icon class="!h-4 !w-4 !text-[18px]">graphic_eq</mat-icon>
            </span>
            VoxLine
          </a>

          <nav class="hidden items-center gap-7 text-sm font-medium text-neutral-600 md:flex" aria-label="Page sections">
            <a href="#capabilities" class="whitespace-nowrap shrink-0 transition-colors hover:text-neutral-900">Capabilities</a>
            <a href="#modes" class="whitespace-nowrap shrink-0 transition-colors hover:text-neutral-900">Modes</a>
            <a href="#precautions" class="whitespace-nowrap shrink-0 transition-colors hover:text-neutral-900">Precautions</a>
            <a href="#faq" class="whitespace-nowrap shrink-0 transition-colors hover:text-neutral-900">FAQ</a>
          </nav>

          <button
            type="button"
            (click)="launchStudio.emit()"
            class="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-neutral-900 px-4 text-xs font-medium text-white transition-colors hover:bg-neutral-800"
          >
            Launch Studio
          </button>
        </div>
      </header>

      <main id="top">
        <!-- Hero + Live Interactive Transformer -->
        <section class="mx-auto max-w-6xl px-5 pb-14 pt-10 sm:px-8 sm:pt-12">
          <div class="mx-auto max-w-3xl text-center">
            <h1
              class="font-display text-[clamp(2.5rem,5vw,4.1rem)] font-bold leading-[1.06] tracking-tight text-neutral-900"
              style="text-wrap: balance"
            >
              Speak messy. Paste clean.
            </h1>
            <p class="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-neutral-600 sm:text-lg">
              VoxLine is a free, unlimited voice dictation studio built for your browser.
              Cleanup, dictionary, and history stay local with no API keys or account — though your browser's speech engine may send live audio to its vendor.
            </p>

            <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                (click)="launchStudio.emit()"
                class="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
              >
                <mat-icon class="!h-5 !w-5 !text-[20px]">mic</mat-icon>
                Launch Studio
              </button>

              @if (!install.isInstalled()) {
                <button
                  type="button"
                  (click)="onInstallClick()"
                  class="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-neutral-300 bg-white px-5 text-sm font-medium text-neutral-800 transition-colors hover:border-neutral-400 hover:bg-neutral-50"
                >
                  <mat-icon class="!h-5 !w-5 !text-[20px] text-neutral-600">download</mat-icon>
                  Install on Laptop
                </button>
              }
            </div>

            <p class="mt-3 text-xs text-neutral-500">
              Best on Chrome, Edge, and Safari · Local cleanup &amp; history · Browser speech may send audio to its vendor · $0 forever
            </p>
          </div>

          <!-- Interactive Live Demo Surface -->
          <div class="mt-9 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 bg-neutral-50/70 px-5 py-3">
              <div class="grid w-full grid-cols-2 gap-1 rounded-lg bg-neutral-200/70 p-1 sm:flex sm:w-auto sm:flex-wrap sm:items-center" role="tablist" aria-label="Interactive demo presets">
                @for (preset of presets; track preset.id) {
                  <button
                    type="button"
                    role="tab"
                    [attr.aria-selected]="activePresetId() === preset.id"
                    (click)="selectPreset(preset)"
                    class="whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-center text-xs font-medium transition-colors"
                    [class]="
                      activePresetId() === preset.id
                        ? 'bg-white text-neutral-900 shadow-sm'
                        : 'text-neutral-600 hover:text-neutral-900'
                    "
                  >
                    {{ preset.label }}
                  </button>
                }
              </div>

              <span class="font-mono text-xs tabular-nums text-neutral-500">
                Edit raw speech to test live
              </span>
            </div>

            <div class="grid grid-cols-1 divide-y divide-neutral-100 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              <div class="flex flex-col p-5 sm:p-6">
                <div class="mb-2.5 flex items-center justify-between text-xs text-neutral-500">
                  <label for="landing-demo-raw" class="font-medium text-neutral-700">Raw messy speech</label>
                  <span class="font-mono tabular-nums">{{ demoResult().stats.rawWordCount }} words</span>
                </div>
                <textarea
                  id="landing-demo-raw"
                  [value]="demoRaw()"
                  (input)="onDemoInput($event)"
                  class="min-h-[126px] w-full resize-none rounded-xl border border-neutral-200 bg-neutral-50/70 p-4 text-[15px] leading-relaxed text-neutral-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
                  placeholder="Type messy speech like 'um hey team uh let's meet monday actually make that tuesday'..."
                ></textarea>
              </div>

              <div class="flex flex-col p-5 sm:p-6">
                <div class="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-neutral-500">
                  <span class="whitespace-nowrap font-medium text-neutral-900">VoxLine cleaned output</span>
                  <div class="flex items-center gap-2 whitespace-nowrap font-mono tabular-nums">
                    <span>{{ demoResult().stats.cleanWordCount }} words</span>
                    @if (demoResult().stats.fillersRemoved + demoResult().stats.stuttersRemoved > 0) {
                      <span class="text-neutral-300" aria-hidden="true">·</span>
                      <span class="text-emerald-700">{{ demoResult().stats.fillersRemoved + demoResult().stats.stuttersRemoved }} cut</span>
                    }
                    @if (demoResult().stats.replacementsApplied > 0) {
                      <span class="text-neutral-300" aria-hidden="true">·</span>
                      <span class="text-emerald-700">{{ demoResult().stats.replacementsApplied }} fixed</span>
                    }
                  </div>
                </div>
                <div
                  data-testid="landing-demo-output"
                  class="min-h-[126px] w-full rounded-xl border border-neutral-200 bg-white p-4 text-[15px] leading-relaxed text-neutral-900"
                ><span class="whitespace-pre-wrap">{{ demoResult().cleaned }}</span></div>
              </div>
            </div>
          </div>

          <!-- Factual Specs Strip -->
          <div class="mt-8 grid grid-cols-2 divide-y divide-neutral-200 rounded-2xl border border-neutral-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div class="px-6 py-5">
              <p class="font-mono text-2xl font-semibold tabular-nums text-neutral-900">$0</p>
              <p class="mt-1 text-xs text-neutral-500">No subscription or API key</p>
            </div>
            <div class="px-6 py-5">
              <p class="font-mono text-2xl font-semibold tabular-nums text-neutral-900">6</p>
              <p class="mt-1 text-xs text-neutral-500">Output style modes</p>
            </div>
            <div class="px-6 py-5">
              <p class="font-mono text-2xl font-semibold tabular-nums text-neutral-900">12</p>
              <p class="mt-1 text-xs text-neutral-500">Built-in speech languages</p>
            </div>
            <div class="px-6 py-5">
              <p class="font-mono text-2xl font-semibold tabular-nums text-emerald-700">&lt;2 ms</p>
              <p class="mt-1 text-xs text-neutral-500">Local rule cleanup time</p>
            </div>
          </div>
        </section>

        <!-- Capabilities Bento Grid -->
        <section id="capabilities" class="border-t border-neutral-200 bg-white py-20">
          <div class="mx-auto max-w-6xl px-5 sm:px-8">
            <div class="max-w-2xl">
              <p class="font-mono text-xs font-medium text-emerald-700">Capabilities</p>
              <h2 class="mt-2 font-display text-3xl font-bold tracking-tight text-neutral-900 sm:text-4xl" style="text-wrap: balance">
                Everything you need to skip typing, built without cloud fees
              </h2>
              <p class="mt-3 text-base leading-relaxed text-neutral-600">
                Instead of paying a cloud model to rewrite your voice, VoxLine combines browser-native streaming speech with fast, repeatable cleanup rules you control.
              </p>
            </div>

            <div class="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
              <article class="rounded-2xl border border-neutral-200 bg-[#fafafa] p-7 md:col-span-2">
                <p class="font-mono text-xs text-neutral-500">01. Live Capture</p>
                <h3 class="mt-2 font-display text-xl font-semibold text-neutral-900">
                  Real-time streaming speech with automatic pause recovery
                </h3>
                <p class="mt-2.5 max-w-xl text-sm leading-relaxed text-neutral-600">
                  Talk naturally with live interim transcripts and a responsive audio waveform bar. When browsers time out during silent pauses, VoxLine seamlessly keeps listening until you stop — across 12 languages including English (US/UK/IN/AU), Hindi, Urdu, Spanish, French, German, Portuguese, Arabic, and Japanese.
                </p>
              </article>

              <article class="rounded-2xl border border-neutral-200 bg-[#fafafa] p-7">
                <p class="font-mono text-xs text-neutral-500">02. Cleanup Engine</p>
                <h3 class="mt-2 font-display text-xl font-semibold text-neutral-900">
                  Instant filler &amp; stutter removal
                </h3>
                <p class="mt-2.5 text-sm leading-relaxed text-neutral-600">
                  Strips <span class="font-mono text-xs">um</span>, <span class="font-mono text-xs">uh</span>, <span class="font-mono text-xs">you know</span>, <span class="font-mono text-xs">I mean</span>, and repeated stutters like <span class="font-mono text-xs">the the</span> in under two milliseconds with zero hallucinated words.
                </p>
              </article>

              <article class="rounded-2xl border border-neutral-200 bg-[#fafafa] p-7">
                <p class="font-mono text-xs text-neutral-500">03. Side-by-Side Widget</p>
                <h3 class="mt-2 font-display text-xl font-semibold text-neutral-900">
                  Always-on-top floating mini bar
                </h3>
                <p class="mt-2.5 text-sm leading-relaxed text-neutral-600">
                  Click <strong>Float</strong> to pop VoxLine into a compact Picture-in-Picture window that stays above VS Code, Gmail, or Slack while you dictate.
                </p>
              </article>

              <article class="rounded-2xl border border-neutral-200 bg-[#fafafa] p-7 md:col-span-2">
                <p class="font-mono text-xs text-neutral-500">04. Voice Commands</p>
                <h3 class="mt-2 font-display text-xl font-semibold text-neutral-900">
                  Speak punctuation, structure, and corrections naturally
                </h3>
                <div class="mt-4 grid grid-cols-1 gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
                  <div class="flex items-center justify-between border-b border-neutral-200/80 pb-2">
                    <span class="font-mono text-xs text-neutral-800">"comma" / "period"</span>
                    <span class="text-xs text-neutral-500">Inserts , or .</span>
                  </div>
                  <div class="flex items-center justify-between border-b border-neutral-200/80 pb-2">
                    <span class="font-mono text-xs text-neutral-800">"question mark"</span>
                    <span class="text-xs text-neutral-500">Inserts ?</span>
                  </div>
                  <div class="flex items-center justify-between border-b border-neutral-200/80 pb-2">
                    <span class="font-mono text-xs text-neutral-800">"new paragraph"</span>
                    <span class="text-xs text-neutral-500">Line break</span>
                  </div>
                  <div class="flex items-center justify-between border-b border-neutral-200/80 pb-2">
                    <span class="font-mono text-xs text-neutral-800">"bullet point"</span>
                    <span class="text-xs text-neutral-500">New list item</span>
                  </div>
                  <div class="flex items-center justify-between pb-1 sm:col-span-2">
                    <span class="font-mono text-xs text-neutral-800">"actually make that Tuesday"</span>
                    <span class="text-xs text-neutral-500">Replaces the previous word automatically</span>
                  </div>
                </div>
              </article>

              <article class="rounded-2xl border border-neutral-200 bg-[#fafafa] p-7">
                <p class="font-mono text-xs text-neutral-500">05. Personal Memory</p>
                <h3 class="mt-2 font-display text-xl font-semibold text-neutral-900">
                  Dictionary &amp; spoken snippets
                </h3>
                <p class="mt-2.5 text-sm leading-relaxed text-neutral-600">
                  Teach VoxLine brand names, acronyms, and shortcuts like saying <span class="font-mono text-xs">my email</span> to expand your full address. Emails, URLs, and filenames like <span class="font-mono text-xs">Next.js</span> and <span class="font-mono text-xs">server.ts</span> stay intact.
                </p>
              </article>

              <article class="rounded-2xl border border-neutral-200 bg-[#fafafa] p-7 md:col-span-2">
                <p class="font-mono text-xs text-neutral-500">06. Fast Keyboard Flow</p>
                <h3 class="mt-2 font-display text-xl font-semibold text-neutral-900">
                  Tap or Push-to-Talk, auto-copy, history search &amp; JSON backup
                </h3>
                <p class="mt-2.5 max-w-xl text-sm leading-relaxed text-neutral-600">
                  Tap <kbd class="rounded border border-neutral-300 bg-white px-1.5 py-0.5 font-mono text-xs text-neutral-700">Ctrl+Space</kbd> (or <kbd class="rounded border border-neutral-300 bg-white px-1.5 py-0.5 font-mono text-xs text-neutral-700">Cmd+Shift+Space</kbd> on Mac) when VoxLine is focused to start/stop hands-free. Global hotkeys in any Windows app (<kbd class="rounded border border-neutral-300 bg-white px-1.5 py-0.5 font-mono text-xs text-neutral-700">Win+Alt</kbd> hold and <kbd class="rounded border border-neutral-300 bg-white px-1.5 py-0.5 font-mono text-xs text-neutral-700">Win+Alt+Space</kbd> toggle) require the optional AutoHotkey helper. Search history, export <span class="font-mono text-xs">.txt</span>, and back up as JSON.
                </p>
              </article>
            </div>
          </div>
        </section>

        <!-- Six Output Style Modes -->
        <section id="modes" class="border-t border-neutral-200 bg-[#fafafa] py-20">
          <div class="mx-auto max-w-6xl px-5 sm:px-8">
            <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div class="max-w-2xl">
                <p class="font-mono text-xs font-medium text-emerald-700">Output modes</p>
                <h2 class="mt-2 font-display text-3xl font-bold tracking-tight text-neutral-900 sm:text-4xl">
                  Six ways to shape the same voice clip
                </h2>
              </div>
              <button
                type="button"
                (click)="launchStudio.emit()"
                class="inline-flex h-10 w-fit items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-neutral-300 bg-white px-4 text-xs font-medium text-neutral-900 hover:bg-neutral-50"
              >
                Try all modes live
                <mat-icon class="!h-4 !w-4 !text-[16px]">arrow_forward</mat-icon>
              </button>
            </div>

            <div class="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              @for (mode of styleModes; track mode.id) {
                <div class="flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-6">
                  <div>
                    <h3 class="font-display text-base font-semibold text-neutral-900">{{ mode.label }}</h3>
                    <p class="mt-1.5 text-sm leading-relaxed text-neutral-600">{{ mode.description }}</p>
                  </div>
                  <p class="mt-4 rounded-lg bg-neutral-50 p-3 font-mono text-xs leading-relaxed text-neutral-700 whitespace-pre-wrap">{{ modeExample(mode.id) }}</p>
                </div>
              }
            </div>
          </div>
        </section>

        <!-- Precautions & Honest Limits -->
        <section id="precautions" class="border-t border-neutral-200 bg-white py-20">
          <div class="mx-auto max-w-6xl px-5 sm:px-8">
            <div class="max-w-2xl">
              <p class="font-mono text-xs font-medium text-amber-700">Precautions &amp; limits</p>
              <h2 class="mt-2 font-display text-3xl font-bold tracking-tight text-neutral-900 sm:text-4xl" style="text-wrap: balance">
                Read these before using VoxLine daily
              </h2>
              <p class="mt-3 text-base leading-relaxed text-neutral-600">
                No hidden catch and no vague privacy claims. Here is exactly how VoxLine behaves so you can use it safely and know its limits upfront.
              </p>
            </div>

            <div class="mt-12 grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2">
              <div class="flex gap-4 border-b border-neutral-200 pb-6">
                <mat-icon class="mt-0.5 !h-5 !w-5 !text-[22px] shrink-0 !text-amber-700">verified_user</mat-icon>
                <div>
                  <h3 class="font-display text-base font-semibold text-neutral-900">Avoid dictating sensitive secrets</h3>
                  <p class="mt-1.5 text-sm leading-relaxed text-neutral-600">
                    Text cleanup, custom dictionary, and history run 100% locally in your browser. However, the browser's built-in speech engine may send live microphone audio to your browser vendor's speech servers (such as Google in Chrome or Apple in Safari). Do not dictate passwords, API keys, bank numbers, or confidential legal/medical records.
                  </p>
                </div>
              </div>

              <div class="flex gap-4 border-b border-neutral-200 pb-6">
                <mat-icon class="mt-0.5 !h-5 !w-5 !text-[22px] shrink-0 !text-amber-700">language</mat-icon>
                <div>
                  <h3 class="font-display text-base font-semibold text-neutral-900">Supported browsers only</h3>
                  <p class="mt-1.5 text-sm leading-relaxed text-neutral-600">
                    Live microphone dictation requires <strong>Google Chrome</strong>, <strong>Microsoft Edge</strong>, or <strong>Safari</strong>. Firefox and some embedded in-app browsers do not include the Web Speech API — you can still type or paste rough text there to clean it up.
                  </p>
                </div>
              </div>

              <div class="flex gap-4 border-b border-neutral-200 pb-6">
                <mat-icon class="mt-0.5 !h-5 !w-5 !text-[22px] shrink-0 !text-amber-700">wifi</mat-icon>
                <div>
                  <h3 class="font-display text-base font-semibold text-neutral-900">Internet connection needed for live mic</h3>
                  <p class="mt-1.5 text-sm leading-relaxed text-neutral-600">
                    Browser speech recognition generally requires an active internet connection to transcribe live audio. If you need 100% offline transcription with zero network requests, pair a local desktop tool like <span class="font-mono text-xs">whisper.cpp</span>.
                  </p>
                </div>
              </div>

              <div class="flex gap-4 border-b border-neutral-200 pb-6">
                <mat-icon class="mt-0.5 !h-5 !w-5 !text-[22px] shrink-0 !text-amber-700">save</mat-icon>
                <div>
                  <h3 class="font-display text-base font-semibold text-neutral-900">Clearing browser data removes local saves</h3>
                  <p class="mt-1.5 text-sm leading-relaxed text-neutral-600">
                    Your transcripts and dictionary stay inside this browser's local storage with no cloud account. If you switch devices, use private/incognito windows, or clear site data, those entries disappear. Click <strong>Export JSON</strong> inside Dictionary regularly to keep a backup.
                  </p>
                </div>
              </div>

              <div class="flex gap-4 border-b border-neutral-200 pb-6 md:border-b-0 md:pb-0">
                <mat-icon class="mt-0.5 !h-5 !w-5 !text-[22px] shrink-0 !text-amber-700">content_paste</mat-icon>
                <div>
                  <h3 class="font-display text-base font-semibold text-neutral-900">Copy &amp; paste, not OS-level auto-typing</h3>
                  <p class="mt-1.5 text-sm leading-relaxed text-neutral-600">
                    On its own, a browser tab cannot inject keystrokes into other desktop windows — it auto-copies cleaned text so you press <kbd class="rounded border border-neutral-300 bg-neutral-50 px-1 py-0.5 font-mono text-[11px]">Ctrl+V</kbd> / <kbd class="rounded border border-neutral-300 bg-neutral-50 px-1 py-0.5 font-mono text-[11px]">Cmd+V</kbd>. On Windows, grab our optional <strong>AutoHotkey v2 helper</strong> below for global <kbd class="rounded border border-neutral-300 bg-neutral-50 px-1 py-0.5 font-mono text-[11px]">Win+Alt</kbd> / <kbd class="rounded border border-neutral-300 bg-neutral-50 px-1 py-0.5 font-mono text-[11px]">Win+Alt+Space</kbd> auto-paste.
                  </p>
                </div>
              </div>

              <div class="flex gap-4">
                <mat-icon class="mt-0.5 !h-5 !w-5 !text-[22px] shrink-0 !text-amber-700">mic_off</mat-icon>
                <div>
                  <h3 class="font-display text-base font-semibold text-neutral-900">Microphone permission &amp; background noise</h3>
                  <p class="mt-1.5 text-sm leading-relaxed text-neutral-600">
                    Click <strong>Allow</strong> when prompted for microphone access; if blocked, click the site settings icon in the address bar to re-enable it. Always review names, numbers, and commands before sending important messages — especially in noisy rooms.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- Laptop Quick-Start + FAQ -->
        <section id="faq" class="border-t border-neutral-200 bg-[#fafafa] py-20">
          <div class="mx-auto max-w-4xl px-5 sm:px-8">
            <div class="text-center">
              <p class="font-mono text-xs font-medium text-emerald-700">Quick start</p>
              <h2 class="mt-2 font-display text-3xl font-bold tracking-tight text-neutral-900">
                Use VoxLine side by side in 30 seconds
              </h2>
            </div>

            <ol class="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <li class="rounded-2xl border border-neutral-200 bg-white p-5">
                <p class="font-mono text-xs text-neutral-500">Step 1</p>
                <p class="mt-2 font-display text-sm font-semibold text-neutral-900">Open in Chrome or Edge</p>
                <p class="mt-1 text-xs leading-relaxed text-neutral-600">
                  Launch the studio and grant microphone permission once when prompted.
                </p>
              </li>
              <li class="rounded-2xl border border-neutral-200 bg-white p-5">
                <p class="font-mono text-xs text-neutral-500">Step 2</p>
                <p class="mt-2 font-display text-sm font-semibold text-neutral-900">Install or float on top</p>
                <p class="mt-1 text-xs leading-relaxed text-neutral-600">
                  Click Install on Laptop for its own taskbar window, or click Float to keep the mini bar on top.
                </p>
              </li>
              <li class="rounded-2xl border border-neutral-200 bg-white p-5">
                <p class="font-mono text-xs text-neutral-500">Step 3</p>
                <p class="mt-2 font-display text-sm font-semibold text-neutral-900">Speak &amp; press Ctrl+V</p>
                <p class="mt-1 text-xs leading-relaxed text-neutral-600">
                  Tap Ctrl+Space while VoxLine is focused to start/stop hands-free. Cleaned text auto-copies immediately.
                </p>
              </li>
            </ol>

            <!-- Optional Windows Global Hotkeys Card -->
            <div class="mt-8 rounded-2xl border border-neutral-200 bg-white p-6">
              <div class="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div class="min-w-0">
                  <p class="font-mono text-xs font-medium text-emerald-700">Optional · Windows global hotkeys</p>
                  <h3 class="mt-1 font-display text-lg font-semibold text-neutral-900">
                    Speak from any app with Win+Alt &amp; Win+Alt+Space
                  </h3>
                  <p class="mt-1.5 text-sm leading-relaxed text-neutral-600">
                    Global hotkeys require our AutoHotkey v2 helper running alongside VoxLine (leave <strong>Hold-to-talk mode</strong> off inside the studio):
                  </p>
                  <div class="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-xs text-neutral-700">
                    <span>
                      <kbd class="rounded border border-neutral-300 bg-neutral-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-neutral-900">Win+Alt</kbd>
                      <span class="ml-1.5">Hold to speak, release to auto-paste</span>
                    </span>
                    <span>
                      <kbd class="rounded border border-neutral-300 bg-neutral-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-neutral-900">Win+Alt+Space</kbd>
                      <span class="ml-1.5">Continuous hands-free toggle</span>
                    </span>
                  </div>
                </div>

                <a
                  href="/downloads/VoxLineHotkey.ahk"
                  download="VoxLineHotkey.ahk"
                  class="inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-neutral-300 bg-neutral-900 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
                >
                  <mat-icon class="!h-5 !w-5 !text-[20px]">keyboard</mat-icon>
                  Download Hotkey (.ahk)
                </a>
              </div>
              <p class="mt-4 border-t border-neutral-100 pt-3 text-xs text-neutral-500">
                Requires free <strong>AutoHotkey v2</strong> from <span class="font-mono">autohotkey.com</span>. Double-click <span class="font-mono">VoxLineHotkey.ahk</span> to start; right-click its tray icon to exit.
              </p>
            </div>

            <div class="mt-14 divide-y divide-neutral-200 rounded-2xl border border-neutral-200 bg-white">
              <details class="group p-5">
                <summary class="flex cursor-pointer list-none items-center justify-between gap-4 font-display text-sm font-semibold text-neutral-900">
                  <span>Is VoxLine actually free forever?</span>
                  <mat-icon class="!h-5 !w-5 !text-[20px] text-neutral-400 transition-transform group-open:rotate-180">expand_more</mat-icon>
                </summary>
                <p class="mt-2.5 text-sm leading-relaxed text-neutral-600">
                  Yes. Because speech recognition uses your browser's built-in engine and cleanup/storage run locally on your computer, there is no backend server bill per word or per user.
                </p>
              </details>

              <details class="group p-5">
                <summary class="flex cursor-pointer list-none items-center justify-between gap-4 font-display text-sm font-semibold text-neutral-900">
                  <span>Does VoxLine store or read my transcripts?</span>
                  <mat-icon class="!h-5 !w-5 !text-[20px] text-neutral-400 transition-transform group-open:rotate-180">expand_more</mat-icon>
                </summary>
                <p class="mt-2.5 text-sm leading-relaxed text-neutral-600">
                  No. VoxLine has no account system, no tracking, and no database. Your saved history and custom dictionary live solely inside your browser's local storage.
                </p>
              </details>

              <details class="group p-5">
                <summary class="flex cursor-pointer list-none items-center justify-between gap-4 font-display text-sm font-semibold text-neutral-900">
                  <span>Is there a native .exe or .dmg installer?</span>
                  <mat-icon class="!h-5 !w-5 !text-[20px] text-neutral-400 transition-transform group-open:rotate-180">expand_more</mat-icon>
                </summary>
                <p class="mt-2.5 text-sm leading-relaxed text-neutral-600">
                  VoxLine includes a lightweight Windows <span class="font-mono text-xs">.exe</span> launcher source and automated GitHub Actions build workflow that opens VoxLine in a dedicated Chrome/Edge app window (keeping free live microphone support working). Because unsigned <span class="font-mono text-xs">.exe</span> files show a Windows SmartScreen prompt, most users prefer clicking <strong>Install on Laptop</strong> for zero security warnings. If you need 100% offline OS-level auto-typing, the How it works tab lists free local Whisper runners.
                </p>
              </details>

              <details class="group p-5">
                <summary class="flex cursor-pointer list-none items-center justify-between gap-4 font-display text-sm font-semibold text-neutral-900">
                  <span>Does it work on the exact same app if I refresh or reinstall?</span>
                  <mat-icon class="!h-5 !w-5 !text-[20px] text-neutral-400 transition-transform group-open:rotate-180">expand_more</mat-icon>
                </summary>
                <p class="mt-2.5 text-sm leading-relaxed text-neutral-600">
                  Yes, as long as you keep the same browser profile and do not clear site data. For peace of mind, use Export JSON in Dictionary to back up your rules and history.
                </p>
              </details>
            </div>

            <!-- Final Conversion Block -->
            <div class="mt-14 rounded-2xl border border-neutral-200 bg-white px-6 py-10 text-center">
              <h3 class="font-display text-2xl font-bold tracking-tight text-neutral-900">
                Ready to skip typing?
              </h3>
              <p class="mx-auto mt-2 max-w-md text-sm text-neutral-600">
                Open the studio now — no account, no card, and no word limit.
              </p>
              <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  (click)="launchStudio.emit()"
                  class="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
                >
                  <mat-icon class="!h-5 !w-5 !text-[20px]">mic</mat-icon>
                  Launch Studio
                </button>
                @if (!install.isInstalled()) {
                  <button
                    type="button"
                    (click)="onInstallClick()"
                    class="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-neutral-300 bg-white px-5 text-sm font-medium text-neutral-800 transition-colors hover:bg-neutral-50"
                  >
                    <mat-icon class="!h-5 !w-5 !text-[20px] text-neutral-600">download</mat-icon>
                    Install on Laptop
                  </button>
                }
              </div>
            </div>
          </div>
        </section>
      </main>

      <!-- Quiet Footer -->
      <footer class="border-t border-neutral-200 bg-white">
        <div class="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-5 py-8 text-xs text-neutral-500 sm:flex-row sm:items-center sm:px-8">
          <div class="flex items-center gap-2 font-display text-sm font-bold text-neutral-900">
            <span class="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-600 text-white" aria-hidden="true">
              <mat-icon class="!h-3.5 !w-3.5 !text-[15px]">graphic_eq</mat-icon>
            </span>
            VoxLine
          </div>

          <div class="flex flex-wrap items-center gap-5">
            <a href="#capabilities" class="hover:text-neutral-900">Capabilities</a>
            <a href="#modes" class="hover:text-neutral-900">Modes</a>
            <a href="#precautions" class="hover:text-neutral-900">Precautions</a>
            <button type="button" (click)="launchStudio.emit()" class="font-medium text-emerald-700 hover:text-emerald-800">
              Launch Studio
            </button>
          </div>

          <p>Local cleanup &amp; history · Zero tracking · $0 forever</p>
        </div>
      </footer>

      <!-- Install Guide Modal (fallback when browser doesn't fire beforeinstallprompt) -->
      @if (install.showGuide()) {
        <div
          class="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-modal-title"
        >
          <button
            type="button"
            class="fixed inset-0 bg-neutral-900/40"
            (click)="install.closeGuide()"
            aria-label="Close install instructions backdrop"
          ></button>
          <div class="relative z-10 w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-xl">
            <div class="flex items-start justify-between gap-4">
              <div>
                <h2 id="install-modal-title" class="font-display text-lg font-semibold text-neutral-900">
                  Install VoxLine on your device
                </h2>
                <p class="mt-1 text-sm text-neutral-600">
                  Run VoxLine in its own clean side-by-side app window with no browser tabs.
                </p>
              </div>
              <button
                type="button"
                (click)="install.closeGuide()"
                class="inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100"
                aria-label="Close install instructions"
              >
                <mat-icon class="!h-5 !w-5 !text-[20px]">close</mat-icon>
              </button>
            </div>

            <div class="mt-5 space-y-3 text-sm text-neutral-700">
              @if (install.isSafariOrIos()) {
                <div class="rounded-xl bg-neutral-50 p-4">
                  <p class="font-semibold text-neutral-900">Safari (macOS / iPhone / iPad)</p>
                  <p class="mt-1 text-xs leading-relaxed text-neutral-600">
                    Click or tap <strong>Share</strong>, then choose <strong>Add to Dock</strong> (Mac) or <strong>Add to Home Screen</strong> (iPhone/iPad).
                  </p>
                </div>
              } @else {
                <div class="rounded-xl bg-neutral-50 p-4">
                  <p class="font-semibold text-neutral-900">Chrome or Edge on Laptop (Recommended)</p>
                  <p class="mt-1 text-xs leading-relaxed text-neutral-600">
                    Open the browser menu (<strong>⋮</strong> or <strong>⋯</strong>) → <strong>Save and share</strong> (or <strong>Apps</strong>) → <strong>Install page as app</strong>. Zero security warnings, instant updates, and full live mic support.
                  </p>
                </div>
                <div class="rounded-xl border border-neutral-200 bg-white p-4">
                  <p class="font-semibold text-neutral-900">Windows Desktop Launcher (.exe)</p>
                  <p class="mt-1 text-xs leading-relaxed text-neutral-600">
                    A lightweight <span class="font-mono">VoxLine.exe</span> launcher can be built directly from this repo's <span class="font-mono">desktop/</span> folder via GitHub Actions (<strong>Actions → Build Windows EXE → Run workflow</strong>) or PowerShell (<span class="font-mono">desktop/build-exe.ps1</span>). Unsigned builds show SmartScreen (<strong>More info → Run anyway</strong>).
                  </p>
                </div>
                <div class="rounded-xl border border-neutral-200 bg-white p-4">
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p class="font-semibold text-neutral-900">Global Windows Hotkeys (.ahk)</p>
                      <p class="mt-1 text-xs leading-relaxed text-neutral-600">
                        Use <kbd class="rounded border border-neutral-300 bg-neutral-50 px-1 py-0.5 font-mono text-[10px]">Win+Alt</kbd> (hold) or <kbd class="rounded border border-neutral-300 bg-neutral-50 px-1 py-0.5 font-mono text-[10px]">Win+Alt+Space</kbd> (continuous) from any Windows app with free AutoHotkey v2.
                      </p>
                    </div>
                    <a
                      href="/downloads/VoxLineHotkey.ahk"
                      download="VoxLineHotkey.ahk"
                      class="mt-1 inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-neutral-900 px-3 text-xs font-medium text-white hover:bg-neutral-800"
                    >
                      <mat-icon class="!h-4 !w-4 !text-[16px]">download</mat-icon>
                      Download .ahk
                    </a>
                  </div>
                </div>
              }
            </div>

            <div class="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                (click)="install.closeGuide()"
                class="h-9 rounded-lg border border-neutral-200 bg-white px-4 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
              >
                Close
              </button>
              <button
                type="button"
                (click)="launchFromModal()"
                class="h-9 rounded-lg bg-emerald-600 px-4 text-xs font-medium text-white hover:bg-emerald-700"
              >
                Open Studio
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class LandingView {
  readonly install = inject(AppInstall);
  readonly launchStudio = output<void>();

  readonly presets = DEMO_PRESETS;
  readonly styleModes = STYLE_MODES;

  readonly activePresetId = signal<string>(DEMO_PRESETS[0].id);
  readonly demoMode = signal<StyleMode>(DEMO_PRESETS[0].mode);
  readonly demoRaw = signal<string>(DEMO_PRESETS[0].raw);

  readonly demoResult = computed(() =>
    cleanTranscript(this.demoRaw(), {
      mode: this.demoMode(),
      removeFillers: true,
      removeStutters: true,
      applyCommands: true,
      applySelfCorrections: true,
      autoPunctuate: true,
      dictionary: STARTER_DICTIONARY,
    })
  );

  selectPreset(preset: DemoPreset): void {
    this.activePresetId.set(preset.id);
    this.demoMode.set(preset.mode);
    this.demoRaw.set(preset.raw);
  }

  onDemoInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement;
    this.demoRaw.set(target.value);
  }

  async onInstallClick(): Promise<void> {
    await this.install.promptInstall();
  }

  launchFromModal(): void {
    this.install.closeGuide();
    this.launchStudio.emit();
  }

  onEscape(): void {
    if (this.install.showGuide()) {
      this.install.closeGuide();
    }
  }

  modeExample(mode: StyleMode): string {
    switch (mode) {
      case 'clean':
        return 'Let us ship the update on Tuesday instead of Monday.';
      case 'email':
        return 'Hey Sarah,\n\nSharing the updated timeline.\n\nThanks,\nArman';
      case 'bullets':
        return '- Review checklist\n- Test on Chrome\n- Publish link';
      case 'prompt':
        return 'Refactor the Next.js API:\n1. Validate input\n2. Handle errors';
      case 'casual':
        return 'sounds good to me see you soon';
      case 'verbatim':
        return 'um uh let us test the the mic';
    }
  }
}
