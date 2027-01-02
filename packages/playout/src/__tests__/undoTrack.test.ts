/** An Undo that brings a track back or takes one away during a play, on the real Tone.js. */
import { beforeEach, describe, expect, it } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { heard, newEditor, newPage, steady, type Page } from './helpers/song';

let page: Page;

beforeEach(async () => {
  page = await newPage();
});

/** Three tracks, each with one clip that plays on. */
const song = () => newEditor(page, steady(120), { beats: 1, tracks: 3, clipSeconds: 20 });
const sounding = (track: number) =>
  heard(page, track).filter(({ stop }) => stop > page.raw.currentTime);

describe('an Undo that changes which tracks are there, during a play', () => {
  it('a removed track joins where the others are, and they play on', async () => {
    const { arrangement, engine } = await song();
    const [first] = arrangement.getTracks();
    engine.play(0);
    page.advance(1);
    arrangement.removeTrack(first.id);
    page.advance(1);
    expect(sounding(0)).toHaveLength(0);
    const before = page.raw.sources.length;

    arrangement.undo();

    const now = page.raw.currentTime;
    expect(page.raw.sources).toHaveLength(before + 1);
    const [back] = sounding(0);
    const [other] = sounding(1);
    expect(back.when).toBeGreaterThan(now + 0.015);
    expect(back.when - back.offset).toBeCloseTo(other.when - other.offset, 6);
    page.advance(1);
    for (const track of [0, 1, 2]) expect(sounding(track)).toHaveLength(1);
    engine.dispose();
  });

  it('an added track goes, and the others play on', async () => {
    const { arrangement, engine } = await song();
    engine.play(0);
    page.advance(1);
    const [{ clips }] = arrangement.getTracks();
    const copy = clips.map((clip) => ({ ...clip, id: 'copy' }));
    arrangement.addTrack(createTrack({ name: 'D', kind: 'audio', clips: copy }), {
      undoable: true,
    });
    page.advance(1);
    expect(sounding(0)).toHaveLength(2);
    const before = page.raw.sources.length;
    arrangement.undo();
    page.advance(1);
    expect(page.raw.sources).toHaveLength(before);
    for (const track of [0, 1, 2]) expect(sounding(track)).toHaveLength(1);
    engine.dispose();
  });

  it('stopped: nothing sounds, and the next play has every track', async () => {
    const { arrangement, engine } = await song();
    arrangement.removeTrack(arrangement.getTracks()[0].id);
    arrangement.undo();
    expect(page.raw.sources).toHaveLength(0);
    engine.play(0);
    page.advance(1);
    for (const track of [0, 1, 2]) expect(sounding(track)).toHaveLength(1);
    engine.dispose();
  });
});
