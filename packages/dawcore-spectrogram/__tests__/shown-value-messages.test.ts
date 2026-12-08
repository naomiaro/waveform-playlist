/**
 * The spectrogram's messages name a refused value with core's `shownValue`
 * (#1156): a string that holds a number is named as a string.
 */
import { describe, it, expect, vi } from 'vitest';
import { makeOrchestratorWithMockPool } from './helpers/orchestratorTestUtils';
import { createSpectrogramWorkerPool } from '../src/worker';

describe("the spectrogram's messages name a refused string as a string", () => {
  it('setDevicePixelRatio', () => {
    const { orch } = makeOrchestratorWithMockPool({ fftSize: 2048, frequencyScale: 'mel' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    orch.setDevicePixelRatio('2' as never);
    expect(warn).toHaveBeenCalledWith(
      '[dawcore-spectrogram] setDevicePixelRatio: invalid value the string "2" — ignored'
    );
    warn.mockRestore();
  });

  it("the worker pool's channel index", async () => {
    const pool = createSpectrogramWorkerPool(() => ({}) as never, 2);
    await expect(pool.renderChunks({ channelIndex: '1' } as never, 1)).rejects.toThrow(
      'invalid channel index the string "1"'
    );
  });
});
