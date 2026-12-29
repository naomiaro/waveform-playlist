import {
  beatOfUnits,
  beatUnits,
  isSnapTo,
  snapSample,
  snapsInTicks,
  snapTick,
  snapTickLine,
  timeGrid,
  type MusicalTime,
  type SnapTo,
  type SongGrid,
  type SongTempo,
  type TimelineAxis,
} from '@waveform-playlist/core';
import { songGridOf } from '../utils/musical-tick-cache';

/** What the snap of a drag reads from the editor. */
export interface SnapHost {
  readonly snapTo: SnapTo;
  readonly scaleMode: 'temporal' | 'beats';
  readonly _axis: TimelineAxis;
  readonly _musicalTime: MusicalTime;
  _songTempo(): SongTempo;
}

/** True when the editor's snap value snaps: a `SnapTo` other than `'off'`. */
export function isSnapping(host: SnapHost): boolean {
  return isSnapTo(host.snapTo) && host.snapTo !== 'off';
}

/** The musical grid, in units of the beat grid. */
const beatGrid = (host: SnapHost): SongGrid => songGridOf(host._musicalTime, host._axis);

/**
 * A time in seconds, snapped with the editor's value: on the musical grid in
 * beats (from `beat` when the caller holds it, else converted), or, for a time
 * value and `'smart'` in time mode, in samples, never through beats. Unchanged
 * when the editor does not snap.
 */
export function snapSecondsAt(host: SnapHost, seconds: number, beat?: number): number {
  if (!isSnapping(host)) return seconds;
  if (snapsInTicks(host.snapTo, host.scaleMode)) {
    const tempo = host._songTempo();
    const at = beatUnits(beat ?? tempo.secondsToBeat(seconds));
    const line = snapTickLine(at, host.snapTo, beatGrid(host));
    // No grid: the time itself, not a round trip through the tempo.
    return line === null ? seconds : tempo.beatToSeconds(beatOfUnits(line));
  }
  const rate = host._axis.sampleRate;
  const grid = { ...timeGrid(host._musicalTime, host._axis), scaleMode: host.scaleMode };
  return snapSample(seconds * rate, host.snapTo, grid) / rate;
}

/**
 * The snap of a beat, or undefined where the editor snaps in time: the snapped
 * time says the beat then (core's `AnnotationEdgeDragMove.snap`).
 */
export function beatSnapOf(host: SnapHost): ((beat: number) => number) | undefined {
  if (!snapsInTicks(host.snapTo, host.scaleMode)) return undefined;
  return (beat) => beatOfUnits(snapTick(beatUnits(beat), host.snapTo, beatGrid(host)));
}
