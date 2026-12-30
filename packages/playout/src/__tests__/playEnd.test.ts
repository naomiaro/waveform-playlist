import './helpers/realTone';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appBeats, heard, newEditor, newPage, steady, type Page } from './helpers/song';

/** A bounded play is heard to its end, and says so when it is. Real Tone.js. */
let page: Page;
beforeEach(async () => {
  page = await newPage();
});

const LOOKAHEAD = 0.1;
/** The context time at which a play that starts now is heard at 0. */
const started = () => page.raw.currentTime + LOOKAHEAD;

/** One clip of 20 s, which a play stops inside of. */
const longClip = () => newEditor(page, steady(120), { beats: 1, clipSeconds: 20 });
const stops = () => page.raw.sources.map((source) => source.stop);

describe('the end of a bounded play', () => {
  it.each([0.73, 1, 1.0137, 0.3, 0.04])(
    'at %s s: heard until then, and not reported earlier',
    async (end) => {
      const { engine } = await longClip();
      const start = started();
      const ended = vi.fn(() => page.raw.currentTime);
      engine.on('stop', ended);
      engine.play(0, end);
      page.advance(3);
      await Promise.resolve();
      expect(stops()).toEqual([expect.closeTo(start + end, 9)]);
      expect(ended).toHaveBeenCalledTimes(1);
      expect(ended).toHaveBeenCalledWith({ atEnd: true });
    }
  );

  it('is reported once it is heard, at most one update of Tone’s later', async () => {
    const { adapter, engine } = await longClip();
    engine.dispose({ keepAdapter: true });
    const reported: number[] = [];
    adapter.onPlaybackEnded?.(() => reported.push(page.raw.currentTime));
    const start = started();
    adapter.play(0, 1);
    page.advance(3);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toBeGreaterThanOrEqual(start + 1 - 1e-9);
    expect(reported[0]).toBeLessThan(start + 1.051);
    expect(adapter.isPlaying()).toBe(false);
  });

  it('the playhead stops there', async () => {
    const { engine } = await longClip();
    engine.play(0, 0.98);
    let furthest = 0;
    for (let i = 0; i < 40; i++) {
      page.advance(0.031);
      furthest = Math.max(furthest, engine.getAudibleTime());
    }
    expect(furthest).toBeLessThanOrEqual(0.98 + 1e-9);
    expect(furthest).toBeGreaterThan(0.94);
  });

  it('the playhead stops there between two updates of Tone too', async () => {
    const { engine } = await longClip();
    engine.play(0, 0.98);
    page.advance(1.06);
    page.raw.currentTime += 0.045;
    expect(engine.getAudibleTime()).toBeCloseTo(0.98, 9);
  });

  it('a play shorter than the lookahead: an app’s event at the end is not heard', async () => {
    await newEditor(page, steady(120)).then(({ engine }) => {
      const app = appBeats(page);
      engine.play(0.45, 0.5);
      page.advance(1);
      expect(app).toEqual([]);
    });
  });

  it('a clip that comes while the end is scheduled ends there too', async () => {
    const { arrangement, engine } = await longClip();
    const start = started();
    engine.play(0, 1);
    page.advance(1.04);
    const [track] = arrangement.getTracks();
    const clips = track.clips.map((clip) => ({ ...clip, gain: 0.5 }));
    arrangement.setTracks([{ ...track, clips }] as never);
    expect(page.raw.sources).toHaveLength(2);
    expect(stops()[1]).toBeCloseTo(start + 1, 9);
  });

  it('a bpm an app sets while the end is scheduled does not start the Transport again', async () => {
    const { engine } = await newEditor(page, steady(120));
    const app = appBeats(page);
    engine.play(0, 1);
    page.advance(1.04);
    const before = app.length;
    page.transport.bpm.value = 5;
    page.advance(1);
    await Promise.resolve();
    expect(app).toHaveLength(before);
    expect(engine.getState().isPlaying).toBe(false);
  });

  it('nothing that begins at or after it is heard, an app’s own events on the Transport included', async () => {
    const { engine } = await newEditor(page, steady(120));
    const app = appBeats(page);
    engine.play(0, 1.5);
    page.advance(3);
    expect(heard(page).map((clip) => clip.beat)).toEqual([0, 1, 2]);
    expect(app.map((event) => event.beat)).toEqual([0, 1, 2]);
  });

  it('a play that starts before the end is reported is not ended by it', async () => {
    const { engine } = await longClip();
    engine.play(0, 1);
    page.advance(1.06);
    engine.play(4);
    page.advance(2);
    await Promise.resolve();
    expect(engine.getState().isPlaying).toBe(true);
    expect(stops()[stops().length - 1]).toBe(Infinity);
  });
});

describe('the end moves while it plays', () => {
  it.each([
    ['nearer', 0.6],
    ['further', 1.9],
  ])('%s: nothing starts again', async (_, end) => {
    const { engine } = await longClip();
    const start = started();
    engine.play(0, 1);
    page.advance(0.3);
    engine.setPlayEnd(end);
    page.advance(3);
    expect(stops()).toEqual([expect.closeTo(start + end, 9)]);
  });

  // Tone is told to pause a little ahead of the end.
  it.each([0.86, 0.93, 0.97])('further, %s s into a play of 1 s: nothing stops', async (after) => {
    const { engine } = await newEditor(page, steady(120));
    const app = appBeats(page);
    engine.play(0, 1);
    page.advance(after);
    engine.setPlayEnd(3.2);
    page.advance(5);
    const beats = [0, 1, 2, 3, 4, 5, 6];
    expect(heard(page).map((clip) => clip.beat)).toEqual(beats);
    expect(app.map((event) => event.beat)).toEqual(beats);
    app.forEach(({ time }, i) => expect(time).toBeCloseTo(heard(page)[i].when, 6));
  });

  it('away: it plays on', async () => {
    const { engine } = await longClip();
    engine.play(0, 1);
    page.advance(0.3);
    engine.setPlayEnd();
    page.advance(3);
    expect(stops()).toEqual([Infinity]);
    expect(engine.getState().isPlaying).toBe(true);
  });

  it('further, when the sources were already told to stop: they are joined without a gap', async () => {
    const { engine } = await longClip();
    const app = appBeats(page);
    const start = started();
    engine.play(0, 1);
    // The end is scheduled, and not heard yet.
    page.advance(1.04);
    expect(stops()).toEqual([expect.closeTo(start + 1, 9)]);
    engine.setPlayEnd(2.2);
    page.advance(3);
    const [first, second] = page.raw.sources;
    expect(first.stop).toBeCloseTo(start + 1, 9);
    expect(second.when).toBeCloseTo(start + 1, 9);
    expect(second.offset).toBeCloseTo(1, 9);
    expect(second.stop).toBeCloseTo(start + 2.2, 9);
    expect(app.map((event) => event.beat)).toEqual([0, 1, 2, 3, 4]);
  });

  it('over and over in one task, near what Tone has fired: an app’s event is called once', async () => {
    const { engine } = await newEditor(page, steady(252.8438));
    const app = appBeats(page);
    engine.play(0);
    page.advance(0.158);
    [0.1599, 0.1315, 0.4085].forEach((end) => engine.setPlayEnd(end));
    page.advance(0.091);
    [0.1938, 0.4613, 0.2538].forEach((end) => engine.setPlayEnd(end));
    page.advance(1);
    expect(app.map(({ beat }) => beat)).toEqual([0, 1]);
  });

  it('off and on again in one task, then further: an app’s event is called once', async () => {
    // Every place within a tick.
    for (let i = 0; i < 60; i++) {
      page = await newPage();
      const { engine } = await newEditor(page, steady(120));
      const app = appBeats(page);
      const at = 1.43 + i * 0.0001;
      engine.play(0, 1.45);
      page.advance(at);
      engine.setPlayEnd(undefined);
      engine.setPlayEnd(at - 0.003);
      page.advance(0.07);
      engine.setPlayEnd(1.7);
      page.advance(1);
      expect(app.filter(({ beat }) => beat === 3)).toHaveLength(1);
      engine.dispose();
    }
  });

  it('to a place that is already heard: it ends now', async () => {
    const { engine } = await longClip();
    engine.play(0, 2);
    page.advance(1);
    engine.setPlayEnd(0.5);
    await Promise.resolve();
    expect(engine.getState().isPlaying).toBe(false);
    expect(stops()[0]).toBeLessThanOrEqual(page.raw.currentTime);
  });
});
