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
import { DragDropProvider, useDraggable } from '@dnd-kit/react';
import { TestProvider } from './helpers/arrangementProvider';
import { useSelectedTrackId } from '../contexts/providerContexts';
import { WaveformEditor } from '../components/Waveform';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

function makeTrack(id: string): ClipTrack {
  const clip = { id: id + '-clip', start: 0, duration: 1, offset: 0 } as AudioClip;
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
 * A draggable under its own provider with dnd-kit's default plugins: the
 * Accessibility plugin writes to it in the same frame as to any other, so
 * once it carries the plugin's description, the plugin of any other provider
 * on the page would have written too.
 */
const Control: React.FC = () => {
  const { ref } = useDraggable({ id: 'control' });
  return <div ref={ref} data-control />;
};

async function mount(interactive: boolean) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const view = <WaveformEditor />;
  render(
    <>
      <TestProvider tracks={[makeTrack('one'), makeTrack('two')]}>
        <Probe />
        {interactive ? <ClipInteractionProvider>{view}</ClipInteractionProvider> : view}
      </TestProvider>
      <DragDropProvider>
        <Control />
      </DragDropProvider>
    </>
  );
  await waitFor(() => {
    expect(document.querySelectorAll('[data-track-row]').length).toBe(2);
    expect(document.querySelector('[data-waveform-state="ready"]')).not.toBeNull();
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
