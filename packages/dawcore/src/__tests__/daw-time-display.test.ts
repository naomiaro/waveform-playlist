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

  it('does not warn about a target that has a time', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.querySelector('daw-transport')!.append(document.createElement('daw-time-display'));
    await nextFrame();
    expect(warn).not.toHaveBeenCalled();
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
    expect(warn.mock.calls).toEqual([
      [expect.stringContaining('<daw-time-display> has no target. Check')],
    ]);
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

  describe('with a target that sends its time and has no currentTime', () => {
    async function mountMute() {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="mute"></div><daw-transport for="mute"><daw-time-display></daw-time-display></daw-transport>'
      );
      return {
        warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
        mute: document.getElementById('mute')!,
        transport: document.querySelector('daw-transport')!,
        display: document.querySelector('daw-time-display') as DawTimeDisplayElement,
      };
    }

    it('keeps a time that came before the first frame, and does not warn', async () => {
      const { warn, mute, display } = await mountMute();
      dispatchFrom(mute, 'daw-timeupdate', { time: 5 });
      await nextFrame();
      await display.updateComplete;
      expect(display.shadowRoot!.textContent).toBe('00:00:05.000');
      expect(warn).not.toHaveBeenCalled();
    });

    it('keeps its time when the transport moves in the page', async () => {
      const { mute, transport, display } = await mountMute();
      await nextFrame();
      dispatchFrom(mute, 'daw-timeupdate', { time: 5 });
      document.body.append(transport);
      await nextFrame();
      await display.updateComplete;
      expect(display.shadowRoot!.textContent).toBe('00:00:05.000');
    });

    it('drops it when the new target sends its format before the change is told', async () => {
      const { warn, mute, transport, display } = await mountMute();
      await nextFrame();
      warn.mockClear();
      dispatchFrom(mute, 'daw-timeupdate', { time: 5 });
      document.body.insertAdjacentHTML('beforeend', '<div id="other"></div>');
      const other = Object.assign(document.getElementById('other')!, { timeFormat: 'seconds' });
      transport.setAttribute('for', 'other');
      dispatchFrom(other, 'daw-time-format-change', { format: 'seconds' });
      await nextFrame();
      await display.updateComplete;
      expect(display.shadowRoot!.textContent).toBe('--:--:--');
    });

    it('drops it for another target that has none', async () => {
      const { mute, transport, display } = await mountMute();
      dispatchFrom(mute, 'daw-timeupdate', { time: 5 });
      document.body.insertAdjacentHTML('beforeend', '<div id="other"></div>');
      transport.setAttribute('for', 'other');
      await nextFrame();
      await display.updateComplete;
      expect(display.shadowRoot!.textContent).toBe('--:--:--');
    });
  });

  it.each([
    ['timed-target', { currentTime: 3 }, '00:00:03.000', 0],
    ['timeless-target', {}, '--:--:--', 1],
  ])('judges <%s> once it is defined', async (name, members, text, warnings) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.insertAdjacentHTML(
      'beforeend',
      `<${name} id="${name}-1"></${name}><daw-transport for="${name}-1"><daw-time-display></daw-time-display></daw-transport>`
    );
    const display = document.querySelector('daw-time-display') as DawTimeDisplayElement;
    await nextFrame();
    expect(warn).not.toHaveBeenCalled();
    customElements.define(
      name,
      class extends HTMLElement {
        constructor() {
          super();
          Object.assign(this, members);
        }
      }
    );
    await nextFrame();
    await display.updateComplete;
    expect(display.shadowRoot!.textContent).toBe(text);
    expect(warn).toHaveBeenCalledTimes(warnings);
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
