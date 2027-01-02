import type { FakeAudioNode, FakeContext } from './helpers/realTone';
import './helpers/realTone';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SoundFontCache } from '../SoundFontCache';
import { TonePlayout } from '../TonePlayout';
import { newPage } from './helpers/song';

/** A fader, a mute or a solo is heard when it is moved, and once, as on the native transport. */

const BLOCK = 128 / 48000;

const track = (id: string) => ({
  id,
  name: id,
  gain: 1,
  muted: false,
  soloed: false,
  stereoPan: 0,
  startTime: 0,
  endTime: 1,
});

const kinds: [string, (playout: TonePlayout, id: string) => unknown][] = [
  ['audio', (playout, id) => playout.addTrack({ clips: [], track: track(id) })],
  ['MIDI', (playout, id) => playout.addMidiTrack({ clips: [], track: track(id) })],
  [
    'SoundFont',
    (playout, id) =>
      playout.addSoundFontTrack({
        clips: [],
        track: track(id),
        soundFontCache: { isLoaded: true } as SoundFontCache,
      }),
  ],
];

/** The gains from `node` to the output at `time`, those of all ways added up. */
function levelAt(node: unknown, time: number): number {
  const { outputs, context, gain } = node as FakeAudioNode & {
    gain?: { valueAt(time: number): number };
  };
  if (node === context.destination) return 1;
  const own = gain?.valueAt(time) ?? 1;
  return [...outputs].reduce<number>((sum, next) => sum + own * levelAt(next, time), 0);
}

describe.each(kinds)('a track of the kind %s', (_, add) => {
  let raw: FakeContext;
  let playout: TonePlayout;
  /** How loud the track is at `time`, against an untouched one. */
  let heardAt: (time: number) => number;

  beforeEach(async () => {
    ({ raw } = await newPage());
    playout = new TonePlayout();
    const built = add(playout, 'a') as { inputGain: { input: FakeAudioNode } };
    add(playout, 'b');
    const full = levelAt(built.inputGain.input, raw.currentTime);
    expect(full).toBeGreaterThan(0);
    heardAt = (time) => levelAt(built.inputGain.input, time) / full;
  });

  it.each<[string, (on: boolean) => void]>([
    ['a mute', (on) => playout.setMute('a', on)],
    ['the solo of another', (on) => playout.setSolo('b', on)],
    ['the fader at 0', (on) => playout.getTrack('a')!.setVolume(on ? 0 : 1)],
    ['the master fader at 0', (on) => playout.setMasterGain(on ? 0 : 1)],
  ])('%s for 50 ms: one silence, from when it is set to when it is lifted', (_name, set) => {
    const from = raw.currentTime;
    set(true);
    raw.currentTime += 0.05;
    const to = raw.currentTime;
    set(false);
    for (let time = from; time < to + 0.4; time += BLOCK) {
      // A fader at 0 is at -80 dB (core's `gainToDb`).
      expect(heardAt(time)).toBeCloseTo(time < to ? 0 : 1, 3);
    }
  });

  it('set down and unmuted in one step is never louder than it was set to', () => {
    playout.setMute('a', true);
    raw.currentTime += 1;
    const from = raw.currentTime;
    playout.getTrack('a')!.setVolume(0.25);
    playout.setMute('a', false);
    for (let time = from; time < from + 0.4; time += BLOCK) {
      expect(heardAt(time)).toBeCloseTo(0.25, 6);
    }
  });

  it('the last of several values in one moment holds', () => {
    [0.2, 0.9, 0.5].forEach((gain) => playout.getTrack('a')!.setVolume(gain));
    expect(heardAt(raw.currentTime)).toBeCloseTo(0.5, 6);
    expect(heardAt(raw.currentTime + 1)).toBeCloseTo(0.5, 6);
  });
});

it('a fade the app has on the master fader ends when that is moved', async () => {
  const { raw } = await newPage();
  let output: unknown;
  const playout = new TonePlayout({
    effects: (masterGainNode, destination) => {
      masterGainNode.connect(destination);
      masterGainNode.volume.setValueAtTime(-60, raw.currentTime + 1);
      output = (masterGainNode.input as unknown as { input: unknown }).input;
    },
  });
  playout.setMasterGain(0.5);
  expect(levelAt(output, raw.currentTime + 2)).toBeCloseTo(0.5, 6);
});
