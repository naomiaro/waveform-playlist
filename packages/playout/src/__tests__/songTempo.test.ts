import './helpers/realTone';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MusicalTime } from '@waveform-playlist/core';
import { newPage, steady, tempos, type Page } from './helpers/song';
import { songTempo, type SongTempo } from '../songTempo';
import type { SongPlay } from '../songPlay';

/**
 * `SongTempo` by itself on the real Tone.js, at 24 ticks to the beat: a tick is
 * 1/48 s at 120 bpm, long enough for places within one to differ.
 */
const PPQ = 24;
const TICK = 1 / 48;
const owner = {};
let page: Page;
let song: SongTempo;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  page = await newPage();
  song = songTempo();
  song.countIn(PPQ);
  song.setMusicalTime(owner, steady(120), PPQ);
});

/** Plays from 0; `at` turns a context time into a place of that play. */
function play(options: Partial<SongPlay> = {}) {
  const began = page.transport.now();
  const calls = { onPass: vi.fn(), onStop: vi.fn(), onEnd: vi.fn() };
  song.start(owner, { time: began, seconds: 0, loop: null, ...calls, ...options });
  return { ...calls, began };
}
/** What an app has on `tick`: the calls of it. */
function appEvent(tick: number) {
  const callback = vi.fn();
  page.transport.schedule(callback, `${tick}i`);
  return callback;
}
/** Until Tone has fired up to `seconds` of a play from 0, and no further. */
function firedUpTo(seconds: number) {
  page.advance(seconds);
}

describe('the end of a play', () => {
  it('does not start what is after it in its last tick', () => {
    const after = vi.fn();
    song.schedule(24.7 * TICK, after);
    play({ end: 24.3 * TICK });
    page.advance(1);
    expect(after).not.toHaveBeenCalled();
  });

  it('starts that when the end moves on', () => {
    const after = vi.fn();
    song.schedule(24.7 * TICK, after);
    const { began } = play({ end: 24.3 * TICK });
    firedUpTo(24.5 * TICK);
    song.setEnd(owner, 2);
    page.advance(1);
    expect(after).toHaveBeenCalledTimes(1);
    expect(after.mock.calls[0][0]).toBeCloseTo(began + 24.7 * TICK, 9);
  });

  it('is its owner’s to move', () => {
    const { onEnd } = play({ end: 1 });
    song.setEnd({}, 0.5);
    page.advance(0.8);
    expect(onEnd).not.toHaveBeenCalled();
    page.advance(0.5);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('is told to the sources once, also when it is set again', () => {
    const { onStop } = play({ end: 1 });
    firedUpTo(1.02);
    expect(onStop).toHaveBeenCalledTimes(1);
    song.setEnd(owner, 1);
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('nearer, once the sources were told to stop: nothing starts there again', () => {
    const { onPass, onStop, began } = play({ end: 1 });
    firedUpTo(1.02);
    song.setEnd(owner, 0.97);
    expect(onPass).not.toHaveBeenCalled();
    expect(onStop).toHaveBeenLastCalledWith(expect.closeTo(began + 0.97, 9));
  });

  it('further, but before what is scheduled by now: nothing after it starts', () => {
    const after = vi.fn();
    song.schedule(26 * TICK, after);
    play({ end: 24.3 * TICK });
    firedUpTo(28 * TICK);
    song.setEnd(owner, 25 * TICK);
    page.advance(1);
    expect(after).not.toHaveBeenCalled();
  });

  it('further, when it was heard already: the song goes on from now, and Tone with it', () => {
    const { onPass, began } = play({ end: 1 });
    firedUpTo(1.09);
    page.raw.currentTime = began + 1.03;
    song.setEnd(owner, 3);
    expect(onPass).toHaveBeenCalledWith(began + 1.03, expect.closeTo(1.03, 9));
    page.advance(0.3);
    const now = page.transport.now();
    expect(page.transport.getTicksAtTime(now) * TICK).toBeCloseTo(now - began, 6);
    expect(warn).not.toHaveBeenCalled();
  });

  it('nearer, while Tone is told to pause: an app’s event between the two is not called', () => {
    const between = appEvent(47);
    play({ end: 1 });
    firedUpTo(0.93);
    song.setEnd(owner, 0.925);
    page.advance(1);
    expect(between).not.toHaveBeenCalled();
  });

  it('further, while Tone is told to pause: an app’s event on the last tick is called once', () => {
    const last = appEvent(45);
    play({ end: 1 });
    firedUpTo(45.6 * TICK);
    expect(last).toHaveBeenCalledTimes(1);
    song.setEnd(owner, 2);
    page.advance(0.5);
    expect(last).toHaveBeenCalledTimes(1);
  });

  it('is that of the next play, when one begins while it is scheduled', () => {
    play({ end: 1 });
    firedUpTo(1.02);
    const next = play({ end: 0.5 });
    page.advance(1);
    expect(next.onStop).toHaveBeenCalledWith(expect.closeTo(next.began + 0.5, 9));
  });

  it('a bpm an app sets once it is scheduled does not start Tone again', () => {
    play({ end: 1 });
    firedUpTo(1.02);
    const started = vi.fn();
    page.transport.on('start', started);
    page.transport.bpm.value = 5;
    page.advance(0.5);
    expect(started).not.toHaveBeenCalled();
  });

  it('a loop that is set once it is scheduled does not start Tone again', () => {
    play({ end: 1 });
    firedUpTo(1.02);
    const started = vi.fn();
    page.transport.on('start', started);
    song.setLoop(owner, { start: 0, end: 3 });
    page.advance(0.01);
    expect(started).not.toHaveBeenCalled();
  });

  it('holds when an app moves Tone just before it', () => {
    play({ end: 1 });
    firedUpTo(0.94);
    const after = appEvent(49);
    page.transport.ticks = 200;
    page.advance(0.5);
    expect(after).not.toHaveBeenCalled();
  });
});

describe('an app that moves Tone', () => {
  it('has the events of the tick the song is on called once', () => {
    const { began } = play();
    const ticks = Array.from({ length: 60 }, (_, tick) => appEvent(tick));
    page.advance(0.5);
    page.transport.ticks = 500;
    page.advance(0.5);
    ticks.slice(0, 48).forEach((event, tick) => {
      // Those Tone was elsewhere for are lost.
      expect(event.mock.calls.length, `tick ${tick}`).toBeLessThanOrEqual(1);
    });
    const now = page.transport.now();
    expect(page.transport.getTicksAtTime(now) * TICK).toBeCloseTo(now - began, 6);
  });

  it('and turns its loop on goes round none the editor had', () => {
    play({ loop: { start: 0, end: 0.5 } });
    page.advance(0.2);
    song.setLoop(owner, null);
    page.advance(0.26);
    const first = appEvent(0);
    page.transport.loop = true;
    page.advance(0.5);
    expect(first).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('hears one stop and one start when Tone is put back', () => {
    play();
    page.advance(0.5);
    // Tone tells of this itself.
    page.transport.ticks = 500;
    const heard: string[] = [];
    page.transport.on('stop', () => heard.push('stop'));
    page.transport.on('start', () => heard.push('start'));
    page.advance(0.3);
    expect(heard).toEqual(['stop', 'start']);
  });
});

it('while Tone catches up, what begins before it has is not left to Tone', () => {
  play();
  page.advance(0.5);
  page.transport.bpm.value = 240;
  page.advance(0.06);
  const position = song.position(owner);
  const [near, far] = [0.005, 1].map((after) => song.schedule(position + after, vi.fn()));
  expect(page.transport.getTicksAtTime(page.transport.now()) * TICK).toBeGreaterThan(position);
  expect(song.isLeftToTone(near, position)).toBe(false);
  expect(song.isLeftToTone(far, position)).toBe(true);
});

it('a play in a glide from the last tick of a loop goes round', () => {
  const glide: MusicalTime = tempos(
    { tick: 0, bpm: 60 },
    { tick: 96, bpm: 180, interpolation: 'linear' }
  );
  song.setMusicalTime(owner, glide, PPQ);
  const loop = { start: 0, end: 1.5 };
  // Where Tone goes back: the tick before that of the end.
  for (let after = 0; after < 0.04; after += 0.001) {
    expect(() => play({ seconds: loop.end - after, loop })).not.toThrow();
    expect(Number.isFinite(page.transport.bpm.value)).toBe(true);
  }
});
