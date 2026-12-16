// @vitest-environment jsdom
//
// The library's drag providers leave dnd-kit's Accessibility plugin out
// (#1112): no package registers a keyboard sensor, and the plugin described
// keyboard dragging on every activator, made the clip header a toggle
// (`aria-pressed`) and set the deprecated `aria-grabbed`. A press on a clip
// still selects its track unless it starts a drag (on the draggable header
// or a trim handle), which `ClipView` used to recognise by the plugin's
// attributes.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { useDraggable } from '@dnd-kit/react';
import { TestProvider } from './helpers/arrangementProvider';
import { useSelectedTrackId } from '../contexts/providerContexts';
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
const Probe: React.FC = () => {
  selectedTrackId = useSelectedTrackId().selectedTrackId;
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

async function press(element: Element) {
  await act(async () => {
    fireEvent.mouseDown(element, { button: 0 });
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
    expect(headers[0].getAttribute('role')).toBe('button');
  });
});

describe('a press on a clip selects its track unless it starts a drag', () => {
  it('a press on a draggable header or a trim handle leaves the selection', async () => {
    await mount(true);
    await press(document.querySelector('[data-track-id="two"] [data-boundary-edge]')!);
    await press(document.querySelector('[data-clip-id="two-clip"]:not([data-boundary-edge])')!);
    expect(selectedTrackId).toBeNull();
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
    for (const header of headers) {
      for (const name of DND_KIT) expect(header.hasAttribute(name), name).toBe(false);
      expect(header.getAttribute('role')).toBe('button');
    }
    for (const handle of document.querySelectorAll('[data-boundary-edge]')) {
      expect(handle.hasAttribute('aria-grabbed')).toBe(false);
    }
    for (const container of document.querySelectorAll('[data-clip-container]')) {
      expect(container.hasAttribute('role')).toBe(false);
    }
  });
});

describe('a press on the header of a clip still loading', () => {
  it('selects the track, with clip interaction on, and leaves focus where it was', async () => {
    await mount(true, { tracks: [makeTrack('one'), makeTrack('two', true)], loading: true });
    const container = document.querySelector(
      '[data-track-id="two"] [data-clip-placeholder="true"]'
    ) as HTMLElement;
    expect(container).not.toBeNull();
    const header = container.firstElementChild as HTMLElement;
    expect(header.textContent).toBe('two');
    expect(header.hasAttribute('data-clip-id')).toBe(false);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    await act(async () => {
      header.dispatchEvent(press);
    });
    expect(press.defaultPrevented).toBe(true);
    await waitFor(() => expect(selectedTrackId).toBe('two'));
  });
});
