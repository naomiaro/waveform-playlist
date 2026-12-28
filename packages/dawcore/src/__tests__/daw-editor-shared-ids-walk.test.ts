/**
 * An arrangement handed in whose tracks the app gives the ids of the page's
 * tracks later: the same steps, in a seeded random order, must end the same
 * as with ids of its own. After each step the two runs are compared: both
 * arrangements, `editor.tracks`, the state of every element, and the events.
 * What is one for both tracks (the render mode, the spectrogram config, the
 * effects; COMPONENTS.md, "Keep the ids distinct") is left out.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import { addFakeTake } from './helpers/fake-take';
import { mountEditor, settle, stubFetch, stubPeakPipeline, tick } from './helpers/editor-harness';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const PAGE =
  '<daw-track name="P0"><daw-audio-clip src="/a.wav" name="k0"></daw-audio-clip></daw-track>' +
  '<daw-track name="P1"><daw-audio-clip src="/a.wav" name="k1"></daw-audio-clip></daw-track>' +
  '<daw-track name="P2" src="/b.wav"></daw-track>';
const EVENTS = ['daw-track-removed', 'daw-track-ready', 'daw-error', 'daw-clip-error'];
const SEEDS = 12;
const STEPS = 25;

/** A small seeded generator (mulberry32): the same numbers for both runs. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeAll(async () => {
  await import('../index');
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** One run: what is there after each step, `shared` or not. */
async function walk(seed: number, shared: boolean): Promise<string[]> {
  const random = seeded(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok', '/c.wav': 'ok' });
  const editor: Any = await mountEditor({ before: (e) => stubPeakPipeline(e), html: PAGE });
  await settle(editor);
  const own = editor.arrangement;
  const els: Any[] = [...editor.querySelectorAll('daw-track')];
  let handed: Any = null;
  let take: Any = null;
  let made = 0;
  const looseClips: Any[] = [];
  const events: string[] = [];

  const appId = (n: number): string => (shared ? els[n].trackId : 'app' + n);
  const playedId = (n: number): string => (handed ? appId(n) : els[n].trackId);
  const holds = (a: Any, id: string): boolean => a.getTracks().some((t: Any) => t.id === id);
  const playedTrack = (n: number): Any =>
    editor.arrangement.getTracks().find((t: Any) => t.id === playedId(n));
  const slotOf = (id: string) => els.findIndex((el, n) => el.trackId === id || 'app' + n === id);
  for (const name of EVENTS) {
    editor.addEventListener(name, (e: Any) =>
      events.push(name + ' ' + (e.detail.trackId ? slotOf(e.detail.trackId) : ''))
    );
  }

  const appTrack = (n: number) => ({ ...createTrack({ name: 'App' + n }), id: appId(n) });
  const newClip = () => {
    const clip = document.createElement('daw-audio-clip');
    made += 1;
    clip.setAttribute('src', '/c.wav');
    clip.setAttribute('name', 'c' + made);
    clip.setAttribute('start', String(made * 4));
    return clip;
  };
  const firstClip = (n: number): Any => els[n].querySelector('daw-audio-clip');

  // Each does its step, or returns false when it does not apply now.
  const ops: Record<string, (n: number) => unknown> = {
    takeOut: (n) => editor.contains(els[n]) && els[n].remove(),
    putBack: (n) => !editor.contains(els[n]) && editor.append(els[n]),
    putBackAndSet: (n) => {
      if (editor.contains(els[n])) return false;
      editor.append(els[n]);
      els[n].volume = 0.3;
      return true;
    },
    move: (n) => editor.contains(els[n]) && editor.prepend(els[n]),
    addClipElement: (n) => n < 2 && els[n].append(newClip()),
    takeClipOut: (n) => {
      const clip = firstClip(n);
      if (!clip) return false;
      clip.remove();
      looseClips.push(clip);
      return true;
    },
    putClipBack: (n) => n < 2 && looseClips.length > 0 && els[n].append(looseClips.pop()),
    moveClip: (n) => n < 2 && firstClip(n) !== null && els[1 - n].append(firstClip(n)),
    src: (n) => n === 2 && els[n].setAttribute('src', pick(['/a.wav', '/b.wav', '/c.wav'])),
    volume: (n) => void (els[n].volume = Math.round(random() * 10) / 10),
    name: (n) => void (els[n].name = pick(['Pa', 'Pb', ''])),
    removeTrack: (n) => !!playedTrack(n) && editor.removeTrack(playedId(n)),
    updateTrack: (n) =>
      !!playedTrack(n) && editor.updateTrack(playedId(n), { name: 'U' + n, volume: 0.5 }),
    settings: (n) =>
      !!playedTrack(n) && editor.updateTrack(playedId(n), { spectrogramConfig: { fftSize: 512 } }),
    addClip: (n) => {
      if (!playedTrack(n)) return false;
      made += 1;
      editor
        .addClip(playedId(n), { src: '/c.wav', name: 'm' + made, start: made * 4 })
        .catch(() => events.push('addClip rejected'));
      return true;
    },
    removeClip: (n) =>
      !!playedTrack(n)?.clips.length && editor.removeClip(playedTrack(n).clips[0].id),
    ownUndo: () => own.canUndo && own.undo(),
    ownRedo: () => own.canRedo && own.redo(),
    ownRemove: (n) => holds(own, els[n].trackId) && own.removeTrack(els[n].trackId),
    handIn: () => {
      if (handed) return false;
      // The ids the page no longer has are in it from the start.
      const free = [0, 1, 2].filter(
        (n) => !editor._trackElements.has(els[n].trackId) && !holds(own, els[n].trackId)
      );
      const next = createArrangement({ tracks: free.map(appTrack) });
      editor.arrangement = next;
      handed = next;
      return true;
    },
    handBack: () => {
      if (!handed) return false;
      editor.arrangement = null;
      handed = null;
      return true;
    },
    share: (n) => !!handed && !holds(handed, appId(n)) && handed.addTrack(appTrack(n)),
    startTake: (n) => {
      if (take || !playedTrack(n)) return false;
      take = addFakeTake(editor.arrangement, playedId(n));
      return true;
    },
    endTake: () => {
      if (!take) return false;
      take.end();
      take = null;
      return true;
    },
  };
  const often = ['handIn', 'handBack', 'share', 'putBack', 'endTake'];
  const bag = [...Object.keys(ops), ...often, ...often];

  const describeTracks = (a: Any) =>
    a?.getTracks().map((t: Any) => ({
      name: t.name,
      volume: a.getMixer().get(t.id).volume,
      clips: t.clips.map((c: Any) => c.name + '@' + c.start),
    }));
  const snapshot = (step: string) =>
    JSON.stringify({
      step,
      own: describeTracks(own),
      canUndo: own.canUndo,
      handed: describeTracks(handed),
      listed: editor.tracks.map((t: Any) => [t.name, t.volume, t.clips.length]),
      elements: els.map((el) =>
        editor.contains(el) ? [el.volume, editor._trackLinkState(el.trackId)] : 'out'
      ),
      events: events.splice(0),
    });

  const seen: string[] = [];
  while (seen.length < STEPS) {
    const name = pick(bag);
    const n = Math.floor(random() * 3);
    let step = name + ' ' + n;
    try {
      if (ops[name](n) === false) continue;
    } catch {
      step += ' throws'; // a take is on the track, say
    }
    // One step in five shares its task with the next.
    if (random() > 0.2) await tick(2);
    seen.push(snapshot(step));
  }
  take?.end();
  editor.arrangement = null;
  handed = null;
  await tick(4);
  await settle(editor);
  await tick(4);
  seen.push(snapshot('end'));
  editor.remove();
  vi.restoreAllMocks();
  return seen;
}

describe('the ids of the page given to the app’s tracks change nothing', () => {
  it(
    SEEDS + ' seeded orders of ' + STEPS + ' steps',
    async () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const distinct = await walk(seed, false);
        const shared = await walk(seed, true);
        expect(shared, 'seed ' + seed).toEqual(distinct);
      }
    },
    60_000
  );
});
