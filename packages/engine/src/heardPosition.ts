/**
 * Where a play is heard, from what the adapter says and how far ahead of the
 * sound it says it.
 *
 * An adapter that schedules ahead (Tone.js) goes back to the loop's start
 * before the end of the pass is heard, and any adapter's position is ahead of
 * the sound by the output latency. Taking the delay off its position is then
 * wrong for that long: the sound is at the end of the pass before, not in front
 * of the loop. The adapter has no word for a wrap, so it is seen in its
 * position: while the engine loops, only a wrap takes it back (a play and a
 * seek begin a new record here). All times are the audio context's.
 */

/** A position that goes back by less than this has not wrapped, in seconds. */
const NO_WRAP_SECONDS = 0.001;

/** Clocks move in blocks and are read one after the other: times this close are the same. */
const SAME_TIME_SECONDS = 0.05;

/** An adapter that makes its wraps on a timer runs past the loop's end by less than this. */
const LATE_WRAP_SECONDS = 0.1;

interface Loop {
  start: number;
  end: number;
}

/** A pass that has ended for the adapter, and may still be heard. */
interface EndedPass {
  /** When the adapter went back. */
  at: number;
  /** Where the pass began and ended. */
  start: number;
  end: number;
}

export class HeardPosition {
  private loop: Loop | null = null;
  /** The adapter was past the loop's end when it got it: it goes back from where it is. */
  private isPastLoop = false;
  private ended: readonly EndedPass[] = [];
  /** Where the pass the adapter is in began: the play's start, then the loop's. */
  private passStart = 0;
  private last: { position: number; now: number } | null = null;

  /** The audio is started at `position`: by a play, or by a seek during one. */
  begin(position: number, now: number): void {
    this.passStart = position;
    this.isPastLoop = false;
    this.ended = [];
    this.last = Number.isFinite(now) ? { position, now } : null;
  }

  /** The loop the adapter follows from now on. `observe()` first, for the one it had. */
  setLoop(loop: Loop | null): void {
    this.loop = loop;
    this.isPastLoop = loop !== null && this.last !== null && this.last.position >= loop.end;
  }

  /** The tempo has changed, which can take the adapter elsewhere at once: the
   *  native transport stays inside its loop. `observe()` first, before it. */
  tempoChanged(position: number, now: number): void {
    const last = this.last;
    if (!last || !Number.isFinite(now) || !Number.isFinite(position)) return;
    const reached = last.position + (now - last.now);
    if (Math.abs(position - reached) < NO_WRAP_SECONDS) return;
    this.ended = [...this.ended, { at: now, start: this.passStart, end: reached }];
    this.passStart = position;
    this.last = { position, now };
  }

  /** The adapter is at `position`, `delay` seconds ahead of the sound. */
  observe(position: number, now: number, delay: number): void {
    if (!Number.isFinite(now) || !Number.isFinite(position)) return;
    const last = this.last;
    this.last = { position, now };
    if (!last || !this.loop) return;
    const { start, end } = this.loop;
    const length = end - start;
    if (length < NO_WRAP_SECONDS) return;
    const wentBack = position < last.position - NO_WRAP_SECONDS;
    // Nobody has read the position for so long that it has passed the last one
    // again: it is behind by whole passes. (By less, it was held: a count-in.)
    const behind = last.position + (now - last.now) - position;
    const passesBehind = Math.round(behind / length);
    const cameRound =
      passesBehind > 0 &&
      Math.abs(behind - passesBehind * length) < Math.min(SAME_TIME_SECONDS, length / 4);
    if (!wentBack && !cameRound) return;

    // The loop is the one that was given, unless its place shows otherwise. The
    // adapter can be a little past its end again, late with the next wrap.
    const latest = cameRound || this.isPastLoop ? end + LATE_WRAP_SECONDS : end;
    const isKnown = position >= start && position < latest;
    const loopStart = isKnown ? start : this.movedLoopStart(position, now, last, this.loop);
    const heard = now - delay;
    // The first wrap since then was at the loop's end, or at once from past it.
    // One of a loop that is not known is taken to be the only one.
    const first = last.now + (this.isPastLoop ? 0 : end - last.position);
    const tolerance = Math.min(SAME_TIME_SECONDS, length / 4);
    // The wraps, the latest first, back to one that is heard already.
    let at = now - (position - loopStart);
    const passes: EndedPass[] = [];
    while (isKnown && at - length > first - tolerance && at > heard) {
      passes.unshift({ at, start: loopStart, end });
      at -= length;
    }
    // The first one ends the pass that ran at the last reading. An adapter whose
    // timer was held up has gone far past the end by then; the pass has not.
    const reached = last.position + (at - last.now);
    const endsAtLoop = isKnown || Math.abs(reached - end) < SAME_TIME_SECONDS;
    const passEnd = endsAtLoop && !this.isPastLoop ? end : reached;
    this.isPastLoop = false;
    passes.unshift({ at, start: this.passStart, end: passEnd });
    this.ended = [...this.ended, ...passes];
    this.passStart = loopStart;
  }

  /** Where a loop that has moved begins, as near as the last reading tells. */
  private movedLoopStart(
    position: number,
    now: number,
    last: { position: number; now: number },
    { start, end }: Loop
  ): number {
    // The adapter can have gone past the end before it made the wrap; further
    // past it, the loop has moved to later.
    const past = Math.max(0, last.position - end);
    const earliest = past < LATE_WRAP_SECONDS ? last.now - past : last.now;
    // The wrap was since then, so the adapter went back to here at the earliest.
    return Math.min(position, Math.max(start, position - (now - earliest)));
  }

  /** What is heard when the adapter is at `position`, `delay` seconds ahead of it. */
  at(position: number, now: number, delay: number): number {
    this.observe(position, now, delay);
    const heard = now - delay;
    if (this.ended.length > 0) this.ended = this.ended.filter((pass) => pass.at > heard);
    const pass = this.ended[0];
    if (pass) return Math.max(pass.start, pass.end - (pass.at - heard));
    const compensated = position - delay;
    // The start is not heard until the delay has passed: it is held there.
    return position >= this.passStart ? Math.max(this.passStart, compensated) : compensated;
  }
}
