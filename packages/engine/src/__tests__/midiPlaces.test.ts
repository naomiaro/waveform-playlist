// The record of a MIDI clip: what a clip says goes in, what its ticks and seconds are comes out.
import { describe, expect, it } from 'vitest';
import { clipEndUnits, clipTimeUnits, tempoOf } from '@waveform-playlist/core';
import type { MidiClip, MusicalTime, NewMidiClip } from '@waveform-playlist/core';
import {
  atOtherTempo,
  countedPlaces,
  placesOf,
  projectMidiClip,
  shareEdges,
  type CountingTempo,
  type MidiPlaces,
} from '../arrangement/midiPlaces';

type Tempos = MusicalTime['tempos'];
const STEADY: Tempos = [{ tick: 0, bpm: 120 }];
/** 120 bpm, then 60 from `beat`. */
const slowerFrom = (beat: number, ppqn = 960): Tempos => [
  { tick: 0, bpm: 120 },
  { tick: beat * ppqn, bpm: 60 },
];
const engine = (ppqn = 960, tempos = STEADY, counted = ppqn): CountingTempo => ({
  tempo: tempoOf({ ppqn: counted, tempos, meters: [] }, ppqn),
  isCounted: true,
});
const noEngine = (tempos = STEADY): CountingTempo => ({
  tempo: tempoOf({ tempos, meters: [] }, 960),
  isCounted: false,
});

const note = (startBeat: number, durationBeats: number) => ({
  midi: 60,
  name: 'C4',
  startBeat,
  durationBeats,
  velocity: 1,
});
const clipOf = (times: Partial<NewMidiClip> = {}, end = 4): NewMidiClip => ({
  id: 'a',
  midiNotes: end ? [note(0, end)] : [],
  ...times,
});
const enter = (clip: NewMidiClip, at: CountingTempo, held?: MidiPlaces) => {
  const places = placesOf(clip, at, held);
  return { places, clip: projectMidiClip(clip, places, at) };
};
const ticksOf = ({ startTick, durationTicks, offsetTicks }: NewMidiClip) => [
  startTick,
  durationTicks,
  offsetTicks,
];

describe('a clip that comes in', () => {
  it('without a length ends with its last note, and is a quarter note long at least', () => {
    expect(ticksOf(enter(clipOf({}, 2.5), engine()).clip)).toEqual([0, 2400, 0]);
    expect(ticksOf(enter(clipOf({}, 0), engine()).clip)).toEqual([0, 960, 0]);
    // The rest of the notes after the offset.
    expect(ticksOf(enter(clipOf({ offsetTicks: 960 }), engine()).clip)).toEqual([0, 2880, 960]);
    expect(ticksOf(enter(clipOf({ offsetTicks: 3800 }), engine()).clip)).toEqual([0, 960, 3800]);
  });

  it('gets its ticks from seconds and its seconds from ticks', () => {
    const inSeconds = { start: 2, duration: 1, offset: 0.5 };
    const inTicks = { startTick: 3840, durationTicks: 1920, offsetTicks: 960 };
    for (const times of [inSeconds, inTicks, { ...inSeconds, startTick: 3840 }]) {
      expect(enter(clipOf(times), engine()).clip).toMatchObject({ ...inSeconds, ...inTicks });
    }
  });

  it('is counted from its start through the tempos it lies on', () => {
    const { clip } = enter(
      clipOf({ startTick: 960, durationTicks: 1920 }),
      engine(960, slowerFrom(2))
    );
    expect(clip).toMatchObject({ start: 0.5, duration: 1.5, offset: 0 });
  });

  it('has a source that covers its notes and its window', () => {
    expect(enter(clipOf({ durationTicks: 960 }), engine()).clip.sourceDuration).toBe(2);
    expect(enter(clipOf({ durationTicks: 9600 }), engine()).clip.sourceDuration).toBe(5);
    const cut = clipOf({ offsetTicks: 1920, durationTicks: 960 });
    expect(enter(cut, engine()).clip).toMatchObject({ offset: 1, sourceDuration: 2 });
  });

  it('is a tick long when its seconds round to less', () => {
    expect(enter(clipOf({ start: 1, duration: 0.0001 }), engine()).clip.durationTicks).toBe(1);
  });
});

describe('at another ppqn', () => {
  const through = (clip: NewMidiClip, ppqns: number[]) => {
    const first = enter(clip, engine(ppqns[0]));
    return ppqns.map((ppqn) => projectMidiClip(first.clip, first.places, engine(ppqn)));
  };

  it('has its ticks again when the first one is back', () => {
    const times = { startTick: 1003, durationTicks: 777, offsetTicks: 501 };
    const [first, coarse, back] = through(clipOf(times), [960, 192, 960]);
    expect(ticksOf(coarse)).toEqual([201, 155, 101]);
    expect(back).toEqual(first);
  });

  it('halves whose notes begin on one tick begin on one tick', () => {
    // The notes begin on tick 3 of 960: 0.6 of a tick of 192.
    const halves = [
      { startTick: 12, durationTicks: 11, offsetTicks: 9 },
      { startTick: 23, durationTicks: 20, offsetTicks: 20 },
    ].map((times) => through(clipOf(times), [960, 192])[1]);
    expect(halves.map((half) => half.startTick! - half.offsetTicks!)).toEqual([1, 1]);
    expect(halves[0].startTick! + halves[0].durationTicks!).toBe(halves[1].startTick);
  });

  it('half a tick goes up at every one: two routes to a place give one tick', () => {
    for (let tick = 1; tick < 20000; tick += 2) {
      const [, half] = through(clipOf({ startTick: tick, durationTicks: 960 }), [960, 480]);
      expect(half.startTick).toBe((tick + 1) / 2);
    }
  });

  it('a window of less than a tick is that tick from then on', () => {
    const [first, finer] = through(clipOf({ start: 1, duration: 0.0001 }), [960, 1920]);
    expect([first.durationTicks, finer.durationTicks]).toEqual([1, 2]);
  });

  it('is one tick long where its window rounds to nothing, and as long as before after it', () => {
    const [, coarse, back] = through(clipOf({ startTick: 10, durationTicks: 2 }), [960, 192, 960]);
    expect(ticksOf(coarse)).toEqual([2, 1, 0]);
    expect(ticksOf(back)).toEqual([10, 2, 0]);
  });
});

describe('a clip that is given again', () => {
  const coarse = engine(192);
  /** Ticks 1003 to 1780 of 960, shown in ticks of 192. */
  const first = enter(clipOf({ startTick: 1003, durationTicks: 777, offsetTicks: 501 }), engine());
  const shown = projectMidiClip(first.clip, first.places, coarse);

  it('is the clip that was there when its ticks are the same', () => {
    expect(placesOf({ ...shown, name: 'x' }, coarse, first.places)).toEqual(first.places);
  });

  it('has the ticks it is given where they differ, and its own place where they do not', () => {
    const places = placesOf({ ...shown, durationTicks: 192 }, coarse, first.places);
    expect(places).toEqual({ ...first.places, end: { beat: (201 + 192) / 192, ticks: 0 } });
  });

  it('has no notes that begin after it when they are put at its start', () => {
    const places = placesOf({ ...shown, offsetTicks: 0 }, coarse, first.places);
    expect(places.notes).toEqual(places.start);
    expect(places.start).toEqual(first.places.start);
  });

  it('is where its seconds say without ticks', () => {
    const inSeconds = { startTick: undefined, durationTicks: undefined, offsetTicks: undefined };
    const { clip } = enter({ ...shown, ...inSeconds, start: 2 }, coarse, first.places);
    expect(clip.startTick).toBe(768);
  });
});

describe('before the first engine', () => {
  it('is where it is asked to be, not on a tick', () => {
    const { clip } = enter(clipOf({ start: 0.12345, duration: 1 }), noEngine());
    expect(clipTimeUnits(clip.start)).toBe(clipTimeUnits(0.12345));
    expect(ticksOf(clip)).toEqual([undefined, undefined, undefined]);
  });

  it('keeps the ticks it was given, and they are the ones of the first engine', () => {
    const times = { startTick: 384, durationTicks: 192, offsetTicks: 0 };
    const { clip, places } = enter(clipOf(times), noEngine());
    expect(clip).toMatchObject(times);
    const counted = countedPlaces(clip, places, engine(192));
    expect(projectMidiClip(clip, counted, engine(192))).toMatchObject({
      ...times,
      start: 1,
      duration: 0.5,
    });
  });

  it('stretches with a tempo that is set', () => {
    const { clip, places } = enter(clipOf({ start: 1, duration: 2 }), noEngine());
    const slow = noEngine([{ tick: 0, bpm: 60 }]);
    const kept = atOtherTempo(clip, places, slow);
    expect(projectMidiClip(clip, kept, slow)).toMatchObject({ start: 2, duration: 4 });
    // The first engine finds the beats, not the seconds that were given.
    const at = engine(192, [{ tick: 0, bpm: 60 }]);
    const counted = countedPlaces(clip, kept, at);
    expect(projectMidiClip(clip, counted, at)).toMatchObject({ start: 2, duration: 4 });
  });

  it('given in ticks, it is on them also when a tempo was set after it', () => {
    const { clip, places } = enter(clipOf({ startTick: 384, durationTicks: 192 }), noEngine());
    const at = engine(192, [{ tick: 0, bpm: 60 }]);
    const slow = noEngine([{ tick: 0, bpm: 60 }]);
    const counted = countedPlaces(clip, atOtherTempo(clip, places, slow), at);
    expect(ticksOf(projectMidiClip(clip, counted, at))).toEqual([384, 192, 0]);
  });

  it.each([
    [{ start: 2 }, { start: 2, startTick: 2 * 384 - 192, durationTicks: 768 }],
    [
      { start: 2, duration: 1 },
      { start: 2, duration: 1 },
    ],
    [
      { startTick: 384, duration: 1 },
      { start: 1, duration: 1, durationTicks: 192 },
    ],
    [
      { start: 2, durationTicks: 192 },
      { start: 2, duration: 1 },
    ],
    [
      { start: 2, offset: 0.5 },
      { start: 2, offset: 0.5 },
    ],
  ])(
    'is read again as it was given (%o) when the engine counts the tempos in its own ticks',
    (times, there) => {
      // 60 bpm from tick 384 of an engine that is not known yet: from beat 2 at 192, not from 0.4.
      const tempos = [
        { tick: 0, bpm: 120 },
        { tick: 384, bpm: 60 },
      ];
      const { clip, places } = enter(clipOf(times), noEngine(tempos));
      const at = engine(192, tempos);
      expect(projectMidiClip(clip, countedPlaces(clip, places, at), at)).toMatchObject(there);
    }
  );

  it('a copy is still the clip that was given', () => {
    const { clip, places } = enter(clipOf({ start: 2 }), noEngine());
    expect(placesOf({ ...clip, name: 'x' }, noEngine(), places)).toBe(places);
  });
});

describe('shareEdges', () => {
  const coarse = engine(192);
  const at960 = (startTick: number, durationTicks: number, id: string) => {
    const { clip, places } = enter({ ...clipOf({ startTick, durationTicks }), id }, engine());
    return [projectMidiClip(clip, places, coarse), places] as const;
  };

  it('a clip put against another ends where that one starts, at every ppqn', () => {
    const [held, heldPlaces] = at960(1003, 960, 'held');
    const moved = enter({ ...clipOf({ startTick: 9, durationTicks: 192 }), id: 'moved' }, coarse);
    expect(moved.clip.startTick! + moved.clip.durationTicks!).toBe(held.startTick);
    const records = new Map<MidiClip, MidiPlaces>([
      [moved.clip, moved.places],
      [held, heldPlaces],
    ]);
    const shared = shareEdges(records, (clip) => clip === held, true);
    expect(shared.get(held)).toBe(heldPlaces);
    const [left, right] = [moved.clip, held].map((clip) =>
      projectMidiClip(clip, shared.get(clip)!, engine())
    );
    expect(clipEndUnits(left)).toBe(clipTimeUnits(right.start));
    // The other way round: the new clip starts where the held one ends.
    const other = shareEdges(records, (clip) => clip === moved.clip, true);
    expect(other.get(held)!.start).toBe(moved.places.end);
  });

  it('leaves clips alone that do not touch', () => {
    const records = new Map([at960(0, 960, 'a'), at960(1920, 960, 'b')]);
    expect([...shareEdges(records, () => false, true).values()]).toEqual([...records.values()]);
  });
});
