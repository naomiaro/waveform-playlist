import { afterEach, describe, expect, it, vi } from 'vitest';
import { MediaElementTrack } from '../src/MediaElementTrack';

class FakeAudio extends EventTarget {
  preload = '';
  volume = 1;
  playbackRate = 1;
  preservesPitch = true;
  pause = () => {};
  load = () => {};
}

describe('the id of a track', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('two tracks made in the same millisecond get different ids (#1313)', () => {
    vi.stubGlobal('Audio', FakeAudio);
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    const first = new MediaElementTrack({ source: 'a.mp3' });
    const second = new MediaElementTrack({ source: 'b.mp3' });
    expect(first.id).toMatch(/^track_[0-9a-f-]{36}$/);
    expect(second.id).not.toBe(first.id);
  });

  it('an id the app gives is kept', () => {
    vi.stubGlobal('Audio', FakeAudio);
    expect(new MediaElementTrack({ id: 'intro', source: 'a.mp3' }).id).toBe('intro');
  });
});
