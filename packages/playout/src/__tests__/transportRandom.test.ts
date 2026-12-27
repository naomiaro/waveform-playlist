import './helpers/realTone';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { tempoOf, type MusicalTime, type TempoChange } from '@waveform-playlist/core';
import { appBeats, heard, newEditor, newPage, PPQN, steady } from './helpers/song';

/**
 * Any order of plays, seeks, pauses, loops, ends, tempo changes at rest, and bpms
 * and places an app sets: what an app scheduled on a beat of Tone's Transport is
 * heard once, with the clip on that beat, each clip once, and Tone's position is
 * the song's. Real Tone.js. A failure names its seed and the steps up to it.
 */
const STEPS = 60;
const SEEDS = 25;
const BEATS = 40;
/**
 * Around a step the Transport may be off: what has fired before it, and after it
 * the lookahead, an update of Tone's clock and up to 0.5 s of catching up.
 */
const BEFORE = 0.2;
const AFTER = 0.7;
/** A tick at 60 bpm, the slowest here: after the wrap of a loop whose end is between two ticks. */
const TOLERANCE = 60 / 60 / PPQN + 1e-5;
/** In beats: an app that moves Tone by three ticks or less is let be. */
const OFF = 3.1 / PPQN;

// An app that sets Tone's bpm is told.
beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

function randomOf(seed: number) {
  let state = seed;
  const random = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  return { random, below: (n: number) => Math.floor(random() * n) };
}

async function run(seed: number) {
  const { random, below } = randomOf(seed);
  const page = await newPage();
  const { engine, arrangement } = await newEditor(page, steady(120), { beats: BEATS });
  const app = appBeats(page, BEATS);
  const steps: { time: number; text: string }[] = [];
  const placeOf = (beat: number) =>
    tempoOf(arrangement.musicalTime, PPQN).ticksToSeconds(beat * PPQN);
  const place = () => placeOf(below(16) + (random() < 0.5 ? 0 : random()));
  const bpm = () => 60 + random() * 140;
  const tempoMap = (): MusicalTime => {
    const later = Array.from({ length: below(3) }, (_, index): TempoChange => {
      const interpolation = (['step', 'linear', { type: 'curve', slope: 0.3 }] as const)[below(3)];
      return { tick: (2 + index * 5 + below(4)) * PPQN, bpm: bpm(), interpolation };
    });
    return { tempos: [{ tick: 0, bpm: bpm() }, ...later], meters: [] };
  };
  const kinds: Record<string, () => unknown> = {
    play: () => engine.play(place()),
    bounded: () => {
      const start = place();
      engine.play(start, start + 0.05 + random() * 1.5);
    },
    end: () => engine.setPlayEnd(random() < 0.3 ? undefined : engine.getAudibleTime() + random()),
    seek: () => engine.seek(place()),
    pause: () => {
      engine.pause();
      page.advance(random() * 0.2);
      engine.play();
    },
    loop: () => {
      const start = below(12) + (random() < 0.4 ? random() : 0);
      const length = 1 + below(3) + (random() < 0.4 ? random() : 0);
      engine.setLoopRegion(placeOf(start), placeOf(start + length));
      engine.setLoopEnabled(true);
      if (random() < 0.6) engine.play(placeOf(start));
    },
    unloop: () => engine.setLoopEnabled(false),
    tempo: () => {
      engine.pause();
      const beat = () =>
        tempoOf(arrangement.musicalTime, PPQN).secondsToTicks(engine.getCurrentTime());
      const before = beat();
      arrangement.setMusicalTime(tempoMap());
      expect(beat(), `seed ${seed}: the beat it pauses on`).toBeCloseTo(before, 3);
      page.advance(random() * 0.2);
      engine.play();
    },
    'stop and tempo': () => {
      engine.stop();
      arrangement.setMusicalTime(tempoMap());
      engine.play(place());
    },
    'an app’s own bpm': () => (page.transport.bpm.value = bpm()),
    'an app’s own place': () => (page.transport.position = `0:${below(BEATS)}:0`),
  };

  engine.play(0);
  for (let index = 0; index < STEPS; index++) {
    const kind = Object.keys(kinds)[below(Object.keys(kinds).length)];
    steps.push({ time: page.raw.currentTime, text: `${index} ${kind}` });
    kinds[kind]();
    // An end is told in a microtask.
    for (let waited = 0; waited < 1 + random(); waited += 0.1) {
      page.advance(0.1);
      await Promise.resolve();
    }
    // Tone is paused at an end that is scheduled and not heard yet.
    if (engine.getState().isPlaying && page.transport.state === 'started') {
      const beat = page.transport.getTicksAtTime(page.transport.now()) / page.transport.PPQ;
      const { secondsToTicks } = tempoOf(arrangement.musicalTime, PPQN);
      const song = secondsToTicks(engine.getCurrentTime()) / PPQN;
      expect(Math.abs(beat - song), `seed ${seed}, after ${index} ${kind}`).toBeLessThan(OFF);
    }
  }
  steps.push({ time: page.raw.currentTime, text: 'the last stop' });
  engine.stop();

  const isSettled = (time: number) =>
    steps.every((step) => time < step.time - BEFORE || time > step.time + AFTER);
  const at = (time: number) => {
    const step = steps.filter((other) => other.time <= time).pop();
    return `seed ${seed}, ${(time - (step?.time ?? 0)).toFixed(3)} s after ${step?.text}`;
  };
  // What is over before its lookahead is: stopped by a step, or at an end. A loop
  // that ends a hair after a beat has a clip there that nobody hears.
  const clips = heard(page).filter(
    (clip) => clip.offset < 1e-5 && clip.stop - clip.when > TOLERANCE
  );
  const near = (times: number[], time: number) =>
    times.reduce((best, other) => Math.min(best, Math.abs(other - time)), Infinity);
  let pairs = 0;
  let worst = 0;
  for (const { beat, when } of clips.filter((clip) => isSettled(clip.when))) {
    const others = clips.filter((clip) => clip.beat === beat && Math.abs(clip.when - when) < 0.02);
    expect(others, `clip ${beat} twice, ${at(when)}`).toHaveLength(1);
    const distance = near(
      app.filter((event) => event.beat === beat).map(({ time }) => time),
      when
    );
    expect(distance, `clip ${beat} without the app's, ${at(when)}`).toBeLessThan(TOLERANCE);
    worst = Math.max(worst, distance);
    pairs++;
  }
  for (const { beat, time } of app.filter((event) => isSettled(event.time))) {
    // A play from less than a tick after a beat has what is on it, the clip from there.
    const times = heard(page)
      .filter((clip) => clip.beat === beat && clip.offset < TOLERANCE)
      .map(({ when }) => when);
    expect(near(times, time), `the app's ${beat} without a clip, ${at(time)}`).toBeLessThan(
      TOLERANCE
    );
    // Tone itself calls an event that is right on an update of its clock twice, at one time.
    const calls = app.filter((event) => {
      const distance = Math.abs(event.time - time);
      return event.beat === beat && distance > 1e-9 && distance < 0.02;
    });
    expect(calls, `the app's ${beat} twice, ${at(time)}`).toHaveLength(0);
  }
  engine.dispose();
  return { pairs, worst };
}

it('any order of steps, 60 of them for each of 25 seeds', { timeout: 60_000 }, async () => {
  let pairs = 0;
  let worst = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const result = await run(seed * 7919);
    pairs += result.pairs;
    worst = Math.max(worst, result.worst);
  }
  expect(pairs).toBeGreaterThan(SEEDS * 20);
});
