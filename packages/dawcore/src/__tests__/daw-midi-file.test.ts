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

  it('musical-time="region": only where the file plays', async () => {
    const { editor } = await mounted(
      `${track('T')}<daw-midi-file src="/a.mid" start="6" musical-time="region"></daw-midi-file>`
    );
    await arrive('/a.mid', file(['Piano'], 90, 6));
    const { tempos, meters } = editor.arrangement.musicalTime;
    // 6 s at 120 bpm is bar 4; the one-beat note is in a bar of the file's 3/4.
    expect(tempos.map(({ beat, bpm }) => [beat, bpm])).toEqual([
      [0, 120],
      [12, 90],
      [15, 120],
    ]);
    expect(meters.map(({ beat, numerator }) => [beat, numerator])).toEqual([
      [0, 4],
      [12, 3],
      [15, 4],
    ]);
  });

  it.each([
    ['', true],
    ['musical-time="ifUnset"', false],
    ['musical-time="keep"', false],
  ])(
    'beside a track, %s: another tempo than the file has is warned about: %s',
    async (attribute, isSaid) => {
      const { editor } = await mounted(
        `<daw-midi-file src="/a.mid" ${attribute}></daw-midi-file>${track('Own')}`
      );
      await arrive('/a.mid');
      expect(bpm(editor)).toBe(120);
      const messages = warnings().filter((text) => text.includes('a MIDI file is at 90 bpm'));
      expect(messages).toHaveLength(isSaid ? 1 : 0);
    }
  );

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

  it('the load it replaces, or one of an element taken out, says nothing as it ends', async () => {
    const { editor, el, seen } = await mounted(FILE);
    el.src = '/b.mid';
    await tick(3);
    loadOf('/a.mid').fail(new Error('aborted'));
    await tick(3);
    expect(seen).toEqual([]);
    expect(editor.canPlay).toBe(false);
    await arrive('/b.mid', file(['Drums']));
    expect(names(editor)).toEqual(['Drums']);
  });

  it.each([
    ['start', '4'],
    ['musical-time', 'keep'],
  ])('%s changed while it loads, or once parsed, loads it as declared now', async (name, value) => {
    for (const isParsed of [false, true]) {
      const { editor, el } = await mounted(FILE, isParsed ? null : undefined);
      const before = loads.length;
      if (isParsed) await arrive('/a.mid');
      el.setAttribute(name, value);
      if (isParsed) {
        // In the task that lets it in: Lit tells of the change a microtask later.
        (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
      }
      await tick(6);
      expect(names(editor)).toEqual([]);
      expect(loads).toHaveLength(before + 1);
      expect(loadOf('/a.mid').options.start).toBe(name === 'start' ? 4 : 0);
      await arrive('/a.mid');
      expect(names(editor)).toEqual(['Piano', 'Bass']);
      expect(bpm(editor)).toBe(name === 'start' ? 90 : 120);
      editor.remove();
    }
  });

  it.each([[null], [undefined], ['']])(
    'a src set to %s is none: the editor can play and the next file enters',
    async (none) => {
      const { editor, el } = await mountedTwo();
      const first = loadOf('/a.mid');
      (el as { src: unknown }).src = none;
      await tick(3);
      expect(first.options.signal.aborted).toBe(true);
      await arrive('/b.mid', file(['Drums']));
      expect(names(editor)).toEqual(['Drums']);
      expect(editor.canPlay).toBe(true);
    }
  );

  it('a src attribute taken off is none too', async () => {
    const { editor, el } = await mounted(FILE);
    el.removeAttribute('src');
    await tick(3);
    expect(editor.canPlay).toBe(true);
    expect(loads).toHaveLength(1);
  });

  it('made by the handler of its failure goes before the file after it', async () => {
    const { editor, el } = await mountedTwo();
    el.addEventListener('daw-midi-file-error', () => (el.src = '/c.mid'), { once: true });
    await arrive('/b.mid', file(['Drums']));
    loadOf('/a.mid').fail(new Error('404'));
    await tick(6);
    expect(names(editor)).toEqual([]);
    expect(editor.canPlay).toBe(false);
    await arrive('/c.mid');
    expect(names(editor)).toEqual(['Piano', 'Bass', 'Drums']);
    expect(bpm(editor)).toBe(90);
  });

  it('on the next file, made as the first one is ready, counts', async () => {
    const { editor, el, files } = await mountedTwo();
    const [, second] = [...editor.querySelectorAll('daw-midi-file')];
    expect(files).toHaveLength(1);
    el.addEventListener('daw-midi-file-ready', () => (second.src = '/c.mid'));
    await arrive('/b.mid', file(['Drums']));
    await arrive('/a.mid');
    await tick(3);
    expect(names(editor)).toEqual(['Piano', 'Bass']);
    await arrive('/c.mid', file(['Strings']));
    expect(names(editor)).toEqual(['Piano', 'Bass', 'Strings']);
  });

  it('names no query of a URL in its messages', async () => {
    const signed = '<daw-midi-file src="https://a.test/a.mid?token=secret"></daw-midi-file>';
    const { el } = await mounted(signed);
    loads[0].fail(new Error('404'));
    await tick(3);
    el.retry();
    await tick(3);
    loads[1].ok(file(['Piano']));
    await tick(3);
    el.start = 3;
    await tick(3);
    const said = warnings().filter((text) => text.includes('daw-midi-file'));
    expect(said).toHaveLength(2);
    expect(said.join()).toContain('a.mid');
    expect(said.join()).not.toContain('secret');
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

  it.each([true, false])(
    'gone again: a file changed in the same task loads as declared now (parsed: %s)',
    async (isParsed) => {
      const { editor, el } = await mounted(FILE);
      editor.arrangement = createArrangement({ tracks: [] });
      if (isParsed) await arrive('/a.mid');
      const first = loadOf('/a.mid');
      // The editor goes on before Lit tells of the change.
      (editor as { arrangement: unknown }).arrangement = null;
      el.src = '/b.mid';
      await tick(3);
      expect(first.options.signal.aborted).toBe(true);
      expect(names(editor)).toEqual([]);
      await arrive('/b.mid', file(['Drums']));
      expect(names(editor)).toEqual(['Drums']);
      expect(loads).toHaveLength(2);
    }
  );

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

describe('while its tracks enter', () => {
  /** `run` in the middle of the entry of the first track of the file. */
  const onFirstTrack = (editor: DawEditorElement, run: () => void) => {
    const stop = editor.arrangement.subscribe(() => {
      if (editor.arrangement.getTracks().length === 0) return;
      stop();
      run();
    });
  };
  /** The events of the element itself, also once it has left the editor. */
  const heardOn = (el: DawMidiFileElement) => {
    const heard: string[] = [];
    el.addEventListener('daw-midi-file-ready', () => heard.push('ready'));
    el.addEventListener('daw-midi-file-error', () => heard.push('error'));
    return heard;
  };
  const isGoneFor = async (editor: DawEditorElement, el: DawMidiFileElement) => {
    editor.append(el);
    await tick(3);
    expect(loads).toHaveLength(2);
  };

  it('trackIds is still empty', async () => {
    const { editor, el } = await mounted(FILE);
    const counts: number[] = [];
    onFirstTrack(editor, () => counts.push(el.trackIds.length));
    await arrive('/a.mid');
    expect(counts).toEqual([0]);
    expect(el.trackIds).toHaveLength(2);
  });

  it('a removal of the element ends it with no event', async () => {
    const { editor, el } = await mounted(FILE);
    const heard = heardOn(el);
    onFirstTrack(editor, () => el.remove());
    await arrive('/a.mid');
    expect(heard).toEqual([]);
    expect(names(editor)).toEqual([]);
    await isGoneFor(editor, el);
  });

  it('a removal of the element as the song refuses its tempos ends it with no event', async () => {
    const { editor, el } = await mounted(FILE);
    const heard = heardOn(el);
    const spy = vi.spyOn(editor.arrangement, 'setMusicalTime').mockImplementation(() => {
      el.remove();
      throw new Error('playing');
    });
    await arrive('/a.mid');
    spy.mockRestore();
    expect(heard).toEqual([]);
    await isGoneFor(editor, el);
  });

  it('a change of its attributes changes nothing, with the warning', async () => {
    const { editor, el } = await mounted(FILE);
    onFirstTrack(editor, () => {
      el.src = '/b.mid';
      (el as unknown as { performUpdate(): void }).performUpdate();
    });
    await arrive('/a.mid');
    expect(names(editor)).toEqual(['Piano', 'Bass']);
    expect(loads).toHaveLength(1);
    expect(warnings().join()).toContain('"/a.mid" has loaded');
  });

  it('a swap asked for meanwhile comes after all of them', async () => {
    const { editor, seen } = await mounted(FILE);
    const own = editor.arrangement;
    const add = editor._addTrack.bind(editor);
    vi.spyOn(editor, '_addTrack').mockImplementation((...args) => {
      queueMicrotask(() => (editor.arrangement = createArrangement({ tracks: [] })));
      return add(...args);
    });
    await arrive('/a.mid');
    expect(own.getTracks().map((t) => t.name)).toEqual(['Piano', 'Bass']);
    expect(seen).toEqual(['ready /a.mid 2']);
  });
});

it('a move into another editor takes its tracks there', async () => {
  const { editor, el } = await mounted(FILE);
  await arrive('/a.mid');
  const other = await mounted(track('T'));
  other.editor.append(el);
  await tick(3);
  await arrive('/a.mid');
  expect(names(editor)).toEqual([]);
  expect(names(other.editor)).toEqual(['T', 'Piano', 'Bass']);
  expect(el.trackIds).toEqual(
    other.editor.arrangement
      .getTracks()
      .map((t) => t.id)
      .slice(1)
  );
});

it('a move with moveBefore() announces the new place', async () => {
  const { el } = await mounted(FILE);
  const heard = vi.fn();
  el.addEventListener('daw-midi-file-connected', heard);
  el.connectedMoveCallback();
  await tick();
  expect(heard).toHaveBeenCalledTimes(1);
});

it('one that left an editor out of the page hears no failure of its load there', async () => {
  const { editor, el } = await mounted(FILE);
  const left = loadOf('/a.mid');
  editor.remove();
  const other = await mounted('');
  other.editor.append(el);
  await tick(3);
  left.fail(new Error('404'));
  await tick(3);
  expect(other.seen).toEqual([]);
  expect(warnings()).toEqual([]);
  await arrive('/a.mid');
  expect(names(other.editor)).toEqual(['Piano', 'Bass']);
});

it.each([false, true])(
  'an arrangement handed in as its first track enters makes it wait, and it loads again (taken back at once: %s)',
  async (isBack) => {
    const { editor, seen } = await mounted(FILE);
    const own = editor.arrangement;
    const stop = own.subscribe(() => {
      if (own.getTracks().length === 0) return;
      stop();
      editor.arrangement = createArrangement({ tracks: [] });
      if (isBack) (editor as { arrangement: unknown }).arrangement = null;
    });
    await arrive('/a.mid');
    await tick(3);
    expect(own.getTracks()).toEqual([]);
    expect(seen).toEqual([]);
    (editor as { arrangement: unknown }).arrangement = null;
    await tick(3);
    await arrive('/a.mid');
    expect(names(editor)).toEqual(['Piano', 'Bass']);
    expect(seen).toEqual(['ready /a.mid 2']);
  }
);

it('a parsed file outlives a disconnect without an engine', async () => {
  const { editor, seen } = await mounted(FILE, null);
  await arrive('/a.mid');
  editor.remove();
  document.body.append(editor);
  (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
  await tick(3);
  expect(names(editor)).toEqual(['Piano', 'Bass']);
  expect(seen).toEqual(['ready /a.mid 2']);
});

it('a src changed and changed back in one task loads nothing again', async () => {
  const { el } = await mounted(FILE);
  el.src = '/b.mid';
  el.src = '/a.mid';
  await tick(3);
  expect(loads).toHaveLength(1);
});

it('its removal is no undo step, and leaves those there are', async () => {
  const { editor, el } = await mounted(track('A') + FILE);
  await arrive('/a.mid');
  const steps: boolean[] = [];
  el.remove();
  await tick(3);
  steps.push(editor.canUndo);
  editor.querySelector('daw-track')!.name = 'B';
  steps.push(editor.canUndo);
  editor.undo();
  steps.push(editor.canUndo);
  expect(steps).toEqual([false, true, false]);
});

it('its removal is told to the arrangement as that of a <daw-track> is', async () => {
  const { editor, el } = await mounted(FILE + track('A'));
  await arrive('/a.mid', file(['Piano']));
  const told: string[][] = [];
  editor.arrangement.subscribe((change) => told[told.length - 1].push(...Object.keys(change)));
  for (const element of [el, editor.querySelector('daw-track')!]) {
    told.push([]);
    element.remove();
    await tick(3);
  }
  expect(told[0]).toContain('removedTrackIds');
  expect(told[0]).toEqual(told[1]);
});

it('its removal leaves the redo steps of the user', async () => {
  const { editor, el } = await mounted(track('A') + FILE);
  await arrive('/a.mid');
  editor.querySelector('daw-track')!.name = 'B';
  editor.undo();
  el.remove();
  await tick(3);
  expect(names(editor)).toEqual(['A']);
  editor.redo();
  expect(names(editor)).toEqual(['B']);
});

it('its removal during a take on one of its tracks leaves that track', async () => {
  const { editor, el } = await mounted(FILE);
  await arrive('/a.mid');
  const end = editor.arrangement.addTake({
    trackId: el.trackIds[1],
    phase: { getSnapshot: () => 'recording', subscribe: () => () => {} } as never,
    captureStart: () => null,
    stop: async () => {},
  });
  el.remove();
  await tick(3);
  expect(names(editor)).toEqual(['Bass']);
  expect(warnings().join()).toContain('A <daw-midi-file> was taken out of <daw-editor> during');
  end();
});

it('an arrangement that holds a track the user removed from it cannot be handed in', async () => {
  const { editor, el } = await mounted(FILE);
  await arrive('/a.mid');
  const [id] = el.trackIds;
  const [removed] = editor.arrangement.getTracks();
  editor.removeTrack(id);
  expect(() => {
    editor.arrangement = createArrangement({ tracks: [{ ...removed, clips: [] }] });
  }).toThrow(/track id/);
});

it('loads once the own arrangement is back, with no engine too', async () => {
  const { editor } = await mounted('', null);
  editor.arrangement = createArrangement({ tracks: [] });
  editor.insertAdjacentHTML('beforeend', FILE);
  await tick(3);
  expect(loads).toHaveLength(0);
  (editor as { arrangement: unknown }).arrangement = null;
  await tick(3);
  expect(loads).toHaveLength(1);
});

it('one in a nested editor is ignored without a second warning', async () => {
  const { editor } = await mounted('<div></div>');
  const root = editor.querySelector('div')!.attachShadow({ mode: 'open' });
  root.innerHTML = `<daw-editor>${FILE}</daw-editor>`;
  await tick(3);
  expect(loads).toHaveLength(0);
  expect(warnings().join()).not.toContain('outside the light DOM');
});

it('a loadMidi() of a file with no notes finds the song empty while one loads', async () => {
  const { editor } = await mounted(FILE);
  const call = editor.loadMidi('/c.mid');
  await tick(3);
  await arrive('/c.mid', file([], 70));
  await call;
  expect(bpm(editor)).toBe(70);
});

it.each([false, true])(
  'an arrangement handed in as a <daw-track> enters gets none of the page (taken back at once: %s)',
  async (isBack) => {
    const { editor } = await mounted(track('A') + track('B') + track('C'), null);
    const own = editor.arrangement;
    const app = createArrangement({ tracks: [] });
    const stop = own.subscribe(() => {
      if (own.getTracks().length === 0) return;
      stop();
      editor.arrangement = app;
      if (isBack) (editor as { arrangement: unknown }).arrangement = null;
    });
    (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
    await tick(3);
    expect(app.getTracks()).toEqual([]);
    (editor as { arrangement: unknown }).arrangement = null;
    await tick(3);
    expect(names(editor)).toEqual(['A', 'B', 'C']);
    expect(editor.canPlay).toBe(true);
  }
);
