// @vitest-environment jsdom
//
// LoopButton is a toggle: its label stays, `aria-pressed` holds the state.
import './jsdom-polyfills'; // must be first
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { createTrack } from '@waveform-playlist/core';
import { renderWithArrangement } from './helpers/arrangementProvider';
import { LoopButton } from '../components/PlaybackControls';

afterEach(cleanup);

const button = () => screen.getByRole('button');
const pressed = () => button().getAttribute('aria-pressed');

describe('LoopButton', () => {
  it('is named Loop and pressed while looping is on', async () => {
    renderWithArrangement([createTrack({ name: 'a' })], { children: <LoopButton /> });
    for (const state of ['false', 'true', 'false']) {
      await waitFor(() => expect(pressed()).toBe(state));
      expect(button().textContent).toBe('Loop');
      // No text that changes beside the state.
      expect(button().hasAttribute('title')).toBe(false);
      fireEvent.click(button());
    }
  });

  it('takes its label from its children, in both states', async () => {
    renderWithArrangement([createTrack({ name: 'a' })], {
      children: <LoopButton>Schleife</LoopButton>,
    });
    expect(button().textContent).toBe('Schleife');
    fireEvent.click(button());
    await waitFor(() => expect(pressed()).toBe('true'));
    expect(button().textContent).toBe('Schleife');
  });
});
