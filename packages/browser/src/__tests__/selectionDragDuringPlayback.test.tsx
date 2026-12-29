// @vitest-environment jsdom
//
// The selection drag of a waveform view (`useSelectionDrag`), under hand-built
// contexts: one pixel is 0.02 s (50 px per second), and the pressed element is
// 1000 px wide.
//
// While playback runs, nothing is committed before the release. With automatic
// scroll off the moves publish a preview and the release sets the range (or
// seeks, for a click); with it on a press and its release are one seek.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup, fireEvent } from '@testing-library/react';
import React from 'react';
import { ThemeProvider } from 'styled-components';
import { defaultTheme } from '@waveform-playlist/ui-components';
import { DRAG_THRESHOLD, type SnapTo, type ValueSource } from '@waveform-playlist/core';
import {
  IsPlayingContext,
  PlaybackControlsContext,
  SelectionContext,
  DisplaySettingsContext,
  AudioSettingsContext,
  TimelineAxisContext,
  type PlaybackControlsContextValue,
  type AudioSettingsContextValue,
} from '../contexts/providerContexts';
import {
  useSelectionDrag,
  AutomaticScrollFlag,
  SelectionPreviewContext,
  type SelectionRange,
} from '../hooks/useSelectionDrag';
import { resetPartWarnings } from '../components/partWarnings';
import { useSnapFunction } from '../hooks/useSnapFunction';
import { ClipInteractionOptions, type SnapFunction } from '../contexts/ClipInteractionContext';
import { SelectionDragContext } from '../hooks/useSelectionDragTarget';
import { WaveformSelection } from '../components/VisualizationOverlays';
import { evenTime } from './helpers/evenTime';

const setSelection = vi.fn();
const onRelease = vi.fn();
/** What the drag shows while nothing plays. */
const target = { draw: vi.fn(), putBack: vi.fn(), isPlayheadHeld: vi.fn(() => false) };
const CONTROLS = { setSelection } as unknown as PlaybackControlsContextValue;

let preview: ValueSource<SelectionRange | null>;

const Surface: React.FC<{ samplesPerPixel?: number }> = ({ samplesPerPixel = 20 }) => {
  const drag = useSelectionDrag({
    axis: evenTime(samplesPerPixel, 1000),
    onRelease,
  });
  preview = drag.preview;
  return (
    <>
      <AutomaticScrollFlag flagRef={drag.automaticScrollRef} />
      <div
        data-surface=""
        data-selecting={drag.isSelecting ? 'true' : 'false'}
        onMouseDown={drag.handleMouseDown}
        ref={(element) => {
          if (element) {
            // jsdom lays nothing out.
            element.getBoundingClientRect = () =>
              ({ left: 0, top: 20, right: 1000, bottom: 120, width: 1000, height: 100 }) as DOMRect;
          }
        }}
      />
      <div
        data-strip=""
        onMouseDown={drag.handleRulerMouseDown}
        ref={(element) => {
          if (element) {
            element.getBoundingClientRect = () =>
              ({ left: 0, top: 0, right: 1000, bottom: 20, width: 1000, height: 20 }) as DOMRect;
          }
        }}
      >
        <div data-part="" onMouseDown={(e) => e.preventDefault()} />
      </div>
    </>
  );
};

const RATE = { sampleRate: 1000 } as unknown as AudioSettingsContextValue;

interface Scene {
  isPlaying: boolean;
  snap?: SnapTo | SnapFunction;
  /** A clip drag is wired around the view. */
  enabled?: boolean;
  samplesPerPixel?: number;
  isAutomaticScroll?: boolean;
  extra?: React.ReactNode;
}

function mount(initial: Scene) {
  const ui = ({
    isPlaying,
    isAutomaticScroll = false,
    snap,
    enabled,
    samplesPerPixel = 20,
    extra,
  }: Scene) => (
    <PlaybackControlsContext value={CONTROLS}>
      <DisplaySettingsContext value={{ timeFormat: 'hh:mm:ss.uuu', isAutomaticScroll }}>
        <IsPlayingContext value={{ isPlaying, isStarting: false, canPlay: true }}>
          <SelectionDragContext value={target}>
            <AudioSettingsContext value={RATE}>
              <TimelineAxisContext value={evenTime(samplesPerPixel, RATE.sampleRate)}>
                <ClipInteractionOptions snap={snap} enabled={enabled}>
                  <Surface samplesPerPixel={samplesPerPixel} />
                  {extra}
                </ClipInteractionOptions>
              </TimelineAxisContext>
            </AudioSettingsContext>
          </SelectionDragContext>
        </IsPlayingContext>
      </DisplaySettingsContext>
    </PlaybackControlsContext>
  );
  const utils = render(ui(initial));
  return { set: (scene: Scene) => utils.rerender(ui(scene)) };
}

const surface = () => document.querySelector('[data-surface]') as HTMLElement;

async function press(x: number, y = 10) {
  await act(async () => {
    fireEvent.mouseDown(surface(), { button: 0, clientX: x, clientY: y });
  });
}
async function move(x: number) {
  await act(async () => {
    fireEvent.mouseMove(window, { buttons: 1, clientX: x, clientY: 10 });
  });
}
async function release(x: number) {
  await act(async () => {
    fireEvent.mouseUp(window, { button: 0, clientX: x, clientY: 10 });
  });
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.clearAllMocks();
  target.isPlayheadHeld.mockReturnValue(false);
});

describe('what starts a drag', () => {
  it('only the primary button: a right-click starts nothing', async () => {
    mount({ isPlaying: false });
    await act(async () => {
      fireEvent.mouseDown(surface(), { button: 2, clientX: 200, clientY: 30 });
    });
    expect(onRelease).not.toHaveBeenCalled();
    expect(setSelection).not.toHaveBeenCalled();
    expect(surface().dataset.selecting).toBe('false');
  });

  it('a click during playback to the left of the element seeks to 0, not to a negative time', async () => {
    mount({ isPlaying: true });
    await press(-50);
    await release(-50);
    expect(setSelection.mock.calls).toEqual([[0, 0]]);
  });
});

describe('while stopped the selection follows the pointer', () => {
  it('the press and the moves draw, the release sets the selection; nothing is previewed', async () => {
    mount({ isPlaying: false });

    await press(200, 37);
    expect(onRelease).not.toHaveBeenCalled();
    expect(target.draw.mock.calls).toEqual([[4, 4]]);
    expect(surface().dataset.selecting).toBe('true');

    await move(350);
    expect(target.draw).toHaveBeenLastCalledWith(4, 7);
    // To the left of the press: ordered, anchored at the press.
    await move(120);
    expect(target.draw).toHaveBeenLastCalledWith(2.4, 4);
    expect(preview.getSnapshot()).toBeNull();
    expect(setSelection).not.toHaveBeenCalled();

    await release(90);
    expect(setSelection.mock.calls).toEqual([[1.8, 4]]);
    // Where the press was, not the release, and before the selection. A range is no click.
    expect(onRelease.mock.calls).toEqual([[{ offsetY: 17, clickedTime: null }]]);
    expect(onRelease.mock.invocationCallOrder[0]).toBeLessThan(
      setSelection.mock.invocationCallOrder[0]
    );
    expect(target.putBack).not.toHaveBeenCalled();
    expect(surface().dataset.selecting).toBe('false');
  });

  it('a click, also one whose moves drew a range under 0.1 s, leaves no range', async () => {
    mount({ isPlaying: false });
    await press(200);
    await move(197);
    await release(197);
    expect(setSelection.mock.calls).toEqual([[4, 4]]);
  });

  it('the automatic scroll makes no difference while stopped', async () => {
    mount({ isPlaying: false, isAutomaticScroll: true });
    await press(200);
    await move(350);
    await release(350);
    expect(target.draw.mock.calls).toEqual([
      [4, 4],
      [4, 7],
    ]);
    expect(setSelection.mock.calls).toEqual([[4, 7]]);
  });
});

describe("core's DRAG_THRESHOLD separates a click from a drag (#1264)", () => {
  // Zoomed out: one pixel is 0.2 s, longer than a click's 0.1 s.
  const zoomedOut = { isPlaying: false, samplesPerPixel: 200 };

  it('a press that moved up to it draws no range and is a click', async () => {
    mount(zoomedOut);
    await press(200);
    await move(200 + DRAG_THRESHOLD);
    expect(target.draw.mock.calls).toEqual([[40, 40]]);
    await release(200 + DRAG_THRESHOLD);
    expect(setSelection.mock.calls).toEqual([[40, 40]]);
  });

  it('one more pixel is a drag, which stays one when the pointer comes back', async () => {
    mount(zoomedOut);
    await press(200);
    await move(200 + DRAG_THRESHOLD + 1);
    expect(target.draw).toHaveBeenLastCalledWith(40, 40.8);
    await move(201);
    expect(target.draw).toHaveBeenLastCalledWith(40, 40.2);
    await release(201);
    expect(setSelection.mock.calls).toEqual([[40, 40.2]]);
  });

  it('the next press starts below it again', async () => {
    mount(zoomedOut);
    await press(200);
    await release(300);
    await press(200);
    await release(201);
    expect(setSelection).toHaveBeenLastCalledWith(40, 40);
  });
});

describe('the press and the pointer snap with the view (#1287)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a click at rest: drawn at the snapped time and set there', async () => {
    mount({ isPlaying: false, snap: 'second' });
    await press(213); // 4.26 s
    expect(target.draw.mock.calls).toEqual([[4, 4]]);
    await release(213);
    expect(setSelection.mock.calls).toEqual([[4, 4]]);
  });

  it('a drag: both ends', async () => {
    mount({ isPlaying: false, snap: 'second' });
    await press(213);
    await move(340); // 6.8 s
    expect(target.draw).toHaveBeenLastCalledWith(4, 7);
    await release(340);
    expect(setSelection.mock.calls).toEqual([[4, 7]]);
  });

  it('during playback: the preview and the release, and the seek of a click', async () => {
    mount({ isPlaying: true, snap: 'second' });
    await press(213);
    await move(340);
    expect(preview.getSnapshot()).toEqual({ start: 4, end: 7 });
    await release(340);
    await press(213);
    await release(213);
    expect(setSelection.mock.calls).toEqual([
      [4, 7],
      [4, 4],
    ]);
  });

  it('never past the ends of the element', async () => {
    mount({ isPlaying: false, snap: (position) => (position > 10000 ? 99999 : -500) });
    await press(100);
    await release(900);
    expect(setSelection.mock.calls).toEqual([[0, 20]]);
  });

  it("an app's function that answers no number leaves the time as it is", async () => {
    mount({ isPlaying: false, snap: () => NaN });
    await press(200);
    await release(200);
    expect(setSelection.mock.calls).toEqual([[4, 4]]);
  });

  // Also where clips can be dragged: their provider can hold another value.
  it.each([false, true])(
    'a value without a snap warns once, however many read it (clips draggable %s)',
    async (enabled) => {
      resetPartWarnings();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const Reader = () => {
        useSnapFunction('nope' as SnapTo);
        return null;
      };
      mount({ isPlaying: false, snap: 'nope' as SnapTo, enabled, extra: <Reader /> });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('is not a snap value'));
      await press(213);
      await release(213);
      expect(setSelection.mock.calls).toEqual([[4.26, 4.26]]);
    }
  );
});

describe('while playing, with automatic scroll off, nothing is committed before the release', () => {
  it('the press does not touch the selection', async () => {
    mount({ isPlaying: true });
    await press(200, 37);
    expect(onRelease).not.toHaveBeenCalled();
    expect(setSelection).not.toHaveBeenCalled();
    expect(surface().dataset.selecting).toBe('true');
    expect(preview.getSnapshot()).toBeNull();
  });

  it('moves publish the range as a preview, ordered, and do not touch the selection', async () => {
    mount({ isPlaying: true });
    await press(200);
    await move(350);
    expect(preview.getSnapshot()).toEqual({ start: 4, end: 7 });
    await move(120);
    expect(preview.getSnapshot()).toEqual({ start: 2.4, end: 4 });
    expect(setSelection).not.toHaveBeenCalled();
  });

  it('a range shorter than 0.1 s is not previewed, and a longer one that shrinks back is withdrawn', async () => {
    mount({ isPlaying: true });
    await press(200);
    await move(204); // 0.08 s
    expect(preview.getSnapshot()).toBeNull();
    await move(350);
    expect(preview.getSnapshot()).not.toBeNull();
    await move(201);
    expect(preview.getSnapshot()).toBeNull();
  });

  it('the release of a drag sets the range once and clears the preview', async () => {
    mount({ isPlaying: true });
    await press(200);
    await move(350);
    await release(360);
    expect(setSelection.mock.calls).toEqual([[4, 7.2]]);
    expect(preview.getSnapshot()).toBeNull();
    expect(surface().dataset.selecting).toBe('false');
  });

  it('the release of a click moves playback to where the PRESS landed, once', async () => {
    mount({ isPlaying: true });
    await press(200);
    // The pointer drifted two pixels to the left (0.04 s): still a click, and
    // at the press (4 s), not at the start of that tiny range (3.96 s).
    await release(198);
    expect(setSelection.mock.calls).toEqual([[4, 4]]);
  });

  it('a drag that returns to the press is a click', async () => {
    mount({ isPlaying: true });
    await press(200);
    await move(350);
    await release(199);
    expect(setSelection.mock.calls).toEqual([[4, 4]]);
    expect(preview.getSnapshot()).toBeNull();
  });

  it('a drag that loses the window is dropped: no selection, no preview', async () => {
    mount({ isPlaying: true });
    await press(200);
    await move(350);
    expect(preview.getSnapshot()).not.toBeNull();
    await act(async () => {
      fireEvent.blur(window);
    });
    expect(setSelection).not.toHaveBeenCalled();
    expect(onRelease).not.toHaveBeenCalled();
    expect(preview.getSnapshot()).toBeNull();
    expect(surface().dataset.selecting).toBe('false');
  });

  it('when playback stops under the drag it goes on as an ordinary drag', async () => {
    const { set } = mount({ isPlaying: true });
    await press(200);
    await move(350);
    expect(setSelection).not.toHaveBeenCalled();

    await act(async () => {
      set({ isPlaying: false });
    });
    await move(400);
    expect(preview.getSnapshot()).toBeNull();
    expect(target.draw).toHaveBeenLastCalledWith(4, 8);

    await release(420);
    expect(setSelection).toHaveBeenLastCalledWith(4, 8.4);
  });
});

describe('edges of a drag that outlives the state it began in', () => {
  it('pressed while playing, playback ended, released without moving: the selection collapses at the press, as for any click', async () => {
    const { set } = mount({ isPlaying: true });
    await press(200);
    expect(setSelection).not.toHaveBeenCalled();
    await act(async () => {
      set({ isPlaying: false });
    });
    await release(200);
    // The press did not collapse the selection (playback was running), so
    // the release has to: otherwise an old highlighted range would stay.
    expect(setSelection.mock.calls).toEqual([[4, 4]]);
  });

  it('a range drawn while playing, playback ended, released without a further move: the range becomes the selection', async () => {
    const { set } = mount({ isPlaying: true });
    await press(200);
    await move(350);
    expect(preview.getSnapshot()).toEqual({ start: 4, end: 7 });
    await act(async () => {
      set({ isPlaying: false });
    });
    await release(350);
    expect(setSelection.mock.calls).toEqual([[4, 7]]);
    expect(preview.getSnapshot()).toBeNull();
  });

  it('automatic scroll switched on after a range was already drawn: the drawing is withdrawn at the next move', async () => {
    const { set } = mount({ isPlaying: true, isAutomaticScroll: false });
    await press(200);
    await move(350);
    expect(preview.getSnapshot()).toEqual({ start: 4, end: 7 });
    await act(async () => {
      set({ isPlaying: true, isAutomaticScroll: true });
    });
    await move(400);
    expect(preview.getSnapshot()).toBeNull();
    await release(400);
    expect(setSelection.mock.calls).toEqual([[4, 4]]);
  });
});

describe('the automatic-scroll setting is followed after mount', () => {
  it('switched on during playback: the next drag draws nothing and seeks to the press', async () => {
    const { set } = mount({ isPlaying: true, isAutomaticScroll: false });
    await act(async () => {
      set({ isPlaying: true, isAutomaticScroll: true });
    });
    await press(200);
    await move(350);
    expect(preview.getSnapshot()).toBeNull();
    await release(350);
    expect(setSelection.mock.calls).toEqual([[4, 4]]);
  });

  it('switched off again: the next drag is a range', async () => {
    const { set } = mount({ isPlaying: true, isAutomaticScroll: true });
    await act(async () => {
      set({ isPlaying: true, isAutomaticScroll: false });
    });
    await press(200);
    await move(350);
    expect(preview.getSnapshot()).toEqual({ start: 4, end: 7 });
    await release(350);
    expect(setSelection.mock.calls).toEqual([[4, 7]]);
  });
});

describe('while playing, with automatic scroll on, a press and its release are one seek', () => {
  it('the press and the moves change nothing and preview nothing', async () => {
    mount({ isPlaying: true, isAutomaticScroll: true });
    await press(200);
    await move(350);
    await move(120);
    expect(setSelection).not.toHaveBeenCalled();
    expect(preview.getSnapshot()).toBeNull();
    expect(surface().dataset.selecting).toBe('true');
  });

  it('the release seeks once, to where the press landed, however far the pointer went', async () => {
    mount({ isPlaying: true, isAutomaticScroll: true });
    await press(200);
    await move(350);
    await release(500);
    expect(setSelection.mock.calls).toEqual([[4, 4]]);
    expect(surface().dataset.selecting).toBe('false');
  });

  it('a plain click seeks once', async () => {
    mount({ isPlaying: true, isAutomaticScroll: true });
    await press(200);
    await release(200);
    expect(setSelection.mock.calls).toEqual([[4, 4]]);
  });

  it('a drag that loses the window seeks nowhere', async () => {
    mount({ isPlaying: true, isAutomaticScroll: true });
    await press(200);
    await act(async () => {
      fireEvent.blur(window);
    });
    expect(setSelection).not.toHaveBeenCalled();
  });
});

describe('while a take runs the playhead cannot be moved (#1294)', () => {
  it.each([true, false])(
    'a click and a drag only select the pressed track (playing: %s)',
    async (isPlaying) => {
      target.isPlayheadHeld.mockReturnValue(true);
      mount({ isPlaying });
      for (const releaseAt of [100, 300]) {
        onRelease.mockClear();
        await press(100);
        await move(releaseAt);
        expect(preview.getSnapshot()).toBeNull();
        expect(onRelease).not.toHaveBeenCalled();
        await release(releaseAt);
        expect(onRelease).toHaveBeenCalledTimes(1);
      }
      expect(target.draw).not.toHaveBeenCalled();
      expect(setSelection).not.toHaveBeenCalled();
    }
  );

  it.each([true, false])(
    'a click and a drag on the ruler do nothing (playing: %s)',
    async (isPlaying) => {
      target.isPlayheadHeld.mockReturnValue(true);
      mount({ isPlaying });
      for (const releaseAt of [100, 300]) {
        await act(async () => {
          fireEvent.mouseDown(document.querySelector('[data-strip]')!, { button: 0, clientX: 100 });
        });
        await move(releaseAt);
        expect(preview.getSnapshot()).toBeNull();
        await release(releaseAt);
      }
      expect(target.draw).not.toHaveBeenCalled();
      expect(onRelease).not.toHaveBeenCalled();
      expect(setSelection).not.toHaveBeenCalled();
    }
  );

  it('a take that begins under a press at rest: what it drew is put back, the track selected', async () => {
    mount({ isPlaying: false });
    await press(100);
    expect(target.draw).toHaveBeenCalledTimes(1);
    target.isPlayheadHeld.mockReturnValue(true);
    target.putBack.mockClear();
    await release(100);
    expect(target.putBack).toHaveBeenCalledTimes(1);
    expect(onRelease).toHaveBeenCalledTimes(1);
    expect(setSelection).not.toHaveBeenCalled();
  });

  it('a take that begins under a drag at rest: the drawn range is put back', async () => {
    mount({ isPlaying: false });
    await press(100);
    await move(300);
    target.isPlayheadHeld.mockReturnValue(true);
    target.draw.mockClear();
    await move(400);
    expect(target.putBack).toHaveBeenCalledTimes(1);
    // It is over: also when the take ends before the release.
    target.isPlayheadHeld.mockReturnValue(false);
    await release(400);
    expect(target.draw).not.toHaveBeenCalled();
    expect(onRelease).not.toHaveBeenCalled();
    expect(setSelection).not.toHaveBeenCalled();
  });

  it('a take that begins under a drag, released with no further move, selects no track', async () => {
    mount({ isPlaying: false });
    await press(100);
    await move(300);
    target.isPlayheadHeld.mockReturnValue(true);
    await release(300);
    expect(target.putBack).toHaveBeenCalled();
    expect(onRelease).not.toHaveBeenCalled();
    expect(setSelection).not.toHaveBeenCalled();
  });

  it('a take that begins under a drag while playing: the preview is withdrawn', async () => {
    mount({ isPlaying: true });
    await press(100);
    await move(300);
    expect(preview.getSnapshot()).not.toBeNull();
    target.isPlayheadHeld.mockReturnValue(true);
    await move(400);
    expect(preview.getSnapshot()).toBeNull();
    await release(400);
    expect(setSelection).not.toHaveBeenCalled();
  });
});

describe('the selection highlight shows the preview in place of the selection', () => {
  const VIEW = { sampleRate: 1000 } as unknown as AudioSettingsContextValue;

  function highlight(): { left: string; width: string } | null {
    const element = document.querySelector('[data-selection]') as HTMLElement | null;
    return element ? { left: element.style.left, width: element.style.width } : null;
  }

  it('draws the selection, then the preview while there is one, then the selection again', async () => {
    const { createValueSource } = await import('@waveform-playlist/core');
    const handle = createValueSource<SelectionRange | null>(null);
    render(
      <ThemeProvider theme={defaultTheme}>
        <AudioSettingsContext value={VIEW}>
          <TimelineAxisContext value={evenTime(1000, 1000)}>
            <SelectionContext value={{ selectionStart: 10, selectionEnd: 30 }}>
              <SelectionPreviewContext value={handle.source}>
                <WaveformSelection />
              </SelectionPreviewContext>
            </SelectionContext>
          </TimelineAxisContext>
        </AudioSettingsContext>
      </ThemeProvider>
    );
    expect(highlight()).toEqual({ left: '10px', width: '20px' });

    await act(async () => {
      handle.publish({ start: 100, end: 160 });
    });
    expect(document.querySelectorAll('[data-selection]').length).toBe(1);
    expect(highlight()).toEqual({ left: '100px', width: '60px' });

    await act(async () => {
      handle.publish(null);
    });
    expect(highlight()).toEqual({ left: '10px', width: '20px' });
  });

  it('with no preview source above (no view around it) it draws the selection', () => {
    render(
      <ThemeProvider theme={defaultTheme}>
        <AudioSettingsContext value={VIEW}>
          <TimelineAxisContext value={evenTime(1000, 1000)}>
            <SelectionContext value={{ selectionStart: 10, selectionEnd: 30 }}>
              <WaveformSelection />
            </SelectionContext>
          </TimelineAxisContext>
        </AudioSettingsContext>
      </ThemeProvider>
    );
    expect(highlight()).toEqual({ left: '10px', width: '20px' });
  });
});

describe("a press on the ruler is the timeline's, on no track (#1257)", () => {
  async function pressStrip(x: number, button = 0, selector = '[data-strip]') {
    await act(async () => {
      fireEvent.mouseDown(document.querySelector(selector)!, { button, clientX: x, clientY: 5 });
    });
  }

  it.each([false, true])('a click seeks and a drag selects (playing: %s)', async (isPlaying) => {
    mount({ isPlaying });
    await pressStrip(100);
    await release(100);
    expect(setSelection.mock.calls).toEqual([[2, 2]]);

    await pressStrip(100);
    await move(200);
    await release(200);
    expect(setSelection.mock.calls).toEqual([
      [2, 2],
      [2, 4],
    ]);
    expect(onRelease).not.toHaveBeenCalled();
  });

  it('selects a track again for the next press on the tracks', async () => {
    mount({ isPlaying: false });
    await pressStrip(100);
    await release(100);
    await press(100, 50);
    await release(100);
    expect(onRelease.mock.calls).toEqual([[{ offsetY: 30, clickedTime: 2 }]]);
  });

  it('is snapped as a press on the tracks is', async () => {
    mount({ isPlaying: false, snap: 'second' });
    await pressStrip(130);
    await release(130);
    expect(setSelection.mock.calls).toEqual([[3, 3]]);
  });

  it('only the main button, and not one a part drawn over it has taken', async () => {
    mount({ isPlaying: false });
    await pressStrip(100, 2);
    await release(100);
    await pressStrip(100, 0, '[data-part]');
    await release(100);
    expect(setSelection).not.toHaveBeenCalled();
    expect(target.draw).not.toHaveBeenCalled();
  });
});
