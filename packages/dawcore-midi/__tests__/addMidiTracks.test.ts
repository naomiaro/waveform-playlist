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

  it('a song with a tempo, or with a track, keeps its own', async () => {
    const withTempo = createArrangement({
      musicalTime: { tempos: [{ tick: 0, bpm: 100 }], meters: [] },
    });
    const withTrack = createArrangement({ tracks: (await load()).tracks });
    for (const arrangement of [withTempo, withTrack]) {
      const before = arrangement.musicalTime;
      addMidiTracks(arrangement, await load());
      expect(arrangement.musicalTime).toBe(before);
    }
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
