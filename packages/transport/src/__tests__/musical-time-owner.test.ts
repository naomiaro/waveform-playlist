// The arrangement owns the tempos and time signatures (`arrangement.musicalTime`)
// while a real NativePlayoutAdapter plays them: whoever asks for a change, the
// clips, the loop, the engine's bpm, the transport and the arrangement say the same.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BEAT_UNITS_PER_QUARTER,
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
    timebase: 'beats',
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
    let refusedInPlay = 0;
    let refusedBetween = 0;
    const seen = new Set<string>();
    for (let seed = 1; seed <= 150; seed++) {
      const pick = random(seed);
      const isFar = pick(3) === 0;
      let ppqn = pick(3) === 0 ? 480 : 960;
      const time = (): MusicalTime => ({
        tempos: Array.from({ length: pick(4) }, (_, i) => ({
          beat: i * (1 + pick(3)) * (i > 0 ? 3 ** i : 1),
          bpm: 40 + pick(200),
          interpolation: (['step', 'linear', { type: 'curve', slope: 0.3 }] as const)[pick(3)],
        })).filter((t, i, all) => i === 0 || t.beat > all[i - 1].beat),
        meters: Array.from({ length: pick(3) }, (_, i) => ({
          beat: i * 12,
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
      const conversions = () => tempoOf(arrangement.musicalTime);
      let loop = [1, 3].map((s) => conversions().secondsToBeat(s));
      // Where the engine rests, in beats; it is on that beat at every tempo.
      let cursor = 0;
      const rests = () => (cursor = conversions().secondsToBeat(engine!.getCurrentTime()));
      let announced = 0;
      let last = arrangement.musicalTime;
      arrangement.subscribe((change) => {
        if (change.type === 'recompute') announced++;
      });

      const steps: Record<string, () => void> = {
        set: () => arrangement.setMusicalTime(time()),
        bpm: () => engine?.setTempo(40 + pick(200)),
        bpmAt: () => engine?.setTempo(40 + pick(200), pick(8)),
        clear: () => arrangement.setMusicalTime({ tempos: [], meters: [] }),
        onTransport: () => {
          expect(() => adapter.transport.setTempo(77)).toThrow(/setMusicalTime/);
          expect(() => adapter.transport.setMeter(5, 4)).toThrow(/setMusicalTime/);
        },
        move: () => arrangement.moveClip(clipsOf(arrangement)[2].id, pick(20) / 10),
        undo: () => arrangement.undo(),
        redo: () => arrangement.redo(),
        begin: () => arrangement.beginTransaction(),
        commit: () => arrangement.commitTransaction(),
        abort: () => arrangement.abortTransaction(),
        loop: () => {
          engine?.setLoopRegion(1, 2 + pick(5));
          loop = [engine!.getState().loopStart, engine!.getState().loopEnd].map((s) =>
            conversions().secondsToBeat(s)
          );
        },
        play: () => {
          if (engine!.getState().isPlaying) engine!.stop();
          else engine!.play();
          rests();
        },
        pause: () => {
          engine!.pause();
          rests();
        },
        seek: () => {
          engine!.seek(pick(50) / 10);
          rests();
        },
        swap: () => {
          engine!.dispose();
          engine = null;
          const between = arrangement.musicalTime;
          expect(between).toEqual(last);
          if (pick(3) === 0) {
            // Refused for a clip far out, with no engine too.
            try {
              arrangement.setMusicalTime(time());
            } catch (error) {
              if (!(error instanceof RangeError)) throw error;
              refusedBetween++;
            }
          }
          const asked = arrangement.musicalTime;
          if (pick(3) === 0) ppqn = ppqn === 960 ? 480 : 960;
          adapter = make(ppqn);
          if (pick(3) === 0) adapter.transport.setTempo(77);
          engine = new EditorEngine({ arrangement, adapter });
          rests();
          expect(engine.getState().bpm).toBe(asked.tempos[0]?.bpm ?? 120);
          engine.setLoopRegion(1, 3);
          loop = [1, 3].map((s) => conversions().secondsToBeat(s));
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
          const isInPlay = isPlaying && /Pause or stop it first/.test(String(error));
          if (!isInPlay && !(error instanceof RangeError)) throw error;
          if (isInPlay) refusedInPlay++;
          else refused++;
          expect(arrangement.musicalTime, where).toBe(before.time);
          expect(arrangement.getTracks(), where).toBe(before.clips);
        }
        const now = arrangement.musicalTime;
        last = now;
        for (let beat = 0; beat < 60; beat += 7) {
          const tick = (beat * ppqn) as Tick;
          const at = conversions().beatToSeconds(beat);
          expect(adapter.transport.tickToTime(tick), where).toBeCloseTo(at, 8);
          const meter = [...now.meters].reverse().find((m) => m.beat <= beat);
          const { numerator, denominator } = meter ?? { numerator: 4, denominator: 4 };
          expect(adapter.transport.getMeter(tick), where).toEqual({ numerator, denominator });
        }
        expect(engine!.getState().bpm, where).toBe(now.tempos[0]?.bpm ?? 120);
        if (name !== 'swap') {
          expect(announced, where).toBeLessThanOrEqual(1);
          if (name !== 'play' && name !== 'pause')
            expect(engine!.getState().isPlaying, where).toBe(isPlaying);
        }
        const { beatToSeconds } = conversions();
        for (const clip of clipsOf(arrangement)) {
          const at = beatToSeconds(clip.startBeat!);
          if (at + 10 >= LIMIT) continue; // past the limit it keeps its start
          expect(Math.abs(clipTimeUnits(clip.start) - clipTimeUnits(at)), where).toBeLessThan(
            // A clip an edit stored in seconds is up to half a unit off its beat.
            clipTimeUnits(60 / 40 / BEAT_UNITS_PER_QUARTER)
          );
        }
        if (!engine!.getState().isPlaying) {
          const at = beatToSeconds(cursor);
          expect(Math.abs(engine!.getCurrentTime() - at), where).toBeLessThan(1e-6);
          expect(Math.abs(adapter.transport.getCurrentTime() - at), where).toBeLessThan(1e-6);
        }
        const { loopStart, loopEnd } = engine!.getState();
        [loopStart, loopEnd].forEach((seconds, k) =>
          expect(Math.abs(seconds - beatToSeconds(loop[k])), where).toBeLessThan(1e-6)
        );
      }
      engine!.dispose();
    }
    expect(refused).toBeGreaterThan(20);
    expect(refusedInPlay).toBeGreaterThan(20);
    expect(refusedBetween).toBeGreaterThan(0);
    expect(seen.size).toBe(16);
    // 4500 steps: over the default 5 s on a slow CI runner.
  }, 60_000);
});
