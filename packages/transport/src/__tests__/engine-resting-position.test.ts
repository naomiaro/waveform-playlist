import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { NativePlayoutAdapter } from '../adapter';

function createAdapter() {
  const node = () => ({
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const context = {
    sampleRate: 48000,
    currentTime: 1,
    outputLatency: 0,
    state: 'running',
    destination: node(),
    createGain: vi.fn(node),
    createChannelSplitter: vi.fn(node),
    createChannelMerger: vi.fn(node),
  };
  return { adapter: new NativePlayoutAdapter(context as unknown as AudioContext), context };
}

/**
 * The engine and this adapter together (#1296): an editor that is given
 * another arrangement keeps its adapter, which is still where it was.
 */
describe('EditorEngine with NativePlayoutAdapter: the position at rest', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a new engine on the adapter of the last one is at 0, and plays from there', () => {
    const { adapter, context } = createAdapter();
    const first = new EditorEngine({ adapter, arrangement: createArrangement() });
    first.seek(9);
    first.dispose({ keepAdapter: true });

    const next = new EditorEngine({ adapter, arrangement: createArrangement() });
    expect(next.getCurrentTime()).toBe(0);
    next.pause();
    expect(next.getState().currentTime).toBe(0);

    next.play();
    context.currentTime += 0.5;
    expect(next.getCurrentTime()).toBeCloseTo(0.5, 9);
    next.pause();
    expect(next.getCurrentTime()).toBeCloseTo(0.5, 9);
  });
});
