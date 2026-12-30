import { describe, it, expect } from 'vitest';
import { clipEndUnits, clipTimeUnits } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import { ClipCollisionModifier } from '../modifiers/ClipCollisionModifier';
import { moveDeltaSeconds } from '../utils/moveDelta';
import { evenTime } from './helpers/evenTime';

function clip(id: string, start: number, duration: number): AudioClip {
  return { id, start, duration, offset: 0, sourceDuration: 3600, gain: 1 };
}

/** Drags `a` far past `b` and drops it: the modifier's transform, then the drop's delta, then the move. */
function dropped(a: AudioClip, b: AudioClip, rate: number, samplesPerPixel: number): AudioClip[] {
  const track = {
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
    id: 't',
    name: 't',
    kind: 'audio',
    clips: [a, b],
  } satisfies ArrangementTrack;
  const axis = evenTime(samplesPerPixel, rate);
  const arrangement = createArrangement();
  arrangement.setTracks([track]);
  const modifier = new ClipCollisionModifier({} as never, {
    arrangement,
    axis,
  });
  const operation = {
    transform: { x: 1e6, y: 0 },
    source: { data: { clipId: 'a', trackId: 't', trackIndex: 0, clipIndex: 0 } },
  } as unknown as Parameters<ClipCollisionModifier['apply']>[0];
  const { x } = modifier.apply(operation);
  arrangement.moveClip('a', moveDeltaSeconds(x, axis, a.start));
  return arrangement.getTracks()[0].clips as AudioClip[];
}

/** A seeded generator, so a failure can be repeated. */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('a clip dropped against its neighbour touches it (#913)', () => {
  it('at 44100 and 256 samples per pixel, where the constrained transform is a hair under the gap', () => {
    const rate = 44100;
    const a = clip('a', 19214 / rate, 63056 / rate);
    const b = clip('b', (19214 + 63056 + 23236) / rate, 1);
    const [moved, neighbour] = dropped(a, b, rate, 256);
    expect(clipEndUnits(moved)).toBe(clipTimeUnits(neighbour.start));
  });

  it('for random gaps at every zoom, also when the neighbour is not on a sample of the view', () => {
    const random = generator(20261203);
    for (const rate of [44100, 48000]) {
      for (const samplesPerPixel of [80, 256, 333, 1000, 1024, 4096]) {
        for (let i = 0; i < 300; i++) {
          const startSample = Math.floor(random() * 100000);
          const length = 1000 + Math.floor(random() * 100000);
          const gap = 1 + random() * 50000;
          // Every third neighbour starts between two samples of the view.
          const gapSamples = i % 3 === 0 ? gap : Math.floor(gap);
          const a = clip('a', startSample / rate, length / rate);
          const b = clip('b', (startSample + length + gapSamples) / rate, 1);
          const [moved, neighbour] = dropped(a, b, rate, samplesPerPixel);
          expect(clipEndUnits(moved), `${rate} ${samplesPerPixel} #${i}`).toBe(
            clipTimeUnits(neighbour.start)
          );
        }
      }
    }
  });

  it('a whole number of pixels is a whole number of samples of the view', () => {
    expect(moveDeltaSeconds(10, evenTime(1000), 1)).toBe(10000 / 48000);
    expect(moveDeltaSeconds(-3, evenTime(256, 44100), 1)).toBe(-768 / 44100);
  });

  it('a transform a modifier computed from a sample count is that sample, a hair under or over', () => {
    const random = generator(7);
    let under = 0;
    let over = 0;
    for (const samplesPerPixel of [80, 333, 1000, 1024]) {
      for (let i = 0; i < 2000; i++) {
        const samples = Math.floor((random() - 0.5) * 2e6);
        const x = samples / samplesPerPixel;
        if (x * samplesPerPixel < samples) under++;
        if (x * samplesPerPixel > samples) over++;
        expect(moveDeltaSeconds(x, evenTime(samplesPerPixel, 44100), 0)).toBe(samples / 44100);
      }
    }
    expect(under).toBeGreaterThan(0);
    expect(over).toBeGreaterThan(0);
  });

  it('a transform between two samples moves by the whole sample past it, away from where the drag began', () => {
    // 10.3 px at 1 sample per pixel: 11 samples; to the left, -11.
    expect(moveDeltaSeconds(10.3, evenTime(1), 0)).toBe(11 / 48000);
    expect(moveDeltaSeconds(-10.3, evenTime(1), 1)).toBe(-11 / 48000);
  });
});
