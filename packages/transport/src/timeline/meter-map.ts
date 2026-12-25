// packages/transport/src/timeline/meter-map.ts
import { meterEntriesProblem, meterProblem, shownValue } from '@waveform-playlist/core';
import type { MusicalTime } from '@waveform-playlist/core';
import type { Tick, MeterEntry, MeterSignature } from '../types';

interface MutableMeterEntry {
  tick: Tick;
  numerator: number;
  denominator: number;
  barAtTick: number;
}

export class MeterMap {
  private _ppqn: number;
  private _entries: MutableMeterEntry[];

  constructor(ppqn: number, numerator: number = 4, denominator: number = 4) {
    this._ppqn = ppqn;
    // Same gate setMeter() applies — without it, an invalid initial meter
    // (numerator 0, non-power-of-2 denominator) silently corrupts every
    // bar computation that follows.
    this._validateMeter(numerator, denominator);
    this._entries = [{ tick: 0 as Tick, numerator, denominator, barAtTick: 0 }];
  }

  get ppqn(): number {
    return this._ppqn;
  }

  /** The entries, in tick order. */
  get entries(): readonly MeterEntry[] {
    return this._entries;
  }

  /** Replaces every entry: the first at tick 0, each other on a bar line of
   *  the one before it. A list that breaks a rule throws and changes nothing. */
  replaceMeters(meters: MusicalTime['meters']): void {
    const problem = meterEntriesProblem(meters, this._ppqn);
    if (problem !== null) throw new Error('[waveform-playlist] MeterMap: ' + problem);
    const entries: MutableMeterEntry[] = [];
    for (const { tick, numerator, denominator } of meters) {
      const prev = entries[entries.length - 1];
      const barAtTick = prev
        ? prev.barAtTick + (tick - prev.tick) / this._ticksPerBarForEntry(prev)
        : 0;
      entries.push({ tick: tick as Tick, numerator, denominator, barAtTick });
    }
    this._entries = entries;
  }

  getMeter(atTick: Tick = 0 as Tick): MeterSignature {
    const entry = this._entryAt(atTick);
    return { numerator: entry.numerator, denominator: entry.denominator };
  }

  /** Sets the meter from `atTick` (a bar line of the meter there; tick 0 when
   *  omitted). Every later meter change keeps its bar number: its tick is
   *  recomputed from the bars before it. An invalid meter, a negative tick or
   *  a tick off a bar line throws and changes nothing. */
  setMeter(numerator: number, denominator: number, atTick: Tick = 0 as Tick): void {
    this._validateMeter(numerator, denominator);

    if (!(atTick >= 0)) {
      throw new Error(
        '[waveform-playlist] MeterMap: atTick must be non-negative, got ' + shownValue(atTick)
      );
    }
    if (!this.isBarBoundary(atTick)) {
      throw new Error(
        '[waveform-playlist] MeterMap.setMeter: tick ' +
          atTick +
          ' is not on a bar line of the meter there (a bar is ' +
          this.ticksPerBar(atTick) +
          ' ticks)'
      );
    }

    let i = this._entries.length - 1;
    while (i > 0 && this._entries[i].tick > atTick) i--;

    if (this._entries[i].tick === atTick) {
      this._entries[i] = { ...this._entries[i], numerator, denominator };
    } else {
      const barAtTick = this._computeBarAtTick(atTick);
      this._entries.splice(i + 1, 0, { tick: atTick, numerator, denominator, barAtTick });
      i = i + 1;
    }
    this._placeLaterEntriesByBar(i);
  }

  /** Removes the meter change at `atTick`; the later ones keep their bar
   *  numbers under the meter before it. Tick 0 throws; a tick with no change
   *  warns. */
  removeMeter(atTick: Tick): void {
    if (atTick === 0) {
      throw new Error('[waveform-playlist] MeterMap: cannot remove meter at tick 0');
    }
    const idx = this._entries.findIndex((e) => e.tick === atTick);
    if (idx > 0) {
      this._entries.splice(idx, 1);
      this._placeLaterEntriesByBar(idx - 1);
    } else if (idx === -1) {
      console.warn('[waveform-playlist] MeterMap.removeMeter: no entry at tick ' + atTick);
    }
  }

  clearMeters(): void {
    const first = this._entries[0];
    this._entries = [{ ...first, barAtTick: 0 }];
  }

  ticksPerBeat(atTick: Tick = 0 as Tick): number {
    const entry = this._entryAt(atTick);
    return this._ppqn * (4 / entry.denominator);
  }

  ticksPerBar(atTick: Tick = 0 as Tick): number {
    const entry = this._entryAt(atTick);
    return entry.numerator * this._ppqn * (4 / entry.denominator);
  }

  barToTick(bar: number): Tick {
    if (bar < 1) {
      throw new Error('[waveform-playlist] MeterMap: bar must be >= 1, got ' + shownValue(bar));
    }
    const targetBar = bar - 1; // 0-indexed
    for (let i = 0; i < this._entries.length; i++) {
      const nextBar = i < this._entries.length - 1 ? this._entries[i + 1].barAtTick : Infinity;
      if (targetBar < nextBar) {
        const barsInto = targetBar - this._entries[i].barAtTick;
        const tpb = this._ticksPerBarForEntry(this._entries[i]);
        return (this._entries[i].tick + barsInto * tpb) as Tick;
      }
    }
    return 0 as Tick; // unreachable — last iteration always matches (nextBar = Infinity)
  }

  tickToBar(tick: Tick): number {
    const entry = this._entryAt(tick);
    const ticksInto = tick - entry.tick;
    const tpb = this._ticksPerBarForEntry(entry);
    return entry.barAtTick + Math.floor(ticksInto / tpb) + 1; // 1-indexed
  }

  isBarBoundary(tick: Tick): boolean {
    const entry = this._entryAt(tick);
    const ticksInto = tick - entry.tick;
    const tpb = this._ticksPerBarForEntry(entry);
    return ticksInto % tpb === 0;
  }

  /** Internal: get the full entry at a tick (for MetronomePlayer beat grid anchoring) */
  getEntryAt(tick: Tick): MeterEntry {
    return this._entryAt(tick);
  }

  private _entryAt(tick: Tick): MutableMeterEntry {
    let lo = 0;
    let hi = this._entries.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this._entries[mid].tick <= tick) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return this._entries[lo];
  }

  private _ticksPerBarForEntry(entry: MutableMeterEntry): number {
    return entry.numerator * this._ppqn * (4 / entry.denominator);
  }

  private _computeBarAtTick(tick: Tick): number {
    const entry = this._entryAt(tick);
    const ticksInto = tick - entry.tick;
    const tpb = this._ticksPerBarForEntry(entry);
    return entry.barAtTick + ticksInto / tpb;
  }

  /** After the entry at `fromIndex` changed (or the one after it was
   *  removed), each later entry keeps its bar number and moves to where that
   *  bar now starts. Bar numbers are whole, so every entry stays on a bar line
   *  of the meter before it. */
  private _placeLaterEntriesByBar(fromIndex: number): void {
    for (let i = Math.max(1, fromIndex + 1); i < this._entries.length; i++) {
      const prev = this._entries[i - 1];
      const bars = this._entries[i].barAtTick - prev.barAtTick;
      const tick = (prev.tick + bars * this._ticksPerBarForEntry(prev)) as Tick;
      this._entries[i] = { ...this._entries[i], tick };
    }
  }

  private _validateMeter(numerator: number, denominator: number): void {
    const problem = meterProblem(numerator, denominator, this._ppqn);
    if (problem !== null) throw new Error('[waveform-playlist] MeterMap: ' + problem);
  }
}
