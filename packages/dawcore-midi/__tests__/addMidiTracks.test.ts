import { Midi } from '@tonejs/midi';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tempoOf, timedNotes, type MidiClip, type NewTrack } from '@waveform-playlist/core';
import { attachPlayback, createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { addMidiTracks, loadMidiTracks, type LoadedMidi } from '../src';
import { exampleFile, midiBytes } from './helpers';

afterEach(() => vi.restoreAllMocks());

const load = (options = {}) =>
  loadMidiTracks(
    new Blob([
      midiBytes({
        tempos: [
          [0, 60],
          [960, 90],
        ],
        meters: [[0, 3, 4]],
        beats: [0, 3],
      }),
    ]),
    options
  );

const bpms = ({ musicalTime }: Arrangement) => musicalTime.tempos.map(({ bpm }) => Math.round(bpm));
const ids = (arrangement: Arrangement) => arrangement.getTracks().map(({ id }) => id);

/** A track the arrangement refuses: one it was given already. */
const twice = (loaded: LoadedMidi): LoadedMidi => ({
  ...loaded,
  tracks: [...loaded.tracks, ...loaded.tracks],
});

describe('addMidiTracks', () => {
  it.each(['RedHotChiliPeppers-Otherside', 'RedHotChiliPeppers-ScarTissue'])(
    'an empty song takes the tempos of %s: each note sounds when the file says',
    async (name) => {
      const bytes = exampleFile(name);
      const arrangement = createArrangement();
      addMidiTracks(arrangement, await loadMidiTracks(new Blob([bytes])));
      const { musicalTime } = arrangement;
      const tempo = tempoOf(musicalTime);
      const inFile = new Midi(bytes).tracks.filter(({ notes }) => notes.length > 0);
      expect(arrangement.getTracks()).toHaveLength(inFile.length);
      arrangement.getTracks().forEach((track, i) => {
        const sounding = timedNotes(track.clips[0] as MidiClip, tempo);
        expect(sounding).toHaveLength(inFile[i].notes.length);
        inFile[i].notes.forEach((note, n) => {
          expect(Math.abs(sounding[n].start - note.time)).toBeLessThan(0.001);
        });
      });
    }
  );

  it('an undo takes back the tracks, the next one the tempos; a redo the other way round', async () => {
    const arrangement = createArrangement();
    const loaded = await load();
    addMidiTracks(arrangement, loaded);
    const added = loaded.tracks.map(({ id }) => id);
    const now = () => [bpms(arrangement), ids(arrangement)];
    expect(now()).toEqual([[60, 90], added]);
    arrangement.undo();
    expect(now()).toEqual([[60, 90], []]);
    arrangement.undo();
    expect([...now(), arrangement.canUndo]).toEqual([[], [], false]);
    arrangement.redo();
    expect(now()).toEqual([[60, 90], []]);
    arrangement.redo();
    expect(now()).toEqual([[60, 90], added]);
  });

  it('a file at 120 bpm, undone, leaves a song that takes the next file’s tempos', async () => {
    const arrangement = createArrangement();
    const at120 = new Blob([midiBytes({ tempos: [[0, 120]] })]);
    addMidiTracks(arrangement, await loadMidiTracks(at120));
    arrangement.undo();
    addMidiTracks(arrangement, await load());
    expect(bpms(arrangement)).toEqual([60, 90]);
  });

  it('{ undoable: false } makes no step', async () => {
    const arrangement = createArrangement();
    addMidiTracks(arrangement, await load(), { undoable: false });
    expect(bpms(arrangement)).toEqual([60, 90]);
    expect(arrangement.canUndo).toBe(false);
  });

  it('is a part of the transaction the app has open', async () => {
    const arrangement = createArrangement();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    arrangement.beginTransaction();
    addMidiTracks(arrangement, await load());
    addMidiTracks(arrangement, await load());
    arrangement.commitTransaction();
    expect(ids(arrangement)).toHaveLength(2);
    arrangement.undo();
    arrangement.undo();
    expect([bpms(arrangement), ids(arrangement), arrangement.canUndo]).toEqual([[], [], false]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a song with a track keeps its own', async () => {
    const arrangement = createArrangement({ tracks: (await load()).tracks });
    const before = arrangement.musicalTime;
    addMidiTracks(arrangement, await load());
    expect(arrangement.musicalTime).toBe(before);
  });

  describe('musicalTime: whose tempos and time signatures the song has', () => {
    const SEVEN = { beat: 0, numerator: 7, denominator: 8 };
    const FAST = { beat: 0, bpm: 100 };
    /** `load()` has 60 bpm, 90 from beat 2, in 3/4, at 480 ticks a beat. */
    const after = async (
      own: Partial<Arrangement['musicalTime']>,
      options: Parameters<typeof addMidiTracks>[2] = {}
    ) => {
      const arrangement = createArrangement({ musicalTime: { tempos: [], meters: [], ...own } });
      addMidiTracks(arrangement, await load(), options);
      const { musicalTime } = arrangement;
      return [
        bpms(arrangement),
        musicalTime.meters.map(({ numerator, denominator }) => `${numerator}/${denominator}`),
      ];
    };

    it.each([
      ['nothing set', {}, [60, 90], '3/4'],
      ['a time signature', { meters: [SEVEN] }, [60, 90], '7/8'],
      ['a tempo', { tempos: [FAST] }, [100], '3/4'],
      ['both', { tempos: [FAST], meters: [SEVEN] }, [100], '7/8'],
    ])('left out: with %s, the song takes only what it has not set', async (_, own, bpm, meter) => {
      for (const options of [{}, { musicalTime: undefined }, { musicalTime: 'ifUnset' as const }]) {
        expect(await after(own, options)).toEqual([bpm, [meter]]);
      }
    });

    it("'replace' takes both, and what the file has not is as the file plays: 120, 4/4", async () => {
      const own = { tempos: [FAST], meters: [SEVEN] };
      expect(await after(own, { musicalTime: 'replace' })).toEqual([[60, 90], ['3/4']]);
      const arrangement = createArrangement({ musicalTime: own });
      const plain = await loadMidiTracks(new Blob([midiBytes()]));
      addMidiTracks(
        arrangement,
        { ...plain, musicalTime: { tempos: [], meters: [] } },
        {
          musicalTime: 'replace',
        }
      );
      expect(arrangement.musicalTime).toMatchObject({ tempos: [], meters: [] });
    });

    it("'replace' also in a song with tracks, as an undo step before the new ones", async () => {
      const arrangement = createArrangement({
        musicalTime: { tempos: [FAST], meters: [] },
        tracks: (await load()).tracks,
      });
      addMidiTracks(arrangement, await load(), { musicalTime: 'replace' });
      expect([bpms(arrangement), ids(arrangement).length]).toEqual([[60, 90], 2]);
      arrangement.undo();
      expect([bpms(arrangement), ids(arrangement).length]).toEqual([[60, 90], 1]);
      arrangement.undo();
      expect([bpms(arrangement), arrangement.canUndo]).toEqual([[100], false]);
    });

    it("'keep' takes neither, also in an empty song, and also while it plays", async () => {
      expect(await after({}, { musicalTime: 'keep' })).toEqual([[], []]);
      const playing = createArrangement();
      attachPlayback(playing, { isPlaying: () => true, position: () => 0 });
      addMidiTracks(playing, await load(), { musicalTime: 'keep' });
      expect(ids(playing)).toHaveLength(1);
    });

    it('several time signatures of the song stay beside the tempos of the file', async () => {
      const arrangement = createArrangement({
        musicalTime: {
          tempos: [],
          meters: [SEVEN, { beat: 3.5, numerator: 5, denominator: 4 }],
        },
      });
      addMidiTracks(arrangement, await load());
      const { tempos, meters } = arrangement.musicalTime;
      expect(tempos.map(({ beat }) => beat)).toEqual([0, 2]);
      expect(meters.map(({ beat }) => beat)).toEqual([0, 3.5]);
    });

    it('any other value is refused, and nothing is added', async () => {
      const arrangement = createArrangement();
      const loaded = await load();
      const options = { musicalTime: 'always' as 'keep' };
      expect(() => addMidiTracks(arrangement, loaded, options)).toThrow(
        /musicalTime must be 'ifUnset', 'replace', 'region' or 'keep', got .*always/
      );
      expect([ids(arrangement), arrangement.canUndo]).toEqual([[], false]);
    });
  });

  describe('all or nothing', () => {
    it.each([
      ['as a step', { undoable: true }, false],
      ['without a step', { undoable: false }, false],
      ['inside the app’s transaction', { undoable: true }, true],
    ] as const)('a refused track, %s: the song is as before', async (_, options, isInside) => {
      const arrangement = createArrangement();
      if (isInside) arrangement.beginTransaction();
      const loaded = twice(await load());
      expect(() => addMidiTracks(arrangement, loaded, options)).toThrow(/id/);
      expect(arrangement.inTransaction).toBe(isInside);
      if (isInside) arrangement.commitTransaction();
      expect([bpms(arrangement), ids(arrangement), arrangement.canUndo]).toEqual([[], [], false]);
    });

    it('tracks that are in the song already are refused, and stay', async () => {
      const arrangement = createArrangement();
      const loaded = await load();
      addMidiTracks(arrangement, loaded);
      for (const undoable of [true, false]) {
        expect(() => addMidiTracks(arrangement, loaded, { undoable })).toThrow(/id/);
        expect(ids(arrangement)).toEqual(loaded.tracks.map(({ id }: NewTrack) => id));
      }
    });

    it('while something plays, a song that would take the tempos gets no track', async () => {
      const arrangement = createArrangement();
      attachPlayback(arrangement, { isPlaying: () => true, position: () => 0 });
      const loaded = await load();
      expect(() => addMidiTracks(arrangement, loaded)).toThrow(/while the arrangement plays/);
      expect([ids(arrangement), arrangement.canUndo]).toEqual([[], false]);
    });

    it('the error that is thrown is the one that stopped the load', async () => {
      const arrangement = createArrangement();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      vi.spyOn(arrangement, 'abortTransaction').mockImplementation(() => {
        throw new Error('of the abort');
      });
      const loaded = twice(await load());
      expect(() => addMidiTracks(arrangement, loaded)).toThrow(/id/);
      expect(warn.mock.calls).toEqual([[expect.stringContaining('of the abort')]]);
    });
  });
});

describe('a song with tracks that keeps another tempo than the file', () => {
  const at = async (bpm: number) => loadMidiTracks(new Blob([midiBytes({ tempos: [[0, bpm]] })]));
  /** What is said when a file at `bpm` is added to a song at `own` that has a track. */
  const said = async (own: number | null, bpm: number, options = {}, hasTrack = true) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = createArrangement();
    if (hasTrack) addMidiTracks(arrangement, await at(120), { musicalTime: 'keep' });
    if (own) arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: own }], meters: [] });
    addMidiTracks(arrangement, await at(bpm), options);
    return warn.mock.calls.map(([message]) => String(message));
  };

  it.each([
    ['none set', null, 120],
    ['its own', 100, 100],
  ])('is warned about, with %s', async (_, own, plays) => {
    const messages = await said(own, 90);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('is at 90 bpm at beat 0');
    expect(messages[0]).toContain(`plays at ${plays} there.`);
    expect(messages[0]).toContain("'replace'");
  });

  it('is not when the tempos are the same, up to the rounding of the file', async () => {
    expect(await said(90, 90)).toEqual([]);
    for (const bpm of [70, 333, 997]) expect(await said(bpm, bpm)).toEqual([]);
    expect(await said(null, 120)).toEqual([]);
  });

  it.each(['ifUnset', 'keep', 'replace'])('is not when %s is written', async (musicalTime) => {
    expect(await said(null, 90, { musicalTime })).toEqual([]);
  });

  it('is not when the song has no track: its tempo was set for the file', async () => {
    expect(await said(100, 90, {}, false)).toEqual([]);
  });

  it('is with two tempos that are close, printed as two numbers', async () => {
    const [message] = await said(90, 90.02);
    expect(message).toContain('is at 90.02 bpm');
    expect(message).toContain('plays at 90 there.');
  });

  /** A song at 120 bpm that goes to 90 at beat 8 (4 s), and what is said of a file added at `start`. */
  const saidAt = async (start: number, tempos: [number, number][]) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = createArrangement();
    addMidiTracks(arrangement, await at(120), { musicalTime: 'keep' });
    const song = [
      { beat: 0, bpm: 120 },
      { beat: 8, bpm: 90 },
    ];
    arrangement.setMusicalTime({ tempos: song, meters: [] });
    const file = new Blob([midiBytes({ tempos })]);
    warn.mockClear();
    addMidiTracks(arrangement, await loadMidiTracks(file, { start }));
    return warn.mock.calls.map(([message]) => String(message));
  };

  it('is judged where the notes are in the song, with a start too', async () => {
    expect(await saidAt(4, [[0, 90]])).toEqual([]);
    const [here] = await saidAt(4, [[0, 120]]);
    expect(here).toContain('is at 120 bpm at beat 8 of the song it is added to, which plays at 90');
    const [later] = await saidAt(3, [
      [0, 120],
      [960, 120],
      [1920, 100],
    ]);
    expect(later).toContain('is at 120 bpm at beat 8 ');
  });

  it('is not said of a file at a tempo change of the song that lies between two beats of its grid', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = createArrangement();
    addMidiTracks(arrangement, await at(120), { musicalTime: 'keep' });
    const tempos = [
      { beat: 0, bpm: 260.3 },
      { beat: 19, bpm: 92 },
    ];
    arrangement.setMusicalTime({ tempos, meters: [] });
    const file = new Blob([midiBytes({ tempos: [[0, 92]] })]);
    addMidiTracks(arrangement, await loadMidiTracks(file, { start: (19 * 60) / 260.3 }));
    expect(warn).not.toHaveBeenCalled();
  });

  it('finds the place of a copy of what was loaded too', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const file = new Blob([
      midiBytes({
        tempos: [
          [0, 90],
          [960, 100],
        ],
      }),
    ]);
    const messages = [];
    for (const copied of [(l: LoadedMidi) => l, (l: LoadedMidi) => structuredClone(l)]) {
      const arrangement = createArrangement();
      addMidiTracks(arrangement, await at(120), { musicalTime: 'keep' });
      const tempos = [
        { beat: 0, bpm: 120 },
        { beat: 8, bpm: 90 },
      ];
      arrangement.setMusicalTime({ tempos, meters: [] });
      warn.mockClear();
      addMidiTracks(arrangement, copied(await loadMidiTracks(file, { start: 4 })));
      messages.push(warn.mock.calls.map(([message]) => String(message)));
    }
    expect(messages[0]).toHaveLength(1);
    expect(messages[0][0]).toContain('is at 100 bpm at beat 10 of the song');
    expect(messages[1]).toEqual(messages[0]);
  });

  it('goes by the clips a time comes with, also when it came with others before', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const file = new Blob([midiBytes({ tempos: [[0, 90]] })]);
    const { musicalTime, tracks } = structuredClone(await loadMidiTracks(file, { start: 4 }));
    const counts: number[] = [];
    for (const added of [tracks, (await loadMidiTracks(file)).tracks]) {
      const arrangement = createArrangement();
      addMidiTracks(arrangement, await at(120), { musicalTime: 'keep' });
      const tempos = [
        { beat: 0, bpm: 120 },
        { beat: 8, bpm: 90 },
      ];
      arrangement.setMusicalTime({ tempos, meters: [] });
      warn.mockClear();
      addMidiTracks(arrangement, { tracks: added, musicalTime });
      counts.push(warn.mock.calls.length);
    }
    expect(counts).toEqual([0, 1]);
  });

  it('is not said, and nothing throws, for a time that is no object', async () => {
    const { tracks } = await loadMidiTracks(new Blob([midiBytes()]), { start: 4 });
    const arrangement = createArrangement();
    addMidiTracks(arrangement, await at(120));
    addMidiTracks(arrangement, { tracks, musicalTime: 'x' } as unknown as LoadedMidi);
    expect(arrangement.getTracks()).toHaveLength(2);
  });

  it('never makes a load fail that plain JavaScript gives no tempos, or tempos that are none', async () => {
    const { tracks } = await at(120);
    const arrangement = createArrangement();
    addMidiTracks(arrangement, await at(120));
    addMidiTracks(arrangement, { tracks } as unknown as LoadedMidi);
    expect(arrangement.getTracks()).toHaveLength(2);
    const tempos = [
      { beat: 0, bpm: '100' },
      { beat: 1, bpm: null },
    ];
    const odd = { tracks: (await at(120)).tracks, musicalTime: { tempos, meters: [] } };
    addMidiTracks(arrangement, odd as unknown as LoadedMidi);
    expect(arrangement.getTracks()).toHaveLength(3);
  });

  it('is when only a later tempo of the file differs', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = createArrangement();
    arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
    addMidiTracks(arrangement, await at(60), { musicalTime: 'keep' });
    addMidiTracks(arrangement, await load());
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('is at 90 bpm at beat 2');
  });
});
