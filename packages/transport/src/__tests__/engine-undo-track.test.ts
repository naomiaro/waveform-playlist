import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack, type ClipTrack } from '@waveform-playlist/core';
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { NativePlayoutAdapter } from '../adapter';
import { mockContext, RATE } from './helpers/playing';

// How far ahead a play starts is the subject of start-lead.test.ts: here it starts now.
vi.mock('../core/start-lead', () => ({ startLead: () => 0 }));

/** An Undo that brings a track back or takes one away, through the engine and the adapter. */
const buffer = { duration: 20, length: 20 * RATE, sampleRate: RATE, numberOfChannels: 1 };
const songTrack = (id: string): ClipTrack => ({
  ...createTrack({
    name: id,
    kind: 'audio',
    clips: [
      createClipFromSeconds({
        audioBuffer: buffer as unknown as AudioBuffer,
        start: 0,
        duration: 20,
      }),
    ],
  }),
  id,
});

function song() {
  const { context, played } = mockContext();
  const arrangement = createArrangement({ tracks: ['A', 'B', 'C'].map(songTrack) });
  const adapter = new NativePlayoutAdapter(context as unknown as AudioContext);
  const engine = new EditorEngine({ adapter, arrangement });
  const effect = { ...context.createGain() } as unknown as AudioNode;
  adapter.transport.connectTrackEffects('B', effect, effect);
  const advanceBy = (ticks: number) => {
    for (let tick = 0; tick < ticks; tick++) {
      context.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
  };
  return { context, played, arrangement, adapter, engine, advanceBy };
}

describe('an Undo that changes which tracks are there, during a play', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a removed track joins where the others are; they play on, one with effects included', () => {
    const { context, played, arrangement, engine, advanceBy } = song();
    engine.play(0);
    advanceBy(8);
    arrangement.removeTrack('A');
    advanceBy(8);
    const others = played.filter(({ end }) => end > context.currentTime);
    expect(others).toHaveLength(2);

    arrangement.undo();

    const now = context.currentTime;
    const [back, ...more] = played.slice(3);
    expect(more).toEqual([]);
    expect(back.start).toBeGreaterThan(now + 0.02);
    expect(back.start).toBeLessThan(now + 0.04);
    expect(back.offset).toBeCloseTo(back.start, 6);
    advanceBy(8);
    for (const sound of [...others, back]) {
      expect(sound.end).toBeCloseTo(20, 6);
      expect(sound.isConnected()).toBe(true);
    }
    engine.dispose();
  });

  it('an added track goes; the others play on, one with effects included', () => {
    const { context, played, arrangement, engine, advanceBy } = song();
    engine.play(0);
    advanceBy(4);
    arrangement.addTrack(songTrack('D'), { undoable: true });
    advanceBy(8);
    arrangement.undo();
    expect(played).toHaveLength(4);
    expect(played[3].end).toBeLessThan(context.currentTime + 0.04);
    for (const { end } of played.slice(0, 3)) expect(end).toBeCloseTo(20, 6);
    engine.dispose();
  });

  it('stopped: nothing sounds, and the next play has every track', () => {
    const { played, arrangement, engine } = song();
    arrangement.removeTrack('A');
    arrangement.undo();
    expect(played).toHaveLength(0);
    engine.play(0);
    expect(played).toHaveLength(3);
    expect(new Set(played.map(({ start }) => start)).size).toBe(1);
    engine.dispose();
  });
});
