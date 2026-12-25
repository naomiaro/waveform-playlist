// @vitest-environment jsdom
//
// The track of a take stays (maintainer, 2026-12-24): the buttons that remove
// tracks are unavailable meanwhile. `<daw-editor>`:
// daw-editor-track-of-a-take.test.ts.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import type { ArrangementTrack } from '@waveform-playlist/core';
import { renderWithArrangement, testArrangement } from './helpers/arrangementProvider';
import { addFakeTake } from './helpers/fakeTake';
import { ClearAllButton, WaveformTracks } from '../index';
import {
  TrackMuteButton,
  TrackRemoveButton,
  WaveformRoot,
  WaveformTrackControls,
} from '../web-audio';
import { MediaElementProvider } from '../MediaElementProvider';

const track = (id: string) =>
  ({
    kind: 'audio',
    id,
    name: id,
    clips: [{ id: id + '-clip', start: 0, duration: 1, offset: 0 }],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  }) as unknown as ArrangementTrack;

const PEAKS = WaveformData.create({
  version: 2,
  channels: 1,
  sample_rate: 48000,
  samples_per_pixel: 480,
  bits: 8,
  length: 2,
  data: [0, 0, 0, 0],
});

afterEach(() => cleanup());

const unavailable = (button: HTMLElement) => button.getAttribute('aria-disabled') === 'true';

function mount() {
  const onRemove = vi.fn();
  const onClearAll = vi.fn();
  const { arrangement } = renderWithArrangement([track('a'), track('b')], {
    children: (
      <>
        <WaveformRoot>
          <WaveformTrackControls>
            <TrackMuteButton />
            <TrackRemoveButton onRemove={onRemove} />
          </WaveformTrackControls>
          <WaveformTracks />
        </WaveformRoot>
        <ClearAllButton onClearAll={onClearAll} />
      </>
    ),
  });
  const button = (name: string) => screen.getByRole('button', { name });
  return { arrangement, onRemove, onClearAll, button };
}

describe('during a take', () => {
  it.each(['starting', 'recording', 'stopping'] as const)(
    "%s: its track's Remove and Clear All are unavailable, keep the focus and do nothing",
    (phase) => {
      const s = mount();
      const remove = s.button('Remove track a');
      remove.focus();
      let take!: ReturnType<typeof addFakeTake>;
      act(() => {
        take = addFakeTake(s.arrangement, 'a', phase);
      });
      expect(unavailable(remove)).toBe(true);
      expect(unavailable(s.button('Clear All'))).toBe(true);
      expect(unavailable(s.button('Remove track b'))).toBe(false);
      expect(document.activeElement).toBe(remove);
      act(() => {
        remove.click();
        s.button('Clear All').click();
      });
      expect(s.onRemove).not.toHaveBeenCalled();
      expect(s.onClearAll).not.toHaveBeenCalled();
      // Nor did Clear All stop the take.
      expect(take.stop).not.toHaveBeenCalled();
      act(() => s.button('Remove track b').click());
      expect(s.onRemove).toHaveBeenCalledWith('b');

      act(() => take.end());
      expect(unavailable(remove)).toBe(false);
      act(() => {
        remove.click();
        s.button('Clear All').click();
      });
      expect(s.onRemove).toHaveBeenLastCalledWith('a');
      expect(s.onClearAll).toHaveBeenCalledTimes(1);
    }
  );
});

describe.each(['Remove track a', 'Clear All', 'Mute, a'])('Enter held on %s', (name) => {
  /** Whether the browser would press the button for this keydown. */
  const presses = (button: HTMLElement, repeat: boolean) =>
    fireEvent.keyDown(button, { key: 'Enter', repeat });

  it('from before the end of a take: nothing, also once it is available', () => {
    const s = mount();
    const button = s.button(name);
    button.focus();
    let take!: ReturnType<typeof addFakeTake>;
    act(() => {
      take = addFakeTake(s.arrangement, 'a');
    });
    expect(presses(button, false)).toBe(false);
    act(() => take.end());
    expect(unavailable(button)).toBe(false);
    expect(presses(button, true)).toBe(false);
    // The next press is the button's own.
    expect(presses(button, false)).toBe(true);
  });

  it('through a whole take: the one press before it', () => {
    const s = mount();
    const button = s.button(name);
    button.focus();
    expect(presses(button, false)).toBe(true);
    let take!: ReturnType<typeof addFakeTake>;
    act(() => {
      take = addFakeTake(s.arrangement, 'a');
    });
    expect(unavailable(button)).toBe(true);
    expect(presses(button, true)).toBe(false);
    act(() => take.end());
    expect(unavailable(button)).toBe(false);
    expect(presses(button, true)).toBe(false);
  });
});

it('a take on another arrangement, on a track of the same id, holds nothing here', () => {
  const s = mount();
  const other = testArrangement([track('a')]);
  const take = addFakeTake(other, 'a');
  expect(unavailable(s.button('Remove track a'))).toBe(false);
  expect(unavailable(s.button('Clear All'))).toBe(false);
  act(() => s.arrangement.removeTrack('a'));
  expect(s.arrangement.getTracks().map((t) => t.id)).toEqual(['b']);
  act(() => take.end());
});

it('Clear All works under MediaElementProvider, which has no arrangement', () => {
  const onClearAll = vi.fn();
  render(
    <MediaElementProvider track={{ source: '/a.mp3', name: 'A', waveformData: PEAKS }}>
      <ClearAllButton onClearAll={onClearAll} />
    </MediaElementProvider>
  );
  const button = screen.getByRole('button');
  expect(unavailable(button)).toBe(false);
  act(() => button.click());
  expect(onClearAll).toHaveBeenCalledTimes(1);
});
