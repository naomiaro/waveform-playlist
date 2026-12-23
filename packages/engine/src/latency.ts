/**
 * Which latency counts, of those an adapter carries: the app's before the
 * browser's, and for a take the app's round trip before both. The one place
 * that decides; everything else asks the engine.
 */
import { isPositiveFinite } from '@waveform-playlist/core';
import type { PlaybackLatency } from './arrangement/takeLatency';
import type { PlayoutAdapter } from './types';

/** A browser or an adapter that says no latency, or not a usable one: 0. */
const usable = (seconds: number | null | undefined): number =>
  isPositiveFinite(seconds) ? seconds : 0;

/** How long after the audio context has played it a sound is heard, in seconds. */
export function outputLatencyOf(adapter: PlayoutAdapter | null): number {
  return usable(
    adapter?.outputLatency ??
      adapter?.contextOutputLatency ??
      // An adapter in plain JavaScript can have no context.
      adapter?.audioContext?.outputLatency
  );
}

/** How late a musician who plays to this adapter lands in a take. */
export function takeLatencyOf(adapter: PlayoutAdapter): PlaybackLatency {
  const given = adapter.roundTripLatency ?? adapter.outputLatency;
  const device = usable(adapter.roundTripLatency ?? outputLatencyOf(adapter));
  // A 0 of the browser can be one it does not know yet; a 0 of the app is one.
  return { seconds: (adapter.lookAhead ?? 0) + device, isFinal: given != null || device > 0 };
}
