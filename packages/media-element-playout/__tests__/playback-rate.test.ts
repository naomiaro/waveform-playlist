import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MediaElementTrack } from '../src/MediaElementTrack';
import { MediaElementPlayout } from '../src/MediaElementPlayout';

/**
 * Minimal MockAudioElement harness — same pattern as player-mode.test.ts.
 * Registered as globalThis.Audio so `new Audio(url)` returns a mock,
 * exercising the owns-element string-source construction path.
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
  play = () => {
    this.paused = false;
    return Promise.resolve();
  };
  pause = () => {
    this.paused = true;
  };
  load = () => {
    this.playbackRate = 1;
  };

  constructor(src = '') {
    super();
    this.src = src;
  }
}

beforeEach(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = MockAudioElement;
});

afterEach(() => {
  delete (globalThis as unknown as { Audio?: unknown }).Audio;
});

/**
 * An element that takes the rates Chromium takes (measured: 0, and 0.0625 to
 * 16) and throws as Chromium does for the rest: NotSupportedError for a
 * number it cannot play, TypeError for one that is not finite.
 */
class ChromiumRateElement extends MockAudioElement {
  constructor(src = '') {
    super(src);
    // The base class's `playbackRate` field is an own property: replace it
    // with an accessor that refuses as Chromium does.
    let rate = 1;
    Object.defineProperty(this, 'playbackRate', {
      get: () => rate,
      set: (given: unknown) => {
        // WebIDL's `double`: the value is converted to a number first.
        const next = Number(given);
        if (!Number.isFinite(next)) throw new TypeError('not finite');
        if (next !== 0 && (next < 0.0625 || next > 16)) {
          throw new DOMException('unsupported', 'NotSupportedError');
        }
        rate = next;
      },
    });
  }
}

function withChromiumElement() {
  (globalThis as unknown as { Audio: unknown }).Audio = ChromiumRateElement;
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

const warnings = () => warn.mock.calls.map((call) => String(call[0]));

describe('the audio element decides which rates play', () => {
  it.each([0, 0.0625, 0.1, 4, 8, 16])('plays at %s when the element takes it', (rate) => {
    withChromiumElement();
    const track = new MediaElementTrack({ source: 'test.mp3' });
    track.setPlaybackRate(rate);
    expect(track.playbackRate).toBe(rate);
    expect(warnings()).toHaveLength(0);
  });

  it.each([-1, 0.01, 20, Number.NaN, Infinity])(
    'keeps the rate it plays at when the element refuses %s, with a warning naming it',
    (rate) => {
      withChromiumElement();
      const track = new MediaElementTrack({ source: 'test.mp3' });
      track.setPlaybackRate(2);
      track.setPlaybackRate(rate);
      expect(track.playbackRate).toBe(2);
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0]).toContain(`playbackRate ${String(rate)}`);
      expect(warnings()[0]).toContain('stays at 2');
    }
  );

  it('starts at 1, with a warning, when the element refuses the rate it is built with', () => {
    withChromiumElement();
    const track = new MediaElementTrack({ source: 'test.mp3', playbackRate: 32 });
    expect(track.playbackRate).toBe(1);
    expect(warnings()[0]).toContain('playbackRate 32');
  });

  it("keeps a page's element at its own rate when the element refuses the rate it is built with", () => {
    const element = new ChromiumRateElement('page.mp3');
    element.playbackRate = 1.5;
    const track = new MediaElementTrack({
      source: element as unknown as HTMLAudioElement,
      playbackRate: 32,
    });
    expect(track.playbackRate).toBe(1.5);
    expect(warnings()[0]).toContain('stays at 1.5');
  });

  it('keeps the number the element reads back, not the value it was given', () => {
    withChromiumElement();
    const track = new MediaElementTrack({ source: 'test.mp3' });
    track.setPlaybackRate('1.5' as unknown as number);
    expect(track.playbackRate).toBe(1.5);
  });

  it('keeps a rate the element took across a source swap', () => {
    withChromiumElement();
    const track = new MediaElementTrack({ source: 'test.mp3', playbackRate: 8 });
    track.load('other.mp3');
    expect(track.playbackRate).toBe(8);
  });
});

describe('MediaElementPlayout passes the rate to its track and reports what plays', () => {
  it('reports the rate the element took, and keeps it when the element refuses one', () => {
    withChromiumElement();
    const playout = new MediaElementPlayout({ playbackRate: 3 });
    playout.addTrack({ source: 'test.mp3' });
    expect(playout.playbackRate).toBe(3);
    playout.setPlaybackRate(12);
    expect(playout.playbackRate).toBe(12);
    playout.setPlaybackRate(-2);
    expect(playout.playbackRate).toBe(12);
  });

  it('reports 1 when the element refuses the rate it was built with', () => {
    withChromiumElement();
    const playout = new MediaElementPlayout({ playbackRate: 50 });
    playout.addTrack({ source: 'test.mp3' });
    expect(playout.playbackRate).toBe(1);
  });

  it('keeps a rate set before its track for the track, and ignores one that is not finite', () => {
    withChromiumElement();
    const playout = new MediaElementPlayout();
    playout.setPlaybackRate(6);
    playout.setPlaybackRate(Number.NaN);
    expect(playout.playbackRate).toBe(6);
    playout.addTrack({ source: 'test.mp3' });
    expect(playout.playbackRate).toBe(6);
  });

  it('keeps 0 and negative rates set before its track for the track to take or refuse', () => {
    withChromiumElement();
    const playout = new MediaElementPlayout();
    playout.setPlaybackRate(-1);
    expect(playout.playbackRate).toBe(-1);
    playout.setPlaybackRate(0);
    expect(playout.playbackRate).toBe(0);
    playout.addTrack({ source: 'test.mp3' });
    expect(playout.playbackRate).toBe(0);
  });

  it('schedules no stop for a bounded play at a rate of 0, where time does not advance', () => {
    vi.useFakeTimers();
    try {
      withChromiumElement();
      const playout = new MediaElementPlayout();
      playout.addTrack({ source: 'test.mp3' });
      playout.setPlaybackRate(0);
      const done = vi.fn();
      playout.setOnPlaybackComplete(done);
      playout.play(undefined, 0, 2);
      vi.advanceTimersByTime(60_000);
      expect(done).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('a bounded play (play with a duration) and its stop', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    function boundedSetup() {
      const playout = new MediaElementPlayout();
      const track = playout.addTrack({ source: 'test.mp3' });
      const done = vi.fn();
      playout.setOnPlaybackComplete(done);
      const element = track.element as unknown as MockAudioElement;
      return { playout, done, element, track };
    }

    it('a stop ends it: a later play is not stopped by its timer', () => {
      const { playout, done } = boundedSetup();
      playout.play(undefined, 0, 2);
      playout.stop();
      playout.play(undefined, 0);
      vi.advanceTimersByTime(5_000);
      expect(done).not.toHaveBeenCalled();
      expect(playout.isPlaying).toBe(true);
    });

    it('a pause ends it: a resume plays on without its stop', () => {
      const { playout, done } = boundedSetup();
      playout.play(undefined, 0, 2);
      vi.advanceTimersByTime(1_000);
      playout.pause();
      playout.resume();
      vi.advanceTimersByTime(5_000);
      expect(done).not.toHaveBeenCalled();
    });

    it('a play without a duration replaces a bounded one: nothing stops it', () => {
      const { playout, done } = boundedSetup();
      playout.play(undefined, 0, 2);
      playout.play(undefined, 0);
      vi.advanceTimersByTime(5_000);
      expect(done).not.toHaveBeenCalled();
      expect(playout.isPlaying).toBe(true);
    });

    it('a newer bounded play replaces the stop of the one before', () => {
      const { playout, done } = boundedSetup();
      playout.play(undefined, 0, 2);
      playout.play(undefined, 0, 4);
      vi.advanceTimersByTime(3_000);
      expect(done).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1_100);
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('a rate changed during it moves the stop to the same media position', () => {
      const { playout, done, element } = boundedSetup();
      playout.play(undefined, 1, 4); // stops at media 5
      vi.advanceTimersByTime(1_000);
      element.currentTime = 2;
      playout.setPlaybackRate(2); // 3 media seconds left: 1.5 s
      vi.advanceTimersByTime(1_400);
      expect(done).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('a start waiting for the AudioContext: the stop is timed from when the media plays', async () => {
      let resume!: () => void;
      const audioContext = {
        state: 'suspended',
        currentTime: 0,
        destination: {},
        resume: () =>
          new Promise<void>((r) => {
            resume = r;
          }),
        createMediaElementSource: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
        createGain: () => ({
          gain: {
            value: 1,
            cancelScheduledValues: vi.fn(),
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        }),
      };
      const playout = new MediaElementPlayout();
      const track = playout.addTrack({
        source: 'test.mp3',
        audioContext: audioContext as unknown as AudioContext,
      });
      const done = vi.fn();
      playout.setOnPlaybackComplete(done);
      const element = track.element as unknown as MockAudioElement;
      element.currentTime = 30; // where an earlier play left it
      playout.play(undefined, 5, 2);
      playout.setPlaybackRate(2);
      vi.advanceTimersByTime(10_000); // the resume waits (no user gesture yet)
      expect(done).not.toHaveBeenCalled();
      resume();
      await Promise.resolve();
      await Promise.resolve();
      expect(element.currentTime).toBe(5);
      element.dispatchEvent(new Event('play'));
      vi.advanceTimersByTime(900);
      expect(done).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(done).toHaveBeenCalledTimes(1);
    });

    function suspendedSetup() {
      let resume!: () => void;
      const audioContext = {
        state: 'suspended',
        currentTime: 0,
        destination: {},
        resume: () =>
          new Promise<void>((r) => {
            resume = r;
          }),
        createMediaElementSource: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
        createGain: () => ({
          gain: {
            value: 1,
            cancelScheduledValues: vi.fn(),
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        }),
      };
      const playout = new MediaElementPlayout();
      const track = playout.addTrack({
        source: 'test.mp3',
        audioContext: audioContext as unknown as AudioContext,
      });
      const done = vi.fn();
      playout.setOnPlaybackComplete(done);
      const element = track.element as unknown as MockAudioElement;
      const resumed = async () => {
        resume();
        await Promise.resolve();
        await Promise.resolve();
      };
      return { playout, done, element, resumed };
    }

    it('a start that waits while the element still plays an earlier play is timed from the start', async () => {
      const { playout, done, element, resumed } = suspendedSetup();
      element.paused = false; // an earlier play goes on
      element.currentTime = 30;
      playout.play(undefined, 5, 2);
      vi.advanceTimersByTime(10_000);
      expect(done).not.toHaveBeenCalled();
      await resumed();
      expect(element.currentTime).toBe(5);
      vi.advanceTimersByTime(1_900);
      expect(done).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('before a waiting start runs, an old play event and a rate change leave the stop alone', async () => {
      const { playout, done, element, resumed } = suspendedSetup();
      playout.play(undefined, 0, 1); // a first bounded play runs its start
      await resumed();
      playout.play(undefined, 5, 2); // the next one waits, the element still playing
      element.currentTime = 30;
      element.dispatchEvent(new Event('play')); // queued by the first play
      element.dispatchEvent(new Event('seeked')); // likewise
      playout.setPlaybackRate(2);
      vi.advanceTimersByTime(10_000);
      expect(done).not.toHaveBeenCalled();
      await resumed();
      vi.advanceTimersByTime(900); // 2 media seconds at rate 2
      expect(done).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('the pause event of a pause() that a play() followed keeps the new stop', () => {
      const { playout, done, element } = boundedSetup();
      playout.play(undefined, 0, 4);
      playout.pause();
      playout.play(undefined, 0, 2);
      element.dispatchEvent(new Event('pause')); // queued by the pause(); the element plays
      vi.advanceTimersByTime(2_100);
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('a rate changed after a waiting start has run moves the stop', async () => {
      const { playout, done, element, resumed } = suspendedSetup();
      playout.play(undefined, 0, 4);
      await resumed();
      element.dispatchEvent(new Event('play'));
      vi.advanceTimersByTime(1_000);
      element.currentTime = 1;
      playout.setPlaybackRate(2); // 3 media seconds left: 1.5 s
      vi.advanceTimersByTime(1_400);
      expect(done).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('a pause the page makes stops the timer; its play times it from where the media is', () => {
      const { playout, done, element } = boundedSetup();
      playout.play(undefined, 0, 4);
      vi.advanceTimersByTime(1_000);
      element.currentTime = 1;
      element.paused = true;
      element.dispatchEvent(new Event('pause'));
      vi.advanceTimersByTime(10_000);
      expect(done).not.toHaveBeenCalled();
      playout.setPlaybackRate(2); // while the page holds it paused
      playout.setPlaybackRate(1);
      element.dispatchEvent(new Event('seeked')); // the page seeks it, still paused
      vi.advanceTimersByTime(10_000);
      expect(done).not.toHaveBeenCalled();
      element.paused = false;
      element.dispatchEvent(new Event('play'));
      vi.advanceTimersByTime(2_900);
      expect(done).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(done).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['back to its start', 5, 1_900, 2_100],
      ['past its end', 20, 0, 50],
    ])('a seek %s during it times the stop from the new position', (_name, to, before, after) => {
      const { playout, done, element } = boundedSetup();
      playout.play(undefined, 5, 2); // stops at media 7
      vi.advanceTimersByTime(500);
      playout.seekTo(to);
      element.currentTime = to;
      element.dispatchEvent(new Event('seeked'));
      if (before > 0) {
        vi.advanceTimersByTime(before);
        expect(done).not.toHaveBeenCalled();
      }
      vi.advanceTimersByTime(after - before);
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('a play without a duration is not stopped by its play event', () => {
      const { playout, done, element } = boundedSetup();
      playout.play(undefined, 0);
      element.dispatchEvent(new Event('play'));
      vi.advanceTimersByTime(5_000);
      expect(done).not.toHaveBeenCalled();
      expect(playout.isPlaying).toBe(true);
    });

    it('a rate the page sets on the element during it moves the stop too', () => {
      const { playout, done, element } = boundedSetup();
      playout.play(undefined, 0, 2);
      element.playbackRate = 0.5;
      element.dispatchEvent(new Event('ratechange'));
      expect(playout.playbackRate).toBe(0.5);
      vi.advanceTimersByTime(3_900);
      expect(done).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(done).toHaveBeenCalledTimes(1);
    });

    it.each(['replaced', 'removed'])('a track %s during it ends it', (how) => {
      const { playout, done, track } = boundedSetup();
      playout.play(undefined, 0, 2);
      if (how === 'replaced') {
        playout.addTrack({ source: 'other.mp3' });
      } else {
        playout.removeTrack(track.id);
      }
      expect(playout.isPlaying).toBe(false);
      vi.advanceTimersByTime(5_000);
      expect(done).not.toHaveBeenCalled();
    });

    it("a rate set on a replaced track's element no longer reaches the playout", () => {
      const { playout, element } = boundedSetup();
      playout.addTrack({ source: 'other.mp3' });
      element.playbackRate = 0.5;
      element.dispatchEvent(new Event('ratechange'));
      expect(playout.playbackRate).toBe(1);
    });

    it('at a rate of 0 during it there is no stop; back at 1 it stops at its end', () => {
      const { playout, done, element } = boundedSetup();
      playout.play(undefined, 0, 4);
      vi.advanceTimersByTime(1_000);
      element.currentTime = 1;
      playout.setPlaybackRate(0);
      vi.advanceTimersByTime(60_000);
      expect(done).not.toHaveBeenCalled();
      playout.setPlaybackRate(1); // 3 media seconds left
      vi.advanceTimersByTime(2_900);
      expect(done).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(done).toHaveBeenCalledTimes(1);
    });
  });
});
