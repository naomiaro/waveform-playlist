import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock dependencies
vi.mock('@waveform-playlist/worklets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/worklets')>()),
  addRecordingWorkletModule: vi.fn(async (addModule: (url: string) => Promise<void>) => {
    await addModule('blob:mock-recording-processor');
  }),
}));

vi.mock('@waveform-playlist/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@waveform-playlist/core')>();
  return {
    ...actual,
    appendPeaks: vi.fn((existing) => existing),
    concatenateAudioData: vi.fn(() => new Float32Array(0)),
    createAudioBuffer: vi.fn(() => mockAudioBuffer),
  };
});

let mockAudioBuffer: any;
let mockWorkletNode: any;
let mockSource: any;

import { RecordingController, type RecordingHost } from '../controllers/recording-controller';
import {
  announceArrangement,
  attachPlayback,
  createArrangement,
  EditorEngine,
} from '@waveform-playlist/engine';
import type { PlayoutAdapter, RecordingTake, TakePhase } from '@waveform-playlist/engine';
import { createAnnouncer, createTrack, createValueSource } from '@waveform-playlist/core';
import type { DawRecordingCompleteDetail } from '../events';
import { makeFakeAdapter } from './helpers/editor-harness';

function createMockHost() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const arrangement = createArrangement({
    tracks: ['track-1', 'track-2'].map((id) => ({ ...createTrack({ name: id }), id })),
  });
  const host = Object.assign(el, {
    _arrangement: arrangement,
    addController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
    audioContext: {
      sampleRate: 48000,
      outputLatency: 0,
      state: 'running',
      resume: vi.fn(() => Promise.resolve()),
      createMediaStreamSource: vi.fn(() => ({
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      audioWorklet: { addModule: vi.fn(() => Promise.resolve()) },
    },
    samplesPerPixel: 1024,
    renderSamplesPerPixel: 1024,
    _exactSpp: 1024,
    effectiveSampleRate: 48000,
    _addRecordedClip: vi.fn(),
    play: vi.fn(() => Promise.resolve()),
    stop: vi.fn(),
    currentTime: 0,
  }) as any;
  attachPlayback(arrangement, { isPlaying: () => false, position: () => host.currentTime });
  return host;
}

function createMockStream(channelCount = 1): MediaStream {
  return {
    getAudioTracks: () => [
      {
        getSettings: () => ({ channelCount }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    ],
  } as any;
}

/** Simulate a worklet message by triggering the onmessage handler */
function simulateWorkletData(_trackId = 'track-1', samples = 1024) {
  const handler = mockWorkletNode.port.onmessage;
  if (handler) {
    handler({ data: { channels: [new Float32Array(samples)] } } as MessageEvent);
  }
}

/** The host holds its takes on the arrangement, as the editor does. */
function holdTakes(host: Pick<RecordingHost, '_arrangement' | '_addTake'>): void {
  host._addTake = (take: RecordingTake) => host._arrangement.addTake(take);
}

/** Plays the host's arrangement with an adapter heard this late: `given` is that adapter. */
function playHeardLate(
  host: any,
  lookAhead: number,
  outputLatency: number,
  given: Pick<PlayoutAdapter, 'outputLatency' | 'roundTripLatency'> = {}
): EditorEngine {
  const { adapter } = makeFakeAdapter();
  const audioContext = Object.assign({}, adapter.audioContext, { outputLatency });
  const engine = new EditorEngine({
    arrangement: host._arrangement,
    adapter: Object.assign(given, { ...adapter, lookAhead, audioContext }) as PlayoutAdapter,
  });
  engine.play();
  return engine;
}

describe('RecordingController', () => {
  let host: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockWorkletNode = {
      port: {
        // Auto-acknowledge the stop command — the controller awaits the worklet's
        // done message before reading chunks, mirroring the real handshake.
        postMessage: vi.fn((msg: { command?: string }) => {
          if (msg?.command === 'stop' && mockWorkletNode.port.onmessage) {
            mockWorkletNode.port.onmessage({
              data: { channels: [], channelCount: 1, done: true },
            } as MessageEvent);
          }
        }),
        onmessage: null,
      },
      disconnect: vi.fn(),
      addEventListener: vi.fn(),
    };
    mockSource = {
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    mockAudioBuffer = {
      length: 48000,
      sampleRate: 48000,
      numberOfChannels: 1,
    };
    // Stub AudioWorkletNode constructor (recording-controller uses `new AudioWorkletNode()`)
    vi.stubGlobal(
      'AudioWorkletNode',
      vi.fn(function () {
        return mockWorkletNode;
      })
    );
    host = createMockHost();
    // Override audioContext with mocks that tests can mutate
    host.audioContext = {
      sampleRate: 48000,
      outputLatency: 0,
      state: 'running',
      resume: vi.fn(() => Promise.resolve()),
      createMediaStreamSource: vi.fn(() => mockSource),
      audioWorklet: { addModule: vi.fn(() => Promise.resolve()) },
    };
  });

  afterEach(() => {
    host.remove();
    vi.unstubAllGlobals();
  });

  /** The `<daw-waveform>` the editor draws for channel 0 of the take. */
  function addPreviewWaveform() {
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    const element = Object.assign(document.createElement('div'), {
      peaks: null as unknown,
      setPeaksQuiet: vi.fn(),
      updatePeaks: vi.fn(),
    });
    // By its tag, without defining the element.
    vi.spyOn(root, 'querySelector').mockReturnValue(element);
    return element;
  }

  it('startRecording creates a session', async () => {
    const controller = new RecordingController(host);
    const stream = createMockStream();

    await controller.startRecording(stream, { trackId: 'track-1' });

    expect(controller.isRecording).toBe(true);
    expect(controller.getSession('track-1')).toBeTruthy();
    expect(mockSource.connect).toHaveBeenCalledWith(mockWorkletNode);
  });

  it('creates AudioWorkletNode with correct context, processor, and channel options', async () => {
    const controller = new RecordingController(host);
    const stream = createMockStream(2);

    await controller.startRecording(stream, { trackId: 'track-1' });

    expect(AudioWorkletNode).toHaveBeenCalledWith(
      host.audioContext,
      'recording-processor',
      expect.objectContaining({
        channelCount: 2,
        channelCountMode: 'explicit',
      })
    );
  });

  it('only calls addModule once across multiple recordings', async () => {
    const controller = new RecordingController(host);

    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    await controller.stopRecording();
    await controller.startRecording(createMockStream(), { trackId: 'track-2' });

    expect(host.audioContext.audioWorklet.addModule).toHaveBeenCalledTimes(1);
  });

  it('stopRecording dispatches cancelable event and cleans up', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1');

    const events: CustomEvent[] = [];
    host.dispatchEvent = vi.fn((e: CustomEvent) => {
      events.push(e);
      return true; // not prevented
    });

    await controller.stopRecording();

    expect(mockSource.disconnect).toHaveBeenCalled();
    expect(mockWorkletNode.disconnect).toHaveBeenCalled();
    expect(controller.isRecording).toBe(false);
    expect(controller.getSession('track-1')).toBeUndefined();

    const completeEvent = events.find((e) => e.type === 'daw-recording-complete');
    expect(completeEvent).toBeTruthy();
    expect(completeEvent!.cancelable).toBe(true);
    expect(completeEvent!.detail.trackId).toBe('track-1');
  });

  it('stopRecording with preventDefault skips clip creation', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1');

    host.dispatchEvent = vi.fn((e: CustomEvent) => {
      e.preventDefault();
      return false;
    });

    await controller.stopRecording();

    // Clip creation would involve calling host methods — verify they weren't called
    expect(controller.getSession('track-1')).toBeUndefined();
  });

  it('stopRecording with no data dispatches error event so button resets', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    const events: CustomEvent[] = [];
    const origDispatch = host.dispatchEvent.bind(host);
    host.dispatchEvent = vi.fn((e: Event) => {
      if (e instanceof CustomEvent) events.push(e);
      return origDispatch(e);
    });

    await controller.stopRecording();

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('No audio data'));
    expect(controller.isRecording).toBe(false);
    expect(events.find((e) => e.type === 'daw-recording-complete')).toBeUndefined();
    const errorEvent = events.find((e) => e.type === 'daw-recording-error');
    expect(errorEvent).toBeTruthy();
    expect(errorEvent!.detail.trackId).toBe('track-1');
    warnSpy.mockRestore();
  });

  // #848: the editor's rate is its adapter context's, so the controller has
  // nothing to resolve (resolveAudioContextSampleRate is gone).
  it('starts the take on a whole sample of the editor effectiveSampleRate, in seconds', async () => {
    host.audioContext.sampleRate = 44100;
    // Between two samples: 88200.441 samples in.
    host.currentTime = 2.00001;
    host.effectiveSampleRate = 44100;

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    const session = controller.getSession('track-1');
    // Should use 44100, not the original default 48000
    expect(session!.start).toBe(88200 / 44100);
  });

  it('rejects recording on a track that already has a session', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Already recording'));
    warnSpy.mockRestore();
  });

  // One take at a time (#1050): stop, pause and resume take no track id.
  it('refuses a take on a second track while a take is running', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const events: CustomEvent[] = [];
    host.addEventListener('daw-recording-start', (e: Event) => events.push(e as CustomEvent));
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    const nodesBefore = vi.mocked(AudioWorkletNode).mock.calls.length;

    await controller.startRecording(createMockStream(), { trackId: 'track-2' });

    expect(controller.getSession('track-2')).toBeUndefined();
    expect(controller.getSession('track-1')).toBeDefined();
    expect(vi.mocked(AudioWorkletNode).mock.calls.length).toBe(nodesBefore);
    expect(events.map((e) => e.detail.trackId)).toEqual(['track-1']);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(/take is running on track "track-1".*track "track-2" was not started/)
    );
    warnSpy.mockRestore();
  });

  it('refuses a take on a second track while the first is still starting', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const controller = new RecordingController(host);
    const first = controller.startRecording(createMockStream(), { trackId: 'track-1' });

    await controller.startRecording(createMockStream(), { trackId: 'track-2' });
    await first;

    expect(controller.getSession('track-1')).toBeDefined();
    expect(controller.getSession('track-2')).toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('was not started'));
    warnSpy.mockRestore();
  });

  it('records on another track after an overdub take was stopped while playback is still starting', async () => {
    let playStarted!: () => void;
    host.play = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          playStarted = resolve;
        })
    );
    const controller = new RecordingController(host);
    const first = controller.startRecording(createMockStream(), {
      trackId: 'track-1',
      overdub: true,
    });
    await vi.waitFor(() => expect(controller.getSession('track-1')).toBeDefined());
    await controller.stopRecording();
    expect(controller.getSession('track-1')).toBeUndefined();

    await controller.startRecording(createMockStream(), { trackId: 'track-2' });

    expect(controller.getSession('track-2')).toBeDefined();
    playStarted();
    await first;
    expect(controller.getSession('track-2')).toBeDefined();
  });

  it('an overdub take stopped while playback is still starting: nothing records, the same track waits', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let playStarted!: () => void;
    host.play = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          playStarted = resolve;
        })
    );
    const controller = new RecordingController(host);
    const first = controller.startRecording(createMockStream(), {
      trackId: 'track-1',
      overdub: true,
    });
    await vi.waitFor(() => expect(controller.getSession('track-1')).toBeDefined());
    expect(controller.isRecording).toBe(true);
    await controller.stopRecording();

    expect(controller.isRecording).toBe(false);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    expect(controller.getSession('track-1')).toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Already recording'));

    playStarted();
    await first;
    warnSpy.mockRestore();
  });

  it('playback that fails after the overdub take was stopped fires no error under the next take', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let playFailed!: (err: Error) => void;
    host.play = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          playFailed = reject;
        })
    );
    const errors: string[] = [];
    host.addEventListener('daw-recording-error', (e: Event) =>
      errors.push((e as CustomEvent).detail.trackId)
    );
    const controller = new RecordingController(host);
    const first = controller.startRecording(createMockStream(), {
      trackId: 'track-1',
      overdub: true,
    });
    await vi.waitFor(() => expect(controller.getSession('track-1')).toBeDefined());
    await controller.stopRecording();
    errors.length = 0;
    await controller.startRecording(createMockStream(), { trackId: 'track-2' });

    playFailed(new Error('play failed'));
    await first;

    expect(errors).toEqual([]);
    expect(controller.getSession('track-2')).toBeDefined();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('could not play'));
    warnSpy.mockRestore();
  });

  it('playback that fails while the overdub take runs ends it and saves it', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    host._addRecordedClip = vi.fn();
    host.play = vi.fn(() => {
      simulateWorkletData('track-1');
      return Promise.reject(new Error('play failed'));
    });
    const errors = vi.fn();
    host.addEventListener('daw-recording-error', errors);
    const controller = new RecordingController(host);

    await controller.startRecording(createMockStream(), { trackId: 'track-1', overdub: true });

    expect(host._addRecordedClip).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
    expect(controller.isRecording).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('play failed'));
    warnSpy.mockRestore();
  });

  it('records on another track once the running take has stopped', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    await controller.stopRecording();

    await controller.startRecording(createMockStream(), { trackId: 'track-2' });

    expect(controller.getSession('track-2')).toBeDefined();
  });

  it('dispatches daw-recording-start event on start', async () => {
    const events: CustomEvent[] = [];
    const origDispatch = host.dispatchEvent.bind(host);
    host.dispatchEvent = vi.fn((e: Event) => {
      if (e instanceof CustomEvent) events.push(e);
      return origDispatch(e);
    });

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    const startEvent = events.find((e) => e.type === 'daw-recording-start');
    expect(startEvent).toBeTruthy();
    expect(startEvent!.detail.trackId).toBe('track-1');
  });

  it('computes the start from currentTime', async () => {
    host.currentTime = 2.5;
    host.effectiveSampleRate = 48000;

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    const session = controller.getSession('track-1');
    expect(session!.start).toBe(2.5);
  });

  it('detects channel count from stream', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(2), { trackId: 'track-1' });

    const session = controller.getSession('track-1');
    expect(session!.channelCount).toBe(2);
    expect(session!.peaks).toHaveLength(2);
    expect(session!.chunks).toHaveLength(2);
  });

  it('calls host._addRecordedClip when stopRecording is not prevented', async () => {
    host._addRecordedClip = vi.fn();
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1');

    const origDispatch = host.dispatchEvent.bind(host);
    host.dispatchEvent = vi.fn((e: Event) => origDispatch(e));

    await controller.stopRecording();

    expect(host._addRecordedClip).toHaveBeenCalledWith(
      'track-1',
      expect.anything(), // audioBuffer
      expect.any(Number), // start (seconds)
      expect.any(Number), // duration (seconds)
      expect.any(Number), // offset (latency compensation, seconds)
      undefined, // clipName
      expect.objectContaining({
        arrangement: host._arrangement,
        trackName: 'track-1',
        held: expect.objectContaining({ trackId: 'track-1' }),
      })
    );
  });

  it('forwards RecordingOptions.clipName to the finalized clip', async () => {
    host._addRecordedClip = vi.fn();
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), {
      trackId: 'track-1',
      clipName: 'Take 1',
    });
    simulateWorkletData('track-1');

    await controller.stopRecording();

    expect(host._addRecordedClip).toHaveBeenCalledWith(
      'track-1',
      expect.anything(),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      'Take 1',
      expect.objectContaining({
        arrangement: host._arrangement,
        trackName: 'track-1',
        held: expect.objectContaining({ trackId: 'track-1' }),
      })
    );
  });

  it('cleans up the session and dispatches daw-recording-error when finalization throws', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1');

    const { concatenateAudioData } = await import('@waveform-playlist/core');
    vi.mocked(concatenateAudioData).mockImplementationOnce(() => {
      throw new Error('allocation failed');
    });
    const events: string[] = [];
    host.dispatchEvent = vi.fn((e: CustomEvent) => {
      events.push(e.type);
      return true;
    });
    const say = vi.fn();
    announceArrangement(host._arrangement, { ...createAnnouncer(), say });

    // Must resolve (error surfaces via the event, matching the existing
    // no-audio / too-short error-path convention), not reject.
    await expect(controller.stopRecording()).resolves.toBeUndefined();

    expect(controller.isRecording).toBe(false);
    expect(mockSource.disconnect).toHaveBeenCalled();
    expect(events).toContain('daw-recording-error');
    expect(say.mock.calls.map(([name]) => name)).toEqual(['recordingFailed']);
  });

  it('a finalization throw does not wedge the next recording on the same track', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1');

    const { concatenateAudioData } = await import('@waveform-playlist/core');
    vi.mocked(concatenateAudioData).mockImplementationOnce(() => {
      throw new Error('allocation failed');
    });
    await controller.stopRecording();

    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    expect(controller.isRecording).toBe(true);
    expect(controller.getSession('track-1')).toBeTruthy();
  });

  it('a stop during the async start window cancels the recording', async () => {
    // Hold startRecording inside its worklet-module-load await so the stop
    // lands before the session exists (record→stop double-click on first use).
    const { addRecordingWorkletModule } = await import('@waveform-playlist/worklets');
    let releaseModuleLoad!: () => void;
    vi.mocked(addRecordingWorkletModule).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseModuleLoad = resolve;
        })
    );
    const controller = new RecordingController(host);

    const startPromise = controller.startRecording(createMockStream(), { trackId: 'track-1' });
    await vi.waitFor(() => expect(addRecordingWorkletModule).toHaveBeenCalled());

    // Stop button fires with no explicit trackId — no session exists yet.
    const stopPromise = controller.stopRecording();

    releaseModuleLoad();
    await stopPromise;
    await startPromise;

    expect(controller.isRecording).toBe(false);
    expect(controller.getSession('track-1')).toBeUndefined();
    expect(mockSource.connect).not.toHaveBeenCalled();
  });

  it('isRecording is true during the async start window so the stop button reaches stopRecording', async () => {
    const { addRecordingWorkletModule } = await import('@waveform-playlist/worklets');
    let releaseModuleLoad!: () => void;
    vi.mocked(addRecordingWorkletModule).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseModuleLoad = resolve;
        })
    );
    const controller = new RecordingController(host);

    const startPromise = controller.startRecording(createMockStream(), { trackId: 'track-1' });
    await vi.waitFor(() => expect(addRecordingWorkletModule).toHaveBeenCalled());

    // <daw-stop-button> gates stopRecording() on target.isRecording — if this
    // is false during the start window, the stop-during-start cancel path is
    // unreachable from the very button it exists for.
    expect(controller.isRecording).toBe(true);

    releaseModuleLoad();
    await startPromise;
    expect(controller.isRecording).toBe(true); // session live after start completes
  });

  it('a stop during the start window cancels at once: a retake starts, and the old start ends silently', async () => {
    const { addRecordingWorkletModule } = await import('@waveform-playlist/worklets');
    let releaseModuleLoad!: () => void;
    vi.mocked(addRecordingWorkletModule).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseModuleLoad = resolve;
        })
    );
    const errors: string[] = [];
    host.addEventListener('daw-recording-error', () => errors.push('error'));
    const controller = new RecordingController(host);

    const startPromise = controller.startRecording(createMockStream(), { trackId: 'track-1' });
    await vi.waitFor(() => expect(addRecordingWorkletModule).toHaveBeenCalled());

    // The first start's setup never has to end (#1052).
    await controller.stopRecording();
    expect(errors).toEqual(['error']);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    const session = controller.getSession('track-1');
    expect(session).toBeTruthy();

    releaseModuleLoad();
    await startPromise;
    expect(controller.getSession('track-1')).toBe(session);
    expect(errors).toEqual(['error']);
  });

  it('a cancelled start dispatches daw-recording-error so awaiting consumers observe an outcome', async () => {
    const { addRecordingWorkletModule } = await import('@waveform-playlist/worklets');
    let releaseModuleLoad!: () => void;
    vi.mocked(addRecordingWorkletModule).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseModuleLoad = resolve;
        })
    );
    const controller = new RecordingController(host);
    const events: string[] = [];
    host.dispatchEvent = vi.fn((e: CustomEvent) => {
      events.push(e.type);
      return true;
    });

    const startPromise = controller.startRecording(createMockStream(), { trackId: 'track-1' });
    await vi.waitFor(() => expect(addRecordingWorkletModule).toHaveBeenCalled());
    const stopPromise = controller.stopRecording();
    releaseModuleLoad();
    await stopPromise;
    await startPromise;

    expect(events).toContain('daw-recording-error');
    expect(events).not.toContain('daw-recording-start');
  });

  it('a clip insertion that throws, after daw-recording-complete, is told with the audio', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1');

    host._addRecordedClip = vi.fn(() => {
      throw new Error('carve failed');
    });
    const events: CustomEvent[] = [];
    host.dispatchEvent = vi.fn((e: CustomEvent) => {
      // Its track is free by then.
      if (e.type === 'daw-recording-error') expect(host._arrangement.takeTrackIds.size).toBe(0);
      events.push(e);
      return true;
    });

    await controller.stopRecording();

    expect(events.map((e) => e.type)).toEqual(['daw-recording-complete', 'daw-recording-error']);
    const { error, ...recorded } = events[1].detail;
    expect(recorded).toEqual(events[0].detail);
    expect(error.message).toContain('The recording on "track-1" could not be saved');
    expect(error.cause).toEqual(new Error('carve failed'));
    expect(controller.isRecording).toBe(false);
  });

  it('a throw once the take is on its track is not a loss', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1');
    host._addRecordedClip = vi.fn((...args: any[]) => {
      args[6].release();
      throw new Error('late');
    });
    const events: string[] = [];
    host.dispatchEvent = vi.fn((e: CustomEvent) => {
      events.push(e.type);
      return true;
    });
    await controller.stopRecording();
    expect(events).toEqual(['daw-recording-complete']);
  });

  it('a take lost before the complete event leaves the drawing', async () => {
    const controller = new RecordingController(host);
    host._arrangement.addTrack(
      { ...createTrack({ name: 'undone' }), id: 'undone' },
      { undoable: true }
    );
    await controller.startRecording(createMockStream(), { trackId: 'undone' });
    simulateWorkletData('undone');
    host._arrangement.undo();
    const stopped = controller.stopRecording();
    // Its preview is drawn while the last audio arrives.
    expect(controller.getSession('undone')).toBeDefined();
    host.requestUpdate.mockClear();
    await stopped;
    expect(controller.getSession('undone')).toBeUndefined();
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
  });

  it('hostDisconnected during the async start window prevents a leaked capture session', async () => {
    const { addRecordingWorkletModule } = await import('@waveform-playlist/worklets');
    let releaseModuleLoad!: () => void;
    vi.mocked(addRecordingWorkletModule).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseModuleLoad = resolve;
        })
    );
    const controller = new RecordingController(host);

    const startPromise = controller.startRecording(createMockStream(), { trackId: 'track-1' });
    await vi.waitFor(() => expect(addRecordingWorkletModule).toHaveBeenCalled());

    controller.hostDisconnected();

    releaseModuleLoad();
    await startPromise;

    expect(controller.isRecording).toBe(false);
    expect(mockSource.connect).not.toHaveBeenCalled();
  });

  it('a cancelled start does not poison the next startRecording on the same track', async () => {
    const { addRecordingWorkletModule } = await import('@waveform-playlist/worklets');
    let releaseModuleLoad!: () => void;
    vi.mocked(addRecordingWorkletModule).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseModuleLoad = resolve;
        })
    );
    const controller = new RecordingController(host);

    const startPromise = controller.startRecording(createMockStream(), { trackId: 'track-1' });
    await vi.waitFor(() => expect(addRecordingWorkletModule).toHaveBeenCalled());
    const stopPromise = controller.stopRecording();
    releaseModuleLoad();
    await stopPromise;
    await startPromise;

    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    expect(controller.isRecording).toBe(true);
  });

  it('records without error when the host has no arrangement', async () => {
    host._addTake = undefined;
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1');
    await controller.stopRecording();
    expect(host._addRecordedClip).toHaveBeenCalled();
  });

  it('does not call host._addRecordedClip when preventDefault', async () => {
    host._addRecordedClip = vi.fn();
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1');

    host.addEventListener('daw-recording-complete', (e: Event) => {
      e.preventDefault();
    });

    await controller.stopRecording();

    expect(host._addRecordedClip).not.toHaveBeenCalled();
  });

  describe('the mic-unplug listener (D8, #848)', () => {
    /** A stream whose track is a real EventTarget, so 'ended' can be dispatched. */
    function liveStream() {
      const track = Object.assign(new EventTarget(), { getSettings: () => ({ channelCount: 1 }) });
      return { stream: { getAudioTracks: () => [track] } as unknown as MediaStream, track };
    }

    it("a track's 'ended' stops its take", async () => {
      const controller = new RecordingController(host);
      const { stream, track } = liveStream();
      await controller.startRecording(stream, { trackId: 'track-1' });
      simulateWorkletData();
      track.dispatchEvent(new Event('ended'));
      await vi.waitFor(() => expect(host._addRecordedClip).toHaveBeenCalledTimes(1));
      expect(controller.isRecording).toBe(false);
    });

    it('a track that ended while the take was starting refuses it', async () => {
      const say = vi.fn();
      announceArrangement(host._arrangement, { ...createAnnouncer(), say });
      holdTakes(host);
      const { stream, track } = liveStream();
      host.audioContext.audioWorklet.addModule = vi.fn(async () => {
        Object.assign(track, { readyState: 'ended' });
      });
      const onError = vi.fn();
      const onStart = vi.fn();
      host.addEventListener('daw-recording-error', (e: CustomEvent) => onError(e.detail));
      host.addEventListener('daw-recording-start', onStart);
      const controller = new RecordingController(host);
      await controller.startRecording(stream, { trackId: 'track-1' });
      const message =
        'The microphone changed or was disconnected while recording was starting. ' +
        'Start recording again.';
      expect(onError.mock.calls.map(([d]) => [d.trackId, d.error.message])).toEqual([
        ['track-1', message],
      ]);
      const failed = say.mock.calls.filter(([name]) => name === 'recordingFailed');
      expect(failed.map(([, facts]) => facts().error.message)).toEqual([message]);
      expect(onStart).not.toHaveBeenCalled();
      expect(host.audioContext.createMediaStreamSource).not.toHaveBeenCalled();
      expect(host._arrangement.takes).toEqual([]);
      expect(controller.isRecording).toBe(false);
      // The next start is free.
      await controller.startRecording(liveStream().stream, { trackId: 'track-1' });
      expect(controller.isRecording).toBe(true);
    });

    it("a track's 'ended' is announced as the microphone's, and a stop is not", async () => {
      const say = vi.fn();
      announceArrangement(host._arrangement, { ...createAnnouncer(), say });
      const { stream, track } = liveStream();
      const controller = new RecordingController(host);
      await controller.startRecording(stream, { trackId: 'track-1' });
      await controller.stopRecording();
      const failures = () => say.mock.calls.filter(([name]) => name.endsWith('Failed'));
      const before = failures().length;
      const second = liveStream();
      await controller.startRecording(second.stream, { trackId: 'track-1' });
      track.dispatchEvent(new Event('ended'));
      expect(failures()).toHaveLength(before);
      second.track.dispatchEvent(new Event('ended'));
      expect(failures()[before][0]).toBe('microphoneFailed');
      expect(failures()[before][1]().error.message).toMatch(/^The microphone was disconnected/);
    });

    it("after a stop, the old stream's 'ended' does not stop the next take on that track", async () => {
      const controller = new RecordingController(host);
      const first = liveStream();
      await controller.startRecording(first.stream, { trackId: 'track-1' });
      await controller.stopRecording('track-1');
      await controller.startRecording(liveStream().stream, { trackId: 'track-1' });
      mockWorkletNode.port.postMessage.mockClear();
      first.track.dispatchEvent(new Event('ended'));
      expect(mockWorkletNode.port.postMessage).not.toHaveBeenCalled();
      expect(controller.isRecording).toBe(true);
    });

    it("after a teardown, the old stream's 'ended' does not stop the next take on that track", async () => {
      const controller = new RecordingController(host);
      const first = liveStream();
      await controller.startRecording(first.stream, { trackId: 'track-1' });
      controller.hostDisconnected();
      controller.hostConnected();
      await controller.startRecording(liveStream().stream, { trackId: 'track-1' });
      mockWorkletNode.port.postMessage.mockClear();
      first.track.dispatchEvent(new Event('ended'));
      expect(mockWorkletNode.port.postMessage).not.toHaveBeenCalled();
      expect(controller.isRecording).toBe(true);
    });
  });

  it('cleans up all sessions on hostDisconnected', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    controller.hostDisconnected();
    await controller.stopRecording();

    expect(controller.isRecording).toBe(false);
    expect(mockSource.disconnect).toHaveBeenCalled();
    // Should send stop command to worklet on cleanup
    expect(mockWorkletNode.port.postMessage).toHaveBeenCalledWith({ command: 'stop' });
  });

  it('cleans up session on startRecording failure', async () => {
    host.audioContext.audioWorklet.addModule = vi.fn(() =>
      Promise.reject(new Error('CSP blocked'))
    );
    const controller = new RecordingController(host);
    const events: CustomEvent[] = [];
    const origDispatch = host.dispatchEvent.bind(host);
    host.dispatchEvent = vi.fn((e: Event) => {
      if (e instanceof CustomEvent) events.push(e);
      return origDispatch(e);
    });

    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    expect(controller.isRecording).toBe(false);
    expect(controller.getSession('track-1')).toBeUndefined();
    const errorEvent = events.find((e) => e.type === 'daw-recording-error');
    expect(errorEvent).toBeTruthy();
    expect(errorEvent!.detail.trackId).toBe('track-1');
  });

  it('worklet message accumulates chunks and totalSamples', async () => {
    const { appendPeaks: mockAppendPeaks } = await import('@waveform-playlist/core');
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    simulateWorkletData('track-1', 512);

    const session = controller.getSession('track-1');
    expect(session!.totalSamples).toBe(512);
    expect(session!.chunks[0]).toHaveLength(1);
    expect(mockAppendPeaks).toHaveBeenCalledWith(
      expect.any(Int16Array), // existing peaks
      expect.any(Float32Array), // new samples
      host.samplesPerPixel,
      0, // samplesProcessedBefore
      16 // bits
    );
  });

  it('worklet message calls requestUpdate when pixel width grows', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    host.requestUpdate.mockClear();

    // Send enough samples to cross a pixel boundary (samplesPerPixel = 1024)
    simulateWorkletData('track-1', 2048);

    expect(host.requestUpdate).toHaveBeenCalled();
  });

  it('worklet message after session deleted is ignored', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    const handler = mockWorkletNode.port.onmessage;

    // Stop recording (deletes session), then trigger the handler — should not throw
    simulateWorkletData('track-1', 512);
    await controller.stopRecording();

    // Late message arrives after session is gone
    expect(() => {
      handler({ data: { channels: [new Float32Array(128)] } } as MessageEvent);
    }).not.toThrow();
  });

  it('worklet message with empty channels is ignored', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    mockWorkletNode.port.onmessage({
      data: { channels: [] },
    } as MessageEvent);

    expect(controller.getSession('track-1')!.totalSamples).toBe(0);
  });

  // --- Latency compensation tests ---

  it('passes the latency offset to _addRecordedClip, in seconds', async () => {
    host._addRecordedClip = vi.fn();
    holdTakes(host);

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    // 0.0025 s of look-ahead and 0.0075 s of output latency.
    playHeardLate(host, 0.0025, 0.0075);
    simulateWorkletData('track-1', 48000); // 1 second of audio

    const origDispatch = host.dispatchEvent.bind(host);
    host.dispatchEvent = vi.fn((e: Event) => origDispatch(e));

    await controller.stopRecording();

    // offsetSamples = floor(0.01 * 48000) = 480
    // durationSamples = 48000 - 480 = 47520
    expect(host._addRecordedClip).toHaveBeenCalledWith(
      'track-1',
      expect.anything(),
      expect.any(Number),
      47520 / 48000, // the take, in seconds
      480 / 48000, // the latency skipped, in seconds
      undefined, // clipName
      expect.objectContaining({
        arrangement: host._arrangement,
        trackName: 'track-1',
        held: expect.objectContaining({ trackId: 'track-1' }),
      })
    );
  });

  it('dispatches error when recording too short for latency compensation', async () => {
    holdTakes(host);
    // Mock createAudioBuffer to return a buffer matching the short recording
    const { createAudioBuffer } = await import('@waveform-playlist/core');
    vi.mocked(createAudioBuffer).mockReturnValueOnce({
      length: 24000,
      sampleRate: 48000,
      numberOfChannels: 1,
    } as any);

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    // Latency of 0.5s matches 0.5s recording — no usable samples
    playHeardLate(host, 0, 0.5);
    simulateWorkletData('track-1', 24000); // 0.5 seconds at 48kHz

    const events: CustomEvent[] = [];
    const origDispatch = host.dispatchEvent.bind(host);
    host.dispatchEvent = vi.fn((e: Event) => {
      if (e instanceof CustomEvent) events.push(e);
      return origDispatch(e);
    });

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await controller.stopRecording();

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('too short'));
    expect(controller.isRecording).toBe(false);
    const errorEvent = events.find((e) => e.type === 'daw-recording-error');
    expect(errorEvent).toBeTruthy();
    warnSpy.mockRestore();
  });

  it('daw-recording-complete carries the take in seconds', async () => {
    holdTakes(host);

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    playHeardLate(host, 0, 0.02);
    simulateWorkletData('track-1', 48000);

    const events: CustomEvent[] = [];
    const origDispatch = host.dispatchEvent.bind(host);
    host.dispatchEvent = vi.fn((e: Event) => {
      if (e instanceof CustomEvent) events.push(e);
      return origDispatch(e);
    });

    await controller.stopRecording();

    const completeEvent = events.find((e) => e.type === 'daw-recording-complete');
    expect(completeEvent).toBeTruthy();
    // offsetSamples = floor(0.02 * 48000) = 960
    expect(completeEvent!.detail.offset).toBe(960 / 48000);
    expect(completeEvent!.detail.duration).toBe((48000 - 960) / 48000);
    expect(completeEvent!.detail.start).toBe(0);
    expect(completeEvent!.detail).not.toHaveProperty('startSample');
  });

  it('a take without playback passes an offset of 0: nothing was heard late', async () => {
    host.audioContext.outputLatency = 0.02;
    host._addRecordedClip = vi.fn();

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 48000);

    const origDispatch = host.dispatchEvent.bind(host);
    host.dispatchEvent = vi.fn((e: Event) => origDispatch(e));

    await controller.stopRecording();

    expect(host._addRecordedClip).toHaveBeenCalledWith(
      'track-1',
      expect.anything(),
      expect.any(Number),
      1, // full duration — no offset
      0,
      undefined, // clipName
      expect.objectContaining({
        arrangement: host._arrangement,
        trackName: 'track-1',
        held: expect.objectContaining({ trackId: 'track-1' }),
      })
    );
  });

  it('a play that begins while a take without playback is being saved takes nothing from it', async () => {
    holdTakes(host);
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 24000);
    const acknowledge = mockWorkletNode.port.postMessage;
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      // Audio that was on its way arrives once the playlist plays.
      setTimeout(() => {
        simulateWorkletData('track-1', 24000);
        acknowledge(msg);
      });
    });
    const saved = controller.stopRecording();
    playHeardLate(host, 0.1, 0.02);
    await saved;
    const [, , , duration, offset] = host._addRecordedClip.mock.lastCall!;
    expect([duration, offset]).toEqual([1, 0]);
  });

  it('an overdub keeps its latency when another take begins on the track before its audio arrives', async () => {
    holdTakes(host);
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    const engine = playHeardLate(host, 0.1, 0.02);
    engine.stop();
    const acknowledge = mockWorkletNode.port.postMessage;
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      setTimeout(() => {
        simulateWorkletData('track-1', 48000);
        acknowledge(msg);
      });
    });
    const saved = controller.stopRecording();
    // The page's own capture, with nothing playing.
    const phase = createValueSource<TakePhase>('recording').source;
    host._arrangement.addTake({
      trackId: 'track-1',
      phase,
      captureStart: () => null,
      stop: async () => {},
    });
    await saved;
    expect(host._addRecordedClip.mock.lastCall![4]).toBe(0.12);
  });

  it('an overdub whose audio all arrives after the stop still skips the latency', async () => {
    holdTakes(host);
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    const engine = playHeardLate(host, 0.1, 0.02);
    engine.stop();
    const acknowledge = mockWorkletNode.port.postMessage;
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      setTimeout(() => {
        simulateWorkletData('track-1', 48000);
        acknowledge(msg);
      });
    });
    await controller.stopRecording();
    expect(host._addRecordedClip.mock.lastCall![4]).toBe(0.12);
  });

  // --- stop handshake tests ---

  it('stopRecording awaits the done ack — late samples reach the AudioBuffer', async () => {
    // Defer the done message to a microtask so it arrives strictly AFTER
    // postMessage returns. If stopRecording forgets to await Promise.race,
    // session.totalSamples stays 0 and the controller bails with
    // "No audio data captured" — no _addRecordedClip call.
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop' && mockWorkletNode.port.onmessage) {
        queueMicrotask(() => {
          mockWorkletNode.port.onmessage({
            data: {
              channels: [new Float32Array(1024).fill(0.5)],
              channelCount: 1,
              done: true,
            },
          } as MessageEvent);
        });
      }
    });

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    // No prior data — only the deferred final message has samples.

    host.dispatchEvent = vi.fn(() => true);
    await controller.stopRecording();

    // _addRecordedClip is only called when the late chunk made it into session.chunks
    expect(host._addRecordedClip).toHaveBeenCalled();
  });

  it('stopRecording proceeds via timeout if the worklet never acks', async () => {
    // Replace auto-ack with a mock that never sends done — exercises the
    // 1000ms safety timeout. Test takes ~1s but verifies the assertion:
    // stop must not hang forever, and pre-stop chunks still produce a clip.
    mockWorkletNode.port.postMessage = vi.fn();

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 512);

    host.dispatchEvent = vi.fn(() => true);
    const start = Date.now();
    await controller.stopRecording();
    const elapsed = Date.now() - start;

    // Should resolve via the 1000ms safety timeout, not hang
    expect(elapsed).toBeLessThan(1500);
    expect(elapsed).toBeGreaterThanOrEqual(900);
    // Pre-stop samples still produce a clip
    expect(host._addRecordedClip).toHaveBeenCalled();
  });

  it('handles channels + done in a single terminal message', async () => {
    // Receiver has separate "hasSamples" and "done" branches; verify a
    // message carrying both still resolves the barrier (stop completes within
    // the timeout window) AND appends samples (concatenateAudioData receives
    // both pre-stop and terminal chunks).
    const { concatenateAudioData } = await import('@waveform-playlist/core');
    vi.mocked(concatenateAudioData).mockClear();

    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop' && mockWorkletNode.port.onmessage) {
        queueMicrotask(() => {
          mockWorkletNode.port.onmessage({
            data: {
              channels: [new Float32Array(256).fill(0.25)],
              channelCount: 1,
              done: true,
            },
          } as MessageEvent);
        });
      }
    });

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 1024); // pre-stop chunk

    host.dispatchEvent = vi.fn(() => true);
    const start = Date.now();
    await controller.stopRecording();
    expect(Date.now() - start).toBeLessThan(200); // resolved via ack, not timeout

    // concatenateAudioData receives chunkArr per channel — inspect chunk lengths
    expect(concatenateAudioData).toHaveBeenCalled();
    const chunkArr = vi.mocked(concatenateAudioData).mock.calls[0][0];
    const totalLen = chunkArr.reduce((sum: number, c: Float32Array) => sum + c.length, 0);
    expect(totalLen).toBe(1280);
  });

  it('drain loop captures straggler messages that arrive after stopAck', async () => {
    // After ack-done, fire two more flush messages over a few microtasks.
    // The drain loop must process them before reading session.chunks.
    const { concatenateAudioData } = await import('@waveform-playlist/core');
    vi.mocked(concatenateAudioData).mockClear();

    let stopHandled = false;
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop' && !stopHandled && mockWorkletNode.port.onmessage) {
        stopHandled = true;
        // Done arrives synchronously (resolves stopAck)
        mockWorkletNode.port.onmessage({
          data: { channels: [], channelCount: 1, done: true },
        } as MessageEvent);
        // Two stragglers queued for the drain loop to pick up
        setTimeout(() => {
          if (mockWorkletNode.port.onmessage) {
            mockWorkletNode.port.onmessage({
              data: { channels: [new Float32Array(256).fill(0.5)], channelCount: 1 },
            } as MessageEvent);
          }
        }, 6);
        setTimeout(() => {
          if (mockWorkletNode.port.onmessage) {
            mockWorkletNode.port.onmessage({
              data: { channels: [new Float32Array(256).fill(0.7)], channelCount: 1 },
            } as MessageEvent);
          }
        }, 12);
      }
    });

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 1024); // pre-stop chunk

    host.dispatchEvent = vi.fn(() => true);
    await controller.stopRecording();

    // 1024 (pre-stop) + 256 (straggler 1) + 256 (straggler 2) = 1536
    expect(concatenateAudioData).toHaveBeenCalled();
    const chunkArr = vi.mocked(concatenateAudioData).mock.calls[0][0];
    const totalLen = chunkArr.reduce((sum: number, c: Float32Array) => sum + c.length, 0);
    expect(totalLen).toBe(1536);
  });

  it('skips peak gen and DOM updates while stop is in flight', async () => {
    const { appendPeaks } = await import('@waveform-playlist/core');
    vi.mocked(appendPeaks).mockClear();

    // Defer the done so stopRecording is mid-await when our extra message arrives
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop' && mockWorkletNode.port.onmessage) {
        // Send an in-flight flush message FIRST (while stopAckResolve is set)
        queueMicrotask(() => {
          mockWorkletNode.port.onmessage!({
            data: { channels: [new Float32Array(256).fill(0.5)], channelCount: 1 },
          } as MessageEvent);
        });
        // Then send done
        queueMicrotask(() => {
          mockWorkletNode.port.onmessage!({
            data: { channels: [], channelCount: 1, done: true },
          } as MessageEvent);
        });
      }
    });

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 1024); // pre-stop — should produce peaks
    const preStopAppendCount = vi.mocked(appendPeaks).mock.calls.length;
    expect(preStopAppendCount).toBeGreaterThan(0);

    host.dispatchEvent = vi.fn(() => true);
    await controller.stopRecording();

    // The in-flight flush during stop must NOT have called appendPeaks again,
    // even though its samples ARE in the AudioBuffer (drain loop captures
    // chunks). The pre-stop count should equal the post-stop count.
    expect(vi.mocked(appendPeaks).mock.calls.length).toBe(preStopAppendCount);
    expect(host._addRecordedClip).toHaveBeenCalled();
  });

  // --- entry-guard tests ---

  it('concurrent startRecording calls create only one session (double-start guard)', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Defer worklet module load so both calls overlap in the await window
    let resolveAdd!: () => void;
    host.audioContext.audioWorklet.addModule = vi.fn(
      () =>
        new Promise<void>((r) => {
          resolveAdd = r;
        })
    );

    // Count without forwarding to the real dispatchEvent — happy-dom's
    // propagation re-invokes the patched instance method (3x per dispatch).
    const events: string[] = [];
    host.dispatchEvent = vi.fn((e: Event) => {
      events.push(e.type);
      return true;
    });

    const controller = new RecordingController(host);
    const p1 = controller.startRecording(createMockStream(), { trackId: 'track-1' });
    const p2 = controller.startRecording(createMockStream(), { trackId: 'track-1' });
    // The dynamic import() precedes addModule — wait for the deferred point
    await vi.waitFor(() => {
      expect(host.audioContext.audioWorklet.addModule).toHaveBeenCalled();
    });
    resolveAdd();
    await Promise.all([p1, p2]);

    // Exactly one capture pipeline: one source, one worklet node, one event
    expect(host.audioContext.createMediaStreamSource).toHaveBeenCalledTimes(1);
    expect(vi.mocked(AudioWorkletNode).mock.calls).toHaveLength(1);
    expect(events.filter((t) => t === 'daw-recording-start')).toHaveLength(1);
    expect(controller.isRecording).toBe(true);
    warnSpy.mockRestore();
  });

  it('concurrent stopRecording calls produce a single clip (re-entrancy guard)', async () => {
    // Defer the done ack so the second stop lands mid-handshake
    let stops = 0;
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop') {
        stops++;
        if (stops === 1) {
          setTimeout(() => {
            mockWorkletNode.port.onmessage!({
              data: { channels: [], channelCount: 1, done: true },
            } as MessageEvent);
          }, 20);
        }
      }
    });

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 1024);

    const events: string[] = [];
    host.dispatchEvent = vi.fn((e: Event) => {
      events.push(e.type);
      return true;
    });

    const s1 = controller.stopRecording();
    const s2 = controller.stopRecording();
    await Promise.all([s1, s2]);

    expect(host._addRecordedClip).toHaveBeenCalledTimes(1);
    expect(events.filter((t) => t === 'daw-recording-complete')).toHaveLength(1);
    expect(controller.isRecording).toBe(false);
  });

  it('computes the start from the live currentTime getter (the page began to play meanwhile)', async () => {
    host.currentTime = 10.0;

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    const session = controller.getSession('track-1');
    expect(session!.start).toBe(10);
  });

  // WebKit's is `interrupted` before a click.
  it.each(['suspended', 'interrupted'])(
    'resumes an AudioContext that is %s first',
    async (state) => {
      host.audioContext.state = state;
      const resumeSpy = host.audioContext.resume;

      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1' });
      simulateWorkletData('track-1', 512);

      expect(resumeSpy).toHaveBeenCalled();
      expect(controller.isRecording).toBe(true);
    }
  );

  it('a start the browser refuses is over at once, and the next one records', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = { policy: 'disallowed' };
    vi.stubGlobal(
      'navigator',
      Object.assign(Object.create(navigator), { getAutoplayPolicy: () => page.policy })
    );
    Object.assign(host.audioContext, { state: 'suspended', currentTime: 0 });
    holdTakes(host);
    const told: string[] = [];
    for (const name of ['daw-recording-start', 'daw-recording-error']) {
      host.addEventListener(name, (e: CustomEvent) =>
        told.push([name, e.detail.trackId, e.detail.error?.name].filter(Boolean).join(' '))
      );
    }
    const controller = new RecordingController(host);
    const start = () =>
      controller.startRecording(createMockStream(), { trackId: 'track-1', overdub: true });
    try {
      await start();
      expect(told).toEqual(['daw-recording-error track-1 NotAllowedError']);
      expect(controller.isRecording).toBe(false);
      expect([...host._arrangement.takeTrackIds]).toEqual([]);
      expect(host.audioContext.resume).not.toHaveBeenCalled();
      expect(host.play).not.toHaveBeenCalled();

      told.length = 0;
      page.policy = 'allowed';
      await start();
      expect(told).toEqual(['daw-recording-start track-1']);
      expect(host.audioContext.resume).toHaveBeenCalledTimes(1);
      expect(host.play).toHaveBeenCalledTimes(1);
      expect(controller.isRecording).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // Tone.js's: Firefox answers for the browser's own context inside it only.
  it("asks about the browser's context where the adapter's is a wrapper that has run", async () => {
    const inside = { state: 'suspended', currentTime: 3 };
    const getAutoplayPolicy = (context: unknown) => {
      if (context !== inside) throw new TypeError('not an AudioContext');
      return 'disallowed';
    };
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { getAutoplayPolicy }));
    Object.assign(host.audioContext, { ...inside, _nativeAudioContext: inside });
    const told: string[] = [];
    host.addEventListener('daw-recording-error', ({ detail }: any) => told.push(detail.error.name));
    try {
      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1' });
      expect(told).toEqual(['NotAllowedError']);
      expect(host.audioContext.resume).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('asks the browser and resumes in the task of the press', () => {
    const asked: string[] = [];
    const getAutoplayPolicy = () => {
      asked.push('asked');
      return 'allowed';
    };
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { getAutoplayPolicy }));
    Object.assign(host.audioContext, { state: 'suspended', currentTime: 0 });
    host.audioContext.resume.mockImplementation(async () => void asked.push('resumed'));
    try {
      void new RecordingController(host).startRecording(createMockStream(), { trackId: 'track-1' });
      expect(asked).toEqual(['asked', 'resumed']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('labels the recorded AudioBuffer with the capture-time context rate (#576)', async () => {
    const { createAudioBuffer } = await import('@waveform-playlist/core');
    vi.mocked(createAudioBuffer).mockClear();
    // Capture context runs at 44100 while the editor-space rate says 48000.
    host.audioContext.sampleRate = 44100;
    host.effectiveSampleRate = 48000;

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 44100);

    host.dispatchEvent = vi.fn(() => true);
    await controller.stopRecording();

    // Labeling with the stale editor rate plays the take ~8.9% off-speed.
    expect(vi.mocked(createAudioBuffer).mock.calls[0][2]).toBe(44100);
  });

  it('appends live-preview peaks at renderSamplesPerPixel (beats-mode alignment, #577)', async () => {
    const { appendPeaks } = await import('@waveform-playlist/core');
    vi.mocked(appendPeaks).mockClear();
    // On even bars the render scale is derived from the zoom and the bpm and
    // differs from the raw samplesPerPixel property.
    host.samplesPerPixel = 1024;
    host.renderSamplesPerPixel = 512;

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 512);

    expect(vi.mocked(appendPeaks).mock.calls[0][2]).toBe(512);
  });

  it.each([
    [2, 48000, 1],
    [1.5, 48000, 1],
    [2.5, 48000, 3],
    [3, 48000, 3],
    // A line of 1.96 samples of the take, though 2 samples of the view are 2.18.
    [1.8, 44100, 1],
    [1.9, 44100, 2],
  ])('at a zoom of %d and a view at %i Hz a peak is %i samples', async (zoom, rate, scale) => {
    const { appendPeaks } = await import('@waveform-playlist/core');
    vi.mocked(appendPeaks).mockClear();
    Object.assign(host, { _exactSpp: zoom, renderSamplesPerPixel: Math.ceil(zoom) });
    host.effectiveSampleRate = rate;
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 512);
    expect(vi.mocked(appendPeaks).mock.calls[0][2]).toBe(scale);
    expect(controller.getSession('track-1')!.peaksScale).toBe(scale);
  });

  it("cuts the peaks at the capture's rate when an adapter of another rate is set during the take", async () => {
    const { appendPeaks, concatenateAudioData } = await import('@waveform-playlist/core');
    vi.mocked(appendPeaks).mockClear();
    vi.mocked(concatenateAudioData).mockReturnValueOnce(new Float32Array(48000).fill(0.5));
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 24000);
    expect(vi.mocked(appendPeaks).mock.calls[0][2]).toBe(1024);

    host.effectiveSampleRate = 44100;
    host.requestUpdate.mockClear();
    simulateWorkletData('track-1', 24000);
    // Those so far are cut again, from the audio.
    const scale = Math.floor((1024 * 48000) / 44100);
    expect(controller.getSession('track-1')!.peaks[0].length / 2).toBe(Math.ceil(48000 / scale));
    expect(host.requestUpdate).toHaveBeenCalled();

    const waveform = addPreviewWaveform();
    host.requestUpdate.mockClear();
    simulateWorkletData('track-1', 128);
    // The editor draws them, fitted; the element is not given them as cut.
    expect(waveform.setPeaksQuiet).not.toHaveBeenCalled();
    expect(waveform.peaks).toBeNull();
    expect(vi.mocked(appendPeaks).mock.lastCall![2]).toBe(scale);
    // Once per pixel of its own: 48128 samples are 43.18 of them, 49000 are
    // 43.96 (47.85 counted at the take's rate) and 49060 are 44.02.
    simulateWorkletData('track-1', 872);
    expect(host.requestUpdate).not.toHaveBeenCalled();
    simulateWorkletData('track-1', 60);
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
  });

  it('the drawn waveform leaves out what was heard late, as the preview does', async () => {
    holdTakes(host);
    const { appendPeaks } = await import('@waveform-playlist/core');
    const samples = (count: number) => Int16Array.from({ length: count * 2 }, (_, i) => i);
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    playHeardLate(host, 0, 2048 / 48000);
    const waveform = addPreviewWaveform();
    vi.mocked(appendPeaks).mockReturnValueOnce(samples(4));
    simulateWorkletData('track-1', 4096);
    expect(controller.getSession('track-1')!.latencySamples).toBe(2048);
    expect([...(waveform.peaks as Int16Array)]).toEqual([4, 5, 6, 7]);
    vi.mocked(appendPeaks).mockReturnValueOnce(samples(5));
    host.requestUpdate.mockClear();
    simulateWorkletData('track-1', 1024);
    expect([...waveform.setPeaksQuiet.mock.lastCall![0]]).toEqual([4, 5, 6, 7, 8, 9]);
    expect(waveform.updatePeaks).toHaveBeenLastCalledWith(1, 3);
    expect(host.requestUpdate).toHaveBeenCalledTimes(1); // a pixel wider
  });

  it('the drawn waveform is empty during a count-in, and gets all of the take from its bar on', async () => {
    holdTakes(host);
    const { appendPeaks } = await import('@waveform-playlist/core');
    const samples = (count: number) => Int16Array.from({ length: count * 2 }, (_, i) => i);
    host.audioContext.currentTime = 20;
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    const engine = playHeardLate(host, 0, 1100 / 48000);
    const adapterPosition = vi.fn(() => 0);
    (engine as any)._adapter.getCurrentTime = adapterPosition;
    const waveform = addPreviewWaveform();
    const arrives = (blocks: number, total: number) => {
      vi.mocked(appendPeaks).mockReturnValueOnce(samples(total));
      host.audioContext.currentTime = 20 + (total * 1024) / 48000;
      const channels = [new Float32Array(blocks * 1024)];
      mockWorkletNode.port.onmessage({ data: { channels, startTime: 20 } } as MessageEvent);
    };
    host.requestUpdate.mockClear();
    arrives(2, 2);
    arrives(1, 3);
    expect([...(waveform.peaks as Int16Array)]).toEqual([]);
    expect(host.requestUpdate).not.toHaveBeenCalled();
    // The count-in was two blocks long; the third, and a little of the next, is the latency.
    adapterPosition.mockReturnValue((3 * 1024) / 48000);
    arrives(2, 5);
    expect([...(waveform.peaks as Int16Array)]).toEqual([6, 7, 8, 9]);
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
    expect(waveform.updatePeaks).not.toHaveBeenCalled();
  });

  it('asks for a render when the browser knows the latency: the preview gets narrower', async () => {
    holdTakes(host);
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 8192);
    playHeardLate(host, 0, 2048 / 48000);
    host.requestUpdate.mockClear();
    simulateWorkletData('track-1', 128);
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
    simulateWorkletData('track-1', 128);
    expect(host.requestUpdate).toHaveBeenCalledTimes(1); // as wide as before
  });

  it('cuts the peaks again when the zoom changes during the take', async () => {
    const { concatenateAudioData } = await import('@waveform-playlist/core');
    vi.mocked(concatenateAudioData).mockReturnValueOnce(new Float32Array(2048));
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 1024);
    host.renderSamplesPerPixel = 512;
    simulateWorkletData('track-1', 1024);
    const { peaks } = controller.getSession('track-1')!;
    expect(peaks[0].length / 2).toBe(4);
    // The drawn waveform is given all of them, not the new ones only.
    const waveform = addPreviewWaveform();
    simulateWorkletData('track-1', 128);
    expect(waveform.peaks).toEqual(peaks[0]);
    expect(waveform.setPeaksQuiet).not.toHaveBeenCalled();
  });

  it('saves the whole take when the editor leaves the page mid-recording', async () => {
    const { concatenateAudioData } = await import('@waveform-playlist/core');
    vi.mocked(concatenateAudioData).mockClear();
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 512);
    // The page was busy: more audio is on its way when the editor leaves.
    mockWorkletNode.port.postMessage = vi.fn(() => {
      setTimeout(() => simulateWorkletData('track-1', 700));
      setTimeout(() =>
        mockWorkletNode.port.onmessage?.({
          data: { channels: [new Float32Array(100)], done: true },
        } as MessageEvent)
      );
    });
    // The editor lets go of its adapter as it leaves.
    const { audioContext } = host;

    const events: CustomEvent[] = [];
    host.dispatchEvent = vi.fn((e: Event) => {
      if (e instanceof CustomEvent) events.push(e);
      return true;
    });

    controller.hostDisconnected();
    Object.defineProperty(host, 'audioContext', {
      configurable: true,
      get() {
        throw new Error('no adapter');
      },
    });
    await controller.stopRecording();

    // The event also resets a record button in a still-connected
    // <daw-transport> (#578).
    expect(events.map((e) => [e.type, e.detail.trackId])).toEqual([
      ['daw-recording-complete', 'track-1'],
    ]);
    expect(host._addRecordedClip).toHaveBeenCalledTimes(1);
    expect(mockSource.disconnect).toHaveBeenCalledTimes(1);
    const chunks = vi.mocked(concatenateAudioData).mock.lastCall![0];
    expect(chunks.map((chunk) => chunk.length)).toEqual([512, 700, 100]);
    const { createAudioBuffer } = await import('@waveform-playlist/core');
    expect(vi.mocked(createAudioBuffer).mock.lastCall![0]).toBe(audioContext);
  });

  it('drops the late audio of a take that is over, also with a new take on its track', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    const late = mockWorkletNode.port.onmessage;
    simulateWorkletData('track-1', 512);
    await controller.stopRecording();
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    const { appendPeaks } = await import('@waveform-playlist/core');
    vi.mocked(appendPeaks).mockClear();
    late({ data: { channels: [new Float32Array(700)] } } as MessageEvent);
    // Nor is it drawn on the new one's preview.
    expect(appendPeaks).not.toHaveBeenCalled();
    expect(controller.getSession('track-1')!.totalSamples).toBe(0);
  });

  it('a take that is being stopped as the editor leaves the page is saved once', async () => {
    // The worklet never answers the stop.
    mockWorkletNode.port.postMessage = vi.fn();
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 512);
    vi.useFakeTimers();
    try {
      const stopped = controller.stopRecording();
      expect(host._addRecordedClip).not.toHaveBeenCalled();
      controller.hostDisconnected();
      // It has what arrived; a worklet that does not answer (a closed context)
      // is waited for no longer than on any stop.
      await vi.advanceTimersByTimeAsync(1500);
      expect(host._addRecordedClip).toHaveBeenCalledTimes(1);
      await vi.runAllTimersAsync();
      await stopped;
      expect(host._addRecordedClip).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a listener of the complete event that takes the editor off the page: one take', async () => {
    const controller = new RecordingController(host);
    const complete = vi.fn(() => controller.hostDisconnected());
    host.addEventListener('daw-recording-complete', complete);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 512);
    await controller.stopRecording();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(host._addRecordedClip).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the output latency the app gave', { outputLatency: 0.05 }, 0.15],
    ['its round trip, beside the look-ahead', { outputLatency: 0.2, roundTripLatency: 0.05 }, 0.15],
    ['a round trip of 0: the look-ahead alone', { roundTripLatency: 0 }, 0.1],
  ])('skips %s', async (_name, given, skipped) => {
    holdTakes(host);
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    playHeardLate(host, 0.1, 0.02, given);
    const completed = new Promise<DawRecordingCompleteDetail>((resolve) => {
      host.addEventListener('daw-recording-complete', (e: CustomEvent) => resolve(e.detail));
    });
    simulateWorkletData('track-1', 48000);
    // The preview leaves out what the clip skips.
    expect(controller.getSession('track-1')!.latencySamples).toBe(Math.floor(skipped * 48000));
    await controller.stopRecording();
    const { offset, duration } = await completed;
    expect([offset * 48000, duration * 48000]).toEqual([
      Math.floor(skipped * 48000),
      48000 - Math.floor(skipped * 48000),
    ]);
  });

  it.each([
    ['nothing given', {}, { roundTripLatency: 0.3 }, 0.1],
    ['0 given', { outputLatency: 0 }, { roundTripLatency: 0.3 }, 0.1],
    ['a round trip taken away', { roundTripLatency: 0.05 }, { roundTripLatency: undefined }, 0.15],
  ])(
    '%s, changed while the browser still says 0: the take keeps what it began with',
    async (_name, given, later, skipped) => {
      holdTakes(host);
      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1' });
      const adapter = { ...given };
      playHeardLate(host, 0.1, 0, adapter);
      Object.assign(adapter, later);
      simulateWorkletData('track-1', 48000);
      const { latencySamples } = controller.getSession('track-1')!;
      expect(latencySamples).toBe(Math.floor(skipped * 48000));
      await controller.stopRecording();
    }
  );

  // --- the take's mute (#843). Punch-in replaces what the take overlaps, so
  // the recorded-over track must not play under the take: the controller
  // puts it on the arrangement (`_addTake`), which mutes the track outside the
  // undo history and leaves the stored mute alone, and takes it off once on
  // every path a session ends.
  describe('the take on the arrangement (#1294)', () => {
    /** A host on an arrangement whose `takes` are followed as the editor does. */
    function onArrangement() {
      const arrangement = createArrangement({
        tracks: [{ ...createTrack({ name: 'T', clips: [] }), id: 'track-1' }],
      });
      host._addTake = vi.fn((take: RecordingTake) => arrangement.addTake(take));
      const events: string[] = [];
      for (const name of ['start', 'complete', 'error']) {
        host.addEventListener('daw-recording-' + name, () => events.push(name));
      }
      return { arrangement, events, controller: new RecordingController(host) };
    }
    const start = (controller: RecordingController, overdub = false) =>
      controller.startRecording(createMockStream(), { trackId: 'track-1', overdub });
    beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));

    it('a stop from a listener as it is added cancels the start, and the next one begins', async () => {
      const { arrangement, events, controller } = onArrangement();
      const unsubscribe = arrangement.subscribe(() => void arrangement.takes[0]?.stop());
      await start(controller, true);
      unsubscribe();
      expect(events).toEqual(['error']);
      expect(arrangement.takes).toEqual([]);
      expect(controller.isRecording).toBe(false);
      expect(host.play).not.toHaveBeenCalled();
      await start(controller);
      expect(arrangement.takes).toHaveLength(1);
    });

    it('a stop from a listener as it begins to record ends it: no playback starts', async () => {
      const { arrangement, events, controller } = onArrangement();
      arrangement.subscribe(() => {
        const [take] = arrangement.takes;
        if (take?.phase.getSnapshot() === 'recording') void take.stop();
      });
      await start(controller, true);
      await vi.waitFor(() => expect(controller.isRecording).toBe(false));
      expect(events).toEqual(['start', 'error']); // no audio had come
      expect(host.play).not.toHaveBeenCalled();
    });

    it('stop() on a take that is over does not reach the next one', async () => {
      const { arrangement, controller } = onArrangement();
      const over: RecordingTake[] = [];
      const ends: (() => unknown)[] = [
        () => controller.stopRecording(),
        () => {
          controller.hostDisconnected();
          controller.hostConnected();
          return controller.stopRecording();
        },
      ];
      for (const end of ends) {
        await start(controller);
        over.push(arrangement.takes[0]);
        await end();
      }
      await start(controller);
      for (const take of over) {
        expect(take.stop()).toBe(take.stop());
        await take.stop();
      }
      expect(controller.isRecording).toBe(true);
      expect(arrangement.takes).toHaveLength(1);
    });

    it('a start that is cancelled during a retake on its track leaves the retake', async () => {
      const { arrangement, controller } = onArrangement();
      let release = () => {};
      host.audioContext.audioWorklet.addModule = vi.fn(
        () => new Promise<void>((resolve) => (release = resolve))
      );
      const first = start(controller);
      await vi.waitFor(() => expect(host.audioContext.audioWorklet.addModule).toHaveBeenCalled());
      const releaseFirst = release;
      await controller.stopRecording();
      const second = start(controller);
      await vi.waitFor(() =>
        expect(host.audioContext.audioWorklet.addModule).toHaveBeenCalledTimes(2)
      );
      releaseFirst();
      await first;
      // The first start's end must not take the second one's place.
      expect(controller.isRecording).toBe(true);
      await controller.stopRecording();
      expect(arrangement.takes).toEqual([]);
      release();
      await second;
      expect(controller.isRecording).toBe(false);
    });

    it.each(['cancelled', 'cut off'])(
      'a take that is %s is told as ending before it leaves',
      async (how) => {
        const { arrangement, controller } = onArrangement();
        if (how === 'cancelled') {
          host.audioContext.audioWorklet.addModule = vi.fn(() => new Promise<void>(() => {}));
          void start(controller);
          await vi.waitFor(() => expect(arrangement.takes).toHaveLength(1));
        } else await start(controller);
        const phases: string[] = [];
        const [take] = arrangement.takes;
        take.phase.subscribe(() => phases.push(take.phase.getSnapshot()));
        controller.hostDisconnected();
        expect(phases).toEqual(['stopping']);
        expect(arrangement.takes).toEqual([]);
      }
    );

    it('stopRecording() resolves once the clip is on its track', async () => {
      const { controller } = onArrangement();
      let added = false;
      host._addRecordedClip = vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        added = true;
      });
      await start(controller);
      simulateWorkletData();
      await controller.stopRecording();
      expect(added).toBe(true);
    });
  });

  describe("the take's mute (#843)", () => {
    const SET_THEN_CLEARED = [
      ['track-1', true],
      ['track-1', false],
    ];

    /** The host's `_addTake`, with the mute an arrangement derives from the take. */
    function takeMutes() {
      const calls: [string, boolean][] = [];
      const removed = vi.fn();
      host._addTake = vi.fn((take: RecordingTake) => {
        const stop = take.phase.subscribe((phase) => {
          if (phase === 'recording') calls.push([take.trackId, true]);
        });
        return () => {
          stop();
          removed();
          if (calls.some(([id]) => id === take.trackId)) calls.push([take.trackId, false]);
        };
      });
      return { calls, removed };
    }

    it('a take a listener stops as it is added is taken off, and captures nothing', async () => {
      const removed = vi.fn();
      host._addTake = vi.fn((take: RecordingTake) => {
        void take.stop();
        return removed;
      });
      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1' });
      expect(removed).toHaveBeenCalledTimes(1);
      expect(controller.isRecording).toBe(false);
    });

    it('a take mutes its track before overdub playback starts', async () => {
      const { calls } = takeMutes();
      let mutedAtPlay: unknown = null;
      host.play = vi.fn(async () => {
        mutedAtPlay = [...calls];
      });
      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1', overdub: true });
      expect(mutedAtPlay).toEqual([['track-1', true]]);
    });

    type Teardown = {
      name: string;
      options?: Record<string, unknown>;
      before?: () => Promise<void> | void;
      end: (controller: RecordingController) => Promise<void> | void;
    };
    const teardowns: Teardown[] = [
      {
        name: 'a take that is saved',
        end: async (controller) => {
          simulateWorkletData('track-1');
          await controller.stopRecording();
          expect(host._addRecordedClip).toHaveBeenCalled();
        },
      },
      {
        name: 'a take the app keeps (preventDefault)',
        before: () => {
          host.addEventListener('daw-recording-complete', (e: Event) => e.preventDefault());
        },
        end: async (controller) => {
          simulateWorkletData('track-1');
          await controller.stopRecording();
          expect(host._addRecordedClip).not.toHaveBeenCalled();
        },
      },
      {
        name: 'no audio captured',
        end: (controller) => controller.stopRecording(),
      },
      {
        name: 'a take too short for its latency',
        before: () => {
          // On the arrangement too, whose playback it is heard with.
          const mutes = host._addTake;
          host._addTake = vi.fn((take: RecordingTake) => {
            const removers = [host._arrangement.addTake(take), mutes(take)];
            return () => removers.forEach((remove) => remove());
          });
        },
        end: async (controller) => {
          playHeardLate(host, 0, 0.02, { roundTripLatency: 2 }); // longer than what is captured
          simulateWorkletData('track-1');
          await controller.stopRecording();
          expect(host._addRecordedClip).not.toHaveBeenCalled();
        },
      },
      {
        name: 'a finalize that throws',
        end: async (controller) => {
          simulateWorkletData('track-1');
          const { concatenateAudioData } = await import('@waveform-playlist/core');
          vi.mocked(concatenateAudioData).mockImplementationOnce(() => {
            throw new Error('allocation failed');
          });
          await controller.stopRecording();
        },
      },
      {
        name: 'a clip insertion that throws',
        before: () => {
          host._addRecordedClip = vi.fn(() => {
            throw new Error('insert failed');
          });
        },
        end: async (controller) => {
          simulateWorkletData('track-1');
          await controller.stopRecording();
          expect(host._addRecordedClip).toHaveBeenCalled();
        },
      },
      {
        name: 'the editor disconnects',
        end: (controller) => {
          controller.hostDisconnected();
          return controller.stopRecording();
        },
      },
      {
        name: 'an overdub start that fails after the take mutes its track',
        options: { overdub: true },
        before: () => {
          host.play = vi.fn(() => Promise.reject(new Error('play failed')));
        },
        end: () => {},
      },
    ];

    it.each(teardowns)("$name clears the take's mute once", async ({ options, before, end }) => {
      const { calls, removed } = takeMutes();
      await before?.();
      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1', ...options });
      await end(controller);

      expect(controller.isRecording).toBe(false);
      expect(calls).toEqual(SET_THEN_CLEARED);
      expect(removed).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['no audio captured', 'No audio data captured'],
      [
        'a take too short for its latency',
        'Recording was too short to save. Try recording for longer.',
      ],
      ['a finalize that throws', 'allocation failed'],
      [
        'a clip insertion that throws',
        'The recording on "track-1" could not be saved: the track does not take it.',
      ],
    ])('%s is announced as a failure, and not also as stopped', async (name, message) => {
      const { before, end } = teardowns.find((teardown) => teardown.name === name)!;
      holdTakes(host);
      if (name.startsWith('a clip insertion')) await before?.();
      const release = vi.fn();
      const say = vi.fn();
      const stop = announceArrangement(host._arrangement, {
        ...createAnnouncer(),
        say,
        hold: () => release,
      });
      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1' });
      expect(release).not.toHaveBeenCalled();
      await end(controller);
      expect(release).toHaveBeenCalledTimes(1);
      const said = say.mock.calls.filter(([what]) => what !== 'recordingStarted');
      expect(said.map(([what, facts]) => [what, facts().error.message])).toEqual([
        ['recordingFailed', message],
      ]);
      stop();
    });

    it('a start cancelled before its session exists mutes nothing', async () => {
      const { calls, removed } = takeMutes();
      const controller = new RecordingController(host);
      const startPromise = controller.startRecording(createMockStream(), { trackId: 'track-1' });
      await controller.stopRecording('track-1');
      await startPromise;
      expect(calls).toEqual([]);
      expect(removed).toHaveBeenCalledTimes(1);
    });

    // Takes run one at a time (#1050), so two tracks are muted in turn.
    it('each take mutes its own track and clears only that one', async () => {
      // A worklet node per session, each acknowledging its own stop.
      vi.stubGlobal(
        'AudioWorkletNode',
        vi.fn(function () {
          const node: any = {
            port: {
              onmessage: null,
              postMessage: vi.fn((msg: { command?: string }) => {
                if (msg?.command === 'stop' && node.port.onmessage) {
                  node.port.onmessage({ data: { channels: [], channelCount: 1, done: true } });
                }
              }),
            },
            disconnect: vi.fn(),
          };
          return node;
        })
      );
      const { calls } = takeMutes();
      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1' });
      expect(calls).toEqual([['track-1', true]]);

      await controller.stopRecording('track-1');
      expect(calls).toEqual([
        ['track-1', true],
        ['track-1', false],
      ]);

      await controller.startRecording(createMockStream(), { trackId: 'track-2' });
      expect(calls.slice(2)).toEqual([['track-2', true]]);
      expect(controller.getSession('track-2')).toBeDefined();

      await controller.stopRecording('track-2');
      expect(calls.slice(3)).toEqual([['track-2', false]]);
    });

    describe('with a real engine', () => {
      function makeEngine() {
        const adapter = {
          audioContext: host.audioContext,
          setTracks: vi.fn(),
          updateTrack: vi.fn(),
          setTempo: vi.fn(),
          play: vi.fn(),
          pause: vi.fn(),
          stop: vi.fn(),
          seek: vi.fn(),
          setTrackVolume: vi.fn(),
          setTrackMute: vi.fn(),
          setTrackSolo: vi.fn(),
          setTrackPan: vi.fn(),
          init: vi.fn().mockResolvedValue(undefined),
          dispose: vi.fn(),
          isPlaying: vi.fn().mockReturnValue(false),
        };
        const arrangement = createArrangement({});
        host._addTake = (take: RecordingTake) => arrangement.addTake(take);
        const engine = new EditorEngine({
          adapter: adapter as any,
          sampleRate: 48000,
          arrangement,
        });
        engine.setTracks([{ ...createTrack({ name: 'A' }), id: 'track-1' }]);
        return { engine, adapter };
      }
      const mutedOf = (engine: EditorEngine) =>
        engine.getState().tracks.find((t) => t.id === 'track-1')?.muted;

      it('a take plays its track muted and makes no undo step', async () => {
        const { engine, adapter } = makeEngine();
        expect(engine.canUndo).toBe(false);
        const controller = new RecordingController(host);

        await controller.startRecording(createMockStream(), { trackId: 'track-1' });
        expect(mutedOf(engine)).toBe(true);
        expect(adapter.setTrackMute).toHaveBeenLastCalledWith('track-1', true);
        expect(engine.canUndo).toBe(false);

        simulateWorkletData('track-1');
        await controller.stopRecording();
        expect(mutedOf(engine)).toBe(false);
        expect(adapter.setTrackMute).toHaveBeenLastCalledWith('track-1', false);
        // The take's clip goes through the mocked _addRecordedClip, so the
        // only history the take's mute could have made is none.
        expect(engine.canUndo).toBe(false);
      });

      it('a mute changed during a take stays after it', async () => {
        const { engine } = makeEngine();
        const controller = new RecordingController(host);
        await controller.startRecording(createMockStream(), { trackId: 'track-1' });

        engine.setTrackMute('track-1', true); // the user mutes the track mid-take
        simulateWorkletData('track-1');
        await controller.stopRecording();

        expect(mutedOf(engine)).toBe(true);
        // The user's mute is the one step; undoing it unmutes the track.
        expect(engine.canUndo).toBe(true);
        engine.undo();
        expect(mutedOf(engine)).toBe(false);
        expect(engine.canUndo).toBe(false);
      });
    });
  });
});
