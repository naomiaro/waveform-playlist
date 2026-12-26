// Recording live-preview clip chrome on <daw-editor>.
//
// During a take, the preview must render inside the same .clip-container +
// .clip-header markup as finalized clips (when `clip-headers` is set), so the
// take reads as a clip WHILE it's being captured — previously the header only
// appeared after finalization, and the preview waveforms sat clipHeaderHeight
// too high compared to where the finalized clip lands.
//
// The header label comes from RecordingOptions.clipName (also used as the
// finalized clip's name), falling back to "Recording…".
import { describe, it, expect, vi, afterEach } from 'vitest';
import { DEFAULT_CLIP_HEADER_HEIGHT, DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/core';
import '../index';
import type { DawEditorElement } from '../elements/daw-editor';

function makeMockAdapter() {
  return {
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
    seek: vi.fn(),
    getCurrentTime: vi.fn(() => 0),
    isPlaying: vi.fn().mockReturnValue(false),
    setMasterVolume: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    setLoop: vi.fn(),
    dispose: vi.fn(),
  };
}

/** Narrow view of the editor internals the tests poke at. */
interface EditorInternals {
  _recordingController: { getSession: (trackId: string) => unknown };
}

function fakeSession(trackId: string, overrides: Record<string, unknown> = {}) {
  const { latencySamples = 0, captureSampleRate = 48000 } = overrides as Record<string, number>;
  return {
    trackId,
    totalSamples: 48000, // 1s → 46 px at 1024 spp
    latency: (latencySamples && latencySamples + 0.5) / captureSampleRate,
    latencySamples: 0,
    captureSampleRate: 48000,
    startSample: 0,
    channelCount: 1,
    peaks: [new Int16Array(200)],
    bits: 16,
    ...overrides,
  };
}

describe('daw-editor recording live-preview clip chrome', () => {
  let editor: DawEditorElement;
  let trackId: string;

  async function setup(withHeaders: boolean) {
    editor = document.createElement('daw-editor') as DawEditorElement;
    if (withHeaders) editor.setAttribute('clip-headers', '');
    editor.adapter = makeMockAdapter() as never;
    document.body.appendChild(editor);
    await editor.addTrack({ name: 'Take 1' });
    await editor.updateComplete;
    trackId = editor.tracks[0].trackId;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    editor.remove();
  });

  function stubSession(session: unknown) {
    const internals = editor as unknown as EditorInternals;
    internals._recordingController.getSession = (id: string) =>
      id === trackId ? session : undefined;
  }

  it('renders the preview inside a clip container with a header while recording', async () => {
    await setup(true);
    stubSession(fakeSession(trackId));
    editor.requestUpdate();
    await editor.updateComplete;

    const container = editor.shadowRoot!.querySelector('.clip-container.recording-preview');
    expect(container).not.toBeNull();
    const header = container!.querySelector('.clip-header');
    expect(header).not.toBeNull();
    expect(header!.textContent).toContain('Recording…');

    expect((header as HTMLElement).style.height).toBe(`${DEFAULT_CLIP_HEADER_HEIGHT}px`);
    // Waveforms sit below the header — same vertical offset the finalized
    // clip will have (clipHeaderHeight defaults to core's).
    const waveform = container!.querySelector('daw-waveform[data-recording-track]');
    expect(waveform).not.toBeNull();
    expect((waveform as HTMLElement).style.top).toBe(`${DEFAULT_CLIP_HEADER_HEIGHT}px`);
  });

  it("the header has the height of clip-header-height, as a clip's", async () => {
    await setup(true);
    editor.setAttribute('clip-header-height', '30');
    stubSession(fakeSession(trackId));
    editor.requestUpdate();
    await editor.updateComplete;
    const header = editor.shadowRoot!.querySelector<HTMLElement>('.recording-preview .clip-header');
    expect(header!.style.height).toBe('30px');
  });

  it('uses RecordingOptions.clipName as the header label when provided', async () => {
    await setup(true);
    stubSession(fakeSession(trackId, { clipName: 'Take 1' }));
    editor.requestUpdate();
    await editor.updateComplete;

    const header = editor.shadowRoot!.querySelector(
      '.clip-container.recording-preview .clip-header'
    );
    expect(header).not.toBeNull();
    expect(header!.textContent).toContain('Take 1');
  });

  it('a blank clipName is no name: the header reads Recording…, as in the React editor (#1179)', async () => {
    await setup(true);
    stubSession(fakeSession(trackId, { clipName: '   ' }));
    editor.requestUpdate();
    await editor.updateComplete;

    const header = editor.shadowRoot!.querySelector(
      '.clip-container.recording-preview .clip-header'
    );
    expect(header!.textContent!.trim()).toBe('Recording…');
  });

  it('renders no header (and no offset) when clip-headers is off', async () => {
    await setup(false);
    stubSession(fakeSession(trackId));
    editor.requestUpdate();
    await editor.updateComplete;

    const container = editor.shadowRoot!.querySelector('.clip-container.recording-preview');
    expect(container).not.toBeNull();
    expect(container!.querySelector('.clip-header')).toBeNull();
    const waveform = container!.querySelector('daw-waveform[data-recording-track]');
    expect((waveform as HTMLElement).style.top).toBe('0px');
  });

  it('stacks multi-channel previews below the header', async () => {
    await setup(true);
    stubSession(
      fakeSession(trackId, {
        channelCount: 2,
        peaks: [new Int16Array(200), new Int16Array(200)],
      })
    );
    editor.requestUpdate();
    await editor.updateComplete;

    const waveforms = editor.shadowRoot!.querySelectorAll(
      '.clip-container.recording-preview daw-waveform[data-recording-track]'
    );
    expect(waveforms).toHaveLength(2);
    // ch0 under the header, ch1 one default channel lower
    expect((waveforms[0] as HTMLElement).style.top).toBe(`${DEFAULT_CLIP_HEADER_HEIGHT}px`);
    expect((waveforms[1] as HTMLElement).style.top).toBe(
      `${DEFAULT_CLIP_HEADER_HEIGHT + DEFAULT_WAVE_HEIGHT}px`
    );
  });

  it.each([44100, 96000])('a take recorded at %i Hz fills its box at 48000 Hz', async (rate) => {
    await setup(false);
    const seconds = 10;
    const scale = Math.floor((1024 * rate) / 48000);
    stubSession(
      fakeSession(trackId, {
        totalSamples: seconds * rate,
        captureSampleRate: rate,
        start: 0,
        peaks: [new Int16Array(2 * Math.ceil((seconds * rate) / scale))],
      })
    );
    editor.requestUpdate();
    await editor.updateComplete;
    const container = editor.shadowRoot!.querySelector<HTMLElement>('.recording-preview')!;
    const waveform = container.querySelector('daw-waveform') as unknown as { peaks: Int16Array };
    expect(container.style.width).toBe(`${Math.floor((seconds * 48000) / 1024)}px`);
    expect(waveform.peaks.length / 2).toBe(Math.ceil((seconds * 48000) / 1024));
  });

  it('is a line through the samples at the closest zooms, without those heard late', async () => {
    await setup(false);
    editor.samplesPerPixel = 2;
    const take = (more: Record<string, unknown>) =>
      stubSession(
        fakeSession(trackId, {
          totalSamples: 1000,
          latencySamples: 101,
          start: 0,
          peaksScale: 1,
          peaks: [new Int16Array(2 * 1000)],
          ...more,
        })
      );
    const drawn = async () => {
      editor.requestUpdate();
      await editor.updateComplete;
      return editor.shadowRoot!.querySelector('.recording-preview daw-waveform') as unknown as {
        peaks: Int16Array;
        length: number;
        lineSamplesPerPixel?: number;
      };
    };
    take({});
    let row = await drawn();
    expect(row.lineSamplesPerPixel).toBe(2);
    expect(row.peaks.length / 2).toBe(899);
    expect(row.length).toBe(449);

    take({ captureSampleRate: 44100 });
    row = await drawn();
    expect(row.lineSamplesPerPixel).toBeCloseTo(1.8375, 10);
    expect(row.peaks.length / 2).toBe(899);

    // Cut for a zoom farther out, until the next audio comes.
    take({ peaksScale: 4, latencySamples: 0, peaks: [new Int16Array(2 * 250)] });
    expect((await drawn()).lineSamplesPerPixel).toBeUndefined();
  });

  it('in beats mode the bars end with the take, not before', async () => {
    await setup(false);
    Object.assign(editor, { scaleMode: 'beats', bpm: 133, ticksPerPixel: 1 });
    const count = Math.ceil(48000 / 23); // 22.556 samples per pixel, rounded up
    stubSession(fakeSession(trackId, { start: 0, peaks: [new Int16Array(2 * count)] }));
    const drawnSegments = async () => {
      editor.requestUpdate();
      await editor.updateComplete;
      const row = editor.shadowRoot!.querySelector('.recording-preview daw-waveform');
      return row as unknown as { length: number; segments?: { pixelEnd: number }[] };
    };
    const row = await drawnSegments();
    expect(row.length).toBe(2128);
    expect(row.segments).toHaveLength(1);
    expect(Math.abs(row.segments![0].pixelEnd - row.length)).toBeLessThan(2);

    // Without the bars of audio heard late.
    stubSession(
      fakeSession(trackId, { start: 0, latencySamples: 4800, peaks: [new Int16Array(2 * count)] })
    );
    const late = await drawnSegments();
    expect(Math.abs(late.segments![0].pixelEnd - late.length)).toBeLessThan(3);

    // A line has its own zoom, not whole either.
    editor.ticksPerPixel = 0.08; // 1.80
    stubSession(
      fakeSession(trackId, { start: 0, peaksScale: 1, peaks: [new Int16Array(2 * 48000)] })
    );
    expect((await drawnSegments()).segments).toBeUndefined();

    stubSession(fakeSession(trackId, { start: 0, peaks: [new Int16Array(2 * 480)] }));
    editor.ticksPerPixel = 4;
    editor.bpm = 120; // 100: whole
    expect((await drawnSegments()).segments).toBeUndefined();
  });

  it('under a changing tempo the take is drawn where its clip will be', async () => {
    await setup(false);
    Object.assign(editor, { scaleMode: 'beats', bpm: 120, ticksPerPixel: 1 });
    // 25 samples a pixel, then 12.5 from half a second on.
    editor.secondsToTicks = (s: number) => (s < 0.5 ? s * 1920 : 960 + (s - 0.5) * 3840);
    editor.ticksToSeconds = (t: number) => (t < 960 ? t / 1920 : 0.5 + (t - 960) / 3840);
    const preview = async (session: Record<string, unknown>) => {
      stubSession(fakeSession(trackId, { start: 0, ...session }));
      editor.requestUpdate();
      await editor.updateComplete;
      return editor.shadowRoot!.querySelector('.recording-preview daw-waveform') as unknown as {
        length: number;
        peaks: Int16Array;
        segments: { peakStart: number; peakEnd: number; pixelStart: number; pixelEnd: number }[];
      };
    };
    const row = await preview({ peaksScale: 25, peaks: [new Int16Array(2 * 1920)] });
    expect(row.length).toBe(2880);
    const at = row.segments.find((segment) => segment.pixelStart === 960)!;
    expect(at).toEqual({ peakStart: 960, peakEnd: 1000, pixelStart: 960, pixelEnd: 1040 });
    expect(row.segments[row.segments.length - 1]).toMatchObject({ peakEnd: 1920, pixelEnd: 2880 });

    // A take of another rate, with 0.1 s and 10 samples heard late.
    const late = await preview({
      captureSampleRate: 96000,
      totalSamples: 96000,
      latencySamples: 9610,
      peaksScale: 50,
      peaks: [new Int16Array(2 * 1920)],
    });
    expect(late.peaks.length / 2).toBe(1920 - 192);
    expect(late.segments[0].peakStart).toBeCloseTo(0.2, 9);
    expect(late.segments[late.segments.length - 1].peakEnd).toBeCloseTo(1728, 9);

    // The tempo changes inside a step: it is cut there, for bars and for the line.
    const change = 1003 / 1920;
    editor.secondsToTicks = (s: number) => (s < change ? s * 1920 : 1003 + (s - change) * 3840);
    editor.ticksToSeconds = (t: number) => (t < 1003 ? t / 1920 : change + (t - 1003) / 3840);
    const starts = (row: Awaited<ReturnType<typeof preview>>, ticksPerPixel: number) =>
      row.segments.map(({ pixelStart }) => Math.round(pixelStart * ticksPerPixel));
    const bars = await preview({ peaksScale: 25, peaks: [new Int16Array(2 * 1920)] });
    expect(starts(bars, 1)).toContain(1003);
    editor.ticksPerPixel = 0.05;
    const line = await preview({ peaksScale: 1, peaks: [new Int16Array(2 * 48000)] });
    expect(starts(line, 0.05)).toContain(1003);
  });

  it('skips the latency of a take of another rate in pixels of the view', async () => {
    await setup(false);
    stubSession(
      fakeSession(trackId, {
        totalSamples: 960000,
        captureSampleRate: 96000,
        latencySamples: 96000,
        start: 0,
        peaks: [new Int16Array(2 * Math.ceil(960000 / 2048))],
      })
    );
    editor.requestUpdate();
    await editor.updateComplete;
    const container = editor.shadowRoot!.querySelector<HTMLElement>('.recording-preview')!;
    const waveform = container.querySelector('daw-waveform') as unknown as { peaks: Int16Array };
    expect(container.style.width).toBe(`${Math.floor((9 * 48000) / 1024)}px`);
    expect(waveform.peaks.length / 2).toBe(Math.ceil(480000 / 1024) - Math.floor(48000 / 1024));
  });
});
