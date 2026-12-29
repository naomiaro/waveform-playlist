// `<daw-midi-file>`: a whole MIDI file declared in the page. Its tracks are the
// page's: they enter where the element is, move with it and leave with it.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import type { MusicalTime } from '@waveform-playlist/core';

vi.mock('@dawcore/midi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dawcore/midi')>()),
  loadMidiTracks: vi.fn(),
}));
import { loadMidiTracks } from '@dawcore/midi';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawMidiFileElement } from '../elements/daw-midi-file';

const BEAT = { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 1 };
const time = (bpm: number): MusicalTime => ({
  tempos: [{ beat: 0, bpm }],
  meters: [{ beat: 0, numerator: 3, denominator: 4 }],
});
const file = (names: string[], bpm = 90, start = 0) => ({
  name: 'Song',
  musicalTime: time(bpm),
  durationBeats: names.length ? 1 : 0,
  tracks: names.map((name) => ({
    name,
    clips: [{ name, midiNotes: [BEAT], midiChannel: 0, midiProgram: 0, start }],
  })),
});

interface Load {
  src: string;
  options: { start: number; signal: AbortSignal };
  ok(value: ReturnType<typeof file>): void;
  fail(error: Error): void;
}
const load = loadMidiTracks as unknown as Mock;
let loads: Load[];
let warn: ReturnType<typeof vi.spyOn>;
let editors: DawEditorElement[];

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  loads = [];
  editors = [];
  load
    .mockReset()
    .mockImplementation(
      (src: string, options: Load['options']) =>
        new Promise((ok, fail) => loads.push({ src, options, ok, fail }))
    );
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  for (const editor of editors) editor.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function mounted(html: string, adapter?: null) {
  const editor = await mountEditor({
    html,
    ...(adapter === null && { adapter }),
    before: (el) => void editors.push(el),
  });
  const seen: string[] = [];
  for (const type of ['daw-midi-file-ready', 'daw-midi-file-error']) {
    editor.addEventListener(type, (e) => {
      const el = e.target as DawMidiFileElement;
      seen.push(`${type.slice(14)} ${el.src} ${el.trackIds.length}`);
    });
  }
  await tick(6);
  const files = [...editor.querySelectorAll('daw-midi-file')];
  return { editor, seen, files, el: files[0] };
}
/**
 * `/a.mid`, then `/b.mid`. The second is added once the first one's import is done:
 * of two overlapping imports of a mocked module, vitest gives the second the real one.
 */
async function mountedTwo() {
  const page = await mounted(FILE);
  page.editor.insertAdjacentHTML('beforeend', FILE.replace('a.mid', 'b.mid'));
  await tick(6);
  return page;
}
/** The load of `src` that is not settled yet (the last one). */
const loadOf = (src: string) => loads.filter((l) => l.src === src).slice(-1)[0];
const arrive = async (src: string, value = file(['Piano', 'Bass'])) => {
  loadOf(src).ok(value);
  await tick(3);
};
const names = (editor: DawEditorElement) => editor.arrangement.getTracks().map((t) => t.name);
const bpm = (editor: DawEditorElement) => editor.arrangement.musicalTime.tempos[0]?.bpm ?? 120;
const warnings = (): string[] => warn.mock.calls.map((call: unknown[]) => String(call[0]));
const FILE = '<daw-midi-file src="/a.mid"></daw-midi-file>';
const track = (name: string) => `<daw-track name="${name}"></daw-track>`;

describe('<daw-midi-file>', () => {
  it('adds the tracks of its file, with no undo step, and says so', async () => {
    const { editor, el, seen } = await mounted(
      '<daw-midi-file src="/a.mid" start="2"></daw-midi-file>'
    );
    expect(loadOf('/a.mid').options.start).toBe(2);
    expect(el.trackIds).toEqual([]);
    expect(editor.canPlay).toBe(false);
    await arrive('/a.mid');
    expect(names(editor)).toEqual(['Piano', 'Bass']);
    expect(el.trackIds).toEqual(editor.arrangement.getTracks().map((t) => t.id));
    expect(seen).toEqual(['ready /a.mid 2']);
    expect(editor.canUndo).toBe(false);
    expect(editor.canPlay).toBe(true);
    expect(getComputedStyle(el).display).toBe('none');
  });

  it('passes on in its event what loadMidi() resolves to', async () => {
    const { editor, el } = await mounted(FILE);
    const details: unknown[] = [];
    el.addEventListener('daw-midi-file-ready', (e) => details.push((e as CustomEvent).detail));
    await arrive('/a.mid');
    expect(details).toEqual([
      { trackIds: el.trackIds, musicalTime: time(90), durationBeats: 1, name: 'Song' },
    ]);
    expect(editor.arrangement.getTracks()).toHaveLength(2);
  });

  it('loads nothing without a src, and loads once it is given', async () => {
    const { editor, el } = await mounted('<daw-midi-file></daw-midi-file>');
    expect(loads).toHaveLength(0);
    expect(editor.canPlay).toBe(true);
    el.src = '/a.mid';
    await tick(3);
    await arrive('/a.mid');
    expect(names(editor)).toEqual(['Piano', 'Bass']);
  });

  it('waits for an engine to enter, and does not hold it up', async () => {
    const { editor, el } = await mounted(FILE, null);
    await arrive('/a.mid');
    expect(names(editor)).toEqual([]);
    expect(el.trackIds).toEqual([]);
    (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
    await tick(3);
    expect(names(editor)).toEqual(['Piano', 'Bass']);
  });

  it('is ignored outside the light DOM of the editor', async () => {
    const { editor } = await mounted('<div></div>');
    const root = editor.querySelector('div')!.attachShadow({ mode: 'open' });
    root.innerHTML = FILE;
    await tick(3);
    expect(loads).toHaveLength(0);
    expect(warnings().join()).toContain('<daw-midi-file> outside the light DOM');
  });
});

describe('the tempos of the file', () => {
  it('are those of a song with no tracks', async () => {
    const { editor } = await mounted(FILE);
    await arrive('/a.mid');
    expect(bpm(editor)).toBe(90);
  });

  it.each([
    ['before', track('T') + FILE],
    ['after', FILE + track('T')],
  ])('are not taken with a <daw-track> %s it', async (_, html) => {
    const { editor } = await mounted(html);
    await arrive('/a.mid');
    expect(bpm(editor)).toBe(120);
  });

  it('are not taken with a <daw-track> that has not announced itself yet', async () => {
    const { editor } = await mounted(FILE);
    loadOf('/a.mid').ok(file(['Piano']));
    editor.append(document.createElement('daw-track'));
    await tick(3);
    expect(bpm(editor)).toBe(120);
  });

  it.each([
    ['replace', 90],
    ['keep', 120],
  ])('musical-time="%s"', async (choice, expected) => {
    const other = choice === 'replace' ? track('T') : '';
    const { editor } = await mounted(
      `${other}<daw-midi-file src="/a.mid" musical-time="${choice}"></daw-midi-file>`
    );
    await arrive('/a.mid');
    expect(bpm(editor)).toBe(expected);
  });

  it('a musical-time that is none is ignored with a warning', async () => {
    const { el } = await mounted('<daw-midi-file musical-time="always"></daw-midi-file>');
    expect(el.musicalTime).toBe('ifUnset');
    expect(warnings().join()).toContain('got the string "always"');
  });

  it('come from the first of two files in the page, whichever arrives first', async () => {
    const { editor, seen } = await mountedTwo();
    await arrive('/b.mid', file(['Drums'], 60));
    expect(names(editor)).toEqual([]);
    await arrive('/a.mid');
    expect(names(editor)).toEqual(['Piano', 'Bass', 'Drums']);
    expect(bpm(editor)).toBe(90);
    expect(seen).toEqual(['ready /a.mid 2', 'ready /b.mid 1']);
  });

  it('come from a file with no notes too', async () => {
    const { editor, el, seen } = await mounted(FILE);
    await arrive('/a.mid', file([]));
    expect(bpm(editor)).toBe(90);
    expect(seen).toEqual(['ready /a.mid 0']);
    expect(el.trackIds).toEqual([]);
  });
});

describe('a file that fails', () => {
  it('leaves nothing, lets the next one in, and loads again with retry()', async () => {
    const { editor, el, seen } = await mountedTwo();
    await arrive('/b.mid', file(['Drums']));
    loadOf('/a.mid').fail(new Error('404'));
    await tick(3);
    expect(seen).toEqual(['error /a.mid 0', 'ready /b.mid 1']);
    expect(names(editor)).toEqual(['Drums']);
    expect(editor.canPlay).toBe(true);
    el.retry();
    await tick(3);
    await arrive('/a.mid');
    expect(names(editor)).toEqual(['Piano', 'Bass', 'Drums']);
  });

  it('retry() does nothing while it loads or once it has', async () => {
    const { el } = await mounted(FILE);
    el.retry();
    await tick(3);
    expect(loads).toHaveLength(1);
    await arrive('/a.mid');
    el.retry();
    await tick(3);
    expect(loads).toHaveLength(1);
  });

  it('is one whose tempo the song refuses, with no track left', async () => {
    const { editor, seen } = await mounted(
      '<daw-midi-file src="/a.mid" musical-time="replace"></daw-midi-file>'
    );
    const spy = vi.spyOn(editor.arrangement, 'setMusicalTime').mockImplementation(() => {
      throw new Error('playing');
    });
    await arrive('/a.mid');
    expect(names(editor)).toEqual([]);
    expect(seen).toEqual(['error /a.mid 0']);
    spy.mockRestore();
  });
});

describe('its place', () => {
  it('is where the element is among the tracks', async () => {
    const { editor } = await mounted(track('A') + FILE + track('B'));
    await arrive('/a.mid');
    expect(names(editor)).toEqual(['A', 'Piano', 'Bass', 'B']);
    editor.querySelector('daw-midi-file')!.insertAdjacentHTML('afterend', track('C'));
    await tick(3);
    expect(names(editor)).toEqual(['A', 'Piano', 'Bass', 'C', 'B']);
    editor.querySelector('daw-midi-file')!.insertAdjacentHTML('beforebegin', track('D'));
    await tick(3);
    expect(names(editor)).toEqual(['A', 'D', 'Piano', 'Bass', 'C', 'B']);
  });

  it('follows a move of the element, as one undo step', async () => {
    const { editor, el } = await mounted(track('A') + FILE + track('B'));
    await arrive('/a.mid');
    editor.append(el);
    await tick(3);
    expect(names(editor)).toEqual(['A', 'B', 'Piano', 'Bass']);
    expect(loads).toHaveLength(1);
    editor.undo();
    expect(names(editor)).toEqual(['A', 'Piano', 'Bass', 'B']);
    expect(editor.canUndo).toBe(false);
  });

  it('is the new one when the element moves while it loads', async () => {
    const { editor, el } = await mounted(FILE + track('A'));
    editor.append(el);
    await tick(3);
    await arrive('/a.mid');
    expect(names(editor)).toEqual(['A', 'Piano', 'Bass']);
    expect(loads).toHaveLength(1);
  });

  it('follows a move made while the editor is out of the page', async () => {
    const { editor, el } = await mounted(FILE + track('A'));
    await arrive('/a.mid');
    editor.remove();
    editor.append(el);
    document.body.append(editor);
    await tick(3);
    expect(names(editor)).toEqual(['A', 'Piano', 'Bass']);
    expect(loads).toHaveLength(1);
  });
});

describe('taking the element out', () => {
  it('takes its tracks out for good, one the user removed too', async () => {
    const { editor, el } = await mounted(track('A') + FILE);
    await arrive('/a.mid');
    const [piano] = el.trackIds;
    editor.removeTrack(piano);
    expect(names(editor)).toEqual(['A', 'Bass']);
    expect(el.trackIds).toHaveLength(2);
    editor.undo();
    expect(names(editor)).toEqual(['A', 'Piano', 'Bass']);
    editor.redo();
    el.remove();
    await tick(3);
    expect(names(editor)).toEqual(['A']);
    expect(el.trackIds).toEqual([]);
    editor.undo();
    expect(names(editor)).toEqual(['A']);
  });

  it('ends its load', async () => {
    const { editor, el, seen } = await mounted(FILE);
    el.remove();
    await tick(3);
    expect(loadOf('/a.mid').options.signal.aborted).toBe(true);
    expect(editor.canPlay).toBe(true);
    await arrive('/a.mid');
    expect(names(editor)).toEqual([]);
    expect(seen).toEqual([]);
  });

  it('lets the file after it in', async () => {
    const { editor, el } = await mountedTwo();
    await arrive('/b.mid', file(['Drums']));
    el.remove();
    await tick(3);
    expect(names(editor)).toEqual(['Drums']);
  });

  it('counts at the reconnect when the editor is out of the page', async () => {
    const { editor, el } = await mounted(FILE + track('A'));
    await arrive('/a.mid');
    editor.remove();
    el.remove();
    await tick(3);
    expect(names(editor)).toEqual(['Piano', 'Bass', 'A']);
    document.body.append(editor);
    await tick(3);
    expect(names(editor)).toEqual(['A']);
  });

  it('and putting it back loads the file again', async () => {
    const { editor, el } = await mounted(FILE);
    await arrive('/a.mid');
    el.remove();
    await tick(3);
    editor.append(el);
    await tick(3);
    expect(loads).toHaveLength(2);
    await arrive('/a.mid');
    expect(names(editor)).toEqual(['Piano', 'Bass']);
  });

  it('from inside the entry of its tracks leaves none of them', async () => {
    const { editor, el, seen } = await mounted(FILE);
    const { arrangement } = editor;
    const stop = arrangement.subscribe(() => {
      if (arrangement.getTracks().length === 0) return;
      stop();
      el.remove();
    });
    await arrive('/a.mid');
    await tick(3);
    expect(names(editor)).toEqual([]);
    expect(seen).toEqual([]);
  });
});

describe('a change of its attributes', () => {
  it('loads the new file while the first one loads', async () => {
    const { editor, el } = await mounted(FILE);
    el.src = '/b.mid';
    await tick(3);
    expect(loadOf('/a.mid').options.signal.aborted).toBe(true);
    await arrive('/a.mid');
    expect(names(editor)).toEqual([]);
    await arrive('/b.mid', file(['Drums']));
    expect(names(editor)).toEqual(['Drums']);
  });

  it('changes nothing once it has loaded, with a warning', async () => {
    const { editor, el } = await mounted(FILE);
    await arrive('/a.mid');
    el.src = '/b.mid';
    await tick(3);
    expect(loads).toHaveLength(1);
    expect(names(editor)).toEqual(['Piano', 'Bass']);
    expect(warnings().join()).toContain('"/a.mid" has loaded');
  });

  it('loads one that failed', async () => {
    const { editor, el } = await mounted(FILE);
    loadOf('/a.mid').fail(new Error('404'));
    await tick(3);
    el.src = '/b.mid';
    await tick(3);
    await arrive('/b.mid', file(['Drums']));
    expect(names(editor)).toEqual(['Drums']);
  });

  it('a start that is no time is ignored', async () => {
    const { el } = await mounted('<daw-midi-file start="-1"></daw-midi-file>');
    expect(el.start).toBe(0);
    expect(warnings().join()).toContain('<daw-midi-file>');
  });
});

describe('an arrangement handed in', () => {
  it('makes the file wait, also one that loads', async () => {
    const { editor } = await mounted(FILE);
    const app = createArrangement({ tracks: [] });
    editor.arrangement = app;
    await tick(3);
    expect(editor.canPlay).toBe(true);
    await arrive('/a.mid');
    editor.insertAdjacentHTML('beforeend', FILE.replace('a.mid', 'b.mid'));
    await tick(3);
    expect(loads).toHaveLength(1);
    expect(app.getTracks()).toEqual([]);
    (editor as { arrangement: unknown }).arrangement = null;
    await tick(3);
    expect(names(editor)).toEqual(['Piano', 'Bass']);
    await arrive('/b.mid', file(['Drums']));
    expect(names(editor)).toEqual(['Piano', 'Bass', 'Drums']);
  });

  it('keeps its own tracks when the element goes', async () => {
    const { editor, el } = await mounted(FILE);
    await arrive('/a.mid');
    const app = createArrangement({ tracks: [] });
    editor.arrangement = app;
    el.remove();
    await tick(3);
    (editor as { arrangement: unknown }).arrangement = null;
    await tick(3);
    expect(names(editor)).toEqual([]);
  });
});

it('a load that ends while the editor is out of the page enters at the reconnect', async () => {
  const { editor } = await mounted(FILE);
  editor.remove();
  await arrive('/a.mid');
  expect(names(editor)).toEqual([]);
  document.body.append(editor);
  (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
  await tick(3);
  expect(names(editor)).toEqual(['Piano', 'Bass']);
});
