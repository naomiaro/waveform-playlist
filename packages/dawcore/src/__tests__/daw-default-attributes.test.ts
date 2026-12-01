import { describe, it, expect, afterEach, vi } from 'vitest';
import '../index';

// #976: the markup is the page's declaration. An element writes no attribute
// of its own on connect: not its defaults, not over a page's invalid text,
// not a style. Removing an attribute goes back to the default.

const tick = () => new Promise((r) => setTimeout(r, 0));

async function connect<T extends HTMLElement>(markup: string): Promise<T> {
  const holder = document.createElement('div');
  holder.innerHTML = markup;
  document.body.append(holder);
  const el = holder.firstElementChild as T & { updateComplete: Promise<unknown> };
  await el.updateComplete;
  await tick();
  return el;
}

function attributesOf(el: Element): Record<string, string | null> {
  return Object.fromEntries(el.getAttributeNames().map((n) => [n, el.getAttribute(n)]));
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('an element connected with no attributes writes none (#976)', () => {
  it.each([
    'daw-annotation-track',
    'daw-annotation',
    'daw-annotation-list',
    'daw-track',
    'daw-editor',
  ])('<%s>', async (tag) => {
    const el = await connect(`<${tag}></${tag}>`);
    expect(attributesOf(el)).toEqual({});
  });
});

describe("a refused value keeps the page's text (#976)", () => {
  it('<daw-annotation start="abc">', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = await connect<HTMLElement & { start: number }>(
      '<daw-annotation start="abc" end="2"></daw-annotation>'
    );
    expect(el.start).toBe(0);
    expect(el.getAttribute('start')).toBe('abc');
  });

  it.each(['start-tick', 'end-tick'])('<daw-annotation %s="abc">', async (attribute) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = await connect<HTMLElement & Record<string, unknown>>(
      `<daw-annotation start="1" end="2" ${attribute}="abc"></daw-annotation>`
    );
    expect(el[attribute === 'start-tick' ? 'startTick' : 'endTick']).toBeNull();
    expect(el.getAttribute(attribute)).toBe('abc');
  });

  it('<daw-track kind="MIDI">', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = await connect<HTMLElement & { kind: string }>('<daw-track kind="MIDI"></daw-track>');
    expect(el.kind).toBe('audio');
    expect(el.getAttribute('kind')).toBe('MIDI');
  });

  it('<daw-editor time-format="bogus">', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = await connect<HTMLElement & { timeFormat: string }>(
      '<daw-editor time-format="bogus"></daw-editor>'
    );
    expect(el.timeFormat).toBe('hh:mm:ss.sss');
    expect(el.getAttribute('time-format')).toBe('bogus');
  });
});

describe('removing the attribute goes back to the default (#976)', () => {
  it.each([
    ['daw-annotation-track', 'box-label', 'id', 'boxLabel', 'text'],
    ['daw-annotation-track', 'name', 'Lyrics', 'name', ''],
    ['daw-annotation', 'start', '1.5', 'start', 0],
    ['daw-annotation', 'end', '2.5', 'end', 0],
    ['daw-annotation-list', 'time-display', 'bars', 'timeDisplay', 'time'],
    ['daw-track', 'kind', 'midi', 'kind', 'audio'],
    ['daw-editor', 'time-format', 'seconds', 'timeFormat', 'hh:mm:ss.sss'],
  ])('<%s %s>', async (tag, attribute, value, property, fallback) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = await connect<HTMLElement & Record<string, unknown>>(
      `<${tag} ${attribute}="${value}"></${tag}>`
    );
    expect(el[property]).not.toBe(fallback);
    el.removeAttribute(attribute);
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(el[property]).toBe(fallback);
    expect(el.hasAttribute(attribute)).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('<daw-annotation start-tick> / end-tick: no default, never written (#976, #983)', () => {
  type Annotation = HTMLElement & {
    startTick: number | null;
    endTick: number | null;
    updateComplete: Promise<unknown>;
  };

  it("a value from the attribute keeps the page's text as written", async () => {
    const el = await connect<Annotation>(
      '<daw-annotation start="1" end="2" start-tick="0960" end-tick="1920"></daw-annotation>'
    );
    expect(el.startTick).toBe(960);
    expect(el.getAttribute('start-tick')).toBe('0960');
  });

  it('removing the attribute after a value goes back to null', async () => {
    const el = await connect<Annotation>(
      '<daw-annotation start="1" end="2" start-tick="960" end-tick="1920"></daw-annotation>'
    );
    expect(el.startTick).toBe(960);
    el.removeAttribute('start-tick');
    await el.updateComplete;
    expect(el.startTick).toBeNull();
    expect(el.endTick).toBe(1920);
  });

  it.each([
    ['startTick', 'start-tick'],
    ['endTick', 'end-tick'],
  ] as const)(
    'a set of %s changes the declaration and writes no %s',
    async (property, attribute) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {}); // a lone tick
      const el = await connect<Annotation>('<daw-annotation start="1" end="2"></daw-annotation>');
      el[property] = 480;
      await el.updateComplete;
      expect(el[property]).toBe(480);
      expect(el.hasAttribute(attribute)).toBe(false);
      el[property] = null;
      await el.updateComplete;
      expect(el[property]).toBeNull();
      expect(el.hasAttribute(attribute)).toBe(false);
    }
  );

  it("a set from code to the value held keeps the page's text, as input.value does", async () => {
    const el = await connect<Annotation>(
      '<daw-annotation start="1" end="2" start-tick="0960" end-tick="1920"></daw-annotation>'
    );
    el.startTick = 960;
    await el.updateComplete;
    expect(el.startTick).toBe(960);
    expect(el.getAttribute('start-tick')).toBe('0960');
  });

  it('an attribute change is one daw-annotation-update', async () => {
    // The update event is the track's: the element is live in a track.
    const track = await connect<HTMLElement>(
      '<daw-annotation-track><daw-annotation start="1" end="2" start-tick="960" end-tick="1920"></daw-annotation></daw-annotation-track>'
    );
    const el = track.firstElementChild as Annotation;
    let updates = 0;
    el.addEventListener('daw-annotation-update', () => updates++);
    el.setAttribute('start-tick', '240');
    await el.updateComplete;
    await tick();
    expect(el.startTick).toBe(240);
    expect(el.getAttribute('start-tick')).toBe('240');
    expect(updates).toBe(1);
  });
});

describe('a property set (#976)', () => {
  it.each([
    ['daw-annotation-track', 'boxLabel', 'none', 'box-label'],
    ['daw-annotation-list', 'timeDisplay', 'bars', 'time-display'],
    ['daw-track', 'kind', 'midi', 'kind'],
  ])('<%s>.%s writes the attribute, as canvas.height does', async (tag, property, value, attr) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = await connect<HTMLElement & Record<string, unknown>>(`<${tag}></${tag}>`);
    el[property] = value;
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(el.getAttribute(attr)).toBe(String(value));
  });

  it("editor.timeFormat is live and never writes the page's time-format (<input value>)", async () => {
    const el = await connect<HTMLElement & { timeFormat: string; setTimeFormat(f: string): void }>(
      '<daw-editor time-format="hh:mm:ss"></daw-editor>'
    );
    el.setTimeFormat('seconds');
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(el.timeFormat).toBe('seconds');
    expect(el.getAttribute('time-format')).toBe('hh:mm:ss');
  });
});

describe('the annotation elements draw nothing without writing a style (#976)', () => {
  it.each(['daw-annotation-track', 'daw-annotation'])(
    '<%s> has an empty shadow root and is display: none',
    async (tag) => {
      const el = await connect(`<${tag}>Some text</${tag}>`);
      expect(el.hasAttribute('style')).toBe(false);
      expect(el.shadowRoot).not.toBeNull();
      expect(el.shadowRoot!.querySelector('slot')).toBeNull();
      expect(getComputedStyle(el).display).toBe('none');
      expect(el.textContent).toBe('Some text');
    }
  );
});
