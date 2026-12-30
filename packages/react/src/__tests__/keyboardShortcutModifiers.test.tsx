// @vitest-environment jsdom
//
// #823. The built-in shortcuts are their key alone: with Ctrl, Cmd or Alt held
// the key is left to the browser (Cmd+S is Save, Ctrl+0 the zoom reset) and to
// the app's own shortcuts. And the app's shortcuts are matched first, so one on
// a built-in's own combination runs in its place.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, waitFor } from '@testing-library/react';
import React from 'react';
import type { AudioClip, ClipTrack, KeyboardShortcut } from '@waveform-playlist/core';
import { renderWithArrangement } from './helpers/arrangementProvider';
import type { ArrangementRender } from './helpers/arrangementProvider';
import { KeyboardShortcuts } from '../components/KeyboardShortcuts';
import type { KeyboardShortcutsProps } from '../components/KeyboardShortcuts';
import { useEditorControls, usePlaybackControls, useTimeline } from '../contexts/providerContexts';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const TRACK: ClipTrack = {
  id: 't1',
  name: 't1',
  kind: 'audio',
  clips: [{ id: 'c1', start: 0, duration: 4, offset: 0, sourceDuration: 4, gain: 1 } as AudioClip],
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
} as ClipTrack;

interface Captured {
  ready: boolean;
  seekTo: (time: number) => void;
  setSelectedTrackId: (id: string | null) => void;
}
let captured: Captured | null = null;

const Probe: React.FC = () => {
  const { isReady } = useTimeline();
  const { seekTo } = usePlaybackControls();
  const { setSelectedTrackId } = useEditorControls();
  captured = { ready: isReady, seekTo, setSelectedTrackId };
  return null;
};

/** Mount with every preset on, the playhead inside the selected track's clip. */
async function mount(
  additionalShortcuts?: KeyboardShortcut[],
  remaps: Partial<KeyboardShortcutsProps> = {}
): Promise<ArrangementRender> {
  const view = renderWithArrangement([TRACK], {
    children: (
      <>
        <KeyboardShortcuts
          playback
          clipSplitting
          undo
          {...(additionalShortcuts ? { additionalShortcuts } : {})}
          {...remaps}
        />
        <Probe />
      </>
    ),
  });
  await waitFor(() => expect(captured?.ready).toBe(true));
  act(() => {
    captured!.setSelectedTrackId('t1');
    captured!.seekTo(2);
  });
  return view;
}

/** Press a key on the window; returns the event, to read `defaultPrevented`. */
function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    document.body.dispatchEvent(event);
  });
  return event;
}

const clipCount = (view: ArrangementRender) => view.arrangement.getTracks()[0].clips.length;
const playCalls = (view: ArrangementRender) =>
  view.adapters.flatMap((adapter) => adapter.calls).filter((call) => call.method === 'play').length;

afterEach(() => {
  cleanup();
  captured = null;
});

const MODIFIERS = ['ctrlKey', 'metaKey', 'altKey'] as const;

describe('<KeyboardShortcuts>: a built-in shortcut is its key alone (#823)', () => {
  it('S splits the clip under the playhead (control)', async () => {
    const view = await mount();
    const event = press('s');
    expect(clipCount(view)).toBe(2);
    expect(event.defaultPrevented).toBe(true);
  });

  it.each(MODIFIERS)('S with %s does not split and is left to the browser', async (modifier) => {
    const view = await mount();
    const event = press('s', { [modifier]: true });
    expect(clipCount(view)).toBe(1);
    expect(event.defaultPrevented).toBe(false);
  });

  it('Shift+S does not split', async () => {
    const view = await mount();
    const event = press('S', { shiftKey: true });
    expect(clipCount(view)).toBe(1);
    expect(event.defaultPrevented).toBe(false);
  });

  it('Space plays (control)', async () => {
    const view = await mount();
    const event = press(' ');
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(playCalls(view)).toBe(1));
  });

  it.each([...MODIFIERS, 'shiftKey'] as const)(
    'Space, 0 and Escape with %s are left to the browser',
    async (modifier) => {
      const view = await mount();
      const space = press(' ', { [modifier]: true });
      const zero = press('0', { [modifier]: true });
      expect(space.defaultPrevented).toBe(false);
      if (modifier !== 'shiftKey') {
        // Shift is "either" for a binding that does not name it (Shift changes
        // the key itself); Space names it.
        expect(zero.defaultPrevented).toBe(false);
        expect(press('Escape', { [modifier]: true }).defaultPrevented).toBe(false);
      }
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(playCalls(view)).toBe(0);
    }
  );
});

describe("<KeyboardShortcuts>: the app's shortcuts come first (#823)", () => {
  it('Cmd+Z undoes a split and Cmd+Shift+Z redoes it (control)', async () => {
    const view = await mount();
    press('s');
    expect(clipCount(view)).toBe(2);
    press('z', { metaKey: true });
    expect(clipCount(view)).toBe(1);
    press('Z', { metaKey: true, shiftKey: true });
    expect(clipCount(view)).toBe(2);
    press('z', { ctrlKey: true });
    expect(clipCount(view)).toBe(1);
  });

  it("the app's Cmd+S runs while clip splitting is on, and S still splits", async () => {
    const save = vi.fn();
    const view = await mount([{ key: 's', metaKey: true, action: save }]);
    press('s', { metaKey: true });
    expect(save).toHaveBeenCalledTimes(1);
    expect(clipCount(view)).toBe(1);

    press('s');
    expect(save).toHaveBeenCalledTimes(1);
    expect(clipCount(view)).toBe(2);
  });

  it("the app's shortcut on a built-in's own key runs in its place", async () => {
    const appSpace = vi.fn();
    const appSplit = vi.fn();
    const appUndo = vi.fn();
    const view = await mount([
      { key: ' ', action: appSpace },
      { key: 's', action: appSplit },
      { key: 'z', metaKey: true, action: appUndo },
    ]);
    press(' ');
    press('s');
    press('z', { metaKey: true });
    expect(appSpace).toHaveBeenCalledTimes(1);
    expect(appSplit).toHaveBeenCalledTimes(1);
    expect(appUndo).toHaveBeenCalledTimes(1);
    expect(clipCount(view)).toBe(1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(playCalls(view)).toBe(0);
  });
});

describe('<KeyboardShortcuts>: the built-in keys can be remapped', () => {
  it('a remapped action has the new key in place of its default; the others keep theirs', async () => {
    const view = await mount(undefined, {
      splittingShortcuts: { splitAtPlayhead: { key: 'x' } },
      playbackShortcuts: { playPause: { key: 'p' } },
    });
    press('s');
    expect(clipCount(view)).toBe(1);
    expect(press(' ').defaultPrevented).toBe(false);
    // Exact, like every binding.
    press('x', { metaKey: true });
    expect(clipCount(view)).toBe(1);
    press('x');
    expect(clipCount(view)).toBe(2);
    // Undo was not remapped.
    press('z', { metaKey: true });
    expect(clipCount(view)).toBe(1);
    press('p');
    await waitFor(() => expect(playCalls(view)).toBe(1));
  });

  it('a remapped undo that names neither Ctrl nor Cmd runs with either; redo keeps Shift', async () => {
    const view = await mount(undefined, {
      undoShortcuts: { undo: { key: 'u' }, redo: { key: 'u' } },
    });
    press('s');
    expect(clipCount(view)).toBe(2);
    press('z', { metaKey: true });
    press('u');
    expect(clipCount(view)).toBe(2);
    press('u', { ctrlKey: true });
    expect(clipCount(view)).toBe(1);
    press('U', { metaKey: true, shiftKey: true });
    expect(clipCount(view)).toBe(2);
    press('u', { metaKey: true });
    expect(clipCount(view)).toBe(1);
  });

  it('two built-in actions on one key: playback is matched before splitting, as in <daw-editor>', async () => {
    const view = await mount(undefined, {
      splittingShortcuts: { splitAtPlayhead: { key: ' ', shiftKey: false } },
    });
    press(' ');
    await waitFor(() => expect(playCalls(view)).toBe(1));
    expect(clipCount(view)).toBe(1);
  });

  it('null is no remap', async () => {
    const view = await mount(undefined, { splittingShortcuts: null, undoShortcuts: null });
    press('s');
    expect(clipCount(view)).toBe(2);
    press('z', { ctrlKey: true });
    expect(clipCount(view)).toBe(1);
  });
});
