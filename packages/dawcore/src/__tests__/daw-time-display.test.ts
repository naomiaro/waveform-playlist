import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nextFrame } from './helpers/frames';
import { probeListeners } from './helpers/listener-probe';
import '../index';
import type { DawTimeDisplayElement } from '../elements/daw-time-display';

function dispatchFrom(target: HTMLElement, type: string, detail: unknown) {
  target.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
}

describe('daw-time-display', () => {
  let fakeEditor: HTMLElement;
  let display: DawTimeDisplayElement;

  beforeEach(async () => {
    fakeEditor = document.createElement('div');
    fakeEditor.id = 'fake-ed';
    Object.assign(fakeEditor, { currentTime: 12.5, timeFormat: 'hh:mm:ss.sss' });
    document.body.appendChild(fakeEditor);
    document.body.insertAdjacentHTML(
      'beforeend',
      '<daw-transport for="fake-ed"><daw-time-display></daw-time-display></daw-transport>'
    );
    display = document.querySelector('daw-time-display') as DawTimeDisplayElement;
    await nextFrame();
    await display.updateComplete;
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('is a named timer, which is not live (read when asked for, not every frame)', () => {
    const span = display.shadowRoot!.querySelector('span')!;
    expect(span.getAttribute('role')).toBe('timer');
    expect(span.getAttribute('aria-label')).toBe('Playback time');
    expect(span.hasAttribute('aria-live')).toBe(false);
  });

  it('renders the target currentTime in the target timeFormat initially', () => {
    expect(display.shadowRoot!.textContent).toContain('00:00:12.500');
  });

  it('updates on daw-timeupdate events from the target', async () => {
    dispatchFrom(fakeEditor, 'daw-timeupdate', { time: 65.25 });
    await display.updateComplete;
    expect(display.shadowRoot!.textContent).toContain('00:01:05.250');
  });

  it('ignores daw-timeupdate events from other elements', async () => {
    const other = document.createElement('div');
    document.body.appendChild(other);
    dispatchFrom(other, 'daw-timeupdate', { time: 99 });
    await display.updateComplete;
    expect(display.shadowRoot!.textContent).toContain('00:00:12.500');
  });

  it('re-formats on daw-time-format-change from the target', async () => {
    Object.assign(fakeEditor, { timeFormat: 'seconds' });
    dispatchFrom(fakeEditor, 'daw-time-format-change', { format: 'seconds' });
    await display.updateComplete;
    expect(display.shadowRoot!.textContent).toBe('12.500');
  });

  it('redraws for a time only when its text differs', async () => {
    Object.assign(fakeEditor, { timeFormat: 'hh:mm:ss' });
    dispatchFrom(fakeEditor, 'daw-time-format-change', { format: 'hh:mm:ss' });
    await display.updateComplete;
    const render = vi.spyOn(display, 'render');
    for (const time of [12.5, 12.6, 12.9]) {
      dispatchFrom(fakeEditor, 'daw-timeupdate', { time });
      await display.updateComplete;
    }
    expect(render).not.toHaveBeenCalled();
    dispatchFrom(fakeEditor, 'daw-timeupdate', { time: 13 });
    await display.updateComplete;
    expect(render).toHaveBeenCalledTimes(1);
    expect(display.shadowRoot!.textContent).toBe('00:00:13');
  });

  it('shows no time once its target has left the page, and does not warn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fakeEditor.remove();
    await nextFrame();
    await display.updateComplete;
    expect(display.shadowRoot!.textContent).toBe('--:--:--');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('daw-time-display without a target', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders a placeholder and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const display = document.createElement('daw-time-display') as DawTimeDisplayElement;
    document.body.appendChild(display);
    await nextFrame();
    await display.updateComplete;
    expect(display.shadowRoot!.textContent).toContain('--:--:--');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('re-syncs timeFormat from the target on late recovery', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.insertAdjacentHTML(
      'beforeend',
      '<daw-transport for="late-ed"><daw-time-display></daw-time-display></daw-transport>'
    );
    const display = document.querySelector('daw-time-display') as DawTimeDisplayElement;
    await nextFrame();
    await display.updateComplete;
    expect(display.shadowRoot!.textContent).toContain('--:--:--');

    const late = document.createElement('div');
    late.id = 'late-ed';
    Object.assign(late, { currentTime: 3.5, timeFormat: 'seconds' });
    document.body.appendChild(late);
    dispatchFrom(late, 'daw-timeupdate', { time: 3.5 });
    await display.updateComplete;
    expect(display.shadowRoot!.textContent).toContain('3.500');
    expect(display.shadowRoot!.textContent).not.toContain('00:00:03.500');
  });

  it('says that its target has no time, and shows the first one it hears of', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="mute"></div><daw-transport for="mute"><daw-time-display></daw-time-display></daw-transport>'
    );
    const display = document.querySelector('daw-time-display') as DawTimeDisplayElement;
    await nextFrame();
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('its transport target has no currentTime'),
    ]);
    dispatchFrom(document.getElementById('mute')!, 'daw-timeupdate', { time: 1 });
    await display.updateComplete;
    expect(display.shadowRoot!.textContent).toBe('00:00:01.000');
  });

  it('does not warn when removed before the deferred initial sync', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const display = document.createElement('daw-time-display') as DawTimeDisplayElement;
    document.body.appendChild(display);
    display.remove();
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('<daw-time-display>: listeners of a connection (D8, #848)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('its listeners go when it disconnects and come back on a reconnect', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('daw-time-display');
    const onDocument = probeListeners(document);
    document.body.appendChild(el);
    expect(onDocument.live()).toBe(2);
    el.remove();
    expect(onDocument.live()).toBe(0);
    document.body.appendChild(el);
    expect(onDocument.live()).toBe(2);
    el.remove();
    expect(onDocument.live()).toBe(0);
  });
});
