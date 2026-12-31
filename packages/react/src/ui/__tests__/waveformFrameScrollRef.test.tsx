// @vitest-environment jsdom
//
// #803: `scrollContainerRef` may return a cleanup (React 19 ref callbacks),
// and the frame passes it through: React then calls the cleanup on detach
// instead of calling the prop with null.
import '../../__tests__/jsdom-polyfills'; // must be first
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { StrictMode } from 'react';
import { WaveformFrame } from '../components/WaveformFrame';

afterEach(() => cleanup());

describe('WaveformFrame scrollContainerRef (#803)', () => {
  it('calls a returned cleanup once on unmount, and not the prop with null', () => {
    const cleanupFn = vi.fn();
    const ref = vi.fn((element: HTMLDivElement | null) => (element ? cleanupFn : undefined));
    const { unmount } = render(<WaveformFrame scrollContainerRef={ref} />);
    expect(ref).toHaveBeenCalledTimes(1);
    expect(ref.mock.calls[0][0]).toBeInstanceOf(HTMLDivElement);
    unmount();
    expect(cleanupFn).toHaveBeenCalledTimes(1);
    expect(ref).toHaveBeenCalledTimes(1);
  });

  it('under StrictMode, a returned cleanup leaves the frame with no element after the detach, as null does', () => {
    // The scroll viewport measures in a layout effect and asks for a frame
    // when the width it reads changes; StrictMode runs that effect again
    // between the detach and the attach. With the element still in the
    // frame's ref there, it measures once more.
    const framesAskedFor = (ref: (element: HTMLDivElement | null) => (() => void) | undefined) => {
      const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
      render(
        <StrictMode>
          <WaveformFrame scrollContainerRef={ref} />
        </StrictMode>
      );
      const count = raf.mock.calls.length;
      cleanup();
      raf.mockRestore();
      return count;
    };
    const withNull = framesAskedFor(() => undefined);
    const withCleanup = framesAskedFor((element) => (element ? () => {} : undefined));
    expect(withCleanup).toBe(withNull);
  });

  it('calls a prop that returns nothing with null on unmount', () => {
    const ref = vi.fn();
    const { unmount } = render(<WaveformFrame scrollContainerRef={ref} />);
    unmount();
    expect(ref).toHaveBeenLastCalledWith(null);
    expect(ref).toHaveBeenCalledTimes(2);
  });
});
