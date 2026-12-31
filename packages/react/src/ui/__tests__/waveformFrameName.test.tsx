// @vitest-environment jsdom
//
// #481: a multitrack view is a group named by its root, around the track
// controls and the timeline's own region, as `<daw-editor>` is. A frame with no
// name (the MediaElement view, one region with nothing beside it) is no group.
import '../../__tests__/jsdom-polyfills'; // must be first
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';
import { ThemeProvider } from 'styled-components';
import { WaveformFrame } from '../components/WaveformFrame';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

const frame = (props: React.ComponentProps<typeof WaveformFrame>) => {
  const { container } = render(
    <ThemeProvider theme={defaultTheme}>
      <WaveformFrame {...props} />
    </ThemeProvider>
  );
  const root = container.firstElementChild as HTMLElement;
  return [root.getAttribute('role'), root.getAttribute('aria-label')];
};

describe('WaveformFrame aria-label (#481)', () => {
  it('makes the outermost element a group of that name', () => {
    expect(frame({ 'aria-label': 'Audio editor' })).toEqual(['group', 'Audio editor']);
  });

  it('makes it a group named by the element aria-labelledby points at', () => {
    expect(frame({ 'aria-labelledby': 'heading' })).toEqual(['group', null]);
    expect(document.querySelector('[role="group"]')!.getAttribute('aria-labelledby')).toBe(
      'heading'
    );
  });

  it('is no group without one', () => {
    expect(frame({})).toEqual([null, null]);
    expect(frame({ 'aria-labelledby': '' })).toEqual([null, null]);
  });
});
