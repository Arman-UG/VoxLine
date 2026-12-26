import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

@Injectable({ providedIn: 'root' })
export class AppInstall {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private deferredPrompt: BeforeInstallPromptEvent | null = null;

  readonly isInstallable = signal<boolean>(false);
  readonly isInstalled = signal<boolean>(false);
  readonly isSafariOrIos = signal<boolean>(false);
  readonly showGuide = signal<boolean>(false);

  constructor() {
    if (!this.isBrowser) return;

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    this.isInstalled.set(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    this.isSafariOrIos.set(
      /iphone|ipad|ipod/.test(ua) || (ua.includes('safari') && !ua.includes('chrome') && !ua.includes('edg'))
    );

    window.addEventListener('beforeinstallprompt', (e: Event) => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      this.isInstallable.set(true);
    });

    window.addEventListener('appinstalled', () => {
      this.isInstalled.set(true);
      this.isInstallable.set(false);
      this.deferredPrompt = null;
      this.showGuide.set(false);
    });
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'guide'> {
    if (!this.deferredPrompt) {
      this.showGuide.set(true);
      return 'guide';
    }
    try {
      await this.deferredPrompt.prompt();
      const { outcome } = await this.deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        this.isInstalled.set(true);
        this.isInstallable.set(false);
        this.deferredPrompt = null;
      }
      return outcome;
    } catch {
      this.showGuide.set(true);
      return 'guide';
    }
  }

  closeGuide(): void {
    this.showGuide.set(false);
  }
}
