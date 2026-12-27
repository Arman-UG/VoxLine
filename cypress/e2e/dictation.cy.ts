interface MockAlternative {
  transcript: string;
  confidence: number;
}

interface MockResult {
  isFinal: boolean;
  length: number;
  [index: number]: MockAlternative;
}

class StubSpeechRecognition {
  continuous = false;
  interimResults = false;
  lang = 'en-US';
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onresult: ((event: { resultIndex: number; results: { length: number; [i: number]: MockResult } }) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;

  startCount = 0;
  stopCount = 0;

  constructor() {
    const win = window as unknown as { __voxStubRecs?: StubSpeechRecognition[] };
    win.__voxStubRecs = win.__voxStubRecs ?? [];
    win.__voxStubRecs.push(this);
  }

  start(): void {
    this.startCount += 1;
    window.setTimeout(() => {
      this.onstart?.();
    }, 10);
  }

  stop(): void {
    this.stopCount += 1;
    window.setTimeout(() => {
      this.onend?.();
    }, 40);
  }

  abort(): void {
    // no-op for stub
  }

  emitFinal(transcript: string): void {
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal: true,
          length: 1,
          0: { transcript, confidence: 0.94 },
        },
      },
    });
  }

  emitInterim(transcript: string): void {
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal: false,
          length: 1,
          0: { transcript, confidence: 0.78 },
        },
      },
    });
  }

  emitEmptyInterim(): void {
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal: false,
          length: 1,
          0: { transcript: '', confidence: 0 },
        },
      },
    });
  }

  triggerPauseRestart(): void {
    this.onend?.();
  }
}

function installSpeechStub(win: Cypress.AUTWindow): void {
  const w = win as unknown as {
    SpeechRecognition?: typeof StubSpeechRecognition;
    webkitSpeechRecognition?: typeof StubSpeechRecognition;
    __voxStubRecs?: StubSpeechRecognition[];
  };
  w.__voxStubRecs = [];
  w.SpeechRecognition = StubSpeechRecognition;
  w.webkitSpeechRecognition = StubSpeechRecognition;
}

function latestRec(win: Cypress.AUTWindow): StubSpeechRecognition {
  const w = win as unknown as { __voxStubRecs?: StubSpeechRecognition[] };
  const list = w.__voxStubRecs ?? [];
  expect(list.length, 'at least one SpeechRecognition instance created').to.be.greaterThan(0);
  return list[list.length - 1];
}

function visitStudio(opts?: { standalone?: boolean }): void {
  const url = opts?.standalone ? '/' : '/?autostart=1';
  cy.visit(url, {
    onBeforeLoad(win) {
      installSpeechStub(win);
      if (opts?.standalone) {
        const origMatchMedia = win.matchMedia.bind(win);
        cy.stub(win, 'matchMedia').callsFake((query: string) => {
          if (query === '(display-mode: standalone)') {
            return {
              matches: true,
              media: query,
              onchange: null,
              addListener: () => undefined,
              removeListener: () => undefined,
              addEventListener: () => undefined,
              removeEventListener: () => undefined,
              dispatchEvent: () => false,
            } as MediaQueryList;
          }
          return origMatchMedia(query);
        });
      }
    },
  });
}

describe('VoxLine dictation end-to-end', () => {
  it('joins question segments across a pause and ends with a question mark', () => {
    visitStudio();
    cy.get('button[aria-label="Start dictation"]').first().click();

    cy.window().then((win) => {
      const rec = latestRec(win);
      rec.emitFinal('does it mean the people are');
      rec.triggerPauseRestart();
      rec.emitFinal('so crazy');
    });

    cy.get('button[aria-label="Stop dictation"]').first().click();
    cy.get('[data-testid="cleaned-output"]').should(
      'contain.text',
      'Does it mean the people are so crazy?'
    );
  });

  it('joins multi-segment statements cleanly without adding premature periods', () => {
    visitStudio();
    cy.get('button[aria-label="Start dictation"]').first().click();

    cy.window().then((win) => {
      const rec = latestRec(win);
      rec.emitFinal('we tested the login page');
      rec.emitFinal('and it failed');
    });

    cy.get('button[aria-label="Stop dictation"]').first().click();
    cy.get('[data-testid="cleaned-output"]').should(
      'contain.text',
      'We tested the login page and it failed.'
    );
  });

  it('removes filler words and repeated stutters cleanly', () => {
    visitStudio();
    cy.get('button[aria-label="Start dictation"]').first().click();

    cy.window().then((win) => {
      latestRec(win).emitFinal('um the the build is green');
    });

    cy.get('button[aria-label="Stop dictation"]').first().click();
    cy.get('[data-testid="cleaned-output"]').should('contain.text', 'The build is green.');
  });

  it('keeps negated commands as statements ending with a period', () => {
    visitStudio();
    cy.get('button[aria-label="Start dictation"]').first().click();

    cy.window().then((win) => {
      latestRec(win).emitFinal('do not delete the file');
    });

    cy.get('button[aria-label="Stop dictation"]').first().click();
    cy.get('[data-testid="cleaned-output"]').should('contain.text', 'Do not delete the file.');
  });

  it('preserves pending interim text when Stop is pressed or after an empty interim tick', () => {
    visitStudio();
    cy.get('button[aria-label="Start dictation"]').first().click();

    cy.window().then((win) => {
      const rec = latestRec(win);
      rec.emitInterim('how do we say that the people are');
      rec.emitEmptyInterim();
    });

    cy.get('button[aria-label="Stop dictation"]').first().click();
    cy.get('[data-testid="cleaned-output"]').should(
      'contain.text',
      'How do we say that the people are?'
    );
  });

  it('shows Copied! only when the clipboard write succeeds', () => {
    let shouldSucceed = false;
    let fakePipWin: Window | null = null;

    cy.visit('/?autostart=1', {
      onBeforeLoad(win) {
        installSpeechStub(win);

        // Stub main clipboard and execCommand
        Object.defineProperty(win.navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async () => {
              if (!shouldSucceed) throw new Error('Clipboard denied');
            },
          },
        });
        win.document.execCommand = () => shouldSucceed;

        // Stub Document PiP so we can inspect the exact floating widget header
        const doc = win.document.implementation.createHTMLDocument('VoxLine');
        doc.execCommand = () => shouldSucceed;
        fakePipWin = {
          closed: false,
          document: doc,
          navigator: {
            clipboard: {
              writeText: async () => {
                if (!shouldSucceed) throw new Error('PiP clipboard denied');
              },
            },
          },
          addEventListener: () => undefined,
          focus: () => undefined,
          close: () => undefined,
        } as unknown as Window;

        Object.defineProperty(win, 'documentPictureInPicture', {
          configurable: true,
          value: {
            requestWindow: async () => fakePipWin,
          },
        });
      },
    });

    // Click Float & Listen (one button opens PiP and starts listening)
    cy.get('[data-testid="float-and-listen-btn"]').click();
    cy.window().then((win) => {
      latestRec(win).emitFinal('the build is green');
    });
    cy.get('button[aria-label="Stop dictation"]').first().click();

    // Wait for stop flush + failed clipboard attempt
    cy.wait(150).then(() => {
      const label = fakePipWin?.document.querySelector('.status span:last-child')?.textContent;
      expect(label).to.not.equal('Copied!');
    });

    // Now fail manual copy inside PiP too
    cy.then(() => {
      const copyBtn = fakePipWin?.document.querySelector(
        'button[aria-label="Copy cleaned text"]'
      ) as HTMLButtonElement | null;
      expect(copyBtn).to.not.be.null;
      copyBtn?.click();
    });
    cy.wait(120).then(() => {
      const label = fakePipWin?.document.querySelector('.status span:last-child')?.textContent;
      expect(label).to.not.equal('Copied!');
    });
    cy.get('[role="status"]').should('contain.text', 'Press Ctrl+C to copy your text');

    // Now allow clipboard write and verify Copied! appears
    cy.then(() => {
      shouldSucceed = true;
      const copyBtn = fakePipWin?.document.querySelector(
        'button[aria-label="Copy cleaned text"]'
      ) as HTMLButtonElement | null;
      copyBtn?.click();
    });
    cy.wait(120).then(() => {
      const label = fakePipWin?.document.querySelector('.status span:last-child')?.textContent;
      expect(label).to.equal('Copied!');
    });
  });

  it('opens directly in studio when launched as standalone PWA and states vendor audio honestly on landing page', () => {
    visitStudio({ standalone: true });
    cy.contains('h1', 'Dictation studio').should('be.visible');

    cy.visit('/');
    cy.contains('send live audio to its vendor').should('be.visible');
  });
});
