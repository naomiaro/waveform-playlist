// <daw-editor>'s timeline has no end (#851, as the React provider's):
// playback rolls past the end of the audio until an explicit stop or pause,
// and the timeline is drawn ahead of the playhead, a render per step of the
// endless end (core's `endlessTimelineEnd`), not per frame.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '../index';
import type { DawEditorElement } from '../elements/daw-editor';

function makeMockAdapter() {
  let position = 0;
  const adapter = {
    audioContext: {
      sampleRate: 48000,
      state: 'running',
      outputLatency: 0,
    } as unknown as AudioContext,
    ppqn: 960,
    init: vi.fn().mockResolvedValue(undefined),
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn((t: number) => {
      position = t;
    }),
    getCurrentTime: vi.fn(() => position),
    isPlaying: vi.fn().mockReturnValue(false),
    setMasterVolume: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    setLoop: vi.fn(),
    dispose: vi.fn(),
  };
  return { adapter, setPosition: (t: number) => (position = t) };
}

describe('daw-editor: no end of the timeline (#851)', () => {
  let editor: DawEditorElement;
  let setPosition: (t: number) => void;
  let rafCallbacks: FrameRequestCallback[];

  /** Run all currently queued animation frames (one "frame"). */
  const stepFrame = () => {
    const cbs = rafCallbacks;
    rafCallbacks = [];
    cbs.forEach((cb) => cb(performance.now()));
  };

  beforeEach(async () => {
    editor = document.createElement('daw-editor') as DawEditorElement;
    const mock = makeMockAdapter();
    setPosition = mock.setPosition;
    editor.adapter = mock.adapter as never;
    document.body.appendChild(editor);
    // One 2-second MIDI note → timeline duration 2s, no fetch/decode needed.
    await editor.addTrack({
      name: 'midi',
      midi: { notes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 4, velocity: 0.8 }] },
    });
    await editor.updateComplete;
    // Mock RAF only AFTER setup — connectedCallback paths defer via real RAF.
    rafCallbacks = [];
    let nextRafId = 1;
    const rafIds = new Map<number, FrameRequestCallback>();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafIds.set(id, cb);
      rafCallbacks.push(cb);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id: number) => {
      const cb = rafIds.get(id);
      if (cb) {
        rafIds.delete(id);
        const idx = rafCallbacks.indexOf(cb);
        if (idx !== -1) rafCallbacks.splice(idx, 1);
      }
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    editor.remove();
  });

  // A play with an end still stops there. With an adapter that does not
  // report its own end (no onPlaybackEnded, as this mock), the editor stops
  // it from inside its frame loop.
  it('a play with an end stops in the frame that passes it, and fires daw-stop', async () => {
    const stops: string[] = [];
    editor.addEventListener('daw-stop', () => stops.push('daw-stop'));
    await editor.play(0, 1.5);
    setPosition(1.0);
    stepFrame();
    expect(editor.isPlaying).toBe(true);
    setPosition(1.6);
    stepFrame();
    expect(editor.isPlaying).toBe(false);
    expect(stops).toHaveLength(1);
  });

  it('asks for no more frames after the in-frame stop of a play with an end', async () => {
    await editor.play(0, 1.5);
    setPosition(1.6);
    stepFrame();
    expect(editor.isPlaying).toBe(false);
    // The stopped loop must not have re-queued itself.
    expect(rafCallbacks).toHaveLength(0);
  });

  it('dispatches no daw-timeupdate after daw-stop in the frame that stops a play with an end', async () => {
    // The frame that passes the end calls this.stop() from inside the
    // playback loop's own getTime() callback (playback-animation-controller.ts).
    // stop() dispatches its own settle daw-timeupdate as part of daw-stop's
    // flush; the frame must not dispatch a second, stale one afterwards:
    // consumers (the annotation lane's and list's "playing" highlight) rely on
    // daw-stop being the last word for this flush.
    const events: string[] = [];
    editor.addEventListener('daw-stop', () => events.push('daw-stop'));
    editor.addEventListener('daw-timeupdate', () => events.push('daw-timeupdate'));
    await editor.play(0, 1.5);
    setPosition(1.0);
    stepFrame();
    events.length = 0;
    setPosition(1.6);
    stepFrame();
    expect(editor.isPlaying).toBe(false);
    const stopIndex = events.indexOf('daw-stop');
    expect(stopIndex).toBeGreaterThanOrEqual(0);
    expect(events.slice(stopIndex + 1)).not.toContain('daw-timeupdate');
  });

  it('rolls past the end of the audio until an explicit stop; daw-stop fires on the stop', async () => {
    const stops: string[] = [];
    editor.addEventListener('daw-stop', () => stops.push('daw-stop'));

    await editor.play();
    setPosition(2.1);
    stepFrame();
    setPosition(30);
    stepFrame();
    expect(editor.isPlaying).toBe(true);
    expect(stops).toHaveLength(0);
    // The loop keeps asking for frames.
    expect(rafCallbacks.length).toBeGreaterThan(0);

    editor.stop();
    expect(editor.isPlaying).toBe(false);
    expect(stops).toHaveLength(1);
  });

  it('asks for a render when the playhead crosses a step of the endless end, not on every frame', async () => {
    // 800 px visible at 1024 samples per pixel and 48000 Hz: one step is
    // 800 px, 17.0667 s. The end starts three widths out (2400 px), two past
    // the visible right edge, and moves when the playhead passes 1600 px.
    (editor as unknown as { _viewport: { containerWidth: number } })._viewport.containerWidth = 800;
    await editor.play();
    const widthOf = () => (editor as unknown as { _totalWidth: number })._totalWidth;
    expect(widthOf()).toBe(2400);
    const requestUpdate = vi.spyOn(editor, 'requestUpdate');
    const secondsAt = (px: number) => (px * 1024) / 48000;

    setPosition(secondsAt(500));
    stepFrame();
    setPosition(secondsAt(1500));
    stepFrame();
    // Still inside the first step past the visible right edge (800 px).
    expect(requestUpdate).not.toHaveBeenCalled();

    setPosition(secondsAt(1700));
    stepFrame();
    expect(requestUpdate).toHaveBeenCalledTimes(1);
    expect(widthOf()).toBe(3200);
    editor.stop();
  });

  it('runs past the resting playhead after a seek past the audio', async () => {
    (editor as unknown as { _viewport: { containerWidth: number } })._viewport.containerWidth = 800;
    const widthOf = () => (editor as unknown as { _totalWidth: number })._totalWidth;
    expect(widthOf()).toBe(2400);
    const requestUpdate = vi.spyOn(editor, 'requestUpdate');
    editor.seekTo(40); // 1875 px: floor 2, four widths
    expect(requestUpdate).toHaveBeenCalled();
    expect(widthOf()).toBe(3200);
  });
});
