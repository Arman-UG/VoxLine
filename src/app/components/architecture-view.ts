import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-architecture-view',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto max-w-5xl space-y-6 pb-10">
      <div>
        <h2 class="font-display text-xl font-semibold text-neutral-900">How this zero-cost stack works</h2>
        <p class="mt-1 max-w-2xl text-sm leading-relaxed text-neutral-600">
          Wispr Flow charges because it routes audio to cloud transcription and cloud LLMs. Here is how VoxLine keeps cost at $0 while staying fast and predictable.
        </p>
      </div>

      <!-- Three pillars -->
      <section class="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div class="rounded-2xl border border-neutral-200 bg-white p-5">
          <p class="font-mono text-xs text-emerald-700">01. Capture</p>
          <h3 class="mt-2 font-display text-base font-semibold text-neutral-900">Browser-native streaming</h3>
          <p class="mt-2 text-sm leading-relaxed text-neutral-600">
            Uses the built-in Web Speech API with continuous interim results and automatic restart on silent pauses. Zero API key, zero word cap, instant startup.
          </p>
        </div>

        <div class="rounded-2xl border border-neutral-200 bg-white p-5">
          <p class="font-mono text-xs text-emerald-700">02. Cleanup</p>
          <h3 class="mt-2 font-display text-base font-semibold text-neutral-900">Deterministic rules (&lt;2 ms)</h3>
          <p class="mt-2 text-sm leading-relaxed text-neutral-600">
            Instead of waiting 2 seconds for a paid model that can hallucinate words, pure TypeScript rules strip fillers, resolve self-corrections, fix stutters, and apply your dictionary with 100% repeatability.
          </p>
        </div>

        <div class="rounded-2xl border border-neutral-200 bg-white p-5">
          <p class="font-mono text-xs text-emerald-700">03. Memory</p>
          <h3 class="mt-2 font-display text-base font-semibold text-neutral-900">Local-first storage</h3>
          <p class="mt-2 text-sm leading-relaxed text-neutral-600">
            History, custom vocabulary, and snippets live directly in your browser with JSON export/import. No database bills, no sign-in walls, no usage limits.
          </p>
        </div>
      </section>

      <!-- Comparison table -->
      <section class="overflow-x-auto rounded-2xl border border-neutral-200 bg-white">
        <div class="border-b border-neutral-100 px-6 py-4">
          <h3 class="font-display text-sm font-semibold text-neutral-900">Zero-cost options compared</h3>
        </div>
        <table class="w-full min-w-[600px] text-left text-sm">
          <thead>
            <tr class="border-b border-neutral-100 text-xs font-medium text-neutral-500">
              <th class="px-6 py-3">Approach</th>
              <th class="px-6 py-3">Cost</th>
              <th class="px-6 py-3">Speed</th>
              <th class="px-6 py-3">Setup</th>
              <th class="px-6 py-3">Best for</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-neutral-100 text-neutral-700">
            <tr>
              <td class="px-6 py-3.5 font-medium text-neutral-900 whitespace-nowrap">VoxLine (Browser + Float)</td>
              <td class="px-6 py-3.5 font-mono text-xs text-emerald-700 whitespace-nowrap">$0 / no API key</td>
              <td class="px-6 py-3.5 whitespace-nowrap">Instant streaming</td>
              <td class="px-6 py-3.5 whitespace-nowrap">Any OS (zero install)</td>
              <td class="px-6 py-3.5">Side-by-side laptop dictation, emails &amp; dev prompts</td>
            </tr>
            <tr>
              <td class="px-6 py-3.5 font-medium text-neutral-900 whitespace-nowrap">Notype / Whisper.cpp</td>
              <td class="px-6 py-3.5 font-mono text-xs text-emerald-700 whitespace-nowrap">$0 + own key / local</td>
              <td class="px-6 py-3.5 whitespace-nowrap">0.3–1.2s per clip</td>
              <td class="px-6 py-3.5 whitespace-nowrap">Native install</td>
              <td class="px-6 py-3.5">Direct global paste into any focused desktop app</td>
            </tr>
            <tr>
              <td class="px-6 py-3.5 font-medium text-neutral-900 whitespace-nowrap">Paid dictation apps</td>
              <td class="px-6 py-3.5 font-mono text-xs text-neutral-500 whitespace-nowrap">$12–$15 / month</td>
              <td class="px-6 py-3.5 whitespace-nowrap">Fast (cloud)</td>
              <td class="px-6 py-3.5 whitespace-nowrap">Native install</td>
              <td class="px-6 py-3.5">Teams needing managed cross-device sync</td>
            </tr>
          </tbody>
        </table>
      </section>

      <!-- Desktop global hotkey recipe -->
      <section class="rounded-2xl border border-neutral-200 bg-white p-6">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div class="min-w-0 flex-1 max-w-2xl">
            <h3 class="font-display text-sm font-semibold text-neutral-900">Want system-wide paste in every app too?</h3>
            <p class="mt-1 text-sm text-neutral-600">
              For dictation directly inside VS Code, Slack, or WhatsApp Desktop with zero fees, pair an open-source local runner with Whisper Base/Small models:
            </p>
          </div>
          <button
            type="button"
            (click)="goDictate.emit()"
            class="inline-flex h-9 w-fit items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-emerald-600 px-3.5 text-xs font-medium text-white hover:bg-emerald-700"
          >
            <mat-icon class="!h-4 !w-4 !text-[16px]">mic</mat-icon>
            Back to studio
          </button>
        </div>

        <ol class="mt-5 grid grid-cols-1 gap-4 text-sm text-neutral-700 md:grid-cols-3">
          <li class="rounded-xl bg-neutral-50 p-4">
            <span class="font-mono text-xs font-medium text-neutral-500">Step 1</span>
            <p class="mt-1.5 font-medium text-neutral-900">Pick a free local engine</p>
            <p class="mt-1 text-xs leading-relaxed text-neutral-600">
              Use Handy / WhisperTyping (Windows), MacWhisper or OpenSuperWhisper (macOS), or whisper.cpp on Linux.
            </p>
          </li>
          <li class="rounded-xl bg-neutral-50 p-4">
            <span class="font-mono text-xs font-medium text-neutral-500">Step 2</span>
            <p class="mt-1.5 font-medium text-neutral-900">Choose base.en or small.en</p>
            <p class="mt-1 text-xs leading-relaxed text-neutral-600">
              Gives the best balance of near-zero latency and high spelling accuracy on standard laptop CPUs or Apple Silicon.
            </p>
          </li>
          <li class="rounded-xl bg-neutral-50 p-4">
            <span class="font-mono text-xs font-medium text-neutral-500">Step 3</span>
            <p class="mt-1.5 font-medium text-neutral-900">Bind one hold-to-talk key</p>
            <p class="mt-1 text-xs leading-relaxed text-neutral-600">
              Hold <kbd class="rounded border border-neutral-300 bg-white px-1 py-0.5 font-mono text-[11px]">Ctrl+Shift+Space</kbd> or right Option, speak, release, and let it auto-paste into the focused window.
            </p>
          </li>
        </ol>
      </section>
    </div>
  `,
})
export class ArchitectureView {
  readonly goDictate = output<void>();
}
