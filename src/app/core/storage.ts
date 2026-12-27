import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type {
  AppSettings,
  DictionaryRule,
  TranscriptEntry,
  VoiceSample,
} from './models';

const KEYS = {
  settings: 'flowtype.settings.v1',
  dictionary: 'flowtype.dictionary.v1',
  history: 'flowtype.history.v1',
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'en-US',
  autoCopyOnStop: true,
  autoSaveOnStop: true,
  clearOnNewSession: true,
  pushToTalk: false,
  mode: 'clean',
  removeFillers: true,
  removeStutters: true,
  applyCommands: true,
  applySelfCorrections: true,
  autoPunctuate: true,
  settingsVersion: 3,
};

export const STARTER_DICTIONARY: DictionaryRule[] = [
  {
    id: 'dict-wisper',
    trigger: 'wisper flow',
    replacement: 'Wispr Flow',
    kind: 'word',
    enabled: true,
    createdAt: 1735000000000,
  },
  {
    id: 'dict-nextjs',
    trigger: 'next js',
    replacement: 'Next.js',
    kind: 'word',
    enabled: true,
    createdAt: 1735000001000,
  },
  {
    id: 'dict-api',
    trigger: 'api',
    replacement: 'API',
    kind: 'word',
    enabled: true,
    createdAt: 1735000002000,
  },
  {
    id: 'dict-email-snippet',
    trigger: 'my email',
    replacement: 'hello@yourdomain.com',
    kind: 'snippet',
    enabled: true,
    createdAt: 1735000003000,
  },
  {
    id: 'dict-signoff',
    trigger: 'my signoff',
    replacement: 'Looking forward to hearing from you.',
    kind: 'snippet',
    enabled: true,
    createdAt: 1735000004000,
  },
];

export const VOICE_SAMPLES: readonly VoiceSample[] = [
  {
    id: 'sample-email',
    label: 'Email draft',
    mode: 'email',
    durationSeconds: 18,
    rawText:
      'hey sarah um just wanted to share uh the the updated timeline for our launch next monday actually make that tuesday comma i know you know we wanted to keep things simple so feel free to reply to my email thanks arman',
  },
  {
    id: 'sample-notes',
    label: 'Meeting notes',
    mode: 'bullets',
    durationSeconds: 15,
    rawText:
      'first review the uh onboarding checklist second replace wisper flow with our zero cost browser setup third test the next js api endpoint finally share the demo link with the team',
  },
  {
    id: 'sample-prompt',
    label: 'Coding prompt',
    mode: 'prompt',
    durationSeconds: 14,
    rawText:
      'refactor the next js api handler um step one validate the request body step two handle timeout errors cleanly finally return a clean json response',
  },
  {
    id: 'sample-clean',
    label: 'Everyday message',
    mode: 'clean',
    durationSeconds: 12,
    rawText:
      'um honestly i am so tired of hitting free tier limits on wisper flow comma you know question mark i want something fast comma zero cost comma and accurate new line my signoff',
  },
];

const STARTER_HISTORY: TranscriptEntry[] = [
  {
    id: 'hist-seed-1',
    rawText:
      'hey team um quick update on the the sprint comma we are shipping the voice tool tomorrow actually make that friday exclamation mark',
    cleanedText:
      'Hey team, quick update on the sprint, we are shipping the voice tool friday!',
    mode: 'clean',
    language: 'en-US',
    wordCount: 15,
    fillersRemoved: 1,
    durationSeconds: 9,
    createdAt: Date.now() - 1000 * 60 * 45,
  },
  {
    id: 'hist-seed-2',
    rawText:
      'first finalize pricing page second publish the zero cost dictation app third write a short launch note',
    cleanedText:
      '- Finalize pricing page\n- Publish the zero cost dictation app\n- Write a short launch note',
    mode: 'bullets',
    language: 'en-US',
    wordCount: 17,
    fillersRemoved: 0,
    durationSeconds: 11,
    createdAt: Date.now() - 1000 * 60 * 60 * 5,
  },
];

function safeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

@Injectable({ providedIn: 'root' })
export class StorageStore {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly settings = signal<AppSettings>(DEFAULT_SETTINGS);
  readonly dictionary = signal<DictionaryRule[]>(STARTER_DICTIONARY);
  readonly history = signal<TranscriptEntry[]>(STARTER_HISTORY);

  constructor() {
    if (this.isBrowser) {
      this.hydrate();
    }
  }

  private hydrate(): void {
    try {
      const savedSettings = localStorage.getItem(KEYS.settings);
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings) as Partial<AppSettings>;
        const merged: AppSettings = { ...DEFAULT_SETTINGS, ...parsed };
        // One-time migrations so older installs get auto-save, turn separation, and hands-free tap mode.
        let migrated = false;
        if (!parsed.settingsVersion || parsed.settingsVersion < 2) {
          merged.autoSaveOnStop = true;
          merged.clearOnNewSession = true;
          migrated = true;
        }
        if (!parsed.settingsVersion || parsed.settingsVersion < 3) {
          merged.pushToTalk = false;
          migrated = true;
        }
        if (migrated) {
          merged.settingsVersion = 3;
          this.persist(KEYS.settings, merged);
        }
        this.settings.set(merged);
      }
    } catch {
      // ignore corrupted storage
    }

    try {
      const savedDict = localStorage.getItem(KEYS.dictionary);
      if (savedDict) {
        const parsed = JSON.parse(savedDict);
        if (Array.isArray(parsed)) {
          this.dictionary.set(parsed as DictionaryRule[]);
        }
      }
    } catch {
      // ignore corrupted storage
    }

    try {
      const savedHistory = localStorage.getItem(KEYS.history);
      if (savedHistory) {
        const parsed = JSON.parse(savedHistory);
        if (Array.isArray(parsed)) {
          this.history.set(parsed as TranscriptEntry[]);
        }
      }
    } catch {
      // ignore corrupted storage
    }
  }

  private persist(key: string, value: unknown): void {
    if (!this.isBrowser) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore storage quota errors
    }
  }

  updateSettings(patch: Partial<AppSettings>): void {
    this.settings.update((curr) => {
      const next = { ...curr, ...patch };
      this.persist(KEYS.settings, next);
      return next;
    });
  }

  addHistoryEntry(entry: Omit<TranscriptEntry, 'id' | 'createdAt'>): TranscriptEntry {
    const record: TranscriptEntry = {
      ...entry,
      id: safeId('hist'),
      createdAt: Date.now(),
    };
    this.history.update((curr) => {
      const next = [record, ...curr].slice(0, 200);
      this.persist(KEYS.history, next);
      return next;
    });
    return record;
  }

  deleteHistoryEntry(id: string): void {
    this.history.update((curr) => {
      const next = curr.filter((item) => item.id !== id);
      this.persist(KEYS.history, next);
      return next;
    });
  }

  clearHistory(): void {
    this.history.set([]);
    this.persist(KEYS.history, []);
  }

  addRule(input: Pick<DictionaryRule, 'trigger' | 'replacement' | 'kind'>): DictionaryRule {
    const rule: DictionaryRule = {
      id: safeId('dict'),
      trigger: input.trigger.trim(),
      replacement: input.replacement.trim(),
      kind: input.kind,
      enabled: true,
      createdAt: Date.now(),
    };
    this.dictionary.update((curr) => {
      const next = [rule, ...curr];
      this.persist(KEYS.dictionary, next);
      return next;
    });
    return rule;
  }

  toggleRule(id: string): void {
    this.dictionary.update((curr) => {
      const next = curr.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r));
      this.persist(KEYS.dictionary, next);
      return next;
    });
  }

  deleteRule(id: string): void {
    this.dictionary.update((curr) => {
      const next = curr.filter((r) => r.id !== id);
      this.persist(KEYS.dictionary, next);
      return next;
    });
  }

  resetDictionary(): void {
    this.dictionary.set(STARTER_DICTIONARY);
    this.persist(KEYS.dictionary, STARTER_DICTIONARY);
  }

  exportBackupJson(): string {
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        dictionary: this.dictionary(),
        history: this.history(),
        settings: this.settings(),
      },
      null,
      2
    );
  }

  importBackupJson(rawJson: string): { rulesImported: number; historyImported: number } {
    const parsed = JSON.parse(rawJson) as {
      dictionary?: unknown;
      history?: unknown;
      settings?: unknown;
    };
    let rulesImported = 0;
    let historyImported = 0;

    if (Array.isArray(parsed.dictionary)) {
      const validRules = parsed.dictionary.filter(
        (item): item is DictionaryRule =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as DictionaryRule).trigger === 'string' &&
          typeof (item as DictionaryRule).replacement === 'string'
      );
      if (validRules.length > 0) {
        this.dictionary.set(validRules);
        this.persist(KEYS.dictionary, validRules);
        rulesImported = validRules.length;
      }
    }

    if (Array.isArray(parsed.history)) {
      const validHistory = parsed.history.filter(
        (item): item is TranscriptEntry =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as TranscriptEntry).cleanedText === 'string'
      );
      if (validHistory.length > 0) {
        this.history.set(validHistory);
        this.persist(KEYS.history, validHistory);
        historyImported = validHistory.length;
      }
    }

    if (parsed.settings && typeof parsed.settings === 'object') {
      this.updateSettings(parsed.settings as Partial<AppSettings>);
    }

    return { rulesImported, historyImported };
  }
}
