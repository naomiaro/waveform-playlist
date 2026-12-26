/**
 * A pause or a play that is not the playout's own: a media key, or the page on
 * the element. `isPlaying` follows it, and is right when `play` and `pause`
 * reach a listener, so a listener needs no more to tell one from the late
 * event of a call of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaElementPlayout } from '../src/MediaElementPlayout';
import { FakeAudio } from '../../../scripts/testing/fake-audio.mjs';

const audio = () => FakeAudio.last;

function setup(options: { audioContext?: AudioContext; fadeIn?: { duration: number } } = {}) {
  const playout = new MediaElementPlayout();
  let heard: string[] = [];
  for (const name of ['play', 'pause', 'ended'] as const) {
    playout.on(name, () => heard.push(name + ':' + playout.isPlaying));
  }
  playout.addTrack({ source: 'a.mp3', ...options });
  const events = async () => {
    await vi.advanceTimersByTimeAsync(1 + FakeAudio.lag * 1000);
    const told = heard;
    heard = [];
    return told;
  };
  return { playout, events };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeAudio.isRefusing = false;
  FakeAudio.lag = 0;
  FakeAudio.rounded = (time) => time;
  FakeAudio.seekingDelay = 0;
  FakeAudio.isRunning = true;
  vi.stubGlobal('Audio', FakeAudio);
});
afterEach(() => {
  FakeAudio.isRunning = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a pause or a play made on the element', () => {
  it('is followed by isPlaying, before a listener hears it', async () => {
    const { playout, events } = setup();
    playout.play(undefined, 3);
    expect(await events()).toEqual(['play:true']);
    audio().pause();
    expect(await events()).toEqual(['pause:false']);
    void audio().play();
    expect(await events()).toEqual(['play:true']);
    playout.stop();
    expect(await events()).toEqual(['pause:false']);
    // With no play of the playout before it.
    void audio().play();
    expect(await events()).toEqual(['play:true']);
    audio().pause();
    expect(await events()).toEqual(['pause:false']);
  });

  it('the late events of its own calls change nothing', async () => {
    const { playout, events } = setup();
    playout.play();
    playout.pause();
    expect(await events()).toEqual(['play:false', 'pause:false']);
    playout.play();
    playout.pause();
    playout.play();
    expect(await events()).toEqual(['play:true', 'pause:true', 'play:true']);
  });

  it('the end pauses the element, and is an end', async () => {
    const { playout, events } = setup();
    playout.play();
    await events();
    audio().end();
    expect(await events()).toEqual(['pause:true', 'ended:false']);
  });

  it('new audio is not playing, whatever was done to the old', async () => {
    const { playout, events } = setup();
    playout.play();
    playout.setSource({ source: 'b.mp3' });
    await events();
    expect(playout.isPlaying).toBe(false);
  });

  it('a start that waits for the AudioContext is not paused by an older pause', async () => {
    let resumed = () => {};
    const audioContext = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createMediaElementSource: () => ({ connect() {}, disconnect() {} }),
      createGain: () => ({ gain: gainParam(), connect() {}, disconnect() {} }),
      resume: () => new Promise<void>((resolve) => (resumed = resolve)),
    };
    const { playout, events } = setup({ audioContext: audioContext as unknown as AudioContext });
    playout.play();
    await events();
    playout.pause();
    audioContext.state = 'suspended';
    playout.play(undefined, 5);
    expect(await events()).toEqual(['pause:true']);
    resumed();
    expect(await events()).toEqual(['play:true']);
  });

  describe('while the AudioContext is suspended', () => {
    function suspended() {
      let answer: { resolve: () => void; reject: (error: unknown) => void } | null = null;
      const audioContext = {
        state: 'suspended',
        currentTime: 0,
        destination: {},
        createMediaElementSource: () => ({ connect() {}, disconnect() {} }),
        createGain: () => ({ gain: gainParam(), connect() {}, disconnect() {} }),
        resume: () =>
          new Promise<void>((resolve, reject) => {
            answer = {
              resolve: () => {
                audioContext.state = 'running';
                resolve();
              },
              reject,
            };
          }),
      };
      const test = setup({ audioContext: audioContext as unknown as AudioContext });
      return { ...test, answer: () => answer, context: audioContext };
    }

    it('a play waits where it is until the context runs, as one of its own', async () => {
      const { playout, events, answer } = suspended();
      audio().currentTime = 5;
      void audio().play();
      // It does not run on unheard; the late event of that wait is no pause.
      expect(await events()).toEqual(['play:true', 'pause:true']);
      expect([playout.isPlaying, audio().paused]).toEqual([true, true]);
      answer()!.resolve();
      expect(await events()).toEqual(['play:true']);
      expect(audio().paused).toBe(false);
      expect(audio().currentTime).toBeCloseTo(5, 2);
      audio().pause();
      expect(await events()).toEqual(['pause:false']);
    });

    it('a play while the context runs is not started again, which would be heard', async () => {
      const { events, answer, context } = suspended();
      context.state = 'running';
      void audio().play();
      expect(await events()).toEqual(['play:true']);
      expect([audio().paused, answer()]).toEqual([false, null]);
    });

    it('a play the context refuses is refused', async () => {
      const { playout, events, answer } = suspended();
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const rejected = vi.fn();
      playout.on('playrejected', rejected);
      void audio().play();
      await events();
      const refusal = new Error('no');
      answer()!.reject(refusal);
      await events();
      expect(rejected.mock.calls).toEqual([[refusal]]);
      expect([playout.isPlaying, audio().paused]).toEqual([false, true]);
    });

    it('a load of the page ends the wait', async () => {
      const { playout, events, answer } = suspended();
      playout.play(undefined, 5);
      await events();
      audio().load();
      await events();
      expect([playout.isPlaying, playout.getCurrentTime()]).toEqual([false, 0]);
      answer()!.resolve();
      await events();
      expect([playout.isPlaying, audio().paused]).toEqual([false, true]);
    });

    it.each([true, false])(
      'another src ends the wait of a play with nothing loaded (the first audio: %s)',
      async (isFirst) => {
        const { playout, events, answer } = suspended();
        // The first audio is still loading, or the page has loaded other.
        if (isFirst) audio().readyState = 0;
        else audio().load();
        playout.play(undefined, 3);
        audio().src = 'page.mp3';
        audio().playbackRate = 1.5;
        await events();
        expect([playout.isPlaying, playout.playbackRate]).toEqual([false, 1.5]);
        answer()!.resolve();
        await events();
        expect([playout.isPlaying, audio().paused]).toEqual([false, true]);
      }
    );

    it('the same audio loaded again during that wait is played from there', async () => {
      const { playout, events, answer } = suspended();
      audio().load();
      playout.play(undefined, 3);
      audio().load();
      await events();
      expect(playout.isPlaying).toBe(true);
      answer()!.resolve();
      await events();
      expect([playout.isPlaying, audio().paused]).toEqual([true, false]);
      expect(audio().currentTime).toBeCloseTo(3, 1);
    });

    it('the default speed is the page’s, and a speed is no load', async () => {
      const { playout, events, answer } = suspended();
      audio().readyState = 0;
      playout.play(undefined, 3);
      expect(audio().defaultPlaybackRate).toBe(1);
      audio().defaultPlaybackRate = 1.5;
      audio().playbackRate = 1.5;
      await events();
      answer()!.resolve();
      await events();
      expect([playout.isPlaying, playout.playbackRate]).toEqual([true, 1.5]);
      expect(audio().defaultPlaybackRate).toBe(1.5);
    });

    it('a seek of a running play asks for the context again, and does not start the element', async () => {
      const { playout, events, answer, context } = suspended();
      context.state = 'running';
      playout.play(undefined, 3);
      await events();
      context.state = 'suspended';
      const start = vi.spyOn(audio(), 'play');
      playout.seekTo(8);
      expect(answer()).not.toBeNull();
      expect([playout.isPlaying, audio().paused, audio().currentTime]).toEqual([true, false, 8]);
      answer()!.resolve();
      await events();
      expect([playout.isPlaying, audio().paused]).toEqual([true, false]);
      expect(start).not.toHaveBeenCalled();
    });

    it('a seek of a running play that the context refuses ends it, once', async () => {
      const { playout, events, answer, context } = suspended();
      context.state = 'running';
      playout.play(undefined, 3);
      await events();
      context.state = 'suspended';
      const rejected = vi.fn();
      playout.on('playrejected', rejected);
      playout.seekTo(8);
      const first = answer()!;
      playout.seekTo(9);
      first.reject(new Error('no'));
      answer()!.reject(new Error('no'));
      await events();
      expect(rejected).toHaveBeenCalledTimes(1);
      expect([playout.isPlaying, audio().paused, playout.getCurrentTime()]).toEqual([
        false,
        true,
        9,
      ]);
    });

    it('a refusal finds the element where its clock has run to', async () => {
      const { playout, events, answer, context } = suspended();
      context.state = 'running';
      playout.play(undefined, 3);
      await events();
      context.state = 'suspended';
      playout.seekTo(8);
      // Unheard, as in Firefox and WebKit.
      await vi.advanceTimersByTimeAsync(1_000);
      answer()!.reject(new Error('no'));
      await events();
      expect(playout.getCurrentTime()).toBeCloseTo(9, 1);
      expect(playout.getCurrentTime()).toBe(audio().currentTime);
    });

    it('a seek of a play that waits asks again, as another press; it starts once', async () => {
      const { playout, events, answer } = suspended();
      playout.play(undefined, 3);
      const first = answer()!;
      playout.seekTo(8);
      expect(answer()).not.toBe(first);
      const start = vi.spyOn(audio(), 'play');
      // The first may stay pending: there was no user gesture.
      answer()!.resolve();
      await events();
      expect(audio().paused).toBe(false);
      expect(audio().currentTime).toBeCloseTo(8, 1);
      first.resolve();
      await events();
      expect(start).toHaveBeenCalledTimes(1);
    });

    it.each(['at rest', 'paused by the page', 'stopped in the wait'])(
      'a seek of an element that is silent asks for nothing: %s',
      async (how) => {
        const { playout, events, answer, context } = suspended();
        if (how !== 'stopped in the wait') context.state = 'running';
        if (how !== 'at rest') playout.play(undefined, 3);
        if (how === 'stopped in the wait') playout.stop();
        await events();
        context.state = 'suspended';
        const before = answer();
        if (how === 'paused by the page') audio().pause();
        playout.seekTo(8);
        expect(answer()).toBe(before);
      }
    );

    it.each([false, true])(
      'the page’s own play of audio it set before the first had loaded is another play (waited first: %s)',
      async (isWaiting) => {
        const { playout, events, context, answer } = suspended();
        if (!isWaiting) context.state = 'running';
        audio().readyState = 0;
        playout.play(undefined, 3, 1);
        answer()?.resolve();
        await events();
        const isPlaying: boolean[] = [];
        audio().addEventListener('emptied', () => isPlaying.push(playout.isPlaying));
        const from: number[] = [];
        playout.on('play', () => from.push(playout.getCurrentTime()));
        audio().currentTime = 0;
        audio().src = 'page.mp3';
        void audio().play();
        await events();
        // Ended first, at the load, and with its end.
        expect([isPlaying, from]).toEqual([[false], [0]]);
        await vi.advanceTimersByTimeAsync(6_000);
        expect(playout.isPlaying).toBe(true);
      }
    );

    it.each([
      ['load()', false],
      ['load()', true],
      ['another src', false],
      ['another src', true],
    ])(
      '%s, a play and a speed of the page in one task: it plays on (waits: %s)',
      async (how, isWaiting) => {
        const { playout, events, context } = suspended();
        if (!isWaiting) context.state = 'running';
        const isPlaying: boolean[] = [];
        audio().addEventListener('emptied', () => isPlaying.push(playout.isPlaying));
        if (how === 'load()') audio().load();
        else audio().src = 'page.mp3';
        playout.play(undefined, 3, 1);
        audio().playbackRate = 2;
        await events();
        expect([isPlaying, playout.isPlaying, playout.playbackRate]).toEqual([[true], true, 2]);
        // With its end.
        await vi.advanceTimersByTimeAsync(1_000);
        expect(playout.isPlaying).toBe(isWaiting);
      }
    );

    it('a running play is ended by a later load, also when the page sets the speed after it', async () => {
      for (const rate of [1, 2]) {
        const { playout, events, context } = suspended();
        context.state = 'running';
        audio().load();
        playout.play(undefined, 3);
        audio().src = 'page.mp3';
        audio().playbackRate = rate;
        await events();
        expect([playout.isPlaying, audio().paused]).toEqual([false, true]);
      }
    });

    it('a speed set by the playout in the wait is no load', async () => {
      const { playout, events } = suspended();
      audio().load();
      playout.play(undefined, 3);
      playout.setPlaybackRate(2);
      await events();
      expect([playout.isPlaying, playout.playbackRate]).toEqual([true, 2]);
    });

    it('a play made past the end of the paused one waits without that end', async () => {
      const { playout, events, answer, context } = suspended();
      context.state = 'running';
      playout.play(undefined, 1, 2);
      await events();
      playout.pause();
      await events();
      playout.seekTo(9);
      context.state = 'suspended';
      void audio().play();
      await events();
      answer()!.resolve();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(playout.isPlaying).toBe(true);
    });

    it('a pause of the playout ends the wait', async () => {
      const { playout, events, answer } = suspended();
      void audio().play();
      await events();
      playout.pause();
      answer()!.resolve();
      await events();
      expect([playout.isPlaying, audio().paused]).toEqual([false, true]);
    });
  });

  describe('where a play from outside starts', () => {
    const startOf = (playout: MediaElementPlayout) => {
      const starts: number[] = [];
      playout.on('play', () => starts.push(playout.getCurrentTime()));
      return starts;
    };
    beforeEach(() => {
      FakeAudio.lag = 0.0623;
      FakeAudio.rounded = (time) => time - 2e-6;
    });

    it('is where the pause left it, though the clock has run since', async () => {
      const { playout, events } = setup();
      const starts = startOf(playout);
      playout.play(undefined, 2);
      await events();
      audio().currentTime = 2.6459;
      await events();
      const paused = playout.getCurrentTime();
      playout.pause();
      await events();
      starts.length = 0;
      void audio().play();
      await events();
      expect(starts).toEqual([paused]);
      // Then the clock's.
      audio().currentTime = 4;
      expect(playout.getCurrentTime()).toBeCloseTo(4, 5);
      audio().pause();
      const outside = audio().currentTime;
      await events();
      expect(playout.getCurrentTime()).toBe(outside);
      void audio().play();
      await events();
      expect(starts[1]).toBe(outside);
    });

    it('is the time asked for, not what the element made of it', async () => {
      const { playout, events } = setup();
      const starts = startOf(playout);
      playout.seekTo(1.2345);
      expect(playout.getCurrentTime()).toBe(1.2345);
      await events();
      void audio().play();
      // Read before `play` arrives: the clock, which is not kept.
      await events();
      playout.stop();
      await events();
      void audio().play();
      await events();
      expect(starts).toEqual([1.2345, 0]);
    });

    it('is the time a play was asked for, when it was paused at once', async () => {
      FakeAudio.lag = 0;
      const { playout, events } = setup();
      const starts = startOf(playout);
      playout.play(undefined, 2.5);
      playout.pause();
      await events();
      starts.length = 0;
      void audio().play();
      await events();
      expect(starts).toEqual([2.5]);
    });

    it('is 0 of new audio', async () => {
      const { playout, events } = setup();
      const starts = startOf(playout);
      playout.seekTo(5);
      await events();
      playout.setSource({ source: 'b.mp3' });
      void audio().play();
      await events();
      expect(starts).toEqual([0]);
    });

    it.each([0, 5])('is where the page has moved it (seeking %s ms late)', async (delay) => {
      FakeAudio.seekingDelay = delay;
      const { playout, events } = setup();
      const starts = startOf(playout);
      playout.seekTo(3);
      await vi.advanceTimersByTimeAsync(20);
      audio().currentTime = 7;
      void audio().play();
      await events();
      expect(starts[0]).toBeCloseTo(7, 5);
    });
  });

  it('a second play during the wait does not run on unheard, and asks again', async () => {
    let resumes: (() => void)[] = [];
    const audioContext = {
      state: 'suspended',
      currentTime: 0,
      destination: {},
      createMediaElementSource: () => ({ connect() {}, disconnect() {} }),
      createGain: () => ({ gain: gainParam(), connect() {}, disconnect() {} }),
      resume: () => new Promise<void>((resolve) => (resumes = [...resumes, resolve])),
    };
    const { playout, events } = setup({ audioContext: audioContext as unknown as AudioContext });
    FakeAudio.lag = 0.0623;
    playout.play(undefined, 5);
    await events();
    void audio().play();
    await events();
    await events();
    expect([playout.isPlaying, audio().paused, resumes.length]).toEqual([true, true, 2]);
    audioContext.state = 'running';
    FakeAudio.lag = 0;
    for (const resolve of resumes) resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect([playout.isPlaying, audio().paused]).toEqual([true, false]);
    expect(audio().currentTime).toBe(5);
  });

  it('new audio has no end of the old', async () => {
    const { playout, events } = setup();
    playout.play(undefined, 1, 3);
    await events();
    playout.setSource({ source: 'b.mp3' });
    await events();
    void audio().play();
    await vi.advanceTimersByTimeAsync(60_000);
    expect([playout.isPlaying, audio().paused]).toEqual([true, false]);
  });

  it.each([4, 9])('a bounded play to 4 moved to %s while paused plays on', async (to) => {
    const { playout, events } = setup();
    playout.play(undefined, 1, 3);
    await events();
    playout.pause();
    playout.seekTo(to);
    await events();
    void audio().play();
    await vi.advanceTimersByTimeAsync(60_000);
    expect([playout.isPlaying, audio().paused]).toEqual([true, false]);
  });

  it('a seek before the length is known is kept', () => {
    const { playout } = setup();
    audio().duration = NaN;
    playout.seekTo(12);
    expect(audio().currentTime).toBe(12);
  });

  it('a bounded play played on from outside keeps its end', async () => {
    const { playout, events } = setup();
    const complete = vi.fn();
    playout.setOnPlaybackComplete(complete);
    playout.play(undefined, 2, 4);
    await events();
    audio().currentTime = 3;
    audio().pause();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(complete).not.toHaveBeenCalled();
    void audio().play();
    await vi.advanceTimersByTimeAsync(2_900);
    expect(complete).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(complete).toHaveBeenCalledTimes(1);
    expect([playout.isPlaying, audio().paused]).toEqual([false, true]);
  });

  it.each(['a stop', 'the end'])('after %s the old end is gone', async (how) => {
    const { playout, events } = setup();
    if (how === 'the end') audio().duration = 3;
    playout.play(undefined, 0, 4);
    await events();
    if (how === 'a stop') playout.stop();
    else audio().end();
    await events();
    if (how === 'the end') expect(playout.getCurrentTime()).toBe(3);
    audio().duration = 120;
    audio().currentTime = 0;
    void audio().play();
    await vi.advanceTimersByTimeAsync(600_000);
    expect([playout.isPlaying, audio().paused]).toEqual([true, false]);
  });

  it('a bounded play that waits for data still plays to its end', async () => {
    const { playout } = setup();
    const complete = vi.fn();
    playout.setOnPlaybackComplete(complete);
    playout.play(undefined, 1, 2);
    await vi.advanceTimersByTimeAsync(500);
    audio().stall(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([playout.isPlaying, complete.mock.calls.length]).toEqual([true, 0]);
    audio().stall(false);
    await vi.advanceTimersByTimeAsync(3_100);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(playout.getCurrentTime()).toBeCloseTo(3, 1);
  });

  it('a pause from outside rests where it was made, though nobody read the time', async () => {
    const { playout, events } = setup();
    playout.play(undefined, 2);
    await events();
    await vi.advanceTimersByTimeAsync(600);
    audio().pause();
    const at = audio().currentTime;
    await events();
    expect(at).toBeCloseTo(2.6, 1);
    expect(playout.getCurrentTime()).toBe(at);
  });

  it('a play that reached its end leaves none', async () => {
    const { playout, events } = setup();
    playout.play(undefined, 1, 1);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(playout.isPlaying).toBe(false);
    playout.seekTo(1);
    await events();
    void audio().play();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(playout.isPlaying).toBe(true);
  });

  it('seekTo() is held to the length', () => {
    const { playout } = setup();
    playout.seekTo(500);
    expect(playout.getCurrentTime()).toBe(120);
  });

  it('a pause rests where the audio is, though nobody has read the time', async () => {
    const { playout } = setup();
    playout.play(undefined, 1);
    await vi.advanceTimersByTimeAsync(2_000);
    playout.pause();
    expect(playout.getCurrentTime()).toBeCloseTo(3, 2);
  });

  it('a pause rests at the time a reader was just told', async () => {
    const { playout, events } = setup();
    playout.play(undefined, 2);
    await events();
    await vi.advanceTimersByTimeAsync(100);
    const told = playout.getCurrentTime();
    audio()._time += 0.0004; // WebKit's clock runs on within a task
    playout.pause();
    expect(playout.getCurrentTime()).toBe(told);
  });

  it('a refused play leaves no end behind', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { playout, events } = setup();
    FakeAudio.isRefusing = true;
    playout.play(undefined, 1, 2);
    await events();
    expect([playout.isPlaying, playout.getCurrentTime()]).toEqual([false, 1]);
    FakeAudio.isRefusing = false;
    void audio().play();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(playout.isPlaying).toBe(true);
  });

  it.each([
    ['load()', () => audio().load()],
    ['another src', () => void (audio().src = 'page.mp3')],
  ])('%s of the page leaves no end of a paused play', async (_name, act) => {
    const { playout, events } = setup();
    playout.play(undefined, 1, 2);
    await events();
    playout.pause();
    await events();
    act();
    await events();
    expect([playout.isPlaying, playout.getCurrentTime()]).toEqual([false, 0]);
    void audio().play();
    await vi.advanceTimersByTimeAsync(3_100);
    expect(playout.isPlaying).toBe(true);
  });

  it('an end that the audio reaches first is told once', async () => {
    const { playout } = setup();
    const complete = vi.fn();
    playout.setOnPlaybackComplete(complete);
    playout.play(undefined, 118, 2);
    await vi.advanceTimersByTimeAsync(1_990);
    // Over, with its events on their way.
    Object.assign(audio(), { paused: true, ended: true });
    await vi.advanceTimersByTimeAsync(50);
    expect(complete).not.toHaveBeenCalled();
    audio().emit('pause');
    audio().emit('ended');
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['without an end', 1, Infinity],
    ['backwards', -1, 5],
  ])('a play %s has no timer after the other', (_name, rate, duration) => {
    const { playout } = setup();
    playout.setPlaybackRate(rate);
    const timers = vi.spyOn(globalThis, 'setTimeout');
    playout.play(undefined, 50, duration);
    vi.advanceTimersByTime(50);
    const made = timers.mock.calls.length;
    vi.advanceTimersByTime(5_000);
    expect(playout.isPlaying).toBe(true);
    expect(timers.mock.calls.length).toBe(made);
  });

  // The browser sends no `pause` for one, and neither does the playout.
  it('a load of the page ends the play, with no event of a pause', async () => {
    const { playout, events } = setup();
    const heard = vi.fn();
    audio().addEventListener('pause', heard);
    playout.play(undefined, 5);
    await events();
    audio().load();
    expect(await events()).toEqual([]);
    expect([playout.isPlaying, playout.getCurrentTime()]).toEqual([false, 0]);
    expect(heard).not.toHaveBeenCalled();
    // Played again in the same task it is another play, from 0.
    playout.play(undefined, 5, 2);
    await events();
    audio().load();
    void audio().play();
    expect(await events()).toEqual(['play:true']);
    expect(playout.getCurrentTime()).toBeLessThan(0.1);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(playout.isPlaying).toBe(true);
  });

  it('a play of its own in the task of a load of the page keeps its end', async () => {
    const { playout, events } = setup();
    playout.play(undefined, 5);
    await events();
    audio().src = 'page.mp3';
    playout.play(undefined, 1, 2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(playout.isPlaying).toBe(true);
    // That was the load the play was made for: a later one ends it.
    audio().load();
    await events();
    expect(playout.isPlaying).toBe(false);
    playout.play(undefined, 1, 2);
    await vi.advanceTimersByTimeAsync(2_100);
    expect([playout.isPlaying, Math.round(playout.getCurrentTime())]).toEqual([false, 3]);
  });

  it('a play asked for before the first audio has loaded is ended by a later load', async () => {
    const { playout, events } = setup();
    audio().readyState = 0;
    playout.play(undefined, 1, 2);
    audio().readyState = 4;
    audio().emit('loadedmetadata');
    await events();
    audio().load();
    void audio().play();
    await vi.advanceTimersByTimeAsync(5_000);
    // The end went with the play it was of.
    expect(playout.isPlaying).toBe(true);
  });

  it('a second load before the first has loaded ends the play too', async () => {
    const { playout, events } = setup();
    playout.setSource({ source: 'b.mp3' });
    playout.play(undefined, 5, 2);
    audio().load();
    await events();
    // The browser keeps a time given with nothing loaded.
    expect([playout.isPlaying, playout.getCurrentTime()]).toEqual([false, 5]);
    // Also between the event of the first and its metadata, when the page plays on.
    playout.play(undefined, 5);
    playout.setSource({ source: 'c.mp3' });
    playout.play(undefined, 5, 2);
    const again = () => {
      audio().load();
      void audio().play();
    };
    audio().addEventListener('emptied', again, { once: true });
    await vi.advanceTimersByTimeAsync(9_000);
    expect(playout.isPlaying).toBe(true);
  });

  it('the speed after two loads in one task is the one the element plays at', async () => {
    const { playout, events } = setup();
    playout.setPlaybackRate(2);
    await events();
    audio().src = 'page.mp3';
    audio().load();
    await events();
    expect([audio().playbackRate, playout.playbackRate]).toEqual([1, 1]);
    // A play made for the load is timed at that speed.
    playout.setPlaybackRate(2);
    await events();
    audio().src = 'other.mp3';
    audio().load();
    playout.play(undefined, 3, 2);
    await vi.advanceTimersByTimeAsync(1_500);
    expect([playout.isPlaying, playout.playbackRate]).toEqual([true, 1]);
    await vi.advanceTimersByTimeAsync(600);
    expect(playout.isPlaying).toBe(false);
  });

  it('the pause of an end that no `timeupdate` told of is that end', async () => {
    const { playout, events } = setup();
    playout.play(undefined, 3);
    await events();
    Object.assign(audio(), { paused: true, ended: true });
    audio().emit('pause');
    expect(await events()).toEqual(['pause:true']);
  });

  it('an element that plays on after a seek at its end is paused as any', async () => {
    const { playout, events } = setup();
    playout.play(undefined, 3);
    await events();
    audio().ended = true;
    audio().emit('timeupdate');
    audio().currentTime = 5;
    await events();
    audio().emit('timeupdate');
    audio().pause();
    expect(await events()).toEqual(['pause:false']);
  });

  it.each(['in a listener of its end', 'before its events'])(
    'a seek at the end of the audio is no pause: %s',
    async (when) => {
      const { playout, events } = setup();
      playout.play(undefined, 3);
      await events();
      if (when === 'before its events') {
        audio().paused = true;
        audio().ended = true;
        playout.seekTo(5);
        audio().emit('pause');
        audio().emit('ended');
      } else {
        const seek = () => void (audio().currentTime = 5);
        audio().addEventListener('timeupdate', seek, { once: true });
        audio().end();
      }
      // It still counts as playing in the `pause`, as at any end.
      expect(await events()).toEqual(['pause:true', 'ended:false']);
      expect(playout.isPlaying).toBe(false);
      // The next play is paused as any.
      playout.play(undefined, 1);
      await events();
      audio().pause();
      expect(await events()).toEqual(['pause:false']);
    }
  );

  it('its timer takes whole milliseconds, so that it is not early', () => {
    const { playout } = setup();
    const timers = vi.spyOn(globalThis, 'setTimeout');
    playout.setPlaybackRate(1.7);
    playout.play(undefined, 1, 2);
    const delays = timers.mock.calls.map(([, delay]) => delay ?? 0);
    expect(delays).toContain(Math.ceil(2000 / 1.7));
  });

  it.each(['seekTo', 'play'] as const)(
    '%s with a time below 0 is at 0, also before the audio has loaded',
    async (how) => {
      const { playout } = setup();
      audio().readyState = 0;
      if (how === 'seekTo') playout.seekTo(-3);
      else {
        playout.play(undefined, -3, 2);
        playout.pause();
      }
      audio().readyState = 4;
      expect(playout.getCurrentTime()).toBe(0);
      expect(audio().currentTime).toBe(0);
    }
  );

  describe('an element of the page', () => {
    it('is followed from where it is, also when it plays already', async () => {
      const element = new FakeAudio('page.mp3');
      element.currentTime = 7;
      await vi.advanceTimersByTimeAsync(10);
      const resting = new MediaElementPlayout();
      resting.addTrack({ source: element as unknown as HTMLAudioElement });
      expect([resting.isPlaying, resting.getCurrentTime()]).toEqual([false, 7]);
      resting.dispose();

      void element.play();
      await vi.advanceTimersByTimeAsync(100);
      const playout = new MediaElementPlayout();
      const added = vi.spyOn(element, 'addEventListener');
      const removed = vi.spyOn(element, 'removeEventListener');
      playout.addTrack({ source: element as unknown as HTMLAudioElement });
      expect(playout.isPlaying).toBe(true);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(playout.getCurrentTime()).toBeCloseTo(8.1, 1);
      // Nothing of a disposed playout follows it any more.
      playout.dispose();
      expect([playout.isPlaying, playout.getCurrentTime()]).toEqual([false, 0]);
      expect(removed.mock.calls.map(([name]) => name).sort()).toEqual(
        added.mock.calls.map(([name]) => name).sort()
      );
    });

    it('refuses other audio by its URL, and plays on to its end', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const playout = new MediaElementPlayout();
      playout.addTrack({ source: new FakeAudio('page.mp3') as unknown as HTMLAudioElement });
      playout.play(undefined, 2, 3);
      await vi.advanceTimersByTimeAsync(1_000);
      playout.setSource({ source: 'b.mp3' });
      expect(warn.mock.calls[0][0]).toMatch(/only supported for tracks that own/);
      expect(playout.isPlaying).toBe(true);
      await vi.advanceTimersByTimeAsync(2_100);
      expect(playout.isPlaying).toBe(false);
      expect(playout.getCurrentTime()).toBeCloseTo(5, 1);
    });
  });

  it('has the fades of the part it plays', async () => {
    const gain = gainParam();
    const audioContext = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createMediaElementSource: () => ({ connect() {}, disconnect() {} }),
      createGain: () => ({ gain, connect() {}, disconnect() {} }),
    } as unknown as AudioContext;
    const { playout, events } = setup({ audioContext, fadeIn: { duration: 10 } });
    playout.play();
    const scheduled = gain.calls;
    expect(scheduled).toBeGreaterThan(0);
    await events();
    // The late event of its own play schedules nothing again.
    expect(gain.calls).toBe(scheduled);
    audio().currentTime = 2;
    audio().pause();
    await events();
    void audio().play();
    await events();
    expect(gain.calls).toBeGreaterThan(scheduled);
    // Nor does that of a play that is paused already.
    playout.pause();
    playout.play();
    playout.pause();
    const own = gain.calls;
    await events();
    expect(gain.calls).toBe(own);
  });

  it('a seek during a play has the fades of where it goes', async () => {
    const gains: ReturnType<typeof gainParam>[] = [];
    const audioContext = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createMediaElementSource: () => ({ connect() {}, disconnect() {} }),
      createGain: () => {
        const gain = gainParam();
        gains.push(gain);
        return { gain, connect() {}, disconnect() {} };
      },
    } as unknown as AudioContext;
    const { playout, events } = setup({ audioContext, fadeIn: { duration: 10 } });
    // Nothing plays: there is none to move.
    playout.seekTo(1);
    const made = gains.length;
    playout.play(undefined, 2);
    await events();
    playout.seekTo(6);
    expect(gains.slice(made)).toHaveLength(1);
    expect(gains[made].calls).toBeGreaterThan(0);
    // The element plays on: it is not started again.
    expect(await events()).toEqual([]);
  });

  it('a load of the page takes the fades off, and a play with it has those of the start', async () => {
    const gains: ReturnType<typeof gainParam>[] = [];
    const audioContext = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createMediaElementSource: () => ({ connect() {}, disconnect() {} }),
      createGain: () => {
        const gain = gainParam();
        gains.push(gain);
        return { gain, connect() {}, disconnect() {} };
      },
    } as unknown as AudioContext;
    const { playout, events } = setup({ audioContext, fadeIn: { duration: 10 } });
    playout.play(undefined, 2);
    await events();
    let made = gains.length;
    audio().load();
    await events();
    expect(gains.slice(made).map((gain) => gain.calls)).toEqual([0]);
    playout.play(undefined, 2);
    await events();
    made = gains.length;
    audio().load();
    void audio().play();
    await events();
    // Not once more by the `play` event.
    expect(gains.slice(made)).toHaveLength(1);
    expect(gains[made].calls).toBeGreaterThan(0);
  });
});

function gainParam() {
  const param = { value: 1, calls: 0, cancelScheduledValues() {} };
  const schedule = () => void param.calls++;
  return Object.assign(param, {
    setValueAtTime: schedule,
    linearRampToValueAtTime: schedule,
    exponentialRampToValueAtTime: schedule,
    setValueCurveAtTime: schedule,
  });
}
