import { cleanTranscript } from '../../src/app/core/cleanup';
import type { CleanupOptions } from '../../src/app/core/models';

/**
 * VoxLine Desktop v1 cleanup defaults: single-pass "clean" mode with zero
 * settings UI, zero dictionary, and identical rules to the web studio.
 */
export const DESKTOP_CLEANUP_OPTIONS: CleanupOptions = {
  mode: 'clean',
  removeFillers: true,
  removeStutters: true,
  applyCommands: true,
  applySelfCorrections: true,
  autoPunctuate: true,
  dictionary: [],
};

export function cleanDesktopTranscript(rawText: string): string {
  return cleanTranscript(rawText, DESKTOP_CLEANUP_OPTIONS).cleaned;
}
