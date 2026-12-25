// @vitest-environment jsdom
//
// A held Enter repeats a button's click. The buttons where a repeat does harm
// prevent the repeats; the ones where repeating is wanted (a zoom step, a
// skip) do not. `ExportWavButton` has its case in exportWavButton.test.tsx.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TestProvider } from './helpers/arrangementProvider';
import {
  ClearAllButton,
  LoopButton,
  PlayPauseButton,
  SetLoopRegionButton,
  SkipForwardButton,
} from '../components/PlaybackControls';
import { ZoomInButton } from '../components/ZoomControls';

afterEach(async () => {
  await act(async () => cleanup());
});

/** Whether the browser would press the focused button for this keydown. */
const presses = (button: HTMLElement, repeat: boolean) =>
  fireEvent.keyDown(button, { key: 'Enter', repeat });

describe('a held Enter', () => {
  it.each([
    ['PlayPauseButton', <PlayPauseButton />, false],
    ['ClearAllButton', <ClearAllButton onClearAll={() => {}} />, false],
    ['LoopButton', <LoopButton />, false],
    ['SetLoopRegionButton', <SetLoopRegionButton />, false],
    ['SkipForwardButton', <SkipForwardButton />, true],
    ['ZoomInButton', <ZoomInButton />, true],
  ])('on %s', async (_name, element, repeats) => {
    const { getByRole } = render(<TestProvider tracks={[]}>{element}</TestProvider>);
    const button = await waitFor(() => getByRole('button'));
    expect(presses(button, false)).toBe(true);
    expect(presses(button, true)).toBe(repeats);
  });
});
