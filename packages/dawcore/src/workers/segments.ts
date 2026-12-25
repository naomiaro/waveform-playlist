/** A clip under a changing tempo: stretches of it, each drawn at a zoom of its own. */

import type { WaveformSegment } from '../elements/daw-waveform';

/**
 * Where in the peaks each pixel starts. The segments follow on from each other; a
 * pixel outside them is at their end. Made for pixels asked in order.
 */
export function segmentPosition(segments: readonly WaveformSegment[]): (x: number) => number {
  let at = 0;
  return (x) => {
    if (segments.length === 0) return 0;
    while (at > 0 && x < segments[at].pixelStart) at--;
    while (at < segments.length - 1 && x >= segments[at].pixelEnd) at++;
    const { pixelStart, pixelEnd, peakStart, peakEnd } = segments[at];
    const share = (x - pixelStart) / (pixelEnd - pixelStart);
    return peakStart + Math.max(0, Math.min(1, share)) * (peakEnd - peakStart);
  };
}

export function sameValues(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

export function sameSegments(
  a: readonly WaveformSegment[],
  b: readonly WaveformSegment[]
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (segment, i) =>
        segment.peakStart === b[i].peakStart &&
        segment.peakEnd === b[i].peakEnd &&
        segment.pixelStart === b[i].pixelStart &&
        segment.pixelEnd === b[i].pixelEnd
    )
  );
}

/** A sample's part that a tempo inside one step may move a sound by. */
const EXACT = 1e-3;

/**
 * The edges of the steps a clip is cut in between two ticks. With `rate`, that of
 * the audio's samples, a step in which the tempo changes is cut in two until the
 * tempo is even in each part or a part is one tick, so tempo changes are edges.
 */
export function tempoEdges(
  { startTick, endTick, step }: { startTick: number; endTick: number; step: number },
  secondsAt: (tick: number) => number,
  rate?: number
): { tick: number; seconds: number }[] {
  type Edge = { tick: number; seconds: number };
  const edges: Edge[] = [{ tick: startTick, seconds: secondsAt(startTick) }];
  const cutTo = (from: Edge, to: Edge): void => {
    if (rate !== undefined) {
      // Not the middle: a tempo that changes and changes back around it leaves it in place.
      const share = 0.382;
      const tick = Math.round(from.tick + share * (to.tick - from.tick));
      if (tick > from.tick && tick < to.tick) {
        const inside = { tick, seconds: secondsAt(tick) };
        const part = (tick - from.tick) / (to.tick - from.tick);
        const even = from.seconds + part * (to.seconds - from.seconds);
        if (Math.abs(inside.seconds - even) * rate > EXACT) {
          cutTo(from, inside);
          cutTo(inside, to);
          return;
        }
      }
    }
    edges.push(to);
  };
  for (let tick = startTick; tick < endTick; tick += step) {
    const next = Math.min(tick + step, endTick);
    cutTo(edges[edges.length - 1], { tick: next, seconds: secondsAt(next) });
  }
  return edges;
}
