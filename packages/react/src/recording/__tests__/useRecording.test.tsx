import { StrictMode, useEffect, useLayoutEffect } from 'react';
import { renderHook, render, act, cleanup, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

interface MockWorkletNode {
  port: {
    postMessage: Mock<(msg: { command?: string }) => void>;
    onmessage: ((event: MessageEvent) => void) | null;
  };
  onprocessorerror: ((event: Event) => void) | null;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockSource {
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockContext {
  state: 'running' | 'suspended' | 'interrupted';
  sampleRate: number;
  resume: Mock<() => Promise<void>>;
  createMediaStreamSource: ReturnType<typeof vi.fn>;
  createAudioWorkletNode: ReturnType<typeof vi.fn>;
  rawContext: { sampleRate: number; audioWorklet: { addModule: ReturnType<typeof vi.fn> } };
}

let mockWorkletNode: MockWorkletNode;
let mockSource: MockSource;
let mockContext: MockContext;
/** What the browser answers when it is asked whether the context may start. */
let isAudioAllowed = true;

vi.mock('@waveform-playlist/playout', () => ({
  getGlobalContext: () => mockContext,
  // As the real one: a context that may not start is refused, and not resumed.
  resumeGlobalAudioContext: async () => {
    if (mockContext.state === 'running') return;
    if (!isAudioAllowed) throw Object.assign(new Error('refused'), { name: 'NotAllowedError' });
    await mockContext.resume();
  },
}));

vi.mock('@waveform-playlist/worklets', () => ({
  addRecordingWorkletModule: vi.fn(() => Promise.resolve()),
}));

vi.mock('@waveform-playlist/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@waveform-playlist/core')>();
  return {
    ...actual,
    appendPeaks: vi.fn((existing: Int8Array | Int16Array) => existing),
    concatenateAudioData: vi.fn((chunks: Float32Array[]) => {
      // Real concat so AudioBuffer length reflects chunks pushed
      const total = chunks.reduce((sum, c) => sum + c.length, 0);
      const out = new Float32Array(total);
      let offset = 0;
      for (const c of chunks) {
        out.set(c, offset);
        offset += c.length;
      }
      return out;
    }),
    createAudioBuffer: vi.fn((_ctx: AudioContext, channelData: Float32Array[]) => ({
      length: channelData[0]?.length ?? 0,
      sampleRate: 48000,
      numberOfChannels: channelData.length || 1,
      duration: (channelData[0]?.length ?? 0) / 48000,
      _channelData: channelData,
    })),
  };
});

// Import AFTER mocks are declared
const { useRecording } = await import('../hooks/useRecording');
const { renderHookInActivity } = await import('./helpers/activity');

function createMockStream(channelCount = 1): MediaStream {
  return {
    getAudioTracks: () => [
      {
        getSettings: () => ({ channelCount }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    ],
  } as unknown as MediaStream;
}

beforeEach(() => {
  isAudioAllowed = true;
  mockWorkletNode = {
    port: {
      // Auto-acknowledge stop synchronously — tests that need a deferred ack
      // override this on the per-test basis.
      postMessage: vi.fn((msg: { command?: string }) => {
        if (msg?.command === 'stop' && mockWorkletNode.port.onmessage) {
          mockWorkletNode.port.onmessage({
            data: { channels: [], channelCount: 1, done: true },
          } as MessageEvent);
        }
      }),
      onmessage: null,
    },
    onprocessorerror: null,
    disconnect: vi.fn(),
  };
  mockSource = { connect: vi.fn(), disconnect: vi.fn() };
  mockContext = {
    state: 'running',
    sampleRate: 48000,
    resume: vi.fn(() => Promise.resolve()),
    createMediaStreamSource: vi.fn(() => mockSource),
    createAudioWorkletNode: vi.fn(() => mockWorkletNode),
    rawContext: {
      sampleRate: 48000,
      audioWorklet: { addModule: vi.fn(() => Promise.resolve()) },
    },
  };
});

afterEach(async () => {
  // Unmount inside act() so React's concurrent scheduler flushes commit work
  // (e.g. final renders triggered by useEffect cleanups, pending rAF→setState
  // ticks) before vitest tears down jsdom. Without this, scheduler tasks fire
  // post-teardown and throw "window is not defined" — flaky on React 19 CI.
  await act(async () => {
    cleanup();
  });
  vi.clearAllMocks();
});

/** Let one animation frame (and the publish it carries) run. */
async function nextFrame() {
  await act(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
}

describe('useRecording', () => {
  it('startRecording resolves true on success and false without a stream', async () => {
    const noStream = renderHook(() => useRecording(null));
    let noStreamResult: boolean | undefined;
    await act(async () => {
      noStreamResult = await noStream.result.current.startRecording();
    });
    expect(noStreamResult).toBe(false);
    expect(noStream.result.current.isRecording).toBe(false);

    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));
    let started: boolean | undefined;
    await act(async () => {
      started = await result.current.startRecording();
    });
    expect(started).toBe(true);
    expect(result.current.isRecording).toBe(true);
  });

  it('stopRecording awaits done — late samples reach the AudioBuffer', async () => {
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));

    await act(async () => {
      await result.current.startRecording();
    });

    // Override auto-ack to defer the done message via queueMicrotask. The
    // late chunk only reaches the AudioBuffer if stopRecording awaits the ack.
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop' && mockWorkletNode.port.onmessage) {
        queueMicrotask(() => {
          mockWorkletNode.port.onmessage!({
            data: {
              channels: [new Float32Array(1024).fill(0.5)],
              channelCount: 1,
              done: true,
            },
          } as MessageEvent);
        });
      }
    });

    let buffer: AudioBuffer | null = null;
    await act(async () => {
      buffer = await result.current.stopRecording();
    });

    expect(buffer).not.toBeNull();
    expect(buffer!.length).toBe(1024);
  });

  it('stopRecording proceeds via 1000ms timeout if worklet never acks', async () => {
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));

    await act(async () => {
      await result.current.startRecording();
    });

    // Push one chunk so totalSamples > 0 and stopRecording returns a buffer
    act(() => {
      mockWorkletNode.port.onmessage!({
        data: { channels: [new Float32Array(512).fill(0.1)], channelCount: 1 },
      } as MessageEvent);
    });

    // Replace postMessage with a no-op — never acks the stop
    mockWorkletNode.port.postMessage = vi.fn();

    const start = Date.now();
    let buffer: AudioBuffer | null = null;
    await act(async () => {
      buffer = await result.current.stopRecording();
    });
    const elapsed = Date.now() - start;

    expect(elapsed).toBeGreaterThanOrEqual(900);
    expect(elapsed).toBeLessThan(1500);
    expect(buffer).not.toBeNull();
    expect(buffer!.length).toBe(512); // pre-stop chunk preserved
  });

  it('flips isRecording false even when AudioBuffer creation throws', async () => {
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));

    await act(async () => {
      await result.current.startRecording();
    });
    act(() => {
      mockWorkletNode.port.onmessage!({
        data: { channels: [new Float32Array(1024)], channelCount: 1 },
      } as MessageEvent);
    });

    // Force createAudioBuffer to throw — the finally block must still reset state
    const core = await import('@waveform-playlist/core');
    vi.mocked(core.createAudioBuffer).mockImplementationOnce(() => {
      throw new Error('synthetic AudioBuffer failure');
    });

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => {
      await result.current.stopRecording();
    });

    expect(result.current.isRecording).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to stop recording'),
      expect.any(String)
    );
    warnSpy.mockRestore();
  });

  it('clears port.onmessage after stop so late deliveries do not leak', async () => {
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));

    await act(async () => {
      await result.current.startRecording();
    });
    expect(mockWorkletNode.port.onmessage).not.toBeNull();

    await act(async () => {
      await result.current.stopRecording();
    });

    expect(mockWorkletNode.port.onmessage).toBeNull();
  });

  it('cancels the duration rAF before posting stop to the worklet', async () => {
    // The freeze-rAF-at-top fix prevents the live preview from growing
    // during the stop handshake. Verify the cancel happens BEFORE the
    // stop message is sent.
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));

    await act(async () => {
      await result.current.startRecording();
    });

    const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');
    const callOrder: string[] = [];
    cancelSpy.mockImplementation(() => {
      callOrder.push('cancelAnimationFrame');
    });
    const originalPost = mockWorkletNode.port.postMessage;
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop') callOrder.push('postMessage:stop');
      originalPost.call(mockWorkletNode.port, msg);
    });

    await act(async () => {
      await result.current.stopRecording();
    });

    const cancelIdx = callOrder.indexOf('cancelAnimationFrame');
    const stopIdx = callOrder.indexOf('postMessage:stop');
    expect(cancelIdx).toBeGreaterThanOrEqual(0);
    expect(stopIdx).toBeGreaterThanOrEqual(0);
    expect(cancelIdx).toBeLessThan(stopIdx);

    cancelSpy.mockRestore();
  });

  it('concurrent startRecording calls build only one capture pipeline', async () => {
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));

    await act(async () => {
      const p1 = result.current.startRecording();
      const p2 = result.current.startRecording();
      await Promise.all([p1, p2]);
    });

    // A second pipeline would interleave duplicate chunks into the shared
    // accumulator and leak a never-stopped worklet into later sessions.
    expect(mockContext.createMediaStreamSource).toHaveBeenCalledTimes(1);
    expect(mockContext.createAudioWorkletNode).toHaveBeenCalledTimes(1);
    expect(result.current.isRecording).toBe(true);
  });

  it('concurrent stopRecording calls share one handshake and one stop command', async () => {
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));

    await act(async () => {
      await result.current.startRecording();
    });
    act(() => {
      mockWorkletNode.port.onmessage!({
        data: { channels: [new Float32Array(512).fill(0.2)], channelCount: 1 },
      } as MessageEvent);
    });

    // Defer the done ack so the second stop lands mid-handshake
    let stopCommands = 0;
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop') {
        stopCommands++;
        setTimeout(() => {
          mockWorkletNode.port.onmessage?.({
            data: { channels: [], channelCount: 1, done: true },
          } as MessageEvent);
        }, 10);
      }
    });

    let b1: AudioBuffer | null = null;
    let b2: AudioBuffer | null = null;
    await act(async () => {
      const p1 = result.current.stopRecording();
      const p2 = result.current.stopRecording();
      [b1, b2] = await Promise.all([p1, p2]);
    });

    // One stop command (a second would overwrite the ack resolver and hit
    // the worklet's already-emptied buffers); both callers get the same buffer.
    expect(stopCommands).toBe(1);
    expect(b1).not.toBeNull();
    expect(b2).toBe(b1);
  });

  it('records under StrictMode (unmount flag reset on remount)', async () => {
    // StrictMode dev runs mount → unmount → remount on the SAME hook
    // instance; refs persist, so an unmount flag set by the first cleanup
    // must be reset in the effect body or startRecording aborts forever.
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream), { wrapper: StrictMode });

    await act(async () => {
      await result.current.startRecording();
    });

    expect(result.current.isRecording).toBe(true);
    expect(mockContext.createMediaStreamSource).toHaveBeenCalledTimes(1);
  });

  // A start made on mount before this hook's own effect has run: a child's
  // effects run before the parent's, and every layout effect before any
  // passive one. A mount epoch counted in the setup refused it (#947). Under
  // StrictMode the first start is parked when the simulated cleanup runs; the
  // second run's start replaces it.
  for (const [name, useChildEffect] of [
    ['useEffect', useEffect],
    ['useLayoutEffect', useLayoutEffect],
  ] as const) {
    for (const strict of [false, true]) {
      it(`a start from a child's ${name} on mount records${strict ? ' under StrictMode' : ''}`, async () => {
        const stream = createMockStream(1);
        const started: Promise<boolean>[] = [];
        const latest: { isRecording?: boolean } = {};
        const Child = ({ start }: { start: () => Promise<boolean> }) => {
          useChildEffect(() => {
            started.push(start());
          }, [start]);
          return null;
        };
        const Parent = () => {
          const rec = useRecording(stream);
          latest.isRecording = rec.isRecording;
          return <Child start={rec.startRecording} />;
        };
        render(
          strict ? (
            <StrictMode>
              <Parent />
            </StrictMode>
          ) : (
            <Parent />
          )
        );
        let results: boolean[] = [];
        await act(async () => {
          results = await Promise.all(started);
        });

        expect(results).toEqual(strict ? [false, true] : [true]);
        expect(latest.isRecording).toBe(true);
        expect(mockContext.createAudioWorkletNode).toHaveBeenCalledTimes(1);
      });
    }
  }

  // WebKit's is `interrupted` before a click.
  it.each(['suspended', 'interrupted'] as const)('resumes a context that is %s', async (state) => {
    mockContext.state = state;
    const stream = createMockStream(1);
    const { result } = renderHook(() => useRecording(stream));
    await act(async () => {
      await result.current.startRecording();
    });
    expect(mockContext.resume).toHaveBeenCalledTimes(1);
  });

  it('a start the browser refuses is over at once, and the next one records with no stop between', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockContext.state = 'suspended';
    isAudioAllowed = false;
    const { result } = renderHook(() => useRecording(createMockStream(1)));
    const start = async () => {
      let started: boolean | undefined;
      await act(async () => {
        started = await result.current.startRecording();
      });
      return started;
    };
    expect(await start()).toBe(false);
    expect(result.current.error?.name).toBe('NotAllowedError');
    expect(result.current.isRecording).toBe(false);
    expect(mockContext.resume).not.toHaveBeenCalled();
    expect(mockContext.createMediaStreamSource).not.toHaveBeenCalled();

    isAudioAllowed = true;
    expect(await start()).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.isRecording).toBe(true);
  });

  it('a start made after a hide and a show replaces one still parked from before (#947)', async () => {
    const stream = createMockStream(1);
    mockContext.state = 'suspended';
    let releaseFirstResume!: () => void;
    mockContext.resume.mockImplementationOnce(
      () =>
        new Promise<void>((r) => {
          releaseFirstResume = r;
        })
    );
    const { result, hide, show } = renderHookInActivity(() => useRecording(stream));

    let first!: Promise<boolean>;
    act(() => {
      first = result.current.startRecording();
    });
    await act(async () => {
      hide();
    });
    await act(async () => {
      show();
    });

    let second = false;
    await act(async () => {
      second = await result.current.startRecording();
    });
    expect(second).toBe(true);
    expect(result.current.isRecording).toBe(true);

    let firstResult = true;
    await act(async () => {
      releaseFirstResume();
      firstResult = await first;
    });
    expect(firstResult).toBe(false);
    expect(mockContext.createAudioWorkletNode).toHaveBeenCalledTimes(1);
    expect(result.current.isRecording).toBe(true);
  });

  it('a parked start from before a hide does not unblock a second start of the new mount (#947)', async () => {
    const stream = createMockStream(1);
    mockContext.state = 'suspended';
    const releases: Array<() => void> = [];
    mockContext.resume.mockImplementation(
      () =>
        new Promise<void>((r) => {
          releases.push(r);
        })
    );
    const { result, hide, show } = renderHookInActivity(() => useRecording(stream));

    let first!: Promise<boolean>;
    act(() => {
      first = result.current.startRecording();
    });
    await act(async () => {
      hide();
    });
    await act(async () => {
      show();
    });
    let second!: Promise<boolean>;
    act(() => {
      second = result.current.startRecording();
    });

    // The first settles while the second is still parked: it must not clear
    // the second's claim, or a third start would build a second pipeline.
    await act(async () => {
      releases[0]();
      expect(await first).toBe(false);
    });
    let third!: Promise<boolean>;
    act(() => {
      third = result.current.startRecording();
    });
    // Release every resume still held (the second's, and the third's if it
    // got that far), so a failure here is an assertion, not a hang.
    await act(async () => {
      releases.slice(1).forEach((release) => release());
      expect(await second).toBe(true);
      expect(await third).toBe(false);
    });
    expect(mockContext.createAudioWorkletNode).toHaveBeenCalledTimes(1);
    expect(result.current.isRecording).toBe(true);
  });

  it('unmount during startRecording awaits aborts the session (no leaked pipeline)', async () => {
    const worklets = await import('@waveform-playlist/worklets');
    let resolveLoad!: () => void;
    vi.mocked(worklets.addRecordingWorkletModule).mockImplementationOnce(
      () =>
        new Promise<void>((r) => {
          resolveLoad = r;
        })
    );

    const stream = createMockStream();
    const { result, unmount } = renderHook(() => useRecording(stream));

    let startPromise!: Promise<boolean>;
    act(() => {
      startPromise = result.current.startRecording();
    });
    await act(async () => {
      unmount();
    });
    resolveLoad();
    await act(async () => {
      await startPromise;
    });

    // The continuation must not build the capture graph after unmount —
    // nothing would ever stop it (infinite rAF + unbounded chunk growth).
    expect(mockContext.createMediaStreamSource).not.toHaveBeenCalled();
    expect(mockWorkletNode.port.postMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ command: 'start' })
    );
  });

  it('skips peak updates while stop is in flight', async () => {
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));

    await act(async () => {
      await result.current.startRecording();
    });

    // Pre-stop: a flush advances the published peaks on the next frame
    const progress = result.current.progress;
    const peaksBefore = progress.getSnapshot().peaks;
    act(() => {
      mockWorkletNode.port.onmessage!({
        data: { channels: [new Float32Array(512).fill(0.3)], channelCount: 1 },
      } as MessageEvent);
    });
    await nextFrame();
    expect(progress.getSnapshot().peaks).not.toBe(peaksBefore);
    const peaksAfterPreStop = progress.getSnapshot().peaks;

    // Defer the done message and inject a flush BEFORE done arrives
    mockWorkletNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop' && mockWorkletNode.port.onmessage) {
        queueMicrotask(() => {
          // In-flight flush during stop — chunks should push but peaks NOT update
          mockWorkletNode.port.onmessage!({
            data: { channels: [new Float32Array(256).fill(0.6)], channelCount: 1 },
          } as MessageEvent);
        });
        queueMicrotask(() => {
          mockWorkletNode.port.onmessage!({
            data: { channels: [], channelCount: 1, done: true },
          } as MessageEvent);
        });
      }
    });

    let buffer: AudioBuffer | null = null;
    await act(async () => {
      buffer = await result.current.stopRecording();
    });

    // The mid-stop flush's chunk made it into the AudioBuffer (512 + 256 = 768)
    expect(buffer).not.toBeNull();
    expect(buffer!.length).toBe(768);
    // But the published peaks were NOT updated for that intermediate flush:
    // the preview must not grow past where the user stopped.
    expect(progress.getSnapshot().peaks).toBe(peaksAfterPreStop);
  });

  it('publishes duration and peaks once per frame without re-rendering', async () => {
    const stream = createMockStream();
    let renders = 0;
    const { result } = renderHook(() => {
      renders++;
      return useRecording(stream);
    });
    const progress = result.current.progress;
    expect(progress.getSnapshot()).toEqual({ duration: 0, peaks: [new Int16Array(0)] });

    await act(async () => {
      await result.current.startRecording();
    });
    const listener = vi.fn();
    progress.subscribe(listener);
    const rendersBefore = renders;

    // Several worklet flushes inside one frame are one publish.
    act(() => {
      for (let i = 0; i < 3; i++) {
        mockWorkletNode.port.onmessage!({
          data: { channels: [new Float32Array(128).fill(0.3)], channelCount: 1 },
        } as MessageEvent);
      }
    });
    expect(listener).not.toHaveBeenCalled();
    await nextFrame();
    expect(listener).toHaveBeenCalledTimes(1);
    const first = progress.getSnapshot();
    expect(first.duration).toBeGreaterThan(0);

    await nextFrame();
    await nextFrame();
    expect(progress.getSnapshot().duration).toBeGreaterThan(first.duration);
    // Peaks did not change after the first frame: same arrays, new duration.
    expect(progress.getSnapshot().peaks).toBe(first.peaks);
    expect(renders).toBe(rendersBefore);
    expect(result.current.progress).toBe(progress);
  });

  it('has one empty peaks array per channel as soon as recording starts', async () => {
    const stream = createMockStream(2);
    const { result } = renderHook(() => useRecording(stream));
    await act(async () => {
      await result.current.startRecording();
    });
    expect(result.current.progress.getSnapshot().peaks).toHaveLength(2);
  });

  it('ends on the recorded buffer length after stop', async () => {
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));
    await act(async () => {
      await result.current.startRecording();
    });
    act(() => {
      mockWorkletNode.port.onmessage!({
        data: { channels: [new Float32Array(4800).fill(0.3)], channelCount: 1 },
      } as MessageEvent);
    });
    await act(async () => {
      await result.current.stopRecording();
    });
    expect(result.current.progress.getSnapshot().duration).toBeCloseTo(0.1, 5);
    expect(result.current.audioBuffer).not.toBeNull();
  });

  it('starts the next take from zero', async () => {
    const stream = createMockStream();
    const { result } = renderHook(() => useRecording(stream));
    await act(async () => {
      await result.current.startRecording();
    });
    act(() => {
      mockWorkletNode.port.onmessage!({
        data: { channels: [new Float32Array(4800).fill(0.3)], channelCount: 1 },
      } as MessageEvent);
    });
    await act(async () => {
      await result.current.stopRecording();
    });
    await act(async () => {
      await result.current.startRecording();
    });
    const restarted = result.current.progress.getSnapshot();
    expect(restarted.duration).toBeLessThan(0.05);
    expect(restarted.peaks[0]).toHaveLength(0);
  });

  it('publishes nothing after unmount', async () => {
    const stream = createMockStream();
    const { result, unmount } = renderHook(() => useRecording(stream));
    await act(async () => {
      await result.current.startRecording();
    });
    await nextFrame();
    const listener = vi.fn();
    result.current.progress.subscribe(listener);

    unmount();
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(listener).not.toHaveBeenCalled();
  });

  it('detaches the worklet handler on unmount', async () => {
    const stream = createMockStream();
    const { result, unmount } = renderHook(() => useRecording(stream));
    await act(async () => {
      await result.current.startRecording();
    });
    expect(mockWorkletNode.port.onmessage).not.toBeNull();

    unmount();

    // Once the last audio is in.
    await waitFor(() => expect(mockWorkletNode.port.onmessage).toBeNull());
  });

  it('lets go of the worklet of a start that failed half-way on unmount', async () => {
    const { result, unmount } = renderHook(() => useRecording(createMockStream()));
    mockWorkletNode.port.postMessage.mockImplementationOnce(() => {
      throw new Error('no port');
    });
    await act(async () => {
      expect(await result.current.startRecording()).toBe(false);
    });
    expect(mockWorkletNode.port.onmessage).not.toBeNull();
    unmount();
    expect(mockWorkletNode.port.onmessage).toBeNull();
    expect(mockWorkletNode.disconnect).toHaveBeenCalled();
  });

  it('returns no per-frame values of its own', () => {
    const { result } = renderHook(() => useRecording(createMockStream()));
    expect(Object.keys(result.current).sort()).toEqual([
      'audioBuffer',
      'error',
      'isRecording',
      'progress',
      'startRecording',
      'stopRecording',
    ]);
  });
});
