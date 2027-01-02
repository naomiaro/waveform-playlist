import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clipHandoverTime,
  UNREPORTED_BASE_LATENCY_SECONDS,
  type ClipTrack,
} from '@waveform-playlist/core';
import type { Transport } from '../transport';
import { startLead } from '../core/start-lead';
import { DEFAULT_TIMER_INTERVAL_MS } from '../core/timer';
import { heardAt, RATE, setUp, trackWithClip } from './helpers/playing';

/** A play that starts a little ahead: one time for all that it starts, and the
 *  position counts from that time too. */

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const TICK = DEFAULT_TIMER_INTERVAL_MS / 1000;

/** The context time at which a play that is asked for at `now` begins. */
const startsAt = (now: number, context: { baseLatency?: number } = {}) =>
  (Math.round(now * RATE) + Math.ceil(startLead(context) * RATE)) / RATE;

/** The same clip on several tracks; each holds its own time (`offset` is `start`). */
const tracksWithClip = (count: number, start = 0): ClipTrack[] =>
  Array.from({ length: count }, (_, i) => ({ ...trackWithClip(start, 8), id: `track ${i}` }));

const isWholeSample = (seconds: number) =>
  Math.abs(seconds * RATE - Math.round(seconds * RATE)) < 1e-6;

describe('how far ahead a play starts', () => {
  it('is further on a context that renders many blocks at once', () => {
    expect(startLead({ baseLatency: 0.1 })).toBeGreaterThan(0.1);
    expect(startLead({ baseLatency: 0.1 }) - startLead({ baseLatency: 0.05 })).toBeCloseTo(0.05);
  });

  it('is the longest for a small buffer where the context does not tell its own', () => {
    const untold = startLead({});
    expect(untold).toBe(startLead({ baseLatency: 0 }));
    expect(untold).toBeGreaterThan(startLead({ baseLatency: 256 / RATE }));
    expect(untold).toBe(startLead({ baseLatency: UNREPORTED_BASE_LATENCY_SECONDS }));
  });
});

describe('a play starts a little ahead', () => {
  it('at one time for every track, while the audio clock moves on between them', () => {
    const { context, transport, played, creep } = setUp(0);
    transport.setTracks([...tracksWithClip(3), ...tracksWithClip(2, 1).map(rename)]);
    transport.setMetronomeEnabled(true);
    context.currentTime = 7;
    creep(8);
    transport.play(1);

    // Five clips, two of which begin here, and the click of the beat here.
    expect(played).toHaveLength(6);
    const [{ start }] = played;
    expect(new Set(played.map((sound) => sound.start))).toEqual(new Set([start]));
    expect(start).toBeGreaterThan(context.currentTime);
    expect(isWholeSample(start)).toBe(true);
    expect(played.slice(0, 5).map((sound) => sound.offset)).toEqual([1, 1, 1, 1, 1]);
    transport.stop();
  });

  it('and further ahead on a context with large buffers', () => {
    const { context, transport, played } = setUp(0);
    Object.assign(context, { baseLatency: 0.1 });
    transport.play(1);
    expect(played[0].start).toBeCloseTo(startsAt(0, { baseLatency: 0.1 }), 9);
    transport.stop();
  });

  it('the position rests until then, and is the place that is heard after it', () => {
    const { context, transport, played } = setUp(0);
    const start = startsAt(0);
    transport.play(1.2345);
    for (const time of [0, start / 2, start]) {
      context.currentTime = time;
      expect(transport.getCurrentTime()).toBe(1.2345);
      expect(transport.getCurrentFrame()).toBe(Math.round(1.2345 * RATE));
    }
    for (const time of [start + 128 / RATE, 1, 3]) {
      context.currentTime = time;
      expect(transport.getCurrentTime()).toBeCloseTo(heardAt(played, time)[0], 5);
      expect(transport.getCurrentTime()).toBeCloseTo(1.2345 + time - start, 9);
    }
    transport.stop();
  });

  it('a play with an end is as long as asked for', () => {
    const { transport, played, advanceTo } = setUp(0);
    const onEnded = vi.fn();
    transport.on('ended', onEnded);
    transport.play(1, 1.5);
    expect(played[0].end - played[0].start).toBeCloseTo(0.5, 9);

    advanceTo(0.5);
    expect(onEnded).not.toHaveBeenCalled();
    advanceTo(0.5 + 2 * TICK);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("the first pass of a loop ends at the loop's end, and the next follows with no gap", () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setLoopSeconds(true, 1, 2);
    transport.play(1.5);
    advanceTo(0.4);
    const [first, second] = played;
    expect(first.end - first.start).toBeCloseTo(0.5, 9);
    expect(second.start).toBeCloseTo(first.end, 9);
    expect(second.offset).toBe(1);
    // The position goes back when that is heard.
    advanceTo(0.5);
    expect(transport.getCurrentTime()).toBeCloseTo(2 - startsAt(0), 9);
    advanceTo(0.55);
    expect(transport.getCurrentTime()).toBeCloseTo(1.05 - startsAt(0), 9);
    transport.stop();
  });

  it('a loop shorter than the lead keeps its passes in time', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setLoopSeconds(true, 1, 1.0125);
    transport.play(1);
    expect(transport.getCurrentTime()).toBe(1);
    advanceTo(0.5);
    played.slice(1).forEach((sound, i) => {
      expect(sound.start).toBeCloseTo(startsAt(0) + (i + 1) * 0.0125, 6);
      expect(sound.offset).toBeCloseTo(1, 6);
    });
    transport.stop();
  });

  it('a seek while it plays too: silence until then, and the position is the new one', () => {
    const { context, transport, played, advanceTo, creep } = setUp(0);
    transport.setTracks(tracksWithClip(3));
    transport.play(0);
    advanceTo(1);
    creep(8);
    const before = context.currentTime;
    transport.seek(5);
    const moved = played.slice(3);
    expect(moved.map(({ offset }) => offset)).toEqual([5, 5, 5]);
    expect(new Set(moved.map(({ start }) => start)).size).toBe(1);
    expect(moved[0].start).toBeGreaterThan(before + startLead({}));
    expect(transport.getCurrentTime()).toBe(5);
    for (const sound of played.slice(0, 3)) expect(sound.end).toBeLessThan(moved[0].start);
    transport.stop();
  });
});

describe('before the sound of a play begins', () => {
  it('a pause leaves the position where it was, and nothing sounds', () => {
    const { transport, played, hold } = setUp(0);
    transport.play(1.25);
    hold(startLead({}) / 2);
    transport.pause();
    expect(transport.getCurrentTime()).toBe(1.25);
    expect(heardAt(played, 1)).toEqual([]);

    transport.play();
    const again = played[played.length - 1];
    expect(again.offset).toBe(1.25);
    expect(again.start).toBeCloseTo(startsAt(startLead({}) / 2), 4);
    transport.stop();
  });

  it('play, pause and play one after the other leave one sound', () => {
    const { transport, played, advanceTo } = setUp(0);
    for (let i = 0; i < 5; i++) {
      transport.play();
      transport.pause();
    }
    transport.play();
    advanceTo(1);
    expect(heardAt(played, 1)).toEqual([transport.getCurrentTime()].map(rounded));
    transport.stop();
  });

  it('a stop goes back to 0', () => {
    const { transport, played } = setUp(0);
    transport.play(2);
    transport.stop();
    expect(transport.getCurrentTime()).toBe(0);
    expect(heardAt(played, 1)).toEqual([]);
  });

  it('a seek begins at the new place, and nothing of the old one is heard', () => {
    const { transport, played, hold } = setUp(0);
    transport.play(2);
    hold(startLead({}) / 2);
    transport.seek(5);
    const [first, second] = played;
    expect(first.end).toBeLessThanOrEqual(first.start);
    expect(second.offset).toBe(5);
    expect(second.start).toBeCloseTo(startsAt(startLead({}) / 2), 4);
    transport.stop();
  });

  it('a track that is changed is heard as it was until the change takes over, and never longer', () => {
    const { context, transport, played, advanceTo } = setUp(0);
    transport.play(1);
    const handover = clipHandoverTime(context as unknown as AudioContext);
    const track = trackWithClip(0, 8);
    transport.updateTrack('track', { ...track, clips: [{ ...track.clips[0], offset: 3 }] });
    advanceTo(1);
    const began = startsAt(0);
    expect(handover - began).toBeLessThan(0.011);
    expect(heardAt(played, began)).toEqual([1]);
    expect(heardAt(played, handover - 1e-5)).toEqual([rounded(1 + handover - 1e-5 - began)]);
    expect(heardAt(played, handover)).toEqual([rounded(4 + handover - began)]);
    expect(heardAt(played, 1)).toEqual([rounded(4 + 1 - began)]);
    transport.stop();
  });

  it('a clip that is deleted is heard for the rest of the handover, 10 ms, and no longer', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.play(1);
    transport.updateTrack('track', { ...trackWithClip(0, 8), clips: [] });
    advanceTo(1);
    const [{ start, end }] = played;
    expect(played).toHaveLength(1);
    expect(start).toBe(startsAt(0));
    expect(end - start).toBeLessThan(0.011);
    transport.stop();
  });

  it.each<[string, (transport: Transport) => void]>([
    ['no tracks', (transport) => transport.setTracks([])],
    ['a stop', (transport) => transport.stop()],
    ['a pause', (transport) => transport.pause()],
  ])('after an edit then, %s: what was planned for it goes too', (kind, end) => {
    const { context, transport, played, hold, advanceTo } = setUp(0);
    transport.play(1);
    hold(0.004);
    transport.updateTrack('track', trackWithClip(0, 7));
    expect(played).toHaveLength(2);
    const handover = clipHandoverTime(context as unknown as AudioContext);
    hold(0.004);
    end(transport);
    advanceTo(0.5);
    const isHeard = played.filter((sound) => sound.end > sound.start);
    // Only a play that goes on has something to hand over from.
    expect(isHeard.map((sound) => sound.end)).toEqual(
      kind === 'no tracks' ? [expect.closeTo(handover, 9)] : []
    );
    transport.stop();
  });

  it('an end given then counts from the beginning of the sound', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.play(1);
    transport.setPlayEnd(1.25);
    expect(played[0].end - played[0].start).toBeCloseTo(0.25, 9);
    advanceTo(0.25);
    expect(transport.isPlaying()).toBe(true);
    advanceTo(0.25 + 2 * TICK);
    expect(transport.isPlaying()).toBe(false);
  });

  it('an audio clock that stands still keeps it waiting, and it begins once that runs', () => {
    const { context, transport, played } = setUp(0);
    context.currentTime = 3;
    transport.play(1);
    vi.advanceTimersByTime(1000);
    expect(transport.getCurrentTime()).toBe(1);
    expect(transport.isPlaying()).toBe(true);
    context.currentTime = 4;
    expect(transport.getCurrentTime()).toBeCloseTo(heardAt(played, 4)[0], 5);
    transport.stop();
  });

  it('an audio clock that goes back keeps it as far ahead', () => {
    const { context, transport, played, rebase } = setUp(0);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    context.currentTime = 1;
    transport.play(1);
    rebase(-0.9); // the helper's clock is at 0
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    const [last] = played.slice(-1);
    expect(last.start).toBeCloseTo(startsAt(0.9), 9);
    expect(last.offset).toBe(1);
    vi.restoreAllMocks();
    transport.stop();
  });
});

describe('a count-in', () => {
  const counting = () => {
    const page = setUp(0);
    page.transport.setCountIn(true);
    page.transport.setCountInMode('always');
    return page;
  };

  it('its first click is on time, a whole beat before the second', () => {
    const { transport, played, advanceTo } = counting();
    transport.play(1);
    expect(played.map(({ start }) => start)).toEqual([startsAt(0)]);
    advanceTo(2.1);
    const clicks = played.slice(0, 4);
    clicks.forEach(({ start }, i) => expect(start).toBeCloseTo(startsAt(0) + i / 2, 9));
    expect(played[4].start).toBeCloseTo(startsAt(0) + 2, 9);
    expect(played[4].offset).toBe(1);
    transport.stop();
  });

  it('tells its beats from the first tick on, not inside of play()', () => {
    const { transport, advanceTo } = counting();
    const beats: number[] = [];
    transport.on('countIn', ({ beat }) => beats.push(beat));
    transport.play(1);
    expect(beats).toEqual([]);
    advanceTo(TICK);
    expect(beats).toEqual([1]);
    advanceTo(2.1);
    expect(beats).toEqual([1, 2, 3, 4]);
    transport.stop();
  });

  it('tells none of them after a listener of one has paused it', () => {
    const { transport, advanceTo } = counting();
    const beats: number[] = [];
    // Three beats are less than the lookahead: play() schedules them all.
    transport.setTempo(1000);
    transport.on('countIn', ({ beat }) => {
      beats.push(beat);
      transport.pause();
    });
    transport.play(1);
    advanceTo(1);
    expect(beats).toEqual([1]);
    expect(transport.isPlaying()).toBe(false);
  });

  it('a play after one that was stopped at once tells its own beats only', () => {
    const { transport, advanceTo } = counting();
    const beats: number[] = [];
    transport.on('countIn', ({ beat }) => beats.push(beat));
    transport.play(1);
    transport.stop();
    transport.play(1);
    advanceTo(0.1);
    expect(beats).toEqual([1]);
    transport.stop();
  });

  it('whose end was missed by a late timer begins the play a little ahead', () => {
    const { transport, played, advanceTo, stall, creep } = counting();
    transport.setTracks(tracksWithClip(3));
    transport.play(1);
    advanceTo(1.9);
    creep(8);
    stall(0.5);
    const clips = played.slice(4);
    expect(clips).toHaveLength(3);
    expect(new Set(clips.map(({ start }) => start)).size).toBe(1);
    expect(clips[0].start).toBeGreaterThan(2.4 + startLead({}));
    expect(clips[0].offset).toBe(1);
    expect(transport.getCurrentTime()).toBe(1);
    transport.stop();
  });
});

function rename(track: ClipTrack): ClipTrack {
  return { ...track, id: `${track.id}, later` };
}

function rounded(seconds: number): number {
  return Number(seconds.toFixed(6));
}
