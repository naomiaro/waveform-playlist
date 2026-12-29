// MIDI clips that name a file: the arrangement loads the notes, and every state
// it holds gets the loaded clip, as for audio.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIP_TIME_LIMIT_SECONDS,
  beatUnits,
  createTrack,
  isLoadingClip,
  isMidiClip,
} from '@waveform-playlist/core';
import type { LoadingMidiClip, MidiClip, NewMidiClip, NewTrack } from '@waveform-playlist/core';
import { EditorEngine, createArrangement } from '../index';
import type { Arrangement, LoadMidiSource, MidiSource } from '../index';
import { recordingAdapter } from './helpers/recordingAdapter';

const note = (startBeat: number, durationBeats = 1) => ({
  midi: 60,
  name: 'C4',
  startBeat,
  durationBeats,
  velocity: 1,
});
const PIANO = { name: 'Piano', notes: [note(0), note(3)], channel: 0, programNumber: 4 };
const BASS = { name: 'Bass', notes: [note(0), note(7)], channel: 1, programNumber: 33 };
const FILE: MidiSource = { tracks: [PIANO, BASS] };

const loading = (id: string, extra: Partial<LoadingMidiClip> = {}): LoadingMidiClip => ({
  kind: 'midi',
  id,
  src: '/song.mid',
  midiTrack: 0,
  ...extra,
});
const track = (clips: NewTrack['clips'], id = 'M'): NewTrack => ({
  ...createTrack({ name: id, kind: 'midi' }),
  id,
  clips,
});

/** An engine with an adapter: loads start with it. */
const newEngine = (arrangement: Arrangement) =>
  new EditorEngine({ arrangement, adapter: recordingAdapter() });

/** A loader whose loads the test settles, by source. */
function heldLoads() {
  const calls: { src: unknown; signal: AbortSignal; stallTimeout?: number }[] = [];
  const settle = new Map<unknown, { ok(file: MidiSource): void; fail(error: Error): void }>();
  const loadMidiSource: LoadMidiSource = (src, { signal, stallTimeout }) => {
    calls.push({ src, signal, stallTimeout });
    return new Promise((resolve, reject) => settle.set(src, { ok: resolve, fail: reject }));
  };
  const flush = () => new Promise<void>((done) => setTimeout(done, 0));
  return {
    calls,
    loadMidiSource,
    flush,
    async arrive(file: MidiSource = FILE, src: unknown = '/song.mid') {
      settle.get(src)!.ok(file);
      await flush();
    },
    async fail(message: string, src: unknown = '/song.mid') {
      settle.get(src)!.fail(new Error(message));
      await flush();
    },
  };
}

async function setup(clips: NewTrack['clips'], bpm?: number) {
  const loads = heldLoads();
  const arrangement = createArrangement({
    tracks: [track(clips)],
    loadMidiSource: loads.loadMidiSource,
    musicalTime: bpm ? { tempos: [{ beat: 0, bpm }], meters: [] } : undefined,
  });
  const engine = newEngine(arrangement);
  await loads.flush();
  return { arrangement, engine, ...loads };
}
const clipsOf = (arrangement: Arrangement) => arrangement.getTracks()[0].clips as MidiClip[];
const beatsOf = (arrangement: Arrangement) =>
  clipsOf(arrangement).map((c) => [c.startBeat, c.durationBeats]);
const stateOf = (arrangement: Arrangement, src = '/song.mid') =>
  arrangement.sources.getSnapshot().sources.get(src);
const setBpm = (arrangement: Arrangement, bpm: number) =>
  arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm }], meters: [] });

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
const warnings = (): string[] => warn.mock.calls.map((call: unknown[]) => String(call[0]));
afterEach(() => {
  warn.mockRestore();
});

describe('a MIDI clip that names a file', () => {
  it('is a pending source, and becomes a clip with the notes of its track', async () => {
    const { arrangement, arrive, calls } = await setup([
      loading('a', { midiTrack: 1, startBeat: 4, name: 'Low', color: 'red' }),
    ]);
    expect(stateOf(arrangement)?.status).toBe('pending');
    expect(isLoadingClip(clipsOf(arrangement)[0])).toBe(true);

    await arrive();
    const [clip] = clipsOf(arrangement);
    expect(clip).toMatchObject({
      id: 'a',
      name: 'Low',
      color: 'red',
      startBeat: 4,
      durationBeats: 8,
      midiChannel: 1,
      midiProgram: 33,
      start: 2,
      duration: 4,
    });
    expect(clip.midiNotes).toEqual(BASS.notes);
    expect('src' in clip || 'kind' in clip || 'midiTrack' in clip).toBe(false);
    expect(arrangement.sources.getSnapshot().sources.size).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it('keeps its own channel, program and length', async () => {
    const { arrangement, arrive } = await setup([
      loading('a', { midiChannel: 0, midiProgram: 0, durationBeats: 2, offsetBeats: 1 }),
    ]);
    await arrive();
    expect(clipsOf(arrangement)[0]).toMatchObject({
      midiChannel: 0,
      midiProgram: 0,
      durationBeats: 2,
      offsetBeats: 1,
    });
  });

  it('is at least a quarter note long', async () => {
    const { arrangement, arrive } = await setup([loading('a')]);
    await arrive({ tracks: [{ ...PIANO, notes: [note(0, 0.25)] }] });
    expect(beatsOf(arrangement)).toEqual([[0, 1]]);
  });

  it('loads a file once for all its clips', async () => {
    const { arrangement, arrive, calls } = await setup([
      loading('a'),
      loading('b', { midiTrack: 1, startBeat: 8 }),
    ]);
    await arrive();
    expect(calls).toHaveLength(1);
    expect(clipsOf(arrangement).map((c) => c.midiNotes)).toEqual([PIANO.notes, BASS.notes]);
  });

  it('is refused on an audio track', () => {
    const arrangement = createArrangement();
    const wrong = { ...track([loading('a')]), kind: 'audio' as const };
    expect(() => arrangement.addTrack(wrong)).toThrow(/is a midi clip/);
  });

  it.each([-1, 1.5, NaN, '1'])('refuses the track number %s', (midiTrack) => {
    const arrangement = createArrangement();
    expect(() =>
      arrangement.addTrack(track([loading('a', { midiTrack: midiTrack as number })]))
    ).toThrow(/midiTrack must be a whole number/);
  });

  it('refuses a start that is no beat, as a loaded clip does', () => {
    const arrangement = createArrangement();
    expect(() => arrangement.addTrack(track([loading('a', { startBeat: -1 })]))).toThrow(
      /startBeat/
    );
  });
});

describe('when it loads', () => {
  it('waits for an engine, and stops when the engine goes', async () => {
    const loads = heldLoads();
    const arrangement = createArrangement({
      tracks: [track([loading('a')])],
      loadMidiSource: loads.loadMidiSource,
    });
    await loads.flush();
    expect(loads.calls).toHaveLength(0);

    const engine = newEngine(arrangement);
    await loads.flush();
    expect(loads.calls).toHaveLength(1);
    engine.dispose();
    expect(loads.calls[0].signal.aborted).toBe(true);
    expect(stateOf(arrangement)?.status).toBe('pending');

    newEngine(arrangement);
    await loads.flush();
    expect(loads.calls).toHaveLength(2);
  });

  it('fetches nothing for an engine that is gone at once', async () => {
    const loads = heldLoads();
    const arrangement = createArrangement({
      tracks: [track([loading('a')])],
      loadMidiSource: loads.loadMidiSource,
    });
    newEngine(arrangement).dispose();
    await loads.flush();
    expect(loads.calls).toHaveLength(0);
    newEngine(arrangement);
    await loads.flush();
    expect(loads.calls).toHaveLength(1);
  });

  it('keeps the first ready back until the notes are there', async () => {
    const { arrangement, arrive } = await setup([loading('a')]);
    expect(arrangement.canPlay).toBe(false);
    await arrive();
    expect(arrangement.canPlay).toBe(true);
  });

  it('gives the loader the stall limit, and fails a load that takes too long', async () => {
    const seen: (number | undefined)[] = [];
    const arrangement = createArrangement({
      tracks: [track([loading('a')])],
      sourceTimeout: 5,
      sourceStallTimeout: 1234,
      loadMidiSource: (_src, { stallTimeout }) => {
        seen.push(stallTimeout);
        return new Promise(() => {});
      },
    });
    newEngine(arrangement);
    await vi.waitFor(() => expect(stateOf(arrangement)?.status).toBe('failed'));
    expect(stateOf(arrangement)?.error?.name).toBe('TimeoutError');
    expect(seen).toEqual([1234]);
  });
});

describe('what fails', () => {
  it('a file: the clip stays, and retry() loads it again', async () => {
    const { arrangement, fail, arrive, flush } = await setup([loading('a')]);
    await fail('gone');
    expect(stateOf(arrangement)).toMatchObject({ status: 'failed', error: { message: 'gone' } });
    expect(isLoadingClip(clipsOf(arrangement)[0])).toBe(true);
    expect(arrangement.canPlay).toBe(true);

    arrangement.retry('/song.mid');
    await flush();
    await arrive();
    expect(isMidiClip(clipsOf(arrangement)[0])).toBe(true);
  });

  it('a clip with no loader: at once, naming the option', async () => {
    const arrangement = createArrangement({ tracks: [track([loading('a')])] });
    newEngine(arrangement);
    await vi.waitFor(() => expect(stateOf(arrangement)?.status).toBe('failed'));
    expect(stateOf(arrangement)?.error?.message).toMatch(/loadMidiSource/);
    expect(arrangement.canPlay).toBe(true);
  });

  it('a number the file does not have, with the list; its other clips load', async () => {
    const { arrangement, arrive } = await setup([
      loading('a', { midiTrack: 5 }),
      loading('b', { startBeat: 8 }),
    ]);
    await arrive();
    const { status, error } = stateOf(arrangement)!;
    expect(status).toBe('failed');
    expect(error?.message).toContain('clip "a"');
    expect(error?.message).toContain('0 "Piano", 1 "Bass"');
    expect(isMidiClip(clipsOf(arrangement)[1])).toBe(true);
  });

  it('a file with no notes', async () => {
    const { arrangement, arrive } = await setup([loading('a')]);
    await arrive({ tracks: [] });
    expect(stateOf(arrangement)?.error?.message).toMatch(/has no notes/);
  });
});

describe('without a track number', () => {
  const unnamed = loading('a', { midiTrack: undefined });

  it('takes the first track and warns once with the list', async () => {
    const { arrangement, arrive } = await setup([unnamed]);
    // Another object of the clip in the undo state.
    arrangement.updateTrack('M', (t) => ({ ...t, clips: t.clips.map((c) => ({ ...c })) }));
    await arrive();
    expect(clipsOf(arrangement)[0].midiNotes).toEqual(PIANO.notes);
    const said = warnings().filter((t) => t.includes('Piano'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('/song.mid has 2 tracks with notes: 0 "Piano", 1 "Bass"');
    expect(said[0]).toContain('midi-track');
  });

  it('says nothing for a file with one track, or when 0 is given', async () => {
    const one = await setup([unnamed]);
    await one.arrive({ tracks: [PIANO] });
    const given = await setup([loading('b', { midiTrack: 0 })]);
    await given.arrive();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('while it loads', () => {
  it('stays on its beats at another tempo, with and without a length', async () => {
    const { arrangement, arrive } = await setup([
      loading('a', { start: 1, duration: 1 }),
      loading('b', { startBeat: 8 }),
    ]);
    expect(beatsOf(arrangement)).toEqual([
      [2, 2],
      [8, undefined],
    ]);
    setBpm(arrangement, 60);
    expect(clipsOf(arrangement).map((c) => [c.start, c.duration])).toEqual([
      [2, 2],
      [8, undefined],
    ]);
    await arrive();
    expect(beatsOf(arrangement)).toEqual([
      [2, 2],
      [8, 4],
    ]);
    expect(clipsOf(arrangement)[1]).toMatchObject({ start: 8, duration: 4 });
  });

  it('is cut on the beat where the next clip starts, with one warning', async () => {
    for (const bpm of [110, 120, 130.7]) {
      warn.mockClear();
      const { arrangement, arrive } = await setup(
        [
          loading('a', { startBeat: 1 }),
          { id: 'next', midiNotes: [note(0)], startBeat: 3 } as NewMidiClip,
        ],
        bpm
      );
      setBpm(arrangement, bpm * 1.37);
      await arrive();
      expect(beatsOf(arrangement)).toEqual([
        [1, 2],
        [3, 1],
      ]);
      expect(warnings().filter((t) => t.includes('cut where it starts'))).toHaveLength(1);
    }
  });

  it('refuses a tempo that would put its end past the limit of clip times', async () => {
    const { arrangement } = await setup([
      loading('a', { startBeat: 1, durationBeats: CLIP_TIME_LIMIT_SECONDS }),
    ]);
    expect(() => setBpm(arrangement, 40)).toThrow(/clip "a"/);
    expect(clipsOf(arrangement)[0].start).toBe(0.5);
  });

  it('is one object in every state, also when it is cut', async () => {
    const { arrangement, arrive } = await setup([
      loading('a'),
      { id: 'next', midiNotes: [note(0)], startBeat: 2 } as NewMidiClip,
    ]);
    arrangement.updateTrack('M', (t) => ({ ...t, name: 'Other' }));
    await arrive();
    const [now] = clipsOf(arrangement);
    expect(now.durationBeats).toBe(2);
    arrangement.undo();
    expect(clipsOf(arrangement)[0]).toBe(now);
  });

  it.each([110, 120, 173.3])(
    'is a neighbour an edit stops at, on the beat, at %s bpm',
    async (bpm) => {
      const { arrangement, engine } = await setup(
        [
          { id: 'first', midiNotes: [note(0)], startBeat: 0 } as NewMidiClip,
          loading('a', { startBeat: 7 / 3 }),
        ],
        bpm
      );
      engine.moveClip('first', 10);
      const [first, next] = clipsOf(arrangement);
      expect(beatUnits(first.startBeat!) + beatUnits(1)).toBe(beatUnits(next.startBeat!));
    }
  );

  it('is loaded in the undo states too, and an undo loads nothing again', async () => {
    const { arrangement, arrive, calls } = await setup([loading('a')]);
    arrangement.updateTrack('M', (t) => ({ ...t, name: 'Other' }));
    arrangement.updateTrack('M', (t) => ({ ...t, clips: [] }));
    await arrive();
    expect(clipsOf(arrangement)).toHaveLength(0);
    arrangement.undo();
    expect(isMidiClip(clipsOf(arrangement)[0])).toBe(true);
    arrangement.undo();
    expect(isMidiClip(clipsOf(arrangement)[0])).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it('can be given notes, and an undo brings back the clip that loads', async () => {
    const { arrangement, arrive } = await setup([loading('a')]);
    arrangement.updateTrack('M', (t) => ({
      ...t,
      clips: [{ id: 'a', midiNotes: [note(0)], startBeat: 0 } as never],
    }));
    expect(isMidiClip(clipsOf(arrangement)[0])).toBe(true);
    arrangement.undo();
    expect(isLoadingClip(clipsOf(arrangement)[0])).toBe(true);
    await arrive();
    expect(clipsOf(arrangement)[0].midiNotes).toEqual(PIANO.notes);
  });

  it('is failed when the audio of the same file failed, before its notes are there', async () => {
    const loads = heldLoads();
    const arrangement = createArrangement({
      loadMidiSource: loads.loadMidiSource,
      loadSource: () => Promise.reject(new Error('no audio')),
      tracks: [
        track([loading('a')]),
        { ...createTrack({ name: 'A' }), id: 'A', clips: [{ id: 'x', src: '/song.mid' }] },
      ],
    });
    newEngine(arrangement);
    await loads.flush();
    expect(stateOf(arrangement)).toMatchObject({
      status: 'failed',
      error: { message: 'no audio' },
    });
  });

  it('is pending while either kind of a file is, and failed when either failed', async () => {
    const loads = heldLoads();
    let decoded: (buffer: AudioBuffer) => void = () => {};
    const arrangement = createArrangement({
      loadMidiSource: loads.loadMidiSource,
      loadSource: () => new Promise((resolve) => (decoded = resolve)),
      tracks: [
        // A second clip that names no track of the file keeps it named once it is loaded.
        track([loading('a'), loading('b', { midiTrack: 5, startBeat: 9 })]),
        { ...createTrack({ name: 'A' }), id: 'A', clips: [{ id: 'x', src: '/song.mid' }] },
      ],
    });
    newEngine(arrangement);
    await loads.flush();
    expect(stateOf(arrangement)?.status).toBe('pending');
    await loads.arrive({ tracks: [PIANO, BASS] });
    expect(stateOf(arrangement)?.status).toBe('failed');
    expect(isMidiClip(clipsOf(arrangement)[0])).toBe(true);
    // The clip that fits no track goes: the audio is still on its way.
    arrangement.removeClip('b', { undoable: false });
    expect(stateOf(arrangement)?.status).toBe('pending');
    decoded({ sampleRate: 48000, length: 48000, duration: 1, numberOfChannels: 1 } as AudioBuffer);
    await loads.flush();
    expect(stateOf(arrangement)?.status).toBe('loaded');
  });
});

describe('a loading clip of unknown length', () => {
  const NEXT = {
    id: 'next',
    midiNotes: [note(0), note(5)],
    startBeat: 8,
    offsetBeats: 0,
  } as NewMidiClip;

  it.each([1, 60, 110, 120, 999])(
    'holds its start at %s bpm: nothing goes over it',
    async (bpm) => {
      for (const edit of ['move', 'trim']) {
        const next = edit === 'move' ? NEXT : { ...NEXT, offsetBeats: 40, midiNotes: [note(50)] };
        const { arrangement, arrive } = await setup([loading('a', { startBeat: 2 }), next], bpm);
        if (edit === 'move') arrangement.moveClip('next', -100_000);
        else arrangement.trimClip('next', 'left', -100_000);
        const [a, b] = clipsOf(arrangement).map(({ startBeat }) => beatUnits(startBeat!));
        expect(b - a).toBe(1);
        await arrive();
        expect(beatUnits(clipsOf(arrangement)[0].durationBeats!)).toBe(1);
        expect(() => arrangement.setTracks(arrangement.getTracks())).not.toThrow();
      }
    }
  );
});

it('a loading clip whose length is known is a neighbour of that length', async () => {
  const { arrangement } = await setup([
    loading('a', { startBeat: 2, durationBeats: 3 }),
    { id: 'next', midiNotes: [note(0)], startBeat: 8 } as NewMidiClip,
  ]);
  arrangement.moveClip('next', -100_000);
  expect(clipsOf(arrangement).map(({ id, startBeat }) => [id, startBeat])).toEqual([
    ['a', 2],
    ['next', 5],
  ]);
});

describe('what a loader gives', () => {
  it('has the notes a clip can hold, as a clip given with notes', async () => {
    const { arrangement, arrive } = await setup([loading('a')]);
    await arrive({ tracks: [{ ...PIANO, notes: [note(0), note(1, 0), note(NaN), note(3)] }] });
    expect(clipsOf(arrangement)[0].midiNotes).toEqual([note(0), note(3)]);
    const said = warnings().length;
    expect(said).toBe(2);
    arrangement.updateTrack('M', (t) => ({
      ...t,
      clips: t.clips.map((clip) => ({ ...clip, name: 'Other' })),
    }));
    expect(clipsOf(arrangement)[0].midiNotes).toEqual([note(0), note(3)]);
    expect(warnings()).toHaveLength(said);
  });

  it.each([
    ['null', null],
    ['a list', [PIANO]],
    ['a track with no list of notes', { tracks: [{ name: 'Piano' }] }],
    ['no track', { tracks: [null] }],
  ])('%s fails the source, and the song goes on', async (_, file) => {
    const { arrangement, arrive, flush } = await setup([loading('a')]);
    await arrive(file as unknown as MidiSource);
    const state = stateOf(arrangement);
    expect(state?.status).toBe('failed');
    expect(state?.error?.message).toContain('loadMidiSource gave no MIDI file for /song.mid');
    expect(arrangement.canPlay).toBe(true);
    arrangement.addTrack(track([], 'Other'));
    await flush();
    expect(arrangement.getTracks()).toHaveLength(2);
    expect(warnings()).toEqual([]);
  });

  it('too long for the limit of clip times fails it too, and the track can be edited', async () => {
    const { arrangement, arrive } = await setup([
      loading('a', { start: CLIP_TIME_LIMIT_SECONDS - 100 }),
    ]);
    await arrive({ tracks: [{ ...PIANO, notes: [note(0, 1e6)] }] });
    expect(stateOf(arrangement)?.error?.message).toMatch(/clip "a": the end .* must be less than/);
    arrangement.updateTrack('M', (t) => ({ ...t, name: 'Other' }));
    expect(arrangement.getTracks()[0].name).toBe('Other');
  });
});

it('a clip from a file is held as one given with notes', async () => {
  const { arrangement, arrive } = await setup([
    loading('a', { duration: 2, gain: 3, fadeIn: { duration: 1 } } as object),
    loading('b', { startBeat: 8 }),
    // Cuts the one before it.
    { id: 'c', midiNotes: [note(0)], startBeat: 10 } as NewMidiClip,
  ]);
  const whileLoading = arrangement.getTracks();
  setBpm(arrangement, 60);
  // Its seconds are of the tempo before: nobody changed them.
  arrangement.setTracks(whileLoading);
  expect(warnings()).toEqual([]);
  await arrive();
  expect(clipsOf(arrangement)[0]).not.toHaveProperty('gain');
  expect(clipsOf(arrangement)[0]).not.toHaveProperty('fadeIn');
  expect(clipsOf(arrangement)[1].durationBeats).toBe(2);
  const before = arrangement.getTracks();
  setBpm(arrangement, 90);
  warn.mockClear();
  arrangement.setTracks(before);
  expect(warnings()).toEqual([]);
});

it('a start changed beside the beat of a clip that loads is not read, with the warning of a loaded one', async () => {
  const { arrangement } = await setup([loading('a', { startBeat: 4 })]);
  arrangement.updateTrack('M', (t) => ({
    ...t,
    clips: t.clips.map((clip) => ({ ...clip, start: 9 })),
  }));
  expect(clipsOf(arrangement)[0].startBeat).toBe(4);
  expect(warnings()).toHaveLength(1);
  expect(warnings()[0]).toContain('startBeat');
  expect(warnings()[0]).not.toContain("timebase to 'seconds'");
});

it('an edit of a clip that loads says that its notes are awaited', async () => {
  const { arrangement } = await setup([loading('a')]);
  expect(arrangement.moveClip('a', 1)).toBe(0);
  expect(warnings()[0]).toContain('cannot be edited until its notes have loaded');
});
