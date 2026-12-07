// useForcedColors follows `(forced-colors: active)` while a component that reads
// it is mounted, and leaves no listener on the query once it is unmounted.
import React, { StrictMode } from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, screen, act } from '@testing-library/react';
import { useForcedColors } from '../hooks/useForcedColors';

const FORCED_QUERY = '(forced-colors: active)';
let matches = false;
const listeners = new Set<() => void>();

function installMatchMedia() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      get matches() {
        return query === FORCED_QUERY && matches;
      },
      addEventListener: (_type: string, listener: () => void) => {
        if (query === FORCED_QUERY) listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }),
  });
}

function setForced(next: boolean) {
  matches = next;
  act(() => [...listeners].forEach((listener) => listener()));
}

const Reader: React.FC = () => <span data-testid="forced">{String(useForcedColors())}</span>;

afterEach(() => {
  cleanup();
  listeners.clear();
  matches = false;
  delete (window as { matchMedia?: unknown }).matchMedia;
});

describe('useForcedColors', () => {
  it('subscribes while mounted and removes its listener on unmount', () => {
    installMatchMedia();
    const { unmount } = render(
      <StrictMode>
        <Reader />
      </StrictMode>
    );
    expect(screen.getByTestId('forced').textContent).toBe('false');
    expect(listeners.size).toBe(1);

    setForced(true);
    expect(screen.getByTestId('forced').textContent).toBe('true');

    unmount();
    expect(listeners.size).toBe(0);
  });

  it('reads the current value when it mounts again', () => {
    installMatchMedia();
    const first = render(<Reader />);
    first.unmount();
    matches = true;
    render(<Reader />);
    expect(screen.getByTestId('forced').textContent).toBe('true');
    expect(listeners.size).toBe(1);
  });

  it('reads false and subscribes to nothing without matchMedia', () => {
    render(<Reader />);
    expect(screen.getByTestId('forced').textContent).toBe('false');
  });
});
