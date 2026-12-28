import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMidiTracks, parseMidiFile } from '../src';
import { exampleFile, midiBytes } from './helpers';

afterEach(() => vi.restoreAllMocks());

const timeOf = (file: Parameters<typeof midiBytes>[0]) =>
  parseMidiFile(midiBytes(file)).musicalTime;

const meter = (tick: number, numerator: number, denominator: number) => ({
  tick,
  numerator,
  denominator,
});

describe('the tempos and time signatures of a file', () => {
  it('are all of them, in the ticks of the file', () => {
    const { ppqn, tempos } = parseMidiFile(exampleFile('RedHotChiliPeppers-Otherside')).musicalTime;
    expect(ppqn).toBe(120);
    expect(tempos).toHaveLength(173);
    expect(tempos.slice(0, 2)).toEqual([
      { tick: 0, bpm: 100 },
      { tick: 5, bpm: expect.closeTo(127, 3) },
    ]);
  });

  it('of two on one tick the later one counts', () => {
    const time = timeOf({
      tempos: [
        [0, 100],
        [0, 60],
        [960, 90],
      ],
      meters: [
        [0, 3, 4],
        [0, 6, 8],
      ],
    });
    expect(time.tempos.map(({ tick, bpm }) => [tick, Math.round(bpm)])).toEqual([
      [0, 60],
      [960, 90],
    ]);
    expect(time.meters).toEqual([meter(0, 6, 8)]);
  });

  it('a file with none at its beginning starts at 120 bpm in 4/4', () => {
    const time = timeOf({ tempos: [[480, 60]], meters: [[1920, 3, 4]] });
    expect(time.tempos).toEqual([
      { tick: 0, bpm: 120 },
      { tick: 480, bpm: 60 },
    ]);
    expect(time.meters).toEqual([meter(0, 4, 4), meter(1920, 3, 4)]);
  });

  it('time signatures off the bar line are left out, all of them, with one warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const time = timeOf({
      tempos: [[0, 60]],
      meters: [
        [0, 4, 4],
        [480, 3, 4],
        [500, 5, 4],
      ],
    });
    expect(time.meters).toEqual([]);
    expect(time.tempos).toHaveLength(1);
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/time signatures .*left out.*480/)]]);
  });

  it('a tempo that is no number of beats a minute is left out, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bytes = midiBytes({
      tempos: [
        [0, 60],
        [480, 90],
      ],
    });
    // 0 microseconds a beat in the second tempo event (FF 51 03).
    const view = new Uint8Array(bytes);
    const at = view.reduce(
      (last, byte, i) => (byte === 0xff && view[i + 1] === 0x51 ? i : last),
      -1
    );
    view.fill(0, at + 3, at + 6);
    expect(parseMidiFile(bytes).musicalTime.tempos).toEqual([{ tick: 0, bpm: 60 }]);
    expect(warn.mock.calls).toEqual([[expect.stringContaining('Infinity bpm')]]);
  });
});

describe('a start', () => {
  const load = (file: Parameters<typeof midiBytes>[0], start?: number) =>
    loadMidiTracks(new Blob([midiBytes(file)]), { start });

  it('moves the tempos with the notes; the first one covers the time before them', async () => {
    const { tracks, musicalTime } = await load(
      {
        tempos: [
          [0, 60],
          [480, 90],
        ],
        meters: [
          [0, 2, 4],
          [960, 3, 4],
        ],
      },
      2
    );
    expect(tracks[0].clips[0].start).toBe(2);
    expect(musicalTime.tempos.map(({ tick }) => tick)).toEqual([0, 960 + 480]);
    expect(musicalTime.meters).toEqual([meter(0, 2, 4), meter(960 + 960, 3, 4)]);
  });

  it('is the nearest tick of the file, so that both move by the same', async () => {
    const { tracks, musicalTime } = await load(
      {
        tempos: [
          [0, 60],
          [480, 90],
        ],
      },
      1.0004
    );
    expect(tracks[0].clips[0].start).toBe(1);
    expect(musicalTime.tempos[1].tick).toBe(960);
  });

  it('leaves time signatures out that it takes off the bar line, with one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const file: Parameters<typeof midiBytes>[0] = {
      tempos: [[0, 60]],
      meters: [
        [0, 4, 4],
        [1920, 3, 4],
      ],
    };
    expect((await load(file)).musicalTime.meters).toHaveLength(2);
    expect(warn).not.toHaveBeenCalled();
    expect((await load(file, 1)).musicalTime.meters).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('left out, or less than half a tick: nothing moves', async () => {
    const file: Parameters<typeof midiBytes>[0] = { tempos: [[0, 60]] };
    for (const start of [undefined, 0, 0.0005]) {
      const { tracks, musicalTime } = await load(file, start);
      expect(tracks[0].clips[0].start).toBe(0);
      expect(musicalTime.tempos).toEqual([{ tick: 0, bpm: 60 }]);
    }
  });
});
