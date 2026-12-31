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

function setup({
  state = 'suspended',
  isPageElement = false,
  element: given = undefined as FakeAudio | undefined,
} = {}) {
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
    source:
      given || isPageElement
        ? ((given ?? new FakeAudio()) as unknown as HTMLAudioElement)
        : 'a.mp3',
    audioContext: context as unknown as AudioContext,
  });
  const element = given ?? FakeAudio.last;
  /** What the listeners heard since the last call, once all has arrived. */
  const events = async () => {
    await vi.advanceTimersByTimeAsync(20);
    const told = heard;
    heard = [];
    return told;
  };
  /** One `resume()` of several is answered: the first. */
  const answerFirst = () => waits.shift()?.();
  /** The context runs, and what waited for it goes on (in this task). */
  const answer = async () => {
    context.state = 'running';
    for (const resolve of waits.splice(0)) resolve();
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { playout, element, context, events, answer, answerFirst, errors };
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
  FakeAudio.isEmptyAtOnce = false;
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

  // The browser may lose what it has still to send until it has found the source.
  describe('of an element that has not found its source', () => {
    it.each([
      ['has none', () => {}, (element: FakeAudio) => (element.src = 'late.mp3')],
      ['has just got one', (element: FakeAudio) => (element.src = 'a.mp3'), () => {}],
    ])('that %s: is found once it loads', async (_name, before, after) => {
      FakeAudio.isRefusing = true;
      const { playout, element, events } = setup({ element: FakeAudio.withoutSource() });
      const play = vi.spyOn(element, 'play');
      before(element);
      playout.play();
      expect(play).not.toHaveBeenCalled();
      after(element);
      expect(await events()).toEqual(['playrejected:false']);
      expect(play).toHaveBeenCalledTimes(1);
      expect(playout.isPlaying).toBe(false);
    });

    it.each([
      ['paused', (o: ReturnType<typeof setup>) => o.playout.pause()],
      ['disposed', (o: ReturnType<typeof setup>) => o.playout.dispose()],
      ['started by the context', (o: ReturnType<typeof setup>) => o.answer()],
    ])('that is %s by then: is not asked', async (_name, meanwhile) => {
      const o = setup({ element: FakeAudio.withoutSource() });
      o.playout.play();
      await meanwhile(o);
      await o.events();
      const play = vi.spyOn(o.element, 'play');
      const pause = vi.spyOn(o.element, 'pause');
      o.element.src = 'late.mp3';
      await o.events();
      expect(play).not.toHaveBeenCalled();
      expect(pause).not.toHaveBeenCalled();
    });

    it('is asked once, for the newest play', async () => {
      FakeAudio.isRefusing = true;
      const { playout, element, events, errors } = setup({ element: FakeAudio.withoutSource() });
      playout.play();
      playout.play();
      element.src = 'late.mp3';
      expect(await events()).toEqual(['playrejected:false']);
      expect(errors).toHaveLength(1);
    });
  });

  it('is not started by the resume() of the play before it', async () => {
    const { playout, element, events, answerFirst } = setup();
    playout.play(0, 1);
    FakeAudio.isRefusing = true;
    playout.play(0, 2);
    // The element would play now: only the answer of the question is still to come.
    FakeAudio.isRefusing = false;
    const play = vi.spyOn(element, 'play');
    answerFirst();
    expect(await events()).toEqual(['playrejected:false']);
    expect(play).not.toHaveBeenCalled();
    expect(element.paused).toBe(true);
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

  // Firefox removes the events of an element with no source when it gets one, and
  // says nothing of it: a pair that was expected would be a real one later.
  it.each([
    ['at once (Firefox)', true],
    ['once its events have come', false],
  ])('for an element with no source, which is empty %s', async (_name, isEmptyAtOnce) => {
    FakeAudio.isEmptyAtOnce = isEmptyAtOnce;
    const { playout, element, events, answer } = setup({ element: FakeAudio.withoutSource() });
    playout.play();
    await Promise.resolve();
    element.src = 'late.mp3';
    expect(await events()).toEqual([]);
    expect(playout.isPlaying).toBe(true);
    await answer();
    expect(await events()).toEqual(['play:true']);
    playout.pause();
    expect(await events()).toEqual(['pause:false']);
  });

  it('for an element whose source is taken away in the task of the play', async () => {
    FakeAudio.isEmptyAtOnce = true;
    const { playout, element, events, answer } = setup({ isPageElement: true });
    element.src = 'b.mp3';
    playout.play();
    element.takeSource();
    await events();
    element.src = 'c.mp3';
    await events();
    await answer();
    expect(await events()).toEqual(['play:true']);
    playout.pause();
    expect(await events()).toEqual(['pause:false']);
  });

  it('for a play the page makes on an element with no source', async () => {
    FakeAudio.isEmptyAtOnce = true;
    const { playout, element, events, answer } = setup({ element: FakeAudio.withoutSource() });
    element.addEventListener('play', () => (element.src = 'late.mp3'), { once: true });
    void element.play();
    playout.play();
    await events();
    playout.play();
    await answer();
    await events();
    playout.pause();
    expect(await events()).toEqual(['pause:false']);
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

  // Outside the contract, and the second has no AudioContext: an element goes to
  // one AudioContext, once. It hears the pair, follows nothing and loses nothing.
  describe('for another player of the same element', () => {
    const second = (element: FakeAudio) => {
      const playout = new MediaElementPlayout();
      const heard: string[] = [];
      for (const name of ['play', 'pause'] as const) {
        playout.on(name, () => heard.push(`${name}:${playout.isPlaying}`));
      }
      playout.addTrack({ source: element as unknown as HTMLAudioElement });
      return { playout, heard };
    };

    it('that listens too', async () => {
      const { playout, element, events, answer } = setup({ isPageElement: true });
      const other = second(element);
      playout.play();
      expect(await events()).toEqual([]);
      expect(other.heard).toEqual(['play:false', 'pause:false']);
      await answer();
      expect(await events()).toEqual(['play:true']);
      playout.pause();
      expect(await events()).toEqual(['pause:false']);
      expect(other.heard.slice(2)).toEqual(['play:true', 'pause:false']);
    });

    it('that is handed it while the question is out', async () => {
      const { playout, element, events, answer } = setup({ isPageElement: true });
      playout.play();
      playout.dispose();
      const other = second(element);
      await answer();
      expect(await events()).toEqual([]);
      expect(other.heard).toEqual(['play:false', 'pause:false']);
      other.playout.play();
      await events();
      other.playout.pause();
      await events();
      expect(other.heard.slice(2)).toEqual(['play:true', 'pause:false']);
      expect(element.paused).toBe(true);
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
