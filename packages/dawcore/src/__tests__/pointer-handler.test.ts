import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PointerHandler } from '../interactions/pointer-handler';
import type { PointerHandlerHost, PointerEngineContract } from '../interactions/pointer-handler';
import { DRAG_THRESHOLD } from '@waveform-playlist/core';
import { songTempo } from './helpers/song-tempo';
import { probeListeners } from './helpers/listener-probe';
import { drawnHost } from './helpers/even-bars';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createMockEngine(): PointerEngineContract {
  return {
    setSelection: vi.fn(),
    selectTrack: vi.fn(),
  };
}

function createMockTimeline(): HTMLElement {
  const trackRow = document.createElement('div');
  trackRow.classList.add('track-row');
  trackRow.dataset.trackId = 'track-1';
  // Position the track row at y=[0, 128)
  vi.spyOn(trackRow, 'getBoundingClientRect').mockReturnValue({
    top: 0,
    bottom: 128,
    left: 0,
    right: 500,
    width: 500,
    height: 128,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });

  const timeline = document.createElement('div');
  timeline.classList.add('timeline');
  timeline.appendChild(trackRow);
  vi.spyOn(timeline, 'getBoundingClientRect').mockReturnValue({
    top: 0,
    bottom: 128,
    left: 0,
    right: 500,
    width: 500,
    height: 128,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  timeline.setPointerCapture = vi.fn();
  timeline.releasePointerCapture = vi.fn();

  return timeline;
}

function createMockHost(
  overrides: Partial<PointerHandlerHost> = {}
): PointerHandlerHost & { events: Event[]; _selectedTrackId: string | null } {
  const events: Event[] = [];

  // Create a minimal Shadow DOM with a timeline
  const shadowHost = document.createElement('div');
  const shadow = shadowHost.attachShadow({ mode: 'open' });
  const timeline = createMockTimeline();
  shadow.appendChild(timeline);

  const host = {
    _engine: null as PointerHandlerHost['_engine'],
    isPlaying: false,
    touchOptimized: false,
    _selectionStartTime: 0,
    _selectionEndTime: 0,
    _selectionPreview: null,
    setSelection: vi.fn(),
    _dragOver: false,
    _inPage: true,
    _selectedTrackId: null as string | null,
    _setSelectedTrackId: vi.fn(),
    _selectClipAt: vi.fn(),
    _seek: (time: number) => {
      host.dispatchEvent(new CustomEvent('daw-seek', { detail: { time } }));
    },
    _selectionBeforeDrag: null,
    _playheadHeld: false,
    _dragRestingCursor: vi.fn(),
    _cancelRestingDrag: vi.fn(),
    dispatchEvent: vi.fn((event: Event) => {
      events.push(event);
      return true;
    }),
    shadowRoot: shadow,
    requestUpdate: vi.fn(),
    _clipHandler: null,
    scaleMode: 'temporal' as const,
    ...drawnHost({ timebase: 'seconds', samplesPerPixel: 1024 }),
    snapTo: 'off' as const,
    _songTempo: () => songTempo(120),
    events,
    ...overrides,
  };
  // Wire _setSelectedTrackId to update the _selectedTrackId field for test assertions
  host._setSelectedTrackId = vi.fn((id: string | null) => {
    host._selectedTrackId = id;
  });
  // What the editor's own method does that these tests read.
  host.setSelection = vi.fn((start: number, end: number) => {
    host._selectionStartTime = start;
    host._selectionEndTime = end;
    host._engine?.setSelection(start, end);
    host.dispatchEvent(new CustomEvent('daw-selection', { detail: { start, end } }));
  });
  return host;
}

const timelineOf = (host: PointerHandlerHost) => host.shadowRoot!.querySelector('.timeline')!;

function pointerEvent(
  type: string,
  opts: {
    clientX?: number;
    clientY?: number;
    pointerId?: number;
    isPrimary?: boolean;
    pointerType?: string;
    button?: number;
    buttons?: number;
  } = {}
): PointerEvent {
  // A mouse's left button unless told otherwise: a press from any other
  // button or a non-primary pointer is ignored.
  return new PointerEvent(type, {
    clientX: opts.clientX ?? 100,
    clientY: opts.clientY ?? 64,
    pointerId: opts.pointerId ?? 1,
    isPrimary: opts.isPrimary ?? true,
    pointerType: opts.pointerType ?? 'mouse',
    button: opts.button ?? 0,
    buttons: opts.buttons ?? 0,
    bubbles: true,
    composed: true,
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PointerHandler', () => {
  let host: ReturnType<typeof createMockHost>;
  let handler: PointerHandler;

  beforeEach(() => {
    host = createMockHost();
    handler = new PointerHandler(host);
  });

  describe('click-to-seek', () => {
    it('dispatches daw-seek with correct time on click (no drag)', () => {
      const down = pointerEvent('pointerdown', { clientX: 100 });
      handler.onPointerDown(down);

      // Immediate up at same position = click
      const up = pointerEvent('pointerup', { clientX: 100 });
      // Simulate the pointerup event on the timeline
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(up);

      const seekEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-seek'
      ) as CustomEvent;
      expect(seekEvent).toBeDefined();
      // pixel 100, spp=1024, sr=48000 → (100 * 1024) / 48000 ≈ 2.1333
      expect(seekEvent.detail.time).toBeCloseTo(2.1333, 3);
    });

    it.each([
      ['decisecond', 'temporal', 2.1],
      ['smart', 'temporal', 2],
      ['decisecond', 'beats', 0.2], // pixel 100 is beat 5/12, 0.2083 s
    ] as const)('snaps the seek time with %s in %s mode', (snapTo, scaleMode, expected) => {
      host = createMockHost({
        snapTo,
        scaleMode,
        ...(scaleMode === 'beats' ? drawnHost({ ticksPerPixel: 4 }) : {}),
      });
      handler = new PointerHandler(host);
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));
      const seek = host.events.find((e) => e.type === 'daw-seek') as CustomEvent;
      expect(seek.detail.time).toBeCloseTo(expected, 12);
    });

    it('seeks to the exact pixel time with no snap', () => {
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));
      const seek = host.events.find((e) => e.type === 'daw-seek') as CustomEvent;
      expect(seek.detail.time).toBe((100 * 1024) / 48000);
    });

    it('clears selection on click', () => {
      host._selectionStartTime = 1;
      host._selectionEndTime = 5;

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 50 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 50 }));

      expect(host._selectionStartTime).toBe(0);
      expect(host._selectionEndTime).toBe(0);
    });

    it('clears the selection of the engine too, before the seek', () => {
      const engine = createMockEngine();
      const seek = vi.fn(() => expect(engine.setSelection).toHaveBeenCalledWith(0, 0));
      host = createMockHost({ _engine: engine, _seek: seek });
      handler = new PointerHandler(host);

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 200 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 200 }));

      expect(seek).toHaveBeenCalledOnce();
    });
  });

  describe('drag-to-select', () => {
    it('does not start drag under 3px threshold', () => {
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;

      // Move only 2px — under threshold
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 102 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 102 }));

      // Should dispatch seek, not selection
      const seekEvent = host.events.find((e) => (e as CustomEvent).type === 'daw-seek');
      expect(seekEvent).toBeDefined();
      const selEvent = host.events.find((e) => (e as CustomEvent).type === 'daw-selection');
      expect(selEvent).toBeUndefined();
    });

    it('starts drag after 3px threshold and dispatches daw-selection', () => {
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;

      // Move 50px — well over threshold
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 150 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 150 }));

      const selEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-selection'
      ) as CustomEvent;
      expect(selEvent).toBeDefined();
      expect(selEvent.detail.start).toBeLessThan(selEvent.detail.end);
    });

    it('normalizes right-to-left drag (start < end)', () => {
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 200 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;

      // Drag left
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 100 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));

      // Selection times should be normalized
      expect(host._selectionStartTime).toBeLessThanOrEqual(host._selectionEndTime);

      const selEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-selection'
      ) as CustomEvent;
      expect(selEvent!.detail.start).toBeLessThanOrEqual(selEvent!.detail.end);
    });

    it('calls engine.setSelection on finalize', () => {
      const engine = createMockEngine();
      host = createMockHost({ _engine: engine });
      handler = new PointerHandler(host);

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 200 }));

      expect(engine.setSelection).toHaveBeenCalledOnce();
    });

    const timeAt = (px: number) => (px * 1024) / 48000;

    describe('a press (#1257)', () => {
      const range = () => [host._selectionStartTime, host._selectionEndTime];
      const withRange = (overrides: Partial<PointerHandlerHost> = {}) => {
        host = createMockHost({ _selectionStartTime: 1, _selectionEndTime: 2, ...overrides });
        handler = new PointerHandler(host);
      };

      it('at rest shows the cursor there and no range, before the release', () => {
        withRange();
        handler.onPointerDown(pointerEvent('pointerdown', { clientX: 200 }));

        expect(host._dragRestingCursor).toHaveBeenCalledExactlyOnceWith(timeAt(200));
        expect(range()).toEqual([0, 0]);
        // Shown only: nothing is set, selected or announced yet.
        expect(host.setSelection).not.toHaveBeenCalled();
        expect(host.events).toEqual([]);
      });

      it('that is cancelled without a move puts the range and the cursor back and selects no track', () => {
        withRange();
        handler.onPointerDown(pointerEvent('pointerdown', { clientX: 200 }));
        timelineOf(host).dispatchEvent(pointerEvent('pointercancel'));

        expect(range()).toEqual([1, 2]);
        expect(host._cancelRestingDrag).toHaveBeenCalledTimes(1);
        expect(host._setSelectedTrackId).not.toHaveBeenCalled();
        expect(host.events).toEqual([]);
      });

      it.each([
        ['of a finger, which may start a scroll', {}, 'touch'],
        ['during playback', { isPlaying: true }, 'mouse'],
      ])('%s changes nothing before the release', (_name, overrides, pointerType) => {
        withRange(overrides);
        handler.onPointerDown(pointerEvent('pointerdown', { clientX: 200, pointerType }));
        expect(range()).toEqual([1, 2]);
        expect(host._dragRestingCursor).not.toHaveBeenCalled();

        timelineOf(host).dispatchEvent(pointerEvent('pointerup', { clientX: 200, pointerType }));
        expect(range()).toEqual([0, 0]);
        expect(host._selectedTrackId).toBe('track-1');
      });

      it('left of the timeline shows its start', () => {
        withRange();
        handler.onPointerDown(pointerEvent('pointerdown', { clientX: -50 }));
        expect(host._dragRestingCursor).toHaveBeenCalledExactlyOnceWith(0);
      });

      it('shows the snapped time', () => {
        withRange({ snapTo: 'second' });
        handler.onPointerDown(pointerEvent('pointerdown', { clientX: 200 }));
        expect(host._dragRestingCursor).toHaveBeenCalledExactlyOnceWith(4);
      });
    });

    it('the release of a drag selects the track of the row that was pressed (#1257)', () => {
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100, clientY: 50 }));
      timelineOf(host).dispatchEvent(pointerEvent('pointermove', { clientX: 200, clientY: 300 }));
      expect(host._setSelectedTrackId).not.toHaveBeenCalled();
      timelineOf(host).dispatchEvent(pointerEvent('pointerup', { clientX: 200, clientY: 300 }));

      expect(host._setSelectedTrackId).toHaveBeenCalledExactlyOnceWith('track-1');
      expect(host.events.map((e) => e.type)).toEqual(['daw-track-select', 'daw-selection']);
    });

    it('a cancelled drag selects no track (#1257)', () => {
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      timelineOf(host).dispatchEvent(pointerEvent('pointermove', { clientX: 200 }));
      timelineOf(host).dispatchEvent(pointerEvent('pointercancel'));
      expect(host._setSelectedTrackId).not.toHaveBeenCalled();
    });

    it(`a press that moved core's DRAG_THRESHOLD is a click, one more pixel a drag (#1264)`, () => {
      // Zoomed out, so a few pixels are longer than a click's 0.1 s.
      host = createMockHost(drawnHost({ timebase: 'seconds', samplesPerPixel: 8192 }));
      handler = new PointerHandler(host);
      const dragBy = (px: number) => {
        handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
        timelineOf(host).dispatchEvent(pointerEvent('pointermove', { clientX: 100 + px }));
        timelineOf(host).dispatchEvent(pointerEvent('pointerup', { clientX: 100 + px }));
      };
      dragBy(DRAG_THRESHOLD);
      expect(host.setSelection).not.toHaveBeenCalled();
      dragBy(DRAG_THRESHOLD + 1);
      expect(host.setSelection).toHaveBeenCalledTimes(1);
    });

    it('while nothing plays, the selection and the cursor follow the drag (#1270)', () => {
      const timeline = host.shadowRoot!.querySelector('.timeline')!;

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 200 }));
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 100 }));

      expect(host._selectionStartTime).toBeCloseTo(timeAt(100), 9);
      expect(host._selectionEndTime).toBeCloseTo(timeAt(200), 9);
      expect(host._selectionPreview).toBeNull();
      expect(host._dragRestingCursor).toHaveBeenLastCalledWith(timeAt(100));
      expect(host.setSelection).not.toHaveBeenCalled();
    });

    it('while playing, the drag only shows its range; the release sets it once (#1270)', () => {
      host = createMockHost({ isPlaying: true, _selectionStartTime: 1, _selectionEndTime: 2 });
      handler = new PointerHandler(host);
      const timeline = host.shadowRoot!.querySelector('.timeline')!;

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 150 }));
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200 }));

      expect([host._selectionStartTime, host._selectionEndTime]).toEqual([1, 2]);
      expect(host._selectionPreview!.start).toBeCloseTo(timeAt(100), 9);
      expect(host._selectionPreview!.end).toBeCloseTo(timeAt(200), 9);
      expect(host._dragRestingCursor).not.toHaveBeenCalled();

      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 200 }));

      expect(host.setSelection).toHaveBeenCalledTimes(1);
      expect(host._selectionStartTime).toBeCloseTo(timeAt(100), 9);
      expect(host._selectionEndTime).toBeCloseTo(timeAt(200), 9);
      expect(host._selectionPreview).toBeNull();
    });

    it('playback that stops under the drag: the next move is the selection (#1270)', () => {
      host = createMockHost({ isPlaying: true });
      handler = new PointerHandler(host);
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 150 }));

      (host as { isPlaying: boolean }).isPlaying = false;
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200 }));

      expect(host._selectionPreview).toBeNull();
      expect(host._selectionEndTime).toBeCloseTo(timeAt(200), 9);
      expect(host._dragRestingCursor).toHaveBeenCalledExactlyOnceWith(timeAt(100));
    });

    it.each([false, true])(
      'a range under 0.1 s is a click where it was pressed (playing: %s)',
      (playing) => {
        // 4 px at 1024 samples per pixel: 0.085 s.
        host = createMockHost({
          isPlaying: playing,
          _selectionStartTime: 1,
          _selectionEndTime: 2,
        });
        handler = new PointerHandler(host);
        const timeline = host.shadowRoot!.querySelector('.timeline')!;
        handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
        timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 96 }));
        expect(host._selectionPreview).toBeNull();
        timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 96 }));

        expect(host.setSelection).not.toHaveBeenCalled();
        expect([host._selectionStartTime, host._selectionEndTime]).toEqual([0, 0]);
        const seeks = host.events.filter((e) => e.type === 'daw-seek') as CustomEvent[];
        expect(seeks.map((e) => e.detail.time)).toEqual([timeAt(100)]);
        expect(host._selectedTrackId).toBe('track-1');
      }
    );

    it('a drag that comes back to a range under 0.1 s shows none', () => {
      host = createMockHost({ isPlaying: true });
      handler = new PointerHandler(host);
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200 }));
      expect(host._selectionPreview).not.toBeNull();
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 101 }));
      expect(host._selectionPreview).toBeNull();
    });

    it('a cancelled drag puts the cursor back; a click after a drag is not that drag', () => {
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      for (const end of ['pointerup', 'pointercancel']) {
        handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
        timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200 }));
        timeline.dispatchEvent(pointerEvent(end, { clientX: 200 }));
        expect(host._cancelRestingDrag).toHaveBeenCalledTimes(end === 'pointerup' ? 0 : 1);
      }
      expect(host.setSelection).toHaveBeenCalledTimes(1);

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 50 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 50 }));
      expect(host.setSelection).toHaveBeenCalledTimes(1);
      expect(host.events.filter((e) => e.type === 'daw-seek')).toHaveLength(1);
    });

    it('a drag during playback that is cancelled leaves the selection and no preview', () => {
      host = createMockHost({ isPlaying: true, _selectionStartTime: 1, _selectionEndTime: 2 });
      handler = new PointerHandler(host);
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200 }));
      timeline.dispatchEvent(pointerEvent('pointercancel', { clientX: 200 }));

      expect([host._selectionStartTime, host._selectionEndTime]).toEqual([1, 2]);
      expect(host._selectionPreview).toBeNull();
      expect(host.setSelection).not.toHaveBeenCalled();
    });
  });

  describe('while a take runs the playhead cannot be moved (#1294)', () => {
    const timelineOf = () => host.shadowRoot!.querySelector('.timeline')!;

    it('a click and a drag select the track and move nothing', () => {
      const engine = { setSelection: vi.fn(), selectTrack: vi.fn() };
      for (const [releaseAt, pointerType] of [
        [100, 'mouse'],
        [300, 'mouse'],
        [100, 'touch'],
        [300, 'touch'],
      ] as const) {
        host = createMockHost({ _playheadHeld: true, _engine: engine });
        host._selectionStartTime = 1;
        host._selectionEndTime = 2;
        handler = new PointerHandler(host);
        handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100, pointerType }));
        // Nothing is drawn at the press either.
        expect([host._selectionStartTime, host._selectionEndTime]).toEqual([1, 2]);
        timelineOf().dispatchEvent(pointerEvent('pointermove', { clientX: releaseAt }));
        timelineOf().dispatchEvent(pointerEvent('pointerup', { clientX: releaseAt }));
        expect(host.events.map((e) => e.type)).toEqual(['daw-track-select']);
        expect([host._selectionStartTime, host._selectionEndTime]).toEqual([1, 2]);
        expect(host._dragRestingCursor).not.toHaveBeenCalled();
        expect(host.setSelection).not.toHaveBeenCalled();
      }
      expect(engine.setSelection).not.toHaveBeenCalled();
    });

    it('a press on no row, as on the ruler, does nothing', () => {
      host = createMockHost({ _playheadHeld: true });
      handler = new PointerHandler(host);
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100, clientY: -500 }));
      timelineOf().dispatchEvent(pointerEvent('pointerup', { clientX: 100, clientY: -500 }));
      expect(host.events).toEqual([]);
    });

    it('a take that begins under a press at rest: what it drew goes back, the track is selected', () => {
      host._selectionStartTime = 1;
      host._selectionEndTime = 2;
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      expect([host._selectionStartTime, host._selectionEndTime]).toEqual([0, 0]);
      Object.assign(host, { _playheadHeld: true });
      timelineOf().dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));
      expect([host._selectionStartTime, host._selectionEndTime]).toEqual([1, 2]);
      expect(host._cancelRestingDrag).toHaveBeenCalledTimes(1);
      expect(host.events.map((e) => e.type)).toEqual(['daw-track-select']);
    });

    it.each(['pointermove', 'pointerup'])(
      'a take that begins under a drag: the next %s cancels the drag',
      (type) => {
        host._selectionStartTime = 1;
        host._selectionEndTime = 2;
        handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
        timelineOf().dispatchEvent(pointerEvent('pointermove', { clientX: 300 }));
        Object.assign(host, { _playheadHeld: true });
        timelineOf().dispatchEvent(pointerEvent(type, { clientX: 400 }));
        // It is over: also when the take ends before the release.
        Object.assign(host, { _playheadHeld: false });
        timelineOf().dispatchEvent(pointerEvent('pointerup', { clientX: 400 }));
        expect([host._selectionStartTime, host._selectionEndTime]).toEqual([1, 2]);
        expect(host._cancelRestingDrag).toHaveBeenCalledTimes(1);
        expect(host.events).toEqual([]);
      }
    );
  });

  describe('track selection', () => {
    it('dispatches daw-track-select on click within track row', () => {
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 50, clientY: 64 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 64 }));

      const trackEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-track-select'
      ) as CustomEvent;
      expect(trackEvent).toBeDefined();
      expect(trackEvent.detail.trackId).toBe('track-1');
    });

    it('sets _selectedTrackId locally when no engine', () => {
      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 50, clientY: 64 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 64 }));

      expect(host._selectedTrackId).toBe('track-1');
    });

    it('selects through the host, which hands the id to its engine', () => {
      const engine = createMockEngine();
      host = createMockHost({ _engine: engine });
      handler = new PointerHandler(host);

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 50, clientY: 64 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 64 }));

      // The editor owns the selection (2026-11-29): the handler asks it, not the engine.
      expect(host._setSelectedTrackId).toHaveBeenCalledWith('track-1');
      expect(engine.selectTrack).not.toHaveBeenCalled();
    });

    it('dispatches daw-track-select even when engine path succeeds', () => {
      const engine = createMockEngine();
      host = createMockHost({ _engine: engine });
      handler = new PointerHandler(host);

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 50, clientY: 64 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 64 }));

      const trackEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-track-select'
      ) as CustomEvent;
      expect(trackEvent).toBeDefined();
      expect(trackEvent.detail.trackId).toBe('track-1');
    });
  });

  describe('clip handler delegation', () => {
    // onPointerDown uses e.composedPath()[0] to get the click target.
    // We must dispatch the event through the DOM so composedPath works,
    // using @pointerdown on the timeline (matching daw-editor's template).

    it('delegates to clipHandler when tryHandle returns true', () => {
      const mockClipHandler = {
        onHeld: vi.fn(),
        tryHandle: vi.fn().mockReturnValue(true),
        onPointerMove: vi.fn(),
        onPointerUp: vi.fn(),
        onPointerCancel: vi.fn(),
        isActive: true,
      };
      host = createMockHost({ _clipHandler: mockClipHandler });
      handler = new PointerHandler(host);

      // Add a clip header inside the timeline for composedPath
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      const clipHeader = document.createElement('div');
      clipHeader.classList.add('clip-header');
      timeline.appendChild(clipHeader);

      // Dispatch through the DOM so composedPath()[0] = clipHeader
      timeline.addEventListener('pointerdown', handler.onPointerDown as EventListener);
      clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));

      expect(mockClipHandler.tryHandle).toHaveBeenCalled();
      // Seek should NOT have been triggered (no daw-seek event)
      const seekEvent = host.events.find((e) => (e as CustomEvent).type === 'daw-seek');
      expect(seekEvent).toBeUndefined();
    });

    it('falls through to seek when clipHandler.tryHandle returns false', () => {
      const mockClipHandler = {
        onHeld: vi.fn(),
        tryHandle: vi.fn().mockReturnValue(false),
        onPointerMove: vi.fn(),
        onPointerUp: vi.fn(),
        onPointerCancel: vi.fn(),
        isActive: false,
      };
      host = createMockHost({ _clipHandler: mockClipHandler });
      handler = new PointerHandler(host);

      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.addEventListener('pointerdown', handler.onPointerDown as EventListener);
      timeline.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 150 }));

      expect(mockClipHandler.tryHandle).toHaveBeenCalled();
      // Should fall through to seek
      const seekEvent = host.events.find((e) => (e as CustomEvent).type === 'daw-seek');
      expect(seekEvent).toBeDefined();
    });

    it('wires pointermove and pointerup to clipHandler after delegation', () => {
      const mockClipHandler = {
        onHeld: vi.fn(),
        tryHandle: vi.fn().mockReturnValue(true),
        onPointerMove: vi.fn(),
        onPointerUp: vi.fn(),
        onPointerCancel: vi.fn(),
        isActive: true,
      };
      host = createMockHost({ _clipHandler: mockClipHandler });
      handler = new PointerHandler(host);

      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      const clipHeader = document.createElement('div');
      clipHeader.classList.add('clip-header');
      timeline.appendChild(clipHeader);

      timeline.addEventListener('pointerdown', handler.onPointerDown as EventListener);
      clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));

      // Simulate pointermove and pointerup on the timeline
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 170 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 170 }));

      expect(mockClipHandler.onPointerMove).toHaveBeenCalled();
      expect(mockClipHandler.onPointerUp).toHaveBeenCalled();
    });

    it('skips delegation when _clipHandler is null', () => {
      host = createMockHost({ _clipHandler: null });
      handler = new PointerHandler(host);

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 150 }));
      const timeline = host.shadowRoot!.querySelector('.timeline')!;
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 150 }));

      // Normal seek should work
      const seekEvent = host.events.find((e) => (e as CustomEvent).type === 'daw-seek');
      expect(seekEvent).toBeDefined();
    });

    it('releases pointer capture and detaches listeners when clipHandler.onPointerUp throws (#1228)', () => {
      const mockClipHandler = {
        onHeld: vi.fn(),
        tryHandle: vi.fn().mockReturnValue(true),
        onPointerMove: vi.fn(),
        onPointerUp: vi.fn(() => {
          throw new Error('adapter failed');
        }),
        onPointerCancel: vi.fn(),
        isActive: true,
      };
      host = createMockHost({ _clipHandler: mockClipHandler });
      handler = new PointerHandler(host);

      const timeline = host.shadowRoot!.querySelector('.timeline')! as HTMLElement;
      const clipHeader = document.createElement('div');
      clipHeader.classList.add('clip-header');
      timeline.appendChild(clipHeader);

      timeline.addEventListener('pointerdown', handler.onPointerDown as EventListener);
      clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150, pointerId: 7 }));
      expect(timeline.setPointerCapture).toHaveBeenCalledWith(7);

      expect(() =>
        timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 170, pointerId: 7 }))
      ).toThrow('adapter failed');

      expect(mockClipHandler.onPointerUp).toHaveBeenCalledTimes(1);
      expect(timeline.releasePointerCapture).toHaveBeenCalledWith(7);
      expect(handler.cancelClipDrag()).toBe(false);

      // Listeners were detached: subsequent move/up do not reach clipHandler
      mockClipHandler.onPointerMove.mockClear();
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 190, pointerId: 7 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 190, pointerId: 7 }));
      expect(mockClipHandler.onPointerMove).not.toHaveBeenCalled();
      expect(mockClipHandler.onPointerUp).toHaveBeenCalledTimes(1);
    });
  });

  // pointercancel fires INSTEAD of pointerup on touch interruption / pen
  // leaving range / OS gestures — discard the interaction and detach listeners.
  describe('pointer cancel', () => {
    it('cancel during a selection drag discards it — no daw-selection, no engine call', () => {
      const engine = createMockEngine();
      const host = createMockHost({ _engine: engine });
      const handler = new PointerHandler(host);
      const timeline = host.shadowRoot!.querySelector('.timeline')! as HTMLElement;

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200 }));
      timeline.dispatchEvent(pointerEvent('pointercancel', { clientX: 200 }));
      // Late events after the cancel must be inert
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 300 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 300 }));

      expect(host.events.find((e) => e.type === 'daw-selection')).toBeUndefined();
      expect(host.events.find((e) => e.type === 'daw-seek')).toBeUndefined();
      expect(engine.setSelection).not.toHaveBeenCalled();
      // The uncommitted selection preview is cleared
      expect(host._selectionStartTime).toBe(0);
      expect(host._selectionEndTime).toBe(0);
    });

    it('cancel before any move discards the pending seek click', () => {
      const host = createMockHost();
      const handler = new PointerHandler(host);
      const timeline = host.shadowRoot!.querySelector('.timeline')! as HTMLElement;

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      timeline.dispatchEvent(pointerEvent('pointercancel', { clientX: 100 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));

      expect(host.events.find((e) => e.type === 'daw-seek')).toBeUndefined();
    });

    it('cancel restores a previously committed selection instead of destroying it', () => {
      const engine = createMockEngine();
      const host = createMockHost({
        _engine: engine,
        _selectionStartTime: 2,
        _selectionEndTime: 5,
      });
      const handler = new PointerHandler(host);
      const timeline = host.shadowRoot!.querySelector('.timeline')! as HTMLElement;

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200 }));
      // Drag preview has overwritten the committed values
      expect(host._selectionStartTime).not.toBe(2);

      timeline.dispatchEvent(pointerEvent('pointercancel', { clientX: 200 }));

      // Cancel = as if the drag never happened: the committed selection
      // (still held by the engine) is restored, not zeroed.
      expect(host._selectionStartTime).toBe(2);
      expect(host._selectionEndTime).toBe(5);
      expect(engine.setSelection).not.toHaveBeenCalled();
    });

    it('a pointercancel from a different pointer (palm rejection) does not kill the active selection drag', () => {
      const host = createMockHost();
      const handler = new PointerHandler(host);
      const timeline = host.shadowRoot!.querySelector('.timeline')! as HTMLElement;

      handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100, pointerId: 1 }));
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200, pointerId: 1 }));
      // A second (palm) pointer touches the timeline and the OS cancels it
      timeline.dispatchEvent(pointerEvent('pointercancel', { clientX: 0, pointerId: 2 }));
      // The original drag continues and finalizes normally
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 200, pointerId: 1 }));

      expect(host.events.find((e) => e.type === 'daw-selection')).toBeDefined();
    });

    it('a pointercancel from a different pointer does not detach a delegated clip drag', () => {
      const mockClipHandler = {
        onHeld: vi.fn(),
        tryHandle: vi.fn().mockReturnValue(true),
        onPointerMove: vi.fn(),
        onPointerUp: vi.fn(),
        onPointerCancel: vi.fn(),
        isActive: true,
      };
      const host = createMockHost({ _clipHandler: mockClipHandler });
      const handler = new PointerHandler(host);
      const timeline = host.shadowRoot!.querySelector('.timeline')! as HTMLElement;
      const clipHeader = document.createElement('div');
      clipHeader.classList.add('clip-header');
      timeline.appendChild(clipHeader);

      timeline.addEventListener('pointerdown', handler.onPointerDown as EventListener);
      clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150, pointerId: 1 }));

      timeline.dispatchEvent(pointerEvent('pointercancel', { clientX: 0, pointerId: 2 }));

      expect(mockClipHandler.onPointerCancel).not.toHaveBeenCalled();
      // Drag wiring intact — moves still forwarded
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200, pointerId: 1 }));
      expect(mockClipHandler.onPointerMove).toHaveBeenCalled();
    });

    it('cancel is forwarded to the clip handler during a delegated drag', () => {
      const mockClipHandler = {
        onHeld: vi.fn(),
        tryHandle: vi.fn().mockReturnValue(true),
        onPointerMove: vi.fn(),
        onPointerUp: vi.fn(),
        onPointerCancel: vi.fn(),
        isActive: true,
      };
      const host = createMockHost({ _clipHandler: mockClipHandler });
      const handler = new PointerHandler(host);
      const timeline = host.shadowRoot!.querySelector('.timeline')! as HTMLElement;
      const clipHeader = document.createElement('div');
      clipHeader.classList.add('clip-header');
      timeline.appendChild(clipHeader);

      timeline.addEventListener('pointerdown', handler.onPointerDown as EventListener);
      clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));

      timeline.dispatchEvent(pointerEvent('pointercancel', { clientX: 150 }));

      expect(mockClipHandler.onPointerCancel).toHaveBeenCalled();
      expect(mockClipHandler.onPointerUp).not.toHaveBeenCalled();
      // Listeners detached: further moves are not forwarded
      mockClipHandler.onPointerMove.mockClear();
      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 200 }));
      expect(mockClipHandler.onPointerMove).not.toHaveBeenCalled();
    });
  });
});

describe('PointerHandler: one press at a time (#818)', () => {
  // As React's editor: dnd-kit runs one drag, started only by a primary
  // pointer's main button, and hears its end anywhere in the document.
  function setup() {
    const clipHandler = {
      onHeld: vi.fn(),
      tryHandle: vi.fn((target: Element) => target.classList.contains('clip-boundary')),
      onPointerMove: vi.fn(),
      onPointerUp: vi.fn(),
      onPointerCancel: vi.fn(),
      isActive: true,
    };
    const host = createMockHost({ _clipHandler: clipHandler });
    const handler = new PointerHandler(host);
    const timeline = host.shadowRoot!.querySelector('.timeline')! as HTMLElement;
    const first = document.createElement('div');
    const second = document.createElement('div');
    first.classList.add('clip-boundary');
    second.classList.add('clip-boundary');
    timeline.append(first, second);
    timeline.addEventListener('pointerdown', handler.onPointerDown as EventListener);
    const seeks = () => host.events.filter((e) => e.type === 'daw-seek').length;
    return { clipHandler, host, handler, timeline, first, second, seeks };
  }
  const touch = { pointerId: 7, pointerType: 'touch' };

  for (const phase of ['a press', 'a drag'] as const) {
    it(`a second finger during ${phase} starts nothing, and the first ends on its own release`, () => {
      const { clipHandler, timeline, first, second, seeks } = setup();
      first.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));
      if (phase === 'a drag') {
        timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 170 }));
      }
      const movesBefore = clipHandler.onPointerMove.mock.calls.length;

      second.dispatchEvent(
        pointerEvent('pointerdown', { ...touch, isPrimary: false, clientX: 300 })
      );
      timeline.dispatchEvent(pointerEvent('pointermove', { ...touch, clientX: 330 }));
      timeline.dispatchEvent(pointerEvent('pointerup', { ...touch, clientX: 330 }));
      window.dispatchEvent(pointerEvent('pointerup', { ...touch, clientX: 330 }));

      expect(clipHandler.tryHandle).toHaveBeenCalledTimes(1);
      expect(clipHandler.onPointerMove).toHaveBeenCalledTimes(movesBefore);
      expect(clipHandler.onPointerUp).not.toHaveBeenCalled();
      expect(clipHandler.onPointerCancel).not.toHaveBeenCalled();
      expect(seeks()).toBe(0);

      timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 180 }));
      expect(clipHandler.onPointerMove).toHaveBeenCalledTimes(movesBefore + 1);
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 180 }));
      expect(clipHandler.onPointerUp).toHaveBeenCalledTimes(1);

      // Nothing is left armed: a new press starts a new gesture.
      second.dispatchEvent(pointerEvent('pointerdown', { clientX: 300 }));
      expect(clipHandler.tryHandle).toHaveBeenCalledTimes(2);
    });
  }

  it('a primary press of another pointer type during a gesture is refused, its default prevented', () => {
    const { clipHandler, timeline, first, second } = setup();
    first.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));
    const press = pointerEvent('pointerdown', { ...touch, clientX: 300 });
    Object.defineProperty(press, 'cancelable', { value: true });
    second.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    expect(clipHandler.tryHandle).toHaveBeenCalledTimes(1);
    expect(clipHandler.onPointerCancel).not.toHaveBeenCalled();
    timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 150 }));
    expect(clipHandler.onPointerUp).toHaveBeenCalledTimes(1);
  });

  it('a primary press of the same pointer type means the old pointer is gone: the old gesture is cancelled, the new one handled', () => {
    const { clipHandler, handler, timeline, first, second } = setup();
    first.dispatchEvent(pointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch' }));
    second.dispatchEvent(pointerEvent('pointerdown', { pointerId: 10, pointerType: 'touch' }));
    expect(clipHandler.onPointerCancel).toHaveBeenCalledTimes(1);
    expect(clipHandler.tryHandle).toHaveBeenCalledTimes(2);
    expect(clipHandler.tryHandle.mock.calls[1][0]).toBe(second);
    timeline.dispatchEvent(pointerEvent('pointerup', { pointerId: 10, pointerType: 'touch' }));
    expect(clipHandler.onPointerUp).toHaveBeenCalledTimes(1);
    expect(handler.cancelPress()).toBe(false);
  });

  it('a release outside the timeline ends the gesture (heard on the window)', () => {
    const { clipHandler, handler, timeline, first } = setup();
    first.dispatchEvent(pointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch' }));
    window.dispatchEvent(pointerEvent('pointerup', { pointerId: 9, pointerType: 'touch' }));
    expect(clipHandler.onPointerUp).toHaveBeenCalledTimes(1);
    expect(timeline.releasePointerCapture).toHaveBeenCalledWith(9);
    expect(handler.cancelPress()).toBe(false);
  });

  it('a release on the timeline is handled once, not again on the window', () => {
    const { clipHandler, timeline, first } = setup();
    const outside = document.createElement('div');
    document.body.append(outside);
    outside.append(
      timeline.getRootNode() === document ? timeline : (timeline.getRootNode() as ShadowRoot).host
    );
    first.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));
    timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 150 }));
    expect(clipHandler.onPointerUp).toHaveBeenCalledTimes(1);
    outside.remove();
  });

  it('a lost pointer capture cancels the gesture', () => {
    const { clipHandler, handler, timeline, first } = setup();
    first.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));
    timeline.dispatchEvent(pointerEvent('lostpointercapture', { pointerId: 2 }));
    expect(clipHandler.onPointerCancel).not.toHaveBeenCalled();
    timeline.dispatchEvent(pointerEvent('lostpointercapture', { clientX: 150 }));
    expect(clipHandler.onPointerCancel).toHaveBeenCalledTimes(1);
    expect(handler.cancelPress()).toBe(false);
  });

  it('a right press, or a non-primary pointer, presses nothing: no clip gesture, no seek', () => {
    const { clipHandler, timeline, first, seeks } = setup();
    first.dispatchEvent(pointerEvent('pointerdown', { button: 2 }));
    timeline.dispatchEvent(pointerEvent('pointerdown', { button: 2 }));
    timeline.dispatchEvent(pointerEvent('pointerup', { button: 2 }));
    first.dispatchEvent(pointerEvent('pointerdown', { ...touch, isPrimary: false }));
    timeline.dispatchEvent(pointerEvent('pointerdown', { ...touch, isPrimary: false }));
    timeline.dispatchEvent(pointerEvent('pointerup', { ...touch, isPrimary: false }));
    expect(clipHandler.tryHandle).not.toHaveBeenCalled();
    expect(seeks()).toBe(0);
  });

  it('a press on a handle during a seek drag is refused; the selection drag ends as before', () => {
    const { clipHandler, host, timeline, second, seeks } = setup();
    timeline.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 130 }));
    const press = pointerEvent('pointerdown', { ...touch, clientX: 300 });
    Object.defineProperty(press, 'cancelable', { value: true });
    second.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    // asked once, for the seek press on the timeline; never for the handle
    expect(clipHandler.tryHandle.mock.calls.map(([target]) => target)).toEqual([timeline]);
    timeline.dispatchEvent(pointerEvent('pointermove', { ...touch, clientX: 400 }));
    timeline.dispatchEvent(pointerEvent('pointerup', { ...touch, clientX: 400 }));
    // the other pointer's release did not end the drag: it still follows
    timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 150 }));
    timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 150 }));
    expect(seeks()).toBe(0);
    const selection = host.events.filter((e) => e.type === 'daw-selection');
    expect(selection).toHaveLength(1);
    const { start, end } = (selection[0] as CustomEvent).detail;
    expect(end - start).toBeCloseTo((50 * 1024) / 48000, 6); // the last move of its own pointer
  });

  it('a seek press released outside the timeline still seeks; a lost capture cancels it', () => {
    const { timeline, seeks } = setup();
    timeline.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    window.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));
    expect(seeks()).toBe(1);
    timeline.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    timeline.dispatchEvent(pointerEvent('lostpointercapture', { clientX: 100 }));
    timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));
    window.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));
    expect(seeks()).toBe(1);
  });

  it("a second finger's move during a selection drag does not move the selection", () => {
    const { host, timeline } = setup();
    timeline.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 130 }));
    timeline.dispatchEvent(
      pointerEvent('pointerdown', { ...touch, isPrimary: false, clientX: 300 })
    );
    timeline.dispatchEvent(
      pointerEvent('pointermove', { ...touch, isPrimary: false, clientX: 400 })
    );
    const span = host._selectionEndTime - host._selectionStartTime;
    expect(span).toBeCloseTo((30 * 1024) / 48000, 6);
  });

  it('an ended mouse seek refuses nothing: a later touch press is handled', () => {
    const { clipHandler, timeline, first, seeks } = setup();
    timeline.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));
    expect(seeks()).toBe(1);
    first.dispatchEvent(pointerEvent('pointerdown', { ...touch, clientX: 150 }));
    expect(clipHandler.tryHandle.mock.calls.map(([target]) => target)).toEqual([timeline, first]);
    timeline.dispatchEvent(pointerEvent('pointerup', { ...touch, clientX: 150 }));
    expect(clipHandler.onPointerUp).toHaveBeenCalledTimes(1);
  });

  it('cancelPress cancels a seek press as well as a clip gesture', () => {
    const { handler, clipHandler, timeline, first, seeks } = setup();
    timeline.dispatchEvent(pointerEvent('pointerdown', { clientX: 100 }));
    expect(handler.cancelPress()).toBe(true);
    window.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));
    expect(seeks()).toBe(0);
    first.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));
    expect(handler.cancelPress()).toBe(true);
    expect(clipHandler.onPointerCancel).toHaveBeenCalledTimes(1);
    expect(handler.cancelPress()).toBe(false);
  });
});

describe('PointerHandler.cancelClipDrag (#848)', () => {
  it('cancelClipDrag reverts an armed clip drag and detaches its listeners', () => {
    const mockClipHandler = {
      onHeld: vi.fn(),
      tryHandle: vi.fn().mockReturnValue(true),
      onPointerMove: vi.fn(),
      onPointerUp: vi.fn(),
      onPointerCancel: vi.fn(),
      isActive: true,
    };
    const host = createMockHost({ _clipHandler: mockClipHandler });
    const handler = new PointerHandler(host);
    const timeline = host.shadowRoot!.querySelector('.timeline')!;
    const clipHeader = document.createElement('div');
    clipHeader.classList.add('clip-header');
    timeline.appendChild(clipHeader);
    timeline.addEventListener('pointerdown', handler.onPointerDown as EventListener);
    clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150, pointerId: 7 }));

    expect(handler.cancelClipDrag()).toBe(true);
    expect(mockClipHandler.onPointerCancel).toHaveBeenCalledTimes(1);
    expect((timeline as HTMLElement).releasePointerCapture).toHaveBeenCalledWith(7);

    timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 190, pointerId: 7 }));
    expect(mockClipHandler.onPointerMove).not.toHaveBeenCalled();
    expect(handler.cancelClipDrag()).toBe(false);
    expect(mockClipHandler.onPointerCancel).toHaveBeenCalledTimes(1);
  });

  it('cancelClipDrag returns false when no clip drag is armed', () => {
    const handler = new PointerHandler(createMockHost());
    expect(handler.cancelClipDrag()).toBe(false);
  });
});

describe('PointerHandler: the timeline listeners of a press (D8, #848)', () => {
  // The press's end is also heard on the window (a release outside the
  // timeline): those listeners go with the press too.
  let windowProbe: ReturnType<typeof probeListeners>;
  beforeEach(() => {
    windowProbe = probeListeners(window);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function clipSetup() {
    const clipHandler = {
      onHeld: vi.fn(),
      tryHandle: vi.fn().mockReturnValue(true),
      onPointerMove: vi.fn(),
      onPointerUp: vi.fn(),
      onPointerCancel: vi.fn(),
      isActive: true,
    };
    const host = createMockHost({ _clipHandler: clipHandler });
    const handler = new PointerHandler(host);
    const timeline = host.shadowRoot!.querySelector('.timeline')! as HTMLElement;
    const clipHeader = document.createElement('div');
    clipHeader.classList.add('clip-header');
    timeline.appendChild(clipHeader);
    const probe = probeListeners(timeline);
    timeline.addEventListener('pointerdown', handler.onPointerDown as EventListener);
    return { handler, timeline, clipHeader, probe, clipHandler, host };
  }

  function seekSetup() {
    const host = createMockHost();
    const handler = new PointerHandler(host);
    const timeline = host.shadowRoot!.querySelector('.timeline')! as HTMLElement;
    const probe = probeListeners(timeline);
    return { handler, timeline, probe };
  }

  it('a seek press removes its listeners on pointerup', () => {
    const { handler, timeline, probe } = seekSetup();
    handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
    expect(probe.live()).toBe(4); // move, up, cancel, lostpointercapture
    expect(windowProbe.live()).toBe(4); // move, up, cancel, blur
    timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 100 }));
    expect(probe.live()).toBe(0);
    expect(windowProbe.live()).toBe(0);
  });

  it('a seek press removes its listeners on pointercancel', () => {
    const { handler, timeline, probe } = seekSetup();
    handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
    timeline.dispatchEvent(pointerEvent('pointercancel', { clientX: 100 }));
    expect(probe.live()).toBe(0);
    expect(windowProbe.live()).toBe(0);
  });

  it('a second seek press before the release keeps one set of listeners, removed on pointerup', () => {
    const { handler, timeline, probe } = seekSetup();
    handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
    handler.onPointerDown(pointerEvent('pointerdown', { clientX: 120 }));
    expect(probe.live()).toBe(4);
    expect(windowProbe.live()).toBe(4); // move, up, cancel, blur
    timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 120 }));
    expect(probe.live()).toBe(0);
    expect(windowProbe.live()).toBe(0);
  });

  it('a clip drag removes its listeners on pointerup', () => {
    const { timeline, clipHeader, probe } = clipSetup();
    clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));
    expect(probe.live()).toBe(5); // pointerdown + the drag's four
    expect(windowProbe.live()).toBe(3); // move, up, cancel
    timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 170 }));
    expect(probe.live()).toBe(1);
    expect(windowProbe.live()).toBe(0);
  });

  it('a clip drag removes its listeners on pointercancel and on cancelClipDrag', () => {
    const first = clipSetup();
    first.clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));
    first.timeline.dispatchEvent(pointerEvent('pointercancel', { clientX: 150 }));
    expect(first.probe.live()).toBe(1);
    const second = clipSetup();
    second.clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150 }));
    second.handler.cancelClipDrag();
    expect(second.probe.live()).toBe(1);
  });

  it('a clip drag whose revert throws on pointercancel still removes its listeners (#1228)', () => {
    const { handler, timeline, clipHeader, probe, clipHandler } = clipSetup();
    clipHandler.onPointerCancel.mockImplementation(() => {
      throw new Error('revert failed');
    });
    clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150, pointerId: 7 }));

    expect(() =>
      timeline.dispatchEvent(pointerEvent('pointercancel', { clientX: 150, pointerId: 7 }))
    ).toThrow('revert failed');

    expect(timeline.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(handler.cancelClipDrag()).toBe(false);
    expect(probe.live()).toBe(1);
  });

  it('a clip drag whose revert throws on cancelClipDrag still removes its listeners (#1228)', () => {
    const { handler, timeline, clipHeader, probe, clipHandler } = clipSetup();
    clipHandler.onPointerCancel.mockImplementation(() => {
      throw new Error('revert failed');
    });
    clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150, pointerId: 7 }));

    expect(() => handler.cancelClipDrag()).toThrow('revert failed');

    expect(timeline.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(handler.cancelClipDrag()).toBe(false);
    expect(probe.live()).toBe(1);
  });

  it('a click on the timeline after a drop that threw still seeks (#1228)', () => {
    const { handler, timeline, clipHeader, clipHandler, host } = clipSetup();
    clipHandler.onPointerUp.mockImplementationOnce(() => {
      throw new Error('adapter failed');
    });
    clipHeader.dispatchEvent(pointerEvent('pointerdown', { clientX: 150, pointerId: 7 }));
    expect(() =>
      timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 170, pointerId: 7 }))
    ).toThrow('adapter failed');

    // A plain click on the timeline, away from any clip.
    handler.onPointerDown(pointerEvent('pointerdown', { clientX: 200, pointerId: 8 }));
    timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 200, pointerId: 8 }));

    expect(host.events.filter((e) => e.type === 'daw-seek')).toHaveLength(1);
    expect(clipHandler.onPointerUp).toHaveBeenCalledTimes(1);
  });
});

describe('PointerHandler: other pointers and buttons under a press (#1257)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function press(pointerType = 'mouse') {
    const host = createMockHost();
    const handler = new PointerHandler(host);
    const timeline = timelineOf(host) as HTMLElement;
    document.body.appendChild((timeline.getRootNode() as ShadowRoot).host);
    timeline.addEventListener('pointerdown', handler.onPointerDown as EventListener);
    const send = (type: string, opts: Parameters<typeof pointerEvent>[1] = {}) =>
      timeline.dispatchEvent(pointerEvent(type, { pointerType, ...opts }));
    send('pointerdown', { clientX: 100, buttons: 1 });
    return { host, timeline, send };
  }

  // The events are what Chromium sends (run): the second button's press and
  // release are `pointermove`s, and its release takes the capture away.
  it('a right button pressed and released during it: the drag goes on', () => {
    const { host, send } = press();
    send('pointermove', { clientX: 150, button: -1, buttons: 1 });
    send('pointermove', { clientX: 150, button: 2, buttons: 3 });
    send('pointermove', { clientX: 170, button: -1, buttons: 3 });
    send('pointermove', { clientX: 170, button: 2, buttons: 1 });
    send('lostpointercapture', { button: -1, buttons: 1 });
    // Without the capture: also outside the timeline.
    const outside = { clientX: 180, button: -1, buttons: 1 };
    document.body.dispatchEvent(pointerEvent('pointermove', outside));
    expect(host._selectionEndTime).toBe((180 * 1024) / 48000);
    send('pointermove', { clientX: 200, button: -1, buttons: 1 });
    send('pointerup', { clientX: 200 });
    expect(host.setSelection).toHaveBeenCalledTimes(1);
    expect(host.setSelection).toHaveBeenCalledWith((100 * 1024) / 48000, (200 * 1024) / 48000);
  });

  it('a capture lost after that with its own button no longer held cancels it', () => {
    const { host, send } = press();
    send('pointermove', { clientX: 150, button: 2, buttons: 3 });
    send('pointermove', { clientX: 150, button: 2, buttons: 1 });
    send('lostpointercapture', { button: -1, buttons: 0 });
    send('pointerup', { clientX: 150 });
    expect(host.events).toEqual([]);
  });

  it('its own button released while the right one is held: that is the release', () => {
    const { host, send } = press();
    send('pointermove', { clientX: 150, button: -1, buttons: 1 });
    send('pointermove', { clientX: 150, button: 2, buttons: 3 });
    send('pointermove', { clientX: 150, button: 0, buttons: 2 });
    expect(host.setSelection).toHaveBeenCalledTimes(1);
    send('lostpointercapture', { button: -1, buttons: 2 });
    send('pointermove', { clientX: 250, button: -1, buttons: 2 });
    send('pointerup', { clientX: 250, button: 2 });
    expect(host.setSelection).toHaveBeenCalledTimes(1);
    expect(host._selectionEndTime).toBe((150 * 1024) / 48000);
  });

  it('a move with only the right button held: the release was lost, and it is cancelled', () => {
    const { host, send } = press();
    send('pointermove', { clientX: 150, button: 2, buttons: 3 });
    send('pointermove', { clientX: 180, button: -1, buttons: 2 });
    send('pointerup', { clientX: 180 });
    expect(host.events).toEqual([]);
  });

  it('a capture lost with no other button released cancels it', () => {
    const { host, send } = press();
    send('pointermove', { clientX: 150, button: -1, buttons: 1 });
    send('lostpointercapture', { button: -1, buttons: 1 });
    send('pointerup', { clientX: 150 });
    expect(host.events).toEqual([]);
  });

  it.each([
    ['a move with no button held: the release was lost', 0, () => {}],
    ['the timeline has left the page', 1, (timeline: HTMLElement) => timeline.remove()],
  ])('after the right button, %s: cancelled', (_name, buttons, change) => {
    const { host, timeline, send } = press();
    send('pointermove', { clientX: 150, button: 2, buttons: 1 });
    change(timeline);
    document.body.dispatchEvent(pointerEvent('pointermove', { clientX: 180, button: -1, buttons }));
    document.body.dispatchEvent(pointerEvent('pointerup', { clientX: 180 }));
    expect(host.events).toEqual([]);
  });

  it('a second finger, anywhere on the page: neither seeks', () => {
    const { host, send } = press('touch');
    window.dispatchEvent(
      pointerEvent('pointerdown', { pointerId: 2, isPrimary: false, pointerType: 'touch' })
    );
    send('pointerup', { pointerId: 2, isPrimary: false });
    send('pointerup', { clientX: 100 });
    expect(host.events).toEqual([]);

    // One finger alone does.
    send('pointerdown', { clientX: 100, buttons: 1 });
    send('pointerup', { clientX: 100 });
    expect(host.events.map((e) => e.type)).toContain('daw-seek');
  });
});

describe('PointerHandler: the end of the timeline (#1287)', () => {
  it.each([
    ['temporal', 'off'],
    ['temporal', 'second'],
    ['beats', 'bar'],
  ] as const)('a pointer near or past it is at it, also snapped (%s, %s)', (scaleMode, snapTo) => {
    // The timeline of the mock is 500 px wide: 10.67 s, or 1.04 s in beats
    // mode; the second, or the bar of 2 s, nearest to its end is past it.
    const host = createMockHost({
      scaleMode,
      snapTo,
      ...(scaleMode === 'beats' ? drawnHost({ ticksPerPixel: 4 }) : {}),
    });
    const end = scaleMode === 'beats' ? (500 * 4) / 1920 : (500 * 1024) / 48000;
    const handler = new PointerHandler(host);
    const timeline = timelineOf(host);
    handler.onPointerDown(pointerEvent('pointerdown', { clientX: 499 }));
    timeline.dispatchEvent(pointerEvent('pointerup', { clientX: 499 }));
    const seek = host.events.find((e) => e.type === 'daw-seek') as CustomEvent;
    expect(seek.detail.time).toBeLessThanOrEqual(end);

    handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
    timeline.dispatchEvent(pointerEvent('pointermove', { clientX: 900 }));
    expect(host._selectionEndTime).toBeCloseTo(end, 9);
    timeline.dispatchEvent(pointerEvent('pointercancel'));
  });

  it('a pointer past it snaps as one at it: to a line before the end when that is nearest', () => {
    const host = createMockHost({ snapTo: 'bar' });
    const handler = new PointerHandler(host);
    handler.onPointerDown(pointerEvent('pointerdown', { clientX: 100 }));
    timelineOf(host).dispatchEvent(pointerEvent('pointermove', { clientX: 900 }));
    expect(host._selectionEndTime).toBe(10);
    timelineOf(host).dispatchEvent(pointerEvent('pointercancel'));
  });
});
