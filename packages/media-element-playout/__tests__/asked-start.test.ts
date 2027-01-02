/**
 * A start that waits for its AudioContext asks the browser first, with a
 * `play()` and a `pause()` in one task: without a click the context's
 * `resume()` stays pending for ever and says nothing. A new element is asked,
 * and the player's own only when that is refused: WebKit lets one play that a
 * click has played before. The two events that it then sends are kept from
 * `on('play')` and `on('pause')`, and no others are.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaElementPlayout } from '../src/MediaElementPlayout';
import { FakeAudio } from '../../../scripts/testing/fake-audio.mjs';

const refusal = () => new DOMException('no gesture', 'NotAllowedError');

function setup({
  state = 'suspended',
  isPageElement = false,
  element: given = undefined as FakeAudio | undefined,
  /** No click, but one has played the element before. */
  isUnlocked = false,
} = {}) {
  const node = () => ({
    connect() {},
    disconnect() {},
    gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {} },
  });
  const waits: { resolve: () => void; reject: (err: unknown) => void }[] = [];
  const context = {
    state,
    currentTime: 0,
    destination: {},
    createMediaElementSource: node,
    createGain: node,
    // Settles only when a test says so: a browser leaves it pending without a click.
    resume: vi.fn(() => new Promise<void>((resolve, reject) => waits.push({ resolve, reject }))),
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
        ? ((given ?? new FakeAudio('page.mp3')) as unknown as HTMLAudioElement)
        : 'a.mp3',
    audioContext: context as unknown as AudioContext,
  });
  const element = given ?? FakeAudio.last;
  if (isUnlocked) {
    FakeAudio.isRefusing = true;
    element.isUnlocked = true;
  }
  /** What the listeners heard since the last call, once all has arrived. */
  const events = async () => {
    await vi.advanceTimersByTimeAsync(20);
    const told = heard;
    heard = [];
    return told;
  };
  /** One `resume()` of several is answered: the first. */
  const answerFirst = () => waits.shift()?.resolve();
  /** The context runs, and what waited for it goes on (in this task). */
  const answer = async () => {
    context.state = 'running';
    for (const { resolve } of waits.splice(0)) resolve();
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  /** The context cannot be resumed. */
  const fail = (err: unknown) => {
    for (const { reject } of waits.splice(0)) reject(err);
  };
  return { playout, element, context, events, answer, answerFirst, fail, errors };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeAudio.isRefusing = false;
  vi.stubGlobal('Audio', FakeAudio);
  // The page, asked whether the context of a muted element may start.
  vi.stubGlobal('document', new FakeAudio().ownerDocument);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  FakeAudio.isRefusing = false;
  FakeAudio.isFailureFirst = false;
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

  // As a player without an AudioContext does. It would never be told otherwise:
  // no event of these elements is still to come.
  describe.each([
    ['tells the autoplay policy first', false],
    ['tells the failure first (Firefox)', true],
  ])('of an element that cannot play, in a browser that %s', (_name, isFailureFirst) => {
    it.each([
      ['has no source', () => FakeAudio.withoutSource()],
      ['has a source that failed', () => new FakeAudio('bad.mp3')],
      ['has a source that has not loaded', () => new FakeAudio('a.mp3')],
      [
        'is out of sources',
        () => Object.assign(new FakeAudio(), { networkState: 3, readyState: 0 }),
      ],
    ])('and %s: ends at once', async (_state, make) => {
      const element = make();
      if (element.src) element.load();
      const { playout, events, errors } = setup({ element });
      if (element.src === 'bad.mp3') await events();
      const failed = element.error !== null;
      FakeAudio.isRefusing = true;
      FakeAudio.isFailureFirst = isFailureFirst;
      playout.play();
      expect((await events()).slice(0, 1)).toEqual(['playrejected:false']);
      expect(errors).toHaveLength(1);
      const name = failed && isFailureFirst ? 'NotSupportedError' : 'NotAllowedError';
      expect((errors[0] as Error).name).toBe(name);
      expect(playout.isPlaying).toBe(false);
    });
  });

  it('waits at the end of the audio when asked to play from there', () => {
    // Any `play()` moves an element at its end to 0, the question's too.
    const { playout, element } = setup({ isUnlocked: true });
    playout.play(0, element.duration);
    expect([playout.getCurrentTime(), element.currentTime]).toEqual([120, 120]);
  });

  it('of a source that has failed, in a click: is that failure', async () => {
    const element = new FakeAudio('bad.mp3');
    const { playout, events, answer, errors } = setup({ element });
    await events();
    playout.play();
    await answer();
    expect(await events()).toEqual(['playrejected:false']);
    expect((errors[0] as Error).name).toBe('NotSupportedError');
  });

  it('of a source that fails during the wait: is that failure', async () => {
    const element = new FakeAudio('bad.mp3');
    const { playout, events, answer, errors } = setup({ element });
    playout.play();
    await events();
    await answer();
    expect(await events()).toEqual(['playrejected:false']);
    expect((errors[0] as Error).name).toBe('NotSupportedError');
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
    const { playout, element, events } = setup({ isPageElement: true, isUnlocked: true });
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

  // Without a click: a context that has run may always run again, and a muted element play.
  it('is none for a muted element whose context has run before', async () => {
    const { playout, context, events, answer } = setup();
    context.currentTime = 2;
    FakeAudio.last.muted = true;
    FakeAudio.last.isUnlocked = true;
    await events();
    FakeAudio.isRefusing = true;
    const play = vi.spyOn(FakeAudio.last, 'play');
    playout.play();
    expect(await events()).toEqual([]);
    expect(play).not.toHaveBeenCalled();
    await answer();
    expect(await events()).toEqual(['play:true']);
  });

  it('keeps what the page did on the element just before', async () => {
    const { playout, element, events } = setup({ isPageElement: true });
    void element.play();
    element.pause();
    FakeAudio.isRefusing = true;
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

describe('the element is left alone where a new one may play', () => {
  it.each([
    ['loaded', () => new FakeAudio('a.mp3')],
    ['without a source', () => FakeAudio.withoutSource()],
  ])('%s: it hears the one play', async (_name, make) => {
    FakeAudio.isEmptyAtOnce = true;
    const element = make();
    const { playout, events, answer } = setup({ element });
    const sent: string[] = [];
    for (const name of ['play', 'pause', 'volumechange']) {
      element.addEventListener(name, () => sent.push(name));
    }
    element.muted = true;
    await events();
    sent.length = 0;
    playout.play();
    if (!element.src) element.src = 'late.mp3';
    expect(await events()).toEqual([]);
    await answer();
    expect(await events()).toEqual(['play:true']);
    expect(sent).toEqual(['play']);
    playout.pause();
    expect(await events()).toEqual(['pause:false']);
  });

  // It was, and the page's own `play` was then left out in the question's place.
  it('also when the page plays it just before, and loads it', async () => {
    const { playout, element, events } = setup({ isPageElement: true });
    element.addEventListener('play', () => (element.src = 'b.mp3'), { once: true });
    void element.play();
    element.pause();
    void element.play();
    playout.play();
    expect(await events()).toEqual(['play:true']);
  });
});

describe('the events of the question are kept, and only those', () => {
  it('when two are answered at once', async () => {
    FakeAudio.isAnsweringTogether = true;
    const { playout, events, answer } = setup({ isUnlocked: true });
    playout.play();
    playout.play();
    expect(await events()).toEqual([]);
    await answer();
    expect(await events()).toEqual(['play:true']);
  });

  it('for a second play() during the wait', async () => {
    const { playout, events, answer } = setup({ isUnlocked: true });
    playout.play(0, 1);
    playout.play(0, 2);
    expect(await events()).toEqual([]);
    playout.play(0, 3);
    expect(await events()).toEqual([]);
    await answer();
    expect(await events()).toEqual(['play:true']);
  });

  it('for a pause() in the same task, and the play after it', async () => {
    const { playout, events, answer } = setup({ isUnlocked: true });
    playout.play();
    playout.pause();
    expect(await events()).toEqual([]);
    playout.play();
    await answer();
    expect(await events()).toEqual(['play:true']);
  });

  it('for a play that starts before they arrive', async () => {
    const { playout, element, events, answer } = setup({ isUnlocked: true });
    playout.play();
    await answer();
    expect(element.paused).toBe(false);
    expect(await events()).toEqual(['play:true']);
    playout.pause();
    expect(await events()).toEqual(['pause:false']);
  });

  it('for a seek during the wait', async () => {
    const { playout, events, answer } = setup({ isUnlocked: true });
    playout.play();
    playout.seekTo(9);
    expect(await events()).toEqual([]);
    await answer();
    expect(await events()).toEqual(['play:true']);
    expect(playout.getCurrentTime()).toBe(9);
  });

  it('for a play over one whose context was suspended: its pause is heard', async () => {
    const { playout, context, events, answer } = setup({ state: 'running', isUnlocked: true });
    playout.play();
    await events();
    context.state = 'suspended';
    playout.play(0, 5);
    expect(await events()).toEqual(['pause:true']);
    await answer();
    expect(await events()).toEqual(['play:true']);
  });

  it('for a play and a pause the page makes on the element during the wait', async () => {
    const { playout, element, events } = setup({ isPageElement: true, isUnlocked: true });
    playout.play();
    void element.play();
    element.pause();
    expect(await events()).toEqual(['play:true', 'pause:true']);
    void element.play();
    expect(await events()).toEqual(['play:true', 'pause:true']);
    expect(playout.isPlaying).toBe(true);
  });

  // The page's load is not told from a later one, which would have removed the
  // pair: it is heard then, and no real one is dropped for it.
  it('but not when the page has loaded the element in this task', async () => {
    const { playout, element, events, answer } = setup({ isPageElement: true, isUnlocked: true });
    element.load();
    playout.play();
    expect(await events()).toEqual(['play:true', 'pause:true']);
    await answer();
    expect(await events()).toEqual(['play:true']);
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
      const { playout, events, answer } = setup({ isUnlocked: true });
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
      const { playout, element, events, answer } = setup({ isPageElement: true, isUnlocked: true });
      playout.play();
      await answer();
      element.load();
      void element.play();
      expect(await events()).toEqual(['play:true']);
    });

    it('that has just begun, and the question after it', async () => {
      const { playout, events, answer } = setup({ isUnlocked: true });
      playout.play();
      playout.setSource({ source: 'b.mp3' });
      playout.play();
      expect(await events()).toEqual([]);
      await answer();
      expect(await events()).toEqual(['play:true']);
    });

    it('of the track, then of the page before the next play', async () => {
      const { playout, element, events, answer } = setup({ isUnlocked: true });
      playout.setSource({ source: 'b.mp3' });
      await events();
      playout.play();
      element.load();
      await answer();
      void element.play();
      expect(await events()).toEqual(['play:true']);
    });

    it('of the track, and one of the page in the task of the play', async () => {
      const { playout, element, events, answer } = setup({ isUnlocked: true });
      playout.setSource({ source: 'b.mp3' });
      playout.play();
      element.load();
      expect(await events()).toEqual([]);
      await answer();
      playout.play();
      expect(await events()).toEqual(['play:true']);
    });

    it('of the track, and one of the page with a play in the task of the play', async () => {
      const { playout, element, events, answer } = setup({ isUnlocked: true });
      playout.setSource({ source: 'b.mp3' });
      playout.play();
      await answer();
      element.load();
      void element.play();
      expect(await events()).toEqual(['play:true']);
      expect([playout.isPlaying, element.paused]).toEqual([true, false]);
      playout.pause();
      expect(await events()).toEqual(['pause:false']);
    });

    it('of the page with a play, which the page pauses as it hears of it', async () => {
      const { playout, element, events } = setup({ isUnlocked: true });
      element.addEventListener('play', () => element.pause(), { once: true });
      playout.setSource({ source: 'b.mp3' });
      playout.play();
      element.src = 'page.mp3';
      element.play().catch(() => {});
      // Both stay untold, never one of the two.
      expect(await events()).toEqual([]);
      expect([playout.isPlaying, element.paused]).toEqual([false, true]);
      element.play().catch(() => {});
      element.pause();
      expect(await events()).toEqual(['play:false', 'pause:false']);
    });

    it.each([
      // The playout hears of the play once it is paused, or of the load while it plays.
      { name: 'play', isFirst: true },
      { name: 'emptied', isFirst: false },
    ])(
      'of the page with a play that it pauses itself at the $name: nothing starts once the context runs',
      async ({ name, isFirst }) => {
        const element = new FakeAudio('page.mp3');
        const listen = () => element.addEventListener(name, () => element.pause(), { once: true });
        if (isFirst) listen();
        const { playout, answer } = setup({ element });
        if (!isFirst) listen();
        playout.play();
        await vi.advanceTimersByTimeAsync(20);
        element.src = 'other.mp3';
        element.play().catch(() => {});
        await vi.advanceTimersByTimeAsync(20);
        await answer();
        await vi.advanceTimersByTimeAsync(20);
        expect([playout.isPlaying, element.paused]).toEqual([false, true]);
      }
    );

    it('of the page with a play that it pauses itself: a resume() that fails then tells of no refusal', async () => {
      const element = new FakeAudio('page.mp3');
      element.addEventListener('play', () => element.pause(), { once: true });
      const { playout, events, fail, errors } = setup({ element });
      playout.play();
      await events();
      element.src = 'other.mp3';
      element.play().catch(() => {});
      await events();
      fail(new Error('the context cannot be resumed'));
      expect(await events()).toEqual([]);
      expect(errors).toEqual([]);
      expect([playout.isPlaying, element.paused]).toEqual([false, true]);
    });

    it('while audio that has not loaded is asked for', async () => {
      const { playout, element, events, answer } = setup({ isPageElement: true, isUnlocked: true });
      element.load();
      playout.play();
      element.load();
      await answer();
      void element.play();
      expect(await events()).toEqual(['play:true']);
    });

    it('made by a listener of the play of the question', async () => {
      const { playout, element, events, answer } = setup({ isPageElement: true, isUnlocked: true });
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
      const { playout, element, events, answer } = setup({ isPageElement: true, isUnlocked: true });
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
      const { playout, element, events, answer } = setup({ isPageElement: true, isUnlocked: true });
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
    const { playout, element, events, answer } = setup({ isPageElement: true, isUnlocked: true });
    playout.play();
    playout.dispose();
    await answer();
    expect(await events()).toEqual([]);
    expect(element.paused).toBe(true);
  });
});
