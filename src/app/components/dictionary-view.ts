import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import type { RuleKind } from '../core/models';
import { StorageStore } from '../core/storage';

@Component({
  selector: 'app-dictionary-view',
  imports: [ReactiveFormsModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto max-w-5xl space-y-6 pb-10">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 class="font-display text-xl font-semibold text-neutral-900">Personal dictionary &amp; snippets</h2>
          <p class="mt-1 text-sm text-neutral-500">
            Fix recurring misspellings, product names, and expand short spoken triggers automatically.
          </p>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            (click)="exportBackup()"
            class="inline-flex h-9 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
          >
            <mat-icon class="!h-4 !w-4 !text-[16px]">download</mat-icon>
            Export JSON
          </button>
          <label
            class="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
          >
            <mat-icon class="!h-4 !w-4 !text-[16px]">upload</mat-icon>
            Import JSON
            <input type="file" accept="application/json,.json" class="sr-only" (change)="importBackup($event)" />
          </label>
        </div>
      </div>

      <!-- Add rule form -->
      <form
        [formGroup]="ruleForm"
        (ngSubmit)="addRule()"
        class="rounded-2xl border border-neutral-200 bg-white p-5"
      >
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
          <div class="sm:col-span-4">
            <label for="dict-trigger" class="mb-1.5 block text-xs font-medium text-neutral-700">
              When I say
            </label>
            <input
              id="dict-trigger"
              type="text"
              formControlName="trigger"
              placeholder="e.g. wisper flow or my email"
              class="h-10 w-full rounded-xl border border-neutral-200 bg-white px-3 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div class="sm:col-span-4">
            <label for="dict-replacement" class="mb-1.5 block text-xs font-medium text-neutral-700">
              Replace with
            </label>
            <input
              id="dict-replacement"
              type="text"
              formControlName="replacement"
              placeholder="e.g. Wispr Flow or you@domain.com"
              class="h-10 w-full rounded-xl border border-neutral-200 bg-white px-3 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div class="sm:col-span-2">
            <label for="dict-kind" class="mb-1.5 block text-xs font-medium text-neutral-700">
              Type
            </label>
            <select
              id="dict-kind"
              formControlName="kind"
              class="h-10 w-full rounded-xl border border-neutral-200 bg-white px-2.5 text-sm text-neutral-900 focus:border-emerald-500 focus:outline-none"
            >
              <option value="word">Word fix</option>
              <option value="snippet">Snippet</option>
            </select>
          </div>

          <div class="sm:col-span-2">
            <button
              type="submit"
              class="inline-flex h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
            >
              <mat-icon class="!h-4 !w-4 !text-[18px]">add</mat-icon>
              Add rule
            </button>
          </div>
        </div>

        @if (formError()) {
          <p role="alert" class="mt-2.5 text-xs text-red-600">{{ formError() }}</p>
        }
      </form>

      <!-- Filter tabs -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-1 rounded-lg bg-neutral-100 p-1">
          <button
            type="button"
            (click)="kindFilter.set('all')"
            class="whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
            [class]="
              kindFilter() === 'all'
                ? 'bg-white text-neutral-900 shadow-sm'
                : 'text-neutral-600 hover:text-neutral-900'
            "
          >
            All rules ({{ store.dictionary().length }})
          </button>
          <button
            type="button"
            (click)="kindFilter.set('word')"
            class="whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
            [class]="
              kindFilter() === 'word'
                ? 'bg-white text-neutral-900 shadow-sm'
                : 'text-neutral-600 hover:text-neutral-900'
            "
          >
            Word fixes
          </button>
          <button
            type="button"
            (click)="kindFilter.set('snippet')"
            class="whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
            [class]="
              kindFilter() === 'snippet'
                ? 'bg-white text-neutral-900 shadow-sm'
                : 'text-neutral-600 hover:text-neutral-900'
            "
          >
            Snippets
          </button>
        </div>

        <button
          type="button"
          (click)="resetDefaults()"
          class="text-xs font-medium text-neutral-500 hover:text-neutral-900"
        >
          Restore starter list
        </button>
      </div>

      <!-- Rules table -->
      <div class="overflow-x-auto rounded-2xl border border-neutral-200 bg-white">
        @if (filteredRules().length > 0) {
          <table class="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr class="border-b border-neutral-100 text-xs font-medium text-neutral-500">
                <th class="px-5 py-3">Spoken trigger</th>
                <th class="px-5 py-3">Output replacement</th>
                <th class="px-5 py-3">Type</th>
                <th class="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-neutral-100">
              @for (rule of filteredRules(); track rule.id) {
                <tr class="transition-colors hover:bg-neutral-50/70">
                  <td class="px-5 py-3 font-mono text-xs text-neutral-700" [class.opacity-50]="!rule.enabled">
                    {{ rule.trigger }}
                  </td>
                  <td class="px-5 py-3 text-neutral-900" [class.opacity-50]="!rule.enabled">
                    {{ rule.replacement }}
                  </td>
                  <td class="px-5 py-3 text-xs text-neutral-500">
                    {{ rule.kind === 'snippet' ? 'Snippet' : 'Word fix' }}
                  </td>
                  <td class="px-5 py-3 text-right">
                    <div class="inline-flex items-center gap-2">
                      <button
                        type="button"
                        (click)="toggle(rule.id)"
                        class="whitespace-nowrap rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium transition-colors"
                        [class]="rule.enabled ? 'text-emerald-700 hover:bg-emerald-50' : 'text-neutral-500 hover:bg-neutral-100'"
                        [attr.aria-label]="(rule.enabled ? 'Disable ' : 'Enable ') + rule.trigger"
                      >
                        {{ rule.enabled ? 'Active' : 'Paused' }}
                      </button>
                      <button
                        type="button"
                        (click)="remove(rule.id, rule.trigger)"
                        class="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                        [attr.aria-label]="'Delete rule ' + rule.trigger"
                      >
                        <mat-icon class="!h-4 !w-4 !text-[15px]">delete_outline</mat-icon>
                      </button>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <div class="px-6 py-10 text-center text-sm text-neutral-500">
            No rules in this view yet. Add one above to customize your dictation accuracy.
          </div>
        }
      </div>
    </div>
  `,
})
export class DictionaryView {
  readonly store = inject(StorageStore);
  readonly notify = output<string>();

  readonly kindFilter = signal<'all' | RuleKind>('all');
  readonly formError = signal<string | null>(null);

  readonly ruleForm = new FormGroup({
    trigger: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    replacement: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    kind: new FormControl<RuleKind>('word', { nonNullable: true }),
  });

  readonly filteredRules = computed(() => {
    const f = this.kindFilter();
    return this.store.dictionary().filter((r) => f === 'all' || r.kind === f);
  });

  addRule(): void {
    const trigger = this.ruleForm.controls.trigger.value.trim();
    const replacement = this.ruleForm.controls.replacement.value.trim();
    const kind = this.ruleForm.controls.kind.value;

    if (!trigger || !replacement) {
      this.formError.set('Enter both a spoken trigger and its replacement text.');
      return;
    }

    const exists = this.store
      .dictionary()
      .some((r) => r.trigger.toLowerCase() === trigger.toLowerCase());
    if (exists) {
      this.formError.set(`A rule for "${trigger}" already exists.`);
      return;
    }

    this.formError.set(null);
    this.store.addRule({ trigger, replacement, kind });
    this.ruleForm.reset({ trigger: '', replacement: '', kind });
    this.notify.emit(`Added rule "${trigger}"`);
  }

  toggle(id: string): void {
    this.store.toggleRule(id);
  }

  remove(id: string, trigger: string): void {
    this.store.deleteRule(id);
    this.notify.emit(`Removed rule "${trigger}"`);
  }

  resetDefaults(): void {
    this.store.resetDictionary();
    this.notify.emit('Restored starter dictionary');
  }

  exportBackup(): void {
    if (typeof document === 'undefined') return;
    const blob = new Blob([this.store.exportBackupJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voxline-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    this.notify.emit('Exported dictionary and history backup');
  }

  async importBackup(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const result = this.store.importBackupJson(content);
      this.notify.emit(
        `Imported ${result.rulesImported} rules and ${result.historyImported} transcripts`
      );
    } catch {
      this.formError.set('Could not read that JSON backup file.');
    } finally {
      input.value = '';
    }
  }
}
