// @vitest-environment jsdom
//
// #892: a new `createAdapter` function builds a new engine. An inline arrow is
// new on every render, so the provider says so in development once it has
// been given a new function on three commits in a row.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup } from '@testing-library/react';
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
  it('warns once, on the third commit in a row with a new function', async () => {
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
