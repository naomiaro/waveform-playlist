// #1342: a playhead line of one colour cannot be 3:1 against both a theme's
// waveform and its background, so the line has a black or white edge on each
// side, and it is drawn on whole device pixels.
import React from 'react';
import { act, render, cleanup } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Playhead, PlayheadWithMarker, type PlayheadProps } from '../components/Playhead';
import { evenTime } from './helpers/evenTime';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = (overrides: Partial<PlayheadProps> = {}): PlayheadProps => ({
  position: 20.3,
  color: '#3a8838',
  isPlaying: false,
  visualTimeRef: { current: 2.03 },
  axis: evenTime(100, 1000),
  ...overrides,
});

/** The rule of both sides of the edge of `el`, from the injected style text. */
const edgeOf = (el: Element) => {
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
  return [...el.classList]
    .map((c) => css.match(new RegExp(`\\.${c}::before,\\.${c}::after\\{([^}]*)\\}`))?.[1] ?? '')
    .join('');
};

describe.each([
  ['Playhead', Playhead, (root: Element) => root],
  ['PlayheadWithMarker', PlayheadWithMarker, (root: Element) => root.lastElementChild!],
] as const)('%s', (_name, Component, lineOf) => {
  const mount = (overrides?: Partial<PlayheadProps>) => {
    const { container } = render(<Component {...props(overrides)} />);
    return container.firstElementChild as HTMLElement;
  };

  it('has the automatic edge of its colour', () => {
    expect(edgeOf(lineOf(mount()))).toContain(
      'border-left:1px solid color(from #3a8838 srgb-linear'
    );
  });

  it('takes an edge colour', () => {
    expect(edgeOf(lineOf(mount({ edgeColor: 'transparent' })))).toContain(
      'border-left:1px solid transparent'
    );
  });

  it.each([
    [1, 20],
    [2, 20.5],
  ])('is drawn on a whole device pixel at a ratio of %d', (ratio, px) => {
    vi.stubGlobal('devicePixelRatio', ratio);
    expect(mount().style.transform).toBe(`translate3d(${px}px, 0, 0)`);
  });

  it.each([
    [1, 2],
    [1.25, 2.4],
  ])('is whole device pixels wide at a ratio of %d', (ratio, px) => {
    vi.stubGlobal('devicePixelRatio', ratio);
    expect((lineOf(mount()) as HTMLElement).style.width).toBe(`${px}px`);
  });

  it('follows a new position and a new ratio', () => {
    vi.stubGlobal('devicePixelRatio', 1);
    const at = (position: number) => (
      <Component {...props({ position, visualTimeRef: { current: position / 10 } })} />
    );
    const { container, rerender } = render(at(20.3));
    const root = container.firstElementChild as HTMLElement;
    const line = lineOf(root) as HTMLElement;
    rerender(at(31.7));
    expect(root.style.transform).toBe('translate3d(32px, 0, 0)');

    vi.stubGlobal('devicePixelRatio', 1.25);
    rerender(at(31.7)); // 39.6 device pixels
    expect(root.style.transform).toBe('translate3d(32px, 0, 0)');
    expect(line.style.width).toBe('2.4px');
    vi.stubGlobal('devicePixelRatio', 2);
    rerender(at(31.7)); // 63.4 device pixels
    expect(root.style.transform).toBe('translate3d(31.5px, 0, 0)');
    expect(line.style.width).toBe('2px');
  });

  it('has its width in the style sheet too, for a page drawn before its script runs', () => {
    const line = lineOf(mount()) as HTMLElement;
    line.style.width = '';
    expect(getComputedStyle(line).width).toBe('2px');
  });

  // A server does not know the ratio, and hydration keeps a mismatched style.
  it.each([
    [1.25, 2.4, 20.8],
    [1.5, 2, 20.667],
  ])('is on whole device pixels after hydration at a ratio of %d', async (ratio, width, x) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const recovered = vi.fn();
    const visualTimeRef = { current: 2.07 };
    const element = <Component {...props({ position: 20.7, visualTimeRef })} />;
    const container = document.createElement('div');
    vi.stubGlobal('devicePixelRatio', 1);
    container.innerHTML = renderToString(element);
    const served = container.firstElementChild as HTMLElement;

    vi.stubGlobal('devicePixelRatio', ratio);
    const root = await act(async () =>
      hydrateRoot(container, element, { onRecoverableError: recovered })
    );
    expect(container.firstElementChild).toBe(served);
    expect(parseFloat((lineOf(served) as HTMLElement).style.width)).toBeCloseTo(width, 3);
    expect(parseFloat(served.style.transform.slice('translate3d('.length))).toBeCloseTo(x, 3);
    expect(errors).not.toHaveBeenCalled();
    expect(recovered).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    errors.mockRestore();
  });
});

it('PlayheadWithMarker is on a whole device pixel while playing, also of a new ratio', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('devicePixelRatio', 1);
  const playing = props({ isPlaying: true });
  const { container, rerender } = render(<PlayheadWithMarker {...playing} />);
  const transform = () => (container.firstElementChild as HTMLElement).style.transform;
  frames[frames.length - 1](0);
  expect(transform()).toBe('translate3d(20px, 0, 0)');

  vi.stubGlobal('devicePixelRatio', 2);
  rerender(<PlayheadWithMarker {...playing} />);
  frames[frames.length - 1](0);
  expect(transform()).toBe('translate3d(20.5px, 0, 0)');
});
