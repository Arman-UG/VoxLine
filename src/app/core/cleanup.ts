import type { CleanupOptions, CleanupResult, DictionaryRule, StyleMode } from './models';

const DEFAULT_FILLER_PHRASES = [
  'you know what i mean',
  'if you know what i mean',
  'you know',
  'i mean',
  'sort of',
  'kind of',
];

const SINGLE_WORD_FILLERS = new Set(['um', 'uh', 'umm', 'uhh', 'erm', 'er', 'ah', 'ahh', 'hmm', 'hm']);

const COMMAND_REPLACEMENTS: readonly { pattern: RegExp; replacement: string; label: string }[] = [
  { pattern: /\bnew paragraph\b/gi, replacement: '\n\n', label: 'new paragraph' },
  { pattern: /\bnext paragraph\b/gi, replacement: '\n\n', label: 'new paragraph' },
  { pattern: /\bnew line\b/gi, replacement: '\n', label: 'new line' },
  { pattern: /\bnext line\b/gi, replacement: '\n', label: 'new line' },
  { pattern: /\bbullet point\b/gi, replacement: '\n- ', label: 'bullet point' },
  { pattern: /\bquestion mark\b/gi, replacement: '?', label: 'question mark' },
  { pattern: /\bexclamation mark\b/gi, replacement: '!', label: 'exclamation mark' },
  { pattern: /\bexclamation point\b/gi, replacement: '!', label: 'exclamation mark' },
  { pattern: /\bfull stop\b/gi, replacement: '.', label: 'period' },
  { pattern: /\bperiod\b/gi, replacement: '.', label: 'period' },
  { pattern: /\bcomma\b/gi, replacement: ',', label: 'comma' },
  { pattern: /\bsemicolon\b/gi, replacement: ';', label: 'semicolon' },
  { pattern: /\bcolon\b/gi, replacement: ':', label: 'colon' },
  { pattern: /\bopen quote\b/gi, replacement: '"', label: 'open quote' },
  { pattern: /\bclose quote\b/gi, replacement: '"', label: 'close quote' },
  { pattern: /\bem dash\b/gi, replacement: ' — ', label: 'em dash' },
];

const SELF_CORRECTION_REGEX =
  /([^\n.!?;,]+?)(?:,\s*|\s+)(?:actually\s+scratch\s+that|scratch\s+that|no\s+wait|wait\s+no|sorry\s+i\s+meant|actually\s+make\s+that|i\s+meant)(?:,\s*|\s+)/gi;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function joinTranscriptSegments(segments: readonly string[]): string {
  const cleaned: string[] = [];
  for (const raw of segments) {
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (!trimmed) continue;
    const prev = cleaned[cleaned.length - 1];
    if (prev && prev.toLowerCase() === trimmed.toLowerCase()) {
      continue;
    }
    cleaned.push(trimmed);
  }
  return cleaned.join(' ');
}

function protectTokens(text: string): { masked: string; tokens: string[] } {
  const tokens: string[] = [];
  const masked = text.replace(
    /\b(?:https?:\/\/[^\s]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|[a-zA-Z0-9_-]+\.(?:js|jsx|ts|tsx|mjs|cjs|py|rs|go|java|json|yaml|yml|toml|css|scss|html|md|txt|env|sh|sql|csv|pdf|png|jpg|svg|io|ai|dev|app|com|org|net))\b/gi,
    (match) => {
      const idx = tokens.length;
      tokens.push(match);
      return `__FT_TOKEN_${idx}__`;
    }
  );
  return { masked, tokens };
}

function restoreTokens(text: string, tokens: string[]): string {
  return text.replace(/__FT_TOKEN_(\d+)__/g, (_m, idxStr: string) => tokens[Number(idxStr)] ?? '');
}

function normalizeWhitespace(text: string): string {
  const { masked, tokens } = protectTokens(text);
  const cleaned = masked
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/([.,!?;:])([^\s\n"'.,!?;:0-9])/g, '$1 $2')
    .replace(/"\s+/g, '"')
    .replace(/\s+"/g, '"')
    .replace(/([,;:]){2,}/g, '$1')
    .replace(/\.{4,}/g, '.')
    .replace(/(?<!\.)\.{2}(?!\.)/g, '.')
    .replace(/^[,\s;:]+/, '')
    .trim();
  return restoreTokens(cleaned, tokens);
}

function removeFillerWords(text: string): { text: string; count: number } {
  let removed = 0;
  let result = text;

  for (const phrase of DEFAULT_FILLER_PHRASES) {
    const regex = new RegExp(`(?:^|\\s|,)${escapeRegex(phrase)}(?:,|\\s|$)`, 'gi');
    result = result.replace(regex, (match) => {
      removed += 1;
      const startsWithSpace = /^\s/.test(match);
      const endsWithSpace = /\s$/.test(match);
      return startsWithSpace && endsWithSpace ? ' ' : ' ';
    });
  }

  const lines = result.split('\n');
  const cleanedLines = lines.map((line) => {
    const tokens = line.split(/\s+/).filter(Boolean);
    const kept: string[] = [];

    for (const token of tokens) {
      const stripped = token.replace(/^[,.'"-]+|[,.'"-]+$/g, '').toLowerCase();
      if (SINGLE_WORD_FILLERS.has(stripped)) {
        removed += 1;
        continue;
      }
      kept.push(token);
    }

    return kept.join(' ');
  });

  return { text: cleanedLines.join('\n'), count: removed };
}

function removeWordStutters(text: string): { text: string; count: number } {
  let count = 0;
  const lines = text.split('\n');
  const processed = lines.map((line) => {
    const tokens = line.split(/\s+/).filter(Boolean);
    const kept: string[] = [];

    for (const token of tokens) {
      const prev = kept[kept.length - 1];
      if (prev) {
        const cleanPrev = prev.replace(/[.,!?;:"']/g, '').toLowerCase();
        const cleanCurr = token.replace(/[.,!?;:"']/g, '').toLowerCase();
        const prevEndsSentence = /[.!?]$/.test(prev);
        if (cleanPrev && cleanPrev === cleanCurr && !prevEndsSentence && /[a-z]/i.test(cleanCurr)) {
          count += 1;
          // Keep trailing punctuation from the repeated token if present
          if (/[.,!?;:]$/.test(token) && !/[.,!?;:]$/.test(prev)) {
            kept[kept.length - 1] = prev + token.slice(-1);
          }
          continue;
        }
      }
      kept.push(token);
    }

    return kept.join(' ');
  });

  return { text: processed.join('\n'), count };
}

function applySpokenCommands(text: string): { text: string; applied: string[] } {
  let result = text;
  const applied: string[] = [];

  for (const cmd of COMMAND_REPLACEMENTS) {
    let matched = false;
    result = result.replace(cmd.pattern, () => {
      matched = true;
      return cmd.replacement;
    });
    if (matched) {
      applied.push(`Voice command: ${cmd.label}`);
    }
  }

  return { text: result, applied };
}

function applySelfCorrectionsPass(text: string): { text: string; count: number } {
  let count = 0;
  let result = text;

  // Handle "make that Tuesday" / "scratch that" when replacing the last word/phrase
  result = result.replace(SELF_CORRECTION_REGEX, (_match, before: string) => {
    count += 1;
    const words = before.trim().split(/\s+/);
    if (words.length <= 2) {
      return '';
    }
    // Keep sentence setup before the last 1-2 corrected words
    return words.slice(0, -1).join(' ') + ' ';
  });

  return { text: result, count };
}

function applyDictionaryRules(
  text: string,
  rules: DictionaryRule[]
): { text: string; count: number; applied: string[] } {
  const active = rules
    .filter((r) => r.enabled && r.trigger.trim().length > 0 && r.replacement.length > 0)
    .sort((a, b) => b.trigger.length - a.trigger.length);

  let result = text;
  let count = 0;
  const applied: string[] = [];

  for (const rule of active) {
    const escaped = escapeRegex(rule.trigger.trim());
    const regex = new RegExp(`(?<![a-zA-Z0-9_])${escaped}(?![a-zA-Z0-9_])`, 'gi');
    let ruleHits = 0;
    result = result.replace(regex, () => {
      ruleHits += 1;
      return rule.replacement;
    });
    if (ruleHits > 0) {
      count += ruleHits;
      applied.push(`${rule.kind === 'snippet' ? 'Snippet' : 'Replaced'}: "${rule.trigger}" → "${rule.replacement}"`);
    }
  }

  return { text: result, count, applied };
}

function capitalizeSentences(text: string, casualMode: boolean): string {
  const { masked, tokens } = protectTokens(text);
  // Always fix standalone lowercase "i" and contractions like "i'm", "i'll", "i've", "i'd"
  let result = masked.replace(/\bi(?='(?:m|ll|ve|d)\b|\b)/g, 'I');

  if (casualMode) {
    // Keep casual mode relaxed: lowercase first char unless it's "I"
    if (result.length > 1 && result[0] !== 'I' && !/^I['’\s]/.test(result)) {
      result = result[0].toLowerCase() + result.slice(1);
    }
    return restoreTokens(result, tokens);
  }

  // Capitalize start of string, after newlines, bullets, and sentence-ending punctuation
  result = result.replace(/(^|\n\s*(?:-\s*)?|[.!?]\s+)([a-z])/g, (_m, prefix: string, ch: string) => {
    return prefix + ch.toUpperCase();
  });

  return restoreTokens(result, tokens);
}

function isSignoffLine(line: string): boolean {
  return /^(best regards|warm regards|kind regards|thanks again|thank you|thanks|best|regards|cheers|warmly|sincerely),?$/i.test(
    line.trim()
  );
}

function isGreetingLine(line: string): boolean {
  return /^(hi|hey|hello|dear)\b[^.!?]*,$/i.test(line.trim());
}

function isLikelyQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || /[.!?]$/.test(trimmed)) return false;

  // Check only the final sentence clause so "I checked. Does it work" evaluates "Does it work".
  const parts = trimmed.split(/(?<=[.!?])\s+/);
  const clause = (parts[parts.length - 1] ?? trimmed).trim();
  if (!clause || clause.split(/\s+/).length < 2) return false;

  // Exclude negated imperatives and infinitive fragments such as "Do not delete the file" or "How to run".
  if (/^(?:do|does|did|don't|doesn't|didn't)\s+not\b/i.test(clause)) return false;
  if (/^(?:don't|doesn't|didn't)\s+(?:forget|worry|delete|remove|stop|skip|touch|send|push|merge|run|use)\b/i.test(clause)) {
    return false;
  }
  if (/^how\s+to\b/i.test(clause)) return false;
  if (/^what\s+a\b/i.test(clause)) return false;

  // Inverted auxiliary / modal questions with an explicit subject pronoun or noun phrase.
  if (
    /^(?:is|are|was|were|am|can|could|will|would|shall|should|may|might|have|has|had|do|does|did)\s+(?:i|you|he|she|it|we|they|there|this|that|these|those|everyone|anyone|someone|nobody|nothing)\b/i.test(
      clause
    )
  ) {
    return true;
  }

  // Inverted questions with a noun subject ("Does the build pass", "Is the server up").
  if (
    /^(?:is|are|was|were|can|could|will|would|should|have|has|had|does|did)\s+(?:the|a|an|my|your|our|their|his|her|its)\s+[a-z]/i.test(
      clause
    )
  ) {
    return true;
  }

  // Wh-questions followed by an auxiliary verb or subject pronoun.
  if (
    /^(?:what|what's|why|why's|when|when's|where|where's|who|who's|whom|whose|which|how|how's)\s+(?:is|are|was|were|am|do|does|did|can|could|will|would|should|have|has|had|about|many|much|long|often|far)\b/i.test(
      clause
    )
  ) {
    return true;
  }

  return false;
}

function ensureTerminalPunctuation(text: string, mode: StyleMode): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (mode === 'casual') {
    // In casual chat, strip a single trailing period so it reads naturally like a DM
    return trimmed.replace(/([a-zA-Z0-9])\.\s*$/, '$1');
  }
  if (mode === 'bullets' || mode === 'prompt') return trimmed;

  const lines = trimmed.split('\n');
  const updated = lines.map((line, index) => {
    const t = line.trim();
    if (!t) return '';
    if (isGreetingLine(t) || isSignoffLine(t)) return t;
    const prevNonEmpty = lines
      .slice(0, index)
      .reverse()
      .find((l) => l.trim().length > 0);
    // Do not force a period on sender signature line immediately after a sign-off
    if (mode === 'email' && prevNonEmpty && isSignoffLine(prevNonEmpty)) {
      return t;
    }
    // In email mode, add period to body paragraphs ending before blank/sign-off lines
    const nextNonEmpty = lines.slice(index + 1).find((l) => l.trim().length > 0);
    const shouldPunctuateEmailBody = mode === 'email' && nextNonEmpty && isSignoffLine(nextNonEmpty);
    const isLastLine = index === lines.length - 1;
    if ((isLastLine || shouldPunctuateEmailBody) && !/[.!?,;:]$/.test(t) && t.length > 3) {
      return `${t}${isLikelyQuestion(t) ? '?' : '.'}`;
    }
    return t;
  });

  return updated.join('\n');
}

function formatAsEmail(text: string): string {
  const trimmed = normalizeWhitespace(text);
  if (!trimmed) return '';

  let result = trimmed;

  // Put greeting on its own paragraph
  result = result.replace(
    /^(hi|hey|hello|dear)\s+([a-zA-Z][a-zA-Z\s'-]{0,24}?)[,.]?\s+(?=[a-zA-Z0-9])/i,
    (_m, greet: string, name: string) => {
      const capGreet = greet[0].toUpperCase() + greet.slice(1).toLowerCase();
      const capName = name
        .trim()
        .split(/\s+/)
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join(' ');
      return `${capGreet} ${capName},\n\n`;
    }
  );

  // Put common sign-offs on their own paragraph
  result = result.replace(
    /(?:^|[.!?\s]+)\b(best regards|warm regards|kind regards|thanks again|thank you|thanks|best|regards|cheers|sincerely)[,.]?\s+([a-zA-Z][a-zA-Z\s'-]{0,24})?$/i,
    (_m, signoff: string, sender?: string) => {
      const capSignoff = signoff[0].toUpperCase() + signoff.slice(1).toLowerCase();
      if (sender && sender.trim()) {
        const capSender = sender
          .trim()
          .split(/\s+/)
          .map((part) => part[0].toUpperCase() + part.slice(1))
          .join(' ');
        return `\n\n${capSignoff},\n${capSender}`;
      }
      return `\n\n${capSignoff},`;
    }
  );

  // Clean up spacing around paragraph breaks
  result = result
    .split('\n\n')
    .map((block) => block.trim())
    .filter(Boolean)
    .join('\n\n');

  return result;
}

function formatAsBullets(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';

  // Split by explicit newlines/bullets first
  let parts: string[] = [];
  if (/\n/.test(trimmed)) {
    parts = trimmed
      .split(/\n+/)
      .map((line) => line.replace(/^[-*•]\s*/, '').trim())
      .filter(Boolean);
  } else {
    // Split on ordinal cues or sentences or "also" transitions
    const withSplits = trimmed
      .replace(/(?:^|[.,]\s*|\s+)(?:firstly|first|secondly|second|thirdly|third|fourthly|fourth|finally|next|also)\s+/gi, '\n')
      .replace(/([.!?])\s+/g, '$1\n')
      .replace(/;\s+/g, '\n');

    parts = withSplits
      .split(/\n+/)
      .map((part) => part.replace(/^[-*•,\s]+/, '').trim())
      .filter(Boolean);
  }

  // If still a single line with commas and 3+ short items, split into bullets
  if (parts.length === 1 && parts[0].split(',').length >= 3) {
    parts = parts[0]
      .replace(/\s+and\s+/gi, ', ')
      .split(',')
      .map((item) => item.replace(/^[.\s]+|[.\s]+$/g, '').trim())
      .filter(Boolean);
  }

  return parts
    .map((item) => {
      const capitalized = item[0].toUpperCase() + item.slice(1);
      return `- ${capitalized.replace(/\.$/, '')}`;
    })
    .join('\n');
}

function formatAsPrompt(text: string): string {
  const trimmed = normalizeWhitespace(text);
  if (!trimmed) return '';

  // Split multi-step spoken coding/AI instructions cleanly into numbered requirements
  const hasStepCues = /\b(?:step\s*(?:one|two|three|four|five|\d+)|first(?:ly)?|second(?:ly)?|third(?:ly)?|finally)\b/i.test(
    trimmed
  );

  if (!hasStepCues) {
    return trimmed;
  }

  const withBreaks = trimmed.replace(
    /(?:^|[.,;]\s*|\s+)(?:step\s*(?:one|two|three|four|five|\d+)[:.,]?|first(?:ly)?[,:]?|second(?:ly)?[,:]?|third(?:ly)?[,:]?|fourth(?:ly)?[,:]?|finally[,:]?)\s+/gi,
    '\n'
  );

  const lines = withBreaks
    .split(/\n+/)
    .map((line) => line.replace(/^[-*•,\s]+/, '').trim())
    .filter(Boolean);

  if (lines.length <= 1) {
    return trimmed;
  }

  // If the first chunk looks like an intro sentence before step 1, keep it above the numbered list
  const startsWithCue = /^\s*(?:step\s*(?:one|1)|first(?:ly)?)\b/i.test(trimmed);
  if (!startsWithCue && lines.length >= 3) {
    const intro = lines[0];
    const capIntro = intro[0].toUpperCase() + intro.slice(1).replace(/[.:\s]+$/, '') + ':';
    const steps = lines.slice(1).map((step, i) => {
      const capStep = step[0].toUpperCase() + step.slice(1).replace(/\.$/, '');
      return `${i + 1}. ${capStep}`;
    });
    return `${capIntro}\n${steps.join('\n')}`;
  }

  return lines
    .map((step, i) => {
      const capStep = step[0].toUpperCase() + step.slice(1).replace(/\.$/, '');
      return `${i + 1}. ${capStep}`;
    })
    .join('\n');
}

export function cleanTranscript(rawInput: string, options: CleanupOptions): CleanupResult {
  const raw = rawInput ?? '';
  const rawWordCount = countWords(raw);

  if (!raw.trim()) {
    return {
      cleaned: '',
      stats: {
        rawWordCount: 0,
        cleanWordCount: 0,
        fillersRemoved: 0,
        stuttersRemoved: 0,
        replacementsApplied: 0,
        correctionsApplied: 0,
        estimatedTypingSecondsSaved: 0,
      },
      appliedChanges: [],
    };
  }

  if (options.mode === 'verbatim') {
    const trimmed = raw.replace(/[ \t]+/g, ' ').trim();
    const dictResult = applyDictionaryRules(trimmed, options.dictionary);
    const cleanWordCount = countWords(dictResult.text);
    return {
      cleaned: dictResult.text,
      stats: {
        rawWordCount,
        cleanWordCount,
        fillersRemoved: 0,
        stuttersRemoved: 0,
        replacementsApplied: dictResult.count,
        correctionsApplied: 0,
        // Average typing speed ~40 WPM vs dictation ~140 WPM
        estimatedTypingSecondsSaved: Math.max(0, Math.round((cleanWordCount / 40 - cleanWordCount / 140) * 60)),
      },
      appliedChanges: dictResult.applied,
    };
  }

  let current = raw;
  let fillersRemoved = 0;
  let stuttersRemoved = 0;
  let correctionsApplied = 0;
  const appliedChanges: string[] = [];

  if (options.applyCommands) {
    const cmdRes = applySpokenCommands(current);
    current = cmdRes.text;
    appliedChanges.push(...cmdRes.applied);
  }

  if (options.applySelfCorrections) {
    const corrRes = applySelfCorrectionsPass(current);
    current = corrRes.text;
    correctionsApplied = corrRes.count;
    if (corrRes.count > 0) {
      appliedChanges.push(`Self-corrections resolved: ${corrRes.count}`);
    }
  }

  if (options.removeFillers) {
    const fillerRes = removeFillerWords(current);
    current = fillerRes.text;
    fillersRemoved = fillerRes.count;
    if (fillerRes.count > 0) {
      appliedChanges.push(`Fillers removed: ${fillerRes.count}`);
    }
  }

  if (options.removeStutters) {
    const stutterRes = removeWordStutters(current);
    current = stutterRes.text;
    stuttersRemoved = stutterRes.count;
    if (stutterRes.count > 0) {
      appliedChanges.push(`Stutters fixed: ${stutterRes.count}`);
    }
  }

  const dictRes = applyDictionaryRules(current, options.dictionary);
  current = dictRes.text;
  appliedChanges.push(...dictRes.applied);

  current = normalizeWhitespace(current);

  if (options.mode === 'email') {
    current = formatAsEmail(current);
  } else if (options.mode === 'bullets') {
    current = formatAsBullets(current);
  } else if (options.mode === 'prompt') {
    current = formatAsPrompt(current);
  }

  if (options.autoPunctuate) {
    current = capitalizeSentences(current, options.mode === 'casual');
    current = ensureTerminalPunctuation(current, options.mode);
  }

  current = normalizeWhitespace(current);
  const cleanWordCount = countWords(current);
  const estimatedTypingSecondsSaved = Math.max(
    0,
    Math.round((cleanWordCount / 40 - cleanWordCount / 140) * 60)
  );

  return {
    cleaned: current,
    stats: {
      rawWordCount,
      cleanWordCount,
      fillersRemoved,
      stuttersRemoved,
      replacementsApplied: dictRes.count,
      correctionsApplied,
      estimatedTypingSecondsSaved,
    },
    appliedChanges,
  };
}
