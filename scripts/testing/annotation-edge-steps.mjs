/**
 * Random drags of an annotation edge with the changes an app makes during them
 * (#1099). The tests of browser and dawcore run the same steps on their
 * editor and on a small one made of core's functions, and compare the lists
 * after every step: `runEdgeDrag`.
 *
 * `withEngineSteps` puts tempo changes, engine swaps and undos of a clip between
 * them, for editors that have an engine: its adapter converts with
 * `createEdgeTempoMap()`, and so does the model.
 */
import { randomOf } from './play-sequences.mjs';

const A = (id, start, end) => ({ id, start, end, lines: [id] });

/** Where every drag begins: a and b touch, so do c and d. */
export const EDGE_LIST = [A('a', 1, 2), A('b', 2, 3), A('c', 4, 5), A('d', 5, 6)];

/** The same list in ticks: 960 to a second. */
export const EDGE_TICK_LIST = EDGE_LIST.map(inTicks);
const EDGE_TEMPO = {
  ppqn: 960,
  secondsToTicks: (seconds) => tickOf(seconds),
  ticksToSeconds: (ticks) => ticks / 960,
};
function inTicks(a) {
  const [startTick, endTick] = [tickOf(a.start), tickOf(a.end)];
  return { ...a, start: startTick / 960, end: endTick / 960, startTick, endTick };
}

/** The zoom the steps count in: 100 px to a second. */
export const EDGE_VIEW = { sampleRate: 48000, samplesPerPixel: 480 };

/** What a run of many drags must have met. */
export const EDGE_DRAG_EVENTS = [
  ...['neighbour', 'other', 'dragged', 'ticks', 'text', 'add'],
  ...['removed', 'again', 'renamed', 'dragged renamed', 'dragged removed', 'cancel', 'release'],
];

/** What a run with an engine must have met too. */
export const EDGE_ENGINE_EVENTS = ['tempo', 'swap', 'undo'];

/** Several tempos, each from its tick on, as an adapter has them: 960 ticks to a beat. */
export function createEdgeTempoMap() {
  /** Those that were set: 120 bpm where none was. */
  let tempos = [];
  const secondsPerTick = (bpm) => 60 / (bpm * 960);
  /** Each tempo with its time. */
  const spans = () => {
    let start = 0;
    const all = tempos[0]?.tick === 0 ? tempos : [{ tick: 0, bpm: 120 }, ...tempos];
    return all.map((at, i) => {
      const previous = all[i - 1];
      if (previous) start += (at.tick - previous.tick) * secondsPerTick(previous.bpm);
      return { ...at, start };
    });
  };
  return {
    ppqn: 960,
    setTempo(bpm, tick = 0) {
      tempos = [...tempos.filter((t) => t.tick !== tick), { tick, bpm }];
      tempos.sort((a, b) => a.tick - b.tick);
    },
    get musicalTime() {
      return { tempos, meters: [] };
    },
    set musicalTime(time) {
      tempos = [...time.tempos];
    },
    bpmFrom: (tick) => tempos.find((t) => t.tick === tick)?.bpm,
    ticksToSeconds(ticks) {
      const span = spans().findLast((s) => s.tick <= ticks) ?? spans()[0];
      return span.start + (ticks - span.tick) * secondsPerTick(span.bpm);
    },
    secondsToTicks(seconds) {
      const span = spans().findLast((s) => s.start <= seconds) ?? spans()[0];
      return span.tick + (seconds - span.start) / secondsPerTick(span.bpm);
    },
  };
}

/** `drag` with steps of the engine between its own, and a snap value of the view. */
export function withEngineSteps(drag, { isInTicks }) {
  const random = randomOf(drag.seed + 1e6);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const between = () => {
    const kind = random();
    if (kind < 0.05)
      return [{ do: 'tempo', bpm: pick([30, 75, 60, 133]), tick: 960 * pick([0, 2, 4]) }];
    if (kind < 0.09) return [{ do: 'swap' }];
    if (kind < 0.2) return [{ do: 'undo' }];
    return [];
  };
  return {
    ...drag,
    snapTo: pick(['off', 'decisecond', isInTicks ? 'beat' : 'off']),
    // Under several tempos from the start, half of the time.
    tempos: [
      { bpm: 60, tick: 0 },
      ...(random() < 0.5 ? [] : [{ bpm: pick([45, 100]), tick: 960 * pick([1, 3]) }]),
    ],
    steps: drag.steps.flatMap((step) => [step, ...between()]),
  };
}

/** The snap of the view, by core's functions: on a midpoint they decide the side. */
function snapOf(core, snapTo) {
  const { sampleRate, samplesPerPixel } = EDGE_VIEW;
  const grid = { scaleMode: 'temporal', sampleRate, samplesPerPixel };
  const beats = { meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }], ppqn: 960 };
  if (snapTo === 'decisecond') {
    return { seconds: (at) => core.snapSample(at * sampleRate, snapTo, grid) / sampleRate };
  }
  return snapTo === 'beat' ? { tick: (at) => core.snapTick(at, snapTo, beats) } : undefined;
}

function tickOf(seconds) {
  return Math.round(seconds * 960);
}

const NEIGHBOURS = { a: ['b'], b: ['a', 'c'], c: ['b', 'd'], d: ['c'] };

/** One drag: what is dragged, the steps, and how it ends. */
export function edgeDragOf(seed) {
  const random = randomOf(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const times = () => {
    const start = Math.round(random() * 60) / 10;
    return { start, end: start + pick([0.2, 0.5, 1]) };
  };
  const id = pick(['a', 'b', 'c', 'd']);
  const others = ['a', 'b', 'c', 'd'].filter((o) => o !== id);
  const newId = () => 'r' + Math.round(random() * 1e6);
  const step = () => {
    const kind = random();
    if (kind < 0.6) return { do: 'move', px: pick([0, 1, -1]) * Math.round(random() * 250) };
    if (kind < 0.7) return { do: 'set', what: 'neighbour', id: pick(NEIGHBOURS[id]), ...times() };
    if (kind < 0.8) return { do: 'set', what: 'other', id: pick(others), ...times() };
    if (kind < 0.86) return { do: 'set', what: 'dragged', id, ...times() };
    if (kind < 0.88) return { do: 'ticks', id };
    if (kind < 0.91) return { do: 'text', id, text: 't' + Math.round(random() * 100) };
    if (kind < 0.92) return { do: 'remove', what: 'removed', id: pick(others) };
    if (kind < 0.94) {
      // Replaced: at times that no pointer and no other step gives an edge.
      const { start, end } = times();
      const replaced = { id: pick([...NEIGHBOURS[id], ...others]) };
      return [
        { do: 'remove', what: 'removed', ...replaced },
        { do: 'add', what: 'again', ...replaced, start: start + 0.005, end: end + 0.005 },
      ];
    }
    if (kind < 0.96) return { do: 'rename', what: 'renamed', id: pick(others), to: newId() };
    if (kind < 0.97) return { do: 'remove', what: 'dragged removed', id };
    if (kind < 0.98) return { do: 'rename', what: 'dragged renamed', id, to: newId() };
    return { do: 'add', id: 'n' + Math.round(random() * 1e6), ...times() };
  };
  return {
    seed,
    id,
    edge: pick(['start', 'end']),
    linkEndpoints: random() < 0.7,
    steps: Array.from({ length: 3 + Math.floor(random() * 8) }, step).flat(),
    isCancelled: random() < 0.5,
  };
}

/** The list a step of the app writes over `list` (a rename is the store's own: `store.rename`). */
export function applyAppStep(list, step) {
  const { id, start, end } = step;
  if (step.do === 'remove') return list.filter((a) => a.id !== id);
  const placed = (a) => (list.some((b) => b.startTick != null) ? inTicks(a) : a);
  if (step.do === 'add') return [...list, placed(A(id, start, end))];
  if (step.do === 'ticks') {
    return list.map((a) => ({ ...a, startTick: tickOf(a.start), endTick: tickOf(a.end) }));
  }
  const fields = step.do === 'text' ? { lines: [step.text] } : placed({ start, end });
  return list.map((a) => (a.id === id ? { ...a, ...fields } : a));
}

/**
 * An editor made of core's functions alone. With `showsOnly` it keeps the
 * moves out of its store until the release, as React does with a preview;
 * without, it stores every move, as `<daw-editor>` does.
 */
export function createModelEditor(core, drag, { showsOnly, isInTicks = false, hasEngine }) {
  const list = isInTicks ? EDGE_TICK_LIST : EDGE_LIST;
  const store = core.createAnnotationStore(list);
  const stored = () => store.getAnnotations();
  const tempo = hasEngine ? createEdgeTempoMap() : EDGE_TEMPO;
  const sweep = hasEngine
    ? core.createAnnotationSecondsSweep({
        annotations: stored,
        update: (fn) => store.update(fn),
        tempo: () => tempo.ticksToSeconds,
        warn: () => {},
      })
    : () => {};
  for (const { bpm, tick } of drag.tempos ?? []) tempo.setTempo(bpm, tick);
  store.subscribe(sweep);
  sweep();
  let record = core.startAnnotationEdgeDrag(stored(), drag.id, drag.edge);
  return {
    move(px) {
      if (!record) return;
      const moved = core.moveAnnotationEdgeDrag(record, stored(), {
        by: { seconds: (px * EDGE_VIEW.samplesPerPixel) / EDGE_VIEW.sampleRate },
        tempo: isInTicks ? tempo : null,
        snap: snapOf(core, drag.snapTo),
        linkEndpoints: drag.linkEndpoints,
      });
      if (!moved) return;
      if (showsOnly) record = moved.drag;
      else if (core.updateAnnotationsIfValid(store, () => moved.list) === null) {
        record = core.storedAnnotationEdgeDrag(moved.drag, stored());
      }
    },
    /** Null when it was written; else the rule of a list that it breaks. */
    app(step) {
      if (step.do === 'rename') {
        store.rename(step.id, step.to);
        const isDragged = record?.id === step.id;
        record = record && core.renamedAnnotationEdgeDrag(record, new Map([[step.id, step.to]]));
        if (isDragged) this.end(true);
        return null;
      }
      const problem = core.updateAnnotationsIfValid(store, (list) => applyAppStep(list, step));
      if (record && core.annotationsDuringEdgeDrag(record, stored()) === null) {
        this.end(true);
      }
      return problem;
    },
    /** A step of the engine; false when it changes nothing. */
    engine(step) {
      if (step.do === 'undo') return true;
      if (step.do === 'tempo' && tempo.bpmFrom(step.tick) === step.bpm) return false;
      this.end(true);
      if (step.do === 'tempo') tempo.setTempo(step.bpm, step.tick);
      sweep();
      return true;
    },
    end(isCancelled) {
      if (!record) return;
      const last = record;
      record = null;
      if (isCancelled === showsOnly) return;
      const list = isCancelled ? core.annotationsBeforeEdgeDrag : core.annotationsDuringEdgeDrag;
      core.updateAnnotationsIfValid(store, (held) => list(last, held) ?? held);
    },
    isDragging: () => record !== null,
    stored,
    shown: () => (record && core.annotationsDuringEdgeDrag(record, stored())) ?? stored(),
  };
}

const plain = (list) =>
  list.map(({ id, start, end, startTick, endTick, lines }) => ({
    id,
    start,
    end,
    startTick: startTick ?? null,
    endTick: endTick ?? null,
    lines,
  }));
const same = (a, b) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));

/**
 * Runs the drag on `editor` and on the model. Returns the first difference as
 * text, or null; and what the drag met, for a test to see that every kind came.
 * A step of the app that the rules of a list refuse is left out for both. That
 * the drag ends is judged here from the step alone: it does when a step gives
 * the dragged annotation other times or a new id or removes it, and in no other case. A step
 * names an annotation by its first id; one on a removed annotation is left out.
 */
export async function runEdgeDrag(core, drag, editor, options) {
  const model = createModelEditor(core, drag, options);
  const met = [];
  const ids = new Map(EDGE_LIST.map((a) => [a.id, a.id]));
  let hasEnded = false;
  const differs = (at) => {
    const where = `seed ${drag.seed}, ${at}: `;
    for (const read of ['stored', 'shown']) {
      if (!same(editor[read](), model[read]())) {
        const lists = [editor[read](), model[read]()].map((list) => JSON.stringify(plain(list)));
        return `${where}${read} ${lists[0]}, not ${lists[1]}`;
      }
    }
    if (model.isDragging() === hasEnded)
      return `${where}the model has ${hasEnded ? 'not ' : ''}ended`;
    if (editor.isDragging && editor.isDragging() === hasEnded) {
      return `${where}the drag has ${hasEnded ? 'not ' : ''}ended`;
    }
    return null;
  };
  for (const [i, planned] of drag.steps.entries()) {
    const step = planned.id ? { ...planned, id: ids.get(planned.id) ?? planned.id } : planned;
    if (step.do === 'move') {
      editor.move(step.px);
      model.move(step.px);
    } else if (EDGE_ENGINE_EVENTS.includes(step.do)) {
      if (!model.engine(step)) continue;
      await editor.engine(step);
      if (!hasEnded) met.push(step.do);
      if (step.do !== 'undo') hasEnded = true;
    } else {
      const before = model.stored();
      const isInTicks = before.some((a) => a.startTick != null);
      if (before.some((a) => a.id === step.id) === (step.do === 'add')) continue;
      const isTimes = step.do === 'set' || step.do === 'add';
      if (isInTicks && (step.do === 'ticks' || (isTimes && !options.isInTicks))) continue;
      if (model.app(step) !== null) continue;
      await editor.app(step, model.stored());
      if (step.do === 'rename') ids.set(planned.id, step.to);
      const was = before.find((a) => a.id === step.id);
      const isNew = planned.id === drag.id && step.do !== 'text';
      const now = model.stored().find((a) => a.id === step.id);
      const isChange =
        ['ticks', 'rename', 'remove'].includes(step.do) ||
        (isInTicks
          ? was?.startTick !== now?.startTick || was?.endTick !== now?.endTick
          : was?.start !== now?.start || was?.end !== now?.end);
      if (!hasEnded) met.push(step.what ?? step.do);
      if (isNew && isChange) hasEnded = true;
    }
    const difference = differs(`step ${i} ${JSON.stringify(step)}`);
    if (difference) return { difference, met };
  }
  editor.end(drag.isCancelled);
  model.end(drag.isCancelled);
  if (!hasEnded) met.push(drag.isCancelled ? 'cancel' : 'release');
  hasEnded = true;
  return { difference: differs(drag.isCancelled ? 'the cancel' : 'the release'), met };
}
