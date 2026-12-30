/**
 * A track control element nested in a <daw-track> (#484 part 2) links to it
 * with no `for`: `for` wins, then `trackId` (+ `editor`), then nesting; an
 * `editor` alone must be the editor the <daw-track> is in. The walk crosses
 * shadow roots (the strip's, an app element's) and stops at a <daw-editor>.
 *
 * happy-dom 21 has no `attachInternals`: stubbed with a set of states.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import { unavailable } from './helpers/unavailable';

const states = new WeakMap<HTMLElement, Set<string>>();
const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
const original = proto.attachInternals;

beforeAll(async () => {
  proto.attachInternals = function (this: HTMLElement) {
    const set = new Set<string>();
    states.set(this, set);
    return { states: set };
  };
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-mute-button');
  await import('../elements/daw-track-name');
  await import('../elements/daw-track-grip');
  await import('../elements/daw-track-controls');
});

afterAll(() => {
  proto.attachInternals = original;
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch should not be called')));
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const KICK = '<daw-track id="kick" name="Kick" kind="midi"></daw-track>';
const TWO =
  '<daw-track id="kick" name="Kick" kind="midi"></daw-track>' +
  '<daw-track id="snare" name="Snare" kind="midi"></daw-track>';

const make = (tag: string, attrs: Record<string, string> = {}): Any => {
  const el = document.createElement(tag) as Any;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
};

async function place(el: Any, parent: Node): Promise<Any> {
  parent.appendChild(el);
  await tick(2);
  await el.updateComplete;
  return el;
}

const inner = (el: Any): HTMLButtonElement => el.shadowRoot.querySelector('button');
const hasState = (el: Any, name: string) => states.get(el)?.has(name) ?? false;

/** A `<div slot="controls">` appended to a track element. */
function slotDiv(trackEl: Element): HTMLElement {
  const div = document.createElement('div');
  div.setAttribute('slot', 'controls');
  trackEl.appendChild(div);
  return div;
}

const warnings = (warn: Any): string[] => warn.mock.calls.map((c: Any[]) => String(c[0]));

async function mount(html = KICK): Promise<Any> {
  return mountEditor({ adapter: makeFakeAdapter().adapter, html });
}

describe('linking by nesting', () => {
  it('a mute button inside a <daw-track> links to it and toggles its mute', async () => {
    const editor = await mount();
    const el = await place(make('daw-mute-button'), editor.querySelector('#kick'));
    expect(hasState(el, 'unlinked')).toBe(false);
    inner(el).click();
    expect(editor.tracks[0].muted).toBe(true);
  });

  it('a <daw-track-name> inside the content of slot="controls" draws the name', async () => {
    const editor = await mount();
    const div = slotDiv(editor.querySelector('#kick'));
    const el = await place(make('daw-track-name'), div);
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(el.shadowRoot.textContent).toContain('Kick');
  });

  it('for wins over nesting', async () => {
    const editor = await mount(TWO);
    const el = await place(
      make('daw-mute-button', { for: 'snare' }),
      editor.querySelector('#kick')
    );
    inner(el).click();
    expect(editor.tracks[0].muted).toBe(false);
    expect(editor.tracks[1].muted).toBe(true);
  });

  it('trackId + editor win over nesting', async () => {
    const editor = await mount(TWO);
    const el = make('daw-mute-button');
    el.trackId = editor.tracks[1].trackId;
    el.editor = editor;
    await place(el, editor.querySelector('#kick'));
    inner(el).click();
    expect(editor.tracks[0].muted).toBe(false);
    expect(editor.tracks[1].muted).toBe(true);
  });

  it('trackId without editor inside a <daw-track> is unlinked, with one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mount();
    const el = make('daw-mute-button');
    el.trackId = editor.tracks[0].trackId;
    await place(el, editor.querySelector('#kick'));
    expect(hasState(el, 'unlinked')).toBe(true);
    el.label = 'x';
    await el.updateComplete;
    const own = warnings(warn).filter((m) => m.includes('trackId is set without editor'));
    expect(own).toEqual([
      '[dawcore] <daw-mute-button>: trackId is set without editor inside a <daw-track>; unlinked (set editor too, or neither to link to the <daw-track>)',
    ]);
  });

  it('trackId without editor, rendered outside, then appended into a <daw-track>: one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mount();
    const el = await place(make('daw-mute-button'), document.body);
    el.trackId = editor.tracks[0].trackId;
    await el.updateComplete;
    expect(warnings(warn)).toEqual([]);
    editor.querySelector('#kick')!.appendChild(el);
    await tick(2);
    await el.updateComplete;
    expect(warnings(warn).filter((m) => m.includes('trackId is set without editor'))).toHaveLength(
      1
    );
  });

  it('trackId set, appended to a <daw-track>, editor set, all in one task: linked, no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mount();
    const el = make('daw-mute-button');
    el.trackId = editor.tracks[0].trackId;
    editor.querySelector('#kick')!.appendChild(el);
    el.editor = editor;
    await tick(2);
    await el.updateComplete;
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(warnings(warn)).toEqual([]);
  });

  it('trackId without editor outside any <daw-track>: unlinked, no warning (as today)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = make('daw-mute-button');
    el.trackId = 'x';
    await place(el, document.body);
    expect(hasState(el, 'unlinked')).toBe(true);
    expect(warnings(warn)).toEqual([]);
  });

  it("trackId '' or undefined inside a <daw-track>: linked by nesting", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mount(TWO);
    const a = make('daw-mute-button');
    a.trackId = '';
    const b = make('daw-mute-button');
    b.trackId = undefined;
    await place(a, editor.querySelector('#kick'));
    await place(b, editor.querySelector('#snare'));
    expect(hasState(a, 'unlinked')).toBe(false);
    expect(hasState(b, 'unlinked')).toBe(false);
    inner(b).click();
    expect(editor.tracks[1].muted).toBe(true);
    expect(warnings(warn)).toEqual([]);
  });

  it('a <daw-track-controls> in the slot="controls" content: its eight elements act on the track', async () => {
    const editor = await mount(TWO);
    const div = slotDiv(editor.querySelector('#snare'));
    const strip = await place(make('daw-track-controls'), div);
    await tick(2);
    await strip.updateComplete;
    const mute = strip.shadowRoot.querySelector('daw-mute-button') as Any;
    await mute.updateComplete;
    expect(hasState(mute, 'unlinked')).toBe(false);
    inner(mute).click();
    expect(editor.tracks[1].muted).toBe(true);
    expect(editor.tracks[0].muted).toBe(false);
  });
});

describe('an editor set with no trackId (nest if it is the same)', () => {
  it("editor set to the track's own editor, no trackId: linked by nesting", async () => {
    const editor = await mount();
    const el = make('daw-mute-button');
    el.editor = editor;
    await place(el, editor.querySelector('#kick'));
    expect(hasState(el, 'unlinked')).toBe(false);
    inner(el).click();
    expect(editor.tracks[0].muted).toBe(true);
  });

  it('editor set to another editor, no trackId: unlinked, one warning naming both editors', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = await mount();
    a.id = 'a';
    const b = await mount();
    b.id = 'b';
    const el = make('daw-mute-button');
    el.editor = b;
    await place(el, a.querySelector('#kick'));
    expect(hasState(el, 'unlinked')).toBe(true);
    el.label = 'x';
    await el.updateComplete;
    const own = warnings(warn).filter((m) => m.includes('is not the <daw-editor>'));
    expect(own).toEqual([
      '[dawcore] <daw-mute-button>: editor is not the <daw-editor> its <daw-track> is in (#b vs #a); unlinked',
    ]);
  });

  it('the same, then the <daw-track> appended to that editor: linked there', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = await mount();
    const b = await mount('');
    const trackEl = a.querySelector('#kick');
    const el = make('daw-mute-button');
    el.editor = b;
    await place(el, trackEl);
    expect(hasState(el, 'unlinked')).toBe(true);
    b.appendChild(trackEl);
    await vi.waitFor(() => expect(b.tracks).toHaveLength(1));
    await tick(2);
    await el.updateComplete;
    expect(hasState(el, 'unlinked')).toBe(false);
    inner(el).click();
    expect(b.tracks[0].muted).toBe(true);
  });

  it('editor set and the <daw-track> in no editor: unlinked, one warning ("no editor")', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mount();
    const loose = make('daw-track', { name: 'Loose' });
    document.body.appendChild(loose);
    const el = make('daw-mute-button');
    el.editor = editor;
    await place(el, loose);
    expect(hasState(el, 'unlinked')).toBe(true);
    const own = warnings(warn).filter((m) => m.includes('is not the <daw-editor>'));
    expect(own).toHaveLength(1);
    expect(own[0]).toContain('vs no editor');
  });

  it('editor that is not a <daw-editor>, inside a <daw-track>: unlinked, the existing "not a <daw-editor>" warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mount();
    const el = make('daw-mute-button');
    el.editor = document.createElement('div');
    await place(el, editor.querySelector('#kick'));
    expect(hasState(el, 'unlinked')).toBe(true);
    expect(warnings(warn).filter((m) => m.includes('not a <daw-editor>'))).toHaveLength(1);
  });

  it('editor set and no <daw-track> around the control: unlinked, no warning (as today)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mount();
    const el = make('daw-mute-button');
    el.editor = editor;
    await place(el, document.body);
    expect(hasState(el, 'unlinked')).toBe(true);
    expect(warnings(warn)).toEqual([]);
  });
});

describe('where the walk goes', () => {
  it("inside an app element's shadow root inside the content: linked", async () => {
    const editor = await mount();
    const div = slotDiv(editor.querySelector('#kick'));
    const app = document.createElement('div');
    div.appendChild(app);
    const shadow = app.attachShadow({ mode: 'open' });
    const el = await place(make('daw-mute-button'), shadow);
    expect(hasState(el, 'unlinked')).toBe(false);
    inner(el).click();
    expect(editor.tracks[0].muted).toBe(true);
  });

  it('a control that is a direct child of <daw-editor> is unlinked', async () => {
    // The editor sits inside a <daw-track> of the page: the search ends at the editor.
    const outer = make('daw-track', { name: 'Outer' });
    document.body.appendChild(outer);
    const editor = await mountEditor({
      adapter: makeFakeAdapter().adapter,
      html: KICK,
      parent: outer,
    });
    const el = await place(make('daw-mute-button'), editor);
    expect(hasState(el, 'unlinked')).toBe(true);
  });

  it('a <daw-track> in no editor: its declaration, disabled', async () => {
    const loose = make('daw-track', { name: 'Loose', muted: '' });
    document.body.appendChild(loose);
    const el = await place(make('daw-mute-button'), loose);
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(inner(el).getAttribute('aria-pressed')).toBe('true');
    expect(unavailable(inner(el))).toBe(true);
  });

  it('moved out of the <daw-track>: unlinked', async () => {
    const editor = await mount();
    const el = await place(make('daw-mute-button'), editor.querySelector('#kick'));
    expect(hasState(el, 'unlinked')).toBe(false);
    document.body.appendChild(el);
    await tick(2);
    await el.updateComplete;
    expect(hasState(el, 'unlinked')).toBe(true);
  });

  it('its <daw-track> appended to another editor: linked there', async () => {
    const a = await mount();
    const b = await mount('');
    const trackEl = a.querySelector('#kick');
    const el = await place(make('daw-mute-button'), trackEl);
    b.appendChild(trackEl);
    await vi.waitFor(() => expect(b.tracks).toHaveLength(1));
    await tick(2);
    await el.updateComplete;
    expect(hasState(el, 'unlinked')).toBe(false);
    inner(el).click();
    expect(b.tracks[0].muted).toBe(true);
  });

  it('the <daw-track> removed and its removal undone: unlinked (the track returns with no element)', async () => {
    const editor = await mount();
    const trackEl = editor.querySelector('#kick');
    const id = editor.tracks[0].trackId;
    const el = await place(make('daw-mute-button'), trackEl);
    expect(hasState(el, 'unlinked')).toBe(false);
    editor.removeTrack(id);
    await tick(2);
    await el.updateComplete;
    editor._arrangement.undo();
    await tick(2);
    await el.updateComplete;
    expect(editor.tracks.some((t: Any) => t.trackId === id)).toBe(true);
    expect(hasState(el, 'unlinked')).toBe(true);
  });

  it('no MutationObserver is made for a nested link', async () => {
    const editor = await mount();
    const Real = globalThis.MutationObserver;
    let made = 0;
    class Counting extends Real {
      constructor(cb: MutationCallback) {
        super(cb);
        // Others (the editor, happy-dom) make their own: count the base class's.
        if (new Error().stack?.includes('track-linked-element')) made++;
      }
    }
    vi.stubGlobal('MutationObserver', Counting);
    await place(make('daw-mute-button'), editor.querySelector('#kick'));
    expect(made).toBe(0);
  });
});
