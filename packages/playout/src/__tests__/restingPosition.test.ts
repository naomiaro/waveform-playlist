import './helpers/realTone';
import { expect, it } from 'vitest';
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { heard, newEditor, newPage, steady } from './helpers/song';

/**
 * The engine and this adapter together (#1296): the Transport is the page's,
 * so where it is says nothing about an editor that does not play, and it is not
 * that editor's to stop or move. Real Tone.js.
 */
it('an editor at rest neither reads nor changes the play of another', async () => {
  const page = await newPage();
  const playing = await newEditor(page, steady(120));
  const resting = await newEditor(page, steady(120), { beats: 0 });
  playing.engine.play(0);
  page.advance(2);
  expect(playing.engine.getCurrentTime()).toBeCloseTo(2, 9);
  expect(resting.engine.getCurrentTime()).toBe(0);
  resting.engine.seek(7);
  expect(resting.adapter.getCurrentTime()).toBe(7);
  resting.engine.pause();
  resting.engine.stop();
  resting.engine.setLoopRegion(1, 2);
  resting.engine.setLoopEnabled(true);
  page.advance(2);
  expect(playing.engine.getCurrentTime()).toBeCloseTo(4, 9);
  expect(heard(page).map(({ beat }) => beat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  resting.engine.dispose();
  page.advance(1);
  expect(playing.engine.getCurrentTime()).toBeCloseTo(5, 9);
  playing.engine.pause();
  expect(page.transport.state).toBe('paused');
});

it('a new engine on the adapter of the last one is at 0, and another editor plays on', async () => {
  const page = await newPage();
  const playing = await newEditor(page, steady(120));
  const { adapter, engine } = await newEditor(page, steady(120));
  playing.engine.play(0);
  page.advance(2);
  engine.dispose({ keepAdapter: true });
  const next = new EditorEngine({ adapter, arrangement: createArrangement() });
  expect(next.getCurrentTime()).toBe(0);
  page.advance(1);
  expect(playing.engine.getCurrentTime()).toBeCloseTo(3, 9);
});
