import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * Message layout: single reused Float32Array of length 2*N.
 * Indices [0..N-1] are per-channel peak, [N..2N-1] are per-channel RMS.
 */
type MeterMessage = Float32Array;

interface MockProcessor {
  port: {
    postMessage: ReturnType<typeof vi.fn>;
  };
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    params: Record<string, Float32Array>
  ): boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Constructor type for dynamic instantiation
let ProcessorClass: { new (options: Record<string, unknown>): MockProcessor } & Record<string, any>;

// Mock AudioWorklet globals before importing the processor
const mockPort = {
  postMessage: vi.fn(),
  onmessage: null as ((event: MessageEvent) => void) | null,
};

vi.stubGlobal(
  'AudioWorkletProcessor',
  class {
    port = mockPort;
  }
);
vi.stubGlobal('sampleRate', 48000);
vi.stubGlobal('registerProcessor', (_name: string, ctor: typeof ProcessorClass) => {
  ProcessorClass = ctor;
});

// @ts-expect-error -- a worklet file is a script: it registers its processor and exports nothing
await import('../worklet/meter-processor.worklet');

function getProcessorClass(): typeof ProcessorClass {
  return ProcessorClass;
}

function createProcessor(options?: {
  numberOfChannels?: number;
  updateRate?: number;
}): MockProcessor {
  const Processor = getProcessorClass();
  return new Processor({
    processorOptions: {
      numberOfChannels: options?.numberOfChannels ?? 2,
      updateRate: options?.updateRate ?? 60,
    },
  });
}

function makeInput(channels: Float32Array[]): Float32Array[][] {
  return [channels];
}

function makeOutput(channelCount: number): Float32Array[][] {
  return [Array.from({ length: channelCount }, () => new Float32Array(128))];
}

describe('MeterProcessor', () => {
  beforeEach(() => {
    mockPort.postMessage.mockClear();
  });

  it('registers as "meter-processor"', () => {
    expect(ProcessorClass).toBeDefined();
  });

  it('is a pass-through: copies input to output', () => {
    const processor = createProcessor({ numberOfChannels: 1 });
    const input = new Float32Array(128).fill(0.5);
    const output = new Float32Array(128);
    processor.process([[input]], [[output]], {});
    expect(output[0]).toBe(0.5);
    expect(output[63]).toBe(0.5);
    expect(output[127]).toBe(0.5);
  });

  it('computes correct peak for known samples', () => {
    const processor = createProcessor({ numberOfChannels: 1, updateRate: 48000 });
    const input = new Float32Array(128).fill(0);
    input[42] = 0.75;
    input[100] = -0.9;
    processor.process(makeInput([input]), makeOutput(1), {});
    expect(mockPort.postMessage).toHaveBeenCalledTimes(1);
    const msg = mockPort.postMessage.mock.calls[0][0] as MeterMessage;
    expect(msg[0]).toBeCloseTo(0.9, 5);
  });

  it('computes correct RMS for known samples', () => {
    const processor = createProcessor({ numberOfChannels: 1, updateRate: 48000 });
    const input = new Float32Array(128).fill(0.5);
    processor.process(makeInput([input]), makeOutput(1), {});
    const msg = mockPort.postMessage.mock.calls[0][0] as MeterMessage;
    expect(msg[1]).toBeCloseTo(0.5, 5);
  });

  it('accumulates peak across multiple quantums before posting', () => {
    const processor = createProcessor({ numberOfChannels: 1, updateRate: 60 });
    const silence = new Float32Array(128).fill(0);
    const loud = new Float32Array(128).fill(0);
    loud[0] = 0.8;

    processor.process(makeInput([loud]), makeOutput(1), {});
    for (let i = 1; i < 5; i++) {
      processor.process(makeInput([silence]), makeOutput(1), {});
    }
    expect(mockPort.postMessage).not.toHaveBeenCalled();

    processor.process(makeInput([silence]), makeOutput(1), {});
    expect(mockPort.postMessage).toHaveBeenCalledTimes(1);
    const msg = mockPort.postMessage.mock.calls[0][0] as MeterMessage;
    expect(msg[0]).toBeCloseTo(0.8, 5);
  });

  it('handles multi-channel independently with rms in the upper half', () => {
    const processor = createProcessor({ numberOfChannels: 2, updateRate: 48000 });
    const ch0 = new Float32Array(128).fill(0);
    ch0[0] = 0.3;
    const ch1 = new Float32Array(128).fill(0.5);
    processor.process(makeInput([ch0, ch1]), makeOutput(2), {});
    const msg = mockPort.postMessage.mock.calls[0][0] as MeterMessage;
    expect(msg.length).toBe(4);
    expect(msg[0]).toBeCloseTo(0.3, 5);
    expect(msg[1]).toBeCloseTo(0.5, 5);
    expect(msg[2]).toBeCloseTo(Math.sqrt((0.3 * 0.3) / 128), 5);
    expect(msg[3]).toBeCloseTo(0.5, 5);
  });

  it('resets accumulators after posting', () => {
    const processor = createProcessor({ numberOfChannels: 1, updateRate: 48000 });
    const loud = new Float32Array(128).fill(0);
    loud[0] = 0.9;
    processor.process(makeInput([loud]), makeOutput(1), {});

    const silence = new Float32Array(128).fill(0);
    processor.process(makeInput([silence]), makeOutput(1), {});
    const msg2 = mockPort.postMessage.mock.calls[1][0] as MeterMessage;
    expect(msg2[0]).toBe(0);
    expect(msg2[1]).toBe(0);
  });

  it('reuses a single Float32Array across flushes (no per-flush allocation)', () => {
    const processor = createProcessor({ numberOfChannels: 1, updateRate: 48000 });
    const input = new Float32Array(128).fill(0.25);
    processor.process(makeInput([input]), makeOutput(1), {});
    processor.process(makeInput([input]), makeOutput(1), {});

    expect(mockPort.postMessage).toHaveBeenCalledTimes(2);
    const first = mockPort.postMessage.mock.calls[0][0] as MeterMessage;
    const second = mockPort.postMessage.mock.calls[1][0] as MeterMessage;
    expect(first).toBeInstanceOf(Float32Array);
    expect(first.length).toBe(2);
    expect(second).toBe(first);
  });

  it('treats empty input as silence so levels fall to zero instead of freezing', () => {
    const processor = createProcessor({ numberOfChannels: 1, updateRate: 48000 });
    const loud = new Float32Array(128).fill(0.5);
    processor.process(makeInput([loud]), makeOutput(1), {});
    expect(mockPort.postMessage).toHaveBeenCalledTimes(1);

    // Ended/idle source delivering empty input must still advance the flush
    // cadence with silent samples — a frozen VU meter stuck at the last
    // level is indistinguishable from live signal.
    processor.process([[]], makeOutput(1), {});
    expect(mockPort.postMessage).toHaveBeenCalledTimes(2);
    const msg = mockPort.postMessage.mock.calls[1][0] as MeterMessage;
    expect(msg[0]).toBe(0);
    expect(msg[1]).toBe(0);
  });

  it('defaults an invalid updateRate instead of never posting', () => {
    // updateRate 0 would make blocksPerUpdate Infinity — a silent no-op meter.
    const processor = createProcessor({ numberOfChannels: 1, updateRate: 0 });
    const input = new Float32Array(128).fill(0.5);
    // Default 60Hz at 48kHz → blocksPerUpdate 6
    for (let i = 0; i < 6; i++) {
      processor.process(makeInput([input]), makeOutput(1), {});
    }
    expect(mockPort.postMessage).toHaveBeenCalledTimes(1);
  });

  it('constructs with missing processorOptions using defaults (no throw)', () => {
    const Processor = getProcessorClass();
    expect(() => new Processor({})).not.toThrow();

    mockPort.postMessage.mockClear();
    const processor = new Processor({}) as MockProcessor;
    const input = new Float32Array(128).fill(0.5);
    // Defaults: 1 channel, 60Hz → blocksPerUpdate 6 at 48kHz
    for (let i = 0; i < 6; i++) {
      processor.process([[input]], makeOutput(1), {});
    }
    expect(mockPort.postMessage).toHaveBeenCalledTimes(1);
    const msg = mockPort.postMessage.mock.calls[0][0] as MeterMessage;
    expect(msg.length).toBe(2);
  });

  it('returns true to keep processor alive', () => {
    const processor = createProcessor({ numberOfChannels: 1 });
    const result = processor.process(makeInput([new Float32Array(128)]), makeOutput(1), {});
    expect(result).toBe(true);
  });

  it('handles missing input gracefully', () => {
    const processor = createProcessor({ numberOfChannels: 1 });
    const result = processor.process([[]], makeOutput(1), {});
    expect(result).toBe(true);
  });
});
