import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTranscript, countWords, joinTranscriptSegments } from './cleanup';
import type { CleanupOptions, DictionaryRule } from './models';

const baseOptions: CleanupOptions = {
  mode: 'clean',
  removeFillers: true,
  removeStutters: true,
  applyCommands: true,
  applySelfCorrections: true,
  autoPunctuate: true,
  dictionary: [],
};

test('returns empty stats for empty or whitespace input', () => {
  const result = cleanTranscript('   \n  ', baseOptions);
  assert.equal(result.cleaned, '');
  assert.equal(result.stats.rawWordCount, 0);
  assert.equal(result.stats.cleanWordCount, 0);
  assert.equal(result.stats.fillersRemoved, 0);
});

test('removes filler words and fixes repeated stutters', () => {
  const result = cleanTranscript(
    'um so i think uh the the release is ah ready you know for tomorrow',
    baseOptions
  );
  assert.equal(result.cleaned, 'So I think the release is ready for tomorrow.');
  assert.ok(result.stats.fillersRemoved >= 4);
  assert.equal(result.stats.stuttersRemoved, 1);
});

test('applies spoken punctuation and layout commands', () => {
  const result = cleanTranscript(
    'hello world comma how are you question mark new paragraph i am doing great exclamation mark',
    baseOptions
  );
  assert.equal(result.cleaned, 'Hello world, how are you?\n\nI am doing great!');
});

test('resolves spoken self-corrections cleanly', () => {
  const result = cleanTranscript("let's meet on monday actually make that tuesday", baseOptions);
  assert.equal(result.cleaned, "Let's meet on tuesday.");
  assert.equal(result.stats.correctionsApplied, 1);
});

test('applies custom dictionary replacements and snippet expansions', () => {
  const dictionary: DictionaryRule[] = [
    {
      id: '1',
      trigger: 'wisper flow',
      replacement: 'Wispr Flow',
      kind: 'word',
      enabled: true,
      createdAt: 1,
    },
    {
      id: '2',
      trigger: 'my email',
      replacement: 'arman@example.com',
      kind: 'snippet',
      enabled: true,
      createdAt: 2,
    },
    {
      id: '3',
      trigger: 'disabled word',
      replacement: 'SHOULD_NOT_APPLY',
      kind: 'word',
      enabled: false,
      createdAt: 3,
    },
  ];

  const result = cleanTranscript('wisper flow limit hit so send to my email with disabled word', {
    ...baseOptions,
    dictionary,
  });

  assert.equal(result.cleaned, 'Wispr Flow limit hit so send to arman@example.com with disabled word.');
  assert.equal(result.stats.replacementsApplied, 2);
});

test('formats email mode with greeting and sign-off paragraphs', () => {
  const result = cleanTranscript(
    'hey alex um just wanted to share the launch notes before friday thanks arman',
    { ...baseOptions, mode: 'email' }
  );
  assert.equal(
    result.cleaned,
    'Hey Alex,\n\nJust wanted to share the launch notes before friday.\n\nThanks,\nArman'
  );
});

test('formats bullets mode from ordinal cues and comma lists', () => {
  const ordinal = cleanTranscript(
    'first check mic permission second add custom words third copy the cleaned text',
    { ...baseOptions, mode: 'bullets' }
  );
  assert.equal(
    ordinal.cleaned,
    '- Check mic permission\n- Add custom words\n- Copy the cleaned text'
  );

  const list = cleanTranscript('milk, eggs, bread and coffee', {
    ...baseOptions,
    mode: 'bullets',
  });
  assert.equal(list.cleaned, '- Milk\n- Eggs\n- Bread\n- Coffee');
});

test('casual mode omits stiff trailing period and relaxes start capitalization', () => {
  const result = cleanTranscript('um sounds good to me see you soon', {
    ...baseOptions,
    mode: 'casual',
  });
  assert.equal(result.cleaned, 'sounds good to me see you soon');
});

test('verbatim mode preserves fillers and stutters while allowing dictionary fixes', () => {
  const result = cleanTranscript('um uh the the test', {
    ...baseOptions,
    mode: 'verbatim',
    dictionary: [
      { id: '1', trigger: 'test', replacement: 'check', kind: 'word', enabled: true, createdAt: 1 },
    ],
  });
  assert.equal(result.cleaned, 'um uh the the check');
  assert.equal(result.stats.fillersRemoved, 0);
  assert.equal(result.stats.replacementsApplied, 1);
});

test('prompt mode structures spoken multi-step dev instructions cleanly', () => {
  const withIntro = cleanTranscript(
    'update the login form um step one add email validation step two disable submit while loading finally show clear error text',
    { ...baseOptions, mode: 'prompt' }
  );
  assert.equal(
    withIntro.cleaned,
    'Update the login form:\n1. Add email validation\n2. Disable submit while loading\n3. Show clear error text'
  );

  const single = cleanTranscript('um make the sidebar sticky on desktop', {
    ...baseOptions,
    mode: 'prompt',
  });
  assert.equal(single.cleaned, 'Make the sidebar sticky on desktop');

  const techNames = cleanTranscript('update next js and server.ts plus check notype.io', {
    ...baseOptions,
    mode: 'prompt',
    dictionary: [
      { id: 'n1', trigger: 'next js', replacement: 'Next.js', kind: 'word', enabled: true, createdAt: 1 },
    ],
  });
  assert.equal(techNames.cleaned, 'Update Next.js and server.ts plus check notype.io');
});

test('countWords handles punctuation and whitespace accurately', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords('   hello   world  '), 2);
  assert.equal(countWords('one\ntwo\n\nthree'), 3);
});

test('collapses excessive dot runs emitted after quiet speech pauses', () => {
  const result = cleanTranscript("it's about 10000+ people........", baseOptions);
  assert.equal(result.cleaned, "It's about 10000+ people.");
  const ellipsis = cleanTranscript('wait for it...', baseOptions);
  assert.equal(ellipsis.cleaned, 'Wait for it...');
});

test('joins raw final segments cleanly and suppresses exact duplicate pause chunks', () => {
  assert.equal(
    joinTranscriptSegments(['we tested the login page', 'and it failed']),
    'we tested the login page and it failed'
  );
  assert.equal(
    joinTranscriptSegments(['hello team', 'hello team', 'let us start']),
    'hello team let us start'
  );
  const joined = joinTranscriptSegments(['we tested the login page', 'and it failed']);
  assert.equal(cleanTranscript(joined, baseOptions).cleaned, 'We tested the login page and it failed.');
});

test('detects clear questions while keeping commands and meaningful words intact', () => {
  const q1 = joinTranscriptSegments(['does it mean the people are', 'so crazy']);
  assert.equal(cleanTranscript(q1, baseOptions).cleaned, 'Does it mean the people are so crazy?');
  assert.equal(cleanTranscript('how do we say that', baseOptions).cleaned, 'How do we say that?');
  assert.equal(cleanTranscript('is the server ready', baseOptions).cleaned, 'Is the server ready?');
  assert.equal(cleanTranscript('do not delete the file', baseOptions).cleaned, 'Do not delete the file.');
  assert.equal(cleanTranscript("don't forget the notes", baseOptions).cleaned, "Don't forget the notes.");
  assert.equal(cleanTranscript('um the the build is green', baseOptions).cleaned, 'The build is green.');
  assert.equal(cleanTranscript('so the plan is ready', baseOptions).cleaned, 'So the plan is ready.');
  assert.equal(cleanTranscript('what a great release', baseOptions).cleaned, 'What a great release.');
});
