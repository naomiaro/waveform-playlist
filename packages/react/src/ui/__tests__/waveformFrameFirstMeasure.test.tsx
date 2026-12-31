// @vitest-environment jsdom
//
// #1127: the scroll viewport measures the frame's scroll area in the commit
// of its first render, without waiting for the ResizeObserver. The provider
// reads the scroll area's ref in a layout effect, so the ref must be attached
// by then: the provider is the scroll area's parent, not its child.
import '../../__tests__/jsdom-polyfills'; // must be first
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { useEffect } from 'react';
import { WaveformFrame } from '../components/WaveformFrame';
import { useScrollViewport } from '../contexts/ScrollViewport';

const SCROLL_AREA_WIDTH = 640;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('WaveformFrame first measurement (#1127)', () => {
  it('measures the scroll area in the first commit, with no ResizeObserver callback or frame', () => {
    // Frames never run, and the polyfilled ResizeObserver never calls back.
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    let scrollAreaReads = 0;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      if (!this.hasAttribute('data-scroll-container')) return 0;
      scrollAreaReads += 1;
      return SCROLL_AREA_WIDTH;
    });
    expect(window.innerWidth).not.toBe(SCROLL_AREA_WIDTH);

    // A child's passive effect runs before the provider's own, after every
    // layout effect of the commit: a read seen there was a layout-effect read.
    let readsSeenByChildEffect = -1;
    const Consumer = () => {
      const viewport = useScrollViewport();
      useEffect(() => {
        if (readsSeenByChildEffect === -1) readsSeenByChildEffect = scrollAreaReads;
      }, []);
      return <span data-testid="width">{viewport?.containerWidth}</span>;
    };

    const { getByTestId } = render(
      <WaveformFrame tracksWidth={100}>
        <Consumer />
      </WaveformFrame>
    );

    expect(readsSeenByChildEffect).toBeGreaterThan(0);
    // The consumer mounted with the seed and took the measured width in
    // useSyncExternalStore's check after mount.
    expect(getByTestId('width').textContent).toBe(String(SCROLL_AREA_WIDTH));
  });
});
