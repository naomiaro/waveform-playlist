import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipHandoverTime, type ClipTrack } from '@waveform-playlist/core';
import { startLead } from '../core/start-lead';
import { TrackNode } from '../audio/track-node';
import { heardAt, RATE, setUp, trackWithClip, type Played } from './helpers/playing';

/**
 * A change during a play that concerns every track: another list of tracks,
 * another loop, another end. The tracks stay together, and what sounds has no
 * gap. Each clip holds its own time (`offset` is `start`). Loop ends are on
 * whole ticks (1/1920 s).
 */

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const LEAD = Math.ceil(startLead({}) * RATE) / RATE;
const TRACKS = 3;

const tracksWithClip = (count = TRACKS, start = 0): ClipTrack[] =>
  Array.from({ length: count }, (_, i) => ({ ...trackWithClip(start, 8), id: `track ${i}` }));

/** Whether a source is heard at all. */
const sounds = ({ start, end }: Played) => end > start;
const starts = (played: readonly Played[]) => new Set(played.map(({ start }) => start));

/** Plays from 1.5 s; `time` in the tests counts from the first sound. */
function playing(tracks = tracksWithClip()) {
  const page = setUp(0);
  page.transport.setTracks(tracks);
  const goTo = (time: number) => {
    page.advanceTo(Math.floor((LEAD + time) / 0.025) * 0.025);
    page.hold(LEAD + time - Math.floor((LEAD + time) / 0.025) * 0.025);
  };
  const play = (end?: number) => page.transport.play(1.5, end);
  /** Every track is heard at each moment, at the place `placeAt` says. */
  const expectHeard = (
    from: number,
    to: number,
    placeAt: (time: number) => number | null,
    count = TRACKS
  ) => {
    for (let time = from + 1e-4; time < to; time += 0.0009) {
      const place = placeAt(time);
      const wanted = place === null ? [] : Array(count).fill(expect.closeTo(place, 4));
      expect(heardAt(page.played, LEAD + time), `at ${time} s`).toEqual(wanted);
    }
  };
  return { ...page, goTo, play, expectHeard };
}

describe('setTracks() during a play', () => {
  it('starts every track at one time a little ahead, and the old ones play up to it', () => {
    const { context, transport, played, goTo, play, creep, expectHeard } = playing();
    play();
    goTo(0.4);
    creep(8);
    const now = context.currentTime;
    transport.setTracks(tracksWithClip());
    const old = played.slice(0, TRACKS);
    const fresh = played.slice(TRACKS);
    expect(fresh).toHaveLength(TRACKS);
    expect(starts(fresh).size).toBe(1);
    expect(fresh[0].start).toBeGreaterThan(now + 0.015);
    expect(old.map(({ end }) => end)).toEqual(fresh.map(({ start }) => start));
    expectHeard(0, 0.6, (time) => 1.5 + time);
  });

  it('with the wrap of a loop still to be heard: both passes', () => {
    const { transport, played, goTo, play, expectHeard } = playing();
    transport.setLoopSeconds(true, 1, 2);
    play();
    goTo(0.4);
    expect(played).toHaveLength(2 * TRACKS);
    transport.setTracks(tracksWithClip());
    expect(starts(played.slice(2 * TRACKS)).size).toBe(2);
    expectHeard(0, 0.9, (time) => (time < 0.5 ? 1.5 : 0.5) + time);
  });

  it('a clip that begins later does so at its own time, once', () => {
    const { transport, played, goTo, play } = playing();
    play();
    goTo(0.4);
    transport.setTracks([...tracksWithClip(), { ...trackWithClip(1.95, 2), id: 'later' }]);
    goTo(0.7);
    const later = played.filter((sound) => sounds(sound) && sound.offset === 1.95);
    expect(later.map(({ start }) => start)).toEqual([expect.closeTo(LEAD + 0.45, 6)]);
  });

  it('after the timer was held up, nothing is started twice', () => {
    const { transport, hold, stall, goTo, play, expectHeard } = playing();
    play();
    goTo(0.1);
    hold(0.5);
    transport.setTracks(tracksWithClip());
    stall(0);
    expectHeard(0.7, 0.9, (time) => 1.5 + time);
  });

  it('a clip that began while the timer was held up takes over with the others', () => {
    const later = { ...trackWithClip(1.9, 2), id: 'later' };
    const { transport, played, goTo, hold, play } = playing([...tracksWithClip(), later]);
    play();
    goTo(0.1); // scheduled to 1.8 s
    hold(0.5);
    const now = LEAD + 0.6;
    transport.setTracks([...tracksWithClip(), later]);
    const fresh = played.filter((sound) => sound.start > now + 0.001);
    expect(fresh).toHaveLength(TRACKS + 1);
    expect(starts(fresh).size).toBe(1);
  });

  it('a call that takes longer than half of the time ahead has one time still', () => {
    const { transport, played, goTo, play, creep } = playing();
    play();
    goTo(0.4);
    creep(32);
    transport.setTracks(tracksWithClip());
    const told = [
      ...played.slice(0, TRACKS).map(({ end }) => end),
      ...starts(played.slice(TRACKS)),
    ];
    expect(new Set(told).size).toBe(1);
  });

  it('the old nodes go when the last of their sources has ended', () => {
    const { transport, played, goTo, play } = playing(tracksWithClip(1));
    play();
    goTo(0.4);
    const disposed = vi.spyOn(TrackNode.prototype, 'dispose');
    transport.setTracks(tracksWithClip(1));
    const atOnce = disposed.mock.calls.length;
    expect(played.map((sound) => sound.isConnected())).toEqual([true, true]);
    played[0].onended?.();
    const later = disposed.mock.calls.length;
    disposed.mockRestore();
    expect([atOnce, later]).toEqual([0, 1]);
    expect(played[1].isConnected()).toBe(true);
  });

  it('a pause before they have taken over silences both, and the old nodes go', () => {
    const { context, transport, played, goTo, play } = playing();
    play();
    goTo(0.4);
    transport.setTracks(tracksWithClip());
    const disposed = vi.spyOn(TrackNode.prototype, 'dispose');
    transport.pause();
    played.slice(0, TRACKS).forEach((sound) => sound.onended?.());
    const times = disposed.mock.calls.length;
    disposed.mockRestore();
    expect(heardAt(played, context.currentTime + 1e-6)).toEqual([]);
    expect(heardAt(played, context.currentTime + 0.03)).toEqual([]);
    expect(times).toBe(TRACKS);
  });

  it('what sounds of a track with effects is silent at once; the new ones start together', () => {
    const { context, transport, played, goTo, play } = playing();
    const effect = (context as unknown as AudioContext).createGain();
    transport.connectTrackEffects('track 1', effect, effect);
    play();
    goTo(0.4);
    const now = context.currentTime;
    transport.setTracks(tracksWithClip());
    const ends = played.slice(0, TRACKS).map(({ end }) => end);
    expect(ends[1]).toBe(now);
    expect([ends[0], ends[2]]).toEqual([played[3].start, played[3].start]);
    expect(starts(played.slice(TRACKS)).size).toBe(1);
  });

  it.each([
    ['muted', [true, false, false]],
    ['soloed', [false, true, true]],
  ] as const)('takes the mix of the new list: a track that is %s', (field, isMuted) => {
    const { transport, goTo, play } = playing();
    play();
    goTo(0.4);
    const told = new Map<string, boolean>();
    const spy = vi.spyOn(TrackNode.prototype, 'setMute').mockImplementation(function (
      this: TrackNode,
      muted
    ) {
      told.set(this.id, muted);
    });
    const [first, ...others] = tracksWithClip();
    transport.setTracks([{ ...first, [field]: true }, ...others]);
    spy.mockRestore();
    expect([...told.values()]).toEqual(isMuted);
  });

  it('a list it refuses leaves the play as it is', () => {
    const { transport, played, goTo, play, expectHeard } = playing();
    play();
    goTo(0.4);
    // As a browser does for a value that is not a finite number.
    const setPan = vi.spyOn(TrackNode.prototype, 'setPan').mockImplementation(function (
      this: TrackNode
    ) {
      if (this.id === 'track 1') throw new TypeError('not finite');
    });
    const connected = vi.spyOn(TrackNode.prototype, 'connectOutput');
    expect(() => transport.setTracks(tracksWithClip())).toThrow('not finite');
    const [refusedAt, left] = [setPan.mock.calls.length, connected.mock.calls.length];
    setPan.mockRestore();
    connected.mockRestore();
    // The track before the refused one was built, and is not left in the graph.
    expect([refusedAt, left]).toEqual([2, 0]);
    expect(played).toHaveLength(TRACKS);
    expect(played.every((sound) => sound.isConnected())).toBe(true);
    goTo(0.6);
    expectHeard(0, 0.8, (time) => 1.5 + time);
  });

  it('while paused or stopped it silences nothing later, and starts nothing', () => {
    const { transport, played, goTo, play } = playing();
    play();
    goTo(0.4);
    transport.pause();
    const disposed = vi.spyOn(TrackNode.prototype, 'dispose');
    transport.setTracks(tracksWithClip());
    const times = disposed.mock.calls.length;
    disposed.mockRestore();
    expect(times).toBe(TRACKS);
    expect(played).toHaveLength(TRACKS);
  });
});

describe('a loop changed while a wrap is scheduled and not heard yet', () => {
  /** Inside a loop from 1 to 2 s, whose end is heard at 0.5. */
  const inLoop = (at = 0.4, tracks?: ClipTrack[]) => {
    const page = playing(tracks);
    page.transport.setLoopSeconds(true, 1, 2);
    page.play();
    page.goTo(at);
    expect(page.played).toHaveLength(2 * TRACKS);
    return page;
  };

  it('switched off: what sounds plays on, and nothing is started again', () => {
    const { transport, played, goTo, expectHeard } = inLoop();
    transport.setLoopSeconds(false, 1, 2);
    expect(played.slice(TRACKS).some(sounds)).toBe(false);
    goTo(1);
    expect(played).toHaveLength(2 * TRACKS);
    expectHeard(0, 1.5, (time) => 1.5 + time);
    expect(transport.getCurrentTime()).toBeCloseTo(2.5, 4);
  });

  it('switched off: a clip that begins at its old end is heard', () => {
    const { transport, played, goTo } = inLoop(0.4, [
      ...tracksWithClip(),
      { ...trackWithClip(2, 2), id: 'after' },
    ]);
    transport.setLoopSeconds(false, 1, 2);
    goTo(0.8);
    const after = played.filter((sound) => sounds(sound) && sound.offset === 2);
    expect(after.map(({ start }) => start)).toEqual([expect.closeTo(LEAD + 0.5, 6)]);
  });

  it('with another start: only the next pass is another', () => {
    const { transport, played, goTo, expectHeard } = inLoop();
    transport.setLoopSeconds(true, 1.2, 2);
    goTo(0.45);
    expect(starts(played.slice(2 * TRACKS)).size).toBe(1);
    expectHeard(0, 1.2, (time) => (time < 0.5 ? 1.5 : 0.7) + time);
  });

  it.each([2.078125, 1.95])('with its end at %d s: the pass goes on to there', (end) => {
    const { transport, played, goTo, expectHeard } = inLoop();
    transport.setLoopSeconds(true, 1, end);
    goTo(0.5);
    expect(starts(played.slice(2 * TRACKS)).size).toBe(1);
    expectHeard(0, 1, (time) => (time < end - 1.5 ? 1.5 : 2.5 - end) + time);
  });

  it('its end brought nearer than what is scheduled, with no wrap yet', () => {
    const { transport, played, goTo, play, expectHeard } = playing([
      ...tracksWithClip(),
      { ...trackWithClip(1.78, 1), id: 'later' },
    ]);
    transport.setLoopSeconds(true, 1, 2);
    play();
    goTo(0.2);
    expect(played).toHaveLength(TRACKS + 1);
    transport.setLoopSeconds(true, 1, 1.75);
    expect(starts(played.slice(TRACKS + 1)).size).toBe(1);
    goTo(0.3);
    expectHeard(0, 0.9, (time) => (time < 0.25 ? 1.5 : 0.75) + time);
  });

  it('too late for that: all begin again at one time, and the position waits', () => {
    const { context, transport, played, creep } = inLoop(0.49);
    creep(8);
    const now = context.currentTime;
    transport.setLoopSeconds(false, 1, 2);
    const again = played.slice(2 * TRACKS);
    expect(again).toHaveLength(TRACKS);
    expect(starts(again).size).toBe(1);
    expect(again[0].start).toBeGreaterThan(now + LEAD);
    expect(transport.getCurrentTime()).toBeCloseTo(again[0].offset, 4);
    expect(again[0].offset).toBeCloseTo(1.99, 2);
  });

  it('after an edit just before: what takes over is not stopped at the old end', () => {
    const { transport, goTo, expectHeard } = inLoop();
    const [first, ...others] = tracksWithClip();
    const edited = { ...first, clips: first.clips.map((clip) => ({ ...clip, duration: 7 })) };
    transport.setTracks([edited as ClipTrack, ...others]);
    transport.setLoopSeconds(false, 1, 2);
    goTo(1);
    expectHeard(0, 1.4, (time) => 1.5 + time);
  });

  it('set again as it is: nothing changes, and it is announced', () => {
    const { transport, played, goTo, expectHeard } = inLoop(0.49);
    const before = played.map((sound) => ({ ...sound }));
    const onLoop = vi.fn();
    transport.on('loop', onLoop);
    transport.setLoopSeconds(true, 1, 2);
    expect(played).toEqual(before);
    expect(onLoop).toHaveBeenCalledTimes(1);
    goTo(0.8);
    expectHeard(0, 1, (time) => (time < 0.5 ? 1.5 : 0.5) + time);
  });

  /** When the clicks are heard: one each half second of the song. */
  const clicks = (played: readonly Played[]) =>
    played
      .filter((sound) => sounds(sound) && sound.offset === undefined)
      .map(({ start }) => start - LEAD);

  it.each([
    [2, 0.4],
    [2.1, 0.45],
  ])('with its end at %d s, and clicks: each beat is heard once', (end, at) => {
    const { transport, played, goTo, play } = playing();
    transport.setMetronomeEnabled(true);
    transport.setLoopSeconds(true, 1, end);
    play();
    goTo(at);
    transport.setLoopSeconds(false, 1, end);
    goTo(1.1);
    expect(clicks(played)).toEqual([0, 0.5, 1].map((time) => expect.closeTo(time, 6)));
  });

  it('its end brought nearer than a click that is scheduled: that one is not heard', () => {
    const { transport, played, goTo, play } = playing();
    transport.setMetronomeEnabled(true);
    transport.setLoopSeconds(true, 1, 3);
    play();
    goTo(0.35);
    transport.setLoopSeconds(true, 1, 1.9);
    goTo(0.6);
    expect(clicks(played)).toEqual([0, 0.4].map((time) => expect.closeTo(time, 6)));
  });

  it('its end brought to a click that is scheduled: that one is heard once', () => {
    const { transport, played, goTo, play } = playing();
    transport.setMetronomeEnabled(true);
    transport.setLoopSeconds(true, 1, 3);
    play();
    goTo(0.35);
    transport.setLoopSeconds(true, 1, 2);
    goTo(0.7);
    expect(clicks(played)).toEqual([0, 0.5].map((time) => expect.closeTo(time, 6)));
  });

  it('with an earlier start: the position follows what is heard after it', () => {
    const { transport, goTo, play } = playing();
    transport.setLoopSeconds(true, 1.5, 2);
    play();
    goTo(0.4);
    transport.setLoopSeconds(true, 1, 2);
    goTo(0.7);
    expect(transport.getCurrentTime()).toBeCloseTo(1.2, 4);
  });

  it('its end brought to a few ms ahead: all begin again at one time', () => {
    const { context, transport, played, goTo, play, creep } = playing();
    transport.setLoopSeconds(true, 1, 2);
    play();
    goTo(0.245);
    creep(8);
    const now = context.currentTime;
    transport.setLoopSeconds(true, 1, 1.75);
    const first = played.slice(TRACKS, 2 * TRACKS);
    expect(starts(first).size).toBe(1);
    expect(first[0].start).toBeGreaterThan(now + LEAD);
  });

  it('just before the bar that ends a count-in: playback begins on the bar', () => {
    /** When the clips begin, with the loop switched off some ms before, or not. */
    const beginsAt = (isChanged: boolean) => {
      const { transport, played, advanceTo, hold, play } = playing();
      transport.setCountIn(true);
      transport.setCountInMode('always');
      transport.setLoopSeconds(true, 1.5, 1.505);
      play();
      advanceTo(LEAD + 1.975);
      hold(0.018);
      if (isChanged) transport.setLoopSeconds(false, 1.5, 1.505);
      return Math.min(...played.filter((s) => sounds(s) && s.offset === 1.5).map((s) => s.start));
    };
    expect(beginsAt(true)).toBe(beginsAt(false));
  });

  it('a loop shorter than the lookahead: all the wraps are taken back', () => {
    const { transport, goTo, play, expectHeard } = playing();
    transport.setLoopSeconds(true, 1.5, 1.5625);
    play();
    goTo(0.07);
    transport.setLoopSeconds(false, 1.5, 1.5625);
    goTo(0.6);
    expectHeard(0, 1, (time) => (time < 0.0625 ? 1.5 : 1.4375) + time);
  });
});

describe('an end set while a wrap is scheduled and not heard yet', () => {
  it('before the wrap: what sounds plays up to it, and the loop does not go back', () => {
    const { transport, played, goTo, play, expectHeard } = playing();
    transport.setLoopSeconds(true, 1, 2);
    play();
    goTo(0.4);
    const onEnded = vi.fn();
    transport.on('ended', onEnded);
    transport.setPlayEnd(1.95);
    expect(played).toHaveLength(2 * TRACKS);
    expectHeard(0, 1, (time) => (time < 0.45 ? 1.5 + time : null));
    expect(transport.getCurrentTime()).toBeCloseTo(1.9, 4);
    goTo(0.5);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('past the loop, or none: nothing is started again', () => {
    const { transport, played, goTo, play, expectHeard } = playing();
    transport.setLoopSeconds(true, 1, 2);
    play();
    goTo(0.4);
    transport.setPlayEnd(4);
    transport.setPlayEnd(undefined);
    expect(played).toHaveLength(2 * TRACKS);
    goTo(0.8);
    expectHeard(0, 1, (time) => (time < 0.5 ? 1.5 : 0.5) + time);
  });
});

describe('a play with an end, and a loop', () => {
  /** A clip of 50 ms on every eighth of a second. */
  const markers = (): ClipTrack => {
    const [clip] = trackWithClip(0, 1).clips;
    const clips = Array.from({ length: 40 }, (_, i) => {
      const start = i / 8;
      return { ...clip, id: `marker ${i}`, start, offset: start, duration: 0.05 };
    });
    return { ...trackWithClip(0, 1), clips } as ClipTrack;
  };
  const CLICK = undefined;
  /** What is heard from `place` on: the clips by their place, the clicks as `CLICK`. */
  const placesHeard = (played: readonly Played[]) =>
    played.filter(sounds).map(({ offset }) => offset as number | undefined);
  const eighths = (from: number, to: number) =>
    Array.from({ length: (to - from) * 8 }, (_, i) => from + i / 8);

  it.each([
    ['is switched on around it', null],
    ['ended before it and is made longer', [0, 1]],
  ] as const)('when a loop %s, all up to the end is heard once, clicks too', (_, before) => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setTracks([markers()]);
    transport.setMetronomeEnabled(true);
    if (before) transport.setLoopSeconds(true, before[0], before[1]);
    const onEnded = vi.fn();
    transport.on('ended', onEnded);
    transport.play(0, 2);
    advanceTo(0.5);
    transport.setLoopSeconds(true, 0, 10);
    advanceTo(3);
    const heard = placesHeard(played);
    expect(heard.filter((place) => place !== CLICK)).toEqual(eighths(0, 2));
    expect(heard.filter((place) => place === CLICK)).toHaveLength(4);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['set before the play', true, 0.4],
    ['set when all up to there is scheduled', false, 0.4],
    ['set just before its end', false, 0.49],
  ])('that end at one place, the loop %s: nothing is started again', (_, isBefore, at) => {
    const { transport, played, goTo, play, expectHeard } = playing();
    if (isBefore) transport.setLoopSeconds(true, 1, 2);
    play(2);
    goTo(at);
    if (!isBefore) transport.setLoopSeconds(true, 1, 2);
    goTo(0.6);
    expect(played).toHaveLength(TRACKS);
    expectHeard(0, 0.8, (time) => (time < 0.5 ? 1.5 + time : null));
  });

  it.each([
    ['set before the play', true],
    ['set during it', false],
  ])('that end at one place, the loop %s: with a later end, or none, it loops', (_, isBefore) => {
    for (const later of [4, undefined]) {
      const { transport, goTo, play, expectHeard } = playing();
      if (isBefore) transport.setLoopSeconds(true, 1, 2);
      play(2);
      goTo(0.35);
      if (!isBefore) transport.setLoopSeconds(true, 1, 2);
      goTo(0.4);
      transport.setPlayEnd(later);
      goTo(1);
      expectHeard(0, 1, (time) => (time < 0.5 ? 1.5 : 0.5) + time);
    }
  });

  it('that end at one place, and the same loop set again: with a later end, it loops', () => {
    const { transport, goTo, play, expectHeard } = playing();
    transport.setLoopSeconds(true, 1, 2);
    play(2);
    goTo(0.35);
    transport.setLoopSeconds(true, 1, 2);
    transport.setPlayEnd(4);
    goTo(1);
    expectHeard(0, 1, (time) => (time < 0.5 ? 1.5 : 0.5) + time);
  });

  it.each([
    ['switched off and on once it is passed', true],
    ['switched on once it is passed', false],
  ])('that end at one place, the loop %s: the play goes on', (_, isBefore) => {
    const { transport, goTo, play, expectHeard } = playing();
    transport.setLoopSeconds(isBefore, 1, 2);
    play(2);
    goTo(0.35);
    if (isBefore) transport.setLoopSeconds(false, 1, 2);
    transport.setPlayEnd(4);
    goTo(0.8);
    transport.setLoopSeconds(true, 1, 2);
    goTo(1.3);
    expectHeard(0, 1.3, (time) => 1.5 + time);
  });

  it('that end at one place, and a tempo after it: with a later end, it loops', () => {
    const { transport, goTo, play, expectHeard } = playing();
    transport.setLoopSeconds(true, 1, 2);
    play(2);
    goTo(0.35);
    transport.setTempo(90, transport.timeToTick(3));
    transport.setPlayEnd(4);
    goTo(1);
    expectHeard(0, 1, (time) => (time < 0.5 ? 1.5 : 0.5) + time);
  });

  it('that end at one place, and a tempo that brings the end of the loop nearer: it loops', () => {
    const later = { ...trackWithClip(1.95, 1), id: 'later' };
    const { transport, played, goTo, play, expectHeard } = playing([...tracksWithClip(), later]);
    transport.setLoopSeconds(true, 1, 2);
    play(2);
    goTo(0.35);
    // The loop is from 0.96 to 1.92 s now, and the play ends after it.
    transport.setTempo(125);
    goTo(1);
    expectHeard(0, 1, (time) => (time < 0.42 ? 1.5 : 0.54) + time);
    expect(played.filter((sound) => sounds(sound) && sound.offset >= 1.95)).toEqual([]);
  });

  it.each([
    // The loop is from 2 to 4 s then: the play ends before it goes back.
    ['slower, with the wrap scheduled', 2.5, 0.375, 60],
    // From 0.75 to 1.5 s: the position is past it.
    ['faster, and the position is past the loop', 2, 0.35, 160],
  ])('a tempo that is %s: the play goes on to its end', (_, end, at, bpm) => {
    const { transport, goTo, play, expectHeard } = playing();
    transport.setLoopSeconds(true, 1, 2);
    play(end);
    goTo(at);
    const onEnded = vi.fn();
    transport.on('ended', onEnded);
    transport.setTempo(bpm);
    goTo(1.5);
    expectHeard(0, 1.8, (time) => (1.5 + time < end ? 1.5 + time : null));
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('a clip edited just before the end is heard when the end is then moved later', () => {
    const { transport, goTo, play, expectHeard } = playing(tracksWithClip(1));
    play(2);
    goTo(0.49);
    const [track] = tracksWithClip(1);
    const clips = track.clips.map((clip) => ({ ...clip, duration: 7 }));
    transport.updateTrack(track.id, { ...track, clips } as ClipTrack);
    expectHeard(0.5, 0.6, () => null, 1);
    transport.setPlayEnd(4);
    goTo(0.8);
    expectHeard(0, 1, (time) => 1.5 + time, 1);
  });

  it('an end set past the loop after the change: the loop goes back', () => {
    const { transport, goTo, play, expectHeard } = playing();
    play(1.875);
    goTo(0.1);
    transport.setLoopSeconds(true, 1, 2);
    goTo(0.3);
    transport.setPlayEnd(4);
    goTo(0.9);
    expectHeard(0, 1, (time) => (time < 0.5 ? 1.5 : 0.5) + time);
  });

  it.each([
    ['on a tick', 2],
    ['a little after one', 2.0001],
    ['a little before one', 1.9999],
  ])('an end set at the end of the loop, %s, with the wrap scheduled: it ends there', (_, end) => {
    const { transport, played, goTo, play, expectHeard } = playing();
    transport.setLoopSeconds(true, 1, end);
    play();
    goTo(0.4);
    expect(played).toHaveLength(2 * TRACKS);
    const onEnded = vi.fn();
    transport.on('ended', onEnded);
    transport.setPlayEnd(end);
    goTo(0.8);
    expectHeard(0, 0.499, (time) => 1.5 + time);
    expectHeard(0.501, 1, () => null);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });
});

describe('a tempo change during a play', () => {
  it.each([60, 97, 119, 121, 150, 240])(
    'to %d: a clip that begins where the scheduling has got to is heard once',
    (bpm) => {
      const { transport, played, goTo, play } = playing();
      const [clip] = trackWithClip(0, 1).clips;
      play();
      goTo(0.1);
      // `setTracks()` schedules as far as the lookahead goes from here.
      const scheduledTo = transport.getCurrentTime() + 0.2;
      const clips = Array.from({ length: 61 }, (_, i) => {
        const start = scheduledTo + ((i - 30) * 0.1) / 1920;
        return { ...clip, id: `clip ${i}`, start, offset: i * 0.1, duration: 0.01 };
      });
      transport.setTracks([{ ...trackWithClip(0, 1), clips } as ClipTrack]);
      transport.setTempo(bpm);
      goTo(0.6);
      const heard = played.filter((sound) => sounds(sound) && sound.start > LEAD + 0.2);
      const times = clips.map(({ offset }) => heard.filter((s) => s.offset === offset).length);
      expect(times).toEqual(clips.map(() => 1));
    }
  );

  it('an edit that takes over just before a loop goes back to the start of the clip', () => {
    const { context, transport, goTo, play, expectHeard } = playing();
    play();
    goTo(0.3);
    transport.setTracks(tracksWithClip());
    const takesOver = clipHandoverTime(context as unknown as AudioContext) - LEAD;
    const end = Math.round((1.5 + takesOver) * 1920 + 1) / 1920;
    transport.setLoopSeconds(true, 0, end);
    goTo(0.8);
    expectHeard(0, 0.8, (time) => (time < end - 1.5 ? 1.5 + time : 1.5 + time - end));
  });

  it('the same clip in two tracks is heard in both', () => {
    const { transport, played, goTo, play } = playing();
    const shared = { ...trackWithClip(0, 1).clips[0], start: 2, offset: 2, duration: 1 };
    const withIt = ['x', 'y'].map((id) => ({ ...trackWithClip(0, 1), id, clips: [shared] }));
    transport.setTracks(withIt as ClipTrack[]);
    play();
    goTo(0.7);
    expect(played.filter((sound) => sounds(sound) && sound.offset === 2)).toHaveLength(2);
  });
});
