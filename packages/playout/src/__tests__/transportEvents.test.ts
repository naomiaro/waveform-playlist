/**
 * What a `Tone.Loop`, a `Tone.Sequence` and a synced `Tone.Player` go by: the
 * Transport's own `start` and `stop`. On the real Tone.js.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { heard, newEditor, newPage, PPQN, steady, tempos, type Page } from './helpers/song';
import * as Tone from 'tone';
import type { EditorEngine } from '@waveform-playlist/engine';

let page: Page;

beforeEach(async () => {
  page = await newPage();
});

/** The times at which a loop on every quarter note is called. */
function quarterLoop() {
  const times: number[] = [];
  new Tone.Loop((time) => times.push(time), '4n').start(0);
  return times;
}

function transportEvents() {
  const events: string[] = [];
  for (const name of ['start', 'stop', 'pause'] as const) {
    page.transport.on(name, () => events.push(name));
  }
  return events;
}

/** The clips that begin in a play, or less than a tick before it. */
const beats = () => heard(page).filter((clip) => clip.offset < 60 / 120 / PPQN);

function expectOnTheClips(times: number[]) {
  const clips = beats().map((clip) => clip.when);
  expect(times.length).toBe(clips.length);
  times.forEach((time, i) => expect(Math.abs(time - clips[i])).toBeLessThan(0.001));
}

describe('a Tone.Loop is on the clips', () => {
  const PLACES = [
    ['on a tick', 2.25],
    ['between two ticks', 2.2003],
    ['a hair after a tick', 2.25001],
    ['a hair after a beat', 2.5001],
  ] as const;

  it.each(PLACES)('a play from a place %s', async (_, from) => {
    const { engine } = await newEditor(page, steady(120));
    const times = quarterLoop();
    engine.play(from);
    page.advance(3);
    expect(times.length).toBeGreaterThan(4);
    expectOnTheClips(times);
  });

  it.each(PLACES)('a seek at rest to a place %s, and a play', async (_, to) => {
    const { engine } = await newEditor(page, steady(120));
    const times = quarterLoop();
    engine.play(0);
    page.advance(0.2);
    engine.pause();
    engine.seek(to);
    page.advance(0.3);
    times.length = 0;
    page.raw.sources.length = 0;
    engine.play();
    page.advance(3);
    expect(times.length).toBeGreaterThan(4);
    expectOnTheClips(times);
  });

  it.each([4.3007, 0.7003, 4.25])('a seek during a play, to %s s', async (to) => {
    const { engine } = await newEditor(page, steady(120));
    const times = quarterLoop();
    engine.play(0);
    page.advance(2.1);
    engine.seek(to);
    times.length = 0;
    page.raw.sources.length = 0;
    page.advance(3);
    expect(times.length).toBeGreaterThan(4);
    expectOnTheClips(times);
  });

  it('a loop from between two ticks', async () => {
    const { engine } = await newEditor(page, steady(120));
    const times = quarterLoop();
    engine.setLoopRegion(1.0003, 2.4007);
    engine.setLoopEnabled(true);
    engine.play(1.0003);
    page.advance(6);
    expect(times.length).toBeGreaterThan(6);
    expectOnTheClips(times);
  });

  it('a new tempo at a pause', async () => {
    const { engine, arrangement } = await newEditor(page, steady(100));
    const times = quarterLoop();
    engine.play(0);
    page.advance(1.37);
    engine.pause();
    arrangement.setMusicalTime(tempos({ tick: 0, bpm: 150 }, { tick: 8 * PPQN, bpm: 70 }));
    page.advance(0.2);
    times.length = 0;
    page.raw.sources.length = 0;
    engine.play();
    page.advance(4);
    expect(times.length).toBeGreaterThan(5);
    expectOnTheClips(times);
  });
});

describe('the Transport says once that it starts and stops', () => {
  it.each([2.25, 2.2003])('a play from %s s', async (from) => {
    const { engine } = await newEditor(page, steady(120));
    const events = transportEvents();
    engine.play(from);
    page.advance(1);
    expect(events).toEqual(['start']);
    engine.stop();
    page.advance(0.2);
    expect(events).toEqual(['start', 'stop']);
  });

  it.each([4.25, 4.3007, 0.7003])('a seek during a play to %s s', async (to) => {
    const { engine } = await newEditor(page, steady(120));
    const events = transportEvents();
    engine.play(0);
    page.advance(2.1);
    engine.seek(to);
    page.advance(1);
    expect(events).toEqual(['start', 'stop', 'start']);
  });

  it.each<[string, (engine: EditorEngine) => void]>([
    ['another play', (engine) => engine.play(4.3007)],
    ['a stop and a play in one task', (engine) => (engine.stop(), engine.play(4.3007))],
    ['a pause and a play in one task', (engine) => (engine.pause(), engine.play())],
  ])('%s during a play: a synced source does not sound twice', async (_name, act) => {
    const { engine } = await newEditor(page, steady(120));
    const events = transportEvents();
    engine.play(0);
    page.advance(1.03);
    act(engine);
    page.advance(1);
    expect(events).toEqual(['start', 'stop', 'start']);
  });

  it('a bounded play whose end moves on once Tone is paused for it', async () => {
    const { engine } = await newEditor(page, steady(120));
    const events = transportEvents();
    engine.play(0, 1.45);
    page.advance(1.42);
    engine.setPlayEnd(3);
    page.advance(1);
    expect(events).toEqual(['start', 'stop', 'start']);
  });
});
