import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';

// #1122: the editor's scroll area is a region named by `timeline-label`
// (else `Timeline`), and a Tab stop (tabindex 0) only while its content
// overflows it; -1 otherwise (still focusable). The rule is core's, the same
// as React's `WaveformFrame`.

beforeAll(async () => {
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-track');
  await import('../elements/daw-editor');
});

// happy-dom lays nothing out: the scroll area's sizes come from here.
const sizes = { scrollWidth: 0, clientWidth: 0, scrollHeight: 0, clientHeight: 0 };
const isArea = (el: Element) => el.classList.contains('scroll-area');
let observers: { callback: () => void; targets: Element[]; disconnected: boolean }[] = [];

beforeEach(() => {
  Object.assign(sizes, { scrollWidth: 0, clientWidth: 0, scrollHeight: 0, clientHeight: 0 });
  observers = [];
  for (const key of Object.keys(sizes) as (keyof typeof sizes)[]) {
    vi.spyOn(HTMLElement.prototype, key, 'get').mockImplementation(function (this: HTMLElement) {
      return isArea(this) ? sizes[key] : 0;
    });
  }
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private entry: { callback: () => void; targets: Element[]; disconnected: boolean };
      constructor(callback: () => void) {
        this.entry = { callback, targets: [], disconnected: false };
        observers.push(this.entry);
      }
      observe(el: Element) {
        this.entry.targets.push(el);
      }
      unobserve() {}
      disconnect() {
        this.entry.disconnected = true;
      }
    }
  );
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** What the tests use of the editor; `timelineLabel` also takes a number, as plain JavaScript can. */
type Editor = HTMLElement & { timelineLabel: unknown; updateComplete: Promise<boolean> };

async function mount(attrs: Record<string, string> = {}) {
  const editor = document.createElement('daw-editor') as unknown as Editor;
  for (const [name, value] of Object.entries(attrs)) editor.setAttribute(name, value);
  document.body.appendChild(editor);
  await editor.updateComplete;
  const area = editor.shadowRoot!.querySelector('.scroll-area') as HTMLElement;
  return { editor, area };
}

/** The observer watching the scroll area, as the browser would call it after a resize. */
function resized(area: Element) {
  const live = observers.filter((o) => !o.disconnected && o.targets.includes(area));
  expect(live.length).toBe(1);
  live[0].callback();
}

describe('<daw-editor> timeline region (#1122)', () => {
  it('is a region named Timeline by default', async () => {
    const { area } = await mount();
    expect(area.getAttribute('role')).toBe('region');
    expect(area.getAttribute('aria-label')).toBe('Timeline');
  });

  it('takes its name from timeline-label, trimmed; blank or removed keeps Timeline', async () => {
    const { editor, area } = await mount({ 'timeline-label': '  Takes ' });
    expect(editor.timelineLabel).toBe('  Takes ');
    expect(area.getAttribute('aria-label')).toBe('Takes');
    editor.timelineLabel = 'Comping';
    await editor.updateComplete;
    expect(area.getAttribute('aria-label')).toBe('Comping');
    editor.setAttribute('timeline-label', '   ');
    await editor.updateComplete;
    expect(area.getAttribute('aria-label')).toBe('Timeline');
    editor.removeAttribute('timeline-label');
    await editor.updateComplete;
    expect(area.getAttribute('aria-label')).toBe('Timeline');
    // From plain JavaScript, not a string.
    editor.timelineLabel = 42;
    await editor.updateComplete;
    expect(area.getAttribute('aria-label')).toBe('Timeline');
  });

  it('is out of the Tab order, and focusable, until it is measured', async () => {
    const { area } = await mount();
    expect(area.getAttribute('tabindex')).toBe('-1');
  });

  it('watches the area and its content, and follows their size', async () => {
    const { area } = await mount();
    const content = area.firstElementChild!;
    const watching = observers.find((o) => o.targets.includes(area));
    expect(watching?.targets).toContain(content);

    Object.assign(sizes, {
      scrollWidth: 2400,
      clientWidth: 800,
      scrollHeight: 100,
      clientHeight: 100,
    });
    resized(area);
    expect(area.getAttribute('tabindex')).toBe('0');

    // Zoomed out until everything fits.
    sizes.scrollWidth = 800;
    resized(area);
    expect(area.getAttribute('tabindex')).toBe('-1');

    // Many tracks: taller than the area.
    sizes.scrollHeight = 900;
    resized(area);
    expect(area.getAttribute('tabindex')).toBe('0');
  });

  it('keeps its tabindex across a render', async () => {
    const { editor, area } = await mount();
    Object.assign(sizes, { scrollWidth: 2400, clientWidth: 800 });
    resized(area);
    editor.timelineLabel = 'Other';
    await editor.updateComplete;
    expect(area.getAttribute('tabindex')).toBe('0');
    // The render made no second observer, and the one there still follows.
    sizes.scrollWidth = 800;
    resized(area);
    expect(area.getAttribute('tabindex')).toBe('-1');
  });

  it('warns once in development about a timelineLabel that is not a string', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor } = await mount();
    const about = () => warn.mock.calls.filter(([m]) => String(m).includes('timelineLabel'));
    editor.timelineLabel = 'Takes';
    await editor.updateComplete;
    editor.timelineLabel = null;
    await editor.updateComplete;
    expect(about()).toEqual([]);
    editor.timelineLabel = 42;
    await editor.updateComplete;
    expect(about()).toEqual([
      ['[dawcore] <daw-editor> timelineLabel must be a string: 42 is replaced by Timeline.'],
    ]);
    editor.timelineLabel = 'Takes';
    await editor.updateComplete;
    editor.timelineLabel = 42;
    await editor.updateComplete;
    expect(about().length).toBe(1);
    // Any value that is not a string, by its type.
    editor.timelineLabel = false;
    await editor.updateComplete;
    editor.timelineLabel = {};
    await editor.updateComplete;
    expect(about().slice(1)).toEqual([
      [
        '[dawcore] <daw-editor> timelineLabel must be a string: a value of type boolean is replaced by Timeline.',
      ],
      [
        '[dawcore] <daw-editor> timelineLabel must be a string: a value of type object is replaced by Timeline.',
      ],
    ]);
  });

  it('stops watching when removed, and watches again when put back', async () => {
    const { editor, area } = await mount();
    editor.remove();
    expect(observers.filter((o) => !o.disconnected && o.targets.includes(area))).toEqual([]);
    document.body.appendChild(editor);
    await editor.updateComplete;
    Object.assign(sizes, { scrollWidth: 2400, clientWidth: 800 });
    resized(area);
    expect(area.getAttribute('tabindex')).toBe('0');
  });
});
