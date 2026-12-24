import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAnnotationId,
  createClipFromSeconds,
  createClipFromTicks,
  createClipId,
  createTrack,
  createTrackId,
  audioTrack,
} from '../index';
import type { ClipId, TrackId } from '../index';

const UUID_V7 = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('generated ids', () => {
  it.each([
    ['track_', createTrackId],
    ['clip_', createClipId],
    ['annotation_', createAnnotationId],
  ])('%s and a UUIDv7', (prefix, create) => {
    expect(create()).toMatch(new RegExp(`^${prefix}${UUID_V7}$`));
  });

  it('starts with the time in milliseconds, 48 bits, high byte first', () => {
    vi.useFakeTimers({ now: 0x0123456789ab });
    expect(createTrackId().slice('track_'.length, 'track_'.length + 13)).toBe('01234567-89ab');
  });

  // RFC 9562, appendix A.6: the example of a UUIDv7.
  it('gives the example of RFC 9562', () => {
    vi.useFakeTimers({ now: 0x017f22e279b0 });
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => {
        // rand_a is 0xCC3, rand_b 0x18C4DC0C0C07398F; the version and variant
        // bits are given as ones, so the test sees them replaced.
        bytes.set([0xfc, 0xc3, 0xd8, 0xc4, 0xdc, 0x0c, 0x0c, 0x07, 0x39, 0x8f]);
        return bytes;
      },
    });
    expect(createClipId()).toBe('clip_017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
  });

  it('keeps every other bit of the random bytes', () => {
    vi.useFakeTimers({ now: 0xffffffffffff });
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xff) });
    expect(createClipId()).toBe('clip_ffffffff-ffff-7fff-bfff-ffffffffffff');
  });

  it('are made on a page that is not a secure context (no randomUUID)', () => {
    const { crypto } = globalThis;
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => crypto.getRandomValues(bytes),
    });
    expect(createTrackId()).toMatch(new RegExp(`^track_${UUID_V7}$`));
  });

  it('differ within one millisecond', () => {
    vi.useFakeTimers({ now: 1 });
    const ids = Array.from({ length: 10_000 }, () => createClipId());
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('what the factories give', () => {
  const clip = { start: 0, duration: 1, sourceDuration: 1 };

  it('a track id for a track, a clip id for a clip', () => {
    expect(createTrack({ name: 't' }).id).toMatch(/^track_/);
    expect(createClipFromSeconds(clip).id).toMatch(/^clip_/);
    const track = audioTrack({ src: '/a.mp3' });
    expect(track.id).toMatch(/^track_/);
    expect(track.clips[0].id).toMatch(/^clip_/);
    expect(
      createClipFromTicks({
        startTick: 0,
        duration: 1,
        sourceDuration: 1,
        bpm: 120,
        ppqn: 960,
      }).id
    ).toMatch(/^clip_/);
  });

  it("keeps an app's own ids, in any shape", () => {
    const track = audioTrack({ src: '/a.mp3', id: 'kick', clipId: '1700000000000-abc' });
    expect([track.id, track.clips[0].id]).toEqual(['kick', '1700000000000-abc']);
  });
});

// Checked by `pnpm typecheck`: an unused `@ts-expect-error` is an error.
describe('TrackId and ClipId', () => {
  it('take any string and refuse each other', () => {
    const takesTrack = (id: TrackId): string => id;
    const takesClip = (id: ClipId): string => id;
    const track = audioTrack({ src: '/a.mp3', id: 'kick' });
    const fromApp: string = 'drums';

    expect(takesTrack('kick') + takesTrack(fromApp) + takesTrack(track.id)).toBe('kickdrumskick');
    // @ts-expect-error a clip id is no track id
    takesTrack(track.clips[0].id);
    // @ts-expect-error a track id is no clip id
    takesClip(track.id);
  });
});
