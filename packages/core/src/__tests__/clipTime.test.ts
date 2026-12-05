import { describe, it, expect } from 'vitest';
import {
  CLIP_TIME_LIMIT_SECONDS,
  CLIP_TIME_LIMIT_UNITS,
  CLIP_TIME_UNITS_PER_SECOND,
  clipTimeOverLimit,
  clipTimeLimitMessage,
  clipRunsPastSource,
  clipPastSourceMessage,
  clipDurationUnits,
  clipEndUnits,
  clipSourceEndUnits,
  clipSourceSamples,
  clipTimeSeconds,
  clipTimeUnits,
  clipTimelineSamples,
  fitClipToSource,
} from '../clipTime';
import { SOURCE_END_TOLERANCE_UNITS } from '../sourceEndTolerance';

const COMMON_RATES = [8000, 11025, 22050, 32000, 44100, 48000, 88200, 96000, 192000];

interface Times {
  start: number;
  duration: number;
  offset: number;
}

/** A seeded generator, so a failure can be repeated. */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Random splits, boundary trims and moves of one clip, each computed in units. */
function editedTrack(
  random: () => number,
  enter: (t: number) => number,
  steps: number,
  enterOffset: (t: number) => number = enter
): Times[] {
  const seconds = clipTimeSeconds;
  const units = clipTimeUnits;
  let clips: Times[] = [
    {
      start: enter(random() * 3000),
      duration: enter(60 + random() * 3000),
      offset: enterOffset(random() * 5),
    },
  ];
  for (let step = 0; step < steps; step++) {
    const choice = random();
    if (choice < 0.5) {
      const index = Math.floor(random() * clips.length);
      const clip = clips[index];
      if (clip.duration < 0.5) continue;
      const start = units(clip.start);
      const duration = clipDurationUnits(clip);
      const at = units(enter(clip.start + clip.duration * (0.1 + 0.8 * random())));
      if (at <= start || at >= start + duration) continue;
      clips.splice(
        index,
        1,
        { start: seconds(start), duration: seconds(at - start), offset: clip.offset },
        {
          start: seconds(at),
          duration: seconds(start + duration - at),
          offset: seconds(units(clip.offset) + at - start),
        }
      );
    } else if (choice < 0.8 && clips.length > 1) {
      const index = Math.floor(random() * (clips.length - 1));
      const left = clips[index];
      const right = clips[index + 1];
      const room = Math.min(left.duration, right.duration) * 0.4;
      const delta = units(enter((random() - 0.5) * 2 * room));
      clips[index] = {
        ...left,
        start: seconds(units(left.start)),
        duration: seconds(clipDurationUnits(left) + delta),
      };
      clips[index + 1] = {
        start: seconds(units(right.start) + delta),
        duration: seconds(clipDurationUnits(right) - delta),
        offset: seconds(units(right.offset) + delta),
      };
    } else {
      const delta = units(enter(random() * 100));
      clips = clips.map((clip) => ({
        ...clip,
        start: seconds(units(clip.start) + delta),
        duration: seconds(clipDurationUnits(clip)),
      }));
    }
  }
  return clips;
}

describe('clip times on one grid', () => {
  it('every common sample rate divides the grid', () => {
    for (const rate of COMMON_RATES) {
      expect(CLIP_TIME_UNITS_PER_SECOND % rate).toBe(0);
    }
  });

  it('adds 0.1 and 0.2 to exactly 0.3, which doubles do not', () => {
    expect(0.1 + 0.2 === 0.3).toBe(false);
    expect(clipTimeUnits(0.1) + clipTimeUnits(0.2)).toBe(clipTimeUnits(0.3));
  });

  it("a clip's end is the unit of start + duration", () => {
    expect(clipEndUnits({ start: 0.1, duration: 0.2 })).toBe(clipTimeUnits(0.3));
    expect(clipDurationUnits({ start: 0.1, duration: 0.2 })).toBe(clipTimeUnits(0.2));
  });

  it('clips an app laid end to end in decimal seconds touch, where the units of the parts would overlap', () => {
    // 1.000015 and 2.000015 each round up to a unit; 3.00003 rounds down.
    expect(clipTimeUnits(1.000015) + clipTimeUnits(2.000015)).toBe(clipTimeUnits(3.00003) + 1);
    expect(clipEndUnits({ start: 1.000015, duration: 2.000015 })).toBe(clipTimeUnits(3.00003));
    const random = generator(42);
    for (let i = 0; i < 20000; i++) {
      const start = Math.round(random() * 3600e6) / 1e6;
      const duration = Math.round((0.001 + random() * 600) * 1e6) / 1e6;
      expect(clipEndUnits({ start, duration })).toBe(clipTimeUnits(start + duration));
      // The next start typed as its own decimal, not computed as the sum.
      const typed = Number((start + duration).toFixed(6));
      expect(clipEndUnits({ start, duration })).toBe(clipTimeUnits(typed));
    }
  });

  it('units come back from seconds unchanged', () => {
    for (const units of [1, 2 ** 40, 2 ** 52]) {
      expect(clipTimeUnits(clipTimeSeconds(units))).toBe(units);
    }
  });

  it('a time that is a whole sample comes back as that sample', () => {
    for (const rate of COMMON_RATES) {
      for (const sample of [0, 1, 12345, 480000001]) {
        const span = clipTimelineSamples({ start: sample / rate, duration: 1 }, rate);
        expect(span.startSample).toBe(sample);
        expect(span.durationSamples).toBe(rate);
      }
    }
  });

  it("derives the samples of a source from the clip's offset and duration", () => {
    expect(clipSourceSamples({ start: 0, offset: 0.5, duration: 1 }, 48000)).toEqual({
      offsetSamples: 24000,
      durationSamples: 48000,
    });
    expect(clipSourceSamples({ start: 0, offset: 0.5, duration: 1 }, 44100)).toEqual({
      offsetSamples: 22050,
      durationSamples: 44100,
    });
  });

  it("a source's length is its rounded end minus its rounded offset, not the duration rounded alone", () => {
    // 0.4 of a sample in, 0.4 of a sample long: the end (0.8) is sample 1.
    expect(
      clipSourceSamples({ start: 0, offset: 0.4 / 44100, duration: 0.4 / 44100 }, 44100)
    ).toEqual({
      offsetSamples: 0,
      durationSamples: 1,
    });
  });

  it('counts the end in the source from the parts, as the edits count it (#1064)', () => {
    const U = CLIP_TIME_UNITS_PER_SECOND;
    // An offset half a unit past 147,002,186 units, a start on a sample at
    // 48000 Hz and a length of 93,110,553 units. Counted from the parts the
    // end in the source is 240,112,740 units, half a sample past sample
    // 40,835 (5,880 units a sample), so sample 40,836; the unit of
    // offset + duration is one less, and that is sample 40,835.
    const left = {
      start: 86_998 / 48000,
      offset: (147_002_186 + 0.5) / U,
      duration: 93_110_553 / U,
    };
    expect(clipTimeUnits(left.offset)).toBe(147_002_187);
    expect(clipDurationUnits(left)).toBe(93_110_553);
    expect(clipTimeUnits(left.offset + left.duration)).toBe(240_112_739);
    expect(clipSourceEndUnits(left)).toBe(240_112_740);
    expect(clipSourceSamples(left, 48000)).toEqual({
      offsetSamples: 25_000,
      durationSamples: 15_836,
    });
    // The right half of a split there starts in its source where the left
    // half ends, as splitClip writes its offset.
    const right = {
      start: clipTimeSeconds(clipEndUnits(left)),
      offset: clipTimeSeconds(clipTimeUnits(left.offset) + clipDurationUnits(left)),
      duration: 1,
    };
    expect(clipSourceSamples(right, 48000).offsetSamples).toBe(40_836);
  });

  it('the parts of an edited clip meet in their source at every rate (#1064)', () => {
    // Offsets half a unit between two units, where the unit of offset +
    // duration and the parts disagree most often.
    const halfUnit = (t: number) =>
      (Math.floor(t * CLIP_TIME_UNITS_PER_SECOND) + 0.5) / CLIP_TIME_UNITS_PER_SECOND;
    const random = generator(24681357);
    let boundaries = 0;
    for (let track = 0; track < 300; track++) {
      const clips = editedTrack(random, (t) => Math.round(t * 48000) / 48000, 40, halfUnit);
      for (let index = 0; index + 1 < clips.length; index++) {
        const left = clips[index];
        const right = clips[index + 1];
        boundaries++;
        expect(clipSourceEndUnits(left)).toBe(clipTimeUnits(right.offset));
        // A rate of one sample per unit shows every unit the two counts
        // differ by; at the common rates only those at a half sample show.
        for (const rate of [44100, 48000, 96000, 47999, CLIP_TIME_UNITS_PER_SECOND]) {
          const a = clipSourceSamples(left, rate);
          const b = clipSourceSamples(right, rate);
          expect(a.offsetSamples + a.durationSamples, `at ${rate}`).toBe(b.offsetSamples);
        }
      }
    }
    expect(boundaries).toBeGreaterThan(2000);
  });

  it('rounds each end and subtracts, so a length is the rounded end minus the rounded start', () => {
    // 1/3 s and 2/3 s at 44100: 14700 and 29400; from 0.1 s the ends are rounded apart.
    const span = clipTimelineSamples({ start: 0.1000113, duration: 0.3333333 }, 44100);
    const end = Math.round((0.1000113 + 0.3333333) * 44100);
    expect(span.startSample + span.durationSamples).toBe(end);
  });

  it('clips that touch stay touching through random edits, at every rate', () => {
    const entries: Array<[string, (t: number) => number]> = [
      ['whole samples at 48000', (t) => Math.round(t * 48000) / 48000],
      ['whole samples at 44100', (t) => Math.round(t * 44100) / 44100],
      ['whole samples at 47999', (t) => Math.round(t * 47999) / 47999],
      ['any double', (t) => t],
    ];
    for (const [label, enter] of entries) {
      const random = generator(987654321);
      let boundaries = 0;
      for (let track = 0; track < 500; track++) {
        const clips = editedTrack(random, enter, 60);
        for (let index = 0; index + 1 < clips.length; index++) {
          const left = clips[index];
          const right = clips[index + 1];
          boundaries++;
          expect(clipEndUnits(left), label).toBe(clipTimeUnits(right.start));
          for (const rate of [44100, 48000, 96000, 47999]) {
            const a = clipTimelineSamples(left, rate);
            const b = clipTimelineSamples(right, rate);
            expect(a.startSample + a.durationSamples, `${label} at ${rate}`).toBe(b.startSample);
          }
        }
      }
      expect(boundaries).toBeGreaterThan(5000);
    }
  });
});

describe('the limit of clip times (#1066)', () => {
  const U = CLIP_TIME_UNITS_PER_SECOND;
  // A small seeded generator (mulberry32), so a failure names the same pairs
  // on every run; its period is far beyond the pairs drawn here.
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /**
   * How many of `count` clips, a start and a duration on the grid with the end
   * in [low, high) units, read their end back a unit off: an edit stores the
   * start and the duration, and `clipEndUnits` reads the unit of their sum.
   */
  const endsReadBackOff = (low: number, high: number, count: number) => {
    const next = random(1066);
    let off = 0;
    for (let i = 0; i < count; i++) {
      const end = low + Math.floor(next() * (high - low));
      const startUnits = Math.floor(next() * end);
      const start = clipTimeSeconds(startUnits);
      const duration = clipTimeSeconds(end - startUnits);
      if (Math.round((start + duration) * U) !== end) off++;
    }
    return off;
  };

  it('is 2^22 seconds, a whole number of units a double holds', () => {
    expect(CLIP_TIME_LIMIT_SECONDS).toBe(4_194_304);
    expect(CLIP_TIME_LIMIT_UNITS).toBe(CLIP_TIME_LIMIT_SECONDS * CLIP_TIME_UNITS_PER_SECOND);
    expect(Number.isSafeInteger(CLIP_TIME_LIMIT_UNITS)).toBe(true);
  });

  it('below it a clip end stored as start and duration reads back as its unit', () => {
    expect(endsReadBackOff(0, CLIP_TIME_LIMIT_UNITS, 200_000)).toBe(0);
    // The last 2^20 units below the limit, where the doubles are coarsest.
    expect(endsReadBackOff(CLIP_TIME_LIMIT_UNITS - 2 ** 20, CLIP_TIME_LIMIT_UNITS, 200_000)).toBe(
      0
    );
  });

  it('above 2^51 / U seconds (about 7.98 million) an end can read back a unit off', () => {
    // Why the limit is not higher: there the sum of two doubles can round past
    // the half unit.
    const low = Math.ceil(2 ** 51 / U) * U;
    expect(endsReadBackOff(low, 2 ** 23 * U, 200_000)).toBeGreaterThan(0);
  });

  it('clipTimeOverLimit names the first time at or past it', () => {
    const L = CLIP_TIME_LIMIT_SECONDS;
    expect(clipTimeOverLimit({ start: L, offset: L, duration: 1 })).toBe('start');
    expect(clipTimeOverLimit({ start: 0, offset: L, duration: 1 })).toBe('offset');
    expect(clipTimeOverLimit({ start: L - 1, offset: 0, duration: 1 })).toBe('end');
    expect(clipTimeOverLimit({ start: 0, offset: L - 1, duration: 1 })).toBe('sourceEnd');
    expect(clipTimeOverLimit({ start: 0, offset: L - 2, duration: 1 })).toBeNull();
    expect(clipTimeOverLimit({ start: L - 2, offset: L - 2, duration: 1 })).toBeNull();
    // A time less than a unit below the limit is the limit's unit.
    expect(clipTimeOverLimit({ start: L - 1e-12, offset: 0, duration: 0 })).toBe('start');
    expect(clipTimeOverLimit({ start: NaN, offset: 0, duration: 1 })).toBeNull();
    // The offset is named before the end when both are past it.
    expect(clipTimeOverLimit({ start: L, offset: 0, duration: 1 })).toBe('start');
    expect(clipTimeOverLimit({ start: L - 1, offset: L, duration: 2 })).toBe('offset');
  });

  it('clipTimeLimitMessage says when a value below the limit is the limit on the grid', () => {
    const L = CLIP_TIME_LIMIT_SECONDS;
    const at = { start: L, offset: 0, duration: 1 };
    expect(clipTimeLimitMessage('start', at)).toBe(
      'start must be less than 4194304 seconds (2^22, about 48 days), got 4194304'
    );
    // Less than half a unit below the limit: its unit is the limit's.
    const hair = { start: L - 5e-10, offset: 0, duration: 1 };
    expect(clipTimeOverLimit(hair)).toBe('start');
    expect(clipTimeLimitMessage('start', hair)).toBe(
      'start must be less than 4194304 seconds (2^22, about 48 days), ' +
        'got 4194303.9999999995, which is 4194304 on the clip-time grid'
    );
    expect(clipTimeLimitMessage('end', { start: L - 1, offset: 0, duration: 1 })).toMatch(
      /^the end \(start \+ duration\) must be less than .*got 4194304$/
    );
  });
});

describe('clipRunsPastSource (#1093)', () => {
  const U = CLIP_TIME_UNITS_PER_SECOND;

  it('the margin is one sample at 44100 Hz', () => {
    expect(SOURCE_END_TOLERANCE_UNITS).toBe(U / 44100);
  });

  it('is true only past the end of the source by more than the margin, on the grid', () => {
    const clip = (offsetUnits: number, durationUnits: number) => ({
      start: 0,
      offset: clipTimeSeconds(offsetUnits),
      duration: clipTimeSeconds(durationUnits),
    });
    const source = clipTimeSeconds(10 * U);
    expect(clipRunsPastSource(clip(2 * U, 8 * U), source)).toBe(false);
    expect(clipRunsPastSource(clip(2 * U, 8 * U + SOURCE_END_TOLERANCE_UNITS), source)).toBe(false);
    expect(clipRunsPastSource(clip(2 * U, 8 * U + SOURCE_END_TOLERANCE_UNITS + 1), source)).toBe(
      true
    );
  });

  it('reads the length from the start to the end on the grid, as every edit does', () => {
    // At start 0 the clip ends on the margin; at a start between two units its
    // length on the grid is one unit more, past the margin.
    const duration = 1 + (SOURCE_END_TOLERANCE_UNITS + 0.2) / U;
    expect(clipRunsPastSource({ start: 0, offset: 0, duration }, 1)).toBe(false);
    const shifted = { start: 0.4 / U, offset: 0, duration };
    expect(clipDurationUnits(shifted)).toBe(clipTimeUnits(duration) + 1);
    expect(clipRunsPastSource(shifted, 1)).toBe(true);
  });

  it('does not judge a source length that is not a number', () => {
    expect(clipRunsPastSource({ start: 0, offset: 5, duration: 5 }, NaN)).toBe(false);
    expect(clipRunsPastSource({ start: 0, offset: 5, duration: 5 }, Infinity)).toBe(false);
  });

  it('the message names the source and both numbers', () => {
    expect(clipPastSourceMessage({ offset: 2, duration: 10 }, 10)).toBe(
      'the end in the source (offset + duration) is past the end of the source (10 s): offset 2 + duration 10'
    );
  });
});

describe('fitClipToSource: the one fit of audioTrack() and of an arriving loading clip', () => {
  const U = CLIP_TIME_UNITS_PER_SECOND;
  it('without a duration, the rest of the source after the offset', () => {
    expect(fitClipToSource({ start: 3, offset: 0.5 }, 2)).toEqual({
      duration: 1.5,
      overrunUnits: 0,
    });
  });
  it('a duration that fits is kept as given', () => {
    expect(fitClipToSource({ start: 3, offset: 0.5, duration: 1 }, 2)).toEqual({
      duration: 1,
      overrunUnits: 0,
    });
  });
  it('a duration past the end is cut to it, and the overrun counted in units', () => {
    expect(fitClipToSource({ start: 3, offset: 0.5, duration: 2 }, 2)).toEqual({
      duration: 1.5,
      overrunUnits: 0.5 * U,
    });
  });
  it('the length is counted on the grid from the start, as the end in the source is', () => {
    // Start and duration each 0.6 of a unit past a unit: the length on the
    // grid is one second, the unit of the duration alone one unit more. The
    // clip fits a one-second source and is kept as given.
    const start = 2 + 0.6 / U;
    const duration = 1 + 0.6 / U;
    expect(clipTimeUnits(duration)).toBe(U + 1);
    expect(clipDurationUnits({ start, duration })).toBe(U);
    expect(fitClipToSource({ start, offset: 0, duration }, 1)).toEqual({
      duration,
      overrunUnits: 0,
    });
  });
  it('null for an offset at or past the end of the source', () => {
    expect(fitClipToSource({ start: 0, offset: 2 }, 2)).toBeNull();
    expect(fitClipToSource({ start: 0, offset: 3, duration: 1 }, 2)).toBeNull();
  });
});
