/**
 * Random sequences of what a user, an app and a player can do to playback, and
 * a small player that does them through core's `createPlayback` (#1341). The
 * tests of browser and dawcore run the same sequence on their real player and
 * compare after every step: `comparePlayers`.
 */

const TIMES = [0, 1, 2, 3, 4, 5, 6, 8];

/** Random numbers from 0 to 1, the same for the same seed (mulberry32). */
export function randomOf(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The steps, each with how often it comes. `only` keeps those a player has;
 * without it there is none of what a page or a media key does to an audio
 * element, `outside…`.
 */
const STEPS = [
  [4, 'play', (r) => ({ from: r.chance(0.6) ? undefined : r.time() })],
  [2, 'playRange', (r) => ({ from: r.time(), end: r.time() })],
  [3, 'playAnnotation', (r) => ({ id: r.pick(['a', 'b']) })],
  [2, 'toggle', () => ({})],
  [4, 'pause', () => ({})],
  [3, 'stop', () => ({})],
  [3, 'seek', (r) => ({ to: r.time() })],
  [3, 'select', (r) => ({ start: r.time(), end: r.time() })],
  [6, 'advance', (r) => ({ by: r.pick([0.25, 0.5, 1, 2]) })],
  [2, 'suspend', () => ({})],
  [4, 'answer', () => ({})],
  [1, 'refuse', () => ({})],
  [1, 'enginePlay', (r) => ({ from: r.time() })],
  [3, 'outsidePlay', () => ({})],
  [2, 'outsideSeek', (r) => ({ to: r.time() })],
  [1, 'outsideLoad', () => ({})],
  [1, 'outsideLoadPlay', () => ({})],
  [1, 'enginePause', () => ({})],
  [1, 'engineStop', () => ({})],
  [1, 'throwNext', (r) => ({ on: r.pick(['play', 'seek', 'pause', 'stop']) })],
  [2, 'takeBegin', () => ({})],
  [1, 'takeEnd', () => ({})],
  [2, 'editAnnotation', (r) => ({ end: r.pick([2.5, 4, 5]) })],
  [2, 'continuous', (r) => ({ on: r.chance(0.5) })],
  [1, 'loop', (r) => ({ on: r.chance(0.5) })],
  [1, 'replace', () => ({})],
];

/** The steps of the sequence `seed`. */
export function playSequence(seed, { length = 14, only } = {}) {
  const random = randomOf(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const r = { pick, time: () => pick(TIMES), chance: (p) => random() < p };
  const kinds = STEPS.filter(([, name]) =>
    only ? only.includes(name) : !name.startsWith('outside')
  ).flatMap((step) => Array(step[0]).fill(step));
  return Array.from({ length }, () => {
    const [, name, args] = pick(kinds);
    return { name, ...args(r) };
  });
}

/** How each annotation begins. */
export const SEQUENCE_ANNOTATIONS = { a: { start: 2, end: 5 }, b: { start: 5, end: 8 } };

/**
 * A player with no sound: core's `createPlayback` over a position, a flag and
 * an audio context that answers when it is told to. `replaced` is the event a
 * new engine or element is for this player. `run()` returns false for a step
 * that is not possible now, which the real player must then skip too.
 * `endsAtSelection`: a play made on the element stops at the end of the
 * selection it starts in, as one of the Play button does.
 */
export function createModelPlayer(
  createPlayback,
  { replaced = 'playerGone', endsAtSelection = false } = {}
) {
  let position = 0;
  let isAudible = false;
  let end;
  let isInitialised = false;
  let isSuspended = false;
  let waits = [];
  let takes = 0;
  let isLooping = false;
  let isContinuous = false;
  let selection = { start: 0, end: 0 };
  let annotations = SEQUENCE_ANNOTATIONS;
  let armed = null;
  let news = [];

  const mayThrow = (call) => {
    if (armed !== call) return;
    armed = null;
    throw new Error('the player threw on ' + call);
  };
  const playback = createPlayback({
    position: () => position,
    now: () => ({
      isReady: isInitialised && !isSuspended,
      canPlay: true,
      isTakeRunning: takes > 0,
      isLooping,
      selection,
      annotation: (id) => annotations[id],
      isContinuous: () => isContinuous,
    }),
    prepare: () => {
      if (!isSuspended) {
        isInitialised = true;
        return Promise.resolve();
      }
      return new Promise((resolve, reject) => {
        waits = [...waits, { resolve, reject }];
      });
    },
    start(from, to) {
      // An engine that plays is stopped first.
      if (isAudible) {
        isAudible = false;
        mayThrow('stop');
      }
      mayThrow('play');
      isAudible = true;
      position = from;
      end = to;
    },
    move(to, nextEnd) {
      mayThrow('seek');
      position = to;
      end = nextEnd;
    },
    setEnd(next) {
      end = next;
    },
    pause() {
      isAudible = false;
      mayThrow('pause');
    },
    silence(at) {
      isAudible = false;
      mayThrow('stop');
      position = at;
    },
    place(at) {
      position = at;
    },
    endTakes() {
      takes = 0;
    },
    tell(told) {
      news = [...news, told.what];
    },
  });
  const { send } = playback;
  const isActive = () => ['playing', 'starting'].includes(playback.getSnapshot().kind);

  const playedOutside = (from) => {
    isAudible = true;
    position = from;
    end = undefined;
    const isInside = from >= selection.start && from < selection.end;
    send({
      type: 'enginePlayed',
      from,
      end: endsAtSelection && isInside ? selection.end : undefined,
    });
  };

  /** The page loads the element: what played or was paused is over. */
  const loadedOutside = () => {
    if (playback.getSnapshot().kind !== 'stopped') send({ type: 'audioChanged' });
    else send({ type: 'seek', to: 0 });
    isAudible = false;
    position = 0;
  };

  const steps = {
    play: ({ from }) => send({ type: 'play', from }),
    playRange: ({ from, end: to }) => send({ type: 'play', from, end: to }),
    playAnnotation: ({ id }) =>
      send({ type: 'playAnnotation', annotation: id, ...annotations[id] }),
    toggle: () => send({ type: 'toggle' }),
    pause: () => send({ type: 'pause' }),
    stop: () => send({ type: 'stop' }),
    seek: ({ to }) => send({ type: 'seek', to }),
    select: ({ start, end: to }) => {
      if (takes > 0) return;
      selection = { start: Math.min(start, to), end: Math.max(start, to) };
      send({ type: 'select', ...selection });
    },
    advance: ({ by }) => {
      if (!isAudible) return;
      position = end === undefined ? position + by : Math.min(position + by, end);
      // The engine ends the play itself: a throw there is not a refused play.
      if (position === end && armed === 'stop') armed = null;
      playback.reached(position);
    },
    suspend: () => {
      isSuspended = true;
    },
    answer: () => {
      isSuspended = false;
      if (waits.length > 0) isInitialised = true;
      for (const wait of waits) wait.resolve();
      waits = [];
    },
    refuse: () => {
      for (const wait of waits) wait.reject(new Error('the context refused'));
      waits = [];
    },
    // A call of the page's own that throws is the page's to catch.
    enginePlay: ({ from }) => {
      if (!isInitialised || isSuspended) return false;
      if (armed === 'play' || (armed === 'stop' && isAudible)) return false;
      playedOutside(from);
    },
    outsidePlay: () => {
      if (isAudible) return false;
      playedOutside(position);
    },
    outsideSeek: ({ to }) => {
      const { cursor } = playback.getSnapshot();
      position = to;
      if (isAudible) playback.reached(position);
      // One to where it is moves nothing: Stop returns to where the play began.
      else if (to !== cursor) send({ type: 'seek', to });
    },
    outsideLoad: loadedOutside,
    outsideLoadPlay: () => {
      loadedOutside();
      playedOutside(0);
    },
    enginePause: () => {
      if (armed === 'pause') return false;
      isAudible = false;
      send({ type: 'enginePaused' });
    },
    engineStop: () => {
      // The engine goes back to its own start: nothing says where that is for
      // an engine nobody played.
      if (!isAudible || armed === 'stop') return false;
      isAudible = false;
      send({ type: 'engineStopped' });
    },
    throwNext: ({ on }) => {
      armed = on;
    },
    takeBegin: () => {
      if (takes > 0 || isActive()) return false;
      takes = 1;
      send({ type: 'takeBegan' });
    },
    takeEnd: () => {
      if (takes === 0) return false;
      takes = 0;
      send({ type: 'takesEnded' });
    },
    editAnnotation: ({ end: to }) => {
      annotations = { ...annotations, a: { ...annotations.a, end: to } };
      send({ type: 'annotationsChanged' });
    },
    continuous: ({ on }) => {
      isContinuous = on;
      send({ type: 'continuousPlayChanged' });
    },
    loop: ({ on }) => {
      isLooping = on;
    },
    replace: () => {
      if (replaced === 'playerGone') {
        // The element disposes of its engine itself: a throw there refuses no
        // play, and the loop was that engine's.
        armed = null;
        isLooping = false;
      }
      isInitialised = false;
      waits = [];
      // A play that goes on asks the next engine at once.
      send({ type: replaced });
      armed = null;
      // The one that left is disposed of, which silences it.
      isAudible = false;
      position = playback.getSnapshot().cursor;
    },
  };

  return {
    playback,
    run: (step) => steps[step.name](step) !== false,
    /** What playback looks like from outside, and what was told since the last look. */
    look() {
      const state = playback.getSnapshot();
      const told = news;
      news = [];
      const shows = state.kind === 'starting' ? state.shows : state.kind;
      return {
        state: {
          isPlaying: shows === 'playing',
          isPaused: shows === 'paused',
          isStarting: state.kind === 'starting',
          time: state.kind === 'playing' ? position : state.cursor,
          isAudible,
          end: isAudible ? end : undefined,
          takes,
        },
        news: told,
      };
    },
  };
}

/**
 * The audio behind an editor, kept when the editor gets another adapter: each
 * `newAdapter()` is one of `makeAdapter()` whose clock and context the test
 * drives. It counts for the rules of the real ones: a play before `init()`
 * throws, and one with an end stops there and says so.
 */
export function createSequenceAudio(makeAdapter) {
  let position = 0;
  let isAudible = false;
  let end;
  let isInitialised = false;
  let armed = null;
  let waits = [];
  let onEnded = null;
  let current = null;
  const context = { state: 'running' };
  const mayThrow = (call) => {
    if (armed !== call) return;
    armed = null;
    throw new Error('the adapter threw on ' + call);
  };
  const newAdapter = () => {
    const adapter = makeAdapter();
    isInitialised = false;
    isAudible = false;
    armed = null;
    waits = [];
    position = 0;
    Object.defineProperty(adapter.audioContext, 'state', { get: () => context.state });
    current = adapter;
    return Object.assign(adapter, {
      init: () => {
        if (context.state === 'running') {
          isInitialised = true;
          return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
          waits = [...waits, { resolve, reject }];
        });
      },
      play: (from, to) => {
        // As Tone's adapter does.
        if (!isInitialised) throw new Error('play() before init()');
        mayThrow('play');
        isAudible = true;
        position = from;
        end = to;
      },
      setPlayEnd: (to) => {
        end = to;
      },
      pause: () => {
        isAudible = false;
        mayThrow('pause');
      },
      stop: () => {
        isAudible = false;
        mayThrow('stop');
      },
      seek: (to) => {
        if (isAudible) mayThrow('seek');
        position = to;
      },
      dispose: () => {
        // A later adapter may already play.
        if (current === adapter) isAudible = false;
      },
      getCurrentTime: () => position,
      isPlaying: () => isAudible,
      onPlaybackEnded: (callback) => {
        onEnded = callback;
      },
    });
  };
  return {
    newAdapter,
    look: () => ({ isAudible, end: isAudible ? end : undefined }),
    advance(by) {
      if (!isAudible) return;
      position = end === undefined ? position + by : Math.min(position + by, end);
      if (position !== end) return;
      isAudible = false;
      // The engine stops itself for this, where nobody could catch a throw.
      if (armed === 'stop') armed = null;
      onEnded?.();
    },
    suspend() {
      context.state = 'suspended';
    },
    answer() {
      context.state = 'running';
      if (waits.length > 0) isInitialised = true;
      for (const wait of waits) wait.resolve();
      waits = [];
    },
    refuse() {
      for (const wait of waits) wait.reject(new Error('the context refused'));
      waits = [];
    },
    arm(call) {
      armed = call;
    },
  };
}

const stepText = ({ name, ...args }) =>
  name + (Object.keys(args).length > 0 ? ' ' + JSON.stringify(args) : '');

/**
 * Runs a sequence on the model and on `player` (`run(step)`, `look()`), and
 * returns the differences: `''` or a text for each. A difference of the state
 * ends the sequence, one of what was told does not.
 */
export async function comparePlayers(sequence, model, player) {
  const differences = [];
  const done = [];
  for (const step of sequence) {
    const before = model.playback.getSnapshot().kind;
    if (!model.run(step)) continue;
    await player.run(step);
    done.push(stepText(step));
    const expected = model.look();
    const actual = player.look();
    for (const part of ['news', 'state']) {
      const [want, got] = [JSON.stringify(expected[part]), JSON.stringify(actual[part])];
      if (want === got) continue;
      differences.push({ step: step.name, before, part, want, got, done: done.join('; ') });
      if (part === 'state') return differences;
    }
  }
  return differences;
}
