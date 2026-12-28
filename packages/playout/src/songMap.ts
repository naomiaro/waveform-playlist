import { tempoOf, type MusicalTime } from '@waveform-playlist/core';

/** How long one step of a glide is, in seconds. */
const GLIDE_STEP = 0.05;

/** The longest a Transport that is off the song's tick may take to be on it again. */
const LONGEST_CATCH_UP = 0.5;

/** Below this much of a tick, two places are one: the rounding of a long song. */
export const TICK_EPSILON = 1e-4;

/** The whole tick a place is on. */
export function wholeTick(tick: number): number {
  return Math.floor(tick + TICK_EPSILON);
}

/** A tempo up to the place `until`, in seconds of the song. */
export interface TempoStep {
  bpm: number;
  until: number;
}

/** The song's tempos, in the ticks of Tone's Transport. */
export interface SongMap {
  readonly time: MusicalTime;
  readonly ppqn: number;
  readonly tonePpq: number;
  tickAt(seconds: number): number;
  secondsAt(tick: number): number;
  /**
   * What Tone's Transport runs at from `seconds` on. Tone has no ramp that goes
   * as core's do, so a glide is cut into steps, each at the average tempo of its
   * stretch: Tone is on the song's tick at the end of each. No step of a glide
   * goes past `limit`.
   */
  stepFrom(seconds: number, limit: number): TempoStep;
  /**
   * The same when Tone is at `tick` there, up to a few ticks from the song: at
   * the end of the step it is on the song's tick.
   */
  stepFromTick(seconds: number, tick: number, limit: number): TempoStep;
  /**
   * The same for a larger distance, at no less than half and no more than twice
   * the song's tempo; `null` when that takes too long.
   */
  catchUp(seconds: number, tick: number, limit: number): TempoStep | null;
}

/** `ppqn` is what the ticks of `time` are counted in when it does not say, `tonePpq` what Tone counts in. */
export function createSongMap(time: MusicalTime, ppqn: number, tonePpq: number): SongMap {
  const { secondsToTicks, ticksToSeconds } = tempoOf(time, ppqn);
  const perListTick = ppqn / (time.ppqn ?? ppqn);
  const ratio = tonePpq / ppqn;
  const tickAt = (seconds: number) => secondsToTicks(seconds) * ratio;
  const secondsAt = (tick: number) => ticksToSeconds(tick / ratio);
  const bpmFor = (ticks: number, seconds: number) => (ticks / tonePpq / seconds) * 60;
  const starts = time.tempos.map(({ tick }) => ticksToSeconds(tick * perListTick));

  const stepFrom = (seconds: number, limit: number): TempoStep => {
    const after = starts.findIndex((start) => start > seconds + 1e-9);
    const index = (after === -1 ? starts.length : after) - 1;
    const { bpm } = time.tempos[Math.max(0, index)] ?? { bpm: 120 };
    if (after === -1) return { bpm, until: Infinity };
    if ((time.tempos[after].interpolation ?? 'step') === 'step') {
      return { bpm, until: starts[after] };
    }
    const until = Math.min(starts[after], seconds + GLIDE_STEP, limit);
    return { bpm: bpmFor(tickAt(until) - tickAt(seconds), until - seconds), until };
  };

  const stepFromTick = (seconds: number, tick: number, limit: number): TempoStep => {
    // With few ticks in a beat it takes some more of them.
    const enough = Math.max(seconds + GLIDE_STEP, secondsAt(tick + 4));
    // Not past the song's next tempo, or what is on that is late, unless it is too near.
    const next = starts.find((start) => tickAt(start) >= tick + 2) ?? Infinity;
    const until = Math.min(enough, next, limit);
    return { bpm: Math.max(1, bpmFor(tickAt(until) - tick, until - seconds)), until };
  };

  const catchUp = (seconds: number, tick: number, limit: number): TempoStep | null => {
    const own = tickAt(seconds);
    for (let length = GLIDE_STEP; length <= LONGEST_CATCH_UP + 1e-9; length += GLIDE_STEP) {
      const until = Math.min(seconds + length, limit);
      const share = (tickAt(until) - tick) / (tickAt(until) - own);
      if (share >= 0.5 && share <= 2) {
        return { bpm: bpmFor(tickAt(until) - tick, until - seconds), until };
      }
    }
    return null;
  };

  return { time, ppqn, tonePpq, tickAt, secondsAt, stepFrom, stepFromTick, catchUp };
}
