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

describe('a property set (#976)', () => {
  it.each([
    ['daw-annotation-track', 'boxLabel', 'none', 'box-label'],
    ['daw-annotation', 'start', 1.5, 'start'],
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
