import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  TOGGLE_FOCUS_RING_OFFSET,
} from '@waveform-playlist/core';
import { installCustomStates, unavailable } from './helpers/unavailable';

let customStates: ReturnType<typeof installCustomStates>;

beforeAll(async () => {
  customStates = installCustomStates();
  await import('../elements/daw-record-button');
  await import('../elements/daw-transport');
});
afterAll(() => {
  customStates.restore();
});

describe('DawRecordButtonElement', () => {
  afterEach(() => {
    // Failed assertions skip trailing in-test cleanup — reset here so a
    // failure can't leak orphan elements into the next describe.
    document.body.innerHTML = '';
  });

  it('is registered as a custom element', () => {
    expect(customElements.get('daw-record-button')).toBeDefined();
  });

  it('renders a button with Record slot', async () => {
    const el = document.createElement('daw-record-button') as any;
    document.body.appendChild(el);
    await new Promise((r) => setTimeout(r, 10));
    const button = el.shadowRoot?.querySelector('button');
    expect(button).toBeTruthy();
    document.body.removeChild(el);
  });

  it('stays enabled while the target is missing (click-time resolution warns instead of latching disabled)', async () => {
    const el = document.createElement('daw-record-button') as any;
    document.body.appendChild(el);
    // Wait for connectedCallback rAF + Lit update
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    await el.updateComplete;

    const button = el.shadowRoot?.querySelector('button');
    expect(unavailable(button)).toBe(false);
    document.body.removeChild(el);
  });
});

describe('daw-record-button capability detection (#474 foundation)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  /** Wait one real animation frame (button defers target work via rAF). */
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));

  function mount(targetSetup: (el: HTMLElement) => void) {
    const fake = document.createElement('div');
    fake.id = 'fake-target';
    targetSetup(fake);
    document.body.appendChild(fake);
    document.body.insertAdjacentHTML(
      'beforeend',
      '<daw-transport for="fake-target"><daw-record-button></daw-record-button></daw-transport>'
    );
    return document.querySelector('daw-record-button')! as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
  }

  it('renders enabled against a target implementing startRecording/stopRecording', async () => {
    const button = mount((el) => {
      Object.assign(el, { startRecording: () => {}, stopRecording: () => {} });
    });
    await nextFrame();
    await button.updateComplete;
    const inner = button.shadowRoot!.querySelector('button')!;
    expect(unavailable(inner)).toBe(false);
  });

  it('renders disabled against a target lacking the methods', async () => {
    const button = mount(() => {});
    await nextFrame();
    await button.updateComplete;
    const inner = button.shadowRoot!.querySelector('button')!;
    expect(unavailable(inner)).toBe(true);
  });

  it('against a target lacking the methods, a click starts nothing, warns, and reaches no parent (#726)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const button = mount(() => {});
    await nextFrame();
    await button.updateComplete;
    const parentClicks = vi.fn();
    document.querySelector('daw-transport')!.addEventListener('click', parentClicks);
    button.shadowRoot!.querySelector('button')!.click();
    expect(parentClicks).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('Space and Enter on it warn too: they make no click there', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const button = mount(() => {});
    await nextFrame();
    await button.updateComplete;
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      button.shadowRoot!.querySelector('button')!.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(press('Tab')).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    expect(press(' ')).toBe(true);
    expect(press('Enter')).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  describe('a press that began while it was unavailable', () => {
    /** A target that says with no event when it can record: only a redraw reads it. */
    async function silent() {
      const target = { canPlay: false, startRecording: vi.fn(), stopRecording: () => {} };
      let element!: HTMLElement;
      const button = mount((el) => (element = Object.assign(el, target)));
      const set = (canPlay: boolean) => Object.assign(element, { canPlay });
      set(true);
      await nextFrame();
      await button.updateComplete;
      const heard = vi.fn();
      // The page's own, before every bubbling listener.
      button.addEventListener('click', heard, { capture: true });
      const inner = button.shadowRoot!.querySelector('button')!;
      const send = (event: Event) => inner.dispatchEvent(event);
      const init = { bubbles: true, composed: true, cancelable: true };
      return {
        set,
        heard,
        startRecording: target.startRecording,
        pointer: (type: string) => {
          const id = { pointerId: 1, pointerType: 'mouse' };
          send(Object.assign(new Event(type, init), id));
        },
        click: () => send(new MouseEvent('click', { ...init, detail: 1 })),
        key: (repeat: boolean) => send(new KeyboardEvent('keydown', { ...init, key: ' ', repeat })),
      };
    }

    it('of a pointer: neither the button nor a capture listener of the page hears its click', async () => {
      const s = await silent();
      s.set(false);
      s.pointer('pointerdown');
      s.set(true);
      s.pointer('pointerup');
      s.click();
      expect(s.heard).not.toHaveBeenCalled();
      expect(s.startRecording).not.toHaveBeenCalled();
      s.pointer('pointerdown');
      s.pointer('pointerup');
      s.click();
      expect(s.heard).toHaveBeenCalledTimes(1);
      expect(s.startRecording).toHaveBeenCalledTimes(1);
    });

    it('of Space', async () => {
      const s = await silent();
      s.set(false);
      expect(s.key(false)).toBe(false);
      s.set(true);
      expect(s.key(true)).toBe(false);
      expect(s.key(false)).toBe(true);
    });
  });

  it('warns once on first pointer interaction with an unsupported control', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const button = mount(() => {});
    await nextFrame();
    await button.updateComplete;
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('startRecording');
  });

  it('enables once a late target appears', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<daw-transport for="late-target"><daw-record-button></daw-record-button></daw-transport>'
    );
    const button = document.querySelector('daw-record-button')! as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    await nextFrame();
    await button.updateComplete;
    const inner = button.shadowRoot!.querySelector('button')!;
    // Benefit of the doubt: no latching disabled while the target is missing.
    expect(unavailable(inner)).toBe(false);

    const startRecording = vi.fn();
    const late = document.createElement('div');
    late.id = 'late-target';
    Object.assign(late, { startRecording, stopRecording: vi.fn() });
    document.body.appendChild(late);

    button.dispatchEvent(new Event('pointerenter', { bubbles: true }));
    await button.updateComplete;
    expect(unavailable(inner)).toBe(false);
    inner.click();
    expect(startRecording).toHaveBeenCalled();
  });

  it('reflects recording state from a late-appearing target (#573)', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<daw-transport for="late-state-target"><daw-record-button></daw-record-button></daw-transport>'
    );
    const button = document.querySelector('daw-record-button')! as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    // The connectedCallback rAF runs with no target resolvable
    await nextFrame();
    await button.updateComplete;

    const startRecording = vi.fn();
    const late = document.createElement('div');
    late.id = 'late-state-target';
    Object.assign(late, { startRecording, stopRecording: vi.fn() });
    document.body.appendChild(late);

    // Hover re-render — the state listeners must (re)attach here, not only
    // in the one-shot connectedCallback rAF
    button.dispatchEvent(new Event('pointerenter', { bubbles: true }));
    await button.updateComplete;

    const inner = button.shadowRoot!.querySelector('button')!;
    inner.click();
    expect(startRecording).toHaveBeenCalled();

    late.dispatchEvent(new CustomEvent('daw-recording-start', { detail: {} }));
    await button.updateComplete;
    expect(inner.getAttribute('aria-pressed')).toBe('true');

    late.dispatchEvent(new CustomEvent('daw-recording-error', { detail: {} }));
    await button.updateComplete;
    expect(inner.getAttribute('aria-pressed')).toBe('false');
  });

  it('warns once on pointer interaction when the transport target is missing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.insertAdjacentHTML(
      'beforeend',
      '<daw-transport for="does-not-exist"><daw-record-button></daw-record-button></daw-transport>'
    );
    const button = document.querySelector('daw-record-button')! as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    await button.updateComplete;
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('no target');
  });
});

/**
 * #481: a take was shown by colour alone and told to no assistive technology.
 * The button is a toggle (`aria-pressed`, its name stays) and is filled while
 * a take runs, as Mute and Solo are, in forced colours too.
 */
describe('daw-record-button shows a take (#481)', () => {
  const sheet = () =>
    (
      customElements.get('daw-record-button') as unknown as { elementStyles: { cssText: string }[] }
    ).elementStyles
      .map((s) => s.cssText)
      .join('\n')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, ' ');

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is pressed during a take, and its name does not change', async () => {
    const target = document.createElement('div');
    target.id = 'take-target';
    Object.assign(target, { startRecording: () => {}, stopRecording: () => {} });
    document.body.appendChild(target);
    document.body.insertAdjacentHTML(
      'beforeend',
      '<daw-transport for="take-target"><daw-record-button></daw-record-button></daw-transport>'
    );
    const el = document.querySelector('daw-record-button') as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    await el.updateComplete;
    const button = el.shadowRoot!.querySelector('button')!;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    for (const [event, pressed] of [
      ['daw-recording-start', 'true'],
      ['daw-recording-complete', 'false'],
      ['daw-recording-start', 'true'],
      ['daw-recording-error', 'false'],
    ]) {
      target.dispatchEvent(new CustomEvent(event));
      await el.updateComplete;
      expect(button.getAttribute('aria-pressed'), event).toBe(pressed);
      expect(button.textContent!.trim()).toBe('Record');
      expect(button.hasAttribute('aria-label')).toBe(false);
    }
  });

  it('is filled during a take, its word in the pressed text colour', () => {
    expect(sheet()).toContain(
      "button[aria-pressed='true'] { background: var(--daw-controls-record-color, var(--daw-controls-mute-color, #d08070)); " +
        'border-color: var(--daw-controls-record-color, var(--daw-controls-mute-color, #d08070)); ' +
        'color: var(--daw-controls-pressed-text, #1a1a2e); }'
    );
    expect(sheet()).toContain(
      `button[aria-pressed]:focus-visible { outline-offset: ${TOGGLE_FOCUS_RING_OFFSET}px; }`
    );
  });

  it("is filled in forced colours, in core's pressed colours, slotted content included", () => {
    const { pressedFill, pressedText, focusRing } = FORCED_SYSTEM_COLORS;
    const forced = sheet().slice(sheet().lastIndexOf(`@media ${FORCED_COLORS_QUERY}`));
    expect(forced).toContain(
      `button[aria-pressed='true'] { forced-color-adjust: none !important; ` +
        `background: ${pressedFill} !important; border-color: ${pressedFill} !important; ` +
        `color: ${pressedText} !important; }`
    );
    expect(forced).toContain(`button[aria-pressed='true'] ::slotted(*) { color: ${pressedText}; }`);
    expect(forced).toContain(
      `button[aria-pressed='true']:focus-visible { outline: 2px solid ${focusRing} !important; outline-offset: 1px !important; }`
    );
  });
});
