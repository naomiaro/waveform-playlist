import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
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
    expect(inner.hasAttribute('data-recording')).toBe(true);

    late.dispatchEvent(new CustomEvent('daw-recording-error', { detail: {} }));
    await button.updateComplete;
    expect(inner.hasAttribute('data-recording')).toBe(false);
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
