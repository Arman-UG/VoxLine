export type StyleMode = 'clean' | 'email' | 'bullets' | 'prompt' | 'casual' | 'verbatim';

export type NavView = 'dictate' | 'history' | 'dictionary' | 'architecture';

export type RuleKind = 'word' | 'snippet';

export interface DictionaryRule {
  id: string;
  trigger: string;
  replacement: string;
  kind: RuleKind;
  enabled: boolean;
  createdAt: number;
}

export interface CleanupOptions {
  mode: StyleMode;
  removeFillers: boolean;
  removeStutters: boolean;
  applyCommands: boolean;
  applySelfCorrections: boolean;
  autoPunctuate: boolean;
  dictionary: DictionaryRule[];
}

export interface CleanupStats {
  rawWordCount: number;
  cleanWordCount: number;
  fillersRemoved: number;
  stuttersRemoved: number;
  replacementsApplied: number;
  correctionsApplied: number;
  estimatedTypingSecondsSaved: number;
}

export interface CleanupResult {
  cleaned: string;
  stats: CleanupStats;
  appliedChanges: string[];
}

export interface TranscriptEntry {
  id: string;
  rawText: string;
  cleanedText: string;
  mode: StyleMode;
  language: string;
  wordCount: number;
  fillersRemoved: number;
  durationSeconds: number;
  createdAt: number;
}

export interface SpeechLanguage {
  code: string;
  label: string;
  shortLabel: string;
}

export interface VoiceSample {
  id: string;
  label: string;
  mode: StyleMode;
  durationSeconds: number;
  rawText: string;
}

export interface AppSettings {
  language: string;
  autoCopyOnStop: boolean;
  autoSaveOnStop: boolean;
  clearOnNewSession: boolean;
  pushToTalk: boolean;
  mode: StyleMode;
  removeFillers: boolean;
  removeStutters: boolean;
  applyCommands: boolean;
  applySelfCorrections: boolean;
  autoPunctuate: boolean;
  settingsVersion?: number;
}

export interface StyleModeMeta {
  id: StyleMode;
  label: string;
  description: string;
  shortcut: string;
}

export const STYLE_MODES: readonly StyleModeMeta[] = [
  {
    id: 'clean',
    label: 'Clean',
    description: 'Polished prose with smart punctuation',
    shortcut: '1',
  },
  {
    id: 'email',
    label: 'Email',
    description: 'Formats greeting, paragraphs, and sign-off',
    shortcut: '2',
  },
  {
    id: 'bullets',
    label: 'Bullets',
    description: 'Turns spoken thoughts into crisp bullet items',
    shortcut: '3',
  },
  {
    id: 'prompt',
    label: 'Prompt',
    description: 'Structured instructions for coding tools & terminals',
    shortcut: '4',
  },
  {
    id: 'casual',
    label: 'Casual',
    description: 'Relaxed chat tone without stiff periods',
    shortcut: '5',
  },
  {
    id: 'verbatim',
    label: 'Verbatim',
    description: 'Exact transcript with minimal changes',
    shortcut: '6',
  },
] as const;

export const SPEECH_LANGUAGES: readonly SpeechLanguage[] = [
  { code: 'en-US', label: 'English (US)', shortLabel: 'EN-US' },
  { code: 'en-GB', label: 'English (UK)', shortLabel: 'EN-GB' },
  { code: 'en-IN', label: 'English (India)', shortLabel: 'EN-IN' },
  { code: 'en-AU', label: 'English (Australia)', shortLabel: 'EN-AU' },
  { code: 'hi-IN', label: 'Hindi (India)', shortLabel: 'HI' },
  { code: 'ur-PK', label: 'Urdu (Pakistan)', shortLabel: 'UR' },
  { code: 'es-ES', label: 'Spanish (Spain)', shortLabel: 'ES' },
  { code: 'fr-FR', label: 'French (France)', shortLabel: 'FR' },
  { code: 'de-DE', label: 'German (Germany)', shortLabel: 'DE' },
  { code: 'pt-BR', label: 'Portuguese (Brazil)', shortLabel: 'PT-BR' },
  { code: 'ar-SA', label: 'Arabic (Saudi Arabia)', shortLabel: 'AR' },
  { code: 'ja-JP', label: 'Japanese (Japan)', shortLabel: 'JA' },
] as const;
