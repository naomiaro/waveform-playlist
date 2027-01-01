import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StartQuestion } from '../src/startQuestion';
import { FakeAudio } from '../../../scripts/testing/fake-audio.mjs';

/** No click: a new element is refused, and this one only if it `isUnlocked`. */
function setup({ isUnlocked = true } = {}) {
  FakeAudio.isRefusing = true;
  const element = new FakeAudio('a.mp3');
  element.isUnlocked = isUnlocked;
  const play = vi.spyOn(element, 'play');
  const question = new StartQuestion(element as unknown as HTMLMediaElement);
  return { element, play, question };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Audio', FakeAudio);
});
afterEach(() => {
  FakeAudio.isRefusing = false;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('whom it asks', () => {
  it('only a new element, which is paused after, where that may play', async () => {
    const { element, play, question } = setup();
    FakeAudio.isRefusing = false;
    const made = new FakeAudio();
    const create = vi.spyOn(element.ownerDocument, 'createElementNS').mockReturnValue(made);
    const playMade = vi.spyOn(made, 'play');
    await question.ask();
    expect(play).not.toHaveBeenCalled();
    // By its namespace: in an SVG or XML page `createElement('audio')` is no audio element.
    expect(create.mock.calls).toEqual([['http://www.w3.org/1999/xhtml', 'audio']]);
    expect([playMade.mock.calls.length, made.paused]).toEqual([1, true]);
    expect(question.takes('play')).toBe(false);
  });

  // A popup that has had no click: this window's own elements may play.
  it('a new element of the page that the element belongs to', async () => {
    const { element, question } = setup({ isUnlocked: false });
    FakeAudio.isRefusing = false;
    const refused = () =>
      Promise.reject(Object.assign(new Error('no click'), { name: 'NotAllowedError' }));
    const made = new FakeAudio();
    vi.spyOn(made, 'play').mockImplementation(refused);
    vi.spyOn(element, 'play').mockImplementation(refused);
    vi.spyOn(element.ownerDocument, 'createElementNS').mockReturnValue(made);
    await expect(question.ask()).rejects.toMatchObject({ name: 'NotAllowedError' });
  });

  it('the element too where a new one is refused, and believes it', async () => {
    const { element, play, question } = setup();
    const allowed = question.ask();
    await vi.advanceTimersByTimeAsync(10);
    await expect(allowed).resolves.toBeUndefined();
    expect(play).toHaveBeenCalledTimes(1);
    element.isUnlocked = false;
    await expect(question.ask()).rejects.toMatchObject({ name: 'NotAllowedError' });
    element.error = {};
    element.isUnlocked = true;
    await expect(question.ask()).rejects.toMatchObject({ name: 'NotSupportedError' });
  });
});

describe('the events it takes', () => {
  it('are a play and a pause for each question, in that order', () => {
    const { question } = setup();
    void question.ask();
    void question.ask();
    const events = ['pause', 'play', 'pause', 'play', 'pause', 'play', 'pause'] as const;
    expect(events.map((event) => question.takes(event))).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it('are none of a play that was refused', async () => {
    const { question } = setup({ isUnlocked: false });
    await question.ask().catch(() => {});
    expect(question.takes('play')).toBe(false);
  });

  it.each([
    ['of the page', (question: StartQuestion) => question.handleEmptied()],
    ['of the track', (question: StartQuestion) => question.handleLoad()],
  ])('are none of before a load %s, also with the play heard already', (_name, load) => {
    const { question } = setup();
    void question.ask();
    expect(question.takes('play')).toBe(true);
    load(question);
    expect(question.takes('pause')).toBe(false);
    void question.ask();
    expect(question.takes('play')).toBe(true);
    expect(question.takes('pause')).toBe(true);
  });

  it('are those of a question put after a load of the track, and before its emptied', () => {
    const { question } = setup();
    question.handleLoad();
    void question.ask();
    question.handleEmptied();
    expect(question.takes('play')).toBe(true);
    // The next load is another one.
    question.handleEmptied();
    expect(question.takes('pause')).toBe(false);
  });

  // `loadstart` is sent at the end of the task that gives the source.
  it.each([
    ['empty', 0, false],
    ['that looks for its source', 3, false],
    ['that has found it', 2, true],
    ['that has loaded', 1, true],
  ])('of an element %s: still come after the next loadstart, or not', (_n, networkState, are) => {
    const { element, question } = setup();
    element.networkState = networkState;
    void question.ask();
    expect(question.handleLoadStart()).toBe(false);
    expect(question.takes('play')).toBe(are);
    void question.ask();
    expect(question.takes(are ? 'pause' : 'play')).toBe(true);
  });

  it('go on over a loadstart for a pair that was put after it was sent', () => {
    const { question } = setup();
    void question.ask();
    expect(question.takes('play')).toBe(true);
    expect(question.handleLoadStart()).toBe(false);
    expect(question.takes('pause')).toBe(true);
  });

  it('are the later ones only, when a loadstart comes between the two of an early one', () => {
    const { element, question } = setup();
    element.networkState = 3;
    void question.ask();
    element.networkState = 2;
    void question.ask();
    // Not its own, then: that element would be paused, and its two come together.
    element.paused = false;
    expect(question.takes('play')).toBe(true);
    expect(question.handleLoadStart()).toBe(true);
    expect((['pause', 'play', 'pause'] as const).map((event) => question.takes(event))).toEqual([
      false,
      true,
      true,
    ]);
  });

  it('are of the one that has begun only, when two early ones are out at a loadstart', () => {
    const { element, question } = setup();
    element.networkState = 3;
    void question.ask();
    void question.ask();
    expect(question.takes('play')).toBe(true);
    expect(question.handleLoadStart()).toBe(false);
    expect((['pause', 'play', 'pause'] as const).map((event) => question.takes(event))).toEqual([
      true,
      false,
      false,
    ]);
  });

  // The page pauses its play as it hears of it: the `pause` is still to come.
  it('are both of a play of the page that is paused by the loadstart', () => {
    const { element, question } = setup();
    element.networkState = 3;
    void question.ask();
    element.paused = false;
    expect(question.takes('play')).toBe(true);
    element.paused = true;
    expect(question.handleLoadStart()).toBe(false);
    expect(question.takes('pause')).toBe(true);
    expect(question.takes('play')).toBe(false);
  });

  // Run in WebKit: an element with no source is empty while the `pause` is still
  // to come. A `load()` then, or a `src` that is taken away in the same task,
  // removes it with neither `emptied` nor `loadstart`.
  describe('of a question whose pause a load has removed without a word', () => {
    const lost = () => {
      const { element, question } = setup();
      element.networkState = 0;
      void question.ask();
      expect(question.takes('play')).toBe(true);
      return { element, question };
    };

    it('end at the next loadstart, and no play is told of', () => {
      const { question } = lost();
      expect(question.handleLoadStart()).toBe(false);
      expect(question.takes('play')).toBe(false);
    });

    it('tell of no play at the loadstart that comes before the next one', () => {
      const { element, question } = lost();
      element.paused = false;
      expect(question.handleLoadStart()).toBe(false);
      expect(question.takes('play')).toBe(false);
      expect(question.takes('pause')).toBe(false);
    });

    it('end at the next play, which is another', () => {
      const { element, question } = lost();
      element.paused = false;
      expect(question.takes('play')).toBe(false);
      expect(question.handleLoadStart()).toBe(false);
      expect(question.takes('pause')).toBe(false);
    });

    it('end at the next play, which can be that of a question after it', () => {
      const { question } = lost();
      void question.ask();
      expect(question.takes('play')).toBe(true);
      expect(question.takes('pause')).toBe(true);
      expect(question.takes('play')).toBe(false);
    });
  });
});
