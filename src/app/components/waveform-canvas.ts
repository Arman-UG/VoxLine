import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  PLATFORM_ID,
  afterNextRender,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { SpeechEngine } from '../core/speech';

@Component({
  selector: 'app-waveform-canvas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <canvas
      #canvasEl
      class="block h-12 w-full"
      [attr.data-recording]="active() ? 'true' : 'false'"
      data-testid="waveform-canvas"
      aria-label="Live microphone waveform visualizer"
    ></canvas>
  `,
})
export class WaveformCanvas implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly speech = inject(SpeechEngine);
  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('canvasEl');

  readonly active = input<boolean>(false);

  private rafId: number | null = null;
  private smoothedBars: number[] = Array.from({ length: 40 }, () => 0.08);
  private phase = 0;

  constructor() {
    afterNextRender(() => {
      if (this.isBrowser) {
        this.startLoop();
      }
    });
  }

  ngOnDestroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private startLoop(): void {
    const draw = () => {
      this.renderFrame();
      this.rafId = requestAnimationFrame(draw);
    };
    this.rafId = requestAnimationFrame(draw);
  }

  private renderFrame(): void {
    const el = this.canvasRef()?.nativeElement;
    if (!el) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = el.clientWidth || 320;
    const height = el.clientHeight || 48;

    if (el.width !== Math.round(width * dpr) || el.height !== Math.round(height * dpr)) {
      el.width = Math.round(width * dpr);
      el.height = Math.round(height * dpr);
    }

    const ctx = el.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const barCount = this.smoothedBars.length;
    const gap = 4;
    const totalGap = gap * (barCount - 1);
    const barWidth = Math.max(2, (width - totalGap) / barCount);
    const midY = height / 2;

    const isRec = this.active();
    const liveLevels = isRec ? this.speech.getWaveformLevels(barCount) : null;
    this.phase += isRec ? 0.14 : 0.03;

    for (let i = 0; i < barCount; i++) {
      let target: number;
      if (isRec && liveLevels) {
        const audioLevel = liveLevels[i] ?? 0;
        const gentleMotion = 0.12 + 0.08 * Math.abs(Math.sin(this.phase + i * 0.42));
        target = Math.max(gentleMotion, audioLevel);
      } else {
        // Subtle calm studio resting contour
        const centerBias = 1 - Math.abs((i - (barCount - 1) / 2) / ((barCount - 1) / 2));
        target = 0.07 + centerBias * 0.05;
      }

      const current = this.smoothedBars[i];
      const next = current + (target - current) * (isRec ? 0.34 : 0.12);
      this.smoothedBars[i] = next;

      const barHeight = Math.max(3, next * (height - 8));
      const x = i * (barWidth + gap);
      const y = midY - barHeight / 2;

      ctx.fillStyle = isRec ? (next > 0.3 ? '#dc2626' : '#f87171') : '#d1d5db';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, barWidth, barHeight, 999);
      } else {
        ctx.rect(x, y, barWidth, barHeight);
      }
      ctx.fill();
    }
  }
}
