import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { STYLE_MODES, type StyleMode, type TranscriptEntry } from '../core/models';
import { StorageStore } from '../core/storage';

@Component({
  selector: 'app-history-view',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto max-w-5xl space-y-6 pb-10">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 class="font-display text-xl font-semibold text-neutral-900">Transcript history</h2>
          <p class="mt-1 text-sm text-neutral-500">
            Stored locally in your browser. Zero cloud fees, instant search.
          </p>
        </div>

        @if (store.history().length > 0) {
          <button
            type="button"
            (click)="clearAll()"
            class="inline-flex h-9 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
          >
            <mat-icon class="!h-4 !w-4 !text-[16px]">delete_sweep</mat-icon>
            Clear history
          </button>
        }
      </div>

      <!-- Search and mode filter bar -->
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="relative flex-1 max-w-md">
          <mat-icon class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 !h-4 !w-4 !text-[18px] text-neutral-400">
            search
          </mat-icon>
          <input
            type="search"
            [value]="query()"
            (input)="onSearch($event)"
            placeholder="Search saved transcripts..."
            aria-label="Search saved transcripts"
            class="h-10 w-full rounded-xl border border-neutral-200 bg-white pl-9 pr-3 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div class="flex flex-wrap items-center gap-1 rounded-lg bg-neutral-100 p-1">
          <button
            type="button"
            (click)="modeFilter.set('all')"
            class="whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
            [class]="
              modeFilter() === 'all'
                ? 'bg-white text-neutral-900 shadow-sm'
                : 'text-neutral-600 hover:text-neutral-900'
            "
          >
            All
          </button>
          @for (mode of styleModes; track mode.id) {
            <button
              type="button"
              (click)="modeFilter.set(mode.id)"
              class="whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
              [class]="
                modeFilter() === mode.id
                  ? 'bg-white text-neutral-900 shadow-sm'
                  : 'text-neutral-600 hover:text-neutral-900'
              "
            >
              {{ mode.label }}
            </button>
          }
        </div>
      </div>

      <!-- History list -->
      @if (filteredEntries().length > 0) {
        <div class="divide-y divide-neutral-200 rounded-2xl border border-neutral-200 bg-white">
          @for (entry of filteredEntries(); track entry.id) {
            <article class="p-5 transition-colors hover:bg-neutral-50/60">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                  <span class="font-medium text-neutral-800">{{ modeLabel(entry.mode) }}</span>
                  <span aria-hidden="true">·</span>
                  <span class="font-mono tabular-nums">{{ entry.wordCount }} words</span>
                  @if (entry.fillersRemoved > 0) {
                    <span aria-hidden="true">·</span>
                    <span class="font-mono tabular-nums text-emerald-700">{{ entry.fillersRemoved }} fillers cut</span>
                  }
                  <span aria-hidden="true">·</span>
                  <span class="tabular-nums">{{ formatDate(entry.createdAt) }}</span>
                </div>

                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    (click)="copyEntry(entry)"
                    class="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-neutral-200 bg-white px-2.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                    [attr.aria-label]="'Copy transcript ' + entry.id"
                  >
                    <mat-icon class="!h-4 !w-4 !text-[15px]">content_copy</mat-icon>
                    Copy
                  </button>
                  <button
                    type="button"
                    (click)="restore.emit(entry)"
                    class="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-neutral-200 bg-white px-2.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                    [attr.aria-label]="'Open transcript in editor ' + entry.id"
                  >
                    <mat-icon class="!h-4 !w-4 !text-[15px]">open_in_new</mat-icon>
                    Open
                  </button>
                  <button
                    type="button"
                    (click)="deleteEntry(entry.id)"
                    class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    [attr.aria-label]="'Delete transcript ' + entry.id"
                  >
                    <mat-icon class="!h-4 !w-4 !text-[16px]">delete_outline</mat-icon>
                  </button>
                </div>
              </div>

              <p class="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-neutral-900">{{ entry.cleanedText }}</p>

              @if (entry.rawText && entry.rawText !== entry.cleanedText) {
                <details class="mt-2.5 text-xs text-neutral-500">
                  <summary class="cursor-pointer select-none font-medium text-neutral-500 hover:text-neutral-800">
                    Show raw input
                  </summary>
                  <p class="mt-1.5 rounded-lg bg-neutral-100 p-3 font-mono leading-relaxed text-neutral-700">{{ entry.rawText }}</p>
                </details>
              }
            </article>
          }
        </div>
      } @else {
        <div class="rounded-2xl border border-neutral-200 bg-white px-6 py-12 text-center">
          <mat-icon class="!h-8 !w-8 !text-[32px] text-neutral-300">history</mat-icon>
          <p class="mt-3 font-display text-sm font-semibold text-neutral-900">
            @if (query() || modeFilter() !== 'all') {
              No matching transcripts
            } @else {
              No saved transcripts yet
            }
          </p>
          <p class="mt-1 text-sm text-neutral-500">
            @if (query() || modeFilter() !== 'all') {
              Try clearing your search or switching back to all modes.
            } @else {
              Record or test a sample in Dictate and click Save to keep it here.
            }
          </p>
          @if (query() || modeFilter() !== 'all') {
            <button
              type="button"
              (click)="resetFilters()"
              class="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-4 text-xs font-medium text-neutral-800 hover:bg-neutral-50"
            >
              Reset filters
            </button>
          }
        </div>
      }
    </div>
  `,
})
export class HistoryView {
  readonly store = inject(StorageStore);
  readonly restore = output<TranscriptEntry>();
  readonly notify = output<string>();

  readonly styleModes = STYLE_MODES;
  readonly query = signal('');
  readonly modeFilter = signal<'all' | StyleMode>('all');

  readonly filteredEntries = computed(() => {
    const q = this.query().trim().toLowerCase();
    const filter = this.modeFilter();
    return this.store.history().filter((entry) => {
      if (filter !== 'all' && entry.mode !== filter) return false;
      if (!q) return true;
      return (
        entry.cleanedText.toLowerCase().includes(q) ||
        entry.rawText.toLowerCase().includes(q)
      );
    });
  });

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.query.set(input.value);
  }

  resetFilters(): void {
    this.query.set('');
    this.modeFilter.set('all');
  }

  modeLabel(mode: StyleMode): string {
    return STYLE_MODES.find((m) => m.id === mode)?.label ?? mode;
  }

  formatDate(ts: number): string {
    const d = new Date(ts);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  async copyEntry(entry: TranscriptEntry): Promise<void> {
    try {
      await navigator.clipboard.writeText(entry.cleanedText);
      this.notify.emit('Copied transcript to clipboard');
    } catch {
      this.notify.emit('Unable to access clipboard');
    }
  }

  deleteEntry(id: string): void {
    this.store.deleteHistoryEntry(id);
    this.notify.emit('Deleted transcript');
  }

  clearAll(): void {
    this.store.clearHistory();
    this.notify.emit('History cleared');
  }
}
