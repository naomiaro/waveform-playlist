// #1034: a clip id is on one track of an arrangement only, so a clip moved to
// another track leaves its track before it enters the other.
import { describe, it, expect, vi } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import type { AudioClip } from '@waveform-playlist/core';
import { moveClipToTrack } from '../interactions/clip-rehome';
import { sampleClip } from './helpers/samples';

function clip(id: string, startSample: number, extra: Partial<AudioClip> = {}): AudioClip {
  return {
    ...sampleClip({ startSample, durationSamples: 48000, sourceDurationSamples: 48000 }),
    id,
    ...extra,
  };
}

const layout = (arrangement: Arrangement) =>
  arrangement.getTracks().map((t) => [t.id, t.clips.map((c) => c.id)]);

const NOTES = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];

describe('moveClipToTrack (#1034)', () => {
  it('moves the clip with its id, never on two tracks, in one undo step', () => {
    const arrangement = createArrangement({
      tracks: [
        { ...createTrack({ name: 'A', clips: [clip('a1', 0), clip('m', 96000)] }), id: 'A' },
        { ...createTrack({ name: 'B', clips: [clip('b1', 0)] }), id: 'B' },
      ],
    });
    const seen: string[][][] = [];
    arrangement.subscribe(() => {
      seen.push(arrangement.getTracks().map((t) => t.clips.map((c) => c.id)));
    });

    expect(moveClipToTrack(arrangement, 'A', 'B', 'm', 'audio')).toBeNull();

    expect(layout(arrangement)).toEqual([
      ['A', ['a1']],
      ['B', ['b1', 'm']],
    ]);
    expect(seen.length).toBeGreaterThan(0);
    for (const state of seen) {
      expect(state.flat().filter((id) => id === 'm').length).toBeLessThanOrEqual(1);
    }
    arrangement.undo();
    expect(layout(arrangement)).toEqual([
      ['A', ['a1', 'm']],
      ['B', ['b1']],
    ]);
  });

  it.each([false, true])(
    'an overlap is refused before anything changes (inside an app transaction: %s)',
    (inApp) => {
      const arrangement = createArrangement({
        tracks: [
          { ...createTrack({ name: 'A', clips: [clip('m', 0)] }), id: 'A' },
          { ...createTrack({ name: 'B', clips: [clip('b1', 24000)] }), id: 'B' },
        ],
      });
      if (inApp) arrangement.beginTransaction();
      const before = arrangement.getTracks();

      const error = moveClipToTrack(arrangement, 'A', 'B', 'm', 'audio');

      expect(error?.message).toBe(
        '[waveform-playlist] Track "B": clip "m" overlaps clip "b1". Clips on a track cannot overlap.'
      );
      expect(arrangement.getTracks()).toBe(before);
      expect(arrangement.inTransaction).toBe(inApp);
    }
  );

  it.each([false, true])(
    'a target track of the other kind than the caller says refuses before anything changes (inside an app transaction: %s)',
    (inApp) => {
      // The caller says the target is an audio track, but it holds a MIDI
      // clip: the arrangement refuses the audio clip there.
      const arrangement = createArrangement({
        tracks: [
          { ...createTrack({ name: 'A', clips: [clip('m', 0), clip('a2', 96000)] }), id: 'A' },
          {
            ...createTrack({
              name: 'B',
              kind: 'midi',
              clips: [clip('n', 96000, { midiNotes: NOTES })],
            }),
            id: 'B',
          },
        ],
      });
      if (inApp) arrangement.beginTransaction();
      const before = arrangement.getTracks();

      const error = moveClipToTrack(arrangement, 'A', 'B', 'm', 'audio');

      expect(error?.message).toBe(
        '[waveform-playlist] Track "B" is a midi track but its clip "m" is an audio clip. ' +
          'A track holds one kind of clip: put the clip on a track of its own kind ' +
          '(splitTrackByKind() splits a track that has both).'
      );
      expect(arrangement.getTracks()).toBe(before);
      expect(arrangement.inTransaction).toBe(inApp);
      // The app's transaction holds no trace of the refused move.
      if (inApp) arrangement.commitTransaction();
      expect(arrangement.canUndo).toBe(false);
    }
  );

  it('a refused move inside an app transaction leaves the app its own one undo step', () => {
    const arrangement = createArrangement({
      tracks: [
        { ...createTrack({ name: 'A', clips: [clip('m', 0), clip('a2', 96000)] }), id: 'A' },
        {
          ...createTrack({
            name: 'B',
            kind: 'midi',
            clips: [clip('n', 96000, { midiNotes: NOTES })],
          }),
          id: 'B',
        },
      ],
    });
    arrangement.beginTransaction();
    arrangement.removeClip('A', 'a2');
    expect(moveClipToTrack(arrangement, 'A', 'B', 'm', 'audio')).toBeInstanceOf(Error);
    arrangement.commitTransaction();

    expect(layout(arrangement)).toEqual([
      ['A', ['m']],
      ['B', ['n']],
    ]);
    arrangement.undo();
    expect(layout(arrangement)).toEqual([
      ['A', ['m', 'a2']],
      ['B', ['n']],
    ]);
    expect(arrangement.canUndo).toBe(false);
    arrangement.redo();
    expect(layout(arrangement)).toEqual([
      ['A', ['m']],
      ['B', ['n']],
    ]);
  });

  it.each([false, true])(
    'a refusal after the first update: the put-back past a throwing adapter still returns the refusal, and the adapter error is passed on (#1224; app transaction: %s)',
    (appTransaction) => {
      const arrangement = createArrangement({
        tracks: [
          { ...createTrack({ name: 'A', clips: [clip('m', 0)] }), id: 'A' },
          { ...createTrack({ name: 'B', clips: [clip('b1', 96000)] }), id: 'B' },
        ],
      });
      const down = new Error('adapter down');
      // A listener that throws after the change, as the engine's does when its adapter throws.
      (arrangement as unknown as { onChange(listener: () => void): void }).onChange(() => {
        throw down;
      });
      const refused = new Error('refused');
      const real = arrangement.updateTrack.bind(arrangement);
      let calls = 0;
      vi.spyOn(arrangement, 'updateTrack').mockImplementation((...args) => {
        calls += 1;
        if (calls === 2) throw refused;
        return real(...args);
      });
      const onAdapterError = vi.fn();
      if (appTransaction) arrangement.beginTransaction();

      let result: Error | null = null;
      expect(() => {
        result = moveClipToTrack(arrangement, 'A', 'B', 'm', 'audio', onAdapterError);
      }).not.toThrow();

      expect(result).toBe(refused);
      expect(onAdapterError).toHaveBeenCalledWith(down);
      if (!appTransaction) {
        expect(layout(arrangement)).toEqual([
          ['A', ['m']],
          ['B', ['b1']],
        ]);
      }
    }
  );

  it('a refusal after the first update: an adapter that throws only on the put-back is passed on (#1224)', () => {
    const arrangement = createArrangement({
      tracks: [
        { ...createTrack({ name: 'A', clips: [clip('m', 0)] }), id: 'A' },
        { ...createTrack({ name: 'B', clips: [clip('b1', 96000)] }), id: 'B' },
      ],
    });
    const down = new Error('adapter down on the put-back');
    let putBack = false;
    (arrangement as unknown as { onChange(listener: () => void): void }).onChange(() => {
      if (putBack) throw down;
    });
    const real = arrangement.updateTrack.bind(arrangement);
    let calls = 0;
    vi.spyOn(arrangement, 'updateTrack').mockImplementation((...args) => {
      calls += 1;
      if (calls === 2) {
        putBack = true;
        throw new Error('refused');
      }
      return real(...args);
    });
    const onAdapterError = vi.fn();

    const result = moveClipToTrack(arrangement, 'A', 'B', 'm', 'audio', onAdapterError);

    expect(result?.message).toBe('refused');
    expect(onAdapterError.mock.calls).toEqual([[down]]);
    expect(layout(arrangement)).toEqual([
      ['A', ['m']],
      ['B', ['b1']],
    ]);
  });
});
