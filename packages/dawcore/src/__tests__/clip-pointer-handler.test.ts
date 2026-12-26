import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from 'lit';
import { ClipPointerHandler } from '../interactions/clip-pointer-handler';
import { renderClipFades } from '../interactions/clip-fade-overlay';
import type { ClipEngineContract, ClipPointerHost } from '../interactions/clip-pointer-handler';
import type { ArrangementTrack } from '@waveform-playlist/core';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * The engine contract, plus `getState`: the tracks the mock host's
 * arrangement hands out (#859: a move reads its neighbours there).
 */
/** As much of a track as the handler reads. */
type MockTrack = { id: string; clips: ArrangementTrack['clips'] };

type MockEngine = ClipEngineContract & {
  getState: ReturnType<typeof vi.fn<() => { tracks: readonly MockTrack[] }>>;
};

function createMockEngine(): MockEngine {
  return {
    moveClip: vi.fn().mockImplementation((_c: string, d: number) => d),
    trimClip: vi.fn(),
    // One track with one loaded clip: a move has no neighbour to stop at.
    getState: vi.fn<() => { tracks: readonly MockTrack[] }>().mockReturnValue({
      tracks: [
        {
          id: 'track-1',
          clips: [
            {
              id: 'clip-1',
              start: 0,
              duration: 1,
              offset: 0,
              sourceDuration: 2,
              gain: 1,
            },
          ],
        },
      ],
    }),
    getClipBounds: vi.fn().mockReturnValue({
      offset: 0,
      duration: 1,
      start: 0,
      sourceDuration: 2,
    }),
    // Default: pass through unconstrained (tests can override)
    constrainTrimDelta: vi.fn().mockImplementation((_c, _b, d) => d),
  };
}

function createMockHost(
  engine: ClipEngineContract | null,
  overrides: Partial<ClipPointerHost> = {}
): ClipPointerHost & { events: Event[] } {
  const events: Event[] = [];

  const shadowHost = document.createElement('div');
  const shadow = shadowHost.attachShadow({ mode: 'open' });

  return {
    samplesPerPixel: 1024,
    renderSamplesPerPixel: 1024,
    effectiveSampleRate: 48000,
    interactiveClips: true,
    selectedTrackId: null,
    engine,
    // The arrangement played: the tracks the mock engine's getState names.
    arrangement: {
      getTracks: () =>
        ((engine as MockEngine | null)?.getState?.().tracks ?? []) as readonly ArrangementTrack[],
      subscribe: vi.fn(() => () => {}),
    },
    shadowRoot: shadow,
    scaleMode: 'temporal' as const,
    ticksPerPixel: 24,
    bpm: 120,
    ppqn: 960,
    _meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
    snapTo: 'off' as const,
    _secondsToTicks: (s: number) => (s * 120 * 960) / 60,
    _ticksToSeconds: (t: number) => (t * 60) / (120 * 960),
    dispatchEvent: vi.fn((event: Event) => {
      events.push(event);
      return true;
    }),
    _reextractClipPeaks: vi.fn().mockReturnValue(null),
    _editPastAdapter: (_during: string, edit: () => void) => edit(),
    _isMidiClip: vi.fn().mockReturnValue(false),
    _tempoUnder: () => [],
    events,
    ...overrides,
  };
}

function makeClipEl(clipId: string, trackId: string): HTMLElement {
  const el = document.createElement('div');
  el.classList.add('clip-header');
  el.dataset.clipId = clipId;
  el.dataset.trackId = trackId;
  el.dataset.interactive = '';
  return el;
}

function makeBoundaryEl(clipId: string, trackId: string, edge: 'left' | 'right'): HTMLElement {
  const el = document.createElement('div');
  el.classList.add('clip-boundary');
  el.dataset.boundaryEdge = edge;
  el.dataset.clipId = clipId;
  el.dataset.trackId = trackId;
  return el;
}

function pointerEvent(
  type: string,
  opts: { clientX?: number; pointerId?: number } = {}
): PointerEvent {
  return new PointerEvent(type, {
    clientX: opts.clientX ?? 0,
    pointerId: opts.pointerId ?? 1,
    bubbles: true,
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ClipPointerHandler', () => {
  let engine: MockEngine;
  let host: ReturnType<typeof createMockHost>;
  let handler: ClipPointerHandler;

  beforeEach(() => {
    engine = createMockEngine();
    host = createMockHost(engine);
    handler = new ClipPointerHandler(host);
  });

  describe('tryHandle — target detection', () => {
    it('returns false when interactiveClips is disabled', () => {
      const disabledHost = createMockHost(engine, { interactiveClips: false });
      const disabledHandler = new ClipPointerHandler(disabledHost);
      const el = makeClipEl('clip-1', 'track-1');
      const e = pointerEvent('pointerdown', { clientX: 100 });

      expect(disabledHandler.tryHandle(el, e)).toBe(false);
    });

    it('returns true for clip header element with data-interactive', () => {
      const el = makeClipEl('clip-1', 'track-1');
      const e = pointerEvent('pointerdown', { clientX: 100 });

      expect(handler.tryHandle(el, e)).toBe(true);
    });

    it('returns true for boundary element with data-boundary-edge', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      const e = pointerEvent('pointerdown', { clientX: 100 });

      expect(handler.tryHandle(el, e)).toBe(true);
    });

    it('marks a pressed boundary .pressed, adds .dragging past the threshold, and clears both on release', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'right');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      expect([...el.classList]).toEqual(['clip-boundary', 'pressed']);
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 101 }));
      expect(el.classList.contains('dragging')).toBe(false);
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 130 }));
      expect(el.classList.contains('dragging')).toBe(true);
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 130 }));
      expect([...el.classList]).toEqual(['clip-boundary']);
    });

    it('clears .pressed when a press ends without a drag', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 100 }));
      expect([...el.classList]).toEqual(['clip-boundary']);
    });

    it('returns false for non-clip elements', () => {
      const el = document.createElement('div');
      el.classList.add('timeline');
      const e = pointerEvent('pointerdown', { clientX: 100 });

      expect(handler.tryHandle(el, e)).toBe(false);
    });

    it('returns false for clip-header without data-interactive', () => {
      const el = document.createElement('div');
      el.classList.add('clip-header');
      el.dataset.clipId = 'clip-1';
      el.dataset.trackId = 'track-1';
      // No data-interactive attribute
      const e = pointerEvent('pointerdown', { clientX: 100 });

      expect(handler.tryHandle(el, e)).toBe(false);
    });

    it('returns true when target is a child of clip-header (e.g. span)', () => {
      const header = makeClipEl('clip-1', 'track-1');
      const span = document.createElement('span');
      span.textContent = 'vocals.wav';
      header.appendChild(span);
      // Append to DOM so closest() can walk the tree
      document.body.appendChild(header);

      const e = pointerEvent('pointerdown', { clientX: 100 });
      expect(handler.tryHandle(span, e)).toBe(true);

      document.body.removeChild(header);
    });

    it('returns true when target is a child of clip-boundary', () => {
      const boundary = makeBoundaryEl('clip-1', 'track-1', 'right');
      const inner = document.createElement('div');
      boundary.appendChild(inner);
      document.body.appendChild(boundary);

      const e = pointerEvent('pointerdown', { clientX: 100 });
      expect(handler.tryHandle(inner, e)).toBe(true);

      document.body.removeChild(boundary);
    });

    it('consumes the event (returns true) for boundary on a MIDI clip — prevents fallthrough to timeline seek', () => {
      // Host reports the clip as MIDI
      const midiHost = createMockHost(engine, {
        _isMidiClip: vi.fn().mockImplementation((cId: string) => cId === 'clip-midi'),
      });
      const midiHandler = new ClipPointerHandler(midiHost);

      const el = makeBoundaryEl('clip-midi', 'track-midi', 'left');
      const e = pointerEvent('pointerdown', { clientX: 100 });

      // Event is consumed (true) so it does not fall through to the timeline seek handler.
      // No trim drag starts.
      expect(midiHandler.tryHandle(el, e)).toBe(true);
      expect(engine.trimClip).not.toHaveBeenCalled();
    });

    it('does not start trim drag for MIDI clip — isActive remains false', () => {
      const midiHost = createMockHost(engine, {
        _isMidiClip: vi.fn().mockReturnValue(true),
      });
      const midiHandler = new ClipPointerHandler(midiHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'right');
      midiHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));

      expect(midiHandler.isActive).toBe(false);
    });

    it('still allows move drag on MIDI clips — only trim is guarded', () => {
      const midiHost = createMockHost(engine, {
        _isMidiClip: vi.fn().mockReturnValue(true),
      });
      const midiHandler = new ClipPointerHandler(midiHost);

      const el = makeClipEl('clip-1', 'track-1');
      const e = pointerEvent('pointerdown', { clientX: 100 });

      // Move (clip header) should still work for MIDI clips
      expect(midiHandler.tryHandle(el, e)).toBe(true);
      expect(midiHandler.isActive).toBe(true);
    });
  });

  describe('isActive', () => {
    it('returns false before any interaction', () => {
      expect(handler.isActive).toBe(false);
    });

    it('returns true after tryHandle succeeds', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));

      expect(handler.isActive).toBe(true);
    });
  });

  describe('a drop the engine refuses (#1224)', () => {
    // The track is the same object after the throw: nothing changed, so the
    // throw is a refusal, not the playout adapter's (that one is reported
    // with daw-error and the drop's event: daw-editor-adapter-errors.test.ts).
    it('a refused move is thrown, with no daw-clip-move', () => {
      const refusal = new Error('refused');
      (engine.moveClip as ReturnType<typeof vi.fn>).mockImplementation(() => {
        throw refusal;
      });
      handler.tryHandle(
        makeClipEl('clip-1', 'track-1'),
        pointerEvent('pointerdown', { clientX: 100 })
      );
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));

      expect(() => handler.onPointerUp(pointerEvent('pointerup', { clientX: 150 }))).toThrow(
        refusal
      );

      expect(host.events.find((e) => e.type === 'daw-clip-move')).toBeUndefined();
    });

    it('a refused trim is thrown, with no daw-clip-trim', () => {
      const refusal = new Error('refused');
      (engine.trimClip as ReturnType<typeof vi.fn>).mockImplementation(() => {
        throw refusal;
      });
      handler.tryHandle(
        makeBoundaryEl('clip-1', 'track-1', 'right'),
        pointerEvent('pointerdown', { clientX: 100 })
      );
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 90 }));

      expect(() => handler.onPointerUp(pointerEvent('pointerup', { clientX: 90 }))).toThrow(
        refusal
      );

      expect(host.events.find((e) => e.type === 'daw-clip-trim')).toBeUndefined();
    });
  });

  describe('move drag', () => {
    it('calls engine.moveClip once, on pointerup, with the delta (px * samplesPerPixel) (#848)', () => {
      const el = makeClipEl('clip-1', 'track-1');
      // Start at px=100
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));

      // Move 50px — over threshold
      // samplesPerPixel=1024 at 48000 Hz, so the delta is 50 * 1024 samples, in seconds
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      expect(engine.moveClip).not.toHaveBeenCalled();
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 150 }));

      expect(engine.moveClip).toHaveBeenCalledTimes(1);
      expect(engine.moveClip).toHaveBeenCalledWith('clip-1', (50 * 1024) / 48000);
    });

    it('does not call engine when movement is within threshold (<=3px)', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));

      // Move only 3px — at threshold (not over)
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 103 }));

      expect(engine.moveClip).not.toHaveBeenCalled();
    });

    it('does not call engine when movement is under threshold (<3px)', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));

      // Move only 2px
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 102 }));

      expect(engine.moveClip).not.toHaveBeenCalled();
    });

    it('dispatches daw-clip-move event on pointerup after drag', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 150 }));

      const moveEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-clip-move'
      ) as CustomEvent;
      expect(moveEvent).toBeDefined();
      expect(moveEvent.detail.trackId).toBe('track-1');
      expect(moveEvent.detail.clipId).toBe('clip-1');
      expect(moveEvent.detail.delta).toBe((50 * 1024) / 48000);
    });

    it('several moves are one moveClip with the total delta (#848)', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 180 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 180 }));
      expect(engine.moveClip).toHaveBeenCalledTimes(1);
      expect(engine.moveClip).toHaveBeenCalledWith('clip-1', (80 * 1024) / 48000);
    });

    it('the delta is constrained by a neighbour, as moveClip will be (#848)', () => {
      vi.mocked(engine.getState).mockReturnValue({
        tracks: [
          {
            id: 'track-1',
            clips: [
              {
                id: 'clip-1',
                start: 0,
                duration: 1,
                offset: 0,
                sourceDuration: 2,
                gain: 1,
              },
              {
                id: 'clip-2',
                start: 1.25,
                duration: 1,
                offset: 0,
                sourceDuration: 2,
                gain: 1,
              },
            ],
          },
        ],
      });
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 150 }));
      expect(engine.moveClip).toHaveBeenCalledWith('clip-1', 12000 / 48000);
    });

    it('dispatches daw-clip-move with the cumulative delta in seconds', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));

      // Two moves: 50px + 30px = 80px total
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 180 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 180 }));

      const moveEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-clip-move'
      ) as CustomEvent;
      expect(moveEvent).toBeDefined();
      expect(moveEvent.detail.delta).toBe((80 * 1024) / 48000);
    });

    it('does not dispatch daw-clip-move when no drag occurred', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      // Up without any movement
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 100 }));

      const moveEvent = host.events.find((e) => (e as CustomEvent).type === 'daw-clip-move');
      expect(moveEvent).toBeUndefined();
    });

    it('resets isActive after pointerup', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 150 }));

      expect(handler.isActive).toBe(false);
    });
  });

  describe('trim left', () => {
    it('does not call engine.trimClip during drag (only on pointerup)', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));

      // Move 20px right — over threshold
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 120 }));

      // Engine should NOT be called during drag — trim uses cumulative delta at end
      expect(engine.trimClip).not.toHaveBeenCalled();
    });

    it('calls engine.trimClip with cumulative delta on pointerup', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 120 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 120 }));

      expect(engine.trimClip).toHaveBeenCalledWith('clip-1', 'left', (20 * 1024) / 48000);
    });

    it('dispatches daw-clip-trim event with boundary=left on pointerup', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 120 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 120 }));

      const trimEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-clip-trim'
      ) as CustomEvent;
      expect(trimEvent).toBeDefined();
      expect(trimEvent.detail.trackId).toBe('track-1');
      expect(trimEvent.detail.clipId).toBe('clip-1');
      expect(trimEvent.detail.boundary).toBe('left');
      expect(trimEvent.detail.delta).toBe((20 * 1024) / 48000);
    });
  });

  describe('trim right', () => {
    it('does not call engine.trimClip during drag', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'right');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));

      // Move 30px left — over threshold
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 170 }));

      expect(engine.trimClip).not.toHaveBeenCalled();
    });

    it('calls engine.trimClip with cumulative delta on pointerup', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'right');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 170 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 170 }));

      expect(engine.trimClip).toHaveBeenCalledWith('clip-1', 'right', (-30 * 1024) / 48000);
    });

    it('dispatches daw-clip-trim event with boundary=right on pointerup', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'right');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 170 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 170 }));

      const trimEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-clip-trim'
      ) as CustomEvent;
      expect(trimEvent).toBeDefined();
      expect(trimEvent.detail.boundary).toBe('right');
      expect(trimEvent.detail.delta).toBe((-30 * 1024) / 48000);
    });
  });

  describe('zero-delta guard', () => {
    it('does not dispatch daw-clip-move when cumulative delta is zero', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      // Move 4px right then 4px back — over threshold but net zero
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 104 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 100 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 100 }));

      const moveEvent = host.events.find((e) => (e as CustomEvent).type === 'daw-clip-move');
      expect(moveEvent).toBeUndefined();
    });

    it('does not dispatch daw-clip-trim when cumulative delta is zero', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'right');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      // Move 4px right then 4px back — over threshold but net zero
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 204 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 200 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 200 }));

      const trimEvent = host.events.find((e) => (e as CustomEvent).type === 'daw-clip-trim');
      expect(trimEvent).toBeUndefined();
    });
  });

  describe('trim visual feedback', () => {
    function makeClipContainer(clipId: string): HTMLElement {
      const container = document.createElement('div');
      container.classList.add('clip-container');
      container.dataset.clipId = clipId;
      container.style.left = '200px';
      container.style.width = '400px';
      // Add a waveform child
      const waveform = document.createElement('daw-waveform');
      waveform.style.left = '0px';
      container.appendChild(waveform);
      return container;
    }

    it('updates container left and width during left trim drag', () => {
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      shadow.appendChild(container);

      const localHost = createMockHost(engine, { shadowRoot: shadow });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      // Drag 20px right
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 220 }));

      expect(container.style.left).toBe('220px');
      expect(container.style.width).toBe('380px');
    });

    it('keeps waveform at left:0 when peaks are re-extracted during left trim', () => {
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      shadow.appendChild(container);

      const segments = [{ start: 0, end: 5, pixelStart: 0, pixelEnd: 10 }];
      const mockPeaks = {
        data: [new Int16Array(10)],
        length: 10,
        lineSamplesPerPixel: 0.5,
        segments,
      };
      const localHost = createMockHost(engine, {
        shadowRoot: shadow,
        _reextractClipPeaks: vi.fn().mockReturnValue(mockPeaks),
      });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 220 }));

      // With re-extracted peaks, waveform stays at left:0 (peaks cover full bounds)
      const waveform = container.querySelector('daw-waveform') as HTMLElement;
      expect(waveform.style.left).toBe('0px');
      expect(waveform).toMatchObject({ length: 10, lineSamplesPerPixel: 0.5, segments });
    });

    it('falls back to shifting waveform when peaks not available during left trim', () => {
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      shadow.appendChild(container);

      const localHost = createMockHost(engine, {
        shadowRoot: shadow,
        _reextractClipPeaks: vi.fn().mockReturnValue(null),
      });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 220 }));

      // Without peaks, waveform shifts left for visual stability
      const waveform = container.querySelector('daw-waveform') as HTMLElement;
      expect(waveform.style.left).toBe('-20px');
    });

    it('calls _reextractClipPeaks with correct offset/duration during right trim', () => {
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      shadow.appendChild(container);

      const _reextractClipPeaks = vi.fn().mockReturnValue(null);
      const localHost = createMockHost(engine, { shadowRoot: shadow, _reextractClipPeaks });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'right');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 600 }));
      // Drag 30px right (extend) — 30 * 1024 spp = 30720 samples
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 630 }));

      // Original offset=0, duration=48000 (from mock engine), delta=+30720
      // Right trim: offset unchanged, duration = 48000 + 30720 = 78720
      expect(_reextractClipPeaks).toHaveBeenCalledWith('clip-1', {
        start: 0,
        offset: expect.closeTo(0, 9),
        duration: expect.closeTo(78720 / 48000, 9),
      });
    });

    it('calls _reextractClipPeaks with correct offset/duration during left trim', () => {
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      shadow.appendChild(container);

      const _reextractClipPeaks = vi.fn().mockReturnValue(null);
      const localHost = createMockHost(engine, { shadowRoot: shadow, _reextractClipPeaks });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      // Drag 20px right (shrink from left) — 20 * 1024 spp = 20480 samples
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 220 }));

      // Original offset=0, duration=48000, delta=+20480
      // Left trim: offset = 0 + 20480 = 20480, duration = 48000 - 20480 = 27520,
      // and the start moves with the edge (the end in the source is counted
      // from the start, the offset and the duration: #1064)
      expect(_reextractClipPeaks).toHaveBeenCalledWith('clip-1', {
        start: expect.closeTo(20480 / 48000, 9),
        offset: expect.closeTo(20480 / 48000, 9),
        duration: expect.closeTo(27520 / 48000, 9),
      });
    });

    it('sets peaks and length on waveform elements during trim', () => {
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      shadow.appendChild(container);

      const mockPeaksData = new Int16Array([1, 2, 3, 4, 5]);
      const mockPeaks = { data: [mockPeaksData], length: 42 };
      const localHost = createMockHost(engine, {
        shadowRoot: shadow,
        _reextractClipPeaks: vi.fn().mockReturnValue(mockPeaks),
      });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'right');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 600 }));
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 630 }));

      const waveform = container.querySelector('daw-waveform') as HTMLElement & {
        peaks: unknown;
        length: number;
      };
      expect(waveform.peaks).toBe(mockPeaksData);
      expect(waveform.length).toBe(42);
    });

    it('uses constrainTrimDelta to clamp visual feedback during left trim', () => {
      // Engine constrains delta to -200*1024 (timeline boundary)
      const constrainedEngine = {
        ...createMockEngine(),
        constrainTrimDelta: vi.fn().mockReturnValue((-200 * 1024) / 48000),
      };
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      // Container starts at left:200px
      shadow.appendChild(container);

      const localHost = createMockHost(constrainedEngine, { shadowRoot: shadow });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      // Drag 300px LEFT — raw delta = -300*1024, but engine constrains to -200*1024
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: -100 }));

      // Container should use constrained delta: left:0, width:600
      expect(container.style.left).toBe('0px');
      expect(container.style.width).toBe('600px');
    });

    it('uses constrainTrimDelta to prevent overlap with neighbor clips', () => {
      // Engine constrains right trim delta to 5000 samples (neighbor collision)
      const constrainedEngine = {
        ...createMockEngine(),
        constrainTrimDelta: vi.fn().mockReturnValue(5000 / 48000),
      };
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      shadow.appendChild(container);

      const localHost = createMockHost(constrainedEngine, { shadowRoot: shadow });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'right');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 600 }));
      // Drag 50px RIGHT — raw delta = 50*1024 = 51200, but engine constrains to 5000
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 650 }));

      // Width should use constrained delta: 400 + round(5000/1024) = 400 + 5 = 405px
      const constrainedPx = Math.round(5000 / 1024);
      expect(container.style.width).toBe(400 + constrainedPx + 'px');
    });

    it('passes constrained delta to engine on pointerup', () => {
      // Engine constrains to -10000
      const constrainedEngine = {
        ...createMockEngine(),
        constrainTrimDelta: vi.fn().mockReturnValue(-10000 / 48000),
      };
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      shadow.appendChild(container);

      const localHost = createMockHost(constrainedEngine, { shadowRoot: shadow });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 100 }));
      localHandler.onPointerUp(pointerEvent('pointerup', { clientX: 100 }));

      // Engine.trimClip should receive the constrained delta
      expect(constrainedEngine.trimClip).toHaveBeenCalledWith('clip-1', 'left', -10000 / 48000);
    });

    it('updates container width during right trim drag', () => {
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      shadow.appendChild(container);

      const localHost = createMockHost(engine, { shadowRoot: shadow });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'right');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 600 }));
      // Drag 30px right (extend)
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 630 }));

      expect(container.style.left).toBe('200px'); // unchanged
      expect(container.style.width).toBe('430px');
    });

    it.each([
      ['inward', 20, '-20px'],
      ['outward', -20, '20px'],
    ])('a spectrogram stays in place while the left edge moves %s', (_way, px, shifted) => {
      const shadow = document.createElement('div').attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      const spectrogram = document.createElement('daw-spectrogram');
      spectrogram.style.left = '0px';
      container.appendChild(spectrogram);
      shadow.appendChild(container);
      // The peaks are cut again, so the waveform is not shifted.
      const localHandler = new ClipPointerHandler(
        createMockHost(engine, {
          shadowRoot: shadow,
          _reextractClipPeaks: vi.fn().mockReturnValue({ data: [], length: 380 }),
        })
      );
      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 200 + px }));
      expect(container.style.left).toBe(200 + px + 'px');
      expect(spectrogram.style.left).toBe(shifted);

      localHandler.onPointerCancel(pointerEvent('pointercancel', { clientX: 200 + px }));
      expect(container.style.left).toBe('200px');
      expect(spectrogram.style.left).toBe('0px');
    });

    it('restores original CSS on pointerup', () => {
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = makeClipContainer('clip-1');
      shadow.appendChild(container);

      const localHost = createMockHost(engine, { shadowRoot: shadow });
      const localHandler = new ClipPointerHandler(localHost);

      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      localHandler.tryHandle(el, pointerEvent('pointerdown', { clientX: 200 }));
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 220 }));

      // During drag: modified
      expect(container.style.left).toBe('220px');

      localHandler.onPointerUp(pointerEvent('pointerup', { clientX: 220 }));

      // After drop: restored (engine will re-render with correct values)
      expect(container.style.left).toBe('200px');
      expect(container.style.width).toBe('400px');
      const waveform = container.querySelector('daw-waveform') as HTMLElement;
      expect(waveform.style.left).toBe('0px');
    });
  });

  describe('event properties', () => {
    it('daw-clip-move event has bubbles=true and composed=true', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 150 }));

      const moveEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-clip-move'
      ) as CustomEvent;
      expect(moveEvent.bubbles).toBe(true);
      expect(moveEvent.composed).toBe(true);
    });

    it('daw-clip-trim event has bubbles=true and composed=true', () => {
      const el = makeBoundaryEl('clip-1', 'track-1', 'left');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 120 }));
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 120 }));

      const trimEvent = host.events.find(
        (e) => (e as CustomEvent).type === 'daw-clip-trim'
      ) as CustomEvent;
      expect(trimEvent.bubbles).toBe(true);
      expect(trimEvent.composed).toBe(true);
    });
  });

  describe('no arrangement change during a drag (#848)', () => {
    it('a move and a trim drag call nothing on the engine until release', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 190 }));
      expect(engine.moveClip).not.toHaveBeenCalled();
      expect(engine.trimClip).not.toHaveBeenCalled();
      handler.onPointerCancel(pointerEvent('pointercancel', { clientX: 190 }));
      handler.tryHandle(
        makeBoundaryEl('clip-1', 'track-1', 'right'),
        pointerEvent('pointerdown', { clientX: 100 })
      );
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      expect(engine.trimClip).not.toHaveBeenCalled();
    });

    it('a move that starts on a clip the engine no longer has drops the press', () => {
      vi.mocked(engine.getState).mockReturnValue({ tracks: [] });
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      expect(handler.isActive).toBe(false);
      handler.onPointerUp(pointerEvent('pointerup', { clientX: 150 }));
      expect(engine.moveClip).not.toHaveBeenCalled();
    });

    it('takes the clip bounds when the drag starts (an undo during the press moved them)', () => {
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = document.createElement('div');
      container.classList.add('clip-container');
      container.dataset.clipId = 'clip-1';
      container.style.left = '200px';
      container.style.width = '400px';
      shadow.appendChild(container);
      const reextract = vi.fn().mockReturnValue(null);
      const localHandler = new ClipPointerHandler(
        createMockHost(engine, { shadowRoot: shadow, _reextractClipPeaks: reextract })
      );
      localHandler.tryHandle(
        makeBoundaryEl('clip-1', 'track-1', 'right'),
        pointerEvent('pointerdown', { clientX: 100 })
      );
      vi.mocked(engine.getClipBounds).mockReturnValue({
        offset: 0,
        duration: 2,
        start: 0,
        sourceDuration: 4,
      });
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      expect(reextract).toHaveBeenCalledWith('clip-1', {
        start: 0,
        offset: expect.closeTo(0, 9),
        duration: expect.closeTo((96000 + 50 * 1024) / 48000, 9),
      });
    });
  });

  // pointercancel fires INSTEAD of pointerup on touch interruption / pen
  // leaving range / OS gestures — the drag must be reverted, not left open.
  describe('pointer cancel', () => {
    it('move cancel calls nothing on the engine, resets the drag, and dispatches no daw-clip-move', () => {
      const el = makeClipEl('clip-1', 'track-1');
      handler.tryHandle(el, pointerEvent('pointerdown', { clientX: 100 }));
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));

      handler.onPointerCancel(pointerEvent('pointercancel', { clientX: 150 }));

      expect(engine.moveClip).not.toHaveBeenCalled();
      expect(handler.isActive).toBe(false);
      expect(host.events.find((e) => e.type === 'daw-clip-move')).toBeUndefined();

      // A hover-move after the cancel must not keep dragging the clip
      vi.mocked(engine.moveClip).mockClear();
      handler.onPointerMove(pointerEvent('pointermove', { clientX: 300 }));
      expect(engine.moveClip).not.toHaveBeenCalled();
    });

    it('trim cancel restores the container preview CSS and applies no trim', () => {
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = document.createElement('div');
      container.classList.add('clip-container');
      container.dataset.clipId = 'clip-1';
      container.style.left = '200px';
      container.style.width = '400px';
      shadow.appendChild(container);

      const localHost = createMockHost(engine, { shadowRoot: shadow });
      const localHandler = new ClipPointerHandler(localHost);
      const boundary = makeBoundaryEl('clip-1', 'track-1', 'right');
      localHandler.tryHandle(boundary, pointerEvent('pointerdown', { clientX: 100 }));
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      expect(container.style.width).toBe('450px'); // preview applied

      localHandler.onPointerCancel(pointerEvent('pointercancel', { clientX: 150 }));

      expect(container.style.left).toBe('200px');
      expect(container.style.width).toBe('400px');
      expect(engine.trimClip).not.toHaveBeenCalled();
      expect(localHandler.isActive).toBe(false);
    });

    it('trim cancel restores the original waveform peaks, not just the container CSS', () => {
      // During a trim drag, peaks are written imperatively onto the
      // <daw-waveform> elements (bypassing Lit); a cancel makes no engine
      // mutation, so no statechange re-render will repair them — the restore
      // must re-extract at the ORIGINAL bounds.
      const shadowHost = document.createElement('div');
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const container = document.createElement('div');
      container.classList.add('clip-container');
      container.dataset.clipId = 'clip-1';
      container.style.left = '200px';
      container.style.width = '400px';
      const waveform = document.createElement('daw-waveform');
      container.appendChild(waveform);
      shadow.appendChild(container);

      const slice = { data: [new Int16Array(10)], length: 10 };
      const reextract = vi.fn().mockReturnValue(slice);
      const localHost = createMockHost(engine, {
        shadowRoot: shadow,
        _reextractClipPeaks: reextract,
      });
      const localHandler = new ClipPointerHandler(localHost);
      const boundary = makeBoundaryEl('clip-1', 'track-1', 'right');
      localHandler.tryHandle(boundary, pointerEvent('pointerdown', { clientX: 100 }));
      localHandler.onPointerMove(pointerEvent('pointermove', { clientX: 150 }));
      // Drag preview re-extracted at the NEW duration (48000 + 50*1024)
      expect(reextract).toHaveBeenCalledWith('clip-1', {
        start: 0,
        offset: expect.closeTo(0, 9),
        duration: expect.closeTo((48000 + 50 * 1024) / 48000, 9),
      });

      reextract.mockClear();
      localHandler.onPointerCancel(pointerEvent('pointercancel', { clientX: 150 }));

      // Restore re-extracts at the original bounds from the mock getClipBounds
      expect(reextract).toHaveBeenCalledWith('clip-1', {
        start: 0,
        offset: expect.closeTo(0, 9),
        duration: expect.closeTo(1, 9),
      });
    });

    it('cancel with no active drag is a no-op', () => {
      handler.onPointerCancel(pointerEvent('pointercancel', { clientX: 100 }));
      expect(handler.isActive).toBe(false);
      expect(engine.moveClip).not.toHaveBeenCalled();
      expect(engine.trimClip).not.toHaveBeenCalled();
    });
  });
});

describe('ClipPointerHandler.isDragging (#848)', () => {
  it('isDragging is false after pointerdown and true once the pointer moves past the threshold', () => {
    const handler = new ClipPointerHandler(createMockHost(createMockEngine()));
    handler.tryHandle(
      makeClipEl('clip-1', 'track-1'),
      pointerEvent('pointerdown', { clientX: 100 })
    );
    expect(handler.isActive).toBe(true);
    expect(handler.isDragging).toBe(false);
    handler.onPointerMove(pointerEvent('pointermove', { clientX: 102 }));
    expect(handler.isDragging).toBe(false);
    handler.onPointerMove(pointerEvent('pointermove', { clientX: 104 }));
    expect(handler.isDragging).toBe(true);
    handler.onPointerUp(pointerEvent('pointerup', { clientX: 104 }));
    expect(handler.isDragging).toBe(false);
  });
});

describe('a clip drag selects its track (#1257)', () => {
  it.each([
    ['a move', () => makeClipEl('clip-1', 'track-1')],
    ['a trim', () => makeBoundaryEl('clip-1', 'track-1', 'right')],
  ])('%s: once it starts, not at the press, and also when it is cancelled', (_name, target) => {
    const host = createMockHost(createMockEngine());
    const handler = new ClipPointerHandler(host);
    handler.tryHandle(target(), pointerEvent('pointerdown', { clientX: 100 }));
    handler.onPointerMove(pointerEvent('pointermove', { clientX: 103 }));
    expect(host.selectedTrackId).toBeNull();
    handler.onPointerMove(pointerEvent('pointermove', { clientX: 104 }));
    expect(host.selectedTrackId).toBe('track-1');
    handler.onPointerCancel(pointerEvent('pointercancel'));
    expect(host.selectedTrackId).toBe('track-1');
  });

  it('a listener of the selection that cancels the drag ends it there', () => {
    const engine = createMockEngine();
    const host = createMockHost(engine);
    const handler = new ClipPointerHandler(host);
    Object.defineProperty(host, 'selectedTrackId', {
      set: () => {
        handler.onPointerCancel(pointerEvent('pointercancel'));
      },
    });
    handler.tryHandle(
      makeClipEl('clip-1', 'track-1'),
      pointerEvent('pointerdown', { clientX: 100 })
    );
    handler.onPointerMove(pointerEvent('pointermove', { clientX: 120 }));
    expect(handler.isActive).toBe(false);
    handler.onPointerUp(pointerEvent('pointerup', { clientX: 120 }));
    expect(engine.moveClip).not.toHaveBeenCalled();
  });
});

describe('a drag next to a clip still loading (#859)', () => {
  const loaded = {
    id: 'clip-1',
    start: 0,
    duration: 1,
    offset: 0,
    sourceDuration: 2,
    gain: 1,
  };

  /** A host whose arrangement holds `clips` on track-1 and can announce a change. */
  function setup(clips: ArrangementTrack['clips']) {
    let current: readonly MockTrack[] = [{ id: 'track-1', clips }];
    const listeners = new Set<() => void>();
    const engine = createMockEngine();
    const host = createMockHost(engine, {
      arrangement: {
        getTracks: () => current as readonly ArrangementTrack[],
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      } as unknown as ClipPointerHost['arrangement'],
    });
    const change = (next: ArrangementTrack['clips']) => {
      current = [{ id: 'track-1', clips: next }];
      for (const listener of [...listeners]) listener();
    };
    return { engine, handler: new ClipPointerHandler(host), change, listeners };
  }

  it('a move stops at a loading clip of known length', () => {
    // Loading at 1.5 s: clip-1 (0 to 1 s) moves 0.5 s at most.
    const { engine, handler } = setup([
      loaded,
      { id: 'L', src: 'l.opus', start: 1.5, duration: 1 },
    ]);
    handler.tryHandle(
      makeClipEl('clip-1', 'track-1'),
      pointerEvent('pointerdown', { clientX: 100 })
    );
    handler.onPointerMove(pointerEvent('pointermove', { clientX: 200 }));
    handler.onPointerUp(pointerEvent('pointerup', { clientX: 200 }));
    expect(engine.moveClip).toHaveBeenCalledWith('clip-1', 24000 / 48000);
  });

  it('audio arriving during a move is drawn at once; the release commits it', () => {
    // A clip of unknown length at 1.2 s, LEFT of clip-1 (moved to 2 s here).
    const clip = { ...loaded, start: 2 };
    const unknown = { id: 'U', src: 'u.opus', start: 1.2 };
    const { engine, handler, change, listeners } = setup([unknown, clip]);
    handler.tryHandle(
      makeClipEl('clip-1', 'track-1'),
      pointerEvent('pointerdown', { clientX: 100 })
    );
    handler.onPointerMove(pointerEvent('pointermove', { clientX: 0 }));
    // U holds its start: clip-1 may go to 1.2 s + 1 sample.
    // The audio arrives: U is 1.2 s to 1.7 s, and no pointer move follows.
    const arrived: AudioClipLike = {
      id: 'U',
      start: 1.2,
      duration: 0.5,
      offset: 0,
      sourceDuration: 0.5,
      gain: 1,
    };
    change([arrived, clip]);
    handler.onPointerUp(pointerEvent('pointerup', { clientX: 0 }));
    // clip-1 stops at U's end, 1.7 s (81600), not at 1.2 s + 1 sample.
    expect(engine.moveClip).toHaveBeenCalledWith('clip-1', (81600 - 96000) / 48000);
    expect(listeners.size).toBe(0);
  });
});

type AudioClipLike = Extract<ArrangementTrack['clips'][number], { sourceDuration: number }>;

describe('snap-to on clip moves and trims (#1139)', () => {
  // The clip starts at 0 and ends at 1 s; a pixel is 1024 samples at 48000 Hz.
  function drag(
    overrides: Partial<ClipPointerHost>,
    target: HTMLElement,
    fromPx: number,
    toPx: number
  ) {
    const engine = createMockEngine();
    const handler = new ClipPointerHandler(createMockHost(engine, overrides));
    handler.tryHandle(target, pointerEvent('pointerdown', { clientX: fromPx }));
    handler.onPointerMove(pointerEvent('pointermove', { clientX: toPx }));
    handler.onPointerUp(pointerEvent('pointerup', { clientX: toPx }));
    return engine;
  }
  const lastDelta = (fn: unknown) => {
    const calls = vi.mocked(fn as (...args: unknown[]) => unknown).mock.calls;
    return calls[calls.length - 1][calls[calls.length - 1].length - 1] as number;
  };

  it('a time unit snaps the start in time mode (50 px is 1.0667 s, to 1.07 s)', () => {
    const engine = drag({ snapTo: 'centisecond' }, makeClipEl('clip-1', 'track-1'), 100, 150);
    expect(lastDelta(engine.moveClip)).toBeCloseTo(1.07, 9);
  });

  it('a musical value snaps the start in time mode, through the tempo', () => {
    const engine = drag({ snapTo: 'beat' }, makeClipEl('clip-1', 'track-1'), 100, 150);
    expect(lastDelta(engine.moveClip)).toBeCloseTo(1, 9);
  });

  it('a time unit snaps in beats mode in seconds', () => {
    // 50 px of 24 ticks is 1200 ticks, 0.625 s at 120 bpm: to 0.6 s.
    const engine = drag(
      { scaleMode: 'beats', snapTo: 'decisecond' },
      makeClipEl('clip-1', 'track-1'),
      100,
      150
    );
    expect(lastDelta(engine.moveClip)).toBeCloseTo(0.6, 9);
  });

  it('a right trim snaps the end (1 s less 31 px is 0.3387 s, to 0.34 s)', () => {
    const engine = drag(
      { snapTo: 'centisecond' },
      makeBoundaryEl('clip-1', 'track-1', 'right'),
      200,
      169
    );
    expect(lastDelta(engine.trimClip)).toBeCloseTo(-0.66, 9);
  });

  it.each(['left', 'right'] as const)(
    'the %s edge off the grid stays there when the pointer is back at its press (#1264)',
    (edge) => {
      const engine = createMockEngine();
      const clip = { id: 'clip-1', start: 0.33, duration: 1, offset: 0, sourceDuration: 2 };
      vi.mocked(engine.getClipBounds).mockReturnValue({ ...clip });
      const handler = new ClipPointerHandler(createMockHost(engine, { snapTo: 'second' }));
      const at = (type: string, clientX: number) => pointerEvent(type, { clientX });
      handler.tryHandle(makeBoundaryEl('clip-1', 'track-1', edge), at('pointerdown', 100));
      handler.onHeld();
      // A drift up or down, then out and back.
      handler.onPointerMove(at('pointermove', 100));
      expect(vi.mocked(engine.constrainTrimDelta).mock.lastCall?.[2]).toBe(0);
      handler.onPointerMove(at('pointermove', 130));
      handler.onPointerMove(at('pointermove', 100));
      handler.onPointerUp(at('pointerup', 100));
      expect(engine.trimClip).not.toHaveBeenCalled();
    }
  );

  it('with no snap, a clip off the grid moves by the exact pixel delta in samples', () => {
    const engine = createMockEngine();
    const start = 1 / 3;
    const clip = { id: 'clip-1', start, duration: 1, offset: 0, sourceDuration: 2, gain: 1 };
    vi.mocked(engine.getState).mockReturnValue({ tracks: [{ id: 'track-1', clips: [clip] }] });
    vi.mocked(engine.getClipBounds).mockReturnValue({ ...clip });
    const handler = new ClipPointerHandler(createMockHost(engine));
    handler.tryHandle(
      makeClipEl('clip-1', 'track-1'),
      pointerEvent('pointerdown', { clientX: 100 })
    );
    handler.onPointerMove(pointerEvent('pointermove', { clientX: 137 }));
    handler.onPointerUp(pointerEvent('pointerup', { clientX: 137 }));
    expect(lastDelta(engine.moveClip)).toBe((37 * 1024) / 48000);
  });

  it('an unknown value moves by the exact pixel delta, as with no snap', () => {
    const engine = drag({ snapTo: 'nope' as never }, makeClipEl('clip-1', 'track-1'), 100, 150);
    expect(lastDelta(engine.moveClip)).toBe((50 * 1024) / 48000);
  });
});

// #1267: the trim preview keeps the fade drawings on their edges and gives
// them the widths of the trimmed clip: shortened while the clip is shorter
// than both fades, as the release draws them.
describe('the fade drawings during a trim preview', () => {
  /** 0.4 s fades on the 1 s clip: 18 px each at 1024 samples a pixel. */
  function setup() {
    const engine = createMockEngine();
    const clip = {
      id: 'clip-1',
      start: 0,
      duration: 1,
      offset: 0,
      sourceDuration: 2,
      gain: 1,
      fadeIn: { duration: 0.4 },
      fadeOut: { duration: 0.4 },
    };
    engine.getState.mockReturnValue({ tracks: [{ id: 'track-1', clips: [clip] }] });
    const shadow = document.createElement('div').attachShadow({ mode: 'open' });
    const host = createMockHost(engine, { shadowRoot: shadow });
    const container = document.createElement('div');
    container.classList.add('clip-container');
    container.dataset.clipId = 'clip-1';
    container.style.left = '200px';
    container.style.width = '46px';
    render(renderClipFades(host, clip, 0, 80), container);
    shadow.appendChild(container);
    const width = (side: 'in' | 'out') =>
      container.querySelector<SVGElement>(`svg.clip-fade[data-fade="${side}"]`)!.style.width;
    return { handler: new ClipPointerHandler(host), width };
  }

  it.each(['left', 'right'] as const)(
    'a %s trim shorter than both fades shortens both; the release puts them back',
    (edge) => {
      const { handler, width } = setup();
      expect([width('in'), width('out')]).toEqual(['18px', '18px']);
      handler.tryHandle(makeBoundaryEl('clip-1', 'track-1', edge), pointerEvent('pointerdown'));
      // 20 px off the clip: 0.573 s left, each fade 0.287 s, 13 px.
      const x = edge === 'left' ? 20 : -20;
      handler.onPointerMove(pointerEvent('pointermove', { clientX: x }));
      expect([width('in'), width('out')]).toEqual(['13px', '13px']);
      handler.onPointerUp(pointerEvent('pointerup', { clientX: x }));
      expect([width('in'), width('out')]).toEqual(['18px', '18px']);
    }
  );

  it('a trim that leaves room for both fades keeps their widths', () => {
    const { handler, width } = setup();
    handler.tryHandle(makeBoundaryEl('clip-1', 'track-1', 'right'), pointerEvent('pointerdown'));
    handler.onPointerMove(pointerEvent('pointermove', { clientX: -6 }));
    expect([width('in'), width('out')]).toEqual(['18px', '18px']);
  });

  it("a change to the clip's fades while the trim is held draws the new fades", () => {
    const engine = createMockEngine();
    const clip = {
      id: 'clip-1',
      start: 0,
      duration: 1,
      offset: 0,
      sourceDuration: 2,
      gain: 1,
      fadeIn: { duration: 0.4 },
      fadeOut: { duration: 0.4 } as { duration: number } | undefined,
    };
    engine.getState.mockReturnValue({ tracks: [{ id: 'track-1', clips: [clip] }] });
    const listeners: Array<() => void> = [];
    const shadow = document.createElement('div').attachShadow({ mode: 'open' });
    const host = createMockHost(engine, { shadowRoot: shadow });
    (host.arrangement as { subscribe: unknown }).subscribe = vi.fn((listener: () => void) => {
      listeners.push(listener);
      return () => {};
    });
    const container = document.createElement('div');
    container.classList.add('clip-container');
    container.dataset.clipId = 'clip-1';
    container.style.left = '200px';
    container.style.width = '46px';
    render(renderClipFades(host, clip, 0, 80), container);
    shadow.appendChild(container);
    const width = (side: 'in' | 'out') =>
      container.querySelector<SVGElement>(`svg.clip-fade[data-fade="${side}"]`)!;
    const handler = new ClipPointerHandler(host);
    handler.tryHandle(makeBoundaryEl('clip-1', 'track-1', 'right'), pointerEvent('pointerdown'));
    handler.onPointerMove(pointerEvent('pointermove', { clientX: -20 }));
    expect([width('in').style.width, width('out').style.width]).toEqual(['13px', '13px']);
    // An Undo or the app takes the fade-out off: the fade-in now fits whole
    engine.getState.mockReturnValue({
      tracks: [{ id: 'track-1', clips: [{ ...clip, fadeOut: undefined }] }],
    });
    expect(listeners).toHaveLength(1);
    listeners[0]();
    expect(width('in').style.width).toBe('18px');
    expect(width('out').style.display).toBe('none');
  });

  it('a left trim in beats mode measures the fades from the new start, where the tempo differs', () => {
    // 120 bpm for the first second (80 px a second at 24 ticks a pixel), 60
    // bpm after it (40 px a second).
    const toTicks = (s: number) => (s <= 1 ? s * 1920 : 1920 + (s - 1) * 960);
    const toSeconds = (t: number) => (t <= 1920 ? t / 1920 : 1 + (t - 1920) / 960);
    const engine = createMockEngine();
    const clip = {
      id: 'clip-1',
      start: 0,
      duration: 3,
      offset: 0,
      sourceDuration: 4,
      gain: 1,
      fadeIn: { duration: 1 },
      fadeOut: { duration: 0.5 },
    };
    engine.getState.mockReturnValue({ tracks: [{ id: 'track-1', clips: [clip] }] });
    vi.mocked(engine.getClipBounds).mockReturnValue({
      offset: 0,
      duration: 3,
      start: 0,
      sourceDuration: 4,
    });
    const shadow = document.createElement('div').attachShadow({ mode: 'open' });
    const host = createMockHost(engine, {
      shadowRoot: shadow,
      scaleMode: 'beats',
      _secondsToTicks: toTicks,
      _ticksToSeconds: toSeconds,
    });
    const container = document.createElement('div');
    container.classList.add('clip-container');
    container.dataset.clipId = 'clip-1';
    container.style.left = '0px';
    container.style.width = '160px';
    render(renderClipFades(host, clip, 0, 80), container);
    shadow.appendChild(container);
    const width = (side: 'in' | 'out') =>
      container.querySelector<SVGElement>(`svg.clip-fade[data-fade="${side}"]`)!.style.width;
    expect([width('in'), width('out')]).toEqual(['80px', '20px']);
    const handler = new ClipPointerHandler(host);
    handler.tryHandle(makeBoundaryEl('clip-1', 'track-1', 'left'), pointerEvent('pointerdown'));
    // 40 px in: the clip starts at 0.5 s, and its 1 s fade-in runs to 1.5 s,
    // half at 80 px a second and half at 40: 60 px
    handler.onPointerMove(pointerEvent('pointermove', { clientX: 40 }));
    expect([width('in'), width('out')]).toEqual(['60px', '20px']);
  });
});
