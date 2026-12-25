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
    await vi.advanceTimersByTimeAsync(1);
    const told = heard;
    heard = [];
    return told;
  };
  return { playout, events };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeAudio.isRefusing = false;
  vi.stubGlobal('Audio', FakeAudio);
});
afterEach(() => {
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
      expect([audio().paused, audio().currentTime]).toEqual([false, 5]);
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
    playout.play(undefined, 0, how === 'the end' ? 500 : 4);
    await events();
    if (how === 'a stop') playout.stop();
    else audio().end();
    await events();
    audio().currentTime = 0;
    void audio().play();
    await vi.advanceTimersByTimeAsync(600_000);
    expect([playout.isPlaying, audio().paused]).toEqual([true, false]);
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
