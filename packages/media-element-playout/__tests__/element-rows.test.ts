/**
 * Everything that can change where the audio element is or whether it plays, in
 * random order, against a small model: the playout's calls, the page's or a
 * media key's on the element, and the browser's (an end, a stall, a load that
 * pauses with no `pause`, a clock that settles late, a suspended AudioContext).
 * After every step the playout says what the model does, a silent playout goes
 * on saying exactly the time it rests at, and a play made on the element is
 * told from there. `ELEMENT_SEQUENCES` and `ELEMENT_SEED` run more by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaElementPlayout } from '../src/MediaElementPlayout';
import { FakeAudio } from '../../../scripts/testing/fake-audio.mjs';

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

function setup() {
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
  playout.addTrack({ source: 'a.mp3', audioContext: context as unknown as AudioContext });
  const element = FakeAudio.last;
  element.duration = LENGTH;
  const heard = { complete: 0, starts: [] as number[] };
  playout.setOnPlaybackComplete(() => void heard.complete++);
  playout.on('play', () => heard.starts.push(playout.getCurrentTime()));
  const answer = (isRefused: boolean) => {
    if (!isRefused) context.state = 'running';
    for (const wait of waits.splice(0)) {
      if (isRefused) wait.reject(new Error('refused'));
      else wait.resolve();
    }
  };
  return { playout, element, context, heard, answer };
}

type Mode = 'rest' | 'wait' | 'run';

/** What a listener of the playout should find. */
function createModel() {
  const m = {
    mode: 'rest' as Mode,
    at: 0,
    end: null as number | null,
    rate: 1,
    isSuspended: false,
    isStalled: false,
    complete: 0,
  };
  // At its end an element plays from 0.
  const start = (from: number, end: number | null) =>
    Object.assign(m, {
      mode: m.isSuspended ? 'wait' : 'run',
      at: from >= LENGTH && !m.isSuspended ? 0 : from,
      end,
    });
  const rest = (at: number, end: number | null) => Object.assign(m, { mode: 'rest', at, end });
  const complete = (at: number) => {
    rest(at, null);
    m.complete++;
  };
  const move = (to: number) => {
    m.at = to;
  };
  const outsidePlay = () => {
    if (m.at >= LENGTH) m.at = 0;
    start(m.at, m.end !== null && m.at < m.end ? m.end : null);
  };
  const load = (isOther: boolean) => {
    m.at = 0;
    m.rate = 1;
    if (isOther) m.end = null;
    if (m.mode === 'run') m.mode = 'rest';
  };
  return { m, start, rest, complete, move, outsidePlay, load };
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
  play: { real: (r, t) => r.playout.play(0, t), model: (o, t) => o.start(t, null) },
  playBounded: {
    real: (r, t, u) => r.playout.play(0, t, u),
    model: (o, t, u) => o.start(t, t + u),
  },
  pause: { real: (r) => r.playout.pause(), model: (o) => o.rest(o.m.at, o.m.end) },
  stop: { real: (r) => r.playout.stop(), model: (o) => o.rest(0, null) },
  resume: { real: (r) => r.playout.resume(), model: (o) => o.start(o.m.at, null) },
  seek: { real: (r, t) => r.playout.seekTo(t), model: (o, t) => o.move(t) },
  rate: {
    real: (r, _t, u) => r.playout.setPlaybackRate(u),
    model: (o, _t, u) => void (o.m.rate = u),
  },
  source: {
    real: (r) => void r.playout.setSource({ source: `own-${sources++}.mp3` }),
    model: (o) => o.rest(0, null),
  },
  // The page's, or a media key's.
  outsidePlay: {
    skip: isRunning,
    real: (r) => void r.element.play(),
    model: (o) => o.outsidePlay(),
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
      const to = FakeAudio.rounded(t + 0.01);
      // Within a millisecond it is the same place.
      if (Math.abs(to - o.m.at) > 0.001) o.move(to);
    },
  },
  outsideRate: {
    real: (r, _t, u) => void (r.element.playbackRate = u),
    model: (o, _t, u) => void (o.m.rate = u),
  },
  outsideLoad: { real: (r) => r.element.load(), model: (o) => o.load(false) },
  outsideSource: {
    real: (r) => void (r.element.src = `page-${sources++}.mp3`),
    model: (o) => o.load(true),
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
      if (o.m.mode === 'wait') o.start(o.m.at, o.m.end);
    },
  },
  refuse: {
    real: (r) => r.answer(true),
    model: (o) => {
      if (o.m.mode === 'wait') o.rest(o.m.at, null);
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
];

const TIMES = [0, 1, 2.123456789, 3, 5, 8];
const SPANS = [0.5, 1, 2, 4];

async function run(seed: number) {
  const random = randomOf(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  FakeAudio.settling = pick([0, 0.15]);
  FakeAudio.lag = pick([0, 0.0623]);
  FakeAudio.seekingDelay = pick([0, 5]);
  const real = setup();
  const { playout, heard, element } = real;
  const model = createModel();
  const { m } = model;
  const done: string[] = [];
  const names = Object.keys(STEPS);

  const advance = async (seconds: number) => {
    // Moved past the end of a bounded play, if it still runs when the task is over.
    if (m.mode === 'run' && m.end !== null && m.at >= m.end) model.complete(m.at);
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    if (m.mode !== 'run' || m.isStalled) return;
    m.at += seconds * m.rate;
    if (m.end === null || m.at + 0.01 * m.rate < m.end) return;
    if (heard.complete > m.complete || m.at >= m.end + 0.01 * m.rate) model.complete(m.end);
  };
  /** `isExact`: the audio is silent, so the time is the one it was asked for or was read at. */
  const compare = (isExact: boolean) => {
    const now = playout.getCurrentTime();
    const where = `seed ${seed}: ${done.join(', ')}`;
    expect([playout.isPlaying, heard.complete], where).toEqual([m.mode !== 'rest', m.complete]);
    expect(element.paused, where).toBe(m.mode !== 'run');
    expect(playout.playbackRate, where).toBe(m.rate);
    if (isExact) expect(now, where).toBe(m.at);
    else expect(Math.abs(now - m.at), `${where}: at ${now}, not ${m.at}`).toBeLessThan(0.3);
    m.at = now;
  };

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
      if (name === 'outsidePlay' && wasResting && isRunning(m)) toldFrom = m.at;
    }
    const wasSilentBefore = isSilent(m);
    await advance(SETTLE);
    if (toldFrom !== null) {
      // An own play just before it has a `play` event too: the first tells.
      expect(heard.starts[0], `seed ${seed}: ${done.join(', ')}: told`).toBe(toldFrom);
    }
    compare(wasSilentBefore);
    const wait = pick([0, 0, 0.4, 1.5]);
    done.push(`wait ${wait}`);
    const wasSilent = isSilent(m);
    await advance(wait);
    compare(wasSilent);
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
