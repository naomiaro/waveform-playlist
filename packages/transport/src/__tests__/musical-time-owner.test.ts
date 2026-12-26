// The arrangement owns the tempos and time signatures (`arrangement.musicalTime`)
// while a real NativePlayoutAdapter plays them: whoever changes them, the
// clips, the loop, the engine's bpm and the arrangement say the same.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clipTimeUnits,
  createClipFromSeconds,
  createTrack,
  tempoOf,
  type AudioClip,
  type MusicalTime,
} from '@waveform-playlist/core';
import { createArrangement, EditorEngine, type Arrangement } from '@waveform-playlist/engine';
import { NativePlayoutAdapter } from '../adapter';
import type { Tick } from '../types';

function mockContext() {
  const node = () => ({
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  return {
    sampleRate: 48000,
    currentTime: 1,
    outputLatency: 0,
    state: 'running',
    destination: node(),
    createGain: vi.fn(node),
    createChannelSplitter: vi.fn(node),
    createChannelMerger: vi.fn(node),
    createBuffer: vi.fn(() => ({ getChannelData: () => new Float32Array(4800) })),
  };
}
const make = (ppqn = 960) =>
  new NativePlayoutAdapter(mockContext() as unknown as AudioContext, { ppqn });

const LIMIT = 2 ** 22;
const tracks = (starts: readonly number[]) => [
  createTrack({
    name: 't',
    clips: starts.map((start) =>
      createClipFromSeconds({ start, duration: 0.05, sourceDuration: 10 })
    ),
  }),
];
const clipsOf = (arrangement: Arrangement) =>
  arrangement.getTracks().flatMap((t) => t.clips as readonly AudioClip[]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a change on the transport itself', () => {
  it('moves the clips, the loop and the bpm of the engine', () => {
    const arrangement = createArrangement({ tracks: tracks([2]) });
    const adapter = make();
    const engine = new EditorEngine({ arrangement, adapter });
    engine.setLoopRegion(1, 2);
    const told = vi.fn();
    arrangement.subscribe(told);
    adapter.transport.setTempo(60);
    expect(clipsOf(arrangement)[0].start).toBe(4);
    expect(engine.getState()).toMatchObject({ bpm: 60, loopStart: 2, loopEnd: 4 });
    expect(told).toHaveBeenCalledTimes(1);
    adapter.transport.setMeter(3, 4);
    expect(arrangement.musicalTime.meters).toEqual([{ tick: 0, numerator: 3, denominator: 4 }]);
    expect(told).toHaveBeenCalledTimes(2);
  });

  it('is not heard any more after the engine let go of a kept adapter', () => {
    const arrangement = createArrangement({ tracks: tracks([2]) });
    const adapter = make();
    new EditorEngine({ arrangement, adapter }).dispose({ keepAdapter: true });
    adapter.transport.setTempo(60);
    expect(clipsOf(arrangement)[0].start).toBe(2);
    expect(arrangement.musicalTime.tempos).toEqual([]);
  });

  it('that puts a clip past the limit is made, and the clip keeps its start', () => {
    const arrangement = createArrangement({ tracks: tracks([2, LIMIT - 10]) });
    const adapter = make();
    new EditorEngine({ arrangement, adapter });
    adapter.transport.setTempo(60);
    expect(clipsOf(arrangement).map((clip) => clip.start)).toEqual([4, LIMIT - 10]);
  });
});

/** Deterministic, so a failure names its seed. */
function random(seed: number) {
  let state = seed * 7919 + 1;
  return (below: number) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

describe('random sequences', () => {
  it('the arrangement, the adapter, the engine, the clips and the loop agree after every step', () => {
    let refused = 0;
    const seen = new Set<string>();
    for (let seed = 1; seed <= 150; seed++) {
      const pick = random(seed);
      const isFar = pick(3) === 0;
      let ppqn = pick(3) === 0 ? 480 : 960;
      const bar = () => ppqn * 4;
      const time = (): MusicalTime => ({
        tempos: Array.from({ length: pick(4) }, (_, i) => ({
          tick: i * ppqn * (1 + pick(3)) * (i > 0 ? 3 ** i : 1),
          bpm: 40 + pick(200),
          interpolation: (['step', 'linear', { type: 'curve', slope: 0.3 }] as const)[pick(3)],
        })).filter((t, i, all) => i === 0 || t.tick > all[i - 1].tick),
        meters: Array.from({ length: pick(3) }, (_, i) => ({
          tick: i * bar() * 3,
          numerator: 4,
          denominator: i === 0 ? 4 : 8,
        })),
      });
      const arrangement = createArrangement({
        tracks: tracks([0, 1.5, 3, ...(isFar ? [LIMIT / 2] : [])]),
        ...(pick(2) === 0 && { musicalTime: time() }),
      });
      let adapter = make(ppqn);
      let engine: EditorEngine | null = new EditorEngine({ arrangement, adapter });
      engine.setLoopRegion(1, 3);
      const conversions = () => tempoOf(arrangement.musicalTime, ppqn);
      let loop = [1, 3].map((s) => conversions().secondsToTicks(s));
      let announced = 0;
      let last = arrangement.musicalTime;
      arrangement.subscribe((change) => {
        if (change.type === 'recompute') announced++;
      });

      const steps: Record<string, () => void> = {
        set: () => arrangement.setMusicalTime(time()),
        bpm: () => engine?.setTempo(40 + pick(200)),
        bpmAt: () => engine?.setTempo(40 + pick(200), pick(8) * ppqn),
        transportTempo: () => adapter.transport.setTempo(40 + pick(200), (pick(8) * ppqn) as Tick),
        transportRemove: () =>
          adapter.transport.removeTempo((arrangement.musicalTime.tempos[1]?.tick ?? ppqn) as Tick),
        transportClear: () => adapter.transport.clearTempos(),
        transportMeter: () => adapter.transport.setMeter(3 + pick(5), 4),
        transportClearMeters: () => adapter.transport.clearMeters(),
        transportAll: () => (adapter.musicalTime = time()),
        move: () => arrangement.moveClip(clipsOf(arrangement)[2].id, pick(20) / 10),
        undo: () => arrangement.undo(),
        redo: () => arrangement.redo(),
        begin: () => arrangement.beginTransaction(),
        commit: () => arrangement.commitTransaction(),
        abort: () => arrangement.abortTransaction(),
        loop: () => {
          engine?.setLoopRegion(1, 2 + pick(5));
          loop = [engine!.getState().loopStart, engine!.getState().loopEnd].map((s) =>
            conversions().secondsToTicks(s)
          );
        },
        play: () => (engine!.getState().isPlaying ? engine!.stop() : engine!.play()),
        swap: () => {
          engine!.dispose();
          engine = null;
          const between = arrangement.musicalTime;
          expect(between).toEqual(last);
          if (pick(3) === 0) arrangement.setMusicalTime(time());
          const asked = arrangement.musicalTime;
          if (pick(3) === 0) ppqn = ppqn === 960 ? 480 : 960;
          adapter = make(ppqn);
          if (pick(3) === 0) adapter.transport.setTempo(77);
          engine = new EditorEngine({ arrangement, adapter });
          if (asked !== between && asked.tempos.length > 0) {
            expect(engine.getState().bpm).toBe(asked.tempos[0].bpm);
          }
          engine.setLoopRegion(1, 3);
          loop = [1, 3].map((s) => conversions().secondsToTicks(s));
        },
      };

      const done: string[] = [];
      for (let i = 0; i < 30; i++) {
        const names = Object.keys(steps);
        const name = names[pick(names.length)];
        done.push(name);
        const where = `seed ${seed}: ${done.join(', ')}`;
        announced = 0;
        const before = { time: arrangement.musicalTime, clips: arrangement.getTracks() };
        const isPlaying = engine!.getState().isPlaying;
        try {
          steps[name]();
          seen.add(name);
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
          refused++;
          expect(arrangement.musicalTime, where).toBe(before.time);
          expect(arrangement.getTracks(), where).toBe(before.clips);
        }
        const now = arrangement.musicalTime;
        last = now;
        expect(now, where).toEqual(adapter.musicalTime);
        expect(engine!.getState().bpm, where).toBe(now.tempos[0]?.bpm ?? 120);
        if (name !== 'swap') {
          expect(announced, where).toBeLessThanOrEqual(1);
          if (name !== 'play') expect(engine!.getState().isPlaying, where).toBe(isPlaying);
        }
        const { ticksToSeconds } = conversions();
        for (const clip of clipsOf(arrangement)) {
          const at = ticksToSeconds(clip.startTick!);
          if (at + 10 >= LIMIT) continue; // past the limit it keeps its start
          expect(Math.abs(clipTimeUnits(clip.start) - clipTimeUnits(at)), where).toBeLessThan(
            // A clip an edit stored in seconds is up to half a tick off its beat.
            clipTimeUnits(60 / 40 / ppqn)
          );
        }
        const { loopStart, loopEnd } = engine!.getState();
        [loopStart, loopEnd].forEach((seconds, k) =>
          expect(Math.abs(seconds - ticksToSeconds(loop[k])), where).toBeLessThan(1e-6)
        );
      }
      engine!.dispose();
    }
    expect(refused).toBeGreaterThan(20);
    expect(seen.size).toBe(18);
  });
});
