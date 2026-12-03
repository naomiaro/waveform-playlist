import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MediaElementTrack } from '../src/MediaElementTrack';

/**
 * The track's fades are core's clip envelope (`scheduleLiveClipFades`) for a
 * clip that is the whole media: gain 1, as long as the media, started
 * `offset` seconds in. These read what reaches the fade gain's param.
 */
class MockAudioElement extends EventTarget {
  preload = '';
  playbackRate = 1;
  volume = 1;
  muted = false;
  paused = true;
  ended = false;
  currentTime = 0;
  duration = NaN;
  preservesPitch = true;
  src: string;
  error: MediaError | null = null;
  play = () => Promise.resolve();
  pause = () => {};
  load = () => {};

  constructor(src = '') {
    super();
    this.src = src;
  }
}

function mockGain() {
  return {
    gain: {
      value: 1,
      cancelScheduledValues: vi.fn(),
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setValueCurveAtTime: vi.fn(),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

function setup(options: {
  duration: number;
  fadeIn?: { duration: number; type?: 'linear' | 'sCurve' | 'logarithmic' | 'exponential' };
  fadeOut?: { duration: number; type?: 'linear' | 'sCurve' | 'logarithmic' | 'exponential' };
}) {
  const fadeGain = mockGain();
  const gains = [fadeGain, mockGain()];
  const audioContext = {
    state: 'running',
    currentTime: 100,
    destination: {},
    createMediaElementSource: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
    createGain: () => gains.shift(),
  };
  const track = new MediaElementTrack({
    source: 'test.mp3',
    audioContext: audioContext as unknown as AudioContext,
    fadeIn: options.fadeIn,
    fadeOut: options.fadeOut,
  });
  const element = (track as unknown as { audioElement: MockAudioElement }).audioElement;
  element.duration = options.duration;
  return { track, param: fadeGain.gain, audioContext };
}

beforeEach(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = MockAudioElement;
});

afterEach(() => {
  delete (globalThis as unknown as { Audio?: unknown }).Audio;
});

describe('MediaElementTrack fades', () => {
  it('a play from the start: fade-in now, fade-out against the end of the media', () => {
    const { track, param } = setup({
      duration: 10,
      fadeIn: { duration: 2 },
      fadeOut: { duration: 1 },
    });
    track.play(0);
    expect(param.cancelScheduledValues).toHaveBeenCalledWith(0);
    expect(param.setValueAtTime.mock.calls).toEqual([
      [0, 100],
      [1, 109],
    ]);
    expect(param.linearRampToValueAtTime.mock.calls).toEqual([
      [1, 102],
      [0, 110],
    ]);
  });

  it('a play from inside an sCurve fade-in continues the same curve', () => {
    const { track, param } = setup({ duration: 10, fadeIn: { duration: 2, type: 'sCurve' } });
    track.play(0.5);
    const [values, time, duration] = param.setValueCurveAtTime.mock.calls[0];
    expect([time, duration]).toEqual([100, 1.5]);
    expect(values[0]).toBeCloseTo(0.1464, 3);
    expect(values[values.length - 1]).toBeCloseTo(1, 6);
  });

  it('a play from inside an exponential fade-in continues the same ramp', () => {
    const { track, param } = setup({ duration: 10, fadeIn: { duration: 2, type: 'exponential' } });
    track.play(1);
    // Half-way along a ramp from the floor (0.001) to 1.
    expect(param.setValueAtTime.mock.calls[0][0]).toBeCloseTo(Math.sqrt(0.001), 9);
    expect(param.exponentialRampToValueAtTime.mock.calls).toEqual([[1, 101]]);
  });

  it('a play from inside the fade-out continues it', () => {
    const { track, param } = setup({ duration: 10, fadeOut: { duration: 2 } });
    track.play(9.5);
    expect(param.setValueAtTime.mock.calls).toEqual([[0.25, 100]]);
    expect(param.linearRampToValueAtTime.mock.calls).toEqual([[0, 100.5]]);
  });

  it('fades that together are longer than the media are shortened, and do not overlap', () => {
    const { track, param } = setup({
      duration: 4,
      fadeIn: { duration: 6, type: 'sCurve' },
      fadeOut: { duration: 2, type: 'logarithmic' },
    });
    track.play(0);
    expect(param.setValueCurveAtTime.mock.calls.map(([, time, length]) => [time, length])).toEqual([
      [100, 3],
      [103, 1],
    ]);
  });

  it.each([
    ['not known yet', NaN],
    ['a stream', Infinity],
  ])('media whose length is %s: the fade-in plays, there is no fade-out', (_name, duration) => {
    const { track, param } = setup({
      duration,
      fadeIn: { duration: 2 },
      fadeOut: { duration: 1 },
    });
    track.play(0);
    expect(param.setValueAtTime.mock.calls).toEqual([[0, 100]]);
    expect(param.linearRampToValueAtTime.mock.calls).toEqual([[1, 102]]);
  });

  // The browser plays media that is at its end from the start again, so
  // the envelope is that of a play from the start.
  it.each([10, 10.5])(
    'a play from %s s of 10 s media: the envelope of a play from the start',
    (offset) => {
      const { track, param } = setup({
        duration: 10,
        fadeIn: { duration: 2 },
        fadeOut: { duration: 1 },
      });
      track.play(offset);
      expect(param.setValueAtTime.mock.calls).toEqual([
        [0, 100],
        [1, 109],
      ]);
      expect(param.linearRampToValueAtTime.mock.calls).toEqual([
        [1, 102],
        [0, 110],
      ]);
    }
  );

  it('no fades: the gain is held at 1', () => {
    const { track, param } = setup({ duration: 10 });
    track.play(3);
    expect(param.setValueAtTime.mock.calls).toEqual([[1, 100]]);
    expect(param.linearRampToValueAtTime).not.toHaveBeenCalled();
  });

  it('a fade the browser refuses does not stop the play', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { track, param } = setup({ duration: 10, fadeIn: { duration: 2, type: 'sCurve' } });
    param.setValueCurveAtTime.mockImplementation(() => {
      throw new DOMException('overlaps', 'NotSupportedError');
    });
    const element = (track as unknown as { audioElement: MockAudioElement }).audioElement;
    const play = vi.spyOn(element, 'play');
    expect(() => track.play(0)).not.toThrow();
    expect(play).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/could not schedule the fades/);
    warn.mockRestore();
  });
});
