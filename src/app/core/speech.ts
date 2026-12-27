import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

export interface SpeechSessionCallbacks {
  onFinalChunk: (chunk: string) => void;
  onInterimChange: (interim: string) => void;
  onStop?: (durationSeconds: number) => void;
}

@Injectable({ providedIn: 'root' })
export class SpeechEngine {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private recognition: SpeechRecognitionLike | null = null;
  private wantListening = false;
  private sessionStartedAt = 0;
  private callbacks: SpeechSessionCallbacks | null = null;
  private pendingInterim = '';
  private lastCommittedChunk = '';
  private committedSegments: string[] = [];
  private restartTimerId: ReturnType<typeof setTimeout> | null = null;
  private stopFlushTimerId: ReturnType<typeof setTimeout> | null = null;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaStream: MediaStream | null = null;
  private freqBuffer: Uint8Array<ArrayBuffer> | null = null;

  readonly isSupported = signal<boolean>(false);
  readonly isListening = signal<boolean>(false);
  readonly interimText = signal<string>('');
  readonly errorMessage = signal<string | null>(null);
  readonly elapsedSeconds = signal<number>(0);

  private timerId: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (this.isBrowser) {
      const ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
      this.isSupported.set(typeof ctor === 'function');
    }
  }

  getWaveformLevels(barCount: number): number[] {
    if (!this.isListening() || !this.analyser || !this.freqBuffer) {
      return Array.from({ length: barCount }, () => 0);
    }

    this.analyser.getByteFrequencyData(this.freqBuffer);
    const levels: number[] = [];
    const usableBins = Math.min(this.freqBuffer.length, 48);
    const step = Math.max(1, Math.floor(usableBins / barCount));

    for (let i = 0; i < barCount; i++) {
      const start = Math.min(usableBins - 1, i * step);
      let sum = 0;
      let count = 0;
      for (let j = 0; j < step && start + j < usableBins; j++) {
        sum += this.freqBuffer[start + j];
        count += 1;
      }
      const avg = count > 0 ? sum / count : 0;
      levels.push(Math.min(1, avg / 185));
    }

    return levels;
  }

  start(language: string, callbacks: SpeechSessionCallbacks): boolean {
    if (!this.isBrowser) return false;
    this.errorMessage.set(null);

    const ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!ctor) {
      this.isSupported.set(false);
      this.errorMessage.set(
        'Your browser does not support built-in speech recognition. Use Chrome, Edge, or Safari — or test with the sample prompts below.'
      );
      return false;
    }

    if (this.recognition || this.wantListening || this.stopFlushTimerId !== null) {
      this.forceFinalize();
    }

    this.callbacks = callbacks;
    this.wantListening = true;
    this.pendingInterim = '';
    this.lastCommittedChunk = '';
    this.committedSegments = [];
    this.interimText.set('');
    this.elapsedSeconds.set(0);
    this.sessionStartedAt = Date.now();

    const recognition = new ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = language;
    recognition.maxAlternatives = 3;

    recognition.onstart = () => {
      if (this.recognition !== recognition) return;
      this.isListening.set(true);
      this.startTimer();
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (this.recognition !== recognition) return;
      let interim = '';
      let hadFinal = false;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = this.pickBestTranscript(result);
        if (result.isFinal) {
          const trimmed = piece.trim();
          if (trimmed) {
            hadFinal = true;
            this.emitFinalChunk(trimmed);
          }
        } else {
          interim += piece;
        }
      }
      const cleanInterim = interim.replace(/\s+/g, ' ').trim();
      if (cleanInterim) {
        this.pendingInterim = cleanInterim;
        this.interimText.set(cleanInterim);
        this.callbacks?.onInterimChange(cleanInterim);
      } else if (hadFinal) {
        this.pendingInterim = '';
        this.interimText.set('');
        this.callbacks?.onInterimChange('');
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (this.recognition !== recognition) return;
      if (event.error === 'no-speech' || event.error === 'aborted') {
        return;
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.errorMessage.set(
          'Microphone permission was blocked. Allow microphone access in your browser address bar to dictate live.'
        );
        this.stop();
        return;
      }
      if (event.error === 'audio-capture') {
        this.errorMessage.set('No microphone was detected. Connect a microphone and try again.');
        this.stop();
        return;
      }
      if (event.error === 'network') {
        this.errorMessage.set(
          'Browser speech service had a brief network interruption. Please check your connection or use local desktop Whisper.'
        );
        return;
      }
      this.errorMessage.set(`Speech engine error: ${event.error}`);
    };

    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      // Commit any trailing interim words before restarting or stopping so quiet pauses don't lose speech.
      this.flushPendingInterim();

      if (this.wantListening) {
        this.clearRestartTimer();
        this.restartTimerId = setTimeout(() => {
          this.restartTimerId = null;
          if (!this.wantListening || this.recognition !== recognition) return;
          try {
            recognition.start();
          } catch {
            this.finishSession();
          }
        }, 60);
      } else {
        this.finishSession();
      }
    };

    this.recognition = recognition;

    try {
      recognition.start();
    } catch {
      this.errorMessage.set('Could not start microphone listening. Please try again.');
      this.recognition = null;
      this.wantListening = false;
      this.isListening.set(false);
      return false;
    }

    void this.attachAudioAnalyser();
    return true;
  }

  stop(): void {
    this.wantListening = false;
    this.clearRestartTimer();
    const rec = this.recognition;
    if (!rec) {
      this.finishSession();
      return;
    }

    // Mark inactive immediately in UI while allowing up to 450ms for Chrome to emit the final onresult.
    this.isListening.set(false);
    this.stopTimer();
    this.releaseAudioAnalyser();

    try {
      rec.stop();
    } catch {
      this.finishSession();
      return;
    }

    this.clearStopFlushTimer();
    this.stopFlushTimerId = setTimeout(() => {
      this.stopFlushTimerId = null;
      this.finishSession();
    }, 450);
  }

  flushPendingStop(): void {
    if (this.stopFlushTimerId !== null) {
      this.forceFinalize();
    }
  }

  clearError(): void {
    this.errorMessage.set(null);
  }

  private pickBestTranscript(result: SpeechRecognitionResultLike): string {
    const count = result.length ?? 0;
    if (count === 0) return '';
    let best = result[0]?.transcript ?? '';
    let bestConf = Number.isFinite(result[0]?.confidence) ? result[0].confidence : -1;
    for (let i = 1; i < count; i++) {
      const alt = result[i];
      if (!alt || !alt.transcript?.trim()) continue;
      const conf = Number.isFinite(alt.confidence) ? alt.confidence : -1;
      if (!best.trim() || conf > bestConf) {
        best = alt.transcript;
        bestConf = conf;
      }
    }
    return best;
  }

  private emitFinalChunk(trimmed: string): void {
    const normalized = trimmed.replace(/\s+/g, ' ').trim();
    if (!normalized) return;
    const normLower = normalized.toLowerCase();
    const lastLower = this.lastCommittedChunk.toLowerCase();
    if (lastLower && lastLower === normLower) {
      this.pendingInterim = '';
      return;
    }
    this.lastCommittedChunk = normalized;
    this.committedSegments.push(normalized);
    this.pendingInterim = '';
    this.callbacks?.onFinalChunk(normalized);
  }

  private flushPendingInterim(): void {
    const leftover = this.pendingInterim.replace(/\s+/g, ' ').trim();
    if (!leftover) return;
    this.pendingInterim = '';
    this.interimText.set('');
    const normLeft = leftover.toLowerCase();
    const normLast = this.lastCommittedChunk.toLowerCase();
    if (normLast && (normLast === normLeft || normLast.endsWith(normLeft))) {
      return;
    }
    const recentJoined = this.committedSegments.slice(-3).join(' ').toLowerCase();
    if (recentJoined && recentJoined.endsWith(normLeft)) {
      return;
    }
    this.lastCommittedChunk = leftover;
    this.committedSegments.push(leftover);
    this.callbacks?.onFinalChunk(leftover);
  }

  private forceFinalize(): void {
    this.wantListening = false;
    this.clearRestartTimer();
    this.clearStopFlushTimer();
    const rec = this.recognition;
    this.recognition = null;
    if (rec) {
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // already stopped
      }
    }
    this.finishSession();
  }

  private finishSession(): void {
    this.clearRestartTimer();
    this.clearStopFlushTimer();
    this.flushPendingInterim();

    const activeRec = this.recognition;
    this.recognition = null;
    if (activeRec) {
      activeRec.onstart = null;
      activeRec.onresult = null;
      activeRec.onerror = null;
      activeRec.onend = null;
    }

    const wasListening = this.isListening() || this.sessionStartedAt > 0;
    const duration =
      this.sessionStartedAt > 0
        ? Math.max(1, Math.round((Date.now() - this.sessionStartedAt) / 1000))
        : 0;
    this.sessionStartedAt = 0;
    this.isListening.set(false);
    this.interimText.set('');
    this.stopTimer();
    this.releaseAudioAnalyser();
    const cbs = this.callbacks;
    this.callbacks = null;
    if (wasListening && cbs?.onStop) {
      cbs.onStop(duration);
    }
  }

  private clearRestartTimer(): void {
    if (this.restartTimerId !== null) {
      clearTimeout(this.restartTimerId);
      this.restartTimerId = null;
    }
  }

  private clearStopFlushTimer(): void {
    if (this.stopFlushTimerId !== null) {
      clearTimeout(this.stopFlushTimerId);
      this.stopFlushTimerId = null;
    }
  }

  private startTimer(): void {
    this.stopTimer();
    this.timerId = setInterval(() => {
      if (this.sessionStartedAt > 0) {
        this.elapsedSeconds.set(Math.floor((Date.now() - this.sessionStartedAt) / 1000));
      }
    }, 500);
  }

  private stopTimer(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private async attachAudioAnalyser(): Promise<void> {
    if (!this.isBrowser || !navigator.mediaDevices?.getUserMedia) return;
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            autoGainControl: true,
            noiseSuppression: true,
            echoCancellation: true,
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      if (!this.wantListening) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.mediaStream = stream;
      const AudioCtx = window.AudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      this.audioCtx = ctx;
      this.analyser = analyser;
      this.freqBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    } catch {
      // Waveform gracefully stays flat/subtle if analyser mic request is skipped
    }
  }

  private releaseAudioAnalyser(): void {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
    this.analyser = null;
    this.freqBuffer = null;
  }
}
