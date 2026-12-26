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
];

/** The steps, each with how often it comes. */
const STEPS = [
  [4, 'choose', (r) => ({ id: r.id() })],
  [1, 'chooseAgain', () => ({})],
  [1, 'chooseNone', () => ({})],
  [2, 'chooseAfterEvent', (r) => ({ id: r.id() })],
  [1, 'eventEnds', () => ({})],
  [2, 'remove', (r) => ({ id: r.id(), undoable: r.chance(0.5) })],
  [2, 'add', (r) => ({ id: r.id(), undoable: r.chance(0.5) })],
  [1, 'undo', () => ({})],
  [1, 'redo', () => ({})],
  [1, 'rename', (r) => ({ id: r.id(), to: r.id() })],
  [2, 'setTracksWithout', (r) => ({ id: r.id() })],
  [1, 'setTracksBack', () => ({})],
  [2, 'leave', () => ({})],
  [3, 'comeBack', (r) => ({ withEngine: r.chance(0.7) })],
  [1, 'newEngine', () => ({})],
];

/** The steps of the sequence `seed`. */
export function selectionSequence(seed, { length = 40 } = {}) {
  const random = randomOf(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const r = { id: () => pick(IDS), chance: (p) => random() < p };
  const kinds = STEPS.flatMap((step) => Array(step[0]).fill(step));
  return Array.from({ length }, () => {
    const [, name, args] = pick(kinds);
    return { name, ...args(r) };
  });
}

/**
 * Which track is selected, by the rule alone. In sight, a removal, an undo, a
 * redo or a new id clears a selected track that is gone, and `setTracks` does
 * not. Back in sight, an id that named a track when the editor left, or when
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
  arrangement.subscribe(({ type }) => {
    if (!isInSight || selected === null) return;
    const listed = has(selected);
    if (['remove', 'restore', 'update'].includes(type) && hadTrack && !listed) {
      selected = null;
      hadTrack = false;
      return;
    }
    hadTrack = listed;
  });
  return {
    has,
    choose,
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
export async function compareSelections(sequence, { arrangement, makeTrack, editor }) {
  const model = createModel(arrangement);
  const { has } = model;
  let replaced = null;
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
    remove: ({ id, undoable }) => {
      if (!has(id)) return false;
      editor.edit(() => arrangement.removeTrack(id, { undoable }));
    },
    add: ({ id, undoable }) => {
      if (has(id)) return false;
      editor.edit(() => arrangement.addTrack(makeTrack(id), { undoable }));
    },
    undo: () => {
      if (!arrangement.canUndo) return false;
      editor.edit(() => arrangement.undo());
    },
    redo: () => {
      if (!arrangement.canRedo) return false;
      editor.edit(() => arrangement.redo());
    },
    rename: ({ id, to }) => {
      if (!has(id) || has(to)) return false;
      editor.edit(() => arrangement.updateTrack(id, makeTrack(to)));
    },
    setTracksWithout: ({ id }) => {
      replaced = arrangement.getTracks();
      const rest = replaced.filter((track) => track.id !== id);
      editor.edit(() => arrangement.setTracks(rest));
    },
    setTracksBack: () => {
      if (replaced === null) return false;
      editor.edit(() => arrangement.setTracks(replaced));
    },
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
