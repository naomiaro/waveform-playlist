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

/** The page: whether a new audio element may play, and what Firefox answers for a context. */
function pageOf({
  isElementAllowed = false,
  policy,
}: { isElementAllowed?: boolean; policy?: (context: unknown) => unknown } = {}) {
  const element = {
    paused: true,
    play() {
      element.paused = !isElementAllowed;
      return isElementAllowed ? Promise.resolve() : Promise.reject(new Error('refused'));
    },
    pause() {
      element.paused = true;
    },
  };
  const createElementNS = vi.fn(() => element);
  const getAutoplayPolicy = policy && vi.fn(policy);
  vi.stubGlobal('document', { createElementNS });
  vi.stubGlobal('navigator', getAutoplayPolicy ? { getAutoplayPolicy } : {});
  vi.stubGlobal('AudioContext', PageContext);
  return { createElementNS, getAutoplayPolicy };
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
    expect((error as Error).message).toContain('needs a click or a key press first');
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
    // WebKit: a click that started it is forgotten by a new element after some seconds.
    ['one that has run before', { currentTime: 0.003 }],
  ])('%s', (_name, more) => {
    const { createElementNS, getAutoplayPolicy } = pageOf({ policy: () => 'disallowed' });
    expect(refusal(suspended(more))).toBeNull();
    expect(createElementNS).not.toHaveBeenCalled();
    expect(getAutoplayPolicy).not.toHaveBeenCalled();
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

describe("Firefox's own answer", () => {
  it('goes before the element, both ways', () => {
    const allowed = pageOf({ policy: () => 'allowed' });
    expect(refusal(suspended())).toBeNull();
    expect(allowed.createElementNS).not.toHaveBeenCalled();
    const refused = pageOf({ isElementAllowed: true, policy: () => 'disallowed' });
    expect(refusal(suspended())).toMatchObject({ name: 'NotAllowedError' });
    expect(refused.createElementNS).not.toHaveBeenCalled();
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
