import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, ClipTrack } from '@waveform-playlist/core';
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { NativePlayoutAdapter } from '../adapter';
import { mockContext, RATE } from './helpers/playing';

/** An app's `arrangement.setTracks()` during a play, through the engine and the adapter. */
const IDS = ['A', 'B', 'C'];
const songTrack = (id: string, i: number): ClipTrack => ({
  ...createTrack({
    name: id,
    kind: 'audio',
    clips: [
      createClipFromSeconds({
        audioBuffer: { duration: 60, length: 60 * RATE, sampleRate: RATE } as AudioBuffer,
        start: 0,
        // Tells the sources of the tracks apart, whatever their length is.
        offset: i,
        duration: 50,
      }),
    ],
  }),
  id,
});
const edited = (track: ArrangementTrack, duration: number): ArrangementTrack => ({
  ...track,
  clips: [{ ...(track.clips[0] as AudioClip), duration }],
});

describe('arrangement.setTracks() during a play, with effects on every track', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each<[string, (track: ArrangementTrack, call: number) => ArrangementTrack, string[]]>([
    ['none changes', (track) => track, []],
    ['one changes', (track, call) => (track.id === 'A' ? edited(track, 50 - call) : track), ['A']],
    ['all change', (track, call) => edited(track, 50 - call), IDS],
  ])('at every frame, %s: each plays on, connected once', (_name, change, changed) => {
    const { context, played } = mockContext();
    const arrangement = createArrangement({ tracks: IDS.map(songTrack) });
    const adapter = new NativePlayoutAdapter(context as unknown as AudioContext);
    const engine = new EditorEngine({ adapter, arrangement });
    for (const id of IDS) {
      const effect = { ...context.createGain() } as unknown as AudioNode;
      adapter.transport.connectTrackEffects(id, effect, effect);
    }
    const advance = (ms: number) => {
      context.currentTime += ms / 1000;
      vi.advanceTimersByTime(ms);
    };
    engine.play(0);
    for (let i = 0; i < 10; i++) advance(25);
    for (let call = 1; call <= 30; call++) {
      arrangement.setTracks(arrangement.getTracks().map((track) => change(track, call)));
      advance(16);
    }
    for (let i = 0; i < 10; i++) advance(25);

    const zero = played[0].start;
    IDS.forEach((id, i) => {
      const pieces = played.filter(
        ({ start, end, offset }) => end > start && Math.abs(offset - (start - zero) - i) < 0.001
      );
      pieces.slice(1).forEach(({ start }, k) => expect(start).toBeCloseTo(pieces[k].end, 6));
      expect(pieces.length > 1).toBe(changed.includes(id));
      const last = pieces[pieces.length - 1];
      expect(last.end).toBeGreaterThan(context.currentTime + 10);
      expect(last.isConnected()).toBe(true);
    });
    engine.dispose();
  });
});
