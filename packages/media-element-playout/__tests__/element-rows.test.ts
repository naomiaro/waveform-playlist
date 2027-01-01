/**
 * Everything that can change where the audio element is or whether it plays, in
 * random order, against a small model: the playout's calls, the page's or a
 * media key's on the element, and the browser's (an end, a stall, a load that
 * pauses with no `pause`, a clock that settles late, a suspended AudioContext).
 * After every step the playout says what the model does, a silent playout goes
 * on saying exactly the time it rests at, a play made on the element is told
 * from there, no refused start hangs, whatever the element has for a source, and
 * `on('play')` and `on('pause')` hear the element's events but those of a
 * question to the browser (core's `askToPlay`). `ELEMENT_SEQUENCES` and `ELEMENT_SEED` run more by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaElementPlayout } from '../src/MediaElementPlayout';
import { FakeAudio } from '../../../scripts/testing/fake-audio.mjs';

/** Whether what the element does now is part of a question. */
let isAsking = false;
vi.mock('@waveform-playlist/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@waveform-playlist/core')>();
  const askToPlay: typeof core.askToPlay = (element) => {
    isAsking = true;
    try {
      return core.askToPlay(element);
    } finally {
      isAsking = false;
    }
  };
  return { ...core, askToPlay };
});

const LENGTH = 100;
/** Seconds the events of a step, and a late clock, take. */
const SETTLE = 0.1;

function randomOf(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * What the element has at first. With nothing it can play the model knows it
 * not: only what the listeners hear is looked at, and that no refused play hangs.
 */
type Source = 'good' | 'none' | 'bad';

/** `isUnlocked`: no click now, but one has played the element before (WebKit): it is asked itself. */
function setup(first: Source, isUnlocked: boolean) {
  const waits: { resolve: () => void; reject: (e: Error) => void }[] = [];
  const node = () => ({
    connect() {},
    disconnect() {},
    gain: {
      value: 1,
      cancelScheduledValues() {},
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      setValueCurveAtTime() {},
    },
  });
  const context = {
    state: 'running',
    currentTime: 0,
    destination: {},
    createMediaElementSource: node,
    createGain: node,
    resume: () => new Promise<void>((resolve, reject) => waits.push({ resolve, reject })),
  };
  const playout = new MediaElementPlayout();
  const given = first === 'none' ? FakeAudio.withoutSource() : new FakeAudio('bad.mp3');
  const source = first === 'good' ? 'a.mp3' : (given as unknown as HTMLAudioElement);
  playout.addTrack({ source, audioContext: context as unknown as AudioContext });
  const element = first === 'good' ? FakeAudio.last : given;
  element.isUnlocked = isUnlocked;
  FakeAudio.isRefusing = isUnlocked;
  element.duration = LENGTH;
  const heard = {
    complete: 0,
    starts: [] as number[],
    /** What the listeners hear, and what the element sends outside a question. */
    told: [] as string[],
    sent: [] as string[],
  };
  let isOfQuestion = false;
  /** The events of questions that are on their way, each with the load it was sent after. */
  let asked: { name: string; load: number; isHeard: boolean }[] = [];
  /** The next `emptied` is taken for that of a load of the playout's own. */
  const loads = { isOwn: false };
  /** The page pauses the next play as it hears of it, before the playout does. */
  const page = { isPausing: false };
  const inOrder = element._inOrder.bind(element);
  element._inOrder = (name, before, delay) => {
    const isPaused = name === 'play' && page.isPausing;
    const event = isAsking ? { name, load: element._tasks, isHeard: false } : null;
    if (event) asked = [...asked, event];
    inOrder(
      name,
      () => {
        before?.();
        if (isPaused) element.pause();
        isOfQuestion = event !== null && !event.isHeard;
        asked = asked.filter((other) => other !== event);
      },
      delay
    );
  };
  for (const name of ['play', 'pause'] as const) {
    playout.on(name, () => heard.told.push(name));
    element.addEventListener(name, () => {
      if (!isOfQuestion) heard.sent.push(name);
      isOfQuestion = false;
      if (name === 'pause') forgive();
      if (halfUsed) asked = asked.filter((event) => event !== halfUsed);
      halfUsed = undefined;
    });
  }
  // What hiding a question costs. The first `play` and `pause` to come stand for
  // the question's. When a load removes those, as many real ones stay untold, and
  // no more, until the playout knows of the load.
  const isRemoved = ({ load }: { load: number }) => load !== element._tasks;
  const forgive = () => {
    const untold = heard.sent.length - heard.told.length;
    const removed = asked.filter(isRemoved);
    if (untold <= 0 || untold > removed.length) return;
    heard.sent = heard.sent.slice(0, heard.told.length);
    const used = removed.slice(0, untold);
    asked = asked.filter((event) => !used.includes(event));
  };
  /** The `pause` of a question whose `play` stood for one that the page has paused already. */
  let halfUsed: (typeof asked)[number] | undefined;
  /** The playout expects no event any more that a load has removed. */
  const forget = () => {
    forgive();
    asked = asked.filter((event) => !isRemoved(event));
  };
  element.addEventListener('emptied', () => {
    // Those of a question put after a load of the page, and before this event of
    // it, are heard: it could be a later load, which had removed them.
    if (!loads.isOwn) {
      forget();
      for (const event of asked) event.isHeard = true;
    }
    loads.isOwn = false;
  });
  element.addEventListener('loadstart', () => {
    const { length } = heard.sent;
    forgive();
    const next = asked.find(isRemoved);
    // The page's `pause` is still to come, and stays untold with its `play`.
    if (heard.sent.length < length && element.paused && next?.name === 'pause') halfUsed = next;
    asked = asked.filter((event) => event === halfUsed || !isRemoved(event));
  });
  playout.setOnPlaybackComplete(() => void heard.complete++);
  playout.on('play', () => heard.starts.push(playout.getCurrentTime()));
  const answer = (isRefused: boolean) => {
    if (!isRefused) context.state = 'running';
    for (const wait of waits.splice(0)) {
      if (isRefused) wait.reject(new Error('refused'));
      else wait.resolve();
    }
  };
  return { playout, element, context, heard, answer, loads, page, forget, forgive };
}

type Mode = 'rest' | 'wait' | 'run';

/** What a listener of the playout should find. */
function createModel() {
  const m = {
    mode: 'rest' as Mode,
    at: 0,
    /** `at` is a time that was asked for or read, not one the clock has run to. */
    isKnown: true,
    /** The page moved it as it ran: the playout may say the time it had noted, a rounding away. */
    isRounded: false,
    /** How far the clock can be off: each pause can settle it back. */
    slack: 0.3,
    /** How far the element can be past `at`: a play that the page paused late has run that long. */
    ahead: 0,
    end: null as number | null,
    rate: 1,
    isSuspended: false,
    isStalled: false,
    /** A load is on its way: the element takes a time as it is. */
    isLoading: false,
    /** It refuses other audio from the playout. */
    isPageElement: false,
    /** The play was asked for during it: the same audio loaded again does not end its wait. */
    isPlayOfLoad: false,
    /** A seek of the running play has asked for the suspended context. */
    isAsked: false,
    complete: 0,
  };
  const be = (mode: Mode, at: number, end: number | null) =>
    Object.assign(m, { mode, at, end, isKnown: m.isKnown || at !== m.at });
  // At its end an element plays from 0.
  const start = (from: number, end: number | null) =>
    be(m.isSuspended ? 'wait' : 'run', from >= LENGTH && !m.isSuspended ? 0 : from, end);
  const rest = (at: number, end: number | null) => {
    if (m.mode === 'run') m.slack += 0.15;
    be('rest', at, end);
  };
  const ownStart = (from: number, end: number | null) => {
    start(from, end);
    m.isPlayOfLoad = m.isLoading;
  };
  const complete = (at: number) => {
    rest(at, null);
    m.complete++;
  };
  const move = (to: number) => {
    m.at = to;
    m.ahead = 0;
    m.isKnown = true;
    m.isRounded = false;
  };
  const seek = (to: number) => {
    move(to);
    if (m.mode === 'run' && m.isSuspended) m.isAsked = true;
  };
  const outsidePlay = () => {
    if (m.at >= LENGTH) m.at = 0;
    start(m.at, m.end !== null && m.at < m.end ? m.end : null);
  };
  const load = () => {
    m.rate = 1;
    m.isPlayOfLoad = false;
    // The element keeps a time given with nothing loaded.
    rest(m.isLoading ? m.at : 0, null);
    m.isLoading = true;
  };
  const loadAgain = () => {
    if (m.mode === 'wait' && m.isPlayOfLoad) m.rate = 1;
    else load();
  };
  return { m, start, ownStart, seek, loadAgain, rest, complete, move, outsidePlay, load };
}

type Real = ReturnType<typeof setup>;
type Model = ReturnType<typeof createModel>;
interface Step {
  /** Not possible now. */
  skip?(m: Model['m']): boolean;
  real(real: Real, t: number, u: number): void;
  model(model: Model, t: number, u: number): void;
}

const isRunning = (m: Model['m']) => m.mode === 'run';
const isSilent = (m: Model['m']) => m.mode !== 'run';
let sources = 0;

const STEPS: Record<string, Step> = {
  // The playout's.
  play: { real: (r, t) => r.playout.play(0, t), model: (o, t) => o.ownStart(t, null) },
  playBounded: {
    real: (r, t, u) => r.playout.play(0, t, u),
    model: (o, t, u) => o.ownStart(t, t + u),
  },
  pause: { real: (r) => r.playout.pause(), model: (o) => o.rest(o.m.at, o.m.end) },
  stop: { real: (r) => r.playout.stop(), model: (o) => o.rest(0, null) },
  // Refused at the question, with the context pending, or at the play itself.
  playRefused: {
    skip: isRunning,
    real: (r, t) => {
      const { isRefusing } = FakeAudio;
      const { isUnlocked } = r.element;
      FakeAudio.isRefusing = true;
      r.element.isUnlocked = false;
      r.playout.play(0, t);
      FakeAudio.isRefusing = isRefusing;
      r.element.isUnlocked = isUnlocked;
    },
    model: (o, t) => o.rest(t, null),
  },
  resume: { real: (r) => r.playout.resume(), model: (o) => o.ownStart(o.m.at, null) },
  seek: { real: (r, t) => r.playout.seekTo(t), model: (o, t) => o.seek(t) },
  rate: {
    real: (r, _t, u) => r.playout.setPlaybackRate(u),
    model: (o, _t, u) => void (o.m.rate = u),
  },
  source: {
    skip: (m) => m.isPageElement,
    real: (r) => {
      r.playout.setSource({ source: `own-${sources++}.mp3` });
      r.forget();
      r.loads.isOwn = true;
    },
    model: (o) => {
      const { rate } = o.m;
      o.load();
      o.move(0);
      o.m.rate = rate;
    },
  },
  // The page's, or a media key's.
  outsidePlay: {
    skip: isRunning,
    real: (r) => void r.element.play().catch(() => {}),
    model: (o) => o.outsidePlay(),
  },
  /**
   * Both in one task: it never runs. A play that waits for the context goes on
   * waiting, and a paused bounded play keeps its end.
   */
  outsidePlayPause: {
    skip: isRunning,
    real: (r) => {
      r.element.play().catch(() => {});
      r.element.pause();
    },
    model: (o) => {
      // Any `play()` moves an element at its end to 0.
      if (o.m.at >= LENGTH) o.move(0);
    },
  },
  /** The pause comes with the `play` event, so after a `loadstart` of the same task is on its way. */
  outsidePlayPausedLater: {
    skip: isRunning,
    real: (r) => {
      r.page.isPausing = true;
      r.element.play().catch(() => {});
      r.page.isPausing = false;
    },
    model: (o) => {
      STEPS.outsidePlayPause.model(o, 0, 0);
      o.m.ahead += SETTLE * o.m.rate;
    },
  },
  outsidePause: {
    skip: isSilent,
    real: (r) => r.element.pause(),
    model: (o) => o.rest(o.m.at, o.m.end),
  },
  outsideSeek: {
    // The page's time is known as the element took it.
    real: (r, t) => void (r.element.currentTime = t + 0.01),
    model: (o, t) => {
      const to = o.m.isLoading ? t + 0.01 : FakeAudio.rounded(t + 0.01);
      // Within a millisecond it is the same place.
      if (Math.abs(to - o.m.at) <= 0.001) return;
      o.move(to);
      o.m.isRounded = o.m.mode === 'run';
    },
  },
  outsideRate: {
    real: (r, _t, u) => void (r.element.playbackRate = u),
    model: (o, _t, u) => void (o.m.rate = u),
  },
  outsideLoad: {
    real: (r) => r.element.load(),
    model: (o) => o.loadAgain(),
  },
  outsideSource: {
    real: (r) => void (r.element.src = `page-${sources++}.mp3`),
    model: (o) => o.load(),
  },
  // The browser's.
  end: {
    skip: isSilent,
    real: (r) => r.element.end(),
    model: (o) => o.complete(LENGTH),
  },
  stall: {
    real: (r) => r.element.stall(true),
    model: (o) => void (o.m.isStalled = true),
  },
  loaded: {
    real: (r) => r.element.stall(false),
    model: (o) => void (o.m.isStalled = false),
  },
  suspend: {
    real: (r) => void (r.context.state = 'suspended'),
    model: (o) => void (o.m.isSuspended = true),
  },
  answer: {
    real: (r) => r.answer(false),
    model: (o) => {
      o.m.isSuspended = false;
      o.m.isAsked = false;
      if (o.m.mode === 'wait') o.start(o.m.at, o.m.end);
    },
  },
  refuse: {
    real: (r) => r.answer(true),
    model: (o) => {
      if (o.m.mode === 'wait' || (o.m.mode === 'run' && o.m.isAsked)) o.rest(o.m.at, null);
      o.m.isAsked = false;
    },
  },
};

/** Steps that come in one task. */
const TOGETHER = [
  ['play', 'pause'],
  ['playBounded', 'pause', 'outsidePlay'],
  ['pause', 'outsidePlay'],
  ['pause', 'outsideSeek', 'outsidePlay'],
  ['stop', 'outsidePlay'],
  ['outsideSeek', 'outsidePlay'],
  ['outsideSeek', 'outsidePause'],
  ['outsideSeek', 'pause'],
  ['outsideSeek', 'resume'],
  ['source', 'seek'],
  ['source', 'playBounded'],
  ['source', 'playBounded', 'pause'],
  ['source', 'outsidePlay'],
  ['outsideSource', 'outsidePlay'],
  ['outsideSource', 'outsideSeek'],
  ['outsideLoad', 'outsidePlay'],
  ['outsideLoad', 'playBounded'],
  ['outsideSource', 'playBounded', 'pause'],
  ['source', 'seek', 'outsidePlay'],
  ['suspend', 'seek'],
  ['suspend', 'seek', 'seek', 'refuse'],
  ['suspend', 'play', 'answer'],
  ['suspend', 'play', 'outsidePlay', 'outsidePause'],
  ['suspend', 'play', 'outsideLoad', 'answer', 'outsidePlay'],
  ['suspend', 'play', 'source', 'play'],
  ['suspend', 'source', 'play', 'outsideLoad', 'outsidePlay'],
  ['suspend', 'source', 'play', 'answer', 'outsideLoad', 'outsidePlay'],
  ['suspend', 'source', 'play', 'outsideSource', 'outsidePlayPause'],
  ['suspend', 'source', 'play', 'outsideSource', 'outsidePlayPausedLater'],
  ['suspend', 'outsidePlay', 'playRefused'],
  ['rate', 'outsideSource', 'outsideLoad'],
  ['outsideRate', 'outsideLoad', 'outsideLoad', 'playBounded'],
  ['outsideLoad', 'seek'],
  ['outsideLoad', 'play', 'outsideRate'],
  ['outsideSource', 'playBounded', 'outsideRate'],
  ['source', 'playBounded', 'outsideRate'],
  ['outsideLoad', 'playBounded', 'rate'],
  ['outsideLoad', 'play', 'outsideLoad'],
  ['outsideLoad', 'playBounded', 'outsideSource'],
  ['outsideSource', 'play', 'outsideLoad', 'rate'],
  ['outsideLoad', 'play', 'outsideSource', 'outsidePlay'],
  ['outsideLoad', 'play', 'outsideLoad', 'playBounded'],
];

/** What is done to an element before it has a source that it can play. The rest starts from a stop. */
const BEFORE_SOURCE = [
  'play',
  'playRefused',
  'pause',
  'stop',
  'seek',
  'outsidePlay',
  'outsidePlayPause',
  'outsidePlayPausedLater',
  'outsidePause',
  'outsideSource',
  'answer',
];

const TIMES = [0, 1, 2.123456789, 3, 5, 8];
const SPANS = [0.5, 1, 2, 4];

async function run(seed: number) {
  const random = randomOf(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  FakeAudio.settling = pick([0, 0.15]);
  FakeAudio.lag = pick([0, 0.0623]);
  FakeAudio.seekingDelay = pick([0, 5]);
  FakeAudio.isAnsweringLate = pick([false, true]);
  FakeAudio.isAnsweringTogether = pick([false, true]);
  const isUnlocked = random() < 0.5;
  // Firefox asks for a click on the page, never on the element.
  const isFirefox = !isUnlocked && random() < 0.5;
  FakeAudio.isEmptyAtOnce = isFirefox;
  FakeAudio.isFailureFirst = isFirefox;
  const first = pick<Source>(['good', 'good', 'good', 'none', 'bad']);
  const real = setup(first, isUnlocked);
  const { playout, heard, element } = real;
  const model = createModel();
  const { m } = model;
  const done: string[] = [];
  const names = Object.keys(STEPS);

  const advance = async (seconds: number) => {
    if (seconds === 0) return;
    // Moved past the end of a bounded play, if it still runs when the task is over.
    if (m.mode === 'run' && m.end !== null && m.at >= m.end) {
      model.complete(m.at);
      m.isKnown = false;
    }
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    m.isLoading = false;
    m.isPlayOfLoad = false;
    if (m.mode !== 'run') return;
    m.isKnown = false;
    if (m.isStalled) return;
    m.at += seconds * m.rate;
    if (m.end === null || m.at + 0.01 * m.rate + m.ahead < m.end) return;
    // An element that was played on after its clock had settled back is behind.
    const latest = m.end + 0.01 * m.rate + FakeAudio.settling;
    if (heard.complete > m.complete || m.at >= latest) {
      model.complete(m.end);
      m.isKnown = false;
      return;
    }
    // Too near its end for the model to say on which side it is.
    m.at = playout.getCurrentTime();
  };
  /** Whether it plays, which can be asked without the time being read. */
  const comparePlays = () => {
    const where = `seed ${seed}: ${done.join(', ')}`;
    expect([playout.isPlaying, heard.complete], where).toEqual([m.mode !== 'rest', m.complete]);
  };
  /** A time that is known is the one to the last digit. Not read after every step: a pause reads it then. */
  const compare = () => {
    comparePlays();
    const where = `seed ${seed}: ${done.join(', ')}`;
    real.forgive();
    expect(heard.told, where).toEqual(heard.sent);
    expect(element.paused, where).toBe(m.mode !== 'run');
    expect(playout.playbackRate, where).toBe(m.rate);
    if (random() < 0.4) return;
    const now = playout.getCurrentTime();
    if (m.isKnown && m.isRounded) expect(Math.abs(now - m.at), where).toBeLessThan(1e-6);
    else if (m.isKnown) expect(now, where).toBe(m.at);
    else
      expect(Math.abs(now - m.at), `${where}: at ${now}, not ${m.at}`).toBeLessThan(
        m.slack + m.ahead
      );
    m.at = now;
    // A silent element is not read again: what it has settled back shows at the next play.
    if (m.mode === 'run') Object.assign(m, { slack: 0.3, ahead: 0 });
    m.isKnown = m.mode !== 'run';
    m.isRounded = false;
  };

  if (first !== 'good') {
    m.isPageElement = true;
    real.context.state = 'suspended';
    for (let i = 0; i < 10; i++) {
      const name = pick(BEFORE_SOURCE);
      done.push(`${first}: ${name}`);
      STEPS[name].real(real, pick(TIMES), 1);
      if (random() < 0.1) {
        done.push('bad source');
        element.src = `bad-${sources++}.mp3`;
        STEPS.playRefused.real(real, 1, 0);
      }
      if (random() < 0.3) {
        done.push('taken');
        element.takeSource();
      }
      await vi.advanceTimersByTimeAsync(pick([0, 0, 1, 100]));
      if (name === 'playRefused') {
        await vi.advanceTimersByTimeAsync(1);
        // It says so, or the page plays the element.
        expect(playout.isPlaying && element.paused, `seed ${seed}: ${done.join(', ')}`).toBe(false);
      }
    }
    STEPS.outsideSource.real(real, 0, 0);
    await vi.advanceTimersByTimeAsync(100);
    real.answer(false);
    playout.stop();
    await vi.advanceTimersByTimeAsync(100);
    real.forgive();
    expect(heard.told, `seed ${seed}: ${done.join(', ')}`).toEqual(heard.sent);
    heard.complete = 0;
  }

  for (let i = 0; i < 25; i++) {
    let toldFrom: number | null = null;
    heard.starts = [];
    for (const name of random() < 0.35 ? pick(TOGETHER) : [pick(names)]) {
      const step = STEPS[name];
      if (step.skip?.(m)) continue;
      const [t, u] = [pick(TIMES), pick(SPANS)];
      done.push(`${name}(${t}, ${u})`);
      const wasResting = m.mode === 'rest';
      step.real(real, t, u);
      step.model(model, t, u);
      if (name === 'outsidePlay' && wasResting && isRunning(m) && m.isKnown) toldFrom = m.at;
    }
    await advance(SETTLE);
    if (toldFrom !== null) {
      // An own play just before it has a `play` event too: the first tells.
      expect(heard.starts[0], `seed ${seed}: ${done.join(', ')}: told`).toBe(toldFrom);
    }
    compare();
    const wait = pick([0, 0, 0.4, 1.5]);
    done.push(`wait ${wait}`);
    await advance(wait);
    compare();
  }
  playout.dispose();
}

describe('the element, and what the playout says of it', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Audio', FakeAudio);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    FakeAudio.isRefusing = false;
    FakeAudio.isRunning = true;
    FakeAudio.rounded = (time) => Math.floor(time * 1e6) / 1e6;
  });
  afterEach(() => {
    FakeAudio.isRunning = false;
    FakeAudio.settling = 0;
    FakeAudio.lag = 0;
    FakeAudio.seekingDelay = 0;
    FakeAudio.isAnsweringLate = false;
    FakeAudio.isAnsweringTogether = false;
    FakeAudio.isEmptyAtOnce = false;
    FakeAudio.isFailureFirst = false;
    FakeAudio.isRefusing = false;
    FakeAudio.rounded = (time) => time;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('agree after every step of random sequences', async () => {
    const first = Number(process.env.ELEMENT_SEED ?? 1);
    const count = Number(process.env.ELEMENT_SEQUENCES ?? 300);
    for (let seed = first; seed < first + count; seed++) await run(seed);
  }, 600_000);
});
