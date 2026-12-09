import { describe, it, expect } from 'vitest';
import { beatStripeRanges } from '../gridStripes';

const FOUR_FOUR = [{ tick: 0, numerator: 4, denominator: 4 }];
/** 960 ppqn at 9.6 ticks per pixel: 100 px a quarter-note beat. */
const AT_100_PX = { ppqn: 960, ticksPerPixel: 9.6 };

describe('beatStripeRanges', () => {
  it.each([0, -9.6, Number.NaN, Infinity])(
    'draws nothing at a zoom of %s ticks per pixel',
    (zoom) => {
      expect(
        beatStripeRanges({
          ppqn: 960,
          ticksPerPixel: zoom,
          meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
          startPixel: 0,
          endPixel: 800,
        })
      ).toEqual([]);
    }
  );

  it('stripes every other beat of 4/4', () => {
    expect(
      beatStripeRanges({ ...AT_100_PX, meterEntries: FOUR_FOUR, startPixel: 0, endPixel: 800 })
    ).toEqual([
      { start: 0, end: 100 },
      { start: 200, end: 300 },
      { start: 400, end: 500 },
      { start: 600, end: 700 },
    ]);
  });

  it('alternates straight through 3/4: the second bar starts on an unstriped beat', () => {
    const meterEntries = [{ tick: 0, numerator: 3, denominator: 4 }];
    expect(beatStripeRanges({ ...AT_100_PX, meterEntries, startPixel: 0, endPixel: 600 })).toEqual([
      { start: 0, end: 100 },
      { start: 200, end: 300 },
      { start: 400, end: 500 },
    ]);
  });

  it('leaves out a stripe that ends before the range and keeps the next one', () => {
    const stripes = beatStripeRanges({
      ...AT_100_PX,
      meterEntries: FOUR_FOUR,
      startPixel: 150,
      endPixel: 450,
    });
    expect(stripes).not.toContainEqual({ start: 0, end: 100 });
    expect(stripes).toEqual([
      { start: 200, end: 300 },
      { start: 400, end: 500 },
    ]);
  });

  it('includes the stripe that starts before the range and reaches into it', () => {
    expect(
      beatStripeRanges({ ...AT_100_PX, meterEntries: FOUR_FOUR, startPixel: 250, endPixel: 450 })
    ).toEqual([
      { start: 200, end: 300 },
      { start: 400, end: 500 },
    ]);
  });

  it('keeps the parity of the segment when the range starts on an unstriped beat', () => {
    expect(
      beatStripeRanges({ ...AT_100_PX, meterEntries: FOUR_FOUR, startPixel: 350, endPixel: 650 })
    ).toEqual([
      { start: 400, end: 500 },
      { start: 600, end: 700 },
    ]);
  });

  it('starts again at a meter change, so two striped beats touch after an odd segment', () => {
    const meterEntries = [
      { tick: 0, numerator: 3, denominator: 4 },
      { tick: 3 * 960, numerator: 4, denominator: 4 },
    ];
    expect(beatStripeRanges({ ...AT_100_PX, meterEntries, startPixel: 0, endPixel: 800 })).toEqual([
      { start: 0, end: 100 },
      { start: 200, end: 300 },
      { start: 300, end: 400 },
      { start: 500, end: 600 },
      { start: 700, end: 800 },
    ]);
  });

  it('clips a stripe at the end of its segment', () => {
    // The first segment ends half way through its third beat.
    const meterEntries = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 2.5 * 960, numerator: 4, denominator: 4 },
    ];
    expect(beatStripeRanges({ ...AT_100_PX, meterEntries, startPixel: 0, endPixel: 500 })).toEqual([
      { start: 0, end: 100 },
      { start: 200, end: 250 },
      { start: 250, end: 350 },
      { start: 450, end: 550 },
    ]);
  });

  it('gives no empty stripe where a beat start rounds onto the end of its segment', () => {
    // 76909.31 + 35576 × 14 rounds to the next entry's tick: beat 35576 (even)
    // would start where the segment ends.
    const meterEntries = [
      { tick: 76909.31, numerator: 4, denominator: 2 },
      { tick: 76909.31 + 35576 * 14, numerator: 4, denominator: 2 },
    ];
    const stripes = beatStripeRanges({
      meterEntries,
      ppqn: 7,
      ticksPerPixel: 1,
      startPixel: 574_950,
      endPixel: 575_000,
    });
    expect(stripes).toEqual([
      { start: 574_945, end: 574_959 },
      { start: 574_973, end: 574_987 },
    ]);
  });

  it('draws no stripes at 600 px a beat or at 11 px a beat', () => {
    const range = { meterEntries: FOUR_FOUR, ppqn: 960, startPixel: 0, endPixel: 2000 };
    expect(beatStripeRanges({ ...range, ticksPerPixel: 960 / 600 })).toEqual([]);
    expect(beatStripeRanges({ ...range, ticksPerPixel: 960 / 11 })).toEqual([]);
  });

  it('draws stripes from 12 px a beat, and up to but not at 512 px a beat', () => {
    const range = { meterEntries: FOUR_FOUR, ppqn: 960, startPixel: 0, endPixel: 2000 };
    // 960 / 80 = 12 and 960 / 1.875 = 512, both exact.
    expect(beatStripeRanges({ ...range, ticksPerPixel: 80 })[1]).toEqual({ start: 24, end: 36 });
    expect(beatStripeRanges({ ...range, ticksPerPixel: 1.875 })).toEqual([]);
    expect(beatStripeRanges({ ...range, ticksPerPixel: 960 / 511 })[1]).toEqual({
      start: 1022,
      end: 1533,
    });
  });

  it('decides the bounds per segment: a segment out of them gives no stripes, the others do', () => {
    // 4.8 ticks per pixel: a quarter note is 200 px, a whole note 800 px.
    const range = { ppqn: 960, ticksPerPixel: 4.8, startPixel: 0, endPixel: 2400 };
    const fourFourThenTwoOne = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 3840, numerator: 2, denominator: 1 },
    ];
    expect(beatStripeRanges({ ...range, meterEntries: fourFourThenTwoOne })).toEqual([
      { start: 0, end: 200 },
      { start: 400, end: 600 },
    ]);
    const twoOneThenFourFour = [
      { tick: 0, numerator: 2, denominator: 1 },
      { tick: 7680, numerator: 4, denominator: 4 },
    ];
    expect(beatStripeRanges({ ...range, meterEntries: twoOneThenFourFour })).toEqual([
      { start: 1600, end: 1800 },
      { start: 2000, end: 2200 },
    ]);
  });

  it('draws 4/4 from tick 0 for an empty meter list', () => {
    expect(
      beatStripeRanges({ ...AT_100_PX, meterEntries: [], startPixel: 0, endPixel: 400 })
    ).toEqual([
      { start: 0, end: 100 },
      { start: 200, end: 300 },
    ]);
  });

  it('places stripes with the pixelOf given', () => {
    const pixelOf = (tick: number) => Math.floor(tick / 9.6) + 1;
    expect(
      beatStripeRanges({
        ...AT_100_PX,
        meterEntries: FOUR_FOUR,
        startPixel: 0,
        endPixel: 400,
        pixelOf,
      })
    ).toEqual([
      { start: 1, end: 101 },
      { start: 201, end: 301 },
    ]);
  });

  it('keeps the stripe of the segment before the range that pixelOf moves into it', () => {
    // 100 px a beat; pixelOf draws a tick up to one pixel right of its place. The
    // 3/4 segment ends exactly at the range start (3000 ticks, 300 px), and its
    // last striped beat is drawn to pixel 301.
    const meterEntries = [
      { tick: 0, numerator: 3, denominator: 4 },
      { tick: 3000, numerator: 4, denominator: 4 },
    ];
    const pixelOf = (tick: number) => Math.floor(tick / 10) + 1;
    expect(
      beatStripeRanges({
        meterEntries,
        ppqn: 1000,
        ticksPerPixel: 10,
        startPixel: 300,
        endPixel: 500,
        pixelOf,
      })
    ).toEqual([
      { start: 201, end: 301 },
      { start: 301, end: 401 },
    ]);
  });

  it('bounds the work by the range, far along the timeline', () => {
    const near = beatStripeRanges({
      ...AT_100_PX,
      meterEntries: FOUR_FOUR,
      startPixel: 1e12,
      endPixel: 1e12 + 1000,
    });
    expect(near).toHaveLength(5);
    expect(near[0]).toEqual({ start: 1e12, end: 1e12 + 100 });
    const far = beatStripeRanges({
      ...AT_100_PX,
      meterEntries: FOUR_FOUR,
      startPixel: 1e300,
      endPixel: 1e300 + 1000,
    });
    expect(far).toEqual([]);
  });

  it('draws nothing past Number.MAX_SAFE_INTEGER ticks, where the ruler draws no ticks', () => {
    // 1e15 px at 9.6 ticks per pixel is 9.6e15 ticks, past 2^53 − 1.
    expect(
      beatStripeRanges({
        ...AT_100_PX,
        meterEntries: FOUR_FOUR,
        startPixel: 1e15,
        endPixel: 1e15 + 1000,
      })
    ).toEqual([]);
  });

  it('draws nothing in a segment whose numerator is not a whole number of 1 or more', () => {
    for (const numerator of [0, 3.5]) {
      const meterEntries = [{ tick: 0, numerator, denominator: 4 }];
      expect(
        beatStripeRanges({ ...AT_100_PX, meterEntries, startPixel: 0, endPixel: 800 })
      ).toEqual([]);
    }
  });

  it('is empty for a zoom or range that is not a finite number, or a ppqn isValidPpqn refuses', () => {
    const base = { meterEntries: FOUR_FOUR, ppqn: 960, ticksPerPixel: 9.6 };
    expect(beatStripeRanges({ ...base, ticksPerPixel: 0, startPixel: 0, endPixel: 800 })).toEqual(
      []
    );
    expect(beatStripeRanges({ ...base, ticksPerPixel: NaN, startPixel: 0, endPixel: 800 })).toEqual(
      []
    );
    for (const ppqn of [0, -1, NaN, Infinity]) {
      expect(beatStripeRanges({ ...base, ppqn, startPixel: 0, endPixel: 800 })).toEqual([]);
    }
    // A beat of 100 px at each ppqn, a zoom that draws stripes at a valid one.
    for (const ppqn of [1.5, 0.5]) {
      const range = { ...base, ppqn, ticksPerPixel: ppqn / 100, startPixel: 0, endPixel: 800 };
      expect(beatStripeRanges(range)).toEqual([]);
    }
    expect(beatStripeRanges({ ...base, startPixel: 0, endPixel: Infinity })).toEqual([]);
    expect(beatStripeRanges({ ...base, startPixel: NaN, endPixel: 800 })).toEqual([]);
  });

  it('places stripes with a pixelOf the caller gives', () => {
    const pixelOf = (tick: number) => Math.floor(tick / 9.6) + 3;
    expect(
      beatStripeRanges({
        ...AT_100_PX,
        meterEntries: FOUR_FOUR,
        startPixel: 0,
        endPixel: 400,
        pixelOf,
      })
    ).toEqual([
      { start: 3, end: 103 },
      { start: 203, end: 303 },
    ]);
  });
});
