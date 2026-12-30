/**
 * <daw-track-name>: linked by `for` or `trackId` + `editor`, draws the track's name.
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
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-track-name');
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

const shown = (el: Any): string => el.shadowRoot.querySelector('[part="name"]').textContent;
const MODES = ['for', 'trackId'] as const;

describe.each(MODES)('<daw-track-name> linked by %s', (mode) => {
  async function name(editor: Any): Promise<Any> {
    const el = button('daw-track-name', mode === 'for' ? { for: 'kick' } : {});
    if (mode === 'trackId') {
      el.trackId = kickId(editor);
      el.editor = editor;
    }
    return place(el);
  }

  it('draws the name, follows a rename and an undo', async () => {
    const editor = await kickEditor();
    const el = await name(editor);
    expect(shown(el)).toBe('Kick');
    expect(el.shadowRoot.querySelector('[part="name"]').title).toBe('Kick');
    editor.updateTrack(kickId(editor), { name: 'Snare' });
    await redrawn(el);
    expect(shown(el)).toBe('Snare');
    editor.undo();
    await redrawn(el);
    expect(shown(el)).toBe('Kick');
  });

  it('draws untitledTrack for an empty name', async () => {
    const editor = await kickEditor();
    editor.updateTrack(kickId(editor), { name: '' });
    const el = await name(editor);
    expect(shown(el)).toBe('Untitled');
    editor.trackControlStrings = { untitledTrack: 'Sans titre' };
    await redrawn(el);
    expect(shown(el)).toBe('Sans titre');
  });

  it('draws untitledTrack for a name of only whitespace, as the React editor does (#1109)', async () => {
    const editor = await kickEditor();
    editor.updateTrack(kickId(editor), { name: '   ' });
    const el = await name(editor);
    expect(shown(el)).toBe('Untitled');
  });

  it('draws nothing and is :state(unlinked) when unlinked', async () => {
    await kickEditor();
    const el = await place(button('daw-track-name', mode === 'for' ? { for: 'nope' } : {}));
    expect(shown(el)).toBe('');
    expect(hasState(el, 'unlinked')).toBe(true);
  });

  it('takes no focus: no delegatesFocus', async () => {
    const editor = await kickEditor();
    const el = await name(editor);
    expect((el.constructor as Any).shadowRootOptions.delegatesFocus ?? false).toBe(false);
  });
});

describe('<daw-track-name> other links', () => {
  it('a <daw-track> in no editor: its declared name', async () => {
    const holder = document.createElement('div');
    holder.innerHTML = '<daw-track id="kick" name="Kick" kind="midi"></daw-track>';
    document.body.appendChild(holder);
    const el = await place(button('daw-track-name', { for: 'kick' }));
    expect(shown(el)).toBe('Kick');
  });

  it('for: follows its track after an Undo of removeTrack, which brings it back with no element', async () => {
    const editor = await kickEditor();
    const id = kickId(editor);
    const el = await place(button('daw-track-name', { for: 'kick' }));
    editor.removeTrack(id);
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(0));
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
    editor.engine.undo();
    await redrawn(el);
    expect(editor.querySelector('#kick')).toBeNull();
    expect(shown(el)).toBe('Kick');
  });
});

describe('<daw-track-name> has no label (review L6)', () => {
  it('observes no label attribute and has no label property; the controls keep theirs', async () => {
    await import('../elements/daw-mute-button');
    await import('../elements/daw-remove-track-button');
    const observed = (tag: string): string[] =>
      (customElements.get(tag) as unknown as { observedAttributes: string[] }).observedAttributes;
    expect(observed('daw-track-name')).not.toContain('label');
    expect('label' in document.createElement('daw-track-name')).toBe(false);
    expect(observed('daw-mute-button')).toContain('label');
    expect(observed('daw-remove-track-button')).toContain('label');
  });
});
