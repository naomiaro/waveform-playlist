import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DEFAULT_FADE_TYPE } from '@waveform-playlist/core';
import { MediaElementTrack } from '../src/MediaElementTrack';

/**
 * The track's fades are core's clip envelope (`scheduleLiveClipFades`) for a
 * clip that is the whole media: gain 1, as long as the media, started
 * `offset` seconds in. These read what reaches the fade gain's param.
 */
class MockAudioElement extends EventTarget {
  ownerDocument = { createElementNS: () => new MockAudioElement() };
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
    // Later ones take the place of the fade gain: their calls are read with its.
    createGain: () => gains.shift() ?? { ...mockGain(), gain: fadeGain.gain },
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
      fadeIn: { duration: 2, type: 'linear' },
      fadeOut: { duration: 1, type: 'linear' },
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
    const { track, param } = setup({ duration: 10, fadeOut: { duration: 2, type: 'linear' } });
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
      fadeIn: { duration: 2, type: 'linear' },
      fadeOut: { duration: 1, type: 'linear' },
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
        fadeIn: { duration: 2, type: 'linear' },
        fadeOut: { duration: 1, type: 'linear' },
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

  it('an untyped fade plays the default curve (DEFAULT_FADE_TYPE), also from a play inside it', () => {
    const calls = (type?: typeof DEFAULT_FADE_TYPE) => {
      const { track, param } = setup({ duration: 10, fadeIn: { duration: 2, type } });
      track.play(0.5);
      return param.setValueCurveAtTime.mock.calls;
    };
    const untyped = calls();
    expect(untyped.length).toBe(1);
    expect(untyped).toEqual(calls(DEFAULT_FADE_TYPE));
  });

  it('no fades: the gain is held at 1', () => {
    const { track, param } = setup({ duration: 10 });
    track.play(3);
    expect(param.setValueAtTime.mock.calls).toEqual([[1, 100]]);
    expect(param.linearRampToValueAtTime).not.toHaveBeenCalled();
  });

  it('a fade whose type is not a fade curve type is not played, with a warning (#489)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { track, param } = setup({
      duration: 10,
      fadeIn: { duration: 2, type: 'bogus' as never },
    });
    track.setFadeOut({ duration: 1, type: 'scurve' as never });
    track.play(3);
    expect(param.setValueAtTime.mock.calls).toEqual([[1, 100]]);
    expect(param.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
      '[waveform-playlist] media element track "Track": fadeIn.type must be one of linear, logarithmic, sCurve, exponential, got the string "bogus" — the fade is not played',
      '[waveform-playlist] media element track "Track": fadeOut.type must be one of linear, logarithmic, sCurve, exponential, got the string "scurve" — the fade is not played',
    ]);
    // A valid type, or none, is kept.
    track.setFadeOut({ duration: 1, type: 'sCurve' });
    track.setFadeIn({ duration: 2 });
    warn.mockClear();
    track.play(0);
    expect(warn).not.toHaveBeenCalled();
    expect(param.setValueCurveAtTime).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a fade whose duration is not a finite number of 0 or more is not played, with a warning (#489)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { track, param } = setup({
      duration: 10,
      fadeIn: { duration: Number.NaN, type: 'linear' },
    });
    track.setFadeOut({ duration: -1 });
    track.setFadeOut({ duration: '2' as never });
    track.play(3);
    expect(param.setValueAtTime.mock.calls).toEqual([[1, 100]]);
    expect(param.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
      '[waveform-playlist] media element track "Track": fadeIn.duration must be a finite number >= 0, got NaN — the fade is not played',
      '[waveform-playlist] media element track "Track": fadeOut.duration must be a finite number >= 0, got -1 — the fade is not played',
      '[waveform-playlist] media element track "Track": fadeOut.duration must be a finite number >= 0, got the string "2" — the fade is not played',
    ]);
    // A length of 0 is no fade, not a refusal; none given is no fade.
    warn.mockClear();
    track.setFadeIn({ duration: 0 });
    track.setFadeOut(undefined);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  describe('at a playback rate other than 1 (a fade is media seconds)', () => {
    function setupAtRate(rate: number, options: Parameters<typeof setup>[0]) {
      const result = setup(options);
      result.track.setPlaybackRate(rate);
      return result;
    }

    function clearCalls(param: ReturnType<typeof mockGain>['gain']) {
      for (const fn of Object.values(param)) {
        if (typeof fn === 'function' && 'mockClear' in fn) fn.mockClear();
      }
    }

    function moveMediaTo(track: MediaElementTrack, time: number) {
      (track as unknown as { audioElement: MockAudioElement }).audioElement.currentTime = time;
    }

    it('at rate 2 both fades take half as long and the fade-out ends with the media', () => {
      const { track, param } = setupAtRate(2, {
        duration: 10,
        fadeIn: { duration: 2, type: 'linear' },
        fadeOut: { duration: 2, type: 'linear' },
      });
      track.play(0);
      expect(param.setValueAtTime.mock.calls).toEqual([
        [0, 100],
        [1, 104],
      ]);
      expect(param.linearRampToValueAtTime.mock.calls).toEqual([
        [1, 101],
        [0, 105],
      ]);
    });

    it('at rate 0.5 both fades take twice as long and the fade-out ends with the media', () => {
      const { track, param } = setupAtRate(0.5, {
        duration: 10,
        fadeIn: { duration: 2, type: 'linear' },
        fadeOut: { duration: 2, type: 'linear' },
      });
      track.play(0);
      expect(param.setValueAtTime.mock.calls).toEqual([
        [0, 100],
        [1, 116],
      ]);
      expect(param.linearRampToValueAtTime.mock.calls).toEqual([
        [1, 104],
        [0, 120],
      ]);
    });

    it('a play from part-way in counts what is left at the rate', () => {
      const { track, param } = setupAtRate(2, {
        duration: 10,
        fadeOut: { duration: 2, type: 'linear' },
      });
      track.play(4);
      expect(param.setValueAtTime.mock.calls).toEqual([
        [1, 100],
        [1, 102],
      ]);
      expect(param.linearRampToValueAtTime.mock.calls).toEqual([[0, 103]]);
    });

    it('a rate changed during playback schedules the fades again from where the media is', () => {
      const { track, param, audioContext } = setup({
        duration: 10,
        fadeOut: { duration: 2, type: 'linear' },
      });
      track.play(0);
      clearCalls(param);
      audioContext.currentTime = 103;
      moveMediaTo(track, 3);
      track.setPlaybackRate(2);
      expect(param.cancelScheduledValues).toHaveBeenCalledWith(0);
      expect(param.setValueAtTime.mock.calls).toEqual([
        [1, 103],
        [1, 105.5],
      ]);
      expect(param.linearRampToValueAtTime.mock.calls).toEqual([[0, 106.5]]);
    });

    it('a rate changed while paused schedules nothing; the next play uses it', () => {
      const { track, param } = setup({ duration: 10, fadeOut: { duration: 2, type: 'linear' } });
      track.play(0);
      track.pause();
      clearCalls(param);
      track.setPlaybackRate(2);
      expect(param.setValueAtTime).not.toHaveBeenCalled();
      expect(param.linearRampToValueAtTime).not.toHaveBeenCalled();
      track.play(0);
      expect(param.linearRampToValueAtTime.mock.calls).toEqual([[0, 105]]);
    });

    it('a rate changed after the media ended schedules nothing', () => {
      const { track, param } = setup({ duration: 10, fadeOut: { duration: 2, type: 'linear' } });
      track.play(0);
      const element = (track as unknown as { audioElement: MockAudioElement }).audioElement;
      element.dispatchEvent(new Event('ended'));
      clearCalls(param);
      track.setPlaybackRate(2);
      expect(param.setValueAtTime).not.toHaveBeenCalled();
    });

    it('a rate changed to the one already playing schedules nothing', () => {
      const { track, param } = setup({ duration: 10, fadeOut: { duration: 2, type: 'linear' } });
      track.play(0);
      clearCalls(param);
      track.setPlaybackRate(1);
      expect(param.cancelScheduledValues).not.toHaveBeenCalled();
    });

    it('at rate 0 the media does not move: the gain holds the envelope at its position', () => {
      const { track, param, audioContext } = setupAtRate(0, {
        duration: 10,
        fadeIn: { duration: 2, type: 'linear' },
        fadeOut: { duration: 2, type: 'linear' },
      });
      track.play(1);
      expect(param.setValueAtTime.mock.calls).toEqual([[0.5, 100]]);
      expect(param.linearRampToValueAtTime).not.toHaveBeenCalled();

      // Back to rate 1: the fade-in goes on from where it stood.
      clearCalls(param);
      audioContext.currentTime = 105;
      moveMediaTo(track, 1);
      track.setPlaybackRate(1);
      expect(param.setValueAtTime.mock.calls).toEqual([
        [0.5, 105],
        [1, 112],
      ]);
      expect(param.linearRampToValueAtTime.mock.calls).toEqual([
        [1, 106],
        [0, 114],
      ]);
    });

    it('a rate the page sets on the element during playback is followed (ratechange)', () => {
      const { track, param, audioContext } = setup({
        duration: 10,
        fadeOut: { duration: 2, type: 'linear' },
      });
      track.play(0);
      clearCalls(param);
      audioContext.currentTime = 103;
      moveMediaTo(track, 3);
      const element = (track as unknown as { audioElement: MockAudioElement }).audioElement;
      element.playbackRate = 2;
      element.dispatchEvent(new Event('ratechange'));
      expect(track.playbackRate).toBe(2);
      expect(param.linearRampToValueAtTime.mock.calls).toEqual([[0, 106.5]]);
    });

    it('after dispose a rate the page sets on the element reaches nothing', () => {
      const { track, param } = setup({ duration: 10, fadeOut: { duration: 2, type: 'linear' } });
      track.play(0);
      track.dispose();
      clearCalls(param);
      const element = (track as unknown as { audioElement: MockAudioElement }).audioElement;
      element.playbackRate = 2;
      element.dispatchEvent(new Event('ratechange'));
      expect(track.playbackRate).toBe(1);
      expect(param.setValueAtTime).not.toHaveBeenCalled();
    });

    it('a pause the page makes on the element stops the envelope; a rate change then schedules nothing', () => {
      const { track, param } = setup({ duration: 10, fadeOut: { duration: 2, type: 'linear' } });
      track.play(0);
      const element = (track as unknown as { audioElement: MockAudioElement }).audioElement;
      element.paused = true;
      element.dispatchEvent(new Event('pause'));
      expect(param.value).toBe(1);
      clearCalls(param);
      track.setPlaybackRate(2);
      expect(param.setValueAtTime).not.toHaveBeenCalled();
    });

    it('the pause event of a pause() that a play() has already followed keeps the new envelope', () => {
      const { track, param } = setup({ duration: 10, fadeOut: { duration: 2, type: 'linear' } });
      const element = (track as unknown as { audioElement: MockAudioElement }).audioElement;
      track.play(0);
      track.pause();
      track.play(0);
      element.paused = false; // the play() has started the element again
      clearCalls(param);
      element.dispatchEvent(new Event('pause'));
      expect(param.cancelScheduledValues).not.toHaveBeenCalled();
      track.setPlaybackRate(2);
      expect(param.linearRampToValueAtTime).toHaveBeenCalled();
    });

    it('a rate changed to 0 during playback clears the envelope and holds the gain', () => {
      const { track, param, audioContext } = setup({
        duration: 10,
        fadeOut: { duration: 2, type: 'linear' },
      });
      track.play(0);
      clearCalls(param);
      audioContext.currentTime = 109;
      moveMediaTo(track, 9);
      track.setPlaybackRate(0);
      expect(param.cancelScheduledValues).toHaveBeenCalledWith(0);
      expect(param.setValueAtTime.mock.calls).toEqual([[0.5, 109]]);
      expect(param.linearRampToValueAtTime).not.toHaveBeenCalled();
    });

    it('at rate 0 a play from the end holds the start of the fade-in (the browser plays from 0)', () => {
      const { track, param } = setupAtRate(0, {
        duration: 10,
        fadeIn: { duration: 2, type: 'linear' },
        fadeOut: { duration: 2, type: 'linear' },
      });
      track.play(10);
      expect(param.setValueAtTime.mock.calls).toEqual([[0, 100]]);
    });

    it('at rate 0 inside an sCurve fade-out the gain holds the curve at its position', () => {
      const { track, param } = setupAtRate(0, {
        duration: 10,
        fadeOut: { duration: 2, type: 'sCurve' },
      });
      track.play(9);
      expect(param.setValueCurveAtTime).not.toHaveBeenCalled();
      expect(param.setValueAtTime.mock.calls).toHaveLength(1);
      const [value, time] = param.setValueAtTime.mock.calls[0];
      expect(time).toBe(100);
      expect(value).toBeCloseTo(0.5, 2);
    });
  });

  // Firefox: a curve that has begun outlives cancelScheduledValues(), and its
  // param refuses every other value until the end of it.
  it.each<[string, (track: MediaElementTrack) => void]>([
    ['a pause', (track) => track.pause()],
    ['a stop', (track) => track.stop()],
    ['a new speed', (track) => track.setPlaybackRate(2)],
    ['a play from elsewhere', (track) => track.play(1)],
  ])('%s during a value curve that cannot be cancelled', (_name, act) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const made: ReturnType<typeof stuckGain>[] = [];
    function stuckGain() {
      let isInCurve = false;
      const add = () => {
        if (isInCurve) throw new DOMException("Can't add events during a curve event");
      };
      const node = {
        targets: [] as unknown[],
        gain: {
          get value() {
            return isInCurve ? 0.5 : 1;
          },
          set value(_value: number) {
            add();
          },
          cancelScheduledValues: () => {},
          setValueAtTime: add,
          linearRampToValueAtTime: add,
          exponentialRampToValueAtTime: add,
          setValueCurveAtTime: () => {
            add();
            isInCurve = true;
          },
        },
        connect: (to: unknown) => void node.targets.push(to),
        disconnect: () => void (node.targets = []),
      };
      return node;
    }
    let heard: unknown[] = [];
    const track = new MediaElementTrack({
      source: 'test.mp3',
      fadeIn: { duration: 5, type: 'sCurve' },
      audioContext: {
        state: 'running',
        currentTime: 100,
        destination: {},
        createMediaElementSource: () => ({
          connect: (to: unknown) => void (heard = [...heard, to]),
          disconnect: (from: unknown) => void (heard = heard.filter((node) => node !== from)),
        }),
        createGain: () => {
          const node = stuckGain();
          made.push(node);
          return node;
        },
      } as unknown as AudioContext,
    });
    const element = (track as unknown as { audioElement: MockAudioElement }).audioElement;
    element.duration = 20;
    const pause = vi.spyOn(element, 'pause');
    track.play(0);
    element.currentTime = 1;
    act(track);
    expect(warn).not.toHaveBeenCalled();
    if (_name === 'a pause' || _name === 'a stop') expect(pause).toHaveBeenCalled();
    // One way through: the source, the new fade gain, the volume.
    const volume = made[1];
    expect(heard).toEqual([made[made.length - 1]]);
    expect(made.filter((node) => node.targets.includes(volume))).toEqual(heard);
    warn.mockRestore();
  });

  it('a seek during a play has the fades of the place it is held to', () => {
    const { track, param } = setup({ duration: 10, fadeIn: { duration: 2, type: 'linear' } });
    track.play(5);
    param.setValueAtTime.mockClear();
    track.seekTo(-1);
    expect(param.setValueAtTime.mock.calls).toEqual([[0, 100]]);
    expect(param.linearRampToValueAtTime).toHaveBeenLastCalledWith(1, 102);
  });

  it('a play moved while it waits for the context has the fades of its new place', async () => {
    const { track, param, audioContext } = setup({
      duration: 10,
      fadeIn: { duration: 2, type: 'linear' },
    });
    Object.assign(audioContext, { state: 'suspended', resume: () => Promise.resolve() });
    track.play(0);
    track.seekTo(1);
    await Promise.resolve();
    expect(track.currentTime).toBe(1);
    expect(param.setValueAtTime.mock.calls).toEqual([[0.5, 100]]);
  });

  it('a pause with no fade on the gain leaves the audio graph alone', () => {
    const { track } = setup({ duration: 10, fadeIn: { duration: 2 } });
    const renew = vi.spyOn(track as unknown as { _renewFadeGain(): void }, '_renewFadeGain');
    track.play(0);
    track.pause();
    expect(renew).toHaveBeenCalledTimes(1);
    track.pause();
    track.stop();
    expect(renew).toHaveBeenCalledTimes(1);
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
