import './helpers/realTone';
import { describe, expect, it } from 'vitest';
import { createToneAdapter } from '../TonePlayoutAdapter';
import { newPage } from './helpers/song';

/** Real Tone.js at its own 120 bpm. */
const trackAt = (id: string, start: number) => ({
  id,
  name: id,
  kind: 'audio' as const,
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  clips: [
    {
      id: id + '-clip',
      name: '',
      start,
      duration: 6,
      offset: start,
      sourceDuration: 60,
      gain: 1,
      audioBuffer: { duration: 60, numberOfChannels: 1, sampleRate: 48000 } as AudioBuffer,
    },
  ],
});

it('a track that is added during a play is heard from the position, as with the native transport', async () => {
  const page = await newPage();
  const adapter = createToneAdapter();
  await adapter.init();
  adapter.setTracks([trackAt('there', 0)]);
  adapter.play(3);
  page.advance(0.4);
  const [there] = page.raw.sources;
  const placeOf = ({ when, startedAt, offset }: typeof there) => offset - Math.max(when, startedAt);

  adapter.addTrack!(trackAt('added', 2));
  expect(page.raw.sources).toHaveLength(2);
  expect(placeOf(page.raw.sources[1])).toBeCloseTo(placeOf(there), 9);

  // One that is still to come is left to its event, and plays once.
  adapter.addTrack!(trackAt('later', 4));
  expect(page.raw.sources).toHaveLength(2);
  page.advance(1);
  expect(page.raw.sources).toHaveLength(3);
  expect(placeOf(page.raw.sources[2])).toBeCloseTo(placeOf(there), 9);

  adapter.stop();
  adapter.addTrack!(trackAt('stopped', 0));
  expect(page.raw.sources).toHaveLength(3);
});

describe('a track while the song plays', () => {
  const setUp = async (...tracks: ReturnType<typeof trackAt>[]) => {
    const page = await newPage();
    const adapter = createToneAdapter();
    await adapter.init();
    adapter.setTracks(tracks);
    return { page, adapter, sources: page.raw.sources };
  };
  const emptied = (track: ReturnType<typeof trackAt>) => ({ ...track, clips: [] });

  it.each(['the one it leaves first', 'the one it goes to first'])(
    'the only clip of one is moved to an empty one, told of %s: no gap',
    async (order) => {
      const from = trackAt('from', 2);
      const to = { ...emptied(trackAt('to', 0)), clips: from.clips };
      const { page, adapter, sources } = await setUp(from, emptied(to));
      adapter.play(3);
      page.advance(0.4);
      const updates = [emptied(from), to];
      if (order.includes('goes to')) updates.reverse();
      updates.forEach((track) => {
        adapter.updateTrack!(track.id, track);
        // The audio thread renders on between the two.
        page.raw.currentTime += 256 / 48000;
      });
      expect(sources).toHaveLength(2);
      const [before, after] = sources;
      expect(before.stop).toBeGreaterThan(page.raw.currentTime + 0.009);
      expect(after.when).toBe(before.stop);
      expect(after.offset - after.when).toBeCloseTo(before.offset - before.when, 9);
      // And back, as an undo does.
      page.advance(0.1);
      adapter.updateTrack!('to', emptied(to));
      adapter.updateTrack!('from', from);
      expect(sources).toHaveLength(3);
      expect(sources[2].when).toBe(after.stop);
    }
  );

  it('that is added joins at a time ahead, and once when a wrap is due that is not made yet', async () => {
    const { page, adapter, sources } = await setUp(trackAt('there', 2));
    adapter.setLoop(true, 2.5, 3.5);
    adapter.play(3);
    const wrap = page.raw.currentTime + 0.1 + 0.5;
    page.advance(0.45);
    page.raw.currentTime = wrap - 0.05;
    adapter.addTrack!(trackAt('added', 2));
    // Two passes of each.
    expect(sources).toHaveLength(4);
    const [, , first, second] = sources;
    expect(first.when).toBeGreaterThan(page.raw.currentTime + 0.02);
    expect(first.offset).toBeCloseTo(3.5 + first.when - wrap, 9);
    expect(first.stop).toBeCloseTo(wrap, 9);
    expect(second.when).toBeCloseTo(wrap, 9);
    expect(second.offset).toBeCloseTo(2.5, 9);
  });

  it('that is given anew with all the others sounds once in each pass', async () => {
    const { page, adapter, sources } = await setUp(trackAt('there', 2));
    adapter.setLoop(true, 2.5, 3.5);
    adapter.play(3);
    const wrap = page.raw.currentTime + 0.1 + 0.5;
    page.advance(0.45);
    page.raw.currentTime = wrap - 0.05;
    adapter.setTracks([trackAt('there', 2)]);
    const after = sources.filter(({ when, stop }) => when > wrap - 1e-6 && stop > when);
    expect(after).toHaveLength(1);
  });
});
