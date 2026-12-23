import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { createPlayback } from '../playback';
import type { Playback, PlaybackPort, PlayEvent, PlayFacts, PlayNews } from '../playback';
import { facts } from './playTable';

interface Wait {
  resolve(): void;
  reject(error: unknown): void;
}

/** A player whose engine speaks inside each call, as `EditorEngine` does. */
function player(given: Partial<PlayFacts<string>> = {}) {
  const calls: string[] = [];
  const waits: Wait[] = [];
  const now = { ...facts({ position: 0, ...given }) } as {
    -readonly [K in keyof PlayFacts<string>]: PlayFacts<string>[K];
  };
  let throwing: string | null = null;
  let onNews: (news: PlayNews) => void = () => {};
  let inside: (call: string) => void = () => {};
  let afterEcho: () => void = () => {};
  let hasPosition = true;
  const call = (name: string, detail = '') => {
    calls.push((name + ' ' + detail).trim());
    inside(name);
    if (throwing === name) throw new Error(name + ' threw');
  };
  const port: PlaybackPort<string> = {
    now: () => ({ ...now }),
    position: () => {
      if (!hasPosition) throw new Error('no position');
      return now.position;
    },
    prepare: () => {
      call('prepare');
      return new Promise((resolve, reject) => waits.push({ resolve, reject }));
    },
    start: (from, end) => {
      call('start', from + (end === undefined ? '' : ' to ' + end));
      now.position = from;
      playback.send({ type: 'enginePlayed', from });
      afterEcho();
    },
    move: (to) => call('move', String(to)),
    setEnd: (end) => call('setEnd', String(end)),
    pause: () => {
      call('pause');
      playback.send({ type: 'enginePaused' });
    },
    silence: (at) => {
      call('silence', String(at));
      playback.send({ type: 'engineStopped' });
    },
    place: (at) => call('place', String(at)),
    endTakes: () => {
      call('endTakes');
      now.isTakeRunning = false;
      playback.send({ type: 'takesEnded' });
    },
    tell: (news) => {
      calls.push('tell ' + news.what);
      onNews(news);
    },
  };
  const playback: Playback<string> = createPlayback(port);
  return {
    playback,
    calls,
    waits,
    now,
    kind: () => playback.getSnapshot().kind,
    cursor: () => playback.getSnapshot().cursor,
    throwOn: (name: string | null) => {
      throwing = name;
    },
    onNews: (listener: (news: PlayNews) => void) => {
      onNews = listener;
    },
    onCall: (listener: (call: string) => void) => {
      inside = listener;
    },
    onAfterEcho: (listener: () => void) => {
      afterEcho = listener;
    },
    losePosition: () => {
      hasPosition = false;
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe('an event', () => {
  it('changes the state, then the audio, then tells, then publishes', () => {
    const p = player();
    const seen: string[] = [];
    p.onCall((name) => seen.push(name + ' in ' + p.kind()));
    p.onNews((news) => seen.push(news.what + ' told in ' + p.kind()));
    p.playback.subscribe((state) => seen.push('published ' + state.kind));
    p.playback.send({ type: 'play', from: 2 });
    expect(seen).toEqual(['start in playing', 'playing told in playing', 'published playing']);
  });

  it('that changes nothing publishes nothing', () => {
    const p = player();
    const listener = vi.fn();
    p.playback.subscribe(listener);
    const before = p.playback.getSnapshot();
    p.playback.send({ type: 'pause' });
    expect(p.playback.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it('of the engine inside a call that then throws starts nothing', () => {
    const p = player();
    p.playback.send({ type: 'play', from: 2 });
    p.onCall((name) => {
      if (name === 'move') p.playback.send({ type: 'enginePlayed', from: 7 });
    });
    p.throwOn('move');
    p.playback.send({ type: 'seek', to: 7 });
    expect(p.kind()).toBe('stopped');
    expect(p.playback.getSnapshot().cursor).toBe(7);
  });

  it('without a player leaves the cursor where the play has it', () => {
    const p = player();
    p.playback.send({ type: 'play', from: 3 });
    p.now.position = null as never;
    p.playback.send({ type: 'playerReplaced' });
    expect(p.playback.getSnapshot()).toMatchObject({ kind: 'starting', cursor: 3 });
  });

  it('that seeks before 0 is told as 0, where the cursor goes', () => {
    const p = player();
    const seen: PlayNews[] = [];
    p.onNews((news) => seen.push(news));
    p.playback.send({ type: 'seek', to: -5 });
    expect(seen).toEqual([{ what: 'seeked', at: 0 }]);
    expect(p.playback.getSnapshot().cursor).toBe(0);
  });

  it('of the engine inside our own call is its echo', () => {
    const p = player();
    p.playback.send({ type: 'play', from: 2 });
    p.now.position = 3;
    p.playback.send({ type: 'pause' });
    p.playback.send({ type: 'stop' });
    expect(p.calls).toEqual([
      'start 2',
      'tell playing',
      'pause',
      'tell paused',
      'silence 2',
      'tell stopped',
    ]);
  });

  it('of the app inside our own call waits until that one is done', () => {
    const p = player();
    p.onCall((name) => {
      if (name === 'start') p.playback.send({ type: 'stop' });
    });
    p.playback.send({ type: 'play', from: 2 });
    expect(p.calls).toEqual(['start 2', 'silence 2', 'tell playing', 'tell stopped']);
  });

  it.each([
    ['start', { type: 'enginePaused' }, 'paused'],
    ['start', { type: 'engineStopped' }, 'stopped'],
    ['pause', { type: 'enginePlayed', from: 4 }, 'playing'],
    ['silence', { type: 'enginePlayed', from: 4 }, 'playing'],
  ] as const)('of the engine that a call to %s did not cause is heard: %o', (call, event, kind) => {
    const p = player();
    if (call !== 'start') p.playback.send({ type: 'play', from: 2 });
    p.onCall((name) => {
      if (name === call) p.playback.send(event);
    });
    if (call === 'start') p.playback.send({ type: 'play', from: 2 });
    else p.playback.send({ type: call === 'pause' ? 'pause' : 'stop' });
    expect(p.kind()).toBe(kind);
  });

  it("of the engine is an echo once: a second play inside our own is the app's", () => {
    const p = player();
    p.onAfterEcho(() => p.playback.send({ type: 'enginePlayed', from: 6 }));
    p.playback.send({ type: 'play', from: 2 });
    expect([p.kind(), p.cursor()]).toEqual(['playing', 6]);
  });

  it('of the engine inside a call that throws is not heard: the play told of the failure stays', () => {
    const p = player();
    p.throwOn('start');
    p.onCall((name) => {
      if (name === 'start') p.playback.send({ type: 'engineStopped' });
    });
    p.onNews((news) => {
      if (news.what !== 'refused') return;
      p.onCall(() => {});
      p.throwOn(null);
      p.playback.send({ type: 'play', from: 5 });
    });
    p.playback.send({ type: 'play', from: 2 });
    expect([p.kind(), p.cursor()]).toEqual(['playing', 5]);
  });

  it('that the app sends inside our call is handled before those it sends when told', () => {
    const p = player();
    p.onCall((name) => {
      if (name === 'start') p.playback.send({ type: 'seek', to: 7 });
    });
    p.onNews((news) => {
      if (news.what === 'playing') p.playback.send({ type: 'seek', to: 3 });
    });
    p.playback.send({ type: 'play', from: 2 });
    expect(p.cursor()).toBe(3);
  });

  it('is handled when the player cannot say where it is: the last known place counts', () => {
    const p = player();
    p.playback.send({ type: 'play', from: 2 });
    p.losePosition();
    p.playback.send({ type: 'pause' });
    expect([p.kind(), p.cursor()]).toEqual(['paused', 2]);
    p.playback.send({ type: 'stop' });
    expect(p.kind()).toBe('stopped');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no position'));
  });

  it('with a time that is not finite is refused with a warning', () => {
    const p = player();
    p.playback.send({ type: 'seek', to: NaN });
    p.playback.send({ type: 'play', from: 1, end: '4' as unknown as number });
    expect(p.calls).toEqual([]);
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('seek: got NaN'),
      expect.stringContaining('play: got the string "4"'),
    ]);
  });
});

describe('an engine that stopped by itself', () => {
  it('is not stopped again', () => {
    const p = player();
    p.playback.send({ type: 'play', from: 2 });
    p.playback.send({ type: 'engineStopped' });
    expect(p.calls.filter((call) => call.startsWith('silence'))).toEqual([]);
    expect([p.kind(), p.cursor()]).toEqual(['stopped', 2]);
  });
});

describe('a play that waits', () => {
  it('starts when the player is ready', async () => {
    const p = player({ isReady: false });
    p.playback.send({ type: 'play', from: 2 });
    expect(p.kind()).toBe('starting');
    p.waits[0].resolve();
    await settle();
    expect(p.calls).toEqual(['place 2', 'prepare', 'tell starting', 'start 2', 'tell playing']);
  });

  it('is replaced by the next: one starts, and starting is told once', async () => {
    const p = player({ isReady: false });
    p.playback.send({ type: 'play', from: 2 });
    p.playback.send({ type: 'play', from: 5 });
    p.waits[1].resolve();
    p.waits[0].resolve();
    await settle();
    expect(p.calls.filter((call) => call.startsWith('start'))).toEqual(['start 5']);
    expect(p.calls.filter((call) => call === 'tell starting')).toHaveLength(1);
  });

  it('starts nothing when it was stopped meanwhile, and a late failure is only warned', async () => {
    const p = player({ isReady: false });
    p.playback.send({ type: 'play', from: 2 });
    p.playback.send({ type: 'stop' });
    p.waits[0].resolve();
    p.playback.send({ type: 'play', from: 3 });
    p.playback.send({ type: 'stop' });
    const told = p.calls.length;
    p.waits[1].reject(new Error('late'));
    await settle();
    expect(p.kind()).toBe('stopped');
    expect(p.calls).toHaveLength(told);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('that another play replaced is only warned of when it could not start', async () => {
    const p = player({ isReady: false });
    p.playback.send({ type: 'play', from: 2 });
    p.playback.send({ type: 'play', from: 5 });
    p.waits[0].reject(new Error('late'));
    await settle();
    expect(p.kind()).toBe('starting');
    expect(p.calls).not.toContain('tell refused');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('that cannot start is told as refused, with the error', async () => {
    const p = player({ isReady: false });
    const news: PlayNews[] = [];
    p.onNews((n) => news.push(n));
    p.playback.send({ type: 'play', from: 2 });
    const error = new Error('no audio');
    p.waits[0].reject(error);
    await settle();
    expect(news).toEqual([
      { what: 'starting' },
      { what: 'stopped' },
      { what: 'refused', error, during: 'play' },
    ]);
    expect(p.cursor()).toBe(2);
  });
});

describe('a player that throws', () => {
  it.each(['start', 'pause', 'silence', 'move', 'place'])('on %s is stopped', (name) => {
    const p = player();
    const send = p.playback.send;
    if (name !== 'start' && name !== 'place') send({ type: 'play', from: 2 });
    p.throwOn(name);
    p.now.position = 3;
    if (name === 'start') send({ type: 'play', from: 2 });
    if (name === 'pause') send({ type: 'pause' });
    if (name === 'silence') send({ type: 'stop' });
    if (name === 'move' || name === 'place') send({ type: 'seek', to: 6 });
    expect(p.kind()).toBe('stopped');
    expect(p.calls[p.calls.length - 1]).toBe('tell refused');
    expect(p.calls).not.toContain('tell seeked');
  });

  it('during a take ends the take, and rests where it began', () => {
    const p = player({ isTakeRunning: true });
    p.playback.send({ type: 'play' });
    p.now.position = 4;
    p.throwOn('silence');
    p.playback.send({ type: 'stop' });
    expect(p.now.isTakeRunning).toBe(false);
    expect([p.kind(), p.cursor()]).toEqual(['stopped', 0]);
    expect(p.calls.slice(2)).toEqual([
      'silence 0',
      'silence 0',
      'endTakes',
      'tell stopped',
      'tell refused',
    ]);
  });

  it('rests where it was before the call, not where the failed call left the engine', () => {
    let end = 5;
    const p = player({ annotation: () => ({ start: 2, end }) });
    p.playback.send({ type: 'playAnnotation', annotation: 'a', start: 2, end });
    p.now.position = 3;
    end = 4;
    p.onCall((name) => {
      if (name === 'setEnd') p.now.position = 2;
    });
    p.throwOn('setEnd');
    p.playback.send({ type: 'annotationsChanged' });
    expect([p.kind(), p.cursor()]).toEqual(['stopped', 3]);
  });
});

describe('code of the app that is told', () => {
  it('may act: what follows from it is told after what was still to be told', () => {
    const p = player();
    const news: string[] = [];
    let hasActed = false;
    p.onNews(({ what }) => {
      if (!hasActed) {
        hasActed = true;
        p.playback.send({ type: 'stop' });
        // At once, though it is told later.
        expect(p.kind()).toBe('stopped');
      }
      news.push(what);
    });
    p.playback.send({ type: 'play', from: 2 });
    expect(news).toEqual(['playing', 'stopped']);
  });

  it('is told where each seek went, also when one asked for another', () => {
    const p = player();
    const news: PlayNews[] = [];
    p.onNews((n) => {
      if (news.length === 0) {
        news.push(n);
        p.playback.send({ type: 'seek', to: 4 });
        p.playback.send({ type: 'seek', to: 5 });
      } else news.push(n);
    });
    p.playback.send({ type: 'seek', to: 3 });
    expect(news).toEqual([3, 4, 5].map((at) => ({ what: 'seeked', at })));
  });

  it('may play again: that play goes on', () => {
    const p = player();
    p.playback.send({ type: 'play', from: 2 });
    p.onNews((news) => {
      if (news.what === 'stopped') p.playback.send({ type: 'play', from: 5 });
    });
    const published: string[] = [];
    p.playback.subscribe((state) => published.push(state.kind + ' ' + state.cursor));
    p.playback.send({ type: 'stop' });
    expect([p.kind(), p.cursor()]).toEqual(['playing', 5]);
    expect(published).toEqual(['playing 5']);
  });

  it('may play again from a subscriber: nobody is told of an older state after a newer', () => {
    const p = player();
    const published: string[] = [];
    p.playback.subscribe((state) => {
      if (state.kind === 'stopped') p.playback.send({ type: 'play', from: 5 });
    });
    p.playback.send({ type: 'play', from: 2 });
    p.playback.subscribe((state) => published.push(state.kind + ' ' + state.cursor));
    p.playback.send({ type: 'stop' });
    expect(published).toEqual(['playing 5']);
  });

  it('may throw: it is warned, and the others are told', () => {
    const p = player();
    const listener = vi.fn();
    p.onNews(() => {
      throw new Error('app');
    });
    p.playback.subscribe(() => {
      throw new Error('subscriber');
    });
    p.playback.subscribe(listener);
    p.playback.send({ type: 'play', from: 2 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(p.kind()).toBe('playing');
  });

  it('is not told after it unsubscribed', () => {
    const p = player();
    const listener = vi.fn();
    const off = p.playback.subscribe(listener);
    p.playback.subscribe(listener);
    off();
    p.playback.send({ type: 'play' });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('what the engine said before a later call of ours', () => {
  it.each<[string, PlayEvent<string>, PlayEvent<string>, string]>([
    ['a play', { type: 'play', from: 5 }, { type: 'engineStopped' }, 'playing'],
    ['a pause', { type: 'pause' }, { type: 'enginePlayed', from: 4 }, 'paused'],
    ['a stop', { type: 'stop' }, { type: 'enginePlayed', from: 4 }, 'stopped'],
  ])('is not believed after %s', (_name, ours, engines, kind) => {
    const p = player();
    let isDone = false;
    p.onAfterEcho(() => {
      if (isDone) return;
      isDone = true;
      p.playback.send(ours);
      p.playback.send(engines);
    });
    p.playback.send({ type: 'play', from: 3 });
    expect(p.kind()).toBe(kind);
  });
});

describe('settled()', () => {
  it('asked for inside a call to the player waits for the play asked for there', async () => {
    const p = player({ isReady: false });
    p.playback.send({ type: 'play' });
    p.waits[0].resolve();
    await settle();
    let isSettled = false;
    p.onCall((name) => {
      if (name !== 'pause') return;
      p.playback.send({ type: 'play', from: 2 });
      void p.playback.settled().then(() => (isSettled = true));
    });
    p.playback.send({ type: 'pause' });
    await settle();
    expect([p.kind(), isSettled]).toEqual(['starting', false]);
    p.waits[1].resolve();
    await settle();
    expect([p.kind(), isSettled]).toEqual(['playing', true]);
  });

  it('asked for there resolves when nothing that was asked for changes anything', async () => {
    const p = player();
    p.playback.send({ type: 'play' });
    let isSettled = false;
    p.onCall((name) => {
      if (name === 'pause') void p.playback.settled().then(() => (isSettled = true));
    });
    p.playback.send({ type: 'pause' });
    await settle();
    expect(isSettled).toBe(true);
  });
});

describe('takes', () => {
  it('that end while a play asked for inside that call waits its turn leave that play', () => {
    const p = player({ isTakeRunning: true });
    p.playback.send({ type: 'play' });
    let isDone = false;
    p.onCall((name) => {
      if (name !== 'endTakes' || isDone) return;
      isDone = true;
      p.playback.send({ type: 'play', from: 4 });
    });
    p.playback.send({ type: 'stop' });
    expect([p.kind(), p.cursor()]).toEqual(['playing', 4]);
  });

  it('that end by themselves stop the playback; ended by us, that is no event', () => {
    const p = player({ isTakeRunning: true });
    p.playback.send({ type: 'play' });
    p.playback.send({ type: 'pause' });
    expect(p.calls).toEqual(['start 0', 'tell playing', 'silence 0', 'endTakes', 'tell stopped']);
    p.playback.send({ type: 'play' });
    p.playback.send({ type: 'takesEnded' });
    expect(p.kind()).toBe('stopped');
  });
});

describe('a play the app starts when it is told that a take ended', () => {
  it('goes on', () => {
    const p = player({ isTakeRunning: true });
    p.playback.send({ type: 'play' });
    p.onNews((news) => {
      if (news.what === 'stopped') p.playback.send({ type: 'play', from: 5 });
    });
    p.playback.send({ type: 'stop' });
    expect([p.kind(), p.cursor()]).toEqual(['playing', 5]);
    expect(p.calls.filter((call) => call.startsWith('start'))).toEqual(['start 0', 'start 5']);
  });
});

describe('reached', () => {
  it('ends a play at its end and nothing else', () => {
    const p = player();
    expect(p.playback.reached(9)).toBe(false);
    p.playback.send({ type: 'play', from: 2 });
    expect(p.playback.reached(9)).toBe(false);
    p.playback.send({ type: 'play', from: 2, end: 4 });
    expect(p.playback.reached(3.99)).toBe(false);
    expect(p.playback.reached(4)).toBe(true);
    expect([p.kind(), p.cursor()]).toEqual(['stopped', 2]);
  });
});

describe('settled', () => {
  it('resolves at once when no play waits', async () => {
    await expect(player().playback.settled()).resolves.toBeUndefined();
  });

  /** Settled yet, once every microtask has run. */
  const watch = (p: ReturnType<typeof player>) => {
    let isSettled = false;
    void p.playback.settled().then(() => {
      isSettled = true;
    });
    return async () => {
      await settle();
      return isSettled;
    };
  };

  it.each(['starts', 'is refused', 'is stopped'])(
    'resolves when the play that waits %s, and not before',
    async (how) => {
      const p = player({ isReady: false });
      p.playback.send({ type: 'play', from: 2 });
      const isSettled = watch(p);
      p.playback.send({ type: 'continuousPlayChanged' });
      p.playback.send({ type: 'seek', to: 3 });
      expect(await isSettled()).toBe(false);
      if (how === 'starts') p.waits[0].resolve();
      else if (how === 'is refused') p.waits[0].reject(new Error('no'));
      else p.playback.send({ type: 'stop' });
      expect(await isSettled()).toBe(true);
      expect(p.kind()).toBe(how === 'starts' ? 'playing' : 'stopped');
    }
  );

  it.each([
    { type: 'playerReplaced' },
    { type: 'playerSwapped' },
    { type: 'play', from: 5 },
  ] as const)('waits on after %o, for the play that waits then', async (event) => {
    const p = player({ isReady: false });
    p.playback.send({ type: 'play', from: 2 });
    const isSettled = watch(p);
    p.playback.send(event);
    p.waits[0].resolve();
    expect(await isSettled()).toBe(false);
    expect(p.kind()).toBe('starting');
    p.waits[1].resolve();
    expect(await isSettled()).toBe(true);
    expect(p.kind()).toBe('playing');
  });
});
