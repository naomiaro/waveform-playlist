// The real native adapter on a fake AudioContext, for the tests of what its
// tempo map decides.
import { vi } from 'vitest';
import { NativePlayoutAdapter, type NativePlayoutAdapterOptions } from '@dawcore/transport';
import { makeAudioBuffer } from './editor-harness';

const param = () => ({
  value: 1,
  setValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
  cancelScheduledValues: vi.fn(),
});
const node = () => ({ gain: param(), pan: param(), connect: vi.fn(), disconnect: vi.fn() });

export const native = (options?: NativePlayoutAdapterOptions) =>
  new NativePlayoutAdapter(
    {
      sampleRate: 48000,
      currentTime: 1,
      outputLatency: 0,
      state: 'running',
      destination: node(),
      createGain: vi.fn(node),
      createStereoPanner: vi.fn(node),
      createChannelSplitter: vi.fn(node),
      createChannelMerger: vi.fn(node),
      createBuffer: vi.fn(() => makeAudioBuffer(0.1)),
      resume: vi.fn().mockResolvedValue(undefined),
      decodeAudioData: vi.fn(),
    } as unknown as AudioContext,
    options
  );
