/**
 * Core's messages name a refused value with `shownValue` (#1156): a string
 * that holds a number is named as a string, not as the number it holds.
 */
import { describe, expect, it } from 'vitest';
import { createFetchQueue } from '../fetchQueue';
import { assertTimeLimit } from '../timeLimits';
import { buildSpectrogramCanvasId } from '../spectrogramCanvasId';
import { panMatrix } from '../panStage';

describe("core's messages name a refused string as a string", () => {
  it('createFetchQueue', () => {
    expect(() => createFetchQueue('2' as never)).toThrow('got the string "2"');
  });

  it('assertTimeLimit', () => {
    expect(() => assertTimeLimit('5' as never, 'stallTimeout')).toThrow('got the string "5"');
  });

  it('buildSpectrogramCanvasId', () => {
    expect(() =>
      buildSpectrogramCanvasId({
        clipId: 'c',
        channelIndex: 0,
        chunkIndex: 0,
        viewNumber: '2' as never,
      })
    ).toThrow('got the string "2"');
  });

  it('panMatrix', () => {
    expect(() => panMatrix(0, 'auto' as never)).toThrow('got the string "auto"');
    expect(() => panMatrix(0, {} as never)).toThrow('got a value of type object');
  });
});
