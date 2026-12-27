// @vitest-environment jsdom
//
// The library's drag providers leave dnd-kit's Accessibility plugin out
// (#1112): no package registers a keyboard sensor, and the plugin described
// keyboard dragging on every activator, made the clip header a toggle
// (`aria-pressed`) and set the deprecated `aria-grabbed`. The header and the
// trim handles are for the pointer only: a press on one focuses the clip's box,
// an option of the list of clips, which selects it (#1113).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { useDraggable } from '@dnd-kit/react';
import { TestProvider } from './helpers/arrangementProvider';
import { useSelectedClipId, useSelectedTrackId } from '../contexts/providerContexts';
import { WaveformEditor } from '../components/Waveform';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { ClipInteractionOptions } from '../contexts/ClipInteractionContext';
import { WaveformTracks } from '../index';
import {
  WaveformRoot,
  WaveformTrackControls,
  DefaultTrackControls,
  TrackReorderGrip,
} from '../web-audio';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

function makeTrack(id: string, loading = false): ClipTrack {
  const clip = {
    id: id + '-clip',
    start: 0,
    duration: 1,
    offset: 0,
    // A source that never loads: the clip is drawn as a placeholder.
    ...(loading ? { src: 'never.wav' } : {}),
  } as AudioClip;
  return {
    id,
    name: id,
    kind: 'audio',
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as ClipTrack;
}

let selectedTrackId: string | null = null;
let selectedClipId: string | null = null;
const Probe: React.FC = () => {
  selectedTrackId = useSelectedTrackId().selectedTrackId;
  selectedClipId = useSelectedClipId().selectedClipId;
  return null;
};

/**
 * A draggable with no provider: it registers with dnd-kit's module default
 * manager, whose Accessibility plugin writes to it in the same frame as any
 * manager's plugin writes to its parts. Once it carries the plugin's
 * description, a plugin that ran over the editor's parts would have written
 * there too.
 */
const Control: React.FC = () => {
  const { ref } = useDraggable({ id: 'control' });
  return <div ref={ref} data-control />;
};

type Setup = 'provider' | 'none' | 'options-only';

async function mount(
  setup: Setup | boolean,
  { tracks = [makeTrack('one'), makeTrack('two')], view = <WaveformEditor />, loading = false } = {}
) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const kind: Setup = setup === true ? 'provider' : setup === false ? 'none' : setup;
  render(
    <>
      <TestProvider tracks={tracks} sampleRate={48000}>
        <Probe />
        {kind === 'provider' ? (
          <ClipInteractionProvider>{view}</ClipInteractionProvider>
        ) : kind === 'options-only' ? (
          <ClipInteractionOptions enabled>{view}</ClipInteractionOptions>
        ) : (
          view
        )}
      </TestProvider>
      <Control />
    </>
  );
  await waitFor(() => {
    expect(document.querySelectorAll('[data-track-row]').length).toBe(tracks.length);
    // A clip that never loads keeps the view loading; its placeholder is drawn.
    const state = loading ? 'loading' : 'ready';
    expect(document.querySelector(`[data-waveform-state="${state}"]`)).not.toBeNull();
  });
}

async function controlWritten() {
  const control = document.querySelector('[data-control]') as HTMLElement;
  await waitFor(() => expect(control.getAttribute('aria-describedby')).toMatch(/^dnd-kit/));
}

/**
 * The height of the press inside the tracks, at the top of `element`'s row:
 * jsdom lays nothing out, so the tracks area's box is at 0 and a press is
 * read at its `clientY`; the rows are placed by their `top`.
 */
function rowTop(element: Element): number {
  const row = element.closest('[data-track-row]') as HTMLElement;
  return parseFloat(row.style.top) + 1;
}

async function press(element: Element) {
  await act(async () => {
    fireEvent.mouseDown(element, { button: 0, clientY: rowTop(element) });
  });
  await act(async () => {
    fireEvent.mouseUp(window, { button: 0 });
  });
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  selectedTrackId = null;
  selectedClipId = null;
  vi.restoreAllMocks();
});

describe("ClipInteractionProvider leaves dnd-kit's Accessibility plugin out", () => {
  it('no clip part gets its role description, keyboard instructions, aria-pressed or aria-grabbed', async () => {
    await mount(true);
    const headers = document.querySelectorAll('[data-clip-id]:not([data-boundary-edge])');
    const handles = document.querySelectorAll('[data-boundary-edge]');
    expect(headers).toHaveLength(2);
    expect(handles).toHaveLength(4);
    await controlWritten();
    const parts = [...headers, ...handles, ...document.querySelectorAll('[data-clip-container]')];
    for (const part of parts) {
      for (const name of ['aria-describedby', 'aria-pressed', 'aria-grabbed', 'aria-disabled']) {
        expect(part.getAttribute(name) || null, name).toBeNull();
      }
      expect(part.getAttribute('aria-roledescription') || null).toBeNull();
    }
    for (const part of [...headers, ...handles]) expect(part.getAttribute('role')).toBe('none');
  });
});

// A header that does not drag is part of the timeline, as on `<daw-editor>`:
// a press on it is the timeline's press, which selects the track under the
// pointer (and seeks, and starts a selection). A press on a drag part focuses the clip,
// which selects it with its track.
describe('a press on a clip selects its track', () => {
  it.each([
    ['a trim handle', '[data-boundary-edge][data-clip-id="two-clip"]'],
    ['a draggable header', '[data-clip-id="two-clip"]:not([data-boundary-edge])'],
  ])('a press on %s selects the clip and its track', async (_name, part) => {
    await mount(true);
    await press(document.querySelector(part)!);
    expect(document.activeElement).toBe(document.querySelector('[data-clip-option="two-clip"]'));
    expect([selectedTrackId, selectedClipId]).toEqual(['two', 'two-clip']);
  });

  it('a press on a header without dragging selects the track', async () => {
    await mount(false);
    expect(document.querySelector('[data-clip-id]')).toBeNull();
    const header = [...document.querySelectorAll('[data-track-row]')]
      .find((row) => row.getAttribute('data-track-id') === 'two')!
      .querySelector('[data-clip-container] > div') as HTMLElement;
    expect(header.textContent).toBe('two');
    await press(header);
    await waitFor(() => expect(selectedTrackId).toBe('two'));
  });
});

describe("no part registers with dnd-kit's default manager", () => {
  const DND_KIT = ['aria-roledescription', 'aria-describedby', 'aria-pressed', 'aria-grabbed'];

  it('a reorder grip with no ClipInteractionProvider above it', async () => {
    await mount('none', {
      view: (
        <WaveformRoot>
          <WaveformTrackControls>
            <DefaultTrackControls />
            <TrackReorderGrip />
          </WaveformTrackControls>
          <WaveformTracks />
        </WaveformRoot>
      ),
    });
    const grips = document.querySelectorAll('button[aria-label^="Drag to reorder track"]');
    expect(grips).toHaveLength(2);
    await controlWritten();
    for (const grip of grips) {
      for (const name of DND_KIT) expect(grip.hasAttribute(name), name).toBe(false);
    }
  });

  it('a draggable header under ClipInteractionOptions enabled with no DragDropProvider', async () => {
    await mount('options-only');
    const headers = document.querySelectorAll('[data-clip-id]:not([data-boundary-edge])');
    expect(headers).toHaveLength(2);
    await controlWritten();
    // Pointer-only parts hold an empty role description of their own.
    for (const part of [...headers, ...document.querySelectorAll('[data-boundary-edge]')]) {
      for (const name of DND_KIT) expect(part.getAttribute(name) || null, name).toBeNull();
      expect(part.getAttribute('role')).toBe('none');
    }
    for (const container of document.querySelectorAll('[data-clip-container]')) {
      for (const name of DND_KIT) expect(container.hasAttribute(name), name).toBe(false);
      expect(container.getAttribute('role')).toBe('option');
    }
  });
});

describe('a press on the header of a clip still loading', () => {
  it("is the timeline's press: it selects the track, with its default kept (focus goes to the timeline)", async () => {
    await mount(true, { tracks: [makeTrack('one'), makeTrack('two', true)], loading: true });
    const container = document.querySelector(
      '[data-track-id="two"] [data-clip-placeholder="true"]'
    ) as HTMLElement;
    expect(container).not.toBeNull();
    const header = container.firstElementChild as HTMLElement;
    expect(header.textContent).toBe('two');
    expect(header.hasAttribute('data-clip-id')).toBe(false);
    const event = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientY: rowTop(header),
    });
    await act(async () => {
      header.dispatchEvent(event);
    });
    await act(async () => {
      fireEvent.mouseUp(window, { button: 0 });
    });
    expect(event.defaultPrevented).toBe(false);
    await waitFor(() => expect(selectedTrackId).toBe('two'));
  });
});
