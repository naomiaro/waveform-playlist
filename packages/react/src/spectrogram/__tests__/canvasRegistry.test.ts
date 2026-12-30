import { describe, it, expect } from 'vitest';
import type { SpectrogramCanvasRegistration } from '@waveform-playlist/core';
import { CanvasRegistry } from '../canvasRegistry';

// #803: the provider's canvases, by clip, then view, then channel. A canvas
// is removed from where it was added, and empty views and clips are dropped.

function reg(
  canvasId: string,
  parts: Partial<SpectrogramCanvasRegistration> = {}
): SpectrogramCanvasRegistration {
  return {
    canvasId,
    canvas: {} as OffscreenCanvas,
    clipId: 'c1',
    channelIndex: 0,
    chunkIndex: 0,
    widthPx: 1000,
    heightPx: 80,
    ...parts,
  };
}

const idsOf = (registry: CanvasRegistry, clipId: string, view: number, channel = 0) =>
  registry.viewsOf(clipId)?.get(view)?.channels.get(channel)?.canvasIds;

describe('CanvasRegistry (#803)', () => {
  it('keeps each view of a clip apart, in registration order; a second add updates the width', () => {
    const registry = new CanvasRegistry();
    registry.add(reg('c1-ch0-chunk0@1', { viewNumber: 1 }));
    registry.add(reg('c1-ch0-chunk1@1', { viewNumber: 1, chunkIndex: 1 }));
    registry.add(reg('c1-ch0-chunk0@2', { viewNumber: 2 }));
    registry.add(reg('c1-ch0-chunk0'));
    registry.add(reg('c1-ch0-chunk0@1', { viewNumber: 1, widthPx: 400 }));
    expect(idsOf(registry, 'c1', 1)).toEqual(['c1-ch0-chunk0@1', 'c1-ch0-chunk1@1']);
    expect(registry.viewsOf('c1')?.get(1)?.channels.get(0)?.canvasWidths).toEqual([400, 1000]);
    expect(idsOf(registry, 'c1', 2)).toEqual(['c1-ch0-chunk0@2']);
    expect(idsOf(registry, 'c1', 0)).toEqual(['c1-ch0-chunk0']);
  });

  it("removing a view's last canvas drops the view, and the clip's last view drops the clip", () => {
    const registry = new CanvasRegistry();
    registry.add(reg('c1-ch0-chunk0@1', { viewNumber: 1 }));
    registry.add(reg('c1-ch0-chunk0@2', { viewNumber: 2 }));
    expect(registry.remove('c1-ch0-chunk0@1')).toBe(true);
    expect(registry.viewsOf('c1')?.has(1)).toBe(false);
    expect(idsOf(registry, 'c1', 2)).toEqual(['c1-ch0-chunk0@2']);
    expect(registry.remove('c1-ch0-chunk0@2')).toBe(true);
    expect(registry.hasClip('c1')).toBe(false);
  });

  it('removing an id that was never added changes nothing', () => {
    const registry = new CanvasRegistry();
    registry.add(reg('c1-ch0-chunk0@1', { viewNumber: 1 }));
    expect(registry.remove('c1-ch0-chunk0@2')).toBe(false);
    expect(registry.remove('c1-ch0-chunk0@1')).toBe(true);
    expect(registry.remove('c1-ch0-chunk0@1')).toBe(false);
  });

  it("a later registration without a getter keeps the view's getter; one with a getter replaces it", () => {
    const registry = new CanvasRegistry();
    const first = () => null;
    const second = () => null;
    registry.add(reg('c1-ch0-chunk0@1', { viewNumber: 1, getScrollContainer: first }));
    registry.add(reg('c1-ch0-chunk1@1', { viewNumber: 1, chunkIndex: 1 }));
    expect(registry.viewsOf('c1')?.get(1)?.getScrollContainer).toBe(first);
    registry.add(
      reg('c1-ch0-chunk2@1', { viewNumber: 1, chunkIndex: 2, getScrollContainer: second })
    );
    expect(registry.viewsOf('c1')?.get(1)?.getScrollContainer).toBe(second);
  });

  it('a canvas is removed from where it was added, whatever its id says', () => {
    const registry = new CanvasRegistry();
    // An id and a view number that disagree (not what SpectrogramChannel builds).
    registry.add(reg('c1-ch0-chunk0', { viewNumber: 3 }));
    expect(registry.remove('c1-ch0-chunk0')).toBe(true);
    expect(registry.hasClip('c1')).toBe(false);
  });

  it('says when an id is registered by a second canvas while the first is registered', () => {
    const registry = new CanvasRegistry();
    const canvas = {} as OffscreenCanvas;
    expect(registry.add(reg('c1-ch0-chunk0', { canvas }))).toBe(false);
    // The same canvas again (a width update) is not a second canvas.
    expect(registry.add(reg('c1-ch0-chunk0', { canvas, widthPx: 500 }))).toBe(false);
    expect(registry.add(reg('c1-ch0-chunk0'))).toBe(true);
    // After a removal the id is free.
    registry.remove('c1-ch0-chunk0');
    expect(registry.add(reg('c1-ch0-chunk0'))).toBe(false);
  });

  it('an id registered again at another place moves there', () => {
    const registry = new CanvasRegistry();
    registry.add(reg('x', { viewNumber: 1 }));
    registry.add(reg('x', { viewNumber: 2 }));
    expect(registry.viewsOf('c1')?.has(1)).toBe(false);
    expect(idsOf(registry, 'c1', 2)).toEqual(['x']);
  });
});
