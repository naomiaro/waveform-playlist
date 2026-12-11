// @vitest-environment jsdom
//
// #1127: the scroll viewport measures the frame's scroll area in the commit
// of its first render, without waiting for the ResizeObserver. The provider
// reads the scroll area's ref in a layout effect, so the ref must be attached
// by then: the provider is the scroll area's parent, not its child.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { WaveformFrame } from '../components/WaveformFrame';
import { useScrollViewport } from '../contexts/ScrollViewport';

const SCROLL_AREA_WIDTH = 640;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ContainerWidth = () => {
  const viewport = useScrollViewport();
  return <span data-testid="width">{viewport?.containerWidth}</span>;
};

describe('WaveformFrame first measurement (#1127)', () => {
  it('measures the scroll area on mount, with a ResizeObserver that never fires', () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return this.hasAttribute('data-scroll-container') ? SCROLL_AREA_WIDTH : 0;
    });
    expect(window.innerWidth).not.toBe(SCROLL_AREA_WIDTH);

    const { getByTestId } = render(
      <WaveformFrame tracksWidth={100}>
        <ContainerWidth />
      </WaveformFrame>
    );
    // The store's notification of the new width is one frame later.
    act(() => {
      for (const frame of frames.splice(0)) frame(0);
    });

    expect(getByTestId('width').textContent).toBe(String(SCROLL_AREA_WIDTH));
  });
});
