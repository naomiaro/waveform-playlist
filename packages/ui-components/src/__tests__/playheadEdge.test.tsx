// #1342: a playhead line of one colour cannot be 3:1 against both a theme's
// waveform and its background, so the line has a black or white edge on each
// side, and it is drawn on whole device pixels.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Playhead, PlayheadWithMarker, type PlayheadProps } from '../components/Playhead';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = (overrides: Partial<PlayheadProps> = {}): PlayheadProps => ({
  position: 20.3,
  color: '#3a8838',
  isPlaying: false,
  visualTimeRef: { current: 2.03 },
  samplesPerPixel: 100,
  sampleRate: 1000,
  ...overrides,
});

/** The first rule of each class of `el`, from the injected style text. */
const rulesOf = (el: Element) => {
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
  return [...el.classList].map((c) => css.match(new RegExp(`\\.${c}\\{([^}]*)\\}`))?.[1]).join('');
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
    const rules = rulesOf(lineOf(mount()));
    expect(rules).toContain('outline:1px solid color(from #3a8838 srgb-linear');
    expect(rules).toContain('clip-path:inset(0 -2px)');
  });

  it('takes an edge colour', () => {
    expect(rulesOf(lineOf(mount({ edgeColor: 'transparent' })))).toContain(
      'outline:1px solid transparent'
    );
  });

  it.each([
    [1, 20],
    [2, 20.5],
  ])('is drawn on a whole device pixel at a ratio of %d', (ratio, px) => {
    vi.stubGlobal('devicePixelRatio', ratio);
    expect(mount().style.transform).toBe(`translate3d(${px}px, 0, 0)`);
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
  frames.at(-1)!(0);
  expect(transform()).toBe('translate3d(20px, 0, 0)');

  vi.stubGlobal('devicePixelRatio', 2);
  rerender(<PlayheadWithMarker {...playing} />);
  frames.at(-1)!(0);
  expect(transform()).toBe('translate3d(20.5px, 0, 0)');
});
