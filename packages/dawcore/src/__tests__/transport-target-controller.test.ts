import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { LitElement, html } from 'lit';
import { nextFrame } from './helpers/frames';
import { unavailable } from './helpers/unavailable';
import '../index';
import {
  TransportTargetController,
  type TransportTargetCause,
} from '../controllers/transport-target-controller';
import type { DawTransportElement } from '../elements/daw-transport';

type Told = [string | null, TransportTargetCause];

/** An input, as the controls that are no buttons will be: it draws the target's `bpm`. */
class TargetProbe extends LitElement {
  readonly told: Told[] = [];
  readonly link = new TransportTargetController(this, {
    requires: ['setBpm'],
    on: { 'daw-zoom-probe': () => this.requestUpdate() } as never,
    onTarget: (target, cause) => this.told.push([target?.id ?? null, cause]),
  });

  render() {
    const target = this.link.target as { bpm?: number } | null;
    return html`<input .value=${String(target?.bpm ?? '')} ?disabled=${!this.link.supported} />`;
  }
}

function addTarget(id: string, bpm: number, able = true): HTMLElement & { bpm: number } {
  const target = Object.assign(document.createElement('div'), { id, bpm });
  if (able) Object.assign(target, { setBpm: () => {} });
  document.body.append(target);
  return target;
}

function addProbe(target: string): { transport: DawTransportElement; probe: TargetProbe } {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<daw-transport for="${target}"><target-probe></target-probe></daw-transport>`
  );
  const transport = document.body.lastElementChild as DawTransportElement;
  return { transport, probe: transport.firstElementChild as TargetProbe };
}

async function settle(probe: LitElement): Promise<void> {
  await nextFrame();
  await probe.updateComplete;
}

const input = (probe: TargetProbe) => probe.shadowRoot!.querySelector('input')!;

beforeAll(() => {
  customElements.define('target-probe', TargetProbe);
});

const { whenDefined } = customElements;

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  customElements.whenDefined = whenDefined;
});

describe('TransportTargetController: which element is the target', () => {
  it('draws a target that comes after the control, without a pointer or the focus', async () => {
    const { probe } = addProbe('ed');
    await settle(probe);
    expect(input(probe).value).toBe('');

    addTarget('ed', 120);
    await settle(probe);
    expect(input(probe).value).toBe('120');
    expect(probe.told).toEqual([
      [null, 'connect'],
      ['ed', 'change'],
    ]);
  });

  it('follows a new `for`, set as a property or an attribute', async () => {
    addTarget('a', 100);
    addTarget('b', 140);
    const { transport, probe } = addProbe('a');
    await settle(probe);
    transport.for = 'b';
    await settle(probe);
    expect(input(probe).value).toBe('140');
    transport.setAttribute('for', 'a');
    await settle(probe);
    expect(input(probe).value).toBe('100');
  });

  it('follows an id that moves to another element, and a target that leaves', async () => {
    const first = addTarget('ed', 100);
    const { probe } = addProbe('ed');
    await settle(probe);
    first.id = 'old';
    const second = addTarget('ed', 90);
    await settle(probe);
    expect(input(probe).value).toBe('90');
    second.remove();
    await settle(probe);
    expect(input(probe).value).toBe('');
    expect(probe.told[probe.told.length - 1]).toEqual([null, 'change']);
  });

  it('is not told of changes elsewhere in the page, nor of a target put back in one task', async () => {
    const target = addTarget('ed', 100);
    const { probe } = addProbe('ed');
    await settle(probe);
    expect(probe.told).toEqual([['ed', 'connect']]);
    probe.told.length = 0;
    addTarget('other', 1);
    target.remove();
    document.body.append(target);
    await settle(probe);
    expect(probe.told).toEqual([]);
  });

  it('judges a custom element once it is defined', async () => {
    document.body.insertAdjacentHTML('beforeend', '<late-target id="late"></late-target>');
    const { probe } = addProbe('late');
    await settle(probe);
    expect(input(probe).disabled).toBe(false);
    customElements.define('late-target', class extends HTMLElement {});
    await settle(probe);
    expect(input(probe).disabled).toBe(true);
  });

  it('a target that is defined is not told of again', async () => {
    const { probe } = addProbe('defined');
    await settle(probe);
    probe.told.length = 0;
    document.body.insertAdjacentHTML('beforeend', '<daw-player id="defined"></daw-player>');
    await settle(probe);
    expect(probe.told).toEqual([['defined', 'change']]);
  });

  it('judges a custom element that comes later, once it is defined', async () => {
    const { probe } = addProbe('later');
    await settle(probe);
    document.body.insertAdjacentHTML('beforeend', '<later-target id="later"></later-target>');
    await settle(probe);
    expect(input(probe).disabled).toBe(false);
    customElements.define('later-target', class extends HTMLElement {});
    await settle(probe);
    expect(input(probe).disabled).toBe(true);
  });

  it('a target whose name can never be defined is no error', async () => {
    const refusal = Promise.reject(new SyntaxError('not a valid custom element name'));
    const then = vi.spyOn(refusal, 'then');
    // Not a spy: one calls `then` on the promise it returns.
    customElements.whenDefined = () => refusal;
    document.body.insertAdjacentHTML('beforeend', '<font-face id="face"></font-face>');
    const { probe } = addProbe('face');
    await settle(probe);
    expect(then).toHaveBeenCalledTimes(1);
    await expect(then.mock.results[0].value).resolves.toBeUndefined();
  });

  it('a control that throws is reported, and the others still follow', async () => {
    const report = vi.fn();
    vi.stubGlobal('reportError', report);
    const { transport, probe } = addProbe('ed');
    const broken = new TargetProbe();
    transport.prepend(broken);
    await settle(probe);
    const error = new Error('broken');
    vi.spyOn(broken.told, 'push').mockImplementation(() => {
      throw error;
    });
    transport.append(probe);
    await settle(probe);
    addTarget('ed', 120);
    await settle(probe);
    expect(report.mock.calls).toEqual([[error]]);
    expect(input(probe).value).toBe('120');
  });

  it('a control moved to another transport follows that one only', async () => {
    addTarget('a', 100);
    const b = addTarget('b', 140);
    const { transport: old, probe } = addProbe('a');
    const { transport } = addProbe('b');
    await settle(probe);
    transport.append(probe);
    await settle(probe);
    expect(input(probe).value).toBe('140');
    probe.told.length = 0;
    old.for = 'none';
    await settle(probe);
    expect(probe.told).toEqual([]);
    b.remove();
    await settle(probe);
    expect(probe.told).toEqual([[null, 'change']]);
  });

  it('a control taken out before its first frame is not told of a target', async () => {
    addTarget('ed', 100);
    const { probe } = addProbe('ed');
    probe.remove();
    await nextFrame();
    expect(probe.told).toEqual([]);
  });

  it('the built-in controls draw a late target too', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<daw-transport for="late-ed"><daw-stop-button></daw-stop-button>' +
        '<daw-record-button></daw-record-button><daw-time-display></daw-time-display></daw-transport>'
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [stop, record, display] = [
      'daw-stop-button',
      'daw-record-button',
      'daw-time-display',
    ].map((name) => document.querySelector(name) as LitElement);
    await settle(stop);
    document.body.append(
      Object.assign(document.createElement('div'), {
        id: 'late-ed',
        isPlaying: true,
        currentTime: 2,
        timeFormat: 'seconds',
      })
    );
    await settle(stop);
    expect(unavailable(stop.shadowRoot!.querySelector('button')!)).toBe(false);
    expect(unavailable(record.shadowRoot!.querySelector('button')!)).toBe(true);
    expect(display.shadowRoot!.textContent).toBe('2.000');
  });
});

describe('TransportTargetController: a press that can do nothing', () => {
  const press = (el: Element, type: string, init: KeyboardEventInit = {}) =>
    el.dispatchEvent(
      type === 'keydown'
        ? new KeyboardEvent(type, { bubbles: true, ...init })
        : new Event(type, { bubbles: true })
    );

  it.each(['daw-play-pause-button', 'daw-stop-button', 'daw-record-button', 'daw-time-format'])(
    '<%s> says once that there is no target, whatever the press',
    async (name) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      document.body.insertAdjacentHTML(
        'beforeend',
        `<daw-transport for="nope"><${name}></${name}></daw-transport>`
      );
      const el = document.querySelector(name) as LitElement;
      await settle(el);
      expect(warn).not.toHaveBeenCalled();
      press(el, 'keydown', { key: 'Tab' });
      expect(warn).not.toHaveBeenCalled();
      press(el, 'pointerdown');
      press(el, 'keydown', { key: 'Enter' });
      el.shadowRoot!.querySelector<HTMLElement>('button, select')!.click();
      expect(warn.mock.calls).toEqual([
        [
          `[dawcore] <${name}> has no target. Check <daw-transport for="..."> references a valid element id. An element that comes later is found.`,
        ],
      ]);
    }
  );

  it.each([' ', 'Enter'])('the key "%s" is a press', async (key) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { probe } = addProbe('nope');
    await settle(probe);
    press(probe, 'keydown', { key });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a pick with no press before it (an arrow key) says so as well', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.insertAdjacentHTML('beforeend', '<daw-time-format></daw-time-format>');
    const el = document.querySelector('daw-time-format') as LitElement;
    await settle(el);
    const select = el.shadowRoot!.querySelector('select')!;
    select.value = 'seconds';
    select.dispatchEvent(new Event('change'));
    await el.updateComplete;
    expect(warn).toHaveBeenCalledTimes(1);
    expect(select.value).toBe('hh:mm:ss.sss');
  });

  it('names the missing methods once, and says nothing when the target can', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const target = addTarget('ed', 100, false);
    const { probe } = addProbe('ed');
    await settle(probe);
    expect(input(probe).disabled).toBe(true);
    press(probe, 'pointerdown');
    press(probe, 'pointerdown');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('does not implement setBpm');
    Object.assign(target, { setBpm: () => {} });
    // A duck-typed target changes without an event: the pointer reads it again.
    press(probe, 'pointerenter');
    await probe.updateComplete;
    expect(input(probe).disabled).toBe(false);
  });
});

describe('TransportTargetController: events of the target', () => {
  it('hears the events of its own target only, and none while out of the page', async () => {
    const target = addTarget('ed', 100);
    const other = addTarget('other', 1);
    const { transport, probe } = addProbe('ed');
    await settle(probe);
    const announce = async (from: HTMLElement) => {
      from.dispatchEvent(new CustomEvent('daw-zoom-probe', { bubbles: true }));
      await probe.updateComplete;
    };
    target.bpm = 101;
    await announce(other);
    expect(input(probe).value).toBe('100');
    await announce(target);
    expect(input(probe).value).toBe('101');

    probe.remove();
    target.bpm = 102;
    await announce(target);
    expect(input(probe).value).toBe('101');
    transport.append(probe);
    await settle(probe);
    expect(input(probe).value).toBe('102');
  });
});
