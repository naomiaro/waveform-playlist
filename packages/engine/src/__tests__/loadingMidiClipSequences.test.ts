// Random edits, tempo changes, undos and loads that settle in any order, on MIDI
// clips that name files: whatever the order, each clip ends as if its file had
// been there from the beginning.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  beatUnits,
  createTrack,
  isLoadingClip,
  isLoadingMidiClip,
  secondsAtBeat,
} from '@waveform-playlist/core';
import type { ClipSource, MidiClip, NewTrack } from '@waveform-playlist/core';
import { EditorEngine, createArrangement, songTempoOf } from '../index';
import type { MidiSource } from '../index';
import { recordingAdapter } from './helpers/recordingAdapter';

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FILES = ['/a.mid', '/b.mid', '/c.mid'];
/** Each track of each file has a length and a program of its own. */
const fileOf = (src: string): MidiSource => ({
  tracks: [0, 1].map((i) => ({
    name: `${src} ${i}`,
    channel: i,
    programNumber: FILES.indexOf(src) * 10 + i,
    notes: [
      {
        midi: 60,
        name: 'C4',
        startBeat: 0,
        durationBeats: 1 + FILES.indexOf(src) + i,
        velocity: 1,
      },
    ],
  })),
});

interface Load {
  src: string;
  signal: AbortSignal;
  ok(file: MidiSource): void;
  fail(error: Error): void;
}

/** With `isMoving`, clips are moved and trimmed too: each is where the edits left it, over no other. */
async function run(seed: number, isMoving = false): Promise<void> {
  const random = mulberry32(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  let open: Load[] = [];
  const arrangement = createArrangement({
    loadMidiSource: (src: ClipSource, { signal }) =>
      new Promise((ok, fail) => {
        const live = open.filter((load) => !load.signal.aborted && load.src === src);
        expect(live, `seed ${seed}: two loads of ${String(src)}`).toHaveLength(0);
        open.push({ src: src as string, signal, ok, fail });
      }),
  });
  let engine = new EditorEngine({ arrangement, adapter: recordingAdapter() });
  const flush = () => new Promise<void>((done) => setImmediate(done));
  const settle = async (load: Load, isOk: boolean) => {
    open = open.filter((other) => other !== load);
    if (isOk) load.ok(fileOf(load.src));
    else load.fail(new Error('no'));
    await flush();
  };
  const empty: NewTrack = { ...createTrack({ name: 'M', kind: 'midi' }), id: 'M', clips: [] };
  arrangement.addTrack(empty);
  /** What each clip was given. */
  const given = new Map<string, { src: string; midiTrack: number; startBeat: number }>();
  let count = 0;

  const check = () => {
    const tempo = songTempoOf(arrangement);
    const clips = [...(arrangement.getTracks()[0]?.clips ?? [])] as MidiClip[];
    clips.sort((a, b) => a.startBeat! - b.startBeat!);
    clips.forEach((clip, i) => {
      const from = given.get(clip.id)!;
      const at = `seed ${seed}, clip ${clip.id}`;
      const next = clips[i + 1];
      if (!isMoving) expect(clip.startBeat, at).toBe(from.startBeat);
      expect(clip.start, at).toBe(secondsAtBeat(tempo, clip.startBeat!));
      if (next) expect(beatUnits(clip.startBeat!), at).toBeLessThan(beatUnits(next.startBeat!));
      if (isLoadingClip(clip)) return;
      const source = fileOf(from.src).tracks[from.midiTrack];
      expect(clip.midiNotes, at).toEqual(source.notes);
      expect(clip.midiProgram, at).toBe(source.programNumber);
      if (next) {
        expect(beatUnits(clip.startBeat!) + beatUnits(clip.durationBeats!), at).toBeLessThanOrEqual(
          beatUnits(next.startBeat!)
        );
      }
    });
  };

  const steps: (() => void | Promise<void>)[] = [
    () => {
      const taken = new Set([...given.values()].map(({ startBeat }) => startBeat));
      const startBeat = Math.floor(random() * 40) / 2;
      if (taken.has(startBeat)) return;
      const id = `c${count++}`;
      const clip = { src: pick(FILES), midiTrack: Math.floor(random() * 2), startBeat };
      given.set(id, clip);
      try {
        arrangement.addClip(
          'M',
          { kind: 'midi' as const, id, ...clip },
          { undoable: random() < 0.5 }
        );
      } catch (error) {
        expect(String(error)).toMatch(/overlap/);
        given.delete(id);
      }
    },
    () => {
      const clip = pick(arrangement.getTracks()[0]?.clips ?? []);
      if (clip) arrangement.removeClip(clip.id, { undoable: random() < 0.5 });
    },
    () => arrangement.updateTrack('M', (t) => ({ ...t, name: `N${count++}` })),
    () => arrangement.undo(),
    () => arrangement.redo(),
    () =>
      arrangement.setMusicalTime({
        tempos: [
          { beat: 0, bpm: 60 + random() * 120 },
          { beat: 7, bpm: 60 + random() * 120 },
        ],
        meters: [],
      }),
    () => arrangement.retry(pick(FILES)),
    async () => {
      engine.dispose();
      engine = new EditorEngine({ arrangement, adapter: recordingAdapter() });
      await flush();
    },
    async () => {
      const load = pick(open);
      if (load) await settle(load, random() < 0.7);
    },
  ];
  if (isMoving) {
    const anyClip = () => pick(arrangement.getTracks()[0]?.clips ?? [])?.id ?? 'none';
    const delta = () => pick([-1000, -1, -0.3, 0.3, 1, 1000]) * random();
    steps.push(
      () => void arrangement.moveClip(anyClip(), delta()),
      () => arrangement.trimClip(anyClip(), pick(['left', 'right'] as const), delta())
    );
  }
  for (let i = 0; i < 50; i++) {
    await pick(steps)();
    await flush();
    check();
  }

  for (const src of FILES) arrangement.retry(src);
  await flush();
  while (open.length > 0) await settle(open[0], true);
  // Every state it can go back or forward to has its notes too.
  while (arrangement.canUndo) arrangement.undo();
  for (;;) {
    check();
    expect(
      arrangement.getTracks().flatMap(({ clips }) => clips.filter(isLoadingMidiClip)),
      `seed ${seed}`
    ).toEqual([]);
    if (!arrangement.canRedo) break;
    arrangement.redo();
  }
  engine.dispose();
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

describe('random sequences on MIDI clips that load', { timeout: 60_000 }, () => {
  it('leave every clip with its notes, on its beat, over no other', async () => {
    for (let seed = 1; seed <= 150; seed++) await run(seed);
  });

  it('leave every clip over no other when clips are moved and trimmed too', async () => {
    for (let seed = 1; seed <= 300; seed++) await run(seed, true);
  });
});
