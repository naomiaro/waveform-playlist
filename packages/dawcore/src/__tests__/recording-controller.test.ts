import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installSpecs } from '../../../../scripts/build/install-specs.mjs';

// What each dawcore hint names (#884): a caret on the version in the manifests
// where dawcore's peer floor admits it, else the peer range; playout (no peer) a caret.
const specs = installSpecs('dawcore', ['@waveform-playlist/playout']);

// Mock dependencies
vi.mock('@waveform-playlist/worklets', () => ({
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

import { RecordingController } from '../controllers/recording-controller';
import { EditorEngine } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';

function createMockHost() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return Object.assign(el, {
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
    effectiveSampleRate: 48000,
    _addRecordedClip: vi.fn(),
    play: vi.fn(() => Promise.resolve()),
    stop: vi.fn(),
    _selectedTrackId: 'track-1',
    currentTime: 0,
  }) as any;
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
    host._selectedTrackId = 'track-2';
    await controller.startRecording(createMockStream(), { trackId: 'track-2' });

    expect(host.audioContext.audioWorklet.addModule).toHaveBeenCalledTimes(1);
  });

  it('startRecording warns and returns when no trackId', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const controller = new RecordingController(host);
    host._selectedTrackId = null;

    await controller.startRecording(createMockStream());

    expect(controller.isRecording).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('No track selected'));
    warnSpy.mockRestore();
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
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to start recording'));
    warnSpy.mockRestore();
  });

  it('playback that fails while the overdub take runs ends it with an error', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    host.play = vi.fn(() => Promise.reject(new Error('play failed')));
    const errors: string[] = [];
    host.addEventListener('daw-recording-error', (e: Event) =>
      errors.push((e as CustomEvent).detail.trackId)
    );
    const controller = new RecordingController(host);

    await controller.startRecording(createMockStream(), { trackId: 'track-1', overdub: true });

    expect(errors).toEqual(['track-1']);
    expect(controller.isRecording).toBe(false);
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

  it('uses an explicit start (seconds) from options', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), {
      trackId: 'track-1',
      start: 1.25,
    });

    const session = controller.getSession('track-1');
    expect(session!.start).toBe(1.25);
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
      undefined // clipName (none provided)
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
      'Take 1'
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

    // Must resolve (error surfaces via the event, matching the existing
    // no-audio / too-short error-path convention), not reject.
    await expect(controller.stopRecording()).resolves.toBeUndefined();

    expect(controller.isRecording).toBe(false);
    expect(mockSource.disconnect).toHaveBeenCalled();
    expect(events).toContain('daw-recording-error');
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

  it('a stop during the start window resolves only after the start has aborted, so an immediate retake succeeds', async () => {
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

    let stopResolved = false;
    const stopPromise = controller.stopRecording()!.then(() => {
      stopResolved = true;
    });
    await new Promise<void>((r) => setTimeout(r, 10));
    // The in-flight start hasn't aborted yet — a resolved stop here lets
    // `await stop(); start()` hit the still-held _starting guard (lost retake).
    expect(stopResolved).toBe(false);

    releaseModuleLoad();
    await stopPromise;
    await startPromise;

    // Retake immediately after the awaited stop must succeed
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    expect(controller.isRecording).toBe(true);
    expect(controller.getSession('track-1')).toBeTruthy();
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

  it('does not dispatch daw-recording-error when clip insertion throws after daw-recording-complete fired', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1');

    host._addRecordedClip = vi.fn(() => {
      throw new Error('carve failed');
    });
    const events: string[] = [];
    host.dispatchEvent = vi.fn((e: CustomEvent) => {
      events.push(e.type);
      return true;
    });

    await controller.stopRecording();

    // The take was already delivered via daw-recording-complete — a trailing
    // daw-recording-error for the same take would contradict it.
    expect(events).toContain('daw-recording-complete');
    expect(events).not.toContain('daw-recording-error');
    expect(controller.isRecording).toBe(false);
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

  it('records without error when the host has no engine', async () => {
    host._engine = null;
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
      const stop = vi.spyOn(controller, 'stopRecording');
      track.dispatchEvent(new Event('ended'));
      expect(stop).toHaveBeenCalledWith('track-1');
    });

    it("after a stop, the old stream's 'ended' does not stop the next take on that track", async () => {
      const controller = new RecordingController(host);
      const first = liveStream();
      await controller.startRecording(first.stream, { trackId: 'track-1' });
      await controller.stopRecording('track-1');
      await controller.startRecording(liveStream().stream, { trackId: 'track-1' });
      const stop = vi.spyOn(controller, 'stopRecording');
      first.track.dispatchEvent(new Event('ended'));
      expect(stop).not.toHaveBeenCalled();
    });

    it("after a teardown, the old stream's 'ended' does not stop the next take on that track", async () => {
      const controller = new RecordingController(host);
      const first = liveStream();
      await controller.startRecording(first.stream, { trackId: 'track-1' });
      controller.hostDisconnected();
      controller.hostConnected();
      await controller.startRecording(liveStream().stream, { trackId: 'track-1' });
      const stop = vi.spyOn(controller, 'stopRecording');
      first.track.dispatchEvent(new Event('ended'));
      expect(stop).not.toHaveBeenCalled();
    });
  });

  it('cleans up all sessions on hostDisconnected', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    controller.hostDisconnected();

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

  it('dispatches actionable error when @waveform-playlist/worklets is missing', async () => {
    // Force worklet re-import by clearing the cached context
    const controller = new RecordingController(host);
    // Mock dynamic import to simulate missing optional peer dep
    vi.doMock('@waveform-playlist/worklets', () => {
      throw new Error('Cannot find module');
    });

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
    expect(String(errorEvent!.detail.error)).toContain(
      `npm install "${specs['@waveform-playlist/worklets']}"`
    );

    // Restore the original mock for subsequent tests
    vi.doMock('@waveform-playlist/worklets', () => ({
      addRecordingWorkletModule: vi.fn(async (addModule: (url: string) => Promise<void>) => {
        await addModule('blob:mock-recording-processor');
      }),
    }));
  });

  // --- _onWorkletMessage tests ---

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
    // Set up latency: outputLatency=0.01s (no Tone.js lookAhead)
    host.audioContext.outputLatency = 0.01;
    host._addRecordedClip = vi.fn();

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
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
      undefined // clipName
    );
  });

  it('dispatches error when recording too short for latency compensation', async () => {
    // Latency of 0.5s matches 0.5s recording — no usable samples
    host.audioContext.outputLatency = 0.5;
    // Mock createAudioBuffer to return a buffer matching the short recording
    const { createAudioBuffer } = await import('@waveform-playlist/core');
    vi.mocked(createAudioBuffer).mockReturnValueOnce({
      length: 24000,
      sampleRate: 48000,
      numberOfChannels: 1,
    } as any);

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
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
    host.audioContext.outputLatency = 0.02;

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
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

  it('zero latency passes an offset of 0', async () => {
    host.audioContext.outputLatency = 0;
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
      0, // zero latency
      undefined // clipName
    );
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

  it('stopRecording from paused state skips the await', async () => {
    // postMessage that does NOT auto-ack proves we don't wait for the
    // terminal flush — pause already drained the partial buffer.
    mockWorkletNode.port.postMessage = vi.fn();

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 1024);

    controller.pauseRecording(); // flips controller._isPaused = true
    expect(controller.isPaused).toBe(true);

    host.dispatchEvent = vi.fn(() => true);
    const start = Date.now();
    await controller.stopRecording();
    const elapsed = Date.now() - start;

    // Should resolve immediately, not wait for the safety timeout
    expect(elapsed).toBeLessThan(50);
    expect(host._addRecordedClip).toHaveBeenCalled();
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

  it('stopping flag blocks pauseRecording / resumeRecording', async () => {
    // Defer the done so stopRecording stays mid-flight when we attempt
    // pause/resume. Verifies session.stopping prevents state corruption
    // (would otherwise dispatch events for a session about to be deleted).
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop' && mockWorkletNode.port.onmessage) {
        setTimeout(() => {
          mockWorkletNode.port.onmessage!({
            data: { channels: [], channelCount: 1, done: true },
          } as MessageEvent);
        }, 20);
      }
    });

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 512);

    const events: string[] = [];
    host.dispatchEvent = vi.fn((e: Event) => {
      events.push(e.type);
      return true;
    });

    // Begin stop; while it's in flight, attempt pause + resume
    const stopPromise = controller.stopRecording();
    controller.pauseRecording();
    controller.resumeRecording();

    await stopPromise;

    // Neither daw-recording-pause nor daw-recording-resume should fire
    // for the stopping session.
    expect(events).not.toContain('daw-recording-pause');
    expect(events).not.toContain('daw-recording-resume');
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

  it('paused stop still drains in-transit flush messages', async () => {
    const { concatenateAudioData } = await import('@waveform-playlist/core');
    vi.mocked(concatenateAudioData).mockClear();

    // Simulate the pause-time flush still being in transit when stop is
    // called: it arrives a few ms after the stop command is posted.
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop') {
        setTimeout(() => {
          if (mockWorkletNode.port.onmessage) {
            mockWorkletNode.port.onmessage({
              data: { channels: [new Float32Array(256).fill(0.4)], channelCount: 1 },
            } as MessageEvent);
          }
        }, 6);
      }
    });

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 1024);
    controller.pauseRecording();

    host.dispatchEvent = vi.fn(() => true);
    await controller.stopRecording();

    // 1024 pre-pause + 256 in-transit pause flush
    const chunkArr = vi.mocked(concatenateAudioData).mock.calls[0][0];
    const totalLen = chunkArr.reduce((sum: number, c: Float32Array) => sum + c.length, 0);
    expect(totalLen).toBe(1280);
  });

  it('pause state does not leak into the next session after disposal', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    controller.pauseRecording();
    expect(controller.isPaused).toBe(true);

    controller.hostDisconnected();

    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    expect(controller.isPaused).toBe(false);
  });

  it('computes the start from the live currentTime getter (punch-in during playback)', async () => {
    // Live playhead is at 10s; the cached private field lags at 0 (it is only
    // written on pause/stop/seek). Punch-in must use the live value.
    host.currentTime = 10.0;
    host._currentTime = 0;

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });

    const session = controller.getSession('track-1');
    expect(session!.start).toBe(10);
  });

  it('resumes a suspended AudioContext before recording starts', async () => {
    host.audioContext.state = 'suspended';
    const resumeSpy = host.audioContext.resume;

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 512);

    expect(resumeSpy).toHaveBeenCalled();
    expect(controller.isRecording).toBe(true);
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
    // In beats mode the render scale is derived from ticksPerPixel/bpm and
    // differs from the raw samplesPerPixel property.
    host.samplesPerPixel = 1024;
    host.renderSamplesPerPixel = 512;

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 512);

    expect(vi.mocked(appendPeaks).mock.calls[0][2]).toBe(512);
  });

  it('dispatches daw-recording-error when the editor is disposed mid-recording (#578)', async () => {
    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), { trackId: 'track-1' });
    simulateWorkletData('track-1', 512);

    const events: CustomEvent[] = [];
    host.dispatchEvent = vi.fn((e: Event) => {
      if (e instanceof CustomEvent) events.push(e);
      return true;
    });

    controller.hostDisconnected();

    // Without this, a record button in a still-connected <daw-transport>
    // stays wedged red forever — its listeners are on the dead editor.
    const errorEvent = events.find((e) => e.type === 'daw-recording-error');
    expect(errorEvent).toBeTruthy();
    expect(errorEvent!.detail.trackId).toBe('track-1');
  });

  it('latencyOffset option overrides the auto-computed offset', async () => {
    // outputLatency=0 → the auto-computed offset would be 0; the override must win.
    host.audioContext.outputLatency = 0;
    host._addRecordedClip = vi.fn();

    const controller = new RecordingController(host);
    await controller.startRecording(createMockStream(), {
      trackId: 'track-1',
      latencyOffset: 0.01, // 10ms
    });
    simulateWorkletData('track-1', 48000); // 1 second of audio

    await controller.stopRecording();

    // offsetSamples = floor(0.01 * 48000) = 480; durationSamples = 48000 - 480 = 47520
    expect(host._addRecordedClip).toHaveBeenCalledWith(
      'track-1',
      expect.anything(),
      expect.any(Number),
      47520 / 48000, // the take, in seconds
      480 / 48000, // the latency skipped (from the override, not outputLatency)
      undefined // clipName
    );
  });

  // --- the take's mute (#843). Punch-in replaces what the take overlaps, so
  // the recorded-over track must not play under the take: the controller
  // mutes it through the engine (`setTrackRecording`), outside the undo
  // history and leaving the stored mute alone, and clears that once on every
  // path a session ends.
  describe("the take's mute (#843)", () => {
    const SET_THEN_CLEARED = [
      ['track-1', true],
      ['track-1', false],
    ];

    function recordingSpyEngine() {
      return { setTrackRecording: vi.fn(), setTrackMute: vi.fn() };
    }

    it('a take mutes its track before overdub playback starts', async () => {
      host._engine = recordingSpyEngine();
      host.play = vi.fn(() => Promise.resolve());
      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1', overdub: true });

      expect(host._engine.setTrackRecording.mock.calls).toEqual([['track-1', true]]);
      const muteOrder = host._engine.setTrackRecording.mock.invocationCallOrder[0];
      const playOrder = (host.play as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
      expect(muteOrder).toBeLessThan(playOrder);
      // The take's mute is not the track's mute: the stored mute is never written.
      expect(host._engine.setTrackMute).not.toHaveBeenCalled();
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
        name: 'a take too short for the latency offset',
        options: { latencyOffset: 2 }, // 96000 samples, more than the 48000 captured
        end: async (controller) => {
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
        end: (controller) => controller.hostDisconnected(),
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
      host._engine = recordingSpyEngine();
      await before?.();
      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1', ...options });
      await end(controller);

      expect(controller.isRecording).toBe(false);
      expect(host._engine.setTrackRecording.mock.calls).toEqual(SET_THEN_CLEARED);
      expect(host._engine.setTrackMute).not.toHaveBeenCalled();
    });

    it('a start cancelled before its session exists mutes nothing', async () => {
      host._engine = recordingSpyEngine();
      const controller = new RecordingController(host);
      const startPromise = controller.startRecording(createMockStream(), { trackId: 'track-1' });
      await controller.stopRecording('track-1');
      await startPromise;
      expect(host._engine.setTrackRecording).not.toHaveBeenCalled();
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
      host._engine = recordingSpyEngine();
      const controller = new RecordingController(host);
      await controller.startRecording(createMockStream(), { trackId: 'track-1' });
      expect(host._engine.setTrackRecording.mock.calls).toEqual([['track-1', true]]);

      await controller.stopRecording('track-1');
      expect(host._engine.setTrackRecording.mock.calls).toEqual([
        ['track-1', true],
        ['track-1', false],
      ]);

      await controller.startRecording(createMockStream(), { trackId: 'track-2' });
      expect(host._engine.setTrackRecording.mock.calls.slice(2)).toEqual([['track-2', true]]);
      expect(controller.getSession('track-2')).toBeDefined();

      await controller.stopRecording('track-2');
      expect(host._engine.setTrackRecording.mock.calls.slice(3)).toEqual([['track-2', false]]);
    });

    describe('with a real engine', () => {
      function makeEngine() {
        const adapter = {
          audioContext: host.audioContext,
          ppqn: 960,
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
        const engine = new EditorEngine({ adapter: adapter as any, sampleRate: 48000 });
        engine.setTracks([{ ...createTrack({ name: 'A' }), id: 'track-1' }]);
        return { engine, adapter };
      }
      const mutedOf = (engine: EditorEngine) =>
        engine.getState().tracks.find((t) => t.id === 'track-1')?.muted;

      it('a take plays its track muted and makes no undo step', async () => {
        const { engine, adapter } = makeEngine();
        expect(engine.canUndo).toBe(false);
        host._engine = engine;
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
        host._engine = engine;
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
