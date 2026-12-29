// A MIDI clip that names its file (#1234): the arrangement loads the notes, and
// the element, the events and the calls behave as for an audio clip that loads.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { createArrangement, type Arrangement, type MidiSource } from '@waveform-playlist/engine';

vi.mock('@dawcore/midi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dawcore/midi')>()),
  loadMidiSource: vi.fn(),
}));
import { loadMidiSource } from '@dawcore/midi';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawMidiClipElement } from '../elements/daw-midi-clip';
import type { DawTrackElement } from '../elements/daw-track';

const note = (startBeat: number, durationBeats = 1) => ({
  midi: 60,
  name: 'C4',
  startBeat,
  durationBeats,
  velocity: 1,
});
const FILE: MidiSource = {
  tracks: [
    { name: 'Piano', notes: [note(0), note(3)], channel: 0, programNumber: 4 },
    { name: 'Bass', notes: [note(0), note(7)], channel: 1, programNumber: 33 },
  ],
};
const ONE: MidiSource = { tracks: [FILE.tracks[0]] };
const NOTES = [note(1)];

const load = loadMidiSource as Mock;
let settles: { src: string; ok(file: MidiSource): void; fail(error: Error): void }[];
let warn: ReturnType<typeof vi.spyOn>;
let editors: DawEditorElement[];

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  settles = [];
  editors = [];
  load
    .mockReset()
    .mockImplementation(
      (src: string) => new Promise((ok, fail) => settles.push({ src, ok, fail }))
    );
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  for (const editor of editors) editor.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const events = (editor: HTMLElement) => {
  const seen: { type: string; clipId?: string; error?: Error }[] = [];
  for (const type of ['daw-clip-ready', 'daw-clip-error', 'daw-track-ready', 'daw-track-error']) {
    editor.addEventListener(type, (e) => seen.push({ type, ...(e as CustomEvent).detail }));
  }
  return seen;
};
async function mounted(html = '', adapter?: null) {
  const editor = await mountEditor({
    html,
    ...(adapter === null && { adapter }),
    before: (el) => void editors.push(el),
  });
  const seen = events(editor);
  await tick(3);
  return {
    editor,
    seen,
    clip: editor.querySelector('daw-midi-clip') as DawMidiClipElement,
    track: editor.querySelector('daw-track') as DawTrackElement,
  };
}
const arrive = async (file: MidiSource = FILE, index = settles.length - 1) => {
  settles[index].ok(file);
  await tick(3);
};
const inTrack = (clip: string) => `<daw-track kind="midi" name="T">${clip}</daw-track>`;
const held = (editor: DawEditorElement, track = 0) =>
  (editor.arrangement as Arrangement).getTracks()[track].clips;
const warnings = (): string[] => warn.mock.calls.map((call: unknown[]) => String(call[0]));

describe('<daw-midi-clip src>', () => {
  it('loads its track of the file, and is live like any other clip', async () => {
    const { editor, clip, seen, track } = await mounted(
      inTrack('<daw-midi-clip src="/song.mid" midi-track="1" start="2"></daw-midi-clip>')
    );
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0][0]).toBe('/song.mid');
    expect(clip.midiNotes).toBeNull();
    expect(clip.midiTrack).toBe(1);
    expect(editor.canPlay).toBe(false);
    expect(editor.tracks[0].clips[0]).toMatchObject({
      kind: 'dom',
      clipId: clip.clipId,
      src: '/song.mid',
      midiTrack: 1,
      midiNotes: [],
      start: 2,
    });
    expect(seen).toEqual([]);

    await arrive();
    expect(clip.midiNotes).toEqual(FILE.tracks[1].notes);
    expect([clip.midiChannel, clip.midiProgram, clip.start, clip.duration]).toEqual([1, 33, 2, 4]);
    expect(clip.name).toBe('');
    expect(editor.canPlay).toBe(true);
    expect(seen).toMatchObject([
      { type: 'daw-clip-ready', clipId: clip.clipId },
      { type: 'daw-track-ready', trackId: track.trackId },
    ]);
    expect(editor.tracks[0].clips[0]).not.toHaveProperty('src');
    expect(editor.canUndo).toBe(false);
    expect(clip.getAttribute('src')).toBe('/song.mid');
    expect(warnings()).toEqual([]);
  });

  it('keeps its own channel and program', async () => {
    const { clip } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" midi-channel="9" midi-program="0"></daw-midi-clip>')
    );
    await arrive(ONE);
    expect([clip.midiChannel, clip.midiProgram]).toEqual([9, 0]);
  });

  it('with no midi-track plays the first and warns with the list; 0 is no warning', async () => {
    const { clip } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid"></daw-midi-clip>') +
        inTrack('<daw-midi-clip src="/a.mid" midi-track="0"></daw-midi-clip>')
    );
    expect(load).toHaveBeenCalledTimes(1);
    await arrive();
    expect(clip.midiNotes).toEqual(FILE.tracks[0].notes);
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toMatch(/0 "Piano", 1 "Bass".*midi-track.*<daw-midi-file>/);
  });

  it('a midi-track that is no whole number of 0 or more is ignored with a warning', async () => {
    const { clip } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" midi-track="1x"></daw-midi-clip>')
    );
    expect(clip.midiTrack).toBeNull();
    expect(warnings()[0]).toMatch(/midi-track.*"1x"/);
    clip.midiTrack = -1;
    expect(clip.midiTrack).toBeNull();
  });

  it('with an empty src is an empty clip', async () => {
    const { clip, editor } = await mounted(inTrack('<daw-midi-clip src=""></daw-midi-clip>'));
    expect(load).not.toHaveBeenCalled();
    expect(clip.midiNotes).toEqual([]);
    expect(editor.canPlay).toBe(true);
  });

  it('notes given beside src count, with one warning', async () => {
    const { editor } = await mounted();
    const track = document.createElement('daw-track');
    track.kind = 'midi';
    const clip = document.createElement('daw-midi-clip');
    clip.src = '/a.mid?token=secret';
    clip.midiNotes = NOTES;
    track.append(clip);
    editor.append(track);
    await tick(3);
    void editor.tracks;
    expect(load).not.toHaveBeenCalled();
    expect(clip.midiNotes).toEqual(NOTES);
    expect(warnings().filter((w) => w.includes('the notes count'))).toHaveLength(1);
    expect(warnings().join()).not.toContain('secret');
  });

  it('a changed src or midi-track on a live clip loads nothing', async () => {
    const { clip } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" midi-track="0"></daw-midi-clip>')
    );
    await arrive();
    clip.src = '/b.mid';
    clip.setAttribute('midi-track', '1');
    await tick(3);
    expect(load).toHaveBeenCalledTimes(1);
    expect(clip.midiNotes).toEqual(FILE.tracks[0].notes);
  });

  it('a clip added to a track that has entered loads', async () => {
    const { editor, track } = await mounted(inTrack(''));
    track.insertAdjacentHTML('beforeend', '<daw-midi-clip src="/a.mid"></daw-midi-clip>');
    await tick(3);
    await arrive(ONE);
    expect((track.querySelector('daw-midi-clip') as DawMidiClipElement).midiNotes).toEqual(
      FILE.tracks[0].notes
    );
    expect(editor.canUndo).toBe(false);
  });

  it('is refused on an audio track', async () => {
    const { seen, editor } = await mounted('<daw-track name="A"></daw-track>');
    editor
      .querySelector('daw-track')!
      .insertAdjacentHTML('beforeend', '<daw-midi-clip src="/a.mid"></daw-midi-clip>');
    await tick(3);
    expect(seen[seen.length - 1]).toMatchObject({ type: 'daw-clip-error' });
    expect(seen[seen.length - 1].error!.message).toMatch(/is a MIDI clip on audio track/);
    expect(load).not.toHaveBeenCalled();
  });
});

describe('a file that fails', () => {
  it('keeps the clip, says so, and retryTrack() loads it again', async () => {
    const { editor, seen, clip, track } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" duration="1"></daw-midi-clip>')
    );
    settles[0].fail(new Error('404'));
    await tick(3);
    expect(seen.map(({ type }) => type)).toEqual(['daw-clip-error', 'daw-track-error']);
    expect(held(editor)).toHaveLength(1);
    expect(editor.canPlay).toBe(true);
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('.placeholder.failed')).not.toBeNull();

    editor.retryTrack(track.trackId);
    await tick(3);
    await arrive(ONE);
    expect(clip.midiNotes).toEqual(FILE.tracks[0].notes);
    expect(seen.map(({ type }) => type).slice(2)).toEqual(['daw-clip-ready', 'daw-track-ready']);
  });

  it('a number the file does not have, with the list', async () => {
    const { seen } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" midi-track="7"></daw-midi-clip>')
    );
    await arrive();
    expect(seen[0].error!.message).toMatch(/no MIDI track 7.*0 "Piano", 1 "Bass"/);
  });
});

describe('while it loads', () => {
  it('takes changes, each one undo step, and the file goes on loading', async () => {
    const { editor, clip } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" midi-track="0"></daw-midi-clip>')
    );
    clip.start = 3;
    clip.name = 'Riff';
    clip.midiProgram = 12;
    expect([clip.start, clip.name, clip.midiProgram, clip.midiNotes]).toEqual([
      3,
      'Riff',
      12,
      null,
    ]);
    editor.undo();
    expect(clip.midiProgram).toBeNull();
    await arrive();
    expect([clip.start, clip.name, clip.midiProgram]).toEqual([3, 'Riff', 4]);
    editor.undo();
    expect([clip.start, clip.name, clip.midiNotes]).toEqual([3, '', FILE.tracks[0].notes]);
    editor.undo();
    expect(editor.canUndo).toBe(false);
    expect(clip.start).toBe(0);
  });

  it('the values it has change nothing', async () => {
    const { editor, clip } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" start="1" duration="2" name="X"></daw-midi-clip>')
    );
    clip.start = 1;
    clip.duration = 2;
    clip.name = 'X';
    clip.midiNotes = null;
    clip.midiChannel = null;
    expect(editor.canUndo).toBe(false);
  });

  it('given notes takes them in place of the file, one undo step', async () => {
    const { editor, clip, seen } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" midi-track="0" start="1"></daw-midi-clip>')
    );
    clip.midiNotes = NOTES;
    await tick();
    expect(clip.midiNotes).toEqual(NOTES);
    expect([clip.start, clip.duration]).toEqual([1, 1]);
    expect(seen.map(({ type }) => type)).toContain('daw-clip-ready');
    // The undo step still names the file, as one with an audio clip that loads does.
    expect(editor.canPlay).toBe(false);
    editor.undo();
    expect(clip.midiNotes).toBeNull();
    expect(editor.canUndo).toBe(false);
    await arrive();
    expect(clip.midiNotes).toEqual(FILE.tracks[0].notes);
  });

  it.each([
    ['a note with no start', [{ midi: 60 }]],
    ['no list', 5],
  ])('given notes that are none (%s) does what a clip with notes does', async (_, notes) => {
    const outcomes: unknown[] = [];
    for (const isLoading of [true, false]) {
      const { editor, clip, seen } = await mounted(
        inTrack('<daw-midi-clip src="/a.mid" midi-track="0"></daw-midi-clip>')
      );
      if (!isLoading) await arrive();
      seen.length = 0;
      warn.mockClear();
      expect(() => (clip.midiNotes = notes as never)).not.toThrow();
      // One that loaded is ready with the notes that are left.
      const failed = seen.filter(({ type }) => type.endsWith('error'));
      outcomes.push([failed.map(({ type }) => type), warnings().length, editor.canUndo]);
      editor.remove();
    }
    expect(outcomes[0]).toEqual(outcomes[1]);
  });

  it('a new offset or length in seconds counts over the beats it had', async () => {
    const { editor, clip } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" midi-track="0" offset="1" duration="2"></daw-midi-clip>')
    );
    clip.offset = 0.5;
    clip.duration = 1;
    expect(held(editor)[0]).toMatchObject({
      offset: 0.5,
      offsetBeats: 1,
      duration: 1,
      durationBeats: 2,
    });
    expect([clip.offset, clip.duration]).toEqual([0.5, 1]);
  });

  it('moves to another MIDI track, and is refused by an audio one', async () => {
    const { editor, clip } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" midi-track="0"></daw-midi-clip>') +
        inTrack('') +
        '<daw-track name="A"></daw-track>'
    );
    const [, midi, audio] = editor.querySelectorAll('daw-track');
    midi.append(clip);
    await tick(3);
    expect([held(editor, 0).length, held(editor, 1).length]).toEqual([0, 1]);
    audio.append(clip);
    await tick(3);
    expect([held(editor, 1).length, held(editor, 2).length]).toEqual([1, 0]);
    await arrive();
    expect(clip.midiNotes).toEqual(FILE.tracks[0].notes);
  });

  it('updateClip() with another file or track number changes nothing', async () => {
    const { editor, clip } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" midi-track="0"></daw-midi-clip>')
    );
    editor.updateClip(clip.clipId, { src: '/b.mid', midiTrack: 1 });
    expect(editor.canUndo).toBe(false);
    expect(held(editor)[0]).toMatchObject({ src: '/a.mid', midiTrack: 0 });
    await arrive();
    expect(clip.midiNotes).toEqual(FILE.tracks[0].notes);
    editor.updateClip(clip.clipId, { midiTrack: 1 });
    expect(held(editor)[0]).not.toHaveProperty('midiTrack');
  });

  it('taken out, its file is let go of', async () => {
    const { editor, clip } = await mounted(inTrack('<daw-midi-clip src="/a.mid"></daw-midi-clip>'));
    clip.remove();
    await tick(3);
    expect(load.mock.calls[0][1].signal.aborted).toBe(true);
    expect(editor.canPlay).toBe(true);
  });

  it('a reconnect with a new adapter loads it again', async () => {
    const { editor, clip } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" midi-track="0"></daw-midi-clip>')
    );
    editor.remove();
    await tick(3);
    document.body.append(editor);
    (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
    await tick(3);
    await arrive();
    expect(clip.midiNotes).toEqual(FILE.tracks[0].notes);
    expect(held(editor)).toHaveLength(1);
  });

  it('is drawn when its length is known', async () => {
    const { editor } = await mounted(
      inTrack('<daw-midi-clip src="/a.mid" duration="2"></daw-midi-clip>')
    );
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelectorAll('.placeholder')).toHaveLength(1);
    await arrive(ONE);
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelectorAll('.placeholder')).toHaveLength(0);
    expect(editor.shadowRoot!.querySelectorAll('daw-piano-roll')).toHaveLength(1);
  });
});

describe('without an element', () => {
  it('addClip() resolves once the notes are there', async () => {
    const { editor } = await mounted();
    const trackId = await editor.addTrack({ kind: 'midi' });
    const added = vi.fn();
    void editor.addClip(trackId, { src: '/a.mid', midiTrack: 1 }).then(added);
    await tick(3);
    expect(added).not.toHaveBeenCalled();
    await arrive();
    expect(added).toHaveBeenCalledWith(held(editor)[0].id);
    expect(held(editor)[0]).toMatchObject({ midiNotes: FILE.tracks[1].notes });
  });

  it('addClip() rejects when the file fails, and when the clip goes first', async () => {
    const { editor } = await mounted();
    const trackId = await editor.addTrack({ kind: 'midi' });
    const failing = expect(editor.addClip(trackId, { src: '/a.mid' })).rejects.toThrow('404');
    await tick(3);
    settles[0].fail(new Error('404'));
    await failing;
    editor.removeClip(held(editor)[0].id);
    const going = expect(editor.addClip(trackId, { src: '/b.mid' })).rejects.toThrow(
      /removed before/
    );
    await tick(3);
    editor.removeClip(held(editor)[0].id);
    await going;
  });

  it('addTrack({ clips }) takes one, and midiTrack is refused on an audio track', async () => {
    const { editor } = await mounted();
    await editor.addTrack({ kind: 'midi', clips: [{ src: '/a.mid', midiTrack: 1 }] });
    await tick(3);
    await arrive();
    expect(held(editor)[0]).toMatchObject({ midiNotes: FILE.tracks[1].notes });
    const audio = await editor.addTrack({});
    await expect(editor.addClip(audio, { src: '/a.wav', midiTrack: 1 } as never)).rejects.toThrow(
      /midiTrack is a field of a MIDI clip/
    );
  });

  it('<daw-track kind="midi" src> makes one clip, and a changed src replaces it', async () => {
    const { editor, track } = await mounted(
      '<daw-track kind="midi" src="/a.mid" name="Keys"></daw-track>'
    );
    await arrive();
    expect(held(editor)).toHaveLength(1);
    expect(held(editor)[0]).toMatchObject({ name: 'Keys', midiNotes: FILE.tracks[0].notes });
    expect(warnings()[0]).toContain('0 "Piano", 1 "Bass"');
    track.src = '/b.mid';
    await tick(3);
    expect(settles[settles.length - 1].src).toBe('/b.mid');
    await arrive(ONE);
    expect(held(editor)).toHaveLength(1);
  });
});

it('an arrangement handed in loads with its own loader', async () => {
  const { editor } = await mounted();
  const own = vi.fn(async () => ONE);
  const arrangement = createArrangement({ loadMidiSource: own });
  editor.arrangement = arrangement;
  (editor as unknown as { adapter: unknown }).adapter = makeFakeAdapter().adapter;
  const trackId = await editor.addTrack({ kind: 'midi' });
  await editor.addClip(trackId, { src: '/a.mid' });
  expect(own).toHaveBeenCalledTimes(1);
  expect(load).not.toHaveBeenCalled();
});
