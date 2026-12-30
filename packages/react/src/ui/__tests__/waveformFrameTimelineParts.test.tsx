// @vitest-environment jsdom
//
// #1112: a clip header that does not drag is part of the timeline, as on
// `<daw-editor>`: a press on it is the timeline's press (the frame's
// `onTracksMouseDown`, read against the tracks area as the click overlay's),
// and it keeps the browser's default, so focus goes to the scroll area as for
// a press on the clip body. The draggable header and other parts drawn in the
// tracks do not reach the timeline's handlers.
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { WaveformFrame } from '../components/WaveformFrame';
import { ClipHeader, ClipHeaderPresentational } from '../components/ClipHeader';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

function mount() {
  const onTracksMouseDown = vi.fn((e: React.MouseEvent<HTMLDivElement>) => e.currentTarget);
  const onTracksClick = vi.fn((e: React.MouseEvent<HTMLDivElement>) => e.currentTarget);
  const view = render(
    <ThemeProvider theme={defaultTheme}>
      <WaveformFrame onTracksMouseDown={onTracksMouseDown} onTracksClick={onTracksClick}>
        <div data-row>
          <div data-passive>
            <ClipHeaderPresentational name="Passive" />
          </div>
          <div data-draggable>
            <ClipHeader clipId="c1" name="Draggable" dragHandleProps={{ handleRef: () => {} }} />
          </div>
          <div data-other>other</div>
        </div>
      </WaveformFrame>
    </ThemeProvider>
  );
  const q = (selector: string) => view.container.querySelector(selector) as HTMLElement;
  const passive = q('[data-passive] > div');
  const passiveName = q('[data-passive] span');
  const draggable = q('[data-draggable] > div');
  const other = q('[data-other]');
  // The overlay is the tracks container's last child; the row is its first.
  const tracks = q('[data-row]').parentElement as HTMLElement;
  const overlay = tracks.lastElementChild as HTMLElement;
  return {
    onTracksMouseDown,
    onTracksClick,
    passive,
    passiveName,
    draggable,
    other,
    tracks,
    overlay,
  };
}

/** A primary-button press, whose default can be prevented. */
function press(target: HTMLElement): MouseEvent {
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
  target.dispatchEvent(event);
  return event;
}

describe('a press on a clip header that does not drag (#1112)', () => {
  it("is the timeline's press, read against the tracks area, with its default kept", () => {
    const { onTracksMouseDown, passive, passiveName, tracks } = mount();
    expect(passive.getAttribute('data-timeline-part')).toBe('');

    const event = press(passiveName);
    expect(onTracksMouseDown).toHaveBeenCalledTimes(1);
    // The same box as the overlay's (inset 0 in the tracks container).
    expect(onTracksMouseDown.mock.results[0].value).toBe(tracks);
    // Focus goes where a press on the clip body sends it.
    expect(event.defaultPrevented).toBe(false);
  });

  it("forwards the click to the timeline's click handler too", () => {
    const { onTracksClick, passive, tracks } = mount();
    fireEvent.click(passive);
    expect(onTracksClick).toHaveBeenCalledTimes(1);
    expect(onTracksClick.mock.results[0].value).toBe(tracks);
  });

  it('a press on the draggable header or on another part does not reach the timeline', () => {
    const { onTracksMouseDown, onTracksClick, draggable, other } = mount();
    expect(draggable.hasAttribute('data-timeline-part')).toBe(false);
    press(draggable);
    press(other);
    fireEvent.click(draggable);
    expect(onTracksMouseDown).not.toHaveBeenCalled();
    expect(onTracksClick).not.toHaveBeenCalled();
  });

  it('a press on the overlay reaches the timeline once, not again through the container', () => {
    const { onTracksMouseDown, overlay } = mount();
    press(overlay);
    expect(onTracksMouseDown).toHaveBeenCalledTimes(1);
    expect(onTracksMouseDown.mock.results[0].value).toBe(overlay);
  });
});
