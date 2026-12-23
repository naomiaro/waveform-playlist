import { describe, expect, it, vi } from 'vitest';
import { createPlayback, shownPhase } from '../playback';
import type { PlayEvent, PlayNews } from '../playback';
import { facts } from './playTable';

// Code of the app, and of the engine, that acts inside a call to the player or
// while it is told: whoever follows the news must end where the state and the
// audio are.

/** mulberry32. */
function randomOf(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a transport button shows from the news alone. */
function followedBy(shown: { phase: string; isStarting: boolean }, { what }: PlayNews) {
  if (what === 'seeked' || what === 'refused') return shown;
  if (what === 'starting') return { ...shown, isStarting: true };
  return { phase: what, isStarting: false };
}

async function runSeed(seed: number): Promise<string[]> {
  const random = randomOf(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const faults: string[] = [];
  const log: string[] = [];
  let position = 0;
  let isAudible = false;
  let isReady = true;
  let mayAct = 0;
  let shown = { phase: 'stopped', isStarting: false };

  const event = (): PlayEvent<string> =>
    pick<PlayEvent<string>>([
      { type: 'play', from: pick([0, 2, 5]) },
      { type: 'play' },
      { type: 'toggle' },
      { type: 'pause' },
      { type: 'stop' },
      { type: 'seek', to: pick([1, 3, 6]) },
      { type: 'playerReplaced' },
      { type: 'playerSwapped' },
    ]);
  /** The page calls the engine itself. */
  const engineCall = () => {
    const what = pick(['play', 'pause', 'stop'] as const);
    log.push('engine.' + what);
    if (what === 'play') {
      isAudible = true;
      position = pick([1, 4]);
      playback.send({ type: 'enginePlayed', from: position });
    } else {
      if (!isAudible) return;
      isAudible = false;
      playback.send({ type: what === 'pause' ? 'enginePaused' : 'engineStopped' });
    }
  };
  /** A listener of the page's, which may act; a few times for each step, or it never ends. */
  const listener = (chance: number, where: string) => {
    // Twice in one call: an engine event can then be older than a call of ours.
    for (let i = 0; i < 2; i++) {
      if (mayAct === 0 || random() > chance) return;
      mayAct--;
      log.push('in ' + where);
      if (random() < 0.4) engineCall();
      else send(event());
    }
  };
  const send = (sent: PlayEvent<string>) => {
    log.push(JSON.stringify(sent));
    playback.send(sent);
  };

  const playback = createPlayback<string>({
    now: () => facts({ isReady }),
    position: () => position,
    prepare: () => (random() < 0.2 ? Promise.reject(new Error('no')) : Promise.resolve()),
    start(from) {
      if (random() < 0.1) throw new Error('start');
      isAudible = true;
      position = from;
      playback.send({ type: 'enginePlayed', from });
      listener(0.3, 'start');
    },
    move(to) {
      position = to;
    },
    setEnd() {},
    pause() {
      isAudible = false;
      playback.send({ type: 'enginePaused' });
      listener(0.3, 'pause');
    },
    silence(at) {
      isAudible = false;
      position = at;
      playback.send({ type: 'engineStopped' });
      listener(0.3, 'silence');
    },
    place(at) {
      position = at;
    },
    endTakes() {},
    tell(news) {
      shown = followedBy(shown, news);
      log.push('told ' + news.what);
      listener(0.4, 'tell');
    },
  });
  playback.subscribe(() => listener(0.2, 'subscriber'));

  for (let i = 0; i < 25 && faults.length === 0; i++) {
    mayAct = 4;
    isReady = random() < 0.7;
    if (random() < 0.2) engineCall();
    else send(event());
    if (random() < 0.5) await new Promise((resolve) => setTimeout(resolve, 0));
    const state = playback.getSnapshot();
    const isStarting = state.kind === 'starting';
    if (shown.isStarting !== isStarting || (!isStarting && shown.phase !== shownPhase(state))) {
      faults.push('told ' + JSON.stringify(shown) + ', is ' + state.kind + ': ' + log.join('; '));
    }
    if (isAudible && state.kind !== 'playing' && state.kind !== 'starting') {
      faults.push('heard while ' + state.kind + ': ' + log.join('; '));
    }
    if (!isAudible && state.kind === 'playing') faults.push('silent: ' + log.join('; '));
  }
  return faults;
}

describe('code that acts inside a call or a notice', { timeout: 60_000 }, () => {
  it('leaves the news, the state and the audio agreeing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let seed = 1; seed <= 300; seed++) expect(await runSeed(seed)).toEqual([]);
    warn.mockRestore();
  });
});
