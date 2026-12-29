import { describe, it, expect } from 'vitest';
import type { ArrangementTrack, AudioClip, LoadingClip } from '@waveform-playlist/core';
import { ClipCollisionModifier } from '../modifiers/ClipCollisionModifier';
import { MUSICAL_TIME } from './helpers/tempo';
import { evenTime } from './helpers/evenTime';

const RATE = 48000;
const SPP = 1000;

const a: AudioClip = {
  id: 'a',
  start: 0,
  duration: 1,
  offset: 0,
  sourceDuration: 10,
  gain: 1,
};

function moved(loading: LoadingClip, dx: number): number {
  const track = {
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
    id: 't',
    name: 't',
    kind: 'audio',
    clips: [a, loading],
  } satisfies ArrangementTrack;
  const modifier = new ClipCollisionModifier({} as never, {
    arrangement: { getTracks: () => [track], musicalTime: MUSICAL_TIME },
    axis: evenTime(SPP, RATE),
  });
  const operation = {
    transform: { x: dx, y: 0 },
    source: { data: { clipId: 'a', trackIndex: 0, clipIndex: 0 } },
  } as unknown as Parameters<ClipCollisionModifier['apply']>[0];
  return modifier.apply(operation).x;
}

describe('the move modifier collides with clips still loading (#859)', () => {
  it('stops at a loading clip of known length, as moveClip does', () => {
    // Loading at 1.5 s: a (0 to 1 s) moves 0.5 s, 24 px.
    expect(moved({ id: 'L', src: 'l.opus', start: 1.5, duration: 1 }, 100)).toBe(24);
  });

  it('stops at the start of a loading clip of unknown length', () => {
    expect(moved({ id: 'U', src: 'u.opus', start: 2 }, 100)).toBe(48);
  });
});
