/**
 * Which latency counts, of those an adapter carries: the app's before the
 * browser's, and for a take the app's round trip before both. The one place
 * that decides; everything else asks the engine.
 */
import { isLatency, isPositiveFinite } from '@waveform-playlist/core';
import type { PlaybackLatency } from './arrangement/takeSkip';
import type { PlayoutAdapter } from './types';

/** What the app gave. One that is no latency is not given, as our own adapters treat it. */
const given = (seconds: number | undefined): number | undefined =>
  isLatency(seconds) ? seconds : undefined;

/** What the browser says; 0 while it says nothing, or nothing usable. */
function reportedLatencyOf(adapter: PlayoutAdapter | null): number {
  // An adapter in plain JavaScript can have no context.
  const seconds = adapter?.contextOutputLatency ?? adapter?.audioContext?.outputLatency;
  return isPositiveFinite(seconds) ? seconds : 0;
}

/** How long after the audio context has played it a sound is heard, in seconds. */
export function outputLatencyOf(adapter: PlayoutAdapter | null): number {
  return given(adapter?.outputLatency) ?? reportedLatencyOf(adapter);
}

/** What makes a musician who plays to this adapter land late in a take.
 *  `playedFrom`: the position its playback was started at. */
export function takeLatencyOf(adapter: PlayoutAdapter, playedFrom: number): PlaybackLatency {
  return {
    lookAhead: adapter.lookAhead ?? 0,
    given: given(adapter.roundTripLatency) ?? given(adapter.outputLatency),
    reported: () => reportedLatencyOf(adapter),
    playedFrom,
    position: () => adapter.getCurrentTime(),
  };
}
