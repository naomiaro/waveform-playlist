import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { heardAt, RATE, setUp, trackWithClip } from './helpers/playing';

/**
 * An edit of a track that plays (#841), over a clock that goes on during the
 * edit, as the audio thread's does. At 120 bpm a tick is 25 samples, and the
 * position is 0.4 of a tick past a whole one.
 */
const NOW = 0.4002;
const FROM = 3;
/** Where the song's 0 is heard. */
const ZERO = -FROM;
const STEP = 128 / RATE / 3;

const buffer = { duration: 20, length: 20 * RATE, sampleRate: RATE, numberOfChannels: 1 };
/** A clip that plays the audio of its own place, moved by `shift`. Its beat is its exact place. */
const clip = (start: number, duration: number, shift = 0): AudioClip =>
  ({
    id: 'clip-' + start,
    start,
    startBeat: start * 2,
    offset: start + shift,
    duration,
    sourceDuration: 20,
    gain: 1,
    audioBuffer: buffer,
  }) as unknown as AudioClip;
const track = (...clips: AudioClip[]): ClipTrack => ({ ...trackWithClip(0, 1), clips });

function playing(...clips: AudioClip[]) {
  const page = setUp(0);
  page.transport.setTracks([track(...clips)]);
  page.transport.play(FROM);
  const goTo = (time: number) => {
    page.advanceTo(Math.floor(time / 0.025) * 0.025);
    page.hold(time - Math.floor(time / 0.025) * 0.025);
  };
  const edit = (...next: AudioClip[]) => page.transport.updateTrack('track', track(...next));
  return { ...page, goTo, edit };
}

/** One sound at every moment from `from` on for `length`, each at its place in the audio. */
function expectGapless(
  played: Parameters<typeof heardAt>[0],
  from: number,
  length: number,
  shiftAt: (time: number) => number = () => 0
) {
  for (let time = from + 1e-5; time < from + length; time += STEP) {
    const heard = heardAt(played, time);
    expect(heard, `at ${time} s`).toHaveLength(1);
    expect(heard[0]).toBeCloseTo(time - ZERO + shiftAt(time), 5);
  }
}

describe('Transport: an edit of a track that plays', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts nothing again of a clip that is heard the same', () => {
    const { played, goTo, creep, edit, advanceTo } = playing(clip(2, 6), clip(9.1, 1));
    goTo(NOW);
    creep();
    edit(clip(0.5, 1), clip(2, 6), clip(8.5, 0.5), clip(9.1, 1));
    expect(played).toHaveLength(1);
    expectGapless(played, NOW, 0.2);
    advanceTo(6.5);
    expect(played.map(({ start }) => start)).toEqual([
      0,
      expect.closeTo(5.5, 2),
      expect.closeTo(6.1, 2),
    ]);
  });

  it('a clip that is moved takes over from itself with no gap, and on time', () => {
    const { played, goTo, creep, edit } = playing(clip(2, 6));
    goTo(NOW);
    creep();
    edit(clip(2.5, 6, -0.5));
    const [before, after] = played;
    expect(played).toHaveLength(2);
    expect(after.start).toBeCloseTo(before.end, 9);
    expect(after.start).toBeGreaterThan(NOW + 0.02);
    expectGapless(played, NOW, 0.1, (time) => (time < after.start ? 0 : -0.5));
  });

  it('both halves of a split at a place that is about to be heard', () => {
    const { played, goTo, creep, edit } = playing(clip(2, 6));
    goTo(NOW);
    const at = NOW + FROM + 0.015;
    creep();
    edit(clip(2, at - 2), clip(at, 8 - at));
    expectGapless(played, NOW, 0.1);
  });

  it('a clip that is trimmed and at once put back', () => {
    const { played, goTo, creep, edit } = playing(clip(2, 6));
    goTo(NOW);
    creep();
    edit(clip(2, 5));
    edit(clip(2, 6));
    expectGapless(played, NOW, 0.1);
  });

  it.each([
    ['still to be heard after the handover', 0.4502],
    ['heard before the handover', 0.4902],
  ])('with the wrap of a loop %s: both passes', (_, now) => {
    const { transport, played, goTo, creep, edit } = playing(clip(2, 6));
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(now);
    expect(played).toHaveLength(2);
    creep();
    edit(clip(2, 5));
    expectGapless(played, now, 0.2, (time) => (time < 0.5 - 1e-9 ? 0 : -1));
  });

  it('with the wrap of a loop still to be heard, a clip that is heard the same plays on', () => {
    const { transport, played, goTo, creep, edit } = playing(clip(2, 6));
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(0.4502);
    creep();
    edit(clip(0.5, 1), clip(2, 6));
    expect(played).toHaveLength(2);
    expectGapless(played, 0.4502, 0.2, (time) => (time < 0.5 - 1e-9 ? 0 : -1));
  });

  it('with a loop shorter than the lookahead: every pass that is scheduled', () => {
    const { transport, played, goTo, edit } = playing(clip(2, 6));
    transport.setLoopSeconds(true, 3, 3.075);
    goTo(0.0102);
    edit(clip(2, 5));
    expect(played.length).toBeGreaterThan(5);
    expectGapless(played, 0.0102, 0.15, (time) => -Math.floor((time + 1e-9) / 0.075) * 0.075);
  });

  it('with the wrap of a loop still to be heard, a clip that is dropped before it', () => {
    const { transport, played, goTo, edit } = playing(clip(15, 1));
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(0.4502);
    edit(clip(15, 1), clip(3.48, 1));
    expect(played).toHaveLength(1);
    expect(played[0]).toMatchObject({ start: expect.closeTo(0.48, 5), offset: 3.48 });
    expect(played[0].end).toBeCloseTo(0.5, 6);
  });

  it('when the timer is held up over the wrap of a loop', () => {
    const { transport, played, goTo, hold, edit } = playing(clip(2, 6));
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(0.1002);
    hold(0.6);
    edit(clip(2, 5));
    expectGapless(played, 0.7002, 0.1, () => -1);
  });

  it('two clips that are the same: each plays once', () => {
    const { played, goTo, edit } = playing(clip(2, 6), { ...clip(2, 6), id: 'twin' });
    goTo(NOW);
    edit(clip(2, 6), { ...clip(2, 6), id: 'twin' });
    expect(played).toHaveLength(2);
    edit(clip(2, 6));
    expect(played).toHaveLength(2);
    expect(heardAt(played, NOW + 0.05)).toHaveLength(1);
  });

  it('a clip that is dropped just ahead of the position plays from its start', () => {
    const { played, goTo, edit } = playing(clip(15, 1));
    goTo(NOW);
    const at = NOW + FROM + 0.015;
    edit(clip(15, 1), clip(at, 1));
    expect(played).toHaveLength(1);
    expect(played[0].offset).toBe(at);
    expect(played[0].start).toBeCloseTo(NOW + 0.015, 6);
  });

  it('a pause silences a clip that is on its way out', () => {
    const { transport, played, goTo, edit } = playing(clip(2, 6));
    goTo(NOW);
    edit(clip(2, 5));
    transport.pause();
    expect(heardAt(played, NOW + 0.001)).toEqual([]);
  });

  it('a clip added in the wait for the bar that ends a count-in begins on the bar', () => {
    const { transport, played, goTo, edit } = playing(clip(15, 1));
    transport.stop();
    transport.setCountIn(true);
    transport.setCountInMode('always');
    const click = buffer as unknown as AudioBuffer;
    transport.setMetronomeClickSounds(click, click);
    played.length = 0;
    transport.play(FROM);
    // A bar of clicks; the timeline is scheduled one timer tick before its end.
    goTo(1.9752);
    expect(transport.isCountingIn()).toBe(true);
    edit(clip(15, 1), clip(2, 6));
    const song = played.filter(({ offset }) => offset !== undefined);
    expect(song).toHaveLength(1);
    expect(song[0].start).toBeCloseTo(2, 9);
    expect(song[0].offset).toBeCloseTo(FROM, 9);
  });

  it('a clip dropped ahead plays once when an end is put before it and taken away', () => {
    const { transport, played, goTo, edit, advanceTo } = playing(clip(15, 1));
    goTo(NOW);
    edit(clip(15, 1), clip(3.55, 1));
    expect(played).toHaveLength(1);
    transport.setPlayEnd(3.5);
    transport.setPlayEnd(undefined);
    advanceTo(0.6);
    expect(heardAt(played, 0.6)).toEqual([expect.closeTo(3.6, 5)]);
  });

  it('a bounded play ends where it was to', () => {
    const { transport, played, goTo, creep, edit } = playing(clip(2, 6));
    transport.stop();
    played.length = 0;
    transport.play(FROM, 3.6);
    goTo(NOW);
    creep();
    edit(clip(2, 5));
    expect(played).toHaveLength(2);
    expect(played[1].end).toBeCloseTo(0.6, 6);
  });
});
