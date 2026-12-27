import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { cleanDesktopTranscript } from './cleanupBridge';
import type { IndicatorPayload } from './types';

interface CleanupRequestPayload {
  requestId: number;
  rawText: string;
}

const DEFAULT_STATE: IndicatorPayload = {
  kind: 'idle',
  label: '',
};

export function App() {
  const [state, setState] = useState<IndicatorPayload>(DEFAULT_STATE);

  useEffect(() => {
    let disposed = false;
    let unlistenIndicator: (() => void) | undefined;
    let unlistenCleanup: (() => void) | undefined;

    listen<IndicatorPayload>('indicator-state', (event) => {
      if (!disposed) {
        setState(event.payload);
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlistenIndicator = fn;
      }
    });

    listen<CleanupRequestPayload>('cleanup-request', (event) => {
      const { requestId, rawText } = event.payload;
      const start = performance.now();
      let cleanedText = rawText.trim();
      try {
        cleanedText = cleanDesktopTranscript(rawText);
      } catch {
        // Fallback to raw trimmed transcript if cleanup throws unexpectedly.
      }
      const cleanupMs = Math.max(0, Math.round(performance.now() - start));
      invoke('submit_cleanup_result', {
        requestId,
        cleanedText,
        cleanupMs,
      }).catch(() => {
        // Rust times out cleanly if the IPC call cannot complete.
      });
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlistenCleanup = fn;
      }
    });

    return () => {
      disposed = true;
      unlistenIndicator?.();
      unlistenCleanup?.();
    };
  }, []);

  if (state.kind === 'idle') {
    return null;
  }

  return (
    <div className="pill-host" role="status" aria-live="polite">
      <div className={`pill pill--${state.kind}`}>
        <span className={`dot dot--${state.kind}`} aria-hidden="true" />
        <span className="label">{state.label}</span>
      </div>
    </div>
  );
}
