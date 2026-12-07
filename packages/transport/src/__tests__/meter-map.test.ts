// packages/transport/src/__tests__/meter-map.test.ts
import { describe, it, expect, vi } from 'vitest';
import { MeterMap } from '../timeline/meter-map';
import type { Tick } from '../types';

describe('MeterMap', () => {
  it('defaults to 4/4', () => {
    const mm = new MeterMap(960);
    const meter = mm.getMeter();
    expect(meter.numerator).toBe(4);
    expect(meter.denominator).toBe(4);
  });

  it('constructor accepts initial meter', () => {
    const mm = new MeterMap(960, 6, 8);
    const meter = mm.getMeter();
    expect(meter.numerator).toBe(6);
    expect(meter.denominator).toBe(8);
  });

  it('ticksPerBeat for 4/4 at 960 PPQN', () => {
    const mm = new MeterMap(960);
    expect(mm.ticksPerBeat()).toBe(960); // quarter note
  });

  it('ticksPerBeat for 6/8 at 960 PPQN', () => {
    const mm = new MeterMap(960, 6, 8);
    expect(mm.ticksPerBeat()).toBe(480); // eighth note
  });

  it('ticksPerBar for 4/4', () => {
    const mm = new MeterMap(960);
    expect(mm.ticksPerBar()).toBe(3840);
  });

  it('ticksPerBar for 7/8', () => {
    const mm = new MeterMap(960, 7, 8);
    expect(mm.ticksPerBar()).toBe(3360);
  });

  it('ticksPerBar for 6/8', () => {
    const mm = new MeterMap(960, 6, 8);
    expect(mm.ticksPerBar()).toBe(2880);
  });

  it('ppqn getter returns PPQN', () => {
    const mm = new MeterMap(960);
    expect(mm.ppqn).toBe(960);
  });

  it('setMeter at tick 0 replaces default', () => {
    const mm = new MeterMap(960);
    mm.setMeter(3, 4);
    expect(mm.getMeter().numerator).toBe(3);
    expect(mm.getMeter().denominator).toBe(4);
  });

  it('validates numerator is positive integer', () => {
    const mm = new MeterMap(960);
    expect(() => mm.setMeter(0, 4)).toThrow();
    expect(() => mm.setMeter(-1, 4)).toThrow();
    expect(() => mm.setMeter(1.5, 4)).toThrow();
  });

  it('validates denominator is power of 2', () => {
    const mm = new MeterMap(960);
    expect(() => mm.setMeter(4, 3)).toThrow();
    expect(() => mm.setMeter(4, 5)).toThrow();
    expect(() => mm.setMeter(4, 0)).toThrow();
  });

  it('accepts denominator 1 (whole note) and 16', () => {
    const mm = new MeterMap(960);
    mm.setMeter(4, 1);
    expect(mm.ticksPerBeat()).toBe(3840); // whole note
    mm.setMeter(4, 16);
    expect(mm.ticksPerBeat()).toBe(240); // sixteenth note
  });

  it('validates atTick is non-negative', () => {
    const mm = new MeterMap(960);
    expect(() => mm.setMeter(4, 4, -1 as Tick)).toThrow();
  });

  it('setMeter at bar boundary inserts entry', () => {
    const mm = new MeterMap(960); // 4/4, ticksPerBar = 3840
    mm.setMeter(7, 8, 3840 as Tick); // switch to 7/8 at bar 2
    expect(mm.getMeter(0 as Tick).numerator).toBe(4);
    expect(mm.getMeter(3840 as Tick).numerator).toBe(7);
    expect(mm.getMeter(3840 as Tick).denominator).toBe(8);
  });

  it('setMeter off a bar line throws and changes nothing', () => {
    const mm = new MeterMap(960); // 4/4, ticksPerBar = 3840
    mm.setMeter(7, 8, 3840 as Tick);
    expect(() => mm.setMeter(3, 4, 1000 as Tick)).toThrow(/tick 1000 is not on a bar line/);
    expect(() => mm.setMeter(3, 4, 7680 as Tick)).toThrow(/not on a bar line/); // 7/8 from 3840
    expect(mm.getMeter(1000 as Tick)).toEqual({ numerator: 4, denominator: 4 });
    expect(mm.getMeter(3840 as Tick)).toEqual({ numerator: 7, denominator: 8 });
    expect(mm.getMeter(7680 as Tick)).toEqual({ numerator: 7, denominator: 8 });
  });

  it('setMeter at tick 0 keeps a later change at its bar', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick); // bar 2 in 4/4
    mm.setMeter(6, 8); // tick 0 becomes 6/8 (ticksPerBar=2880)
    expect(mm.getMeter(0 as Tick).numerator).toBe(6);
    // The 7/8 still starts bar 2, now at 2880.
    expect(mm.barToTick(2)).toBe(2880);
    expect(mm.getMeter(2880 as Tick)).toEqual({ numerator: 7, denominator: 8 });
    expect(mm.getMeter(2879 as Tick).numerator).toBe(6);
  });

  it('setMeter at tick 0 keeps a later change at its bar, not at the next bar line in ticks', () => {
    // 4/4 → 3/4 at tick 0 with a 7/8 at bar 3 (7680): bar 3 is now 5760.
    // Moving forward in ticks to the next 3/4 bar line would give 8640, bar 4.
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 7680 as Tick);
    mm.setMeter(3, 4);
    expect(mm.getEntryAt(5760 as Tick)).toEqual({
      tick: 5760,
      numerator: 7,
      denominator: 8,
      barAtTick: 2,
    });
    expect(mm.tickToBar(5760 as Tick)).toBe(3);
  });

  it('a meter inserted before a later change keeps the later change at its bar', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, (4 * 3840) as Tick); // bar 5 in 4/4
    mm.setMeter(3, 4, 3840 as Tick); // bars 2-4 become 3/4 (2880 each)
    expect(mm.barToTick(5)).toBe(3840 + 3 * 2880);
    expect(mm.getMeter(mm.barToTick(5))).toEqual({ numerator: 7, denominator: 8 });
    expect(mm.getMeter((mm.barToTick(5) - 1) as Tick)).toEqual({ numerator: 3, denominator: 4 });
  });

  it('warns about nothing when later changes keep their bars', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick);
    mm.setMeter(6, 8); // the 7/8 moves to 2880, still bar 2
    mm.setMeter(5, 4, 2880 as Tick);
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('clearMeters preserves non-default initial meter', () => {
    const mm = new MeterMap(960, 6, 8);
    mm.setMeter(4, 4, 2880 as Tick);
    mm.clearMeters();
    expect(mm.getMeter().numerator).toBe(6);
    expect(mm.getMeter().denominator).toBe(8);
  });

  it('barToTick round-trips after removeMeter', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick);
    mm.removeMeter(3840 as Tick);
    // After removal, back to 4/4 everywhere
    expect(mm.barToTick(2)).toBe(3840);
    expect(mm.barToTick(3)).toBe(7680);
    expect(mm.tickToBar(3840 as Tick)).toBe(2);
  });

  it('barToTick with single meter', () => {
    const mm = new MeterMap(960); // 4/4
    expect(mm.barToTick(1)).toBe(0);
    expect(mm.barToTick(2)).toBe(3840);
    expect(mm.barToTick(3)).toBe(7680);
  });

  it('barToTick with mixed meters', () => {
    const mm = new MeterMap(960); // 4/4
    mm.setMeter(7, 8, 3840 as Tick); // bar 2 starts 7/8 (ticksPerBar = 3360)
    expect(mm.barToTick(1)).toBe(0); // bar 1: 4/4
    expect(mm.barToTick(2)).toBe(3840); // bar 2: 7/8 starts
    expect(mm.barToTick(3)).toBe(3840 + 3360); // bar 3: still 7/8
  });

  it('tickToBar with single meter', () => {
    const mm = new MeterMap(960);
    expect(mm.tickToBar(0 as Tick)).toBe(1);
    expect(mm.tickToBar(3840 as Tick)).toBe(2);
    expect(mm.tickToBar(5000 as Tick)).toBe(2); // mid-bar 2
  });

  it('tickToBar with mixed meters', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick);
    expect(mm.tickToBar(0 as Tick)).toBe(1);
    expect(mm.tickToBar(3840 as Tick)).toBe(2);
    expect(mm.tickToBar((3840 + 3360) as Tick)).toBe(3);
  });

  it('isBarBoundary', () => {
    const mm = new MeterMap(960); // 4/4
    expect(mm.isBarBoundary(0 as Tick)).toBe(true);
    expect(mm.isBarBoundary(960 as Tick)).toBe(false); // beat 2
    expect(mm.isBarBoundary(3840 as Tick)).toBe(true); // bar 2
  });

  it('isBarBoundary with 6/8', () => {
    const mm = new MeterMap(960, 6, 8); // ticksPerBar = 2880
    expect(mm.isBarBoundary(0 as Tick)).toBe(true);
    expect(mm.isBarBoundary(480 as Tick)).toBe(false); // beat 2 (eighth note)
    expect(mm.isBarBoundary(2880 as Tick)).toBe(true); // bar 2
  });

  it('removeMeter removes entry', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick);
    mm.removeMeter(3840 as Tick);
    expect(mm.getMeter(3840 as Tick).numerator).toBe(4); // back to 4/4
  });

  it('removeMeter at tick 0 throws', () => {
    const mm = new MeterMap(960);
    expect(() => mm.removeMeter(0 as Tick)).toThrow();
  });

  it('clearMeters resets to single entry', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick);
    mm.setMeter(3, 4, 7200 as Tick);
    mm.clearMeters();
    expect(mm.getMeter(3840 as Tick).numerator).toBe(4); // default 4/4
  });

  it('barToTick round-trips with tickToBar', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick);
    for (let bar = 1; bar <= 10; bar++) {
      const tick = mm.barToTick(bar);
      expect(mm.tickToBar(tick)).toBe(bar);
    }
  });

  it('setMeter at tick 0 keeps barToTick and tickToBar round-tripping', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick); // bar 2 in 4/4
    mm.setMeter(6, 8); // change tick 0 to 6/8 (ticksPerBar=2880)
    for (let bar = 1; bar <= 6; bar++) {
      expect(mm.tickToBar(mm.barToTick(bar))).toBe(bar);
    }
  });

  it('setMeter updating an existing non-zero entry recomputes cache', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick);
    // Update the same tick with different meter
    mm.setMeter(5, 4, 3840 as Tick);
    expect(mm.getMeter(3840 as Tick).numerator).toBe(5);
    expect(mm.getMeter(3840 as Tick).denominator).toBe(4);
    // barToTick should still work
    expect(mm.barToTick(2)).toBe(3840);
    expect(mm.tickToBar(3840 as Tick)).toBe(2);
  });

  it('setMeter at an existing entry replaces it instead of adding a second one', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick);
    mm.setMeter(5, 4, 3840 as Tick);
    // One entry at 3840: removing it leaves the opening 4/4 there.
    mm.removeMeter(3840 as Tick);
    expect(mm.getMeter(3840 as Tick)).toEqual({ numerator: 4, denominator: 4 });
    expect(mm.getEntryAt(3840 as Tick).tick).toBe(0);
  });

  it('setMeter at tick 0 replaces the opening entry', () => {
    const mm = new MeterMap(960);
    mm.setMeter(3, 4);
    mm.setMeter(7, 8, 2880 as Tick); // bar 2 of 3/4
    mm.setMeter(2, 4); // replaces the 3/4; the 7/8 stays at bar 2
    expect(mm.getEntryAt(0 as Tick)).toMatchObject({ tick: 0, numerator: 2, denominator: 4 });
    expect(mm.barToTick(2)).toBe(1920);
    expect(mm.getMeter(1920 as Tick)).toEqual({ numerator: 7, denominator: 8 });
    expect(mm.tickToBar(1919 as Tick)).toBeLessThan(2);
  });

  it('barToTick throws for bar < 1', () => {
    const mm = new MeterMap(960);
    expect(() => mm.barToTick(0)).toThrow();
    expect(() => mm.barToTick(-1)).toThrow();
  });

  it('removeMeter warns for non-existent tick', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mm = new MeterMap(960);
    mm.removeMeter(9999 as Tick);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('no entry at tick'));
    warnSpy.mockRestore();
  });

  it('isBarBoundary with mixed meters: old bar boundary is not bar boundary in new meter', () => {
    const mm = new MeterMap(960);
    mm.setMeter(7, 8, 3840 as Tick); // bar 2 starts 7/8 (ticksPerBar=3360)
    // 7680 was bar 3 in 4/4 (2*3840), but in 7/8 section:
    // 7680 - 3840 = 3840, 3840 % 3360 = 480 ≠ 0
    expect(mm.isBarBoundary(7680 as Tick)).toBe(false);
    // Actual bar 3 in 7/8: 3840 + 3360 = 7200
    expect(mm.isBarBoundary(7200 as Tick)).toBe(true);
  });
});

describe('MeterMap constructor validation', () => {
  it('applies the same meter validation as setMeter', () => {
    // Previously the constructor bypassed _validateMeter, so an invalid
    // initial meter silently corrupted every bar computation.
    expect(() => new MeterMap(960, 0, 4)).toThrow(/numerator/);
    expect(() => new MeterMap(960, 33, 4)).toThrow(/numerator/);
    expect(() => new MeterMap(960, 4, 3)).toThrow(/power of 2/);
    expect(() => new MeterMap(960, 4, 64)).toThrow(/power of 2/);
    expect(() => new MeterMap(0, 4, 4)).toThrow(/ppqn must be a whole number from 1/);
    expect(() => new MeterMap(-960, 4, 4)).toThrow(/ppqn must be a whole number from 1/);
  });

  it('accepts valid initial meters', () => {
    expect(() => new MeterMap(960, 7, 8)).not.toThrow();
    expect(new MeterMap(960, 7, 8).getMeter()).toEqual({ numerator: 7, denominator: 8 });
  });
});

describe('MeterMap ppqn divisibility validation', () => {
  it('rejects meters whose ticksPerBeat would be fractional', () => {
    // ppqn 6, denominator 16: ticksPerBeat = 6*4/16 = 1.5 — bar boundaries
    // would land on fractional ticks and corrupt barToTick/tickToBar.
    expect(() => new MeterMap(6, 4, 16)).toThrow(/not a whole number of ticks/);
    const map = new MeterMap(6, 4, 4); // 6*4/4 = 6, fine
    expect(() => map.setMeter(3, 16)).toThrow(/not a whole number of ticks/);
  });

  it('accepts all denominators up to 32 at the default ppqn', () => {
    for (const d of [1, 2, 4, 8, 16, 32]) {
      expect(() => new MeterMap(960, 4, d)).not.toThrow();
    }
  });

  it('removeMeter keeps a later change at its bar under the preceding meter', () => {
    // 4/4 → 3/4 at bar 2 (3840) → 7/8 at bar 6 (3840 + 4 * 2880 = 15360).
    // Removing the 3/4 leaves 4/4 to bar 6, which starts at 5 * 3840 = 19200.
    // (15360 is a 4/4 bar line too, bar 5: keeping the tick would change the bar.)
    const map = new MeterMap(960, 4, 4);
    map.setMeter(3, 4, 3840 as Tick);
    map.setMeter(7, 8, 15360 as Tick);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    map.removeMeter(3840 as Tick);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    expect(map.getEntryAt(19200 as Tick)).toEqual({
      tick: 19200,
      numerator: 7,
      denominator: 8,
      barAtTick: 5,
    });
    expect(map.getMeter(19199 as Tick)).toEqual({ numerator: 4, denominator: 4 });
    expect(map.barToTick(6)).toBe(19200);
  });
});
