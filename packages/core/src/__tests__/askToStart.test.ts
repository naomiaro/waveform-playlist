import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { askToStart } from '../askToStart';

/** A context before its first resume. */
const suspended = (more: object = {}) =>
  ({ state: 'suspended', currentTime: 0, ...more }) as unknown as AudioContext;

/** The page's `AudioContext`, with the tag the browser's own has. */
class PageContext {
  state = 'suspended';
  currentTime = 0;
  get [Symbol.toStringTag]() {
    return 'AudioContext';
  }
}
/** The same of a popup: another class, with the same tag. */
class PopupContext {
  state = 'suspended';
  currentTime = 0;
  get [Symbol.toStringTag]() {
    return 'AudioContext';
  }
}

/** The browser's `MediaStream`. */
class EmptyStream {}

/**
 * The page: whether a new audio element may play, whether one with a stream may
 * (not given: the browser has no `MediaStream`), and what Firefox answers for a context.
 */
function pageOf({
  isElementAllowed = false,
  isStreamAllowed,
  policy,
}: {
  isElementAllowed?: boolean;
  isStreamAllowed?: boolean;
  policy?: (context: unknown) => unknown;
} = {}) {
  const asked: { paused: boolean; srcObject: unknown }[] = [];
  /** What each of them had to play when it was asked. */
  const given: unknown[] = [];
  const createElementNS = vi.fn(() => {
    const element = {
      paused: true,
      srcObject: null as unknown,
      play() {
        given.push(element.srcObject);
        const isAllowed =
          element.srcObject instanceof EmptyStream ? isStreamAllowed : isElementAllowed;
        element.paused = !isAllowed;
        return isAllowed ? Promise.resolve() : Promise.reject(new Error('refused'));
      },
      pause() {
        element.paused = true;
      },
    };
    asked.push(element);
    return element;
  });
  const getAutoplayPolicy = policy && vi.fn(policy);
  vi.stubGlobal('document', { createElementNS });
  vi.stubGlobal('navigator', getAutoplayPolicy ? { getAutoplayPolicy } : {});
  vi.stubGlobal('AudioContext', PageContext);
  vi.stubGlobal('MediaStream', isStreamAllowed === undefined ? undefined : EmptyStream);
  return { asked, given, createElementNS, getAutoplayPolicy };
}

const refusal = (context: AudioContext): unknown => {
  try {
    askToStart(context);
    return null;
  } catch (error) {
    return error;
  }
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('what it does with the answer', () => {
  it('throws an Error named NotAllowedError where the page may not play', () => {
    pageOf();
    const error = refusal(suspended());
    // An `Error`, also where a `DOMException` is none (jsdom).
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe('NotAllowedError');
    expect((error as Error).message).toContain('usually it needs a click or a key press first');
  });

  it('returns nothing where the page may play', () => {
    pageOf({ isElementAllowed: true });
    expect(askToStart(suspended())).toBeUndefined();
  });

  it('asks about a context that is interrupted, as WebKit says before a click', () => {
    pageOf();
    expect(refusal(suspended({ state: 'interrupted' }))).toMatchObject({ name: 'NotAllowedError' });
  });
});

describe('what it does not ask about', () => {
  it.each([
    ['one that runs', { state: 'running' }],
    ['a closed one, which fails by itself', { state: 'closed' }],
  ])('%s', (_name, more) => {
    const { createElementNS, getAutoplayPolicy } = pageOf({ policy: () => 'disallowed' });
    expect(refusal(suspended(more))).toBeNull();
    expect(createElementNS).not.toHaveBeenCalled();
    expect(getAutoplayPolicy).not.toHaveBeenCalled();
  });

  // WebKit: a click that started it is forgotten by a new element after some seconds.
  it('one that has run before, where the browser has no answer of its own', () => {
    const { createElementNS } = pageOf();
    expect(refusal(suspended({ currentTime: 0.003 }))).toBeNull();
    expect(createElementNS).not.toHaveBeenCalled();
  });

  it("another window's: a click there says nothing of this page", () => {
    const { createElementNS } = pageOf();
    expect(refusal(new PopupContext() as unknown as AudioContext)).toBeNull();
    expect(createElementNS).not.toHaveBeenCalled();
    // This page's own, with the same tag, is asked about.
    expect(refusal(new PageContext() as unknown as AudioContext)).toMatchObject({
      name: 'NotAllowedError',
    });
  });

  it('an offline one, which starts without a click', () => {
    pageOf();
    expect(refusal(suspended({ [Symbol.toStringTag]: 'OfflineAudioContext' }))).toBeNull();
  });

  it("one of another window where this page's world has no AudioContext", () => {
    pageOf();
    vi.stubGlobal('AudioContext', undefined);
    expect(refusal(new PopupContext() as unknown as AudioContext)).toBeNull();
  });

  it('one in a world without a document', () => {
    pageOf();
    vi.stubGlobal('document', undefined);
    expect(refusal(suspended())).toBeNull();
  });
});

// Tone.js's default `rawContext` is a wrapper around the browser's, which it keeps
// in `_nativeAudioContext`. Firefox answers for the browser's own only.
describe("a library's wrapper", () => {
  const policyForOwn = (answer: string) => (context: unknown) => {
    if (!(context instanceof PageContext)) throw new TypeError('not an AudioContext');
    return answer;
  };
  const wrapped = (inside: object | null, more: object = {}) =>
    suspended({ _nativeAudioContext: inside, ...more });

  it.each([0, 3])("has the browser's asked about, which has run for %s s", (currentTime) => {
    const inside = Object.assign(new PageContext(), { currentTime });
    const { getAutoplayPolicy } = pageOf({ policy: policyForOwn('disallowed') });
    expect(refusal(wrapped(inside, { currentTime }))).toMatchObject({ name: 'NotAllowedError' });
    expect(getAutoplayPolicy!.mock.calls[0][0]).toBe(inside);
    pageOf({ policy: policyForOwn('allowed') });
    expect(refusal(wrapped(inside, { currentTime }))).toBeNull();
  });

  it("is asked about where it says `running` and the browser's does not run", () => {
    pageOf();
    const ahead = wrapped(new PageContext(), { state: 'running' });
    expect(refusal(ahead)).toMatchObject({ name: 'NotAllowedError' });
  });

  // It may say `suspended` for a while where the browser's runs.
  it.each(['running', 'closed'])("is not asked about where the browser's is %s", (state) => {
    const { createElementNS } = pageOf();
    expect(refusal(wrapped(Object.assign(new PageContext(), { state })))).toBeNull();
    expect(createElementNS).not.toHaveBeenCalled();
  });

  it("is asked about by an element where the browser's has not run, and not where it has", () => {
    pageOf();
    expect(refusal(wrapped(new PageContext()))).toMatchObject({ name: 'NotAllowedError' });
    const hasRun = Object.assign(new PageContext(), { currentTime: 3 });
    expect(refusal(wrapped(hasRun))).toBeNull();
  });

  it("is another window's where the browser's is", () => {
    pageOf();
    expect(refusal(wrapped(new PopupContext()))).toBeNull();
  });

  it('is asked about itself where it holds none', () => {
    pageOf();
    expect(refusal(wrapped(null))).toMatchObject({ name: 'NotAllowedError' });
    expect(refusal(wrapped(null, { currentTime: 3 }))).toBeNull();
  });
});

// WebKit: while the page captures the microphone, a context starts without a
// click, and of the elements only one that plays a stream does.
describe('the element with a stream', () => {
  it('may play where the empty one may not: the context may start', () => {
    const { asked, given } = pageOf({ isStreamAllowed: true });
    expect(refusal(suspended())).toBeNull();
    expect(given).toEqual([null, expect.any(EmptyStream)]);
    expect(asked.every(({ paused }) => paused)).toBe(true);
  });

  // Chromium: an element that waits for the first data of a stream holds up the
  // `load` event of its page, and an empty stream never has any.
  it.each([true, false])('does not keep the stream (allowed: %s)', (isStreamAllowed) => {
    const { asked } = pageOf({ isStreamAllowed });
    refusal(suspended());
    expect(asked.map(({ srcObject }) => srcObject)).toEqual([null, null]);
  });

  it('is refused too: the context may not start', () => {
    const { asked } = pageOf({ isStreamAllowed: false });
    expect(refusal(suspended())).toMatchObject({ name: 'NotAllowedError' });
    expect(asked).toHaveLength(2);
  });

  it('is not asked where the empty one may play', () => {
    const { given } = pageOf({ isElementAllowed: true, isStreamAllowed: false });
    expect(refusal(suspended())).toBeNull();
    expect(given).toEqual([null]);
  });

  it("is not asked where Firefox's own answer is no", () => {
    const { asked } = pageOf({ isStreamAllowed: true, policy: () => 'disallowed' });
    expect(refusal(suspended())).toMatchObject({ name: 'NotAllowedError' });
    expect(asked).toEqual([]);
  });

  it('cannot be made: the answer of the empty one stands', () => {
    pageOf({ isStreamAllowed: true });
    vi.stubGlobal(
      'MediaStream',
      class {
        constructor() {
          throw new TypeError('Illegal constructor');
        }
      }
    );
    expect(refusal(suspended())).toMatchObject({ name: 'NotAllowedError' });
  });
});

describe("Firefox's own answer", () => {
  it('goes before the element, both ways', () => {
    const allowed = pageOf({ policy: () => 'allowed' });
    expect(refusal(suspended())).toBeNull();
    expect(allowed.createElementNS).not.toHaveBeenCalled();
    const refused = pageOf({ isElementAllowed: true, policy: () => 'disallowed' });
    expect(refusal(suspended())).toMatchObject({ name: 'NotAllowedError' });
    expect(refused.createElementNS).not.toHaveBeenCalled();
  });

  // It ran while the page had the microphone open, and that is closed again:
  // Firefox leaves its `resume()` pending, where the other two start it.
  it('goes before a context that has run, both ways', () => {
    pageOf({ policy: () => 'disallowed' });
    expect(refusal(suspended({ currentTime: 3 }))).toMatchObject({ name: 'NotAllowedError' });
    pageOf({ policy: () => 'allowed' });
    expect(refusal(suspended({ currentTime: 3 }))).toBeNull();
  });

  it('is none for an object it does not know: one that has run may run again', () => {
    pageOf({
      policy: () => {
        throw new TypeError('not an AudioContext');
      },
    });
    expect(refusal(suspended({ currentTime: 3 }))).toBeNull();
  });

  it('is asked for with the context, not with its type', () => {
    const { getAutoplayPolicy } = pageOf({ policy: () => 'allowed' });
    const context = suspended();
    askToStart(context);
    expect(getAutoplayPolicy!.mock.calls).toEqual([[context]]);
    expect(getAutoplayPolicy!.mock.calls[0][0]).toBe(context);
  });

  it("decides about another window's context too", () => {
    pageOf({ policy: () => 'disallowed' });
    expect(refusal(new PopupContext() as unknown as AudioContext)).toMatchObject({
      name: 'NotAllowedError',
    });
  });

  it.each([
    [
      'it refuses the object (a wrapper)',
      () => {
        throw new TypeError('not an AudioContext');
      },
    ],
    ["the answer is one for elements, 'allowed-muted'", () => 'allowed-muted'],
    ['the answer is none it knows', () => undefined],
  ])('is left for the element when %s', (_name, policy) => {
    pageOf({ policy });
    expect(refusal(suspended())).toMatchObject({ name: 'NotAllowedError' });
    pageOf({ policy, isElementAllowed: true });
    expect(refusal(suspended())).toBeNull();
  });

  it('is not missed in a world without a navigator', () => {
    pageOf();
    const asked = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
    Reflect.deleteProperty(globalThis, 'navigator');
    onTestFinished(() => void Object.defineProperty(globalThis, 'navigator', asked));
    expect(refusal(suspended())).toMatchObject({ name: 'NotAllowedError' });
  });
});
