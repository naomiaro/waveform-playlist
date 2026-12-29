import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@waveform-playlist/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/engine')>()),
  constrainClipDrag: vi.fn(),
}));

// Must import after mock setup
import { ClipCollisionModifier } from '../modifiers/ClipCollisionModifier';
import { constrainClipDrag } from '@waveform-playlist/engine';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import { MUSICAL_TIME, TEMPO } from './helpers/tempo';
import { evenTime } from './helpers/evenTime';

const mockedConstrainClipDrag = vi.mocked(constrainClipDrag);

/**
 * The view's rate in these cases: one sample per second, so a clip time in
 * seconds and its sample count are the same number. The last case uses a
 * real rate.
 */
const RATE = 1;

/** Helper to build a minimal AudioClip for testing; the counts are samples at RATE. */
function makeClip(overrides: {
  id: string;
  startSample?: number;
  durationSamples?: number;
}): AudioClip {
  const { id, startSample = 0, durationSamples = 44100 } = overrides;
  return {
    id,
    start: startSample / RATE,
    duration: durationSamples / RATE,
    offset: 0,
  } as AudioClip;
}

/** Helper to build a minimal ClipTrack for testing. */
function makeTrack(clips: AudioClip[]): ClipTrack {
  return {
    kind: 'audio',
    volume: 1,
    pan: 0,
    id: 'track-1',
    name: 'Track 1',
    clips,
    muted: false,
    soloed: false,
  } satisfies ClipTrack;
}

/** What the modifier reads of an arrangement. */
const arrangementOf = (getTracks: () => ClipTrack[]) => ({ getTracks, musicalTime: MUSICAL_TIME });

/** Creates a modifier instance with the given options. */
function createModifier(options?: { tracks: ClipTrack[]; samplesPerPixel: number }) {
  const withRate = options && {
    arrangement: arrangementOf(() => options.tracks),
    axis: evenTime(options.samplesPerPixel, RATE),
  };
  // ClipCollisionModifier extends Modifier which requires a manager.
  // We only test apply(), so pass a minimal stub as the manager.
  const manager = {} as ConstructorParameters<typeof ClipCollisionModifier>[0];
  const modifier = new ClipCollisionModifier(manager, withRate);
  return modifier;
}

/** Builds a DragOperation-like object that apply() consumes. */
function makeOperation(overrides: {
  transform?: { x: number; y: number };
  sourceData?: Record<string, unknown> | null;
}) {
  const { transform = { x: 0, y: 0 }, sourceData } = overrides;
  return {
    transform,
    source: sourceData === null ? null : sourceData ? { data: sourceData } : undefined,
  } as Parameters<ClipCollisionModifier['apply']>[0];
}

describe('ClipCollisionModifier', () => {
  beforeEach(() => {
    mockedConstrainClipDrag.mockReset();
  });

  describe('boundary trim operations', () => {
    it('returns zero transform when boundary is "left"', () => {
      const clip = makeClip({ id: 'c1' });
      const track = makeTrack([clip]);
      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel: 1000,
      });

      const op = makeOperation({
        transform: { x: 50, y: 10 },
        sourceData: { clipId: 'c1', boundary: 'left', trackIndex: 0, clipIndex: 0 },
      });

      const result = modifier.apply(op);
      expect(result).toEqual({ x: 0, y: 0 });
    });

    it('returns zero transform when boundary is "right"', () => {
      const clip = makeClip({ id: 'c1' });
      const track = makeTrack([clip]);
      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel: 1000,
      });

      const op = makeOperation({
        transform: { x: -30, y: 5 },
        sourceData: { clipId: 'c1', boundary: 'right', trackIndex: 0, clipIndex: 0 },
      });

      const result = modifier.apply(op);
      expect(result).toEqual({ x: 0, y: 0 });
    });

    it('does not call constrainClipDrag for boundary operations', () => {
      const clip = makeClip({ id: 'c1' });
      const track = makeTrack([clip]);
      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel: 1000,
      });

      const op = makeOperation({
        transform: { x: 100, y: 0 },
        sourceData: { clipId: 'c1', boundary: 'left', trackIndex: 0, clipIndex: 0 },
      });

      modifier.apply(op);
      expect(mockedConstrainClipDrag).not.toHaveBeenCalled();
    });
  });

  describe('clip move operations', () => {
    it('converts pixel delta to samples and back', () => {
      const clip = makeClip({ id: 'c1', startSample: 0 });
      const track = makeTrack([clip]);
      const samplesPerPixel = 500;

      // constrainClipDrag returns exactly what we give it (unconstrained)
      mockedConstrainClipDrag.mockReturnValue(25000); // 50px * 500spp

      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel,
      });

      const op = makeOperation({
        transform: { x: 50, y: 10 },
        sourceData: { clipId: 'c1', trackIndex: 0, clipIndex: 0 },
      });

      const result = modifier.apply(op);

      // deltaSamples = 50 * 500 = 25000
      expect(mockedConstrainClipDrag).toHaveBeenCalledWith(
        clip,
        25000,
        expect.any(Array),
        0,
        TEMPO
      );

      // result.x = 25000 / 500 = 50
      expect(result.x).toBe(50);
      // y is always locked to 0 for clip moves
      expect(result.y).toBe(0);
    });

    it('constrains movement and converts back to pixels', () => {
      const clip = makeClip({ id: 'c1', startSample: 1000 });
      const track = makeTrack([clip]);
      const samplesPerPixel = 100;

      // Constrain: requested -2000 samples, but limited to -1000
      mockedConstrainClipDrag.mockReturnValue(-1000);

      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel,
      });

      const op = makeOperation({
        transform: { x: -20, y: 5 },
        sourceData: { clipId: 'c1', trackIndex: 0, clipIndex: 0 },
      });

      const result = modifier.apply(op);

      expect(mockedConstrainClipDrag).toHaveBeenCalledWith(
        clip,
        -2000, // -20 * 100
        expect.any(Array),
        0,
        TEMPO
      );

      // Constrained: -1000 / 100 = -10
      expect(result.x).toBe(-10);
      expect(result.y).toBe(0);
    });

    it('sorts clips by startSample before passing to constrainClipDrag', () => {
      const clipA = makeClip({ id: 'a', startSample: 88200 });
      const clipB = makeClip({ id: 'b', startSample: 0 });
      const clipC = makeClip({ id: 'c', startSample: 44100 });

      // Track has clips in non-sorted order
      const track = makeTrack([clipA, clipB, clipC]);

      mockedConstrainClipDrag.mockReturnValue(0);

      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel: 100,
      });

      // Drag clipA (index 0 in the track's clips array)
      const op = makeOperation({
        transform: { x: 10, y: 0 },
        sourceData: { clipId: 'a', trackIndex: 0, clipIndex: 0 },
      });

      modifier.apply(op);

      // Sorted order: B(0), C(44100), A(88200)
      const sortedClips = mockedConstrainClipDrag.mock.calls[0][2];
      expect(sortedClips[0].id).toBe('b');
      expect(sortedClips[1].id).toBe('c');
      expect(sortedClips[2].id).toBe('a');

      // clipA is at sortedIndex 2
      const sortedIndex = mockedConstrainClipDrag.mock.calls[0][3];
      expect(sortedIndex).toBe(2);
    });

    it('passes correct sortedIndex when dragging a middle clip', () => {
      const clipA = makeClip({ id: 'a', startSample: 0, durationSamples: 10000 });
      const clipB = makeClip({ id: 'b', startSample: 20000, durationSamples: 10000 });
      const clipC = makeClip({ id: 'c', startSample: 40000, durationSamples: 10000 });

      const track = makeTrack([clipA, clipB, clipC]);
      mockedConstrainClipDrag.mockReturnValue(0);

      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel: 100,
      });

      // Drag clipB (index 1)
      const op = makeOperation({
        transform: { x: 5, y: 0 },
        sourceData: { clipId: 'b', trackIndex: 0, clipIndex: 1 },
      });

      modifier.apply(op);

      // clipB is at sorted index 1 (clips are already sorted)
      const sortedIndex = mockedConstrainClipDrag.mock.calls[0][3];
      expect(sortedIndex).toBe(1);
    });
  });

  describe('edge cases', () => {
    it('reads the tracks of the arrangement on every call', () => {
      const first = makeTrack([makeClip({ id: 'c1' })]);
      const second = makeTrack([makeClip({ id: 'c1', startSample: 500 })]);
      let current = [first];
      const modifier = new ClipCollisionModifier(
        {} as ConstructorParameters<typeof ClipCollisionModifier>[0],
        { arrangement: arrangementOf(() => current), axis: evenTime(100, RATE) }
      );
      mockedConstrainClipDrag.mockReturnValue(0);
      const operation = makeOperation({
        transform: { x: 1, y: 0 },
        sourceData: { clipId: 'c1', trackIndex: 0, clipIndex: 0 },
      });

      modifier.apply(operation);
      current = [second];
      modifier.apply(operation);

      expect(mockedConstrainClipDrag.mock.calls[0][0]).toBe(first.clips[0]);
      expect(mockedConstrainClipDrag.mock.calls[1][0]).toBe(second.clips[0]);
    });

    it('sorts a track once while its clips array is unchanged', () => {
      const track = makeTrack([
        makeClip({ id: 'late', startSample: 1000 }),
        makeClip({ id: 'early', startSample: 0 }),
      ]);
      const modifier = createModifier({ tracks: [track], samplesPerPixel: 100 });
      mockedConstrainClipDrag.mockReturnValue(0);
      const operation = makeOperation({
        transform: { x: 1, y: 0 },
        sourceData: { clipId: 'late', trackIndex: 0, clipIndex: 0 },
      });

      modifier.apply(operation);
      modifier.apply(operation);
      modifier.apply(operation);

      const sortedArgs = mockedConstrainClipDrag.mock.calls.map((call) => call[2]);
      expect(sortedArgs[0].map((c) => c.id)).toEqual(['early', 'late']);
      expect(sortedArgs[1]).toBe(sortedArgs[0]);
      expect(sortedArgs[2]).toBe(sortedArgs[0]);
      expect(mockedConstrainClipDrag.mock.calls[2][3]).toBe(1);
    });

    it('returns original transform when source is null', () => {
      const modifier = createModifier({
        tracks: [],
        samplesPerPixel: 100,
      });

      const op = makeOperation({
        transform: { x: 42, y: 7 },
        sourceData: null,
      });

      const result = modifier.apply(op);
      expect(result).toEqual({ x: 42, y: 7 });
      expect(mockedConstrainClipDrag).not.toHaveBeenCalled();
    });

    it('returns original transform when source.data is missing', () => {
      const modifier = createModifier({
        tracks: [],
        samplesPerPixel: 100,
      });

      // source exists but data is falsy
      const op = {
        transform: { x: 42, y: 7 },
        source: { data: undefined },
      } as unknown as Parameters<ClipCollisionModifier['apply']>[0];

      const result = modifier.apply(op);
      expect(result).toEqual({ x: 42, y: 7 });
    });

    it('returns original transform when options are not set', () => {
      const modifier = createModifier(undefined);

      const op = makeOperation({
        transform: { x: 10, y: 3 },
        sourceData: { clipId: 'c1', trackIndex: 0, clipIndex: 0 },
      });

      const result = modifier.apply(op);
      expect(result).toEqual({ x: 10, y: 3 });
      expect(mockedConstrainClipDrag).not.toHaveBeenCalled();
    });

    it('returns original transform when trackIndex is out of bounds', () => {
      const clip = makeClip({ id: 'c1' });
      const track = makeTrack([clip]);

      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel: 100,
      });

      const op = makeOperation({
        transform: { x: 15, y: 2 },
        sourceData: { clipId: 'c1', trackIndex: 5, clipIndex: 0 },
      });

      const result = modifier.apply(op);
      expect(result).toEqual({ x: 15, y: 2 });
      expect(mockedConstrainClipDrag).not.toHaveBeenCalled();
    });

    it('returns original transform when the clip id is not in the track', () => {
      const clip = makeClip({ id: 'c1' });
      const track = makeTrack([clip]);

      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel: 100,
      });

      const op = makeOperation({
        transform: { x: 15, y: 2 },
        sourceData: { clipId: 'missing', trackIndex: 0, clipIndex: 99 },
      });

      const result = modifier.apply(op);
      expect(result).toEqual({ x: 15, y: 2 });
      expect(mockedConstrainClipDrag).not.toHaveBeenCalled();
    });

    it('handles zero pixel transform', () => {
      const clip = makeClip({ id: 'c1', startSample: 1000 });
      const track = makeTrack([clip]);

      mockedConstrainClipDrag.mockReturnValue(0);

      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel: 256,
      });

      const op = makeOperation({
        transform: { x: 0, y: 0 },
        sourceData: { clipId: 'c1', trackIndex: 0, clipIndex: 0 },
      });

      const result = modifier.apply(op);

      expect(mockedConstrainClipDrag).toHaveBeenCalledWith(clip, 0, [clip], 0, TEMPO);
      expect(result).toEqual({ x: 0, y: 0 });
    });

    it('handles fractional pixel result from sample conversion', () => {
      const clip = makeClip({ id: 'c1', startSample: 0 });
      const track = makeTrack([clip]);
      const samplesPerPixel = 300;

      // Return a value that does not divide evenly by samplesPerPixel
      mockedConstrainClipDrag.mockReturnValue(1000);

      const modifier = createModifier({
        tracks: [track],
        samplesPerPixel,
      });

      const op = makeOperation({
        transform: { x: 10, y: 0 },
        sourceData: { clipId: 'c1', trackIndex: 0, clipIndex: 0 },
      });

      const result = modifier.apply(op);

      // 1000 / 300 = 3.333...
      expect(result.x).toBeCloseTo(1000 / 300);
      expect(result.y).toBe(0);
    });

    // Plain JavaScript written for the options of an earlier release.
    it.each([
      [
        'an axis',
        {
          samplesPerPixel: 1000,
          sampleRate: RATE,
          arrangement: arrangementOf(() => [makeTrack([])]),
        },
      ],
      ['an arrangement', { tracks: [makeTrack([])], axis: evenTime(1000, RATE) }],
    ])('without %s it leaves the transform alone and warns once', (_name, given) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const modifier = new ClipCollisionModifier(
        {} as ConstructorParameters<typeof ClipCollisionModifier>[0],
        given as never
      );
      const op = makeOperation({
        transform: { x: 48, y: 0 },
        sourceData: { clipId: 'c1', trackIndex: 0, clipIndex: 0 },
      });

      expect(modifier.apply(op)).toEqual({ x: 48, y: 0 });
      expect(modifier.apply(op)).toEqual({ x: 48, y: 0 });
      expect(mockedConstrainClipDrag).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('`arrangement`'));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('`axis`'));
      warn.mockRestore();
    });

    it('a pixel is as long as the axis says', () => {
      const clip = { id: 'c1', start: 0, duration: 1, offset: 0 } as AudioClip;
      const track = makeTrack([clip]);
      // 48 px at 1000 samples per pixel on a 48000 view is one second.
      mockedConstrainClipDrag.mockReturnValue(0.5);
      const modifier = new ClipCollisionModifier(
        {} as ConstructorParameters<typeof ClipCollisionModifier>[0],
        { arrangement: arrangementOf(() => [track]), axis: evenTime(1000) }
      );

      const result = modifier.apply(
        makeOperation({
          transform: { x: 48, y: 0 },
          sourceData: { clipId: 'c1', trackIndex: 0, clipIndex: 0 },
        })
      );

      expect(mockedConstrainClipDrag).toHaveBeenCalledWith(clip, 1, [clip], 0, TEMPO);
      expect(result.x).toBeCloseTo(24, 9);
    });
  });

  // #934: `trackIndex` is the row the clip was drawn in. With a `trackId` in
  // the data the track is found by it,
  // as `useClipDragHandlers` finds it: the two must name the same clip, or the
  // handler moves one clip by a transform bounded by another's neighbours.
  describe("the track is the one the data's trackId names", () => {
    const upperClip = makeClip({ id: 'x', startSample: 0 });
    // A clip id is on one track only (#1034).
    const lowerClip = makeClip({ id: 'y', startSample: 3 * 44100 });
    const upper = { ...makeTrack([upperClip]), id: 'upper' } as ClipTrack;
    const lower = { ...makeTrack([lowerClip]), id: 'lower' } as ClipTrack;

    it('a row index that is out of date does not hand the drag to another track', () => {
      mockedConstrainClipDrag.mockImplementation((_clip, delta) => delta);
      // Drawn as [upper, lower], now [lower, upper]: the data still says row 0.
      const modifier = createModifier({ tracks: [lower, upper], samplesPerPixel: 1000 });
      modifier.apply(
        makeOperation({
          transform: { x: 10, y: 0 },
          sourceData: { clipId: 'x', trackId: 'upper', trackIndex: 0, clipIndex: 0 },
        })
      );
      expect(mockedConstrainClipDrag).toHaveBeenCalledTimes(1);
      expect(mockedConstrainClipDrag.mock.calls[0][0]).toBe(upperClip);
    });

    it('a trackId that names no track leaves the transform alone, whatever the row', () => {
      const modifier = createModifier({ tracks: [lower, upper], samplesPerPixel: 1000 });
      const result = modifier.apply(
        makeOperation({
          transform: { x: 10, y: 4 },
          sourceData: { clipId: 'x', trackId: 'gone', trackIndex: 0, clipIndex: 0 },
        })
      );
      expect(result).toEqual({ x: 10, y: 4 });
      expect(mockedConstrainClipDrag).not.toHaveBeenCalled();
    });

    it('data without a trackId goes by the row', () => {
      mockedConstrainClipDrag.mockImplementation((_clip, delta) => delta);
      const modifier = createModifier({ tracks: [lower, upper], samplesPerPixel: 1000 });
      modifier.apply(
        makeOperation({
          transform: { x: 10, y: 0 },
          sourceData: { clipId: 'y', trackIndex: 0, clipIndex: 0 },
        })
      );
      expect(mockedConstrainClipDrag.mock.calls[0][0]).toBe(lowerClip);
    });
  });
});
