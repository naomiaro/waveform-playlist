// @vitest-environment jsdom
/**
 * The list follows the selected row. By default it scrolls itself and leaves the
 * page alone, in a browser without `scrollIntoView({ container })` too (Firefox).
 */
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnnotationData } from '@waveform-playlist/core';
import { AnnotationText } from '../components/AnnotationText';

const ANNOTATIONS: AnnotationData[] = [
  { id: 'a', start: 0, end: 1, lines: ['first'] },
  { id: 'b', start: 1, end: 2, lines: ['second'] },
];
const page = vi.fn();
const lists = vi.fn();

beforeEach(() => {
  page.mockClear();
  lists.mockClear();
  // jsdom has neither, and gives every box a size of 0.
  Element.prototype.scrollIntoView = page;
  Element.prototype.scrollTo = function (this: Element, options?: unknown) {
    lists(this.getAttribute('role'), options);
  } as typeof Element.prototype.scrollTo;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const isRow = this.textContent?.includes('second') && !this.textContent.includes('first');
    return { top: isRow ? 300 : 0, height: 40 } as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  Reflect.deleteProperty(Element.prototype, 'scrollTo');
});

const list = (container?: 'nearest' | 'all', ids: object = { activeAnnotationId: 'b' }) => (
  <AnnotationText
    annotations={ANNOTATIONS}
    {...ids}
    shouldScrollToActive
    scrollActivePosition="start"
    scrollActiveContainer={container}
  />
);

describe('AnnotationText follows the selected row', () => {
  it('scrolls the list alone by default', () => {
    render(list());
    expect(lists).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      top: 300,
      behavior: undefined,
    });
    expect(page).not.toHaveBeenCalled();
  });

  it('scrolls the list alone to the row that playback moves to', () => {
    render(list(undefined, { playingAnnotationId: 'b' }));
    expect(lists).toHaveBeenCalledOnce();
    expect(page).not.toHaveBeenCalled();
  });

  it('leaves the page alone when playback enters a row that still has the focus', () => {
    const { rerender } = render(list(undefined, {}));
    const row = screen.getAllByRole('gridcell')[1];
    row.tabIndex = -1;
    row.focus();
    expect(document.activeElement).toBe(row);
    rerender(list(undefined, { playingAnnotationId: 'b' }));
    expect(lists).toHaveBeenCalledOnce();
    expect(page).not.toHaveBeenCalled();

    // A selection shows it, as an arrow key asks for.
    rerender(list(undefined, { playingAnnotationId: 'b', activeAnnotationId: 'b' }));
    expect(page).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', behavior: 'instant' });
  });

  it('scrolls the page too with scrollActiveContainer="all"', () => {
    render(list('all'));
    expect(page).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
    expect(lists).not.toHaveBeenCalled();
  });
});
