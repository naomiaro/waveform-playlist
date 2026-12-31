import './helpers/realTone';
import { expect, it } from 'vitest';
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
