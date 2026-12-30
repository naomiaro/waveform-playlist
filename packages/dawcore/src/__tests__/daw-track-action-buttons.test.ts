/**
 * <daw-remove-track-button>, <daw-move-track-button>, <daw-track-grip> (and
 * the shared base of the track action buttons).
 * happy-dom 21 has no `attachInternals`: stubbed (`:state(unlinked)`).
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import { makeFakeAdapter, mountEditor, stubTrackRowRects, tick } from './helpers/editor-harness';
import { installCustomStates, unavailable } from './helpers/unavailable';
import { holdEnter, stopKeysOnTheWay } from './helpers/hold-enter';

let customStates: ReturnType<typeof installCustomStates>;

beforeAll(async () => {
  customStates = installCustomStates();
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-remove-track-button');
  await import('../elements/daw-move-track-button');
  await import('../elements/daw-track-grip');
});

afterAll(() => {
  customStates.restore();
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

function button(tag: string, attrs: Record<string, string> = {}, content?: string): Any {
  const el = document.createElement(tag) as Any;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  if (content !== undefined) el.textContent = content;
  return el;
}

async function place(el: Any, parent: Node = document.body): Promise<Any> {
  parent.appendChild(el);
  await tick(2);
  await el.updateComplete;
  return el;
}

const inner = (el: Any): HTMLButtonElement => el.shadowRoot.querySelector('button');
const hasState = (el: Any, name: string) => customStates.hasState(el, name);

async function redrawn(el: Any): Promise<void> {
  await tick(2);
  await el.updateComplete;
}

async function kickEditor(adapter: Any = makeFakeAdapter().adapter): Promise<Any> {
  const editor: Any = await mountEditor({ adapter, html: KICK });
  return editor;
}

const kickId = (editor: Any): string => editor.querySelector('#kick').trackId;

const MODES = ['for', 'trackId'] as const;
const SRC = '/drums.wav';

describe.each(MODES)('<daw-remove-track-button> linked by %s', (mode) => {
  async function remove(editor: Any, attrs: Record<string, string> = {}, content?: string) {
    const el = button(
      'daw-remove-track-button',
      mode === 'for' ? { for: 'kick', ...attrs } : attrs,
      content
    );
    if (mode === 'trackId') {
      el.trackId = kickId(editor);
      el.editor = editor;
    }
    return place(el);
  }
  const nameOf = (el: Any): string => inner(el).getAttribute('aria-label') as string;

  it('a click removes the track (and a page <daw-track> leaves the DOM)', async () => {
    const editor = await kickEditor();
    const el = await remove(editor);
    inner(el).click();
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(0));
    expect(editor.querySelector('#kick')).toBeNull();
  });

  it('speaks and titles Remove track Kick; label wins; strings function; text does not change it', async () => {
    const editor = await kickEditor();
    const el = await remove(editor);
    expect(nameOf(el)).toBe('Remove track Kick');
    expect(inner(el).title).toBe('Remove track Kick');
    el.label = 'Delete';
    await redrawn(el);
    expect(nameOf(el)).toBe('Delete');
    el.label = '   ';
    await redrawn(el);
    expect(nameOf(el)).toBe('Remove track Kick');
    el.label = '';
    editor.trackControlStrings = { removeTrack: (n: string) => 'Supprimer ' + n };
    await redrawn(el);
    expect(nameOf(el)).toBe('Supprimer Kick');
    el.textContent = 'Delete';
    await redrawn(el);
    expect(nameOf(el)).toBe('Supprimer Kick');
  });

  it('a nameless track is spoken with untitledTrack', async () => {
    const editor = await kickEditor();
    editor.updateTrack(kickId(editor), { name: '' });
    const el = await remove(editor);
    expect(nameOf(el)).toBe('Remove track Untitled');
  });

  it('draws × by default, and a child in the slot', async () => {
    const editor = await kickEditor();
    const el = await remove(editor);
    expect(inner(el).textContent).toContain('×');
    el.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    await redrawn(el);
    const slot = el.shadowRoot.querySelector('slot') as HTMLSlotElement;
    expect(slot.assignedNodes().some((n) => n.nodeName.toLowerCase() === 'svg')).toBe(true);
  });

  it('delegates focus and exposes part="control"', async () => {
    const editor = await kickEditor();
    const el = await remove(editor);
    expect((el.constructor as Any).shadowRootOptions.delegatesFocus).toBe(true);
    expect(inner(el).getAttribute('part')).toBe('control');
  });
});

it('a held Enter on <daw-remove-track-button> is one press: the repeats are prevented', async () => {
  await kickEditor();
  const el = await place(button('daw-remove-track-button', { for: 'kick' }));
  expect(holdEnter(el)).toEqual({ first: true, repeat: false });
  stopKeysOnTheWay(el);
  expect(holdEnter(el), 'with a capture listener of the page').toEqual({
    first: true,
    repeat: false,
  });
});

describe('<daw-remove-track-button> unlinked', () => {
  it('speaks Remove track Untitled, is disabled and :state(unlinked)', async () => {
    await kickEditor();
    const el = await place(button('daw-remove-track-button', { for: 'nope' }));
    expect(inner(el).getAttribute('aria-label')).toBe('Remove track Untitled');
    expect(unavailable(inner(el))).toBe(true);
    expect(hasState(el, 'unlinked')).toBe(true);
  });
});

describe('an unavailable action button (#726)', () => {
  it('keeps focus (aria-disabled), and its click reaches no parent', async () => {
    await kickEditor();
    const wrap = document.createElement('div');
    document.body.appendChild(wrap);
    const el = await place(button('daw-remove-track-button', { for: 'nope' }), wrap);
    expect(unavailable(inner(el))).toBe(true);
    const parentClicks = vi.fn();
    wrap.addEventListener('click', parentClicks);
    inner(el).click();
    expect(parentClicks).not.toHaveBeenCalled();
    wrap.remove();
  });
});

describe('<daw-remove-track-button> on a <daw-track> in no editor', () => {
  it('is disabled (no editor to ask), and speaks the track', async () => {
    document.body.insertAdjacentHTML('beforeend', '<daw-track id="lone" name="Lone"></daw-track>');
    const el = await place(button('daw-remove-track-button', { for: 'lone' }));
    expect(inner(el).getAttribute('aria-label')).toBe('Remove track Lone');
    expect(unavailable(inner(el))).toBe(true);
  });
});

describe('<daw-remove-track-button> double click on an element-less track (Review Focus 3)', () => {
  it('removes once and warns never', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor: Any = await mountEditor({ adapter: makeFakeAdapter().adapter });
    const id = await editor.addTrack({ name: 'Drums', src: SRC });
    const spy = vi.spyOn(editor, 'removeTrack');
    const el = button('daw-remove-track-button');
    el.trackId = id;
    el.editor = editor;
    await place(el);
    inner(el).click();
    inner(el).click();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
});

// --- <daw-move-track-button> and <daw-track-grip> ---

const THREE =
  '<daw-track id="a" name="A" kind="midi"></daw-track>' +
  '<daw-track id="b" name="B" kind="midi"></daw-track>' +
  '<daw-track id="c" name="C" kind="midi"></daw-track>';

/** An editor with tracks A, B, C and `track-reordering` on (no adapter: every track waits). */
async function reorderEditor(adapter: Any = makeFakeAdapter().adapter): Promise<Any> {
  const editor: Any = await mountEditor({
    adapter,
    html: THREE,
    before: (e) => e.setAttribute('track-reordering', ''),
  });
  await editor.updateComplete;
  return editor;
}

const idOf = (editor: Any, domId: string): string => editor.querySelector('#' + domId).trackId;
const order = (editor: Any): string[] => editor.tracks.map((t: { name: string }) => t.name);

/** An element linked to the track of `<daw-track id=domId>`, by `for` or by `trackId` + `editor`. */
function linkedTo(
  mode: (typeof MODES)[number],
  tag: string,
  editor: Any,
  domId: string,
  attrs: Record<string, string> = {}
): Promise<Any> {
  const el = button(tag, mode === 'for' ? { for: domId, ...attrs } : attrs);
  if (mode === 'trackId') {
    el.trackId = idOf(editor, domId);
    el.editor = editor;
  }
  return place(el);
}

const spokenName = (el: Any): string => inner(el).getAttribute('aria-label') as string;

const pointerDown = (el: Any, clientY = 10): PointerEvent => {
  const e = new PointerEvent('pointerdown', {
    pointerId: 1,
    clientY,
    bubbles: true,
    cancelable: true,
  });
  inner(el).dispatchEvent(e);
  return e;
};

/** A press on the grip and a move past the drag threshold; the press event. */
const dragGrip = (el: Any): PointerEvent => {
  const e = pointerDown(el);
  const at = { pointerId: 1, clientY: 20, bubbles: true, composed: true };
  inner(el).dispatchEvent(new PointerEvent('pointermove', at));
  return e;
};

/** The declarations of every rule of the element's styles whose selector is exactly `selector`. */
/** The muted text's declaration value, as `themeVar` writes it. */
const MUTED =
  'var(--daw-controls-text-muted, color-mix(in srgb, var(--daw-controls-text, #e0d4c8) 70%, var(--daw-controls-background, #1a1a2e)))';

function declarations(el: Any, selector: string): string[] {
  const text = (el.constructor as Any).elementStyles
    .map((s: CSSStyleSheet | { cssText: string }) => (s as { cssText: string }).cssText)
    .join('\n');
  const found: string[] = [];
  const rule = /([^{}]+)\{([^}]*)\}/g;
  for (let m = rule.exec(text); m; m = rule.exec(text)) {
    const selectors = m[1]
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',')
      .map((x) => x.trim());
    if (!selectors.includes(selector)) continue;
    for (const d of m[2].split(';'))
      if (d.trim())
        found.push(d.trim().replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')'));
  }
  return found;
}

it('a held Enter on <daw-move-track-button> repeats: each is one step', async () => {
  const el = await linkedTo('for', 'daw-move-track-button', await reorderEditor(), 'a', {
    direction: 'down',
  });
  expect(holdEnter(el)).toEqual({ first: true, repeat: true });
});

describe.each(MODES)('<daw-move-track-button> linked by %s', (mode) => {
  const move = (editor: Any, domId: string, direction: string) =>
    linkedTo(mode, 'daw-move-track-button', editor, domId, { direction });

  it('up on the second moves it to index 0', async () => {
    const editor = await reorderEditor();
    const el = await move(editor, 'b', 'up');
    inner(el).click();
    expect(order(editor)).toEqual(['B', 'A', 'C']);
  });

  it('down on the second moves it to index 2', async () => {
    const editor = await reorderEditor();
    const el = await move(editor, 'b', 'down');
    inner(el).click();
    expect(order(editor)).toEqual(['A', 'C', 'B']);
  });

  it('up on the first and down on the last are disabled; the others enabled', async () => {
    const editor = await reorderEditor();
    const firstUp = await move(editor, 'a', 'up');
    const firstDown = await move(editor, 'a', 'down');
    const lastUp = await move(editor, 'c', 'up');
    const lastDown = await move(editor, 'c', 'down');
    expect(unavailable(inner(firstUp))).toBe(true);
    expect(unavailable(inner(firstDown))).toBe(false);
    expect(unavailable(inner(lastUp))).toBe(false);
    expect(unavailable(inner(lastDown))).toBe(true);
  });

  it('redraws after a reorder: the first moved last is now disabled down', async () => {
    const editor = await reorderEditor();
    const down = await move(editor, 'a', 'down');
    editor.reorderTrack(idOf(editor, 'a'), 2);
    await redrawn(down);
    expect(unavailable(inner(down))).toBe(true);
  });

  it('track-reordering off: a click before the redraw does nothing; the attribute redraws both ways', async () => {
    const editor = await reorderEditor();
    const up = await move(editor, 'b', 'up');
    const down = await move(editor, 'b', 'down');
    const spy = vi.spyOn(editor, 'reorderTrack');
    editor.removeAttribute('track-reordering');
    inner(up).click(); // still drawn enabled: the flag is read at click time
    inner(down).click();
    expect(spy).not.toHaveBeenCalled();
    expect(order(editor)).toEqual(['A', 'B', 'C']);
    await redrawn(up);
    await redrawn(down);
    expect(unavailable(inner(up))).toBe(true);
    expect(unavailable(inner(down))).toBe(true);
    editor.setAttribute('track-reordering', '');
    await redrawn(up);
    await redrawn(down);
    expect(unavailable(inner(up))).toBe(false);
    expect(unavailable(inner(down))).toBe(false);
  });

  it('three clicks on down of the first of three in one task: two moves (Review Focus 2)', async () => {
    const editor = await reorderEditor();
    const down = await move(editor, 'a', 'down');
    const spy = vi.spyOn(editor, 'reorderTrack');
    inner(down).click();
    inner(down).click();
    inner(down).click();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls.map((c) => c[1])).toEqual([1, 2]);
    expect(order(editor)).toEqual(['B', 'C', 'A']);
  });

  it('draws ▲ / ▼; speaks Move track up / down <name>; the strings functions', async () => {
    const editor = await reorderEditor();
    const up = await move(editor, 'b', 'up');
    const down = await move(editor, 'b', 'down');
    expect(inner(up).textContent).toContain('▲');
    expect(inner(down).textContent).toContain('▼');
    expect(spokenName(up)).toBe('Move track up B');
    expect(spokenName(down)).toBe('Move track down B');
    expect(inner(down).title).toBe('Move track down B');
    editor.trackControlStrings = {
      moveTrackUp: (n: string) => 'Monter ' + n,
      moveTrackDown: (n: string) => 'Descendre ' + n,
    };
    await redrawn(up);
    await redrawn(down);
    expect(spokenName(up)).toBe('Monter B');
    expect(spokenName(down)).toBe('Descendre B');
  });

  it('on a track waiting to enter: both disabled', async () => {
    const editor = await reorderEditor(null);
    const up = await move(editor, 'b', 'up');
    const down = await move(editor, 'b', 'down');
    expect(editor.trackReordering).toBe(true);
    expect(unavailable(inner(up))).toBe(true);
    expect(unavailable(inner(down))).toBe(true);
  });
});

describe('<daw-move-track-button> on a track waiting to enter while others play', () => {
  it('both disabled (index -1 with a count of 2)', async () => {
    // No adapter: an addTrack() waits; a handed-in arrangement gives the count.
    const editor: Any = await mountEditor({
      adapter: null,
      before: (e) => e.setAttribute('track-reordering', ''),
    });
    editor.arrangement = createArrangement({
      tracks: ['O1', 'O2'].map((name) => ({
        ...createTrack({ name, kind: 'midi', clips: [] }),
        id: 'other-' + name,
      })),
    });
    editor.addTrack({ name: 'Late', midi: { notes: [] } }).catch(() => {});
    await tick(2);
    const id: string = editor.tracks.find((t: { name: string }) => t.name === 'Late').trackId;
    expect(editor._trackPosition(id)).toEqual({ index: -1, count: 2 });
    const [up, down] = await Promise.all(
      ['up', 'down'].map((direction) => {
        const el = button('daw-move-track-button', { direction });
        el.trackId = id;
        el.editor = editor;
        return place(el);
      })
    );
    // It has state: its name is spoken.
    expect(spokenName(down)).toBe('Move track down Late');
    expect(unavailable(inner(up))).toBe(true);
    expect(unavailable(inner(down))).toBe(true);
  });
});

describe('<daw-move-track-button> direction', () => {
  it('direction="sideways" warns once and acts as up', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await reorderEditor();
    const el = await linkedTo('for', 'daw-move-track-button', editor, 'b', {
      direction: 'sideways',
    });
    expect(spokenName(el)).toBe('Move track up B');
    el.label = 'x';
    await redrawn(el);
    inner(el).click();
    expect(order(editor)).toEqual(['B', 'A', 'C']);
    await redrawn(el);
    const warnings = warn.mock.calls.filter((c) => /direction/.test(String(c[0])));
    expect(warnings).toHaveLength(1);
    expect(String(warnings[0][0])).toContain('sideways');
  });

  it('removing the attribute is up, with no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await reorderEditor();
    const el = await linkedTo('for', 'daw-move-track-button', editor, 'b', { direction: 'down' });
    el.removeAttribute('direction');
    await redrawn(el);
    expect(spokenName(el)).toBe('Move track up B');
    expect(warn).not.toHaveBeenCalled();
  });

  it('carries the strip .btn rules on its inner button, none of the base look', async () => {
    const editor = await reorderEditor();
    const el = await linkedTo('for', 'daw-move-track-button', editor, 'b');
    expect(declarations(el, 'button')).toEqual([
      // The pointer target every action button has (#1111).
      'box-sizing: border-box',
      'min-width: 24px',
      'min-height: 24px',
      'background: var(--daw-controls-button-background, rgba(255, 255, 255, 0.06))',
      'border: 1px solid var(--daw-controls-button-border, rgba(255, 255, 255, 0.1))',
      'border-radius: 3px',
      'color: var(--daw-controls-text, #e0d4c8)',
      'cursor: pointer',
      'font-size: 10px',
      'font-weight: 600',
      'padding: 2px 8px',
      'text-align: center',
    ]);
    // The hover does not reach an unavailable button (aria-disabled, #726).
    expect(declarations(el, "button:hover:not([aria-disabled='true'])")).toEqual([
      'background: var(--daw-controls-button-hover-background, rgba(255, 255, 255, 0.12))',
    ]);
    // Dimmed through the colours, not an opacity, which would fade the focus
    // ring of the unavailable button (it keeps focus, #1108).
    expect(declarations(el, "button[aria-disabled='true']")).toEqual([
      'color: color-mix(in srgb, var(--daw-controls-text, #e0d4c8) 30%, transparent)',
      'background: color-mix(in srgb, var(--daw-controls-button-background, rgba(255, 255, 255, 0.06)) 30%, transparent)',
      'border-color: color-mix(in srgb, var(--daw-controls-button-border, rgba(255, 255, 255, 0.1)) 30%, transparent)',
      'cursor: default',
    ]);
  });
});

describe('<daw-move-track-button> for a track editor.removeTrack() removed and Undo brought back', () => {
  it('still moves it (the track has no element now)', async () => {
    const editor = await reorderEditor();
    const el = await linkedTo('for', 'daw-move-track-button', editor, 'b', { direction: 'up' });
    // #994: the page's removal of a <daw-track> is no longer an undo step (the
    // Undo below brought the track back); editor.removeTrack() removes the
    // element and is one.
    editor.removeTrack(idOf(editor, 'b'));
    await vi.waitFor(() => expect(order(editor)).toEqual(['A', 'C']));
    editor.undo();
    await vi.waitFor(() => expect(order(editor)).toEqual(['A', 'B', 'C']));
    expect(editor.querySelector('#b')).toBeNull();
    await redrawn(el);
    expect(unavailable(inner(el))).toBe(false);
    inner(el).click();
    expect(order(editor)).toEqual(['B', 'A', 'C']);
  });
});

describe.each(MODES)('<daw-track-grip> linked by %s', (mode) => {
  const grip = (editor: Any, domId: string) => linkedTo(mode, 'daw-track-grip', editor, domId);
  // The editor's rows have a box (a grab on a row without one is refused).
  beforeEach(() => stubTrackRowRects());

  it('pointerdown begins the editor drag with the grip element and prevents the default', async () => {
    const editor = await reorderEditor();
    const el = await grip(editor, 'a');
    const spy = vi.spyOn(editor, '_beginTrackReorder');
    const e = dragGrip(el);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(idOf(editor, 'a'), e, el);
    expect(e.defaultPrevented).toBe(true);
    expect(editor._trackReorderDrag.isActive).toBe(true);
  });

  it('a click does not begin a drag', async () => {
    const editor = await reorderEditor();
    const el = await grip(editor, 'a');
    const spy = vi.spyOn(editor, '_beginTrackReorder');
    inner(el).click();
    expect(spy).not.toHaveBeenCalled();
  });

  it('track-reordering off: disabled, and a pointerdown (happy-dom delivers it) begins nothing', async () => {
    const editor = await reorderEditor();
    const el = await grip(editor, 'a');
    const spy = vi.spyOn(editor, '_beginTrackReorder');
    editor.removeAttribute('track-reordering');
    await redrawn(el);
    expect(unavailable(inner(el))).toBe(true);
    const e = dragGrip(el);
    expect(spy).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
    editor.setAttribute('track-reordering', '');
    await redrawn(el);
    expect(unavailable(inner(el))).toBe(false);
  });

  it('on a track waiting to enter: disabled, and a pointerdown begins nothing', async () => {
    const editor = await reorderEditor(null);
    const el = await grip(editor, 'a');
    const spy = vi.spyOn(editor, '_beginTrackReorder');
    expect(unavailable(inner(el))).toBe(true);
    dragGrip(el);
    expect(spy).not.toHaveBeenCalled();
  });

  it('draws ⠿; speaks Drag to reorder track <name>; the strings function', async () => {
    const editor = await reorderEditor();
    const el = await grip(editor, 'a');
    expect(inner(el).textContent).toContain('⠿');
    expect(spokenName(el)).toBe('Drag to reorder track A');
    editor.trackControlStrings = { dragToReorder: (n: string) => 'Glisser ' + n };
    await redrawn(el);
    expect(spokenName(el)).toBe('Glisser A');
  });

  it('removed mid-drag: the drag ends and a grab on another grip starts (Review Focus 1)', async () => {
    const editor = await reorderEditor();
    const first = await grip(editor, 'a');
    const second = await grip(editor, 'b');
    dragGrip(first);
    expect(editor._trackReorderDrag.isActive).toBe(true);
    first.remove();
    expect(editor._trackReorderDrag.isActive).toBe(false);
    dragGrip(second);
    expect(editor._trackReorderDrag.isActive).toBe(true);
    expect(editor._trackReorderDrag.draggedTrack.trackId).toBe(idOf(editor, 'b'));
  });

  it('moved mid-drag (connectedMoveCallback): the drag ends', async () => {
    const editor = await reorderEditor();
    const el = await grip(editor, 'a');
    dragGrip(el);
    expect(editor._trackReorderDrag.isActive).toBe(true);
    el.connectedMoveCallback();
    expect(editor._trackReorderDrag.isActive).toBe(false);
    await redrawn(el);
    expect(unavailable(inner(el))).toBe(false);
  });

  it('its editor out of the page: disabled and a pointerdown begins nothing; put back: enabled (disable-detached)', async () => {
    const editor = await reorderEditor();
    const el = await grip(editor, 'a');
    const down = await linkedTo(mode, 'daw-move-track-button', editor, 'a', { direction: 'down' });
    expect(unavailable(inner(el))).toBe(false);
    editor.remove();
    await redrawn(el);
    await redrawn(down);
    expect(unavailable(inner(el))).toBe(true);
    // The move button works on a detached editor: unchanged.
    expect(unavailable(inner(down))).toBe(false);
    const spy = vi.spyOn(editor, '_beginTrackReorder');
    const e = dragGrip(el);
    expect(spy).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
    expect(editor._trackReorderDrag.isActive).toBe(false);
    document.body.appendChild(editor);
    await redrawn(el);
    expect(unavailable(inner(el))).toBe(false);
    dragGrip(el);
    expect(editor._trackReorderDrag.isActive).toBe(true);
  });

  it('its link changed mid-drag (to no track): the drag ends', async () => {
    const editor = await reorderEditor();
    const el = await grip(editor, 'a');
    dragGrip(el);
    expect(editor._trackReorderDrag.isActive).toBe(true);
    if (mode === 'for') el.for = 'nope';
    else el.trackId = 'nope';
    await redrawn(el);
    expect(editor._trackReorderDrag.isActive).toBe(false);
    expect(unavailable(inner(el))).toBe(true);
  });

  it('removing another grip leaves the drag running', async () => {
    const editor = await reorderEditor();
    const dragging = await grip(editor, 'a');
    const other = await grip(editor, 'b');
    dragGrip(dragging);
    other.remove();
    expect(editor._trackReorderDrag.isActive).toBe(true);
  });
});

describe('<daw-track-grip> redraws when its editor comes back (disable-detached)', () => {
  beforeEach(() => stubTrackRowRects());

  it('a handed-in arrangement and no adapter: put back, the grip is enabled by the editor alone', async () => {
    // No engine: no delivery on the reconnect; only the editor's connect redraws the grip.
    const editor: Any = await mountEditor({
      adapter: null,
      before: (e) => e.setAttribute('track-reordering', ''),
    });
    editor.arrangement = createArrangement({
      tracks: ['O1', 'O2'].map((name) => ({
        ...createTrack({ name, kind: 'midi', clips: [] }),
        id: 'other-' + name,
      })),
    });
    await editor.updateComplete;
    const el = button('daw-track-grip');
    el.trackId = 'other-O1';
    el.editor = editor;
    await place(el);
    expect(unavailable(inner(el))).toBe(false);
    editor.remove();
    await redrawn(el);
    expect(unavailable(inner(el))).toBe(true);
    document.body.appendChild(editor);
    await redrawn(el);
    expect(unavailable(inner(el))).toBe(false);
  });
});

describe('<daw-track-grip> on an editor with no layout (every row measures zero)', () => {
  it('is drawn enabled, and a press begins no drag', async () => {
    const editor = await reorderEditor();
    const el = await linkedTo('for', 'daw-track-grip', editor, 'b');
    expect(unavailable(inner(el))).toBe(false);
    const spy = vi.spyOn(editor, 'reorderTrack');
    dragGrip(el);
    expect(editor._trackReorderDrag.isActive).toBe(false);
    inner(el).dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 301 }));
    inner(el).dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 301 }));
    expect(spy).not.toHaveBeenCalled();
    expect(order(editor)).toEqual(['A', 'B', 'C']);
  });
});

describe('<daw-track-grip> keeps the editor it began the drag with', () => {
  beforeEach(() => stubTrackRowRects());
  it('relinked to another editor mid-drag: the drag ends in the first editor', async () => {
    const editor = await reorderEditor();
    const other = await reorderEditor();
    const el = await linkedTo('trackId', 'daw-track-grip', editor, 'a');
    dragGrip(el);
    expect(editor._trackReorderDrag.isActive).toBe(true);
    const cancelInOther = vi.spyOn(other, '_cancelTrackReorderFrom');
    el.editor = other;
    el.trackId = idOf(other, 'a');
    await redrawn(el);
    expect(editor._trackReorderDrag.isActive).toBe(false);
    expect(cancelInOther).not.toHaveBeenCalled();
    // The grip now drags in the other editor.
    dragGrip(el);
    expect(other._trackReorderDrag.isActive).toBe(true);
    el.remove();
    expect(other._trackReorderDrag.isActive).toBe(false);
  });

  it('carries the strip .grip rules on its inner button', async () => {
    const editor = await reorderEditor();
    const el = await linkedTo('for', 'daw-track-grip', editor, 'a');
    expect(declarations(el, 'button')).toEqual([
      // The pointer target every action button has (#1111).
      'box-sizing: border-box',
      'min-width: 24px',
      'min-height: 24px',
      'background: none',
      'border: none',
      `color: ${MUTED}`,
      'cursor: grab',
      'padding: 0 2px',
      'font-size: 12px',
      'line-height: 1',
      'touch-action: none',
    ]);
    // At rest the muted text (4.5:1, #493), not an opacity, which would fade
    // the focus ring (#1108); the text under the pointer and on keyboard focus.
    expect(declarations(el, "button:hover:not([aria-disabled='true'])")).toEqual([
      'color: var(--daw-controls-text, #e0d4c8)',
    ]);
    expect(declarations(el, "button:focus-visible:not([aria-disabled='true'])")).toEqual([
      'color: var(--daw-controls-text, #e0d4c8)',
    ]);
    expect(declarations(el, "button[aria-disabled='true']")).toEqual([
      'color: color-mix(in srgb, var(--daw-controls-text, #e0d4c8) 30%, transparent)',
      'cursor: default',
    ]);
  });
});
