/**
 * <daw-remove-track-button> (and the shared base of the track action buttons).
 * happy-dom 21 has no `attachInternals`: stubbed (`:state(unlinked)`).
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';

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
  await import('../elements/daw-clip');
  await import('../elements/daw-remove-track-button');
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
const hasState = (el: Any, name: string) => states.get(el)?.has(name) ?? false;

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

describe('<daw-remove-track-button> unlinked', () => {
  it('speaks Remove track Untitled, is disabled and :state(unlinked)', async () => {
    await kickEditor();
    const el = await place(button('daw-remove-track-button', { for: 'nope' }));
    expect(inner(el).getAttribute('aria-label')).toBe('Remove track Untitled');
    expect(inner(el).disabled).toBe(true);
    expect(hasState(el, 'unlinked')).toBe(true);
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
