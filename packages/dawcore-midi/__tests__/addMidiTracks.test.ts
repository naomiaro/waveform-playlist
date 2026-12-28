import { Midi } from '@tonejs/midi';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tempoOf, timedNotes, type MidiClip, type NewTrack } from '@waveform-playlist/core';
import { attachPlayback, createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { addMidiTracks, loadMidiTracks, takeMidiTempos, type LoadedMidi } from '../src';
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
      const tempo = tempoOf(musicalTime, 960);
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
    const SEVEN = { tick: 0, numerator: 7, denominator: 8 };
    const FAST = { tick: 0, bpm: 100 };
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

    it('the lists of the song and of the file stay on their beats, whatever each counts in', async () => {
      const arrangement = createArrangement({
        musicalTime: {
          ppqn: 192,
          tempos: [],
          meters: [SEVEN, { tick: 7 * 96, numerator: 5, denominator: 4 }],
        },
      });
      addMidiTracks(arrangement, await load());
      const { ppqn = 0, tempos, meters } = arrangement.musicalTime;
      expect(tempos.map(({ tick }) => tick / ppqn)).toEqual([0, 2]);
      expect(meters.map(({ tick }) => tick / ppqn)).toEqual([0, 3.5]);
    });

    describe('before the first engine', () => {
      const TEMPO = [{ tick: 0, bpm: 90 }];
      const METER = [{ tick: 0, numerator: 7, denominator: 8 }];

      it('a song with changes in ticks of no known ppqn keeps its own', async () => {
        const arrangement = createArrangement();
        const tempos = [...TEMPO, { tick: 1920, bpm: 60 }];
        arrangement.setMusicalTime({ tempos, meters: [] });
        addMidiTracks(arrangement, await load());
        expect(arrangement.musicalTime).toMatchObject({ tempos, meters: [] });
        expect(arrangement.getTracks()).toHaveLength(1);
      });

      it('lists that both name no ppqn go on naming none', () => {
        const arrangement = createArrangement();
        arrangement.setMusicalTime({ tempos: TEMPO, meters: [] });
        takeMidiTempos(arrangement, { tempos: [], meters: METER });
        expect(arrangement.musicalTime).toMatchObject({ tempos: TEMPO, meters: METER });
        expect(arrangement.musicalTime.ppqn).toBeUndefined();
      });

      it('one that names no ppqn is counted in that of the other', () => {
        const arrangement = createArrangement();
        arrangement.setMusicalTime({ ppqn: 480, tempos: [], meters: METER });
        const tempos = [...TEMPO, { tick: 480, bpm: 60 }];
        takeMidiTempos(arrangement, { tempos, meters: [] });
        expect(arrangement.musicalTime).toMatchObject({ ppqn: 480, tempos, meters: METER });
      });
    });

    it('any other value is refused, and nothing is added', async () => {
      const arrangement = createArrangement();
      const loaded = await load();
      const options = { musicalTime: 'always' as 'keep' };
      expect(() => addMidiTracks(arrangement, loaded, options)).toThrow(
        /musicalTime must be 'ifUnset', 'replace' or 'keep', got .*always/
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
