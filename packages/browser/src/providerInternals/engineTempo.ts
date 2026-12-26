import { constantTempo } from '@waveform-playlist/core';
import type { EditorEngine, PlayoutAdapter } from '@waveform-playlist/engine';

/** The tempo there is, in the ticks of an engine. */
export interface EngineTempo {
  readonly ppqn: number;
  /** Not rounded, where the adapter can say. */
  secondsToTicks(seconds: number): number;
  ticksToSeconds(ticks: number): number;
}

/**
 * The tempo `engine` plays at now: the conversions of its adapter, else one bpm
 * (the engine's rule for an adapter that has none).
 */
export function engineTempo(engine: EditorEngine, adapter: PlayoutAdapter | null): EngineTempo {
  const { bpm, ppqn } = engine.getState();
  const single = constantTempo(bpm, [4, 4], ppqn);
  return {
    ppqn,
    secondsToTicks: (seconds) =>
      adapter?.secondsToTicksExact?.(seconds) ??
      adapter?.secondsToTicks?.(seconds) ??
      single.secondsToTicks(seconds),
    ticksToSeconds: (ticks) => adapter?.ticksToSeconds?.(ticks) ?? single.ticksToSeconds(ticks),
  };
}
