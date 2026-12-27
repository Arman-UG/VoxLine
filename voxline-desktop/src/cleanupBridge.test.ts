import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanDesktopTranscript } from './cleanupBridge.ts';

test('cleans fillers and repeated stutters once for desktop paste', () => {
  assert.equal(cleanDesktopTranscript('um the the build is green'), 'The build is green.');
});

test('keeps clear questions ending with a question mark', () => {
  assert.equal(
    cleanDesktopTranscript('does it mean the people are so crazy'),
    'Does it mean the people are so crazy?'
  );
});

test('keeps negated commands ending with a period', () => {
  assert.equal(cleanDesktopTranscript('do not delete the file'), 'Do not delete the file.');
});

test('returns empty string for blank or filler-only transcripts', () => {
  assert.equal(cleanDesktopTranscript('   '), '');
  assert.equal(cleanDesktopTranscript('um uh hmm'), '');
});

test('preserves meaningful words and filenames', () => {
  assert.equal(
    cleanDesktopTranscript('so the fix is in server.ts and it works'),
    'So the fix is in server.ts and it works.'
  );
});
