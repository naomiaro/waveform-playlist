// What places the clips of a track: their seconds, or their beats. At
// 120 bpm a clip at 4 s is on beat 8.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createClipFromSeconds,
  createMidiClip,
  createTrack,
  type ArrangementTrack,
  type AudioClip,
  type LoadingClip,
  type Timebase,
  type TrackClip,
} from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { mapAdapter } from './helpers/mapAdapter';

const TIMEBASES: Timebase[] = ['seconds', 'beats'];
const clip = (id: string, start: number, duration = 1): AudioClip => ({
  ...createClipFromSeconds({ start, duration, sourceDuration: 9 }),
  id,
});
const track = (id: string, clips: ArrangementTrack['clips'], timebase?: Timebase) => ({
  ...createTrack({ name: id, timebase }),
  id,
  clips,
});
const clipsOf = (arrangement: Arrangement, at = 0) => arrangement.getTracks()[at].clips;
const placeOf = (arrangement: Arrangement, at = 0) => {
  const [{ start, startBeat }] = clipsOf(arrangement, at) as TrackClip[];
  return [start, startBeat];
};

function setup(timebase?: Timebase, clips: ArrangementTrack['clips'] = [clip('c', 4)]) {
  const arrangement = createArrangement({ loadSource: () => new Promise(() => {}) });
  const engine = new EditorEngine({ arrangement });
  arrangement.setTracks([track('A', clips, timebase)]);
  return { arrangement, engine };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

describe('a tempo change', () => {
  it.each<[string, Timebase | undefined, Timebase | undefined, number[]]>([
    ['nothing said', undefined, undefined, [4, 4]],
    ['the track in seconds', 'seconds', 'beats', [4, 4]],
    ['the track in beats', 'beats', 'seconds', [8, 8]],
    ['the engine in beats', undefined, 'beats', [8, 8]],
  ])('%s', (_, own, audioTimebase, place) => {
    const arrangement = createArrangement({ tracks: [track('A', [clip('c', 4)], own)] });
    const engine = new EditorEngine({ arrangement, audioTimebase });
    engine.setTempo(60);
    expect(placeOf(arrangement)).toEqual(place);
    engine.setTempo(120);
    expect(placeOf(arrangement)).toEqual([4, 8]);
  });

  it('a MIDI clip stays on its beat whatever the audio does', () => {
    const notes = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 2, velocity: 1 }];
    const midi = { ...createTrack({ name: 'M', kind: 'midi' }), id: 'M' };
    const arrangement = createArrangement({
      tracks: [{ ...midi, clips: [createMidiClip({ midiNotes: notes, start: 4 })] }],
    });
    new EditorEngine({ arrangement, audioTimebase: 'seconds' }).setTempo(60);
    expect(placeOf(arrangement)).toEqual([8, 8]);
  });

  it('clips that touch still touch in seconds, and overlap in beats', () => {
    const both = [clip('c', 0, 4), clip('d', 4)];
    for (const [timebase, start] of [
      ['seconds', 4],
      ['beats', 3.2],
    ] as const) {
      const { arrangement, engine } = setup(timebase, both);
      engine.setTempo(150);
      expect(clipsOf(arrangement)[1].start).toBeCloseTo(start, 9);
    }
  });

  it('a clip in seconds that stays is refused for no limit', () => {
    const { arrangement, engine } = setup('seconds', [clip('c', 4_000_000)]);
    engine.setTempo(30);
    expect(clipsOf(arrangement)[0].start).toBe(4_000_000);
  });

  it('a clip that is still loading goes with its track, its beat too', () => {
    const loading: LoadingClip = { id: 'c', src: 'x.mp3', start: 4, duration: 1 };
    const { arrangement, engine } = setup('seconds', [loading]);
    engine.setTempo(60);
    expect(clipsOf(arrangement)[0].start).toBe(4);
    arrangement.updateTrack('A', (t) => ({ ...t, timebase: 'beats' }));
    engine.setTempo(120);
    expect(clipsOf(arrangement)[0].start).toBe(2);
  });

  it('one that is still loading keeps its beat in an undo state where its track is in beats', () => {
    const { arrangement, engine } = setup('beats', [{ id: 'c', src: 'x.mp3', start: 4 }]);
    arrangement.updateTrack('A', (t) => ({ ...t, timebase: 'seconds' }));
    engine.setTempo(60);
    expect(clipsOf(arrangement)[0].start).toBe(4);
    arrangement.undo();
    expect(clipsOf(arrangement)[0].start).toBe(8);
  });

  it('so it does when the next engine brings the tempo', () => {
    const { arrangement, engine } = setup('beats', [{ id: 'c', src: 'x.mp3', start: 4 }]);
    arrangement.updateTrack('A', (t) => ({ ...t, timebase: 'seconds' }));
    engine.dispose();
    arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
    new EditorEngine({ arrangement });
    expect(clipsOf(arrangement)[0].start).toBe(4);
    arrangement.undo();
    expect(clipsOf(arrangement)[0].start).toBe(8);
  });

  it('after a clip leaves it as it is, the same object', () => {
    for (const timebase of TIMEBASES) {
      const { arrangement, engine } = setup(timebase);
      const [held] = clipsOf(arrangement);
      engine.setTempo(60, 20);
      expect(clipsOf(arrangement)[0]).toBe(held);
    }
  });
});

describe('a clip given with another place', () => {
  type Give = (a: Arrangement, change: (c: TrackClip) => TrackClip) => void;
  const ways: Array<[string, Give]> = [
    [
      'updateTrack with a function',
      (a, change) =>
        a.updateTrack('A', (t) => ({ ...t, clips: t.clips.map((c) => change(c as TrackClip)) })),
    ],
    [
      'updateTrack with a track',
      (a, change) => {
        const [t] = a.getTracks();
        a.updateTrack('A', { ...t, clips: t.clips.map((c) => change(c as TrackClip)) });
      },
    ],
    [
      'setTracks',
      (a, change) =>
        a.setTracks(
          a.getTracks().map((t) => ({ ...t, clips: t.clips.map((c) => change(c as TrackClip)) }))
        ),
    ],
  ];

  describe.each(ways)('%s', (_, give) => {
    it('in seconds: a start places it, and it stays there', () => {
      const { arrangement, engine } = setup('seconds');
      give(arrangement, (c) => ({ ...c, start: 5 }));
      expect(placeOf(arrangement)).toEqual([5, 10]);
      engine.setTempo(60);
      expect(placeOf(arrangement)).toEqual([5, 5]);
      expect(warn).not.toHaveBeenCalled();
    });

    it('in seconds: a beat alone does nothing, and nothing is said', () => {
      const { arrangement } = setup('seconds');
      give(arrangement, (c) => ({ ...c, startBeat: 10 }));
      expect(placeOf(arrangement)).toEqual([4, 8]);
      expect(warn).not.toHaveBeenCalled();
    });

    it('in beats: a beat places it', () => {
      const { arrangement } = setup('beats');
      give(arrangement, (c) => ({ ...c, startBeat: 10 }));
      expect(placeOf(arrangement)).toEqual([5, 10]);
      expect(warn).not.toHaveBeenCalled();
    });

    it('in beats: a start alone does nothing, which is said once', () => {
      const { arrangement } = setup('beats');
      give(arrangement, (c) => ({ ...c, start: 5 }));
      give(arrangement, (c) => ({ ...c, start: 6 }));
      expect(placeOf(arrangement)).toEqual([4, 8]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain(
        'Clip "c": its track is in beats, so its startBeat 8'
      );
    });

    it('in beats: a start with the beat left out places it', () => {
      const { arrangement } = setup('beats');
      give(arrangement, (c) => ({ ...c, start: 5, startBeat: undefined }));
      expect(placeOf(arrangement)).toEqual([5, 10]);
      expect(warn).not.toHaveBeenCalled();
    });
  });

  it.each(ways.slice(0, 2))('%s: with no engine it gets its beat too', (_, give) => {
    const { arrangement, engine } = setup('seconds');
    engine.dispose();
    give(arrangement, (c) => ({ ...c, start: 5 }));
    expect(placeOf(arrangement)).toEqual([5, 10]);
  });

  it('a copy goes on with addClip and addTrack, on the place that counts', () => {
    for (const [timebase, start, startBeat] of [
      ['seconds', 6, 12],
      ['beats', 4, 8],
    ] as const) {
      const { arrangement } = setup(timebase);
      arrangement.addTrack(track('B', [], timebase));
      const copy = { ...(clipsOf(arrangement)[0] as AudioClip), start: 6 };
      arrangement.addClip('B', { ...copy, id: 'b' });
      arrangement.addTrack(track('D', [{ ...copy, id: 'd' }], timebase));
      expect(placeOf(arrangement, 1)).toEqual([start, startBeat]);
      expect(placeOf(arrangement, 2)).toEqual([start, startBeat]);
    }
    // Of the two copies in beats.
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('in beats a new clip with a beat of its own is on it, with nothing said', () => {
    const { arrangement } = setup('beats');
    arrangement.addClip('A', { ...clip('n', 0), startBeat: 4 });
    expect(clipsOf(arrangement)[1]).toMatchObject({ start: 2, startBeat: 4 });
    expect(warn).not.toHaveBeenCalled();
  });

  it('is put in its place before clips are compared', () => {
    const { arrangement } = setup('beats');
    // Its seconds are over `c`, its beat is after it; and the other way round.
    arrangement.addClip('A', { ...clip('n', 4), startBeat: 12 });
    expect(clipsOf(arrangement)[1].start).toBe(6);
    expect(() => arrangement.addClip('A', { ...clip('m', 0), startBeat: 8 })).toThrow(/overlap/);
  });

  it('on a beat past the limit of clip times is refused, and nothing changes', () => {
    const { arrangement } = setup('beats');
    const before = arrangement.getTracks();
    const far = { ...clip('n', 8), startBeat: 2 * 4_194_304 };
    expect(() => arrangement.addClip('A', far)).toThrow(RangeError);
    expect(() => arrangement.addTrack(track('B', [far]))).not.toThrow();
    expect(arrangement.getTracks()[0]).toBe(before[0]);
  });

  it('a start that lies between two units is kept', () => {
    for (const timebase of TIMEBASES) {
      const { arrangement } = setup(timebase, [clip('c', 1.00001)]);
      const [stored] = clipsOf(arrangement);
      arrangement.updateTrack('A', (t) => ({ ...t, clips: t.clips.map((c) => ({ ...c })) }));
      expect(placeOf(arrangement)).toEqual([stored.start, expect.closeTo(2.00002, 5)]);
    }
  });

  it('a new clip on the beat of another is a copy only with the same content', () => {
    const { arrangement } = setup('beats');
    const [held] = clipsOf(arrangement) as AudioClip[];
    // Made of beats at another tempo: nobody gave its start.
    arrangement.addTrack(track('B', [{ ...clip('n', 5, 2), startBeat: 8 }], 'beats'));
    expect(warn).not.toHaveBeenCalled();
    arrangement.addTrack(track('C', [{ ...held, id: 'copy', start: 9 }], 'beats'));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a call that is refused does not use up the warning', () => {
    const { arrangement } = setup('beats');
    const moved = { ...(clipsOf(arrangement)[0] as AudioClip), start: 9 };
    const overlaps = [moved, clip('n', 4)];
    expect(() => arrangement.updateTrack('A', (t) => ({ ...t, clips: overlaps }))).toThrow();
    const copy = { ...moved, id: 'copy' };
    expect(() => arrangement.addTrack(track('A', [copy], 'beats'))).toThrow();
    expect(warn).not.toHaveBeenCalled();
    arrangement.updateTrack('A', (t) => ({ ...t, clips: [moved] }));
    arrangement.addTrack(track('B', [copy], 'beats'));
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('the warning offers seconds only to a track that takes them', () => {
    const { arrangement } = setup('beats');
    const notes = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 2, velocity: 1 }];
    arrangement.addTrack({
      ...createTrack({ name: 'M', kind: 'midi' }),
      id: 'M',
      clips: [createMidiClip({ midiNotes: notes, start: 4 })],
    });
    for (const id of ['A', 'M']) {
      arrangement.updateTrack(id, (t) => ({
        ...t,
        clips: t.clips.map((c) => ({ ...c, start: 9 }) as TrackClip),
      }));
    }
    const said = warn.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(said).toHaveLength(2);
    expect(said[0]).toContain("timebase to 'seconds'");
    expect(said[1]).toContain('leave it out');
    expect(said[1]).not.toContain('timebase');
  });

  it('a new clip in beats keeps a start that is on its beat, between two units', () => {
    const { arrangement } = setup('beats');
    const between = clip('n', 6 + 1e-7);
    arrangement.addClip('A', { ...between, startBeat: 12 });
    expect(clipsOf(arrangement)[1].start).toBe(between.start);
  });

  it('moveClip takes seconds in both', () => {
    for (const timebase of TIMEBASES) {
      const { arrangement } = setup(timebase);
      arrangement.moveClip('c', 1);
      expect(placeOf(arrangement)).toEqual([5, 10]);
    }
  });
});

describe('another timebase', () => {
  it('for the track moves nothing by itself, and is one undo step', () => {
    const { arrangement, engine } = setup('seconds');
    engine.setTempo(60);
    const [held] = clipsOf(arrangement);
    arrangement.updateTrack('A', (t) => ({ ...t, timebase: 'beats' }));
    expect(clipsOf(arrangement)[0]).toBe(held);
    engine.setTempo(120);
    expect(placeOf(arrangement)).toEqual([2, 4]);
    // In the state before it the track was in seconds: the clip has not moved there.
    arrangement.undo();
    expect(arrangement.getTracks()[0].timebase).toBe('seconds');
    expect(placeOf(arrangement)).toEqual([4, 8]);
    arrangement.redo();
    expect(placeOf(arrangement)).toEqual([2, 4]);
  });

  it('for the audio of the engine moves nothing by itself', () => {
    const { arrangement, engine } = setup();
    const before = arrangement.getTracks();
    engine.setAudioTimebase('beats');
    expect(arrangement.getTracks()).toBe(before);
    engine.setTempo(60);
    expect(placeOf(arrangement)).toEqual([8, 8]);
  });

  it('with another engine moves nothing either; between the two the last one holds', () => {
    for (const [first, start] of [
      ['seconds', 4],
      ['beats', 8],
    ] as const) {
      const arrangement = createArrangement({ tracks: [track('A', [clip('c', 4)])] });
      new EditorEngine({ arrangement, audioTimebase: first }).dispose();
      arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
      const second = first === 'beats' ? 'seconds' : 'beats';
      const engine = new EditorEngine({ arrangement, audioTimebase: second });
      expect(placeOf(arrangement)).toEqual([start, start]);
      engine.setTempo(120);
      expect(clipsOf(arrangement)[0].start).toBe(second === 'beats' ? start / 2 : start);
    }
  });

  it('set later on the engine that left holds between the two as well', () => {
    const { arrangement, engine } = setup();
    engine.setAudioTimebase('beats');
    engine.dispose();
    arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
    new EditorEngine({ arrangement });
    expect(placeOf(arrangement)).toEqual([8, 8]);
  });

  it('a tempo set without an engine moves the clips at once, by the timebase of their track', () => {
    for (const [first, second, place] of [
      ['seconds', 'beats', [4, 4]],
      ['beats', 'seconds', [8, 8]],
    ] as const) {
      const { arrangement, engine } = setup(first);
      engine.dispose();
      arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
      expect(placeOf(arrangement)).toEqual(place);
      arrangement.updateTrack('A', (t) => ({ ...t, timebase: second }));
      new EditorEngine({ arrangement });
      expect(placeOf(arrangement)).toEqual(place);
    }
  });

  it('that no engine came with leaves the one before', () => {
    const arrangement = createArrangement({ tracks: [track('A', [clip('c', 4)])] });
    new EditorEngine({ arrangement }).dispose();
    // Refused before it is attached, and after, when it sets its own tempo.
    for (const refused of [120, 70]) {
      const adapter = mapAdapter();
      adapter.setMusicalTime = (time) => {
        if ((time?.tempos[0]?.bpm ?? 120) === refused) throw new Error('no tempo');
      };
      const options = { arrangement, adapter, audioTimebase: 'beats', bpm: 70 } as const;
      expect(() => new EditorEngine(options)).toThrow('no tempo');
    }
    arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
    new EditorEngine({ arrangement, audioTimebase: 'beats' });
    expect(placeOf(arrangement)).toEqual([4, 4]);
  });

  it('of the track a clip moves to is what it goes by from then on', () => {
    const { arrangement, engine } = setup('seconds');
    arrangement.addTrack(track('B', [], 'beats'));
    const [moved] = clipsOf(arrangement);
    arrangement.updateTrack('A', (t) => ({ ...t, clips: [] }));
    arrangement.addClip('B', moved);
    expect(placeOf(arrangement, 1)).toEqual([4, 8]);
    engine.setTempo(60);
    expect(placeOf(arrangement, 1)).toEqual([8, 8]);
  });
});

describe('what is refused', () => {
  const change = (value: unknown, kind: 'audio' | 'midi' = 'audio') => {
    const { arrangement } = setup();
    const given = { ...createTrack({ name: 'x', kind }), id: 'x', timebase: value as Timebase };
    expect(() => arrangement.addTrack(given)).toThrow(TypeError);
    expect(() => arrangement.setTracks([given])).toThrow(/timebase/);
    expect(arrangement.getTracks()).toHaveLength(1);
  };

  it('a timebase that is none', () => change('ticks'));

  it('seconds for a MIDI track', () => change('seconds', 'midi'));

  it('an audioTimebase that is none, of an engine and set later', () => {
    const bad = 'ticks' as Timebase;
    expect(() => new EditorEngine({ audioTimebase: bad })).toThrow(/audioTimebase must be/);
    expect(() => new EditorEngine().setAudioTimebase(bad)).toThrow(/setAudioTimebase must be/);
  });
});
