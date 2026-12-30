// @vitest-environment jsdom
//
// The zoom hook on its own (#934): a step at a level the levels hold twice,
// after the levels were replaced, and the transition around the zoom state.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, afterEach } from 'vitest';
import { render, renderHook, act, cleanup } from '@testing-library/react';
import React, { Suspense, use, useRef } from 'react';
import type { EditorEngine } from '@waveform-playlist/engine';
import { useZoomControls, type ZoomControls } from '../hooks/useZoomControls';

afterEach(cleanup);

/** The hook with refs of its own and no engine: the hook steps by itself. */
function useZoom(zoomLevels: readonly number[], initial: number): ZoomControls {
  const engineRef = useRef<EditorEngine | null>(null);
  const samplesPerPixelRef = useRef(initial);
  return useZoomControls({ engineRef, samplesPerPixelRef, zoomLevels });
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
