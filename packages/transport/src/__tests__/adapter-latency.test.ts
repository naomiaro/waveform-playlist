import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import { NativePlayoutAdapter, type NativePlayoutAdapterOptions } from '../adapter';

function makeAdapter(options?: NativePlayoutAdapterOptions) {
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), gain: { value: 1 } });
  const context = {
    sampleRate: 48000,
    currentTime: 0,
    state: 'running',
    outputLatency: 0.024,
    destination: node(),
    createGain: node,
  } as unknown as AudioContext;
  return new NativePlayoutAdapter(context, options);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('NativePlayoutAdapter: the latencies an app gives', () => {
  it('has none until one is given, and leaves the browser’s to its context', () => {
    const adapter: PlayoutAdapter = makeAdapter();
    expect(adapter.outputLatency).toBeUndefined();
    expect(adapter.roundTripLatency).toBeUndefined();
    expect(adapter.contextOutputLatency).toBeUndefined();
  });

  it('takes them as options beside the transport’s', () => {
    const adapter = makeAdapter({ ppqn: 480, outputLatency: 0.2, roundTripLatency: 0.25 });
    expect([adapter.transport.ppqn, adapter.outputLatency, adapter.roundTripLatency]).toEqual([
      480, 0.2, 0.25,
    ]);
  });

  it('changes each at any time, and takes it away', () => {
    const adapter = makeAdapter({ outputLatency: 0.2, roundTripLatency: 0.25 });
    adapter.outputLatency = 0.03;
    adapter.roundTripLatency = undefined;
    expect([adapter.outputLatency, adapter.roundTripLatency]).toEqual([0.03, undefined]);
    adapter.outputLatency = undefined;
    adapter.roundTripLatency = 0.05;
    expect([adapter.outputLatency, adapter.roundTripLatency]).toEqual([undefined, 0.05]);
  });

  it('refuses one that is no latency, naming itself', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = makeAdapter({ outputLatency: NaN });
    expect(adapter.outputLatency).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('NativePlayoutAdapter: outputLatency must be')
    );
  });
});
