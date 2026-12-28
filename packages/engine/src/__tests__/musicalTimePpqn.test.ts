// A tempo list can say what its ticks are counted in, so it means the same
// before the first engine as it does after it.
import { describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack, type MusicalTime } from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { mapAdapter } from './helpers/mapAdapter';

const tempos = [
  { tick: 0, bpm: 120 },
  { tick: 960, bpm: 60 },
];
const meters = [
  { tick: 0, numerator: 4, denominator: 4 },
  { tick: 1920, numerator: 3, denominator: 4 },
];
const GIVEN: MusicalTime = { ppqn: 480, tempos, meters };
const ticksOf = ({ tempos: t, meters: m }: MusicalTime) => [
  t.map(({ tick }) => tick),
  m.map(({ tick }) => tick),
];

const engineAt = (arrangement: Arrangement, ppqn: number) =>
  new EditorEngine({ adapter: mapAdapter(ppqn), arrangement });

describe('setMusicalTime({ ppqn, … })', () => {
  it('is read in the ticks of the engine that plays', () => {
    const arrangement = createArrangement();
    const engine = engineAt(arrangement, 960);
    arrangement.setMusicalTime(GIVEN);
    expect(arrangement.musicalTime.ppqn).toBe(960);
    expect(ticksOf(arrangement.musicalTime)).toEqual([
      [0, 1920],
      [0, 3840],
    ]);
    engine.dispose();
  });

  it('is read as it was given before any engine, and kept, not converted twice', () => {
    const arrangement = createArrangement({ musicalTime: GIVEN });
    expect(arrangement.musicalTime).toMatchObject({ ppqn: 480 });
    expect(ticksOf(arrangement.musicalTime)).toEqual([
      [0, 960],
      [0, 1920],
    ]);
    for (const [ppqn, tempo, meter] of [
      [192, 384, 768],
      [7, 14, 28],
      [960, 1920, 3840],
    ]) {
      engineAt(arrangement, ppqn).dispose();
      expect(arrangement.musicalTime.ppqn).toBe(ppqn);
      expect(ticksOf(arrangement.musicalTime)).toEqual([
        [0, tempo],
        [0, meter],
      ]);
    }
  });

  it('left out, it is counted in the first engine', () => {
    const arrangement = createArrangement({ musicalTime: { tempos, meters: [] } });
    expect(arrangement.musicalTime.ppqn).toBeUndefined();
    engineAt(arrangement, 960).dispose();
    expect(arrangement.musicalTime).toMatchObject({ ppqn: 960, tempos: [{}, { tick: 960 }] });
  });

  it('keeps the list that is given back as it was read', () => {
    const arrangement = createArrangement({
      musicalTime: { ppqn: 960, tempos: [tempos[0], { tick: 101, bpm: 60 }], meters: [] },
    });
    engineAt(arrangement, 192).dispose();
    arrangement.setMusicalTime({ ...arrangement.musicalTime, meters: [meters[0]] });
    engineAt(arrangement, 960).dispose();
    expect(arrangement.musicalTime.tempos[1].tick).toBe(101);
  });

  it('given another ppqn with the same ticks is another tempo, before an engine too', () => {
    const arrangement = createArrangement({ musicalTime: { ...GIVEN, meters: [] } });
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime({ ppqn: 960, tempos, meters: [] });
    expect(told).toHaveBeenCalledTimes(1);
    engineAt(arrangement, 960).dispose();
    expect(arrangement.musicalTime.tempos[1].tick).toBe(960);
  });

  it('time signatures given again with another ppqn are on other bars', () => {
    const arrangement = createArrangement({ musicalTime: GIVEN });
    const { meters: read } = arrangement.musicalTime;
    arrangement.setMusicalTime({ ppqn: 240, tempos: [], meters: read });
    engineAt(arrangement, 960).dispose();
    expect(arrangement.musicalTime.meters[1].tick).toBe(7680);
  });

  it('the first engine counts lists that name no ppqn, which is no change to announce', () => {
    const arrangement = createArrangement({ musicalTime: { tempos, meters: [] } });
    const told = vi.fn();
    arrangement.subscribe(told);
    engineAt(arrangement, 192).dispose();
    expect(told).not.toHaveBeenCalled();
  });

  it('naming the ppqn of a single tempo changes nothing that is played', () => {
    const arrangement = createArrangement({
      musicalTime: { tempos: [{ tick: 0, bpm: 90 }], meters: [] },
    });
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime({ ...arrangement.musicalTime, ppqn: 480 });
    expect(told).not.toHaveBeenCalled();
    expect(arrangement.musicalTime.ppqn).toBe(480);
  });

  // 2 s: a second at 120 bpm and one at 60, so three quarter notes in. Without the ppqn the
  // tempo change is two beats in at 960 and ten beats in at 192.
  it.each([960, 192])('a clip given in seconds is on the same beat at ppqn %i', (ppqn) => {
    const clip = createClipFromSeconds({ start: 2, duration: 1, sourceDuration: 1 });
    const arrangement = createArrangement({
      tracks: [{ ...createTrack({ name: 'a', clips: [] }), clips: [clip] }],
      musicalTime: { ppqn: 960, tempos: [tempos[0], { tick: 1920, bpm: 60 }], meters: [] },
    });
    engineAt(arrangement, ppqn).dispose();
    const [{ clips }] = arrangement.getTracks();
    expect(clips[0]).toMatchObject({ start: 2, startTick: 3 * ppqn });
  });

  it.each([0, 1.5, NaN, 2 ** 53, '480', null])('refuses ppqn %s and changes nothing', (ppqn) => {
    const arrangement = createArrangement({ musicalTime: GIVEN });
    const before = arrangement.musicalTime;
    expect(() =>
      arrangement.setMusicalTime({ ppqn, tempos: [], meters: [] } as unknown as MusicalTime)
    ).toThrow(/setMusicalTime: ppqn must be/);
    expect(arrangement.musicalTime).toBe(before);
  });

  it("left out while an engine plays, it is that engine's for the next one too", () => {
    const arrangement = createArrangement();
    const engine = engineAt(arrangement, 960);
    arrangement.setMusicalTime({
      tempos: [tempos[0], { tick: 1920, bpm: 60 }],
      meters: [meters[0], { ...meters[1], tick: 3840 }],
    });
    engine.dispose();
    engineAt(arrangement, 192).dispose();
    expect(ticksOf(arrangement.musicalTime)).toEqual([
      [0, 384],
      [0, 768],
    ]);
  });

  it('left-out time signatures that are passed on come back, with a ppqn named too', () => {
    const eighths = [{ tick: 0, numerator: 7, denominator: 8 }];
    const arrangement = createArrangement({
      musicalTime: { ppqn: 480, tempos: [], meters: eighths },
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    engineAt(arrangement, 7).dispose();
    vi.restoreAllMocks();
    expect(arrangement.musicalTime.meters).toEqual([]);
    arrangement.setMusicalTime({ ...arrangement.musicalTime, ppqn: 480, tempos });
    engineAt(arrangement, 960).dispose();
    expect(arrangement.musicalTime.meters).toEqual(eighths);
    expect(arrangement.musicalTime.tempos[1].tick).toBe(1920);
  });

  it('a tick past the whole numbers in the ppqn of the last engine changes nothing', () => {
    const arrangement = createArrangement();
    engineAt(arrangement, 960).dispose();
    const before = arrangement.musicalTime;
    const far = [tempos[0], { tick: 2 ** 50, bpm: 60 }];
    expect(() => arrangement.setMusicalTime({ ppqn: 1, tempos: far, meters: [] })).toThrow(
      /^\[waveform-playlist\] setMusicalTime: TempoMap: tempo tick/
    );
    expect(arrangement.musicalTime).toBe(before);
  });

  it.each(['tempos', 'meters'] as const)('%s read in other ticks are announced', (list) => {
    const only = { ppqn: 480, tempos: [], meters: [], [list]: GIVEN[list] };
    const arrangement = createArrangement({ musicalTime: only });
    const told = vi.fn();
    arrangement.subscribe(told);
    const doubled = GIVEN[list].map((entry) => ({ ...entry, tick: entry.tick * 2 }));
    arrangement.setMusicalTime({ ...only, ppqn: 960, [list]: doubled });
    expect(told).toHaveBeenCalledTimes(1);
    // An engine at that ppqn reads what is there; the next one counts in others.
    engineAt(arrangement, 960).dispose();
    expect(told).toHaveBeenCalledTimes(1);
    engineAt(arrangement, 192).dispose();
    expect(told).toHaveBeenCalledTimes(2);
  });

  it.each([480, 960])('naming the ppqn %i of lists with several entries is announced', (ppqn) => {
    const arrangement = createArrangement({ musicalTime: { tempos, meters: [] } });
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime({ ppqn, tempos, meters: [] });
    expect(told).toHaveBeenCalledTimes(1);
  });

  it.each(['tempos', 'meters'] as const)('the same ticks of %s in another ppqn are too', (list) => {
    // Tick 1920 is a bar line at both.
    const only = { ppqn: 480, tempos: [], meters: [], [list]: GIVEN[list] };
    const arrangement = createArrangement({ musicalTime: only });
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime({ ...only, ppqn: 240 });
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('a tick that is the same number in the next engine is another beat', () => {
    const near = [tempos[0], { tick: 1, bpm: 60 }];
    const arrangement = createArrangement({
      musicalTime: { ppqn: 480, tempos: near, meters: [] },
    });
    const told = vi.fn();
    arrangement.subscribe(told);
    engineAt(arrangement, 7).dispose();
    expect(arrangement.musicalTime.tempos[1].tick).toBe(1);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('a copy of the time signatures under another ppqn is on other bars', () => {
    const arrangement = createArrangement({ musicalTime: GIVEN });
    const copy = GIVEN.meters.map((meter) => ({ ...meter }));
    arrangement.setMusicalTime({ ppqn: 240, tempos: [], meters: copy });
    engineAt(arrangement, 960).dispose();
    expect(arrangement.musicalTime.meters[1].tick).toBe(7680);
  });

  it('4/4 over no time signature, and its ppqn, are nothing to announce', () => {
    const arrangement = createArrangement();
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime({ tempos: [], meters: [meters[0]] });
    arrangement.setMusicalTime({ ppqn: 480, tempos: [], meters: [meters[0]] });
    expect(told).not.toHaveBeenCalled();
  });

  it('refuses time signatures the engine that plays cannot count', () => {
    const arrangement = createArrangement();
    const engine = engineAt(arrangement, 7);
    const eighths = [{ tick: 0, numerator: 7, denominator: 8 }];
    expect(() => arrangement.setMusicalTime({ ppqn: 480, tempos: [], meters: eighths })).toThrow(
      RangeError
    );
    expect(arrangement.musicalTime.meters).toEqual([]);
    engine.dispose();
  });
});
