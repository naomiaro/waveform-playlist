/**
 * Random sequences of what a user and an app can do to the selected track and
 * to the tracks, with the editor on the page and out of sight (React: a hidden
 * `<Activity>`; `<daw-editor>`: out of the page), and a model of which track is
 * then selected (#1039). The tests of browser and dawcore run the same
 * sequence on their real editor and compare after every step:
 * `compareSelections`.
 *
 * Not in the list, since the editors differ there on purpose: choosing an id
 * no track has, which React's setter takes and dawcore's refuses.
 */
import { randomOf } from './play-sequences.mjs';

const IDS = ['a', 'b', 'c', 'd', 'e'];

/** The tracks a sequence starts with. */
export const SEQUENCE_TRACK_IDS = ['a', 'b', 'c'];

/**
 * Sequences written out, which the random ones seldom reach: a track that
 * `setTracks` dropped in sight comes back by a Redo.
 */
export const FIXED_SELECTION_SEQUENCES = [
  [
    { name: 'choose', id: 'b' },
    { name: 'setTracksWithout', id: 'b' },
    { name: 'leave' },
    { name: 'add', id: 'b', undoable: true },
    { name: 'undo' },
    { name: 'comeBack', withEngine: true },
    { name: 'redo' },
  ],
  // An app that answers a change by taking the selected track away (#1376).
  ...[
    { name: 'add', id: 'd' },
    { name: 'setTracksWithout', id: 'c' },
    { name: 'volume', id: 'a' },
    { name: 'reorder', id: 'a' },
    { name: 'remove', id: 'c' },
  ].flatMap((change) =>
    [
      { name: 'remove', id: 'b' },
      { name: 'rename', id: 'b', to: 'e' },
      // Not a removal: `setTracks` keeps the selection.
      { name: 'setTracksWithout', id: 'b' },
    ].map((answer) => [
      { name: 'choose', id: 'b' },
      { name: 'answered', change, answer },
    ])
  ),
  // The answer brings the selected track back.
  [
    { name: 'choose', id: 'b' },
    { name: 'answered', change: { name: 'remove', id: 'b' }, answer: { name: 'add', id: 'b' } },
  ],
  [
    { name: 'choose', id: 'b' },
    { name: 'answered', change: { name: 'rename', id: 'b', to: 'e' }, answer: { name: 'undo' } },
  ],
];

/** The changes of the tracks, which can also be the answer to another one. */
const EDITS = [
  [2, 'remove', (r) => ({ id: r.id(), undoable: r.chance(0.5) })],
  [2, 'add', (r) => ({ id: r.id(), undoable: r.chance(0.5) })],
  [1, 'undo', () => ({})],
  [1, 'redo', () => ({})],
  [1, 'rename', (r) => ({ id: r.id(), to: r.id() })],
  [2, 'setTracksWithout', (r) => ({ id: r.id() })],
  [1, 'setTracksBack', () => ({})],
  [1, 'volume', (r) => ({ id: r.id() })],
  [1, 'reorder', (r) => ({ id: r.id() })],
];

/** The steps, each with how often it comes. */
const STEPS = [
  [4, 'choose', (r) => ({ id: r.id() })],
  [1, 'chooseAgain', () => ({})],
  [1, 'chooseNone', () => ({})],
  [2, 'chooseAfterEvent', (r) => ({ id: r.id() })],
  [1, 'eventEnds', () => ({})],
  ...EDITS,
  [5, 'answered', (r) => ({ change: r.edit(), answer: r.edit() })],
  [2, 'leave', () => ({})],
  [3, 'comeBack', (r) => ({ withEngine: r.chance(0.7) })],
  [1, 'newEngine', () => ({})],
];

/** The steps of the sequence `seed`. */
export function selectionSequence(seed, { length = 40 } = {}) {
  const random = randomOf(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const oneOf = (steps) => {
    const [, name, args] = pick(steps.flatMap((step) => Array(step[0]).fill(step)));
    return { name, ...args(r) };
  };
  const r = { id: () => pick(IDS), chance: (p) => random() < p, edit: () => oneOf(EDITS) };
  return Array.from({ length }, () => oneOf(STEPS));
}

/**
 * An app that answers a change of the tracks with another one. Call it before
 * the editor is given the arrangement: an app that subscribes first is told
 * first, and its answer is then in the arrangement when the editor hears of
 * the change it answers.
 */
export function createAnswers(arrangement) {
  let answer = null;
  arrangement.subscribe(() => {
    const now = answer;
    answer = null;
    now?.();
  });
  return {
    toNext: (give) => {
      answer = give;
    },
    forget: () => {
      answer = null;
    },
  };
}

/**
 * Which track is selected, by the rule alone. In sight, a removal, an undo, a
 * redo or a new id that takes the selected track away clears it, and
 * `setTracks` does not; nor does a change of another track, or one whose
 * answer brought the track back. Back in sight, an id that named a track when the editor left, or when
 * it was chosen after that, and names none now is cleared.
 */
function createModel(arrangement) {
  let selected = null;
  let hadTrack = false;
  let isInSight = true;
  let waiting = null;
  const has = (id) => arrangement.getTracks().some((track) => track.id === id);
  const isGone = () => selected !== null && !has(selected);
  const choose = (id) => {
    waiting = null;
    selected = id;
    hadTrack = id !== null;
  };
  return {
    has,
    choose,
    /** An edit is over that took these tracks away, its answer included. */
    tookAway: (ids) => {
      if (isInSight && ids.includes(selected) && isGone()) selected = null;
    },
    selected: () => selected,
    isInSight: () => isInSight,
    // The editors differ: React takes the id as one with no track.
    canChooseAgain: () => selected !== null && !(isGone() && hadTrack && !isInSight),
    chooseAgain: () => {
      waiting = null;
      if (!isGone()) hadTrack = true;
    },
    chooseAfterEvent: (id) => {
      waiting = id === selected ? null : id;
    },
    eventEnds: () => {
      if (waiting !== null) choose(has(waiting) ? waiting : null);
    },
    leave: () => {
      isInSight = false;
      hadTrack = selected !== null && has(selected);
    },
    comeBack: () => {
      isInSight = true;
      if (hadTrack && isGone()) selected = null;
    },
  };
}

const stepText = ({ name, ...args }) =>
  name + (Object.keys(args).length > 0 ? ' ' + JSON.stringify(args) : '');

/**
 * Runs a sequence on `editor`, which plays `arrangement` (the tracks of
 * `SEQUENCE_TRACK_IDS`, made with `makeTrack`), and returns the first
 * difference from the model, or null. A step that is not possible now is left
 * out.
 */
export async function compareSelections(sequence, { arrangement, answers, makeTrack, editor }) {
  const model = createModel(arrangement);
  const { has } = model;
  let replaced = null;
  const ids = () => arrangement.getTracks().map((track) => track.id);
  /**
   * The edits: each returns false when it is not possible now, else what
   * makes it. `keeps`: the selection stays, whatever it takes away.
   */
  const edits = {
    remove: ({ id, undoable }) =>
      has(id) && { make: () => arrangement.removeTrack(id, { undoable }) },
    add: ({ id, undoable }) =>
      !has(id) && { make: () => arrangement.addTrack(makeTrack(id), { undoable }) },
    undo: () => arrangement.canUndo && { make: () => arrangement.undo() },
    redo: () => arrangement.canRedo && { make: () => arrangement.redo() },
    rename: ({ id, to }) =>
      has(id) && !has(to) && { make: () => arrangement.updateTrack(id, makeTrack(to)) },
    setTracksWithout: ({ id }) => {
      replaced = arrangement.getTracks();
      const rest = replaced.filter((track) => track.id !== id);
      return { make: () => arrangement.setTracks(rest), keeps: true };
    },
    setTracksBack: () => {
      const back = replaced;
      return back !== null && { make: () => arrangement.setTracks(back), keeps: true };
    },
    volume: ({ id }) =>
      has(id) && {
        make: () =>
          arrangement.setTrackVolume(id, arrangement.getMixer().get(id).volume === 1 ? 0.5 : 1),
      },
    reorder: ({ id }) =>
      has(id) && { make: () => arrangement.reorderTrack(id, ids()[0] === id ? 1 : 0) },
  };
  /** Makes `change`, and `answer` from inside its delivery. */
  const edit = (change, answer) => {
    const possible = edits[change.name](change);
    if (!possible) return false;
    const before = ids();
    const gone = [];
    let isNoted = false;
    const note = () => {
      if (!isNoted && !possible.keeps) gone.push(...before.filter((id) => !has(id)));
      isNoted = true;
    };
    if (answer) {
      answers.toNext(() => {
        note();
        const next = edits[answer.name](answer);
        if (!next) return;
        const beforeAnswer = ids();
        next.make();
        if (!next.keeps) gone.push(...beforeAnswer.filter((id) => !has(id)));
      });
    }
    editor.edit(possible.make);
    answers.forget();
    note();
    model.tookAway(gone);
  };
  /** Each returns false when it is not possible now. */
  const steps = {
    choose: ({ id }) => {
      if (!has(id)) return false;
      if (id === model.selected()) model.chooseAgain();
      else model.choose(id);
      editor.choose(id);
    },
    chooseAgain: () => {
      if (!model.canChooseAgain()) return false;
      model.chooseAgain();
      editor.choose(model.selected());
    },
    chooseNone: () => {
      model.choose(null);
      editor.choose(null);
    },
    chooseAfterEvent: ({ id }) => {
      if (!has(id)) return false;
      model.chooseAfterEvent(id);
      editor.chooseAfterEvent(id);
    },
    eventEnds: async () => {
      model.eventEnds();
      await editor.eventEnds();
    },
    ...Object.fromEntries(Object.keys(edits).map((name) => [name, (step) => edit(step)])),
    answered: ({ change, answer }) => edit(change, answer),
    leave: () => {
      if (!model.isInSight()) return false;
      model.leave();
      editor.leave();
    },
    // These two take time, in which a waiting choice lands.
    comeBack: async ({ withEngine }) => {
      if (model.isInSight()) return false;
      model.comeBack();
      model.eventEnds();
      await editor.comeBack({ withEngine });
    },
    newEngine: async () => {
      if (!model.isInSight()) return false;
      model.eventEnds();
      await editor.newEngine();
    },
  };

  const done = [];
  for (const step of sequence) {
    if ((await steps[step.name](step)) === false) continue;
    done.push(stepText(step));
    const { selected, inEngine } = editor.look();
    const want = model.selected();
    // `undefined`: no engine, or not compared (dawcore's).
    const isEngineRight = inEngine === undefined || inEngine === want;
    if (selected === want && isEngineRight) continue;
    return { want, selected, inEngine, done: done.join('; ') };
  }
  return null;
}
