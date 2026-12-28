import type { MeterChange } from '../meterChanges';

export interface MeterEntry {
  tick: number;
  numerator: number;
  denominator: number;
}

/**
 * Scans a beat number sequence and detects meter (time signature) changes.
 *
 * Each beat in the input has a `beat` number (1-indexed). When the beat resets
 * to 1, we count how many beats were in the previous bar and derive the numerator.
 *
 * @param beats - Array of beat events with `time` (seconds) and `beat` (1-indexed number).
 * @param firstBeat - Where beats[0] is on the timeline, in quarter notes from 0.
 * @returns The time signatures in order. Always includes one at beat 0.
 */
export function detectMeterChanges(
  beats: { time: number; beat: number }[],
  firstBeat: number
): MeterChange[] {
  const DEFAULT_NUMERATOR = 4;
  const DENOMINATOR = 4;

  const defaultResult: MeterChange[] = [
    { beat: 0, numerator: DEFAULT_NUMERATOR, denominator: DENOMINATOR },
  ];

  if (beats.length === 0) {
    return defaultResult;
  }

  // Find the index of the first downbeat (beat === 1)
  const firstDownbeatIndex = beats.findIndex((b) => b.beat === 1);

  if (firstDownbeatIndex === -1) {
    // No downbeat found — default to 4/4
    return defaultResult;
  }

  // Collect completed bars: for each bar, record its start beat index and beat count
  const bars: { beatIndex: number; count: number }[] = [];
  let barStartBeatIndex = firstDownbeatIndex;

  for (let i = firstDownbeatIndex + 1; i < beats.length; i++) {
    if (beats[i].beat === 1) {
      bars.push({ beatIndex: barStartBeatIndex, count: i - barStartBeatIndex });
      barStartBeatIndex = i;
    }
  }

  if (bars.length === 0) {
    // Only one downbeat observed — can't determine meter
    return defaultResult;
  }

  // Build raw meter entries: emit a new entry only when numerator changes
  const rawEntries: MeterChange[] = [];
  let prevNumerator = -1;

  for (const bar of bars) {
    const numerator = bar.count;
    if (numerator !== prevNumerator) {
      const beat = firstBeat + bar.beatIndex;
      rawEntries.push({ beat, numerator, denominator: DENOMINATOR });
      prevNumerator = numerator;
    }
  }

  // Ensure beat 0 is always present
  if (rawEntries.length === 0) {
    return defaultResult;
  }

  if (rawEntries[0].beat === 0) {
    return rawEntries;
  }

  // First entry is after beat 0 — prepend beat 0 with the same numerator
  const beat0Entry: MeterChange = {
    beat: 0,
    numerator: rawEntries[0].numerator,
    denominator: DENOMINATOR,
  };

  // If the first raw entry has the same numerator as beat 0, we don't need it as a
  // separate entry (they'd be adjacent duplicates). Drop the first raw entry and use
  // the beat-0 entry to represent it.
  const rest = rawEntries[0].numerator === beat0Entry.numerator ? rawEntries.slice(1) : rawEntries;

  return [beat0Entry, ...rest];
}
