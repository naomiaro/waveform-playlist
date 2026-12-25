// @vitest-environment jsdom
//
// The zoom hook on its own (#934): a step at a level the levels hold twice,
// after the levels were replaced, and the transition around the zoom state.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, renderHook, act, cleanup } from '@testing-library/react';
import React, { Suspense, use, useRef } from 'react';
import type { EditorEngine } from '@waveform-playlist/engine';
import { useZoomControls, type ZoomControls } from '../hooks/useZoomControls';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The hook with refs of its own and no engine: the hook steps by itself. */
function useZoom(
  zoomLevels: readonly number[],
  initial: number,
  finestZoom?: number,
  engine: EditorEngine | null = null
): ZoomControls & { nextEngineZoom: () => number } {
  const engineRef = useRef<EditorEngine | null>(engine);
  const samplesPerPixelRef = useRef(initial);
  const zoom = useZoomControls({ engineRef, samplesPerPixelRef, zoomLevels, finestZoom });
  return { ...zoom, nextEngineZoom: () => samplesPerPixelRef.current };
}

describe('useZoomControls', () => {
  it('goes on from a repeated level it stepped to after the levels were replaced', () => {
    const before = [512, 1024, 1024, 2048];
    const after = [512, 1024, 1024, 4096];
    const { result, rerender } = renderHook(({ levels }) => useZoom(levels, 1024), {
      initialProps: { levels: before },
    });
    rerender({ levels: after });

    // From the first 1024 of the new levels to their second: the same level.
    act(() => result.current.zoomOut());
    expect(result.current.samplesPerPixel).toBe(1024);
    expect(result.current.canZoomOut).toBe(true);

    // The place is the second 1024 of the NEW levels, so this step leaves it.
    // (A place that still named the old array would be looked up by level,
    // found at the first 1024, and stepped to the second again.)
    act(() => result.current.zoomOut());
    expect(result.current.samplesPerPixel).toBe(4096);
    expect(result.current.canZoomOut).toBe(false);

    act(() => result.current.zoomIn());
    act(() => result.current.zoomIn());
    expect(result.current.samplesPerPixel).toBe(1024);
    expect(result.current.canZoomIn).toBe(true);
  });

  it('changes the zoom state in a transition: a view that suspends on the new zoom stays on screen', async () => {
    const LEVELS = [512, 1024];
    let release: () => void = () => {};
    const arrived = new Promise<void>((resolve) => {
      release = resolve;
    });
    // A promise React reads as settled already, so the first zoom draws at once.
    const ready = Object.assign(Promise.resolve(), { status: 'fulfilled', value: undefined });
    /** Draws 1024 at once and suspends for any other zoom until `release()`. */
    const View: React.FC<{ samplesPerPixel: number }> = ({ samplesPerPixel }) => {
      use(samplesPerPixel === 1024 ? ready : arrived);
      return <span>zoom {samplesPerPixel}</span>;
    };
    let zoom: ZoomControls | undefined;
    const Probe: React.FC = () => {
      zoom = useZoom(LEVELS, 1024);
      return (
        <Suspense fallback={<span>fallback</span>}>
          <View samplesPerPixel={zoom.samplesPerPixel} />
        </Suspense>
      );
    };
    const { container } = render(<Probe />);
    expect(container.textContent).toBe('zoom 1024');

    await act(async () => zoom!.zoomIn());
    // An urgent update would have replaced the view with the fallback.
    expect(container.textContent).toBe('zoom 1024');

    await act(async () => release());
    expect(container.textContent).toBe('zoom 512');
  });
});

describe('useZoomControls with a limit (#1262)', () => {
  function limited(levels: readonly number[], initial: number, finestZoom: number) {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const setZoomLevel = vi.fn();
    const engine = { setZoomLevel } as unknown as EditorEngine;
    const { result, rerender } = renderHook(
      ({ finest }) => useZoom(levels, initial, finest, engine),
      {
        initialProps: { finest: finestZoom },
      }
    );
    return { result, setLimit: (finest: number) => rerender({ finest }), setZoomLevel, warn };
  }

  it('hands a move to the engine there is, and to the next one', () => {
    const { result, setZoomLevel, warn } = limited([256, 512, 1024], 256, 1000);
    expect(result.current.samplesPerPixel).toBe(1024);
    expect(result.current.nextEngineZoom()).toBe(1024);
    expect(setZoomLevel.mock.calls).toEqual([[1024]]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a step refused at the limit is not taken later', () => {
    const { result, setLimit, setZoomLevel } = limited([256, 512, 1024], 512, 512);
    act(() => result.current.zoomIn());
    expect(setZoomLevel).not.toHaveBeenCalled();
    setLimit(0);
    expect(result.current.samplesPerPixel).toBe(512);
    expect(result.current.nextEngineZoom()).toBe(512);
  });

  it('keeps zoomIn and zoomOut when the limit changes', () => {
    const { result, setLimit } = limited([256, 512, 1024], 1024, 1024);
    const { zoomIn, zoomOut } = result.current;
    setLimit(512);
    expect(result.current.zoomIn).toBe(zoomIn);
    expect(result.current.zoomOut).toBe(zoomOut);
    act(() => zoomIn());
    expect(result.current.samplesPerPixel).toBe(512);
    act(() => zoomIn());
    expect(result.current.samplesPerPixel).toBe(512);
  });

  it('leaves a level that is not one of the levels', () => {
    const { result, warn } = limited([256, 512, 1024], 300, 1000);
    expect(result.current.samplesPerPixel).toBe(300);
    expect(warn).not.toHaveBeenCalled();
  });

  it('does nothing at the coarsest level when that is too fine as well', () => {
    const { warn, setZoomLevel } = limited([256, 1024], 1024, 4096);
    expect(warn).not.toHaveBeenCalled();
    expect(setZoomLevel).not.toHaveBeenCalled();
  });

  it('goes outwards through levels in no order, past the ones that are too fine', () => {
    const moved = limited([2048, 512, 1024], 512, 1000);
    expect(moved.result.current.samplesPerPixel).toBe(1024);
    const stepped = limited([1024, 512, 2048], 1024, 1000);
    act(() => stepped.result.current.zoomOut());
    expect(stepped.result.current.samplesPerPixel).toBe(2048);
    expect(stepped.setZoomLevel.mock.calls).toEqual([[2048]]);
  });
});
