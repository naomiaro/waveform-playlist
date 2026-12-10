// @vitest-environment jsdom
//
// #892: a new `createAdapter` function builds a new engine. An inline arrow is
// new on every render, so the provider says so in development once it has
// been given a new function on three of the app's renders in a row.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { WebAudioProvider, useCreateArrangement, type WebAudioProviderProps } from '../web-audio';
import { renderWithArrangement } from './helpers/arrangementProvider';

const PIECE = 'renders in a row, and each one builds a new engine';
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  warn.mockRestore();
});

const churnWarnings = () =>
  warn.mock.calls.filter((args: unknown[]) => String(args[0]).includes(PIECE));

describe('a createAdapter that is new on every render', () => {
  it('warns once, on the third render in a row with a new function', async () => {
    const view = renderWithArrangement([]);
    const fresh = () => () => view.factory.createAdapter();
    act(() => view.update({ createAdapter: fresh() }));
    act(() => view.update({ createAdapter: fresh() }));
    expect(churnWarnings()).toHaveLength(0);
    act(() => view.update({ createAdapter: fresh() }));
    expect(churnWarnings()).toHaveLength(1);
    act(() => view.update({ createAdapter: fresh() }));
    act(() => view.update({ createAdapter: fresh() }));
    act(() => view.update({ createAdapter: fresh() }));
    expect(churnWarnings()).toHaveLength(1);
    await act(async () => {});
  });

  it('warns when each build finishes before the next render of the app', async () => {
    // Each build commits the provider again with the same function: those
    // commits are the provider's own and must not reset the count.
    const view = renderWithArrangement([]);
    const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    await settle();
    for (let i = 0; i < 3; i++) {
      act(() => view.update({ createAdapter: () => view.factory.createAdapter() }));
      await settle();
    }
    expect(view.adapters).toHaveLength(4);
    expect(churnWarnings()).toHaveLength(1);
  });

  it('counts no render of the provider itself: a stable function never warns', async () => {
    const view = renderWithArrangement([]);
    const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    for (let i = 0; i < 4; i++) {
      act(() => view.update({ zoomLevels: [256 * (i + 1), 2048 * (i + 1)] }));
      await settle();
    }
    expect(churnWarnings()).toHaveLength(0);
  });

  it('does not warn when a render in between keeps the function', async () => {
    const view = renderWithArrangement([]);
    const a = () => view.factory.createAdapter();
    const b = () => view.factory.createAdapter();
    const c = () => view.factory.createAdapter();
    act(() => view.update({ createAdapter: a }));
    act(() => view.update({ createAdapter: b }));
    act(() => view.update({ createAdapter: b }));
    act(() => view.update({ createAdapter: c }));
    act(() => view.update({ createAdapter: a }));
    expect(churnWarnings()).toHaveLength(0);
    await act(async () => {});
  });

  it('builds one engine per new function, the old one disposed', async () => {
    const view = renderWithArrangement([]);
    await act(async () => {});
    expect(view.adapters).toHaveLength(1);
    act(() => view.update({ createAdapter: () => view.factory.createAdapter() }));
    await act(async () => {});
    expect(view.adapters).toHaveLength(2);
    expect(view.adapters[0].disposed).toBe(true);
    expect(view.adapters[1].disposed).toBe(false);
  });
});

describe('no createAdapter (plain JavaScript)', () => {
  it('reports what to pass through onError, and builds nothing', async () => {
    const onError = vi.fn();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    function App() {
      const arrangement = useCreateArrangement();
      // What plain JavaScript written for the old default engine passes.
      const props = { arrangement, onError } as unknown as WebAudioProviderProps;
      return <WebAudioProvider {...props}>{null}</WebAudioProvider>;
    }
    render(<App />);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(String(onError.mock.calls[0][0].message)).toContain(
      'WebAudioProvider needs a `createAdapter` prop'
    );
    // The console line prints the library's prefix once.
    const line = String(error.mock.calls[0][0]);
    expect(line.split('[waveform-playlist]')).toHaveLength(2);
    error.mockRestore();
  });
});
