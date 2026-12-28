/**
 * What an app has on the first and the last beat of a play or a loop. Tone puts
 * `'0:3:0'` a tick early at many tempos. On the real Tone.js.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appBeats,
  heard,
  newEditor,
  newPage,
  PPQN,
  steady,
  tempos,
  type Page,
} from './helpers/song';
import { songTempo } from '../songTempo';

let page: Page;

beforeEach(async () => {
  page = await newPage();
});
afterEach(() => vi.restoreAllMocks());

const BPMS = Array.from({ length: 60 }, (_, i) => 61.3 + i * 2.37);
const beatsOf = (events: { beat: number }[]) => events.map(({ beat }) => beat);

describe('an app event on the first beat is called once, at any tempo', () => {
  it('in a play from that beat', async () => {
    const wrong: string[] = [];
    for (const bpm of BPMS) {
      page = await newPage();
      const { engine } = await newEditor(page, steady(bpm));
      const app = appBeats(page);
      engine.play((3 * 60) / bpm);
      page.advance((2.5 * 60) / bpm);
      if (String(beatsOf(app)) !== '3,4,5') wrong.push(`${bpm}: ${beatsOf(app)}`);
    }
    expect(wrong).toEqual([]);
  });

  it.each([
    [0, 2],
    [3, 5],
  ])('in a loop from beat %s to beat %s', async (from, to) => {
    const wrong: string[] = [];
    for (const bpm of BPMS) {
      page = await newPage();
      const { engine } = await newEditor(page, steady(bpm));
      const app = appBeats(page);
      const at = (beat: number) => (beat * 60) / bpm;
      engine.setLoopRegion(at(from), at(to));
      engine.setLoopEnabled(true);
      engine.play(at(from));
      page.advance(at(6.5));
      const clips = beatsOf(heard(page));
      expect(clips.length).toBeGreaterThan(5);
      if (String(beatsOf(app)) !== String(clips)) wrong.push(`${bpm}: ${beatsOf(app)} / ${clips}`);
    }
    expect(wrong).toEqual([]);
  });
});

it('a loop from just before a tempo step: the event on the step is with the clip', async () => {
  const stepped = tempos({ tick: 0, bpm: 155 }, { tick: 4 * PPQN, bpm: 67 });
  const { engine } = await newEditor(page, stepped);
  const app = appBeats(page);
  const step = (4 * 60) / 155;
  engine.setLoopRegion(step - 0.0171, step + 1.5003);
  engine.setLoopEnabled(true);
  engine.play(step - 0.0171);
  page.advance(6);
  const clips = heard(page);
  expect(clips.length).toBeGreaterThan(6);
  expect(beatsOf(app)).toEqual(beatsOf(clips));
  app.forEach(({ time }, i) => expect(Math.abs(time - clips[i].when)).toBeLessThan(0.001));
});

it.each([0.0011, 0.0145, 0.0302])(
  'a loop that ends slower than it starts, from %s s before a beat, keeps the clip on it',
  async (early) => {
    const slower = tempos({ tick: 0, bpm: 182 }, { tick: 5 * PPQN, bpm: 90 });
    const { engine } = await newEditor(page, slower);
    const app = appBeats(page);
    const beat = 60 / 182;
    engine.setLoopRegion(4 * beat - early, 5 * beat + (0.955 * 60) / 90);
    engine.setLoopEnabled(true);
    engine.play(4 * beat - early);
    page.advance(12);
    const clips = beatsOf(heard(page));
    expect(clips.length).toBeGreaterThan(20);
    expect(clips).toEqual(clips.map((_, i) => 4 + (i % 2)));
    expect(beatsOf(app)).toEqual(clips);
  }
);

describe('an app that moves Tone’s Transport during a play', () => {
  const moves: [string, () => void][] = [
    ['sets its position', () => (page.transport.position = '0:12:0')],
    ['sets it back to the start', () => (page.transport.position = 0)],
    ['stops and starts it', () => void page.transport.stop().start()],
    [
      'turns on a loop of its own',
      () => {
        page.transport.setLoopPoints('0:1:0', '0:3:0');
        page.transport.loop = true;
      },
    ],
  ];

  it.each(moves)('%s: the song goes on where it was, with a warning', async (_, move) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { engine } = await newEditor(page, steady(120));
    engine.play(0);
    const began = page.raw.currentTime;
    page.advance(2.2);
    move();
    page.advance(3);
    expect(engine.getCurrentTime()).toBeCloseTo(page.raw.currentTime - began, 1);
    // One it was moved to is started ahead of time, for its own time.
    const clips = heard(page).filter(({ when }) => when <= page.raw.currentTime);
    expect(beatsOf(clips)).toEqual(clips.map((_, i) => i));
    expect(clips.length).toBeGreaterThan(9);
    const { transport } = page;
    expect(transport.getTicksAtTime(transport.now()) / transport.PPQ).toBeCloseTo(
      engine.getCurrentTime() * 2,
      2
    );
    expect(transport.loop).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('moved Tone');
  });

  it('again and again: one warning for each adapter', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const warned of [1, 2]) {
      const { engine } = await newEditor(page, steady(120));
      engine.play(0);
      for (let i = 0; i < 3; i++) {
        page.advance(0.5);
        page.transport.position = '0:12:0';
      }
      page.advance(0.5);
      expect(warn).toHaveBeenCalledTimes(warned);
      engine.dispose();
    }
  });

  it('by ten ticks: it is back', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { engine } = await newEditor(page, steady(120));
    engine.play(0);
    page.advance(1);
    page.transport.ticks += 10;
    page.advance(0.4);
    const { transport } = page;
    const ticks = engine.getCurrentTime() * 2 * PPQN;
    expect(Math.abs(transport.getTicksAtTime(transport.now()) - ticks)).toBeLessThan(0.1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a loop it turns on is off before it goes back', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { engine } = await newEditor(page, steady(120));
    const app = appBeats(page);
    engine.play(0);
    page.advance(1.2);
    page.transport.setLoopPoints('0:1:0', '0:3:0');
    page.transport.loop = true;
    page.advance(0.1);
    expect(page.transport.loop).toBe(false);
    page.advance(2);
    expect(beatsOf(app)).toEqual(beatsOf(app).map((_, i) => i));
  });

  it('that pauses it near the end of a bounded play gets no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { engine } = await newEditor(page, steady(120));
    engine.play(0, 2.0003);
    page.advance(3);
    await Promise.resolve();
    expect(engine.getState().isPlaying).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('is not said when a loop wraps between Tone’s update and ours', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    page.context.on('tick', () => void (page.raw.currentTime += 0.0053));
    for (let bpm = 160; bpm < 180; bpm++) {
      const { engine } = await newEditor(page, steady(bpm));
      const beat = 60 / bpm;
      engine.setLoopRegion(beat, 3 * beat);
      engine.setLoopEnabled(true);
      engine.play(beat);
      page.advance(6);
      engine.dispose();
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('is not said while a play waits for its time', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { adapter, arrangement } = await newEditor(page, steady(120));
    const song = songTempo();
    const owner = {};
    song.setMusicalTime(owner, arrangement.musicalTime, PPQN);
    const none = () => undefined;
    const time = page.transport.now() + 0.4;
    song.start(owner, { time, seconds: 2, loop: null, onPass: none, onStop: none, onEnd: none });
    page.advance(0.3);
    expect(page.transport.state).toBe('stopped');
    page.advance(0.6);
    expect(song.position()).toBeCloseTo(2 + page.transport.now() - time, 6);
    expect(warn).not.toHaveBeenCalled();
    adapter.dispose();
  });

  it('is found also after a stretch in which Tone caught up', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { engine } = await newEditor(page, steady(120));
    engine.play(0);
    page.advance(1);
    page.transport.bpm.value = 150;
    page.advance(0.06);
    engine.seek(4);
    page.transport.position = '0:20:0';
    page.advance(0.06);
    const { transport } = page;
    const song = () => (engine.getCurrentTime() * 120) / 60;
    expect(transport.getTicksAtTime(transport.now()) / transport.PPQ).toBeCloseTo(song(), 2);
  });

  it('is not said of a play, a seek, a loop or a new tempo of the editor’s own', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { engine, arrangement } = await newEditor(page, steady(97.3));
    engine.setLoopRegion(1.0007, 2.3003);
    engine.setLoopEnabled(true);
    engine.play(1.0007);
    page.advance(5);
    engine.setLoopEnabled(false);
    page.advance(0.4);
    engine.seek(5.0003);
    page.advance(1);
    engine.pause();
    arrangement.setMusicalTime(steady(131.7));
    engine.play();
    page.advance(2);
    expect(warn).not.toHaveBeenCalled();
  });
});
