/**
 * A page `<daw-track>` removed while `<daw-editor>` is out of the page ends,
 * at the reconnect, where the same removal in the page ends (#1314, the sweep
 * rule of #990/#994): the clips its `<daw-audio-clip>` children declared go with it,
 * wherever the own arrangement holds them. Each scenario runs once in the page
 * and once out of it, and the two traces must be the same.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import {
  appendTrackElement,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  restoreFetch();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Where = 'in the page' | 'out of the page';

/**
 * Page track A with a loaded clip, page track B empty. With `shorthand`, A is
 * a `<daw-track src>`: its clip has no `<daw-audio-clip>`.
 */
async function twoTracks({ shorthand = false } = {}) {
  stubFetch({ '/a.wav': 'ok' });
  const editor: Any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
  const own = editor.arrangement;
  let a: Any;
  if (shorthand) {
    a = document.createElement('daw-track');
    a.setAttribute('name', 'A');
    a.setAttribute('src', '/a.wav');
    editor.appendChild(a);
    await vi.waitFor(() =>
      expect(own.getTracks().find((t: Any) => t.id === a.trackId)?.clips.length).toBe(1)
    );
  } else {
    a = await appendTrackElement(editor, { name: 'A', clips: [{ src: '/a.wav' }] });
  }
  const b = await appendTrackElement(editor, { name: 'B' });
  const clipEl = a.querySelector('daw-audio-clip');
  const clipId: string = own.getTracks()[0].clips[0].id;
  await vi.waitFor(() => expect(editor._peaksData.has(clipId)).toBe(true), { timeout: 3000 });
  const warns: string[] = [];
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    warns.push(String(args[0]));
  });
  const names = new Map<string, string>([
    [a.trackId, 'A'],
    [b.trackId, 'B'],
    [clipId, 'c'],
  ]);
  const name = (id: string) => names.get(id) ?? 'other';
  const trace: string[] = [];
  const tracks = (arr: Any) =>
    arr.getTracks().map((t: Any) => [name(t.id), t.clips.map((c: Any) => name(c.id))]);
  /** What the editor and the own arrangement hold, with the ids named. */
  const snap = (step: string) => {
    const played = editor.arrangement === own ? 'own' : tracks(editor.arrangement);
    trace.push(
      step +
        ' ' +
        JSON.stringify({
          own: tracks(own),
          undo: [own.canUndo, own.canRedo],
          played,
          buffers: [...editor._clipSources.keys()].map(name),
          peaks: [...editor._peaksData.keys()].map(name),
          takes: [...editor._extras].map(([id, x]: Any) => [
            name(id),
            [...x.peaksSrc.keys()].map(name),
          ]),
          elementClipIds: [...editor._elementClipIds].map(name),
          trackElements: [...editor._trackElements.keys()].map(name),
          editMarks: [...editor._editRemovedClipIds].map(name),
          warns: warns
            .splice(0)
            .map((w) => [...names].reduce((s, [id, n]) => s.split(id).join(n), w)),
        })
    );
  };
  const holder = () =>
    own.getTracks().find((t: Any) => t.clips.some((c: Any) => c.id === clipId))?.id;
  return { editor, own, a, b, clipEl, clipId, names, snap, trace, holder };
}

type Fixture = Awaited<ReturnType<typeof twoTracks>>;

/** Runs `remove` in the page, or with the editor out of it and then a reconnect. */
async function removeWhere(where: Where, f: Fixture, remove: () => void | Promise<void>) {
  if (where === 'out of the page') {
    f.editor.remove();
    await tick(2);
  }
  await remove();
  await tick(2);
  if (where === 'out of the page') {
    document.body.appendChild(f.editor);
    await tick(4);
  }
}

/** After the removal: the app hands the own arrangement back, then removeClip(c), then Undo. */
async function handBackRemoveClipUndo(f: Fixture) {
  f.snap('removed');
  f.editor.arrangement = null;
  await tick(4);
  f.snap('handed back');
  f.editor.removeClip(f.clipId);
  await tick(2);
  f.snap('removeClip(c)');
  f.own.undo();
  await tick(2);
  f.snap('own.undo()');
}

/** Every Undo the own arrangement has, one at a time. */
async function undoAll(f: Fixture) {
  for (let i = 0; i < 8 && f.own.canUndo; i++) {
    f.own.undo();
    await tick(3);
    f.snap('own.undo()');
  }
}

/** The page moves c's element into B, then an Undo puts c back in A (its element stays in B). */
async function undoOfMove(f: Fixture) {
  f.b.appendChild(f.clipEl);
  await vi.waitFor(() => expect(f.holder()).toBe(f.b.trackId));
  f.own.undo();
  await tick(2);
  expect(f.holder()).toBe(f.a.trackId);
}

/** The app moves c from A into B with updateTrack: B holds it, A's record of the take names it. */
function appMovesToB(f: Fixture) {
  const clip = f.own.getTracks()[0].clips[0];
  f.own.updateTrack(f.a.trackId, (t: Any) => ({ ...t, clips: [] }));
  f.own.updateTrack(f.b.trackId, (t: Any) => ({ ...t, clips: [...t.clips, clip] }));
}

const scenarios: Record<string, (where: Where) => Promise<string[]>> = {
  // X1: an Undo of the page's move of the <daw-audio-clip> puts c back in A while
  // its element, and the record of the take, stay with B.
  'an Undo of a page move, B let go of, handed in, B removed': async (where) => {
    const f = await twoTracks();
    f.b.appendChild(f.clipEl);
    await vi.waitFor(() => expect(f.holder()).toBe(f.b.trackId));
    f.own.undo();
    await tick(2);
    expect(f.holder()).toBe(f.a.trackId);
    f.own.removeTrack(f.b.trackId);
    f.editor.arrangement = createArrangement();
    await tick(2);
    await removeWhere(where, f, () => f.b.remove());
    await handBackRemoveClipUndo(f);
    return f.trace;
  },
  // X3: the app's updateTrack moves c into B.
  'an app updateTrack move, A let go of, handed in, A removed': async (where) => {
    const f = await twoTracks();
    appMovesToB(f);
    f.own.removeTrack(f.a.trackId);
    f.editor.arrangement = createArrangement();
    await tick(2);
    await removeWhere(where, f, () => f.a.remove());
    await handBackRemoveClipUndo(f);
    return f.trace;
  },
  // X3 with a <daw-track src> shorthand: its clip has no element, so the
  // removal of A does not take it out of B.
  'a shorthand track: an app updateTrack move, A let go of, handed in, A removed': async (
    where
  ) => {
    const f = await twoTracks({ shorthand: true });
    appMovesToB(f);
    f.own.removeTrack(f.a.trackId);
    f.editor.arrangement = createArrangement();
    await tick(2);
    await removeWhere(where, f, () => f.a.remove());
    await handBackRemoveClipUndo(f);
    return f.trace;
  },
  // An editor.removeClip() the observer had not handled when the page took
  // the track out in the same task (and, out of the page, the editor too):
  // the clip's removal is the user's edit.
  'removeClip(c), then the page removing A in the same task': async (where) => {
    const f = await twoTracks();
    f.editor.removeClip(f.clipId);
    if (where === 'out of the page') f.editor.remove();
    f.a.remove();
    await tick(2);
    if (where === 'out of the page') {
      document.body.appendChild(f.editor);
      await tick(4);
    }
    f.snap('removed');
    f.own.undo();
    await tick(2);
    f.snap('own.undo()');
    return f.trace;
  },
  // The same after an Undo of a page move: c is in A, its element in B, so
  // the removal of B takes c out of A, as the user's edit.
  'an Undo of a page move, removeClip(c), then the page removing B in the same task': async (
    where
  ) => {
    const f = await twoTracks();
    f.b.appendChild(f.clipEl);
    await vi.waitFor(() => expect(f.holder()).toBe(f.b.trackId));
    f.own.undo();
    await tick(2);
    expect(f.holder()).toBe(f.a.trackId);
    f.editor.removeClip(f.clipId);
    if (where === 'out of the page') f.editor.remove();
    f.b.remove();
    await tick(2);
    if (where === 'out of the page') {
      document.body.appendChild(f.editor);
      await tick(4);
    }
    f.snap('removed');
    f.own.undo();
    await tick(2);
    f.snap('own.undo()');
    return f.trace;
  },
  // A <daw-audio-clip> the page moved out of the removed track into another one
  // stays: after an Undo of a page move (c in A, its element and the record
  // of the take in B), the page moves the element back into A and removes B.
  'the page moving c into B and removing A': async (where) => {
    const f = await twoTracks();
    await removeWhere(where, f, () => {
      f.b.appendChild(f.clipEl);
      f.a.remove();
    });
    // In both, c's clip went with A and its <daw-audio-clip> enters its new track
    // as a new arrival, whose audio loads again. An editor put back loads
    // it once the page sets an adapter: the disconnect let go of the old one.
    if (where === 'out of the page') f.editor.adapter = makeFakeAdapter().adapter;
    await vi.waitFor(() => expect(f.editor._peaksData.has(f.clipId)).toBe(true), {
      timeout: 3000,
    });
    f.snap('removed');
    f.own.undo();
    await tick(4);
    f.snap('own.undo()');
    return f.trace;
  },
  'the page adding track N, moving c into it and removing A': async (where) => {
    const f = await twoTracks();
    const n: Any = document.createElement('daw-track');
    n.setAttribute('name', 'N');
    f.names.set(n.trackId, 'N');
    await removeWhere(where, f, () => {
      f.editor.appendChild(n);
      n.appendChild(f.clipEl);
      f.a.remove();
    });
    // In both, c's clip went with A and its <daw-audio-clip> enters its new track
    // as a new arrival, whose audio loads again. An editor put back loads
    // it once the page sets an adapter: the disconnect let go of the old one.
    if (where === 'out of the page') f.editor.adapter = makeFakeAdapter().adapter;
    await vi.waitFor(() => expect(f.editor._peaksData.has(f.clipId)).toBe(true), {
      timeout: 3000,
    });
    f.snap('removed');
    f.own.undo();
    await tick(4);
    f.snap('own.undo()');
    return f.trace;
  },
  'an Undo of a page move, the page moving c back into A and removing B': async (where) => {
    const f = await twoTracks();
    f.b.appendChild(f.clipEl);
    await vi.waitFor(() => expect(f.holder()).toBe(f.b.trackId));
    f.own.undo();
    await tick(2);
    expect(f.holder()).toBe(f.a.trackId);
    await removeWhere(where, f, () => {
      f.a.appendChild(f.clipEl);
      f.b.remove();
    });
    f.snap('removed');
    expect(f.holder()).toBe(f.a.trackId);
    f.own.undo();
    await tick(2);
    f.snap('own.undo()');
    return f.trace;
  },
  // The app empties A (out of the page too): c's clip is in no track, and
  // an editor in the page dropped its audio and peaks with the draw. The
  // removal warns of nothing.
  ...Object.fromEntries(
    (
      [
        ['editor.removeTrack(A)', (f: Fixture) => f.editor.removeTrack(f.a.trackId)],
        ['the page removing A', (f: Fixture) => f.a.remove()],
      ] as const
    ).map(([how, remove]) => [
      'the app emptying A, then ' + how,
      async (where: Where) => {
        const f = await twoTracks();
        await removeWhere(where, f, async () => {
          f.own.updateTrack(f.a.trackId, (t: Any) => ({ ...t, clips: [] }));
          await tick(2);
          remove(f);
        });
        f.snap('removed');
        await undoAll(f);
        return f.trace;
      },
    ])
  ),
  // An Undo of a page move, then editor.removeTrack(B), the editor leaving and
  // a hand-in in one task: B and c are one step of the own arrangement.
  'an Undo of a page move, then removeTrack(B), leaving and a hand-in in one task': async (
    where
  ) => {
    const f = await twoTracks();
    f.own.updateTrack(f.b.trackId, (t: Any) => ({ ...t, name: 'B2' }));
    await undoOfMove(f);
    f.editor.removeTrack(f.b.trackId);
    if (where === 'out of the page') f.editor.remove();
    f.editor.arrangement = createArrangement();
    await tick(2);
    if (where === 'out of the page') document.body.appendChild(f.editor);
    await tick(4);
    f.snap('removed');
    f.editor.arrangement = null;
    await tick(4);
    f.snap('handed back');
    await undoAll(f);
    return f.trace;
  },
  // The app moves c into B; then the page moves c's element into B and
  // editor.removeTrack(A) runs, in one task: c stays in B.
  'an app move into B, then the page moving the element into B and removeTrack(A)': async (
    where
  ) => {
    const f = await twoTracks();
    appMovesToB(f);
    await removeWhere(where, f, () => {
      f.b.appendChild(f.clipEl);
      f.editor.removeTrack(f.a.trackId);
    });
    if (where === 'out of the page') f.editor.adapter = makeFakeAdapter().adapter;
    await tick(8);
    f.snap('removed');
    await undoAll(f);
    return f.trace;
  },
  // removeClip(c) and the page removing A in one task: the mark is read once,
  // so a later page removal of c's element, back in the editor, is no step.
  'removeClip(c) and the page removing A in one task, A back, the page removing c': async (
    where
  ) => {
    const f = await twoTracks();
    f.editor.removeClip(f.clipId);
    if (where === 'out of the page') f.editor.remove();
    f.a.remove();
    await tick(2);
    if (where === 'out of the page') {
      document.body.appendChild(f.editor);
      await tick(4);
      f.editor.adapter = makeFakeAdapter().adapter;
    }
    f.snap('removed');
    f.a.appendChild(f.clipEl);
    f.editor.appendChild(f.a);
    await tick(10);
    f.snap('A again');
    f.clipEl.remove();
    await tick(3);
    f.snap('the page removed c');
    await undoAll(f);
    return f.trace;
  },
  // X5: the move and the let-go on the own arrangement during the hand-in,
  // with an Undo and a Redo.
  'a move and a let-go on the own arrangement during the hand-in, A removed': async (where) => {
    const f = await twoTracks();
    f.editor.arrangement = createArrangement();
    await tick(2);
    appMovesToB(f);
    f.own.removeTrack(f.a.trackId);
    f.own.undo();
    f.own.redo();
    await tick(2);
    await removeWhere(where, f, () => f.a.remove());
    await handBackRemoveClipUndo(f);
    return f.trace;
  },
  // X6: c's id made shared after the hand-in (the refusal reads ids at the
  // hand-in only): the arrangement played holds a clip with c's id.
  'an id the arrangement played took after the hand-in, A let go of and removed': async (where) => {
    const f = await twoTracks();
    const clip = f.own.getTracks()[0].clips[0];
    const hId = crypto.randomUUID();
    f.names.set(hId, 'H');
    const handed = createArrangement({
      tracks: [{ ...f.own.getTracks()[1], id: hId, clips: [] }],
    });
    f.editor.arrangement = handed;
    await tick(2);
    handed.updateTrack(hId, (t: Any) => ({ ...t, clips: [clip] }));
    await tick(2);
    f.own.removeTrack(f.a.trackId);
    await tick(2);
    await removeWhere(where, f, () => f.a.remove());
    f.snap('removed');
    return f.trace;
  },
};

describe('a page track removed out of the page ends as the same removal in the page', () => {
  it.each(Object.keys(scenarios))('%s', async (scenario) => {
    const inPage = await scenarios[scenario]('in the page');
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    const outOfPage = await scenarios[scenario]('out of the page');
    expect(outOfPage).toEqual(inPage);
  });

  it('an id the arrangement played took after the hand-in: its audio and peaks go, with no warning', async () => {
    for (const where of ['in the page', 'out of the page'] as const) {
      const trace =
        await scenarios[
          'an id the arrangement played took after the hand-in, A let go of and removed'
        ](where);
      const last = JSON.parse(trace[trace.length - 1].replace(/^[^{]*/, ''));
      expect(last.played).toEqual([['H', ['c']]]);
      expect(last.buffers).toEqual([]);
      expect(last.peaks).toEqual([]);
      expect(last.elementClipIds).toEqual([]);
      expect(last.warns).toEqual([]);
      document.body.innerHTML = '';
      vi.restoreAllMocks();
    }
  });

  it('the in-page traces end with c gone for good (fixture guard)', async () => {
    const trace =
      await scenarios['an app updateTrack move, A let go of, handed in, A removed']('in the page');
    const last = JSON.parse(trace[trace.length - 1].replace(/^[^{]*/, ''));
    expect(last.own).toEqual([['B', []]]);
    expect(last.undo).toEqual([false, false]);
    expect(last.elementClipIds).toEqual([]);
  });
});

describe('#1314: an Undo of a page move, then B removed', () => {
  const removals: [string, (f: Fixture) => void, boolean][] = [
    ['B let go of, editor.removeTrack(B)', (f) => f.editor.removeTrack(f.b.trackId), true],
    ['B let go of, the page removing B', (f) => f.b.remove(), true],
    ['editor.removeTrack(B)', (f) => f.editor.removeTrack(f.b.trackId), false],
    ['the page removing B', (f) => f.b.remove(), false],
  ];
  async function run(where: Where, remove: (f: Fixture) => void, letGo: boolean) {
    const f = await twoTracks();
    f.b.appendChild(f.clipEl);
    await vi.waitFor(() => expect(f.holder()).toBe(f.b.trackId));
    f.own.undo();
    await tick(2);
    if (where === 'out of the page') {
      f.editor.remove();
      await tick(2);
    }
    if (letGo) f.own.removeTrack(f.b.trackId);
    await tick(2);
    remove(f);
    await tick(2);
    if (where === 'out of the page') {
      document.body.appendChild(f.editor);
      await tick(4);
    }
    f.snap('removed');
    // One step at a time: the track and the clips its children declared are
    // one step.
    for (let i = 0; i < 3; i++) {
      f.own.undo();
      await tick(2);
      f.snap('own.undo()');
    }
    for (let i = 0; i < 3; i++) {
      f.own.redo();
      await tick(2);
      f.snap('own.redo()');
    }
    f.editor.removeClip(f.clipId);
    await tick(2);
    f.snap('removeClip(c)');
    while (f.own.canUndo) f.own.undo();
    await tick(2);
    f.snap('undone');
    return f.trace;
  }

  it.each(removals)('%s: out of the page ends as in the page', async (_, remove, letGo) => {
    const inPage = await run('in the page', remove, letGo);
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    const outOfPage = await run('out of the page', remove, letGo);
    expect(outOfPage).toEqual(inPage);
  });
});
