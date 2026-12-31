// @vitest-environment jsdom
//
// A placeholder clip (its audio is still loading) dims its body by
// theme.placeholderClipOpacity, 0.5 when the theme does not say (#812). The
// header stays at full opacity: it is text, and dimmed it falls under 4.5:1
// (#1110). A loaded clip sets no opacity at all.
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { DragDropProvider } from '@dnd-kit/react';
import { Clip } from '../components/Clip';
import { defaultTheme, type WaveformTheme } from '../wfpl-theme';
import { evenTime } from './helpers/evenTime';

afterEach(cleanup);

interface ClipOpacities {
  /** The clip container's own opacity, which dims the header with it. */
  container: string;
  /** The header's own opacity. */
  header: string;
  /** The opacity of the part that holds the channels (the body). */
  body: string;
}

function opacitiesOf(isPlaceholder: boolean, theme: Partial<WaveformTheme> = {}): ClipOpacities {
  const { container } = render(
    <ThemeProvider theme={{ ...defaultTheme, ...theme }}>
      <DragDropProvider>
        <Clip
          clipId="c1"
          trackIndex={0}
          clipIndex={0}
          name="Track 1"
          startSample={0}
          durationSamples={48000}
          axis={evenTime(100)}
          showHeader
          isPlaceholder={isPlaceholder}
        >
          <div data-testid="channel" />
        </Clip>
      </DragDropProvider>
    </ThemeProvider>
  );
  const clip = container.querySelector('[data-clip-container]') as HTMLElement;
  const channel = container.querySelector('[data-testid="channel"]') as HTMLElement;
  const body = channel.parentElement as HTMLElement;
  const header = clip.firstElementChild as HTMLElement;
  expect(header).not.toBe(body);
  expect(header.textContent).toBe('Track 1');
  return {
    container: getComputedStyle(clip).opacity,
    header: getComputedStyle(header).opacity,
    body: getComputedStyle(body).opacity,
  };
}

const opacityOf = (isPlaceholder: boolean, theme: Partial<WaveformTheme> = {}): string =>
  opacitiesOf(isPlaceholder, theme).body;

describe('Clip placeholder opacity', () => {
  it('a placeholder clip dims its body only: the container and the header keep full opacity', () => {
    expect(opacitiesOf(true)).toEqual({ container: '', header: '', body: '0.5' });
    cleanup();
    expect(opacitiesOf(true, { placeholderClipOpacity: 0.25 })).toEqual({
      container: '',
      header: '',
      body: '0.25',
    });
  });

  it("a placeholder clip's body is drawn at 0.5 opacity when the theme does not set placeholderClipOpacity", () => {
    expect(defaultTheme.placeholderClipOpacity).toBeUndefined();
    expect(opacityOf(true)).toBe('0.5');
  });

  it("a placeholder clip's body takes its opacity from theme.placeholderClipOpacity", () => {
    expect(opacityOf(true, { placeholderClipOpacity: 0.25 })).toBe('0.25');
    cleanup();
    expect(opacityOf(true, { placeholderClipOpacity: 0 })).toBe('0');
  });

  it('a loaded clip sets no opacity whatever the theme says', () => {
    expect(opacitiesOf(false, { placeholderClipOpacity: 0.25 })).toEqual({
      container: '',
      header: '',
      body: '',
    });
    cleanup();
    expect(opacitiesOf(false)).toEqual({ container: '', header: '', body: '' });
  });

  it('a theme value outside 0 to 1 falls back to 0.5', () => {
    for (const bad of [
      1.5,
      -0.1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '0.2' as unknown as number,
    ]) {
      expect(opacityOf(true, { placeholderClipOpacity: bad })).toBe('0.5');
      cleanup();
    }
  });
});
