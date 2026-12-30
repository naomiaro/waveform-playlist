import { describe, it, expect } from 'vitest';
import {
  snapToTicks,
  computeMusicalTicks,
  meterSegmentsInRange,
  ticksToBarBeat,
} from '../utils/musicalTicks';
import { snapTickToGrid } from '../utils/gridSnap';
import type { MeterEntry, MusicalTick, MusicalTickParams, SnapTo } from '../utils/musicalTicks';

const PPQN = 960;

// ---------------------------------------------------------------------------
// snapToTicks — 4/4 at 960 PPQN
// ---------------------------------------------------------------------------
describe('snapToTicks — 4/4 at 960 PPQN', () => {
  const ts44: [number, number] = [4, 4];

  it('bar → 3840', () => {
    expect(snapToTicks('bar', ts44, PPQN)).toBe(3840);
  });

  it('beat → 960', () => {
    expect(snapToTicks('beat', ts44, PPQN)).toBe(960);
  });

  it('1/2 → 1920', () => {
    expect(snapToTicks('1/2', ts44, PPQN)).toBe(1920);
  });

  it('1/4 → 960', () => {
    expect(snapToTicks('1/4', ts44, PPQN)).toBe(960);
  });

  it('1/8 → 480', () => {
    expect(snapToTicks('1/8', ts44, PPQN)).toBe(480);
  });

  it('1/16 → 240', () => {
    expect(snapToTicks('1/16', ts44, PPQN)).toBe(240);
  });

  it('1/32 → 120', () => {
    expect(snapToTicks('1/32', ts44, PPQN)).toBe(120);
  });

  it('1/2T → 1280', () => {
    expect(snapToTicks('1/2T', ts44, PPQN)).toBe(1280);
  });

  it('1/4T → 640', () => {
    expect(snapToTicks('1/4T', ts44, PPQN)).toBe(640);
  });

  it('1/8T → 320', () => {
    expect(snapToTicks('1/8T', ts44, PPQN)).toBe(320);
  });

  it('1/16T → 160', () => {
    expect(snapToTicks('1/16T', ts44, PPQN)).toBe(160);
  });

  it('off → 0', () => {
    expect(snapToTicks('off', ts44, PPQN)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// snapToTicks — 6/8 at 960 PPQN
// ---------------------------------------------------------------------------
describe('snapToTicks — 6/8 at 960 PPQN', () => {
  const ts68: [number, number] = [6, 8];

  // beat = ppqn * (4 / 8) = 480
  // bar  = 6 * 480 = 2880
  it('bar → 2880', () => {
    expect(snapToTicks('bar', ts68, PPQN)).toBe(2880);
  });

  it('beat → 480', () => {
    expect(snapToTicks('beat', ts68, PPQN)).toBe(480);
  });

  // Straight subdivisions are always relative to a quarter note (ppqn), independent of time sig
  it('1/4 → 960', () => {
    expect(snapToTicks('1/4', ts68, PPQN)).toBe(960);
  });

  it('1/8 → 480', () => {
    expect(snapToTicks('1/8', ts68, PPQN)).toBe(480);
  });

  it('1/16 → 240', () => {
    expect(snapToTicks('1/16', ts68, PPQN)).toBe(240);
  });

  it('off → 0', () => {
    expect(snapToTicks('off', ts68, PPQN)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// snapToTicks — 3/4 at 960 PPQN
// ---------------------------------------------------------------------------
describe('snapToTicks — 3/4 at 960 PPQN', () => {
  const ts34: [number, number] = [3, 4];

  // beat = 960, bar = 3 * 960 = 2880
  it('bar → 2880', () => {
    expect(snapToTicks('bar', ts34, PPQN)).toBe(2880);
  });

  it('beat → 960', () => {
    expect(snapToTicks('beat', ts34, PPQN)).toBe(960);
  });

  it('1/4 → 960', () => {
    expect(snapToTicks('1/4', ts34, PPQN)).toBe(960);
  });

  it('1/8 → 480', () => {
    expect(snapToTicks('1/8', ts34, PPQN)).toBe(480);
  });

  it('1/4T → 640', () => {
    expect(snapToTicks('1/4T', ts34, PPQN)).toBe(640);
  });

  it('off → 0', () => {
    expect(snapToTicks('off', ts34, PPQN)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// snapTickToGrid
// ---------------------------------------------------------------------------
describe('snapTickToGrid', () => {
  const meterEntries44 = [{ tick: 0, numerator: 4, denominator: 4 }];

  it('snaps to nearest beat (960)', () => {
    // 500 is closer to 960 than to 0 — rounds to 960
    expect(snapTickToGrid(500, 'beat', meterEntries44, PPQN)).toBe(960);
  });

  it('snaps down to nearest beat', () => {
    // 400 is closer to 0 than to 960 — rounds to 0
    expect(snapTickToGrid(400, 'beat', meterEntries44, PPQN)).toBe(0);
  });

  it('snaps down to nearest bar when closer to 0', () => {
    // 1900 / 3840 = 0.495 → rounds to 0
    expect(snapTickToGrid(1900, 'bar', meterEntries44, PPQN)).toBe(0);
  });

  it('snaps up to nearest bar', () => {
    // 2000 when bar=3840 → 2000/3840=0.52 → rounds to 1 → 3840
    expect(snapTickToGrid(2100, 'bar', meterEntries44, PPQN)).toBe(3840);
  });

  it('snaps to nearest 1/16 (240)', () => {
    // 250 / 240 = 1.04 → rounds to 1 → 240
    expect(snapTickToGrid(250, '1/16', meterEntries44, PPQN)).toBe(240);
  });

  it('snaps to nearest 1/4T (640)', () => {
    // 650 / 640 = 1.015 → rounds to 1 → 640
    expect(snapTickToGrid(650, '1/4T', meterEntries44, PPQN)).toBe(640);
  });

  it('off — returns tick unchanged', () => {
    expect(snapTickToGrid(777, 'off', meterEntries44, PPQN)).toBe(777);
  });

  it('zero tick returns zero', () => {
    expect(snapTickToGrid(0, 'beat', meterEntries44, PPQN)).toBe(0);
  });

  it('tick already on grid returns same value', () => {
    expect(snapTickToGrid(1920, '1/2', meterEntries44, PPQN)).toBe(1920);
  });

  // Multi-meter snapping
  const multiMeter = [
    { tick: 0, numerator: 4, denominator: 4 },
    { tick: 3840, numerator: 3, denominator: 4 },
  ];

  it('snaps to bar in 3/4 region relative to meter start', () => {
    // 3/4 bar = 2880 ticks. Bar 3 starts at 3840 + 2880 = 6720.
    // Tick 5500 is in the 3/4 region. 5500 - 3840 = 1660, 1660/2880 = 0.576 → rounds to 1 → 3840 + 2880 = 6720
    expect(snapTickToGrid(5500, 'bar', multiMeter, PPQN)).toBe(6720);
  });

  it('snaps to beat in 3/4 region relative to meter start', () => {
    // In 3/4 region (starts at 3840), beat = 960 ticks.
    // Tick 4500, offset from 3840 = 660, 660/960 = 0.6875 → rounds to 1 → 3840 + 960 = 4800
    expect(snapTickToGrid(4500, 'beat', multiMeter, PPQN)).toBe(4800);
  });

  it('tick at meter boundary uses new meter', () => {
    // Tick 3840 is exactly at the 3/4 boundary.
    // Snapping to bar: offset = 0, rounds to 0 → 3840
    expect(snapTickToGrid(3840, 'bar', multiMeter, PPQN)).toBe(3840);
  });

  it('tick just before meter boundary uses old meter', () => {
    // Tick 3839 is in the 4/4 region. 3839/3840 ≈ 1 → rounds to 1 → 3840
    expect(snapTickToGrid(3839, 'bar', multiMeter, PPQN)).toBe(3840);
  });
});

// ---------------------------------------------------------------------------
// snapTickToGrid — odd meters: grid lines restart at each bar line (#643)
// ---------------------------------------------------------------------------
describe('snapTickToGrid in odd meters restarts the grid at each bar line', () => {
  // 7/8 at 960 PPQN: bar = 3360, beat (eighth) = 480. A quarter-note grid is
  // 0, 960, 1920, 2880, then the BAR LINE at 3360 — never 3840 (the same rule
  // as @dawcore/transport's quantizeTick).
  const meter78 = [{ tick: 0, numerator: 7, denominator: 8 }];

  it('a tick just past the bar line snaps back to it, not forward to 3840', () => {
    expect(snapTickToGrid(3500, '1/4', meter78, PPQN)).toBe(3360);
  });

  it('the line after the last whole subdivision of a bar is the bar line (capped)', () => {
    // 3200: previous line 2880, next line capped at the bar (3360) — nearer.
    expect(snapTickToGrid(3200, '1/4', meter78, PPQN)).toBe(3360);
  });

  it('a subdivision longer than the remainder of the bar still caps at the bar line', () => {
    // half-note grid in 7/8: 0, 1920, then the bar line at 3360 (not 3840)
    expect(snapTickToGrid(3000, '1/2', meter78, PPQN)).toBe(3360);
  });

  it('lines in the second bar are counted from that bar, not from the meter entry', () => {
    // bar 2 starts at 3360: quarter lines 3360, 4320, ... — 3860 → 4320 (460 away vs 500)
    expect(snapTickToGrid(3860, '1/4', meter78, PPQN)).toBe(4320);
  });

  it('a tick on an odd-meter bar line is a fixed point', () => {
    expect(snapTickToGrid(3360, '1/4', meter78, PPQN)).toBe(3360);
    expect(snapTickToGrid(6720, '1/2', meter78, PPQN)).toBe(6720);
  });

  it('an exact tie snaps up, like quantizeTick', () => {
    // 480 is halfway between the quarter lines 0 and 960
    expect(snapTickToGrid(480, '1/4', meter78, PPQN)).toBe(960);
  });

  it('a later meter entry re-anchors the bars (4/4 → 7/8)', () => {
    const map = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 3840, numerator: 7, denominator: 8 },
    ];
    // 7/8 bar 2 starts at 3840 + 3360 = 7200; quarter lines before it: 6720 → cap 7200
    expect(snapTickToGrid(7000, '1/4', map, PPQN)).toBe(7200);
    expect(snapTickToGrid(7300, '1/4', map, PPQN)).toBe(7200);
  });
});

describe('snapTickToGrid: meters whose bar is not a multiple of the step', () => {
  // 3/4 at 960 PPQN: bar = 2880. A half-note grid is 0, 1920, then the bar
  // line at 2880 — not 3840 (which the meter-anchored snap used to offer).
  const meter34 = [{ tick: 0, numerator: 3, denominator: 4 }];

  it("3/4 '1/2': the line after 1920 is the bar line at 2880", () => {
    expect(snapTickToGrid(2800, '1/2', meter34, PPQN)).toBe(2880);
    expect(snapTickToGrid(2400, '1/2', meter34, PPQN)).toBe(2880); // tie → up
  });

  it("3/4 '1/4T' never crosses the bar line", () => {
    // 1/4T = 640: lines 0, 640, 1280, 1920, 2560, then the bar at 2880
    expect(snapTickToGrid(3100, '1/4T', meter34, PPQN)).toBe(2880);
  });

  it('a degenerate meter entry (numerator 0) still returns a finite tick', () => {
    const broken = [{ tick: 0, numerator: 0, denominator: 4 }];
    expect(snapTickToGrid(100, 'beat', broken, PPQN)).toBe(0);
    expect(snapTickToGrid(700, 'beat', broken, PPQN)).toBe(960);
  });

  it('the next line is capped at the following meter entry when entries are off the bar grid', () => {
    // 4/4 → 7/8 at 2000 (not a 4/4 bar boundary; detectMeterChanges never
    // builds such a map, but consumers may hand one in). The drawn grid ends
    // the 4/4 segment at 2000, so the snap must not offer 3840 there.
    const offGrid = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 2000, numerator: 7, denominator: 8 },
    ];
    expect(snapTickToGrid(1999, 'bar', offGrid, PPQN)).toBe(2000);
    expect(snapTickToGrid(1500, '1/2', offGrid, PPQN)).toBe(1920);
    expect(snapTickToGrid(1990, '1/2', offGrid, PPQN)).toBe(2000);
  });
});

describe('computeMusicalTicks draws bar lines only when a step does not fit the bar', () => {
  it('7/16 at 8 px a beat: the 2-beat group does not divide the bar, so every bar line', () => {
    const data = computeMusicalTicks({
      meterEntries: [{ tick: 0, numerator: 7, denominator: 16 }], // bar = 1680
      ticksPerPixel: 30,
      startPixel: 0,
      endPixel: 3360 / 30 + 1,
      ppqn: PPQN,
    });
    expect(data.ticks.map((t) => [t.pixel, t.type, t.label])).toEqual([
      [0, 'major', '1'],
      [56, 'minorMinor', undefined],
      [112, 'minorMinor', undefined],
    ]);
  });
});

// ---------------------------------------------------------------------------
// snapTickToGrid agrees with the drawn grid (computeMusicalTicks)
// ---------------------------------------------------------------------------
describe('snapTickToGrid lands on a drawn grid line where the drawn step is the snap step', () => {
  // The tiers draw a step that divides the bar or is a whole number of bars, so
  // each case picks the zoom at which every segment's drawn step is the snap step.
  const m78: MeterEntry[] = [{ tick: 0, numerator: 7, denominator: 8 }];
  const m54: MeterEntry[] = [{ tick: 0, numerator: 5, denominator: 4 }];
  const m716: MeterEntry[] = [{ tick: 0, numerator: 7, denominator: 16 }];
  const m44to78: MeterEntry[] = [
    { tick: 0, numerator: 4, denominator: 4 },
    { tick: 7680, numerator: 7, denominator: 8 },
  ];
  const cases: Array<{ name: string; entries: MeterEntry[]; snapTo: SnapTo; tpp: number }> = [
    { name: '7/8 at 8 px a beat', entries: m78, snapTo: 'bar', tpp: 60 },
    { name: '7/8 at 20 px a beat', entries: m78, snapTo: 'beat', tpp: 24 },
    { name: '7/8 at 20 px a beat', entries: m78, snapTo: '1/8', tpp: 24 },
    { name: '7/8 at 60 px a beat', entries: m78, snapTo: '1/16', tpp: 8 },
    { name: '5/4 at 8 px a beat', entries: m54, snapTo: 'bar', tpp: 120 },
    { name: '5/4 at 20 px a beat', entries: m54, snapTo: 'beat', tpp: 48 },
    { name: '5/4 at 60 px a beat', entries: m54, snapTo: '1/8', tpp: 16 },
    { name: '5/4 at 120 px a beat', entries: m54, snapTo: '1/16', tpp: 8 },
    { name: '7/16 at 8 px a beat', entries: m716, snapTo: 'bar', tpp: 30 },
    { name: '7/16 at 20 px a beat', entries: m716, snapTo: 'beat', tpp: 12 },
    { name: '7/16 at 20 px a beat', entries: m716, snapTo: '1/16', tpp: 12 },
    { name: '7/16 at 60 px a beat', entries: m716, snapTo: '1/32', tpp: 4 },
    { name: '4/4 → 7/8 at 4.8 px a quarter', entries: m44to78, snapTo: 'bar', tpp: 200 },
    { name: '4/4 → 7/8 at 32 px a quarter', entries: m44to78, snapTo: 'beat', tpp: 30 },
    { name: '4/4 → 7/8 at 60 px a quarter', entries: m44to78, snapTo: '1/8', tpp: 16 },
    { name: '4/4 → 7/8 at 120 px a quarter', entries: m44to78, snapTo: '1/16', tpp: 8 },
  ];
  const endTick = 4 * 3840;
  // Draw two 5/4 bars past the sweep so a snap to "the next bar line" near
  // the end of the sweep still has its line in the drawn set.
  const drawnEndTick = endTick + 2 * 4800;

  for (const { name, entries, snapTo, tpp } of cases) {
    it(`${name}: snap '${snapTo}' ↔ drawn lines`, () => {
      const data = computeMusicalTicks({
        meterEntries: entries,
        ticksPerPixel: tpp,
        startPixel: 0,
        endPixel: drawnEndTick / tpp,
        ppqn: PPQN,
        // fractional pixels, so each drawn tick is recovered exactly
        pixelOf: (tick) => tick / tpp,
      });
      const drawn = new Set(data.ticks.map((t) => Math.round(t.pixel * tpp)));
      expect(drawn.size).toBeGreaterThan(4);
      // Every drawn line is a fixed point of the snap…
      for (const line of drawn) {
        expect(snapTickToGrid(line, snapTo, entries, PPQN)).toBe(line);
      }
      // …and every snap result is a drawn line.
      for (let tick = 0; tick <= endTick; tick += 37) {
        const snapped = snapTickToGrid(tick, snapTo, entries, PPQN);
        expect(drawn.has(snapped), `tick ${tick} snapped to ${snapped}, which is not drawn`).toBe(
          true
        );
      }
    });
  }
});

// ---------------------------------------------------------------------------
// computeMusicalTicks
// ---------------------------------------------------------------------------
// At 4/4, 960 PPQN: ticksPerBeat = 960, ticksPerBar = 3840. Pixels per beat
// (960 / ticksPerPixel) picks the tier row (beatRulerSteps).
// ---------------------------------------------------------------------------
describe('computeMusicalTicks', () => {
  const meterEntries44 = [{ tick: 0, numerator: 4, denominator: 4 }];
  const labelsByPixel = (ticks: MusicalTick[]) =>
    Object.fromEntries(ticks.filter((t) => t.label !== undefined).map((t) => [t.pixel, t.label]));

  it('below 6 px a beat in 4/4 (ticksPerPixel=200) every tick is a bar line', () => {
    // 4.8 px a beat: f = 8, the 4-beat group is the bar (19.2 px); major every 8 bars
    const result = computeMusicalTicks({
      meterEntries: meterEntries44,
      ticksPerPixel: 200,
      startPixel: 0,
      endPixel: 400,
      ppqn: PPQN,
    });
    expect(result.ticks.map((t) => t.barIndex)).toEqual(Array.from({ length: 21 }, (_, i) => i));
    expect(result.ticks.map((t) => t.pixel)).toEqual(
      Array.from({ length: 21 }, (_, i) => Math.round(i * 19.2))
    );
    expect(result.ticks.filter((t) => t.type === 'major').map((t) => t.barIndex)).toEqual([
      0, 8, 16,
    ]);
    expect(labelsByPixel(result.ticks)).toEqual({ 0: '1', 154: '9', 307: '17' });
  });

  it('6 to 12 px a beat in 4/4 (ticksPerPixel=100): 2-beat ticks, minor bars, major every 4 bars', () => {
    const result = computeMusicalTicks({
      meterEntries: meterEntries44,
      ticksPerPixel: 100,
      startPixel: 0,
      endPixel: 400,
      ppqn: PPQN,
    });
    expect(result.ticks.map((t) => t.type)).toEqual(
      Array.from({ length: 21 }, (_, n) =>
        n % 8 === 0 ? 'major' : n % 2 === 0 ? 'minor' : 'minorMinor'
      )
    );
    expect(labelsByPixel(result.ticks)).toEqual({ 0: '1', 154: '5', 307: '9' });
  });

  it('filters ticks to the visible range, end excluded', () => {
    const result = computeMusicalTicks({
      meterEntries: meterEntries44,
      ticksPerPixel: 200,
      startPixel: 100,
      endPixel: 307,
      ppqn: PPQN,
    });
    expect(result.ticks.map((t) => t.pixel)).toEqual([
      115, 134, 154, 173, 192, 211, 230, 250, 269, 288,
    ]);
  });

  it('ticks are sorted by pixel', () => {
    const params: MusicalTickParams = {
      meterEntries: meterEntries44,
      ticksPerPixel: 100,
      startPixel: 0,
      endPixel: 500,
      ppqn: PPQN,
    };
    const result = computeMusicalTicks(params);

    for (let i = 1; i < result.ticks.length; i++) {
      expect(result.ticks[i].pixel).toBeGreaterThan(result.ticks[i - 1].pixel);
    }
  });

  it('far out (ticksPerPixel=5000) the group grows until it is 12 px', () => {
    // 0.192 px a beat: f = 128, 64-beat (16-bar) ticks 12.288 px apart
    const result = computeMusicalTicks({
      meterEntries: meterEntries44,
      ticksPerPixel: 5000,
      startPixel: 0,
      endPixel: 1000,
      ppqn: PPQN,
    });
    expect(result.ticks.length).toBe(82);
    result.ticks.forEach((t, n) => {
      expect(t.barIndex).toBe(16 * n);
      expect(t.pixel).toBe(Math.round(n * 12.288));
    });
  });

  it('includes all tiers at 96 px a beat (ticksPerPixel=10)', () => {
    const params: MusicalTickParams = {
      meterEntries: meterEntries44,
      ticksPerPixel: 10,
      startPixel: 0,
      endPixel: 500,
      ppqn: PPQN,
    };
    const result = computeMusicalTicks(params);

    const types = new Set(result.ticks.map((t) => t.type));
    expect(types.has('major')).toBe(true);
    expect(types.has('minor')).toBe(true);
    expect(types.has('minorMinor')).toBe(true);
  });

  it('returns correct pixelsPerQuarterNote', () => {
    const params: MusicalTickParams = {
      meterEntries: meterEntries44,
      ticksPerPixel: 100,
      startPixel: 0,
      endPixel: 100,
      ppqn: PPQN,
    };
    const result = computeMusicalTicks(params);

    // pixelsPerQuarterNote = ppqn / ticksPerPixel = 960 / 100 = 9.6
    expect(result.pixelsPerQuarterNote).toBeCloseTo(PPQN / 100);
  });

  it('handles meter change from 4/4 to 3/4', () => {
    // 9.6 px a beat. The one 4/4 bar is 38 px, so its label '1' is dropped
    // before the 3/4 segment's first bar ('2', kept). 3/4 falls back to bar
    // lines (the 2-beat group does not divide it), major every 4 bars.
    const result = computeMusicalTicks({
      meterEntries: [
        { tick: 0, numerator: 4, denominator: 4 },
        { tick: 3840, numerator: 3, denominator: 4 },
      ],
      ticksPerPixel: 100,
      startPixel: 0,
      endPixel: 1000,
      ppqn: 960,
    });
    expect(result.ticks[0]).toEqual({ pixel: 0, type: 'major', barIndex: 0, beat: 0 });
    expect(labelsByPixel(result.ticks)).toEqual({
      38: '2',
      154: '6',
      269: '10',
      384: '14',
      499: '18',
      614: '22',
      730: '26',
      845: '30',
      960: '34',
    });
  });

  it('handles meter change back and forth (4/4 → 3/4 → 4/4)', () => {
    // Bar 1: 4/4 (38 px). Bar 2: 3/4 (29 px). Both labels are dropped before the
    // next segment's first bar; the last segment labels bar 3 and every 4th bar.
    const result = computeMusicalTicks({
      meterEntries: [
        { tick: 0, numerator: 4, denominator: 4 },
        { tick: 3840, numerator: 3, denominator: 4 },
        { tick: 6720, numerator: 4, denominator: 4 },
      ],
      ticksPerPixel: 100,
      startPixel: 0,
      endPixel: 1200,
      ppqn: 960,
    });
    expect(labelsByPixel(result.ticks)).toEqual({
      67: '3',
      221: '7',
      374: '11',
      528: '15',
      682: '19',
      835: '23',
      989: '27',
      1142: '31',
    });
    const barIndices = result.ticks.map((t) => t.barIndex);
    for (let i = 1; i < barIndices.length; i++) {
      expect(barIndices[i]).toBeGreaterThanOrEqual(barIndices[i - 1]);
    }
  });
});

// ---------------------------------------------------------------------------
// ticksToBarBeat — 1-based bar.beat conversion, multi-meter aware
// ---------------------------------------------------------------------------
describe('meterSegmentsInRange', () => {
  const entries: MeterEntry[] = [
    { tick: 0, numerator: 4, denominator: 4 },
    { tick: 7680, numerator: 3, denominator: 4 },
    { tick: 13440, numerator: 7, denominator: 8 },
  ];

  it('gives the segments that reach into the range, with their ends', () => {
    expect(meterSegmentsInRange(entries, 8000, 14000)).toEqual([
      { meter: entries[1], index: 1, start: 7680, end: 13440, hasNext: true },
      { meter: entries[2], index: 2, start: 13440, end: Number.MAX_SAFE_INTEGER, hasNext: false },
    ]);
  });

  it('starts at the segment the range starts in, and stops before an entry at the range end', () => {
    expect(meterSegmentsInRange(entries, 0, 7680).map((s) => s.index)).toEqual([0]);
    expect(meterSegmentsInRange(entries, 7679, 7681).map((s) => s.index)).toEqual([0, 1]);
    expect(meterSegmentsInRange(entries, 20000, 30000).map((s) => s.index)).toEqual([2]);
  });

  it('starts at the first entry when every entry is after the range start', () => {
    const late = [{ tick: 1000, numerator: 3, denominator: 4 }];
    expect(meterSegmentsInRange(late, -500, 2000)).toEqual([
      { meter: late[0], index: 0, start: 1000, end: Number.MAX_SAFE_INTEGER, hasNext: false },
    ]);
    expect(meterSegmentsInRange(late, -500, 1000)).toEqual([]);
  });

  it('reads an empty meter list as 4/4 from tick 0', () => {
    expect(meterSegmentsInRange([], 0, 100)).toEqual([
      {
        meter: { tick: 0, numerator: 4, denominator: 4 },
        index: 0,
        start: 0,
        end: Number.MAX_SAFE_INTEGER,
        hasNext: false,
      },
    ]);
  });

  it('refuses a write to the 4/4 entry of an empty meter list, so a later call still gets 4/4', () => {
    const [first] = meterSegmentsInRange([], 0, 100);
    expect(() => {
      first.meter.numerator = 3;
    }).toThrow(TypeError);
    expect(meterSegmentsInRange([], 0, 100)[0].meter).toEqual({
      tick: 0,
      numerator: 4,
      denominator: 4,
    });
  });

  it('is empty for a NaN bound', () => {
    expect(meterSegmentsInRange(entries, 0, NaN)).toEqual([]);
    expect(meterSegmentsInRange(entries, NaN, 100)).toEqual([]);
  });
});

describe('ticksToBarBeat', () => {
  const single44 = [{ tick: 0, numerator: 4, denominator: 4 }];

  it('tick 0 → 1.1 (4/4 @960)', () => {
    expect(ticksToBarBeat(0, single44, 960)).toEqual({ bar: 1, beat: 1 });
  });

  it('tick 960 → 1.2 (4/4 @960)', () => {
    expect(ticksToBarBeat(960, single44, 960)).toEqual({ bar: 1, beat: 2 });
  });

  it('tick 3840 → 2.1 (4/4 @960)', () => {
    expect(ticksToBarBeat(3840, single44, 960)).toEqual({ bar: 2, beat: 1 });
  });

  it('tick 7680 → 3.1 (4/4 @960)', () => {
    expect(ticksToBarBeat(7680, single44, 960)).toEqual({ bar: 3, beat: 1 });
  });

  it('multi-meter: 4/4 from tick 0 then 3/4 from tick 7680 — tick 7680 → 3.1', () => {
    const meters = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 7680, numerator: 3, denominator: 4 },
    ];
    expect(ticksToBarBeat(7680, meters, 960)).toEqual({ bar: 3, beat: 1 });
  });

  it('multi-meter: tick 7680+960 → 3.2', () => {
    const meters = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 7680, numerator: 3, denominator: 4 },
    ];
    expect(ticksToBarBeat(7680 + 960, meters, 960)).toEqual({ bar: 3, beat: 2 });
  });

  it('multi-meter: tick 7680+2880 (one full 3/4 bar) → 4.1', () => {
    const meters = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 7680, numerator: 3, denominator: 4 },
    ];
    expect(ticksToBarBeat(7680 + 2880, meters, 960)).toEqual({ bar: 4, beat: 1 });
  });

  it('empty meterEntries defaults to 4/4 from tick 0', () => {
    expect(ticksToBarBeat(3840, [], 960)).toEqual({ bar: 2, beat: 1 });
  });

  it('a ppqn isValidPpqn refuses gives { bar: 1, beat: 1 }', () => {
    for (const ppqn of [0, -10, NaN, Infinity, 1.5, 0.5]) {
      expect(ticksToBarBeat(10, single44, ppqn)).toEqual({ bar: 1, beat: 1 });
    }
  });
});

describe('snapToTicks: the finer values and the values without ticks', () => {
  it('gives 1/64, 1/128, 1/32T and 1/64T in whole ticks at 960 and 192 PPQN', () => {
    expect(snapToTicks('1/64', [4, 4], 960)).toBe(60);
    expect(snapToTicks('1/128', [4, 4], 960)).toBe(30);
    expect(snapToTicks('1/32T', [4, 4], 960)).toBe(80);
    expect(snapToTicks('1/64T', [4, 4], 960)).toBe(40);
    expect(snapToTicks('1/64', [4, 4], 192)).toBe(12);
    expect(snapToTicks('1/128', [4, 4], 192)).toBe(6);
    expect(snapToTicks('1/32T', [4, 4], 192)).toBe(16);
    expect(snapToTicks('1/64T', [4, 4], 192)).toBe(8);
  });

  it('gives 0 for a value that is not musical, and for an unknown one', () => {
    for (const value of ['smart', 'second', 'sample'] as SnapTo[]) {
      expect(snapToTicks(value, [4, 4], 960)).toBe(0);
    }
    expect(snapToTicks('nope' as SnapTo, [4, 4], 960)).toBe(0);
  });

  it('leaves the tick unchanged for an unknown value (no NaN)', () => {
    expect(snapTickToGrid(1000, 'nope' as SnapTo, [], 960)).toBe(1000);
  });

  it('gives 0, and leaves the tick unchanged, for a ppqn isValidPpqn refuses', () => {
    for (const ppqn of [0, -1, NaN, Infinity, 1.5, 0.5]) {
      expect(snapToTicks('beat', [4, 4], ppqn)).toBe(0);
      expect(snapToTicks('1/8', [4, 4], ppqn)).toBe(0);
      expect(snapTickToGrid(100.3, 'beat', [], ppqn)).toBe(100.3);
    }
  });
});
