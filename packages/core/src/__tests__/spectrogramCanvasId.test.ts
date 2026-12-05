import { describe, it, expect } from 'vitest';
import {
  buildSpectrogramCanvasId,
  parseSpectrogramCanvasId,
  type SpectrogramCanvasIdParts,
} from '../spectrogramCanvasId';

describe('buildSpectrogramCanvasId', () => {
  it('formats as ${clipId}-ch${channelIndex}-chunk${chunkIndex}', () => {
    expect(buildSpectrogramCanvasId({ clipId: 'myclip', channelIndex: 0, chunkIndex: 5 })).toBe(
      'myclip-ch0-chunk5'
    );
    expect(buildSpectrogramCanvasId({ clipId: 'clip', channelIndex: 2, chunkIndex: 10 })).toBe(
      'clip-ch2-chunk10'
    );
  });

  it('keeps hyphens in the clip id', () => {
    expect(buildSpectrogramCanvasId({ clipId: 'a-b-c', channelIndex: 1, chunkIndex: 0 })).toBe(
      'a-b-c-ch1-chunk0'
    );
  });
});

describe('parseSpectrogramCanvasId', () => {
  it('parses clip id, channel index, and chunk index', () => {
    expect(parseSpectrogramCanvasId('myclip-ch0-chunk5')).toEqual({
      clipId: 'myclip',
      channelIndex: 0,
      chunkIndex: 5,
    });
    expect(parseSpectrogramCanvasId('clip-ch2-chunk10')).toEqual({
      clipId: 'clip',
      channelIndex: 2,
      chunkIndex: 10,
    });
  });

  it('keeps hyphens in the clip id (greedy match, anchored to trailing segment)', () => {
    expect(parseSpectrogramCanvasId('a-b-c-ch1-chunk0')).toEqual({
      clipId: 'a-b-c',
      channelIndex: 1,
      chunkIndex: 0,
    });
  });

  it('anchors to the LAST -ch{N}-chunk{M} when the clip id itself contains one', () => {
    expect(parseSpectrogramCanvasId('a-ch9-chunk9-ch1-chunk2')).toEqual({
      clipId: 'a-ch9-chunk9',
      channelIndex: 1,
      chunkIndex: 2,
    });
  });

  it('returns null when the id does not match', () => {
    expect(parseSpectrogramCanvasId('bad')).toBeNull();
    expect(parseSpectrogramCanvasId('clip-ch0')).toBeNull();
    expect(parseSpectrogramCanvasId('clip-chunk0')).toBeNull();
    expect(parseSpectrogramCanvasId('chunk0')).toBeNull();
  });
});

describe('build ∘ parse roundtrip', () => {
  const cases: SpectrogramCanvasIdParts[] = [
    { clipId: 'clip', channelIndex: 0, chunkIndex: 0 },
    { clipId: 'my-clip', channelIndex: 1, chunkIndex: 42 },
    { clipId: 'a-b-c', channelIndex: 3, chunkIndex: 7 },
    // clip id that itself looks like a canvas id — must still roundtrip
    { clipId: 'a-ch9-chunk9', channelIndex: 1, chunkIndex: 2 },
  ];
  it('parse(build(parts)) deep-equals parts', () => {
    for (const parts of cases) {
      expect(parseSpectrogramCanvasId(buildSpectrogramCanvasId(parts))).toEqual(parts);
    }
  });
});

describe('the view part (#803)', () => {
  it('appends @${viewNumber} when a view number is given', () => {
    expect(
      buildSpectrogramCanvasId({ clipId: 'c', channelIndex: 1, chunkIndex: 3, viewNumber: 2 })
    ).toBe('c-ch1-chunk3@2');
  });

  it('round-trips a view number', () => {
    const parts = { clipId: 'my-clip', channelIndex: 1, chunkIndex: 3, viewNumber: 12 };
    expect(parseSpectrogramCanvasId(buildSpectrogramCanvasId(parts))).toEqual(parts);
  });

  it('has no viewNumber key for an id without a view part', () => {
    expect(parseSpectrogramCanvasId('clip-ch0-chunk5')).not.toHaveProperty('viewNumber');
  });

  it('reads an @ inside the clip id as part of the clip id', () => {
    expect(parseSpectrogramCanvasId('x-ch0-chunk1@5-ch0-chunk2')).toEqual({
      clipId: 'x-ch0-chunk1@5',
      channelIndex: 0,
      chunkIndex: 2,
    });
    expect(parseSpectrogramCanvasId('a@b-ch1-chunk2')).toEqual({
      clipId: 'a@b',
      channelIndex: 1,
      chunkIndex: 2,
    });
  });

  it('refuses a view number that is not a whole number of 1 or more', () => {
    for (const viewNumber of [0, -1, 1.5, Number.NaN, Infinity]) {
      expect(() =>
        buildSpectrogramCanvasId({ clipId: 'c', channelIndex: 0, chunkIndex: 0, viewNumber })
      ).toThrow(TypeError);
    }
  });
});
