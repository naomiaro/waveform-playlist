/**
 * <daw-mute-button> and <daw-solo-button>: linked to a track by `for` (a
 * <daw-track>'s DOM id) or `trackId` + `editor`, they draw the track's mix
 * from the editor and change it with `editor.updateTrack`.
 *
 * happy-dom 21 has no `attachInternals`: it is stubbed with a set of states
 * (`:state(unlinked)`, `:state(pressed)`), checked in Chromium by e2e.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import { addFakeTake } from './helpers/fake-take';
import { installCustomStates, unavailable } from './helpers/unavailable';

let customStates: ReturnType<typeof installCustomStates>;

beforeAll(async () => {
  customStates = installCustomStates();
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
  await import('../elements/daw-mute-button');
  await import('../elements/daw-solo-button');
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

const KINDS = [
  { tag: 'daw-mute-button', field: 'muted', key: 'mute', word: 'M', english: 'Mute' },
  { tag: 'daw-solo-button', field: 'soloed', key: 'solo', word: 'S', english: 'Solo' },
] as const;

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

describe.each(KINDS)('<$tag> linking', ({ tag, field }) => {
  it('links by for and toggles muted through updateTrack', async () => {
    const editor = await kickEditor();
    const spy = vi.spyOn(editor, 'updateTrack');
    const el = await place(button(tag, { for: 'kick' }));
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(unavailable(inner(el))).toBe(false);
    inner(el).click();
    expect(spy).toHaveBeenCalledWith(kickId(editor), { [field]: true }, undefined);
    expect(editor.tracks[0][field]).toBe(true);
    await redrawn(el);
    expect(inner(el).getAttribute('aria-pressed')).toBe('true');
  });

  it('flips once however long Enter is held: the repeats are prevented', async () => {
    await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    const enter = (repeat: boolean) =>
      inner(el).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          repeat,
          bubbles: true,
          composed: true,
          cancelable: true,
        })
      );
    // `false`: prevented, so the browser sends no click for it.
    expect(enter(false)).toBe(true);
    expect(enter(true)).toBe(false);
  });

  it('links by trackId and editor', async () => {
    const editor = await kickEditor();
    const el = button(tag);
    el.trackId = kickId(editor);
    el.editor = editor;
    await place(el);
    expect(hasState(el, 'unlinked')).toBe(false);
    inner(el).click();
    expect(editor.tracks[0][field]).toBe(true);
  });

  it('for wins over trackId, with one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await kickEditor();
    const el = button(tag, { for: 'kick' });
    el.trackId = 'something-else';
    el.editor = editor;
    await place(el);
    el.label = 'x';
    await redrawn(el);
    inner(el).click();
    expect(editor.tracks[0][field]).toBe(true);
    expect(warn.mock.calls.filter((c) => /for.*trackId/.test(String(c[0])))).toHaveLength(1);
  });

  it('unlinked and silent while the for target does not exist; links when it is appended', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor: Any = await mountEditor();
    const el = await place(button(tag, { for: 'kick' }));
    expect(hasState(el, 'unlinked')).toBe(true);
    expect(unavailable(inner(el))).toBe(true);
    const track = document.createElement('daw-track');
    track.id = 'kick';
    track.setAttribute('name', 'Kick');
    track.setAttribute('kind', 'midi');
    editor.appendChild(track);
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(1));
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(unavailable(inner(el))).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it("unlinked, a click on it reaches no parent, as a disabled button's (#726)", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mountEditor();
    const wrap = document.createElement('div');
    document.body.appendChild(wrap);
    const el = await place(button(tag, { for: 'kick' }), wrap);
    const parentClicks = vi.fn();
    wrap.addEventListener('click', parentClicks);
    inner(el).click();
    expect(parentClicks).not.toHaveBeenCalled();
    wrap.remove();
  });

  it('links to a track appended to an editor with no adapter', async () => {
    const editor: Any = await mountEditor({ adapter: null });
    const el = await place(button(tag, { for: 'kick' }));
    const track = document.createElement('daw-track');
    track.id = 'kick';
    track.setAttribute('name', 'Kick');
    track.setAttribute('kind', 'midi');
    editor.appendChild(track);
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(1));
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(unavailable(inner(el))).toBe(false);
  });

  it('warns once when for names a defined element that is not a <daw-track>', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const div = document.createElement('div');
    div.id = 'kick';
    document.body.appendChild(div);
    const el = await place(button(tag, { for: 'kick' }));
    // Another mutation in the tree makes it look again.
    document.body.appendChild(document.createElement('span'));
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
    expect(warn.mock.calls.filter((c) => /not a <daw-track>/.test(String(c[0])))).toHaveLength(1);
  });

  it('a <daw-track> in no editor: its declaration, disabled; links when put into an editor', async () => {
    const holder = document.createElement('div');
    holder.innerHTML = `<daw-track id="kick" name="Kick" kind="midi" ${field}></daw-track>`;
    document.body.appendChild(holder);
    const el = await place(button(tag, { for: 'kick' }));
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(unavailable(inner(el))).toBe(true);
    expect(inner(el).getAttribute('aria-pressed')).toBe('true');

    const editor: Any = await mountEditor();
    editor.appendChild(holder.querySelector('#kick'));
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(1));
    await redrawn(el);
    expect(unavailable(inner(el))).toBe(false);
    expect(inner(el).getAttribute('aria-pressed')).toBe('true');
  });

  it('follows a <daw-track> replaced by a new one with the same id', async () => {
    const editor = await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    const old = editor.querySelector('#kick');
    const fresh = document.createElement('daw-track') as Any;
    fresh.id = 'kick';
    fresh.setAttribute('name', 'Kick 2');
    fresh.setAttribute('kind', 'midi');
    fresh.setAttribute(field, '');
    old.replaceWith(fresh);
    await vi.waitFor(() =>
      expect(editor.tracks.map((t: Any) => t.trackId)).toEqual([fresh.trackId])
    );
    await redrawn(el);
    expect(inner(el).getAttribute('aria-pressed')).toBe('true');
    inner(el).click();
    expect(editor.tracks[0][field]).toBe(false);
  });

  it('follows its <daw-track> moved to another editor', async () => {
    const a = await kickEditor();
    const b: Any = await mountEditor();
    const el = await place(button(tag, { for: 'kick' }));
    b.appendChild(a.querySelector('#kick'));
    await vi.waitFor(() => expect(b.tracks).toHaveLength(1));
    await redrawn(el);
    expect(unavailable(inner(el))).toBe(false);
    inner(el).click();
    expect(b.tracks[0][field]).toBe(true);
  });

  it('follows its track after an Undo of removeTrack, which brings it back with no element', async () => {
    const editor = await kickEditor();
    const id = kickId(editor);
    const el = await place(button(tag, { for: 'kick' }));
    editor.removeTrack(id);
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(0));
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
    editor.engine.undo();
    await redrawn(el);
    expect(editor.querySelector('#kick')).toBeNull();
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(unavailable(inner(el))).toBe(false);
    inner(el).click();
    expect(editor.tracks[0][field]).toBe(true);
  });

  it('on a detached editor it draws the kept arrangement, and a click changes it', async () => {
    const editor = await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    editor.remove();
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(unavailable(inner(el))).toBe(false);
    inner(el).click();
    expect(editor.tracks[0][field]).toBe(true);
    document.body.appendChild(editor);
    await redrawn(el);
    expect(inner(el).getAttribute('aria-pressed')).toBe('true');
  });

  it('an element with that id added later is followed instead of the remembered track', async () => {
    const editor = await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    editor.removeTrack(kickId(editor));
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(0));
    editor.engine.undo();
    const fresh = document.createElement('daw-track') as Any;
    fresh.id = 'kick';
    fresh.setAttribute('name', 'Kick 2');
    fresh.setAttribute('kind', 'midi');
    editor.appendChild(fresh);
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(2));
    await redrawn(el);
    expect(inner(el).getAttribute('aria-label')).toMatch(/Kick 2$/);
  });

  it('a real removal leaves it unlinked, and a new for forgets the track', async () => {
    const editor = await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    editor.removeTrack(kickId(editor));
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(0));
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
    el.for = 'snare';
    await redrawn(el);
    el.for = 'kick';
    await redrawn(el);
    editor.engine.undo();
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
  });

  it("a remembered link follows a waiting track's declaration while the editor is out of the page", async () => {
    const editor = await kickEditor(null);
    const el = await place(button(tag, { for: 'kick' }));
    editor.remove();
    await redrawn(el);
    expect(inner(el).getAttribute('aria-pressed')).toBe('false');
    editor.querySelector('#kick').setAttribute(field, '');
    await redrawn(el);
    expect(inner(el).getAttribute('aria-pressed')).toBe('true');
  });

  it('a rename is not forgotten when the renamed element is then removed', async () => {
    const editor = await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    const kickEl = editor.querySelector('#kick');
    kickEl.id = 'renamed';
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
    editor.removeTrack(kickEl.trackId);
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(0));
    editor.engine.undo();
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
  });

  it('a rename and a removal in the same task are seen as a rename', async () => {
    const editor = await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    const kickEl = editor.querySelector('#kick');
    const id = kickEl.trackId;
    kickEl.id = 'renamed';
    // #994: the page's removal of a <daw-track> is no longer an undo step (the
    // Undo below brought the track back); editor.removeTrack() removes the
    // element in the same task and is one.
    editor.removeTrack(id);
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(0));
    editor.engine.undo();
    await redrawn(el);
    expect(editor.tracks.map((t: Any) => t.trackId)).toEqual([id]);
    expect(hasState(el, 'unlinked')).toBe(true);
  });

  it('an id change unlinks', async () => {
    const editor = await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    editor.querySelector('#kick').id = 'snare';
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
    expect(unavailable(inner(el))).toBe(true);
  });

  it('warns once when editor is an element that is not a <daw-editor>', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = button(tag);
    el.trackId = 'x';
    el.editor = document.createElement('div');
    await place(el);
    el.label = 'y';
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
    expect(warn.mock.calls.filter((c) => /not a <daw-editor>/.test(String(c[0])))).toHaveLength(1);
  });

  it('setting for while disconnected does not throw', () => {
    const el = button(tag);
    expect(() => {
      el.for = 'kick';
      el.trackId = 'x';
    }).not.toThrow();
  });
});

describe.each(KINDS)('<$tag> following', ({ tag, field }) => {
  it('unlinked after removeTrack, live after undo', async () => {
    const editor = await kickEditor();
    const id = kickId(editor);
    const el = button(tag);
    el.trackId = id;
    el.editor = editor;
    await place(el);
    editor.removeTrack(id);
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(0));
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
    expect(unavailable(inner(el))).toBe(true);
    editor.engine.undo();
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(unavailable(inner(el))).toBe(false);
  });

  it('unlinked after a swap, live after swapping back', async () => {
    const editor = await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    const own = editor.arrangement;
    editor.arrangement = createArrangement({
      tracks: [{ ...createTrack({ name: 'O', kind: 'midi', clips: [] }), id: 'other-1' }],
    });
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(true);
    editor.arrangement = own;
    await redrawn(el);
    expect(hasState(el, 'unlinked')).toBe(false);
    expect(unavailable(inner(el))).toBe(false);
  });

  it('two editors: for resolves in its own root and only its editor redraws it', async () => {
    const a = await kickEditor();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const b: Any = await mountEditor({ html: KICK, parent: shadow as unknown as HTMLElement });
    const inDoc = await place(button(tag, { for: 'kick' }));
    const inShadow = await place(button(tag, { for: 'kick' }), shadow);
    inner(inShadow).click();
    expect(b.tracks[0][field]).toBe(true);
    expect(a.tracks[0][field]).toBe(false);
    const updates = vi.spyOn(inDoc, 'requestUpdate');
    b.updateTrack(b.tracks[0].trackId, { volume: 0.3 });
    await redrawn(inShadow);
    expect(updates).not.toHaveBeenCalled();
    expect(inner(inShadow).getAttribute('aria-pressed')).toBe('true');
    expect(inner(inDoc).getAttribute('aria-pressed')).toBe('false');
  });

  it('two buttons for one waiting track both follow', async () => {
    const editor = await kickEditor(null);
    const one = await place(button(tag, { for: 'kick' }));
    const two = await place(button(tag, { for: 'kick' }));
    expect(unavailable(inner(one))).toBe(false);
    inner(one).click();
    await redrawn(two);
    expect(inner(two).getAttribute('aria-pressed')).toBe('true');
    inner(two).click();
    await redrawn(one);
    expect(inner(one).getAttribute('aria-pressed')).toBe('false');
    expect(editor.querySelector('#kick')[field]).toBe(false);
  });

  it('on a detached editor a click on one is drawn by the other', async () => {
    const editor = await kickEditor();
    const id = kickId(editor);
    const make = async () => {
      const el = button(tag);
      el.trackId = id;
      el.editor = editor;
      return place(el);
    };
    const one = await make();
    const two = await make();
    editor.remove();
    await redrawn(one);
    expect(unavailable(inner(one))).toBe(false);
    inner(one).click();
    await redrawn(two);
    expect(inner(two).getAttribute('aria-pressed')).toBe('true');
  });

  it('a <daw-track> in no editor: an attribute change redraws the linked button', async () => {
    const holder = document.createElement('div');
    holder.innerHTML = '<daw-track id="kick" name="Kick" kind="midi"></daw-track>';
    document.body.appendChild(holder);
    const el = await place(button(tag, { for: 'kick' }));
    expect(inner(el).getAttribute('aria-pressed')).toBe('false');
    holder.querySelector('#kick')!.setAttribute(field, '');
    await redrawn(el);
    expect(inner(el).getAttribute('aria-pressed')).toBe('true');
  });

  it('the same on a detached editor', async () => {
    const editor = await kickEditor(null);
    const id = kickId(editor);
    const el = button(tag);
    el.trackId = id;
    el.editor = editor;
    await place(el);
    editor.remove();
    editor.querySelector('#kick').setAttribute(field, '');
    await redrawn(el);
    expect(inner(el).getAttribute('aria-pressed')).toBe('true');
  });

  it('one subscription while connected, none after disconnect, one after reconnect', async () => {
    const editor = await kickEditor();
    let live = 0;
    const original = editor._subscribeTrackControls.bind(editor);
    vi.spyOn(editor, '_subscribeTrackControls').mockImplementation((listener: Any) => {
      live++;
      const stop = original(listener);
      return () => {
        live--;
        stop();
      };
    });
    const el = await place(button(tag, { for: 'kick' }));
    expect(live).toBe(1);
    // A re-link (a property change, a mutation) keeps one.
    el.label = 'x';
    document.body.appendChild(document.createElement('span'));
    await redrawn(el);
    expect(live).toBe(1);
    el.remove();
    expect(live).toBe(0);
    await place(el);
    expect(live).toBe(1);
  });
});

describe.each(KINDS)('<$tag> words', ({ tag, key, word }) => {
  it(`visible ${word} by default; content when given; whitespace-only content counts as none`, async () => {
    await kickEditor();
    const plain = await place(button(tag, { for: 'kick' }));
    expect(inner(plain).textContent!.trim()).toBe(word);
    const given = await place(button(tag, { for: 'kick' }, 'Muet'));
    expect(inner(given).textContent!.trim()).toBe('Muet');
    const blank = await place(button(tag, { for: 'kick' }, '  \n '));
    expect(inner(blank).textContent!.trim()).toBe(word);
  });

  it("a text node's data change updates the word and the spoken name", async () => {
    await kickEditor();
    const el = await place(button(tag, { for: 'kick' }, 'Muet'));
    (el.firstChild as Text).data = 'Stumm';
    await redrawn(el);
    expect(inner(el).textContent!.trim()).toBe('Stumm');
    expect(inner(el).getAttribute('aria-label')).toBe('Stumm, Kick');
  });

  it(`strings.${key} from the editor when there is no content`, async () => {
    const editor = await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    editor.trackControlStrings = { [key]: 'X' };
    await redrawn(el);
    expect(inner(el).textContent!.trim()).toBe('X');
  });
});

describe.each(KINDS)('<$tag> spoken name', ({ tag, key, english }) => {
  const nameOf = (el: Any) => inner(el).getAttribute('aria-label');

  it('label', async () => {
    const editor = await kickEditor();
    editor.trackControlStrings = { [`${key}Label`]: () => 'from strings' };
    const el = await place(button(tag, { for: 'kick', label: 'Mine' }, 'Muet'));
    expect(nameOf(el)).toBe('Mine');
  });

  it('a blank label is no label; a label is trimmed (#1109)', async () => {
    await kickEditor();
    const el = await place(button(tag, { for: 'kick', label: '   ' }, 'Muet'));
    expect(nameOf(el)).toBe('Muet, Kick');
    el.label = ' Mine ';
    await redrawn(el);
    expect(nameOf(el)).toBe('Mine');
  });

  it('content: "Muet, Kick"', async () => {
    const editor = await kickEditor();
    editor.trackControlStrings = { [`${key}Label`]: () => 'from strings' };
    const el = await place(button(tag, { for: 'kick' }, 'Muet'));
    expect(nameOf(el)).toBe('Muet, Kick');
  });

  it(`${key}Label from the editor`, async () => {
    const editor = await kickEditor();
    editor.trackControlStrings = { [key]: 'Stumm', [`${key}Label`]: (n: string) => `L(${n})` };
    const el = await place(button(tag, { for: 'kick' }));
    expect(nameOf(el)).toBe('L(Kick)');
  });

  it(`strings.${key} alone: "Stumm, Kick"`, async () => {
    const editor = await kickEditor();
    editor.trackControlStrings = { [key]: 'Stumm' };
    const el = await place(button(tag, { for: 'kick' }));
    expect(nameOf(el)).toBe('Stumm, Kick');
  });

  it('a throwing label function goes on to the supplied word', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await kickEditor();
    editor.trackControlStrings = {
      [key]: 'Stumm',
      [`${key}Label`]: () => {
        throw new Error('bad');
      },
    };
    const el = await place(button(tag, { for: 'kick' }));
    expect(nameOf(el)).toBe('Stumm, Kick');
  });

  it(`English: "${english}, Kick"`, async () => {
    await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    expect(nameOf(el)).toBe(`${english}, Kick`);
  });

  it('a label function is asked with the untitledTrack word for an empty name', async () => {
    const editor = await kickEditor();
    editor.trackControlStrings = { [`${key}Label`]: (n: string) => `${n} label` };
    const el = await place(button(tag, { for: 'kick' }));
    expect(nameOf(el)).toBe('Kick label');
    editor.updateTrack(kickId(editor), { name: '' });
    await redrawn(el);
    expect(nameOf(el)).toBe('Untitled label');
  });

  it('the app untitledTrack word is spoken and given to the label function', async () => {
    const editor = await kickEditor();
    editor.updateTrack(kickId(editor), { name: '' });
    editor.trackControlStrings = {
      untitledTrack: 'Sans titre',
      [`${key}Label`]: (n: string) => 'L ' + n,
    };
    const el = await place(button(tag, { for: 'kick' }));
    expect(nameOf(el)).toBe('L Sans titre');
    editor.trackControlStrings = { untitledTrack: 'Sans titre' };
    await redrawn(el);
    expect(nameOf(el)).toBe(`${english}, Sans titre`);
  });

  it('a track removed behind a linked button: the word alone, no label function call', async () => {
    const editor = await kickEditor();
    const label = vi.fn((n: string) => 'L ' + n);
    editor.trackControlStrings = { [`${key}Label`]: label };
    const el = await place(button(tag, { for: 'kick' }));
    editor.removeTrack(kickId(editor));
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(0));
    await redrawn(el);
    expect(nameOf(el)).toBe(english);
    expect(label).not.toHaveBeenCalledWith('');
  });

  it('an unlinked button speaks the word alone', async () => {
    const el = await place(button(tag));
    expect(nameOf(el)).toBe(english);
  });

  it('a nameless linked track: "Mute, Untitled"', async () => {
    const holder = document.createElement('div');
    holder.innerHTML = '<daw-track id="kick" kind="midi"></daw-track>';
    document.body.appendChild(holder);
    const el = await place(button(tag, { for: 'kick' }));
    expect(nameOf(el)).toBe(`${english}, Untitled`);
    const given = await place(button(tag, { for: 'kick' }, 'Muet'));
    expect(nameOf(given)).toBe('Muet, Untitled');
  });
});

it.each([
  ['from before the end of a take', true],
  ['through a whole take', false],
])('Enter held on <daw-mute-button> %s flips nothing at its end', async (_when, isDuring) => {
  const editor = await kickEditor();
  const el = await place(button('daw-mute-button', { for: 'kick' }));
  // Whether the browser would press the button for this keydown.
  const presses = (repeat: boolean) =>
    inner(el).dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        repeat,
        bubbles: true,
        composed: true,
        cancelable: true,
      })
    );
  if (!isDuring) expect(presses(false)).toBe(true);
  const take = addFakeTake(editor._arrangement, kickId(editor));
  await redrawn(el);
  expect(unavailable(inner(el))).toBe(true);
  expect(presses(!isDuring)).toBe(false);
  take.end();
  await redrawn(el);
  expect(unavailable(inner(el))).toBe(false);
  expect(presses(true)).toBe(false);
  // The next press is the button's own.
  expect(presses(false)).toBe(true);
});

describe.each(KINDS)('<$tag> state', ({ tag, field, key }) => {
  it('aria-pressed and :state(pressed) follow the arrangement', async () => {
    const editor = await kickEditor();
    const id = kickId(editor);
    const el = await place(button(tag, { for: 'kick' }));
    expect(hasState(el, 'pressed')).toBe(false);
    editor.updateTrack(id, { [field]: true });
    await redrawn(el);
    expect(inner(el).getAttribute('aria-pressed')).toBe('true');
    expect(hasState(el, 'pressed')).toBe(true);
    editor.engine.undo();
    await redrawn(el);
    expect(inner(el).getAttribute('aria-pressed')).toBe('false');
    expect(hasState(el, 'pressed')).toBe(false);
  });

  it(
    key === 'mute' ? 'disabled while a take records onto its track' : 'not disabled by a take',
    async () => {
      const editor = await kickEditor();
      const el = await place(button(tag, { for: 'kick' }));
      addFakeTake(editor._arrangement, kickId(editor));
      await redrawn(el);
      expect(unavailable(inner(el))).toBe(key === 'mute');
      if (key === 'mute') expect(inner(el).getAttribute('aria-pressed')).toBe('true');
    }
  );

  it('title equals the spoken name', async () => {
    await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    expect(inner(el).title).toBe(inner(el).getAttribute('aria-label'));
  });

  it('part="control"', async () => {
    await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    expect(inner(el).getAttribute('part')).toBe('control');
  });

  it('a click does not change the selected track', async () => {
    const editor = await kickEditor();
    const el = await place(button(tag, { for: 'kick' }));
    inner(el).click();
    expect(editor.selectedTrackId).toBeNull();
  });
});
