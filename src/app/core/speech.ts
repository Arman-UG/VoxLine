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

    if (this.wantListening) {
      this.stop();
    }

    this.callbacks = callbacks;
    this.wantListening = true;
    this.interimText.set('');
    this.elapsedSeconds.set(0);
    this.sessionStartedAt = Date.now();

    const recognition = new ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = language;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      this.isListening.set(true);
      this.startTimer();
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = result[0]?.transcript ?? '';
        if (result.isFinal) {
          const trimmed = piece.trim();
          if (trimmed) {
            this.callbacks?.onFinalChunk(trimmed);
          }
        } else {
          interim += piece;
        }
      }
      const cleanInterim = interim.trim();
      this.interimText.set(cleanInterim);
      this.callbacks?.onInterimChange(cleanInterim);
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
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
      // Auto-restart seamlessly if the user has not clicked stop (Chrome times out on pauses)
      if (this.wantListening) {
        try {
          recognition.start();
        } catch {
          this.finishSession();
        }
      } else {
        this.finishSession();
      }
    };

    this.recognition = recognition;

    try {
      recognition.start();
    } catch {
      this.errorMessage.set('Could not start microphone listening. Please try again.');
      this.wantListening = false;
      this.isListening.set(false);
      return false;
    }

    void this.attachAudioAnalyser();
    return true;
  }

  stop(): void {
    this.wantListening = false;
    const rec = this.recognition;
    this.recognition = null;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // already stopped
      }
    }
    this.finishSession();
  }

  clearError(): void {
    this.errorMessage.set(null);
  }

  private finishSession(): void {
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
    if (wasListening && this.callbacks?.onStop) {
      this.callbacks.onStop(duration);
    }
    this.callbacks = null;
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
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
