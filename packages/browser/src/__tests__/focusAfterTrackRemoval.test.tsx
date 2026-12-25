// @vitest-environment jsdom
//
// #1115: a track that leaves with the focus in its panel passes it to the same
// control of the next track, else of the previous one, else to the timeline.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, act, waitFor, cleanup, screen, fireEvent } from '@testing-library/react';
import React, { use, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { ArrangementTrack } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import { TestProvider, testArrangement } from './helpers/arrangementProvider';
import {
  SpectrogramIntegrationContext,
  type SpectrogramIntegration,
} from '../SpectrogramIntegrationContext';
import { TrackSlotWiringContext, type TrackSlotWiring } from '../components/trackContext';
import { WaveformTracks } from '../index';
import {
  DefaultTrackControls,
  TrackRemoveButton,
  WaveformRoot,
  WaveformTrackControls,
  useArrangementTracks,
  useSelectedTrackId,
  useTimeline,
  useTrack,
} from '../web-audio';

const track = (id: string, over: Partial<ArrangementTrack> = {}): ArrangementTrack =>
  ({
    id,
    name: id.toUpperCase(),
    clips: [{ id: `${id}-clip`, start: 0, duration: 1, offset: 0 }],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
    ...over,
  }) as ArrangementTrack;
const midi = (id: string) =>
  track(id, {
    kind: 'midi',
    clips: [
      {
        id: `${id}-clip`,
        start: 0,
        duration: 1,
        offset: 0,
        midiNotes: [{ midi: 60, time: 0, duration: 0.5, velocity: 0.8 }],
      },
    ],
  } as unknown as Partial<ArrangementTrack>);

const MENU = {
  renderMenuItems: () => [{ id: 'x', content: <button>In the menu</button> }],
  setTrackRenderMode: () => {},
  trackSpectrogramOverrides: new Map(),
  getColorMap: () => new Uint8Array(0),
  getFrequencyScale: () => (f: number) => f,
} as unknown as SpectrogramIntegration;

let selected: string | null;
let isReady: boolean;
const Probe = () => {
  selected = useSelectedTrackId().selectedTrackId;
  isReady = useTimeline().isReady;
  return null;
};

interface MountOptions {
  controls?: React.ReactNode;
  views?: number;
  strict?: boolean;
  spectrogram?: SpectrogramIntegration;
  /** Rendered before the views. */
  app?: (arrangement: Arrangement) => React.ReactNode;
}

async function mount(
  tracks: ArrangementTrack[],
  { controls, views = 1, strict = false, spectrogram, app }: MountOptions = {}
): Promise<Arrangement> {
  const arrangement = testArrangement(tracks);
  const panel = controls ?? (
    <>
      <DefaultTrackControls />
      <TrackRemoveButton onRemove={(id) => arrangement.removeTrack(id)} />
    </>
  );
  render(
    <SpectrogramIntegrationContext value={spectrogram ?? null}>
      <TestProvider arrangement={arrangement}>
        <Probe />
        <button>Elsewhere</button>
        {app?.(arrangement)}
        {Array.from({ length: views }, (_, i) => (
          <div key={i} data-testid={`view-${i}`}>
            <WaveformRoot>
              <WaveformTrackControls>{panel}</WaveformTrackControls>
              <WaveformTracks />
            </WaveformRoot>
          </div>
        ))}
      </TestProvider>
    </SpectrogramIntegrationContext>,
    { reactStrictMode: strict }
  );
  await waitFor(() => expect(isReady).toBe(true));
  return arrangement;
}

const button = (name: string) => screen.getByRole('button', { name });
const focused = () =>
  document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent;
const focus = (element: HTMLElement) => act(() => element.focus());

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe('the focus after a track is removed', () => {
  it.each([false, true])(
    'goes to the same button of the next track (StrictMode %s)',
    async (strict) => {
      await mount([track('a'), track('b'), track('c')], { strict });
      focus(button('Remove track A'));
      fireEvent.click(button('Remove track A'));
      expect(focused()).toBe('Remove track B');
    }
  );

  it('goes to the previous track from the last one, and to the timeline from the only one', async () => {
    await mount([track('a'), track('b')]);
    focus(button('Remove track B'));
    fireEvent.click(button('Remove track B'));
    expect(focused()).toBe('Remove track A');
    fireEvent.click(button('Remove track A'));
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Timeline' }));
  });

  it('selects no track where it arrives; a later focus there does', async () => {
    await mount([track('a'), track('b')]);
    focus(button('Remove track A'));
    expect(selected).toBe('a');
    fireEvent.click(button('Remove track A'));
    expect(focused()).toBe('Remove track B');
    expect(selected).toBeNull();
    focus(button('Mute, B'));
    expect(selected).toBe('b');
  });

  it('keeps the kind of control, for an Undo, a Redo and a removal by the app', async () => {
    const arrangement = await mount([track('a'), track('c')]);
    act(() => arrangement.addTrack(track('d'), { undoable: true }));
    focus(screen.getByRole('slider', { name: 'Pan, D' }));
    act(() => arrangement.undo());
    expect(focused()).toBe('Pan, C');
    act(() => arrangement.removeTrack('a'));
    expect(focused()).toBe('Pan, C');
    act(() => arrangement.undo());
    focus(button('Solo, A'));
    act(() => arrangement.redo());
    expect(focused()).toBe('Solo, C');
  });

  it('passes over tracks removed in the same change', async () => {
    const arrangement = await mount([track('a'), track('b'), track('c'), track('d')]);
    focus(button('Mute, B'));
    act(() => {
      arrangement.removeTrack('c');
      arrangement.removeTrack('b');
    });
    expect(focused()).toBe('Mute, D');
  });

  it('goes to the timeline when every track is replaced', async () => {
    const arrangement = await mount([track('a'), track('b')]);
    focus(button('Mute, A'));
    act(() => arrangement.setTracks([track('x'), track('y')]));
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Timeline' }));
  });

  it('stays on a track that is moved, renamed or replaced under its own id', async () => {
    const arrangement = await mount([track('a'), track('b'), track('c')]);
    const mute = button('Mute, A');
    focus(mute);
    act(() => arrangement.reorderTrack('a', 2));
    expect(document.activeElement).toBe(mute);
    act(() => arrangement.setTracks([track('c'), track('a', { name: 'New' })]));
    expect(document.activeElement).toBe(mute);
    act(() => arrangement.removeTrack('a'));
    expect(focused()).toBe('Mute, C');
  });

  describe('while its slot is dragged to another place', () => {
    /** Three tracks, the focus in A, A's slot dragged: `pass()` puts it past B, as dnd-kit does. */
    const dragA = async () => {
      const wirings = new Map<string, TrackSlotWiring>();
      const Grip = () => {
        const wiring = use(TrackSlotWiringContext);
        const { id, name } = useTrack();
        if (wiring) wirings.set(id, wiring);
        return <button>{`Grip ${name}`}</button>;
      };
      const arrangement = await mount([track('a'), track('b'), track('c')], { controls: <Grip /> });
      focus(button('Grip A'));
      const wiring = wirings.get('a')!;
      act(() => wiring.setDragSource(true));
      const pass = async () => {
        const slot = wiring.elementRef.current!;
        const held = document.activeElement!;
        await act(async () => {
          slot.nextElementSibling!.after(slot);
          // Chromium sends one for an element it takes out, jsdom does not.
          held.dispatchEvent(new FocusEvent('blur'));
        });
        expect(document.activeElement).toBe(document.body);
      };
      return { arrangement, wiring, pass };
    };

    it('is passed on, though the move has put it on <body>', async () => {
      const { arrangement, pass } = await dragA();
      await pass();
      act(() => arrangement.removeTrack('a'));
      expect(focused()).toBe('Grip B');
    });

    it('is left alone once it was elsewhere, or when the drag is over', async () => {
      const { arrangement } = await dragA();
      await act(async () => button('Elsewhere').focus());
      await act(async () => (document.activeElement as HTMLElement).blur());
      act(() => arrangement.removeTrack('a'));
      expect(document.activeElement).toBe(document.body);
      await act(async () => cleanup());

      const again = await dragA();
      await again.pass();
      act(() => again.wiring.setDragSource(false));
      act(() => again.arrangement.removeTrack('a'));
      expect(document.activeElement).toBe(document.body);
    });
  });

  it('is left alone when it is elsewhere, or nowhere', async () => {
    const arrangement = await mount([track('a'), track('b'), track('c')]);
    focus(button('Mute, A'));
    focus(button('Elsewhere'));
    act(() => arrangement.removeTrack('a'));
    expect(focused()).toBe('Elsewhere');
    focus(button('Mute, B'));
    act(() => (document.activeElement as HTMLElement).blur());
    act(() => arrangement.removeTrack('b'));
    expect(document.activeElement).toBe(document.body);
  });

  it('is left where the app puts it in the render that removes the track', async () => {
    const App: React.FC<{ of: Arrangement }> = ({ of }) => {
      const tracks = useArrangementTracks(of);
      const isGone = !tracks.some(({ id }) => id === 'a');
      const ref = useRef<HTMLButtonElement>(null);
      useLayoutEffect(() => {
        if (isGone) ref.current?.focus();
      }, [isGone]);
      return <button ref={ref}>Mine</button>;
    };
    const arrangement = await mount([track('a'), track('b')], { app: (of) => <App of={of} /> });
    focus(button('Mute, A'));
    act(() => arrangement.removeTrack('a'));
    expect(focused()).toBe('Mine');
  });

  it('stays in its own view when two views draw the tracks', async () => {
    const arrangement = await mount([track('a'), track('b')], { views: 2 });
    const inView = (i: number, name: string) =>
      screen
        .getAllByRole('button', { name })
        .find((el) => screen.getByTestId(`view-${i}`).contains(el))!;
    focus(inView(1, 'Mute, A'));
    act(() => arrangement.removeTrack('a'));
    expect(document.activeElement).toBe(inView(1, 'Mute, B'));
  });

  it('goes to the nearest control when the next track has not that one', async () => {
    const arrangement = await mount([track('a'), midi('b')], { spectrogram: MENU });
    focus(button('Track menu'));
    act(() => arrangement.removeTrack('a'));
    expect(focused()).toBe('Mute, B');
  });

  it('comes back from an open menu of the track, which goes with it', async () => {
    const arrangement = await mount([track('a'), track('b')], {
      spectrogram: MENU,
      // The menu button is not the first control of the row.
      controls: (
        <>
          <TrackRemoveButton onRemove={() => {}} />
          <DefaultTrackControls />
        </>
      ),
    });
    const [menuOfA, menuOfB] = screen.getAllByRole('button', { name: 'Track menu' });
    focus(menuOfA);
    fireEvent.click(menuOfA);
    focus(button('In the menu'));
    act(() => arrangement.removeTrack('a'));
    expect(document.activeElement).toBe(menuOfB);
  });

  it('is not taken back for a menu that a press outside closed before the removal', async () => {
    const arrangement = await mount([track('a'), track('b')], { spectrogram: MENU });
    const [menuOfA] = screen.getAllByRole('button', { name: 'Track menu' });
    fireEvent.click(menuOfA);
    focus(button('In the menu'));
    fireEvent.mouseDown(document.body);
    expect(document.activeElement).toBe(document.body);
    act(() => arrangement.removeTrack('a'));
    expect(document.activeElement).toBe(document.body);
  });

  it.each(['removes', 'replaces'])(
    'goes to the menu button of the next track of its view after a choice that %s the track',
    async (what) => {
      let choose = () => {};
      const arrangement = await mount([track('a'), track('b')], {
        views: 2,
        spectrogram: {
          ...MENU,
          renderMenuItems: ({ onClose }: { onClose: () => void }) => [
            {
              id: 'x',
              content: (
                <button
                  onClick={() => {
                    choose();
                    onClose();
                  }}
                >
                  Choice
                </button>
              ),
            },
          ],
        } as unknown as SpectrogramIntegration,
      });
      choose = () =>
        what === 'removes'
          ? arrangement.removeTrack('a')
          : arrangement.setTracks([track('new'), track('b')]);
      const menuOf = (id: string) =>
        screen
          .getByTestId('view-1')
          .querySelector<HTMLElement>(`[data-track-controls="${id}"] [aria-label="Track menu"]`)!;
      focus(menuOf('a'));
      fireEvent.click(menuOf('a'));
      focus(button('Choice'));
      fireEvent.click(button('Choice'));
      expect(document.activeElement).toBe(menuOf('b'));
    }
  );
});

describe('the focus after a track with an app panel is removed', () => {
  /** An app's panel: an unavailable, a disabled or no button, by the track's name. */
  const Panel: React.FC = () => {
    const { name } = useTrack();
    if (name === 'TEXT') return <span>{name}</span>;
    return (
      <>
        <button>FX</button>
        <button disabled={name === 'DISABLED'} aria-disabled={name === 'UNAVAILABLE'}>
          Freeze
        </button>
      </>
    );
  };
  const removeFrom = async (next: string) => {
    const arrangement = await mount([track('a'), track(next), track('last')], {
      controls: <Panel />,
    });
    focus(screen.getAllByRole('button', { name: 'Freeze' })[0]);
    act(() => arrangement.removeTrack('a'));
    const group = document.activeElement?.closest('[role="group"]');
    return [group?.getAttribute('aria-label'), focused()];
  };

  it('stops at an unavailable button, and passes over one that cannot have it', async () => {
    expect(await removeFrom('unavailable')).toEqual(['UNAVAILABLE', 'Freeze']);
    await act(async () => cleanup());
    expect(await removeFrom('disabled')).toEqual(['DISABLED', 'FX']);
  });

  it('passes over a track with nothing to focus', async () => {
    expect(await removeFrom('text')).toEqual(['LAST', 'Freeze']);
  });

  it('finds a control in a shadow root', async () => {
    class ShadowKnob extends HTMLElement {
      connectedCallback() {
        if (this.shadowRoot) return;
        this.attachShadow({ mode: 'open' }).innerHTML = '<button>One</button><button>Two</button>';
      }
    }
    customElements.define('shadow-knob', ShadowKnob);
    const Knob = () => React.createElement('shadow-knob', { 'data-of': useTrack().id });
    const arrangement = await mount([track('a'), track('b'), track('c')], { controls: <Knob /> });
    const knob = (id: string) => document.querySelector(`[data-of="${id}"]`)!.shadowRoot!;
    // From one control of the shadow tree to another: no `focusin` leaves it.
    focus(knob('a').querySelectorAll('button')[0]);
    await act(async () => knob('a').querySelectorAll('button')[1].focus());
    act(() => arrangement.removeTrack('a'));
    expect(knob('b').activeElement?.textContent).toBe('Two');

    // A key or a click: the microtasks run between `blur` and the new focus.
    const [one, two] = knob('b').querySelectorAll('button');
    // Its `focusin` names `two`, so it stays in the shadow tree; jsdom's names nothing.
    knob('b').addEventListener('focusin', (event) => event.stopPropagation());
    const ownBlur = (event: Event) => event.stopImmediatePropagation();
    window.addEventListener('blur', ownBlur, { capture: true, once: true });
    await act(async () => {
      two.blur();
      two.dispatchEvent(new FocusEvent('blur', { relatedTarget: one }));
      // One task, as in a browser: a timer that ran in between would let go.
      await Promise.resolve();
      one.focus();
      arrangement.removeTrack('b');
    });
    expect(knob('c').activeElement?.textContent).toBe('One');
  });

  it('is left alone after a key or a click took it out of the row', async () => {
    const arrangement = await mount([track('a'), track('b')]);
    const remove = button('Remove track A');
    focus(remove);
    window.addEventListener('blur', (event) => event.stopImmediatePropagation(), {
      capture: true,
      once: true,
    });
    await act(async () => {
      remove.blur();
      remove.dispatchEvent(new FocusEvent('blur', { relatedTarget: button('Elsewhere') }));
      await Promise.resolve();
      button('Elsewhere').focus();
      await new Promise((done) => setTimeout(done));
      button('Elsewhere').blur();
    });
    act(() => arrangement.removeTrack('a'));
    expect(document.activeElement).toBe(document.body);
    // The button is out of the page now: a hold not let go would show here.
    act(() => arrangement.removeTrack('b'));
    expect(document.activeElement).toBe(document.body);
  });

  it('follows a focus in a portal of the app opened from no known control', async () => {
    const Portal = () => {
      const { name } = useTrack();
      return (
        <>
          <button>{`Mute ${name}`}</button>
          {createPortal(<button>{`Popup ${name}`}</button>, document.body)}
        </>
      );
    };
    const arrangement = await mount([track('a'), track('b')], { controls: <Portal /> });
    focus(button('Popup A'));
    act(() => arrangement.removeTrack('a'));
    expect(focused()).toBe('Mute B');
  });
});

describe('a key held through the removal', () => {
  it('removes one track with one held Enter', async () => {
    await mount([track('a'), track('b'), track('c')]);
    focus(button('Remove track A'));
    // The button's own repeats, before the track is gone.
    expect(fireEvent.keyDown(button('Remove track A'), { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(button('Remove track A'), { key: 'Enter', repeat: true })).toBe(false);
    fireEvent.click(button('Remove track A'));
    expect(focused()).toBe('Remove track B');
    expect(fireEvent.keyDown(button('Remove track B'), { key: 'Enter', repeat: true })).toBe(false);
    fireEvent.keyUp(button('Remove track B'), { key: 'Enter' });
    expect(fireEvent.keyDown(button('Remove track B'), { key: 'Enter' })).toBe(true);
  });

  it('does nothing on the control of an app either, until it is pressed again', async () => {
    const onKeyDown = vi.fn();
    const Panel = () => <button onKeyDown={onKeyDown}>{`Delete ${useTrack().name}`}</button>;
    const arrangement = await mount([track('a'), track('b')], { controls: <Panel /> });
    focus(button('Delete A'));
    act(() => arrangement.removeTrack('a'));
    const next = button('Delete B');
    expect(document.activeElement).toBe(next);
    expect(fireEvent.keyDown(next, { key: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyPress(next, { key: 'Enter', charCode: 13 })).toBe(false);
    expect(onKeyDown).not.toHaveBeenCalled();
    // A held shortcut goes on.
    expect(fireEvent.keyDown(next, { key: 'z', metaKey: true, repeat: true })).toBe(true);
    expect(fireEvent.keyDown(next, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(next, { key: 'Enter', repeat: true })).toBe(true);
    expect(onKeyDown).toHaveBeenCalledTimes(3);
  });
});
