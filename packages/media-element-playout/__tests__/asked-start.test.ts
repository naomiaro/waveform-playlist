/**
 * A start that waits for its AudioContext asks the browser first, with a
 * `play()` and a `pause()` in one task: without a click the context's
 * `resume()` stays pending for ever and says nothing. The two events of the
 * question are kept from `on('play')` and `on('pause')`, and no others are.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaElementPlayout } from '../src/MediaElementPlayout';
import { FakeAudio } from '../../../scripts/testing/fake-audio.mjs';

const refusal = () => new DOMException('no gesture', 'NotAllowedError');

function setup({ state = 'suspended', isPageElement = false } = {}) {
  const node = () => ({
    connect() {},
    disconnect() {},
    gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {} },
  });
  const waits: (() => void)[] = [];
  const context = {
    state,
    currentTime: 0,
    destination: {},
    createMediaElementSource: node,
    createGain: node,
    // Never rejects: what a browser does without a click.
    resume: vi.fn(() => new Promise<void>((resolve) => waits.push(resolve))),
  };
  const playout = new MediaElementPlayout();
  let heard: string[] = [];
  const errors: unknown[] = [];
  for (const name of ['play', 'pause', 'ended'] as const) {
    playout.on(name, () => heard.push(`${name}:${playout.isPlaying}`));
  }
  playout.on('playrejected', (err) => {
    errors.push(err);
    heard.push(`playrejected:${playout.isPlaying}`);
  });
  playout.addTrack({
    source: isPageElement ? (new FakeAudio() as unknown as HTMLAudioElement) : 'a.mp3',
    audioContext: context as unknown as AudioContext,
  });
  const element = FakeAudio.last;
  /** What the listeners heard since the last call, once all has arrived. */
  const events = async () => {
    await vi.advanceTimersByTimeAsync(20);
    const told = heard;
    heard = [];
    return told;
  };
  /** The context runs, and what waited for it goes on (in this task). */
  const answer = async () => {
    context.state = 'running';
    for (const resolve of waits.splice(0)) resolve();
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { playout, element, context, events, answer, errors };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeAudio.isRefusing = false;
  vi.stubGlobal('Audio', FakeAudio);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  FakeAudio.isRefusing = false;
  FakeAudio.isAnsweringLate = false;
  FakeAudio.isAnsweringTogether = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a start the browser refuses while its AudioContext stays pending', () => {
  it('ends at once, says so once and leaves the place', async () => {
    const { playout, events, errors } = setup();
    FakeAudio.isRefusing = true;
    playout.play(0, 7);
    expect(await events()).toEqual(['playrejected:false']);
    expect((errors[0] as Error).name).toBe('NotAllowedError');
    expect(playout.getCurrentTime()).toBe(7);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it('does not start when the context runs later', async () => {
    const { playout, element, events, answer } = setup();
    FakeAudio.isRefusing = true;
    playout.play();
    await events();
    FakeAudio.isRefusing = false;
    await answer();
    expect(await events()).toEqual([]);
    expect([playout.isPlaying, element.paused]).toEqual([false, true]);
  });

  it('plays at the next press', async () => {
    const { playout, element, events, answer } = setup();
    FakeAudio.isRefusing = true;
    playout.play();
    await events();
    FakeAudio.isRefusing = false;
    playout.play();
    await answer();
    expect(await events()).toEqual(['play:true']);
    expect(element.paused).toBe(false);
  });

  it('says nothing of a play that was paused in the same task', async () => {
    const { playout, events } = setup();
    FakeAudio.isRefusing = true;
    playout.play();
    playout.pause();
    expect(await events()).toEqual([]);
  });

  it('is told of a play the page makes on the element, and pauses it', async () => {
    const { playout, element, events } = setup({ isPageElement: true });
    void element.play();
    FakeAudio.isRefusing = true;
    expect(await events()).toEqual(['play:true', 'playrejected:false', 'pause:false']);
    expect([playout.isPlaying, element.paused]).toEqual([false, true]);
  });

  it.each([
    ['muted', { muted: true }],
    ['at volume 0', { volume: 0 }],
  ])('is found for an element that is %s, which stays so', async (_name, sound) => {
    const { playout, element, events } = setup({ isPageElement: true });
    Object.assign(element, sound);
    const play = element.play.bind(element);
    // Firefox and WebKit let an element with its sound off play.
    element.play = () =>
      element.muted || element.volume === 0 ? play() : Promise.reject(refusal());
    playout.play();
    expect(element).toMatchObject(sound);
    expect(await events()).toEqual(['playrejected:false']);
    expect(element).toMatchObject(sound);
  });

  it('keeps what the page did on the element just before', async () => {
    const { playout, element, events } = setup({ isPageElement: true });
    void element.play();
    element.pause();
    // Firefox: the answer comes after the events that were on their way.
    element.play = () =>
      new Promise((_resolve, reject) => setTimeout(() => reject(refusal()), 5)) as Promise<void>;
    playout.play();
    expect(await events()).toEqual(['play:true', 'pause:true', 'playrejected:false']);
  });
});

describe('a start the browser allows', () => {
  it('waits for the context, with one play to hear', async () => {
    const { playout, element, events, answer } = setup();
    playout.play(0, 3);
    expect(await events()).toEqual([]);
    expect([playout.isPlaying, element.paused, element.currentTime]).toEqual([true, true, 3]);
    await answer();
    expect(await events()).toEqual(['play:true']);
    playout.pause();
    expect(await events()).toEqual(['pause:false']);
  });

  it('is asked for only when the context has to be resumed', async () => {
    const { playout, element, events } = setup({ state: 'running' });
    const play = vi.spyOn(element, 'play');
    playout.play();
    expect(play).toHaveBeenCalledTimes(1);
    expect(await events()).toEqual(['play:true']);
  });

  it('waits where it was asked for at the end of the audio', async () => {
    const { playout, element, events } = setup();
    playout.play(0, element.duration);
    await events();
    expect([playout.getCurrentTime(), element.currentTime]).toEqual([120, 120]);
  });

  it('ends with the error of the start when nothing can be played', async () => {
    const { playout, element, events, answer, errors } = setup();
    const error = new DOMException('no source', 'NotSupportedError');
    element.play = () => Promise.reject(error);
    playout.play();
    expect(await events()).toEqual([]);
    expect(playout.isPlaying).toBe(true);
    await answer();
    expect(await events()).toEqual(['playrejected:false']);
    expect(errors).toEqual([error]);
  });
});

describe('the events of the question are kept, and only those', () => {
  it.each([
    ['loaded', false],
    ['still loading', true],
  ])('when two are answered at once (Chromium), the audio %s', async (_name, isLoading) => {
    FakeAudio.isAnsweringTogether = true;
    const { playout, element, events, answer } = setup({ isPageElement: true });
    if (isLoading) element.load();
    playout.play();
    playout.play();
    expect(await events()).toEqual([]);
    await answer();
    expect(await events()).toEqual(['play:true']);
  });

  it('for a second play() during the wait', async () => {
    const { playout, events, answer } = setup();
    playout.play(0, 1);
    playout.play(0, 2);
    expect(await events()).toEqual([]);
    playout.play(0, 3);
    expect(await events()).toEqual([]);
    await answer();
    expect(await events()).toEqual(['play:true']);
  });

  it('for a pause() in the same task, and the play after it', async () => {
    const { playout, events, answer } = setup();
    playout.play();
    playout.pause();
    expect(await events()).toEqual([]);
    playout.play();
    await answer();
    expect(await events()).toEqual(['play:true']);
  });

  it('for a play that starts before they arrive', async () => {
    const { playout, element, events, answer } = setup();
    playout.play();
    await answer();
    expect(element.paused).toBe(false);
    expect(await events()).toEqual(['play:true']);
    playout.pause();
    expect(await events()).toEqual(['pause:false']);
  });

  it('for a seek during the wait', async () => {
    const { playout, events, answer } = setup();
    playout.play();
    playout.seekTo(9);
    expect(await events()).toEqual([]);
    await answer();
    expect(await events()).toEqual(['play:true']);
    expect(playout.getCurrentTime()).toBe(9);
  });

  it('for a play over one whose context was suspended: its pause is heard', async () => {
    const { playout, context, events, answer } = setup({ state: 'running' });
    playout.play();
    await events();
    context.state = 'suspended';
    playout.play(0, 5);
    expect(await events()).toEqual(['pause:true']);
    await answer();
    expect(await events()).toEqual(['play:true']);
  });

  it('for a play and a pause the page makes on the element during the wait', async () => {
    const { playout, element, events } = setup({ isPageElement: true });
    playout.play();
    void element.play();
    element.pause();
    expect(await events()).toEqual(['play:true', 'pause:true']);
    void element.play();
    expect(await events()).toEqual(['play:true', 'pause:true']);
    expect(playout.isPlaying).toBe(true);
  });

  // A load removes the events that are still to come: the next play is a real one.
  describe.each([
    ['answers at once', false],
    ['answers late (WebKit)', true],
  ])('when a load %s', (_name, isLate) => {
    beforeEach(() => void (FakeAudio.isAnsweringLate = isLate));

    it('after setSource() during the wait', async () => {
      const { playout, events, answer } = setup();
      playout.play();
      playout.setSource({ source: 'b.mp3' });
      expect(await events()).toEqual([]);
      await answer();
      playout.play();
      expect(await events()).toEqual(['play:true']);
      playout.pause();
      expect(await events()).toEqual(['pause:false']);
    });

    it('of the page, with a play straight after it', async () => {
      const { playout, element, events, answer } = setup({ isPageElement: true });
      playout.play();
      await answer();
      element.load();
      void element.play();
      expect(await events()).toEqual(['play:true']);
    });

    it('that has just begun, and the question after it', async () => {
      const { playout, events, answer } = setup();
      playout.play();
      playout.setSource({ source: 'b.mp3' });
      playout.play();
      expect(await events()).toEqual([]);
      await answer();
      expect(await events()).toEqual(['play:true']);
    });

    it('while audio that has not loaded is asked for', async () => {
      const { playout, element, events, answer } = setup({ isPageElement: true });
      element.load();
      playout.play();
      element.load();
      await answer();
      void element.play();
      expect(await events()).toEqual(['play:true']);
    });

    it('made by a listener of the play of the question', async () => {
      const { playout, element, events, answer } = setup({ isPageElement: true });
      element.load();
      element.addEventListener('play', () => element.load(), { once: true });
      playout.play();
      expect(await events()).toEqual([]);
      await answer();
      await events();
      playout.play();
      expect(await events()).toEqual(['play:true']);
      playout.pause();
      expect(await events()).toEqual(['pause:false']);
    });
  });

  it('for dispose() during the wait: nothing is heard, and nothing plays', async () => {
    const { playout, element, events, answer } = setup({ isPageElement: true });
    playout.play();
    playout.dispose();
    await answer();
    expect(await events()).toEqual([]);
    expect(element.paused).toBe(true);
  });
});
