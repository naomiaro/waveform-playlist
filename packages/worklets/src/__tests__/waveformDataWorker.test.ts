import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cutAudioPeaks } from '@waveform-playlist/core';
import { createWaveformDataWorker } from '../peaks/waveformDataWorker';
import {
  MAX_PEAK_GENERATION_ATTEMPTS,
  peakGenerationFailureText,
} from '../peaks/peakGenerationAttempts';

/** A Worker that records posts and lets a test answer as the worker thread. */
class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  static refuse = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: Partial<ErrorEvent>) => void) | null = null;
  onmessageerror: ((e: Partial<MessageEvent>) => void) | null = null;
  readonly posted: Array<{ id: string }> = [];
  terminated = false;
  constructor() {
    super();
    if (FakeWorker.refuse) throw new Error('refused by CSP');
    FakeWorker.instances.push(this);
  }
  postMessage(message: { id: string }): void {
    this.posted.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  answer(data: unknown): void {
    this.dispatchEvent(new Event('message'));
    this.onmessage?.({ data });
  }
  fail(event: Partial<ErrorEvent>): void {
    this.dispatchEvent(new Event('error'));
    this.onerror?.(event);
  }
}

const request = {
  channels: [new ArrayBuffer(16)],
  length: 4,
  sampleRate: 48000,
  scale: 2,
  bits: 16 as const,
  splitChannels: true,
};

let revoke: ReturnType<typeof vi.fn>;

beforeEach(() => {
  FakeWorker.instances = [];
  FakeWorker.refuse = false;
  vi.stubGlobal('Worker', FakeWorker);
  revoke = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:peaks'), revokeObjectURL: revoke });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createWaveformDataWorker', () => {
  it("resolves a request with the worker's buffer, and frees the URL at that reply", async () => {
    const worker = createWaveformDataWorker();
    const result = worker.generate(request);
    const fake = FakeWorker.instances[0];
    expect(revoke).not.toHaveBeenCalled();
    const buffer = new ArrayBuffer(8);
    fake.answer({ id: fake.posted[0].id, buffer });
    await expect(result).resolves.toBe(buffer);
    expect(revoke).toHaveBeenCalledWith('blob:peaks');
  });

  it('a worker that fails rejects what is running, says why, and counts as terminated', async () => {
    const worker = createWaveformDataWorker();
    const result = worker.generate(request);
    FakeWorker.instances[0].fail({ type: 'error' });
    await expect(result).rejects.toThrow(
      'Peaks worker error: no message (its script may not have loaded)'
    );
    expect(worker.isTerminated()).toBe(true);
    expect(FakeWorker.instances[0].terminated).toBe(true);
    expect(revoke).toHaveBeenCalledTimes(1);
    await expect(worker.generate(request)).rejects.toThrow('terminated');
  });

  it('an answer that cannot be read (messageerror) rejects what is running, as a failure does', async () => {
    const worker = createWaveformDataWorker();
    const result = worker.generate(request);
    const fake = FakeWorker.instances[0];
    fake.dispatchEvent(new Event('messageerror'));
    fake.onmessageerror?.({ type: 'messageerror' });
    await expect(result).rejects.toThrow(
      'Peaks worker messageerror: an answer that could not be read'
    );
    expect(worker.isTerminated()).toBe(true);
    expect(fake.terminated).toBe(true);
  });

  it('terminate() rejects what is running and frees the URL of a worker that never answered', async () => {
    const worker = createWaveformDataWorker();
    const result = worker.generate(request);
    worker.terminate();
    await expect(result).rejects.toThrow('terminated');
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('a refused worker rejects every request with the CSP hint and is not made again', async () => {
    FakeWorker.refuse = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const worker = createWaveformDataWorker();
    await expect(worker.generate(request)).rejects.toThrow('worker-src');
    expect(worker.isTerminated()).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('an error the script reports rejects that request only', async () => {
    const worker = createWaveformDataWorker();
    const first = worker.generate(request);
    const second = worker.generate(request);
    const fake = FakeWorker.instances[0];
    fake.answer({ id: fake.posted[0].id, error: 'bad input' });
    await expect(first).rejects.toThrow('bad input');
    fake.answer({ id: fake.posted[1].id, buffer: new ArrayBuffer(4) });
    await expect(second).resolves.toBeInstanceOf(ArrayBuffer);
  });

  it('warns about an answer to no request', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    createWaveformDataWorker();
    FakeWorker.instances[0].answer({ id: 'nobody' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('unknown request: nobody'));
  });
});

/** Run the same Blob script the browser gets; the 16-bit values after the header. */
async function runScript(data: Record<string, unknown>): Promise<number[]> {
  const blobs: Blob[] = [];
  vi.stubGlobal('URL', {
    createObjectURL: (b: Blob) => (blobs.push(b), 'blob:peaks'),
    revokeObjectURL: vi.fn(),
  });
  createWaveformDataWorker();
  const self = { onmessage: vi.fn(), postMessage: vi.fn() };
  runInNewContext(await blobs[0].text(), { self, ArrayBuffer });
  self.onmessage({
    data: { bits: 16, sample_rate: 48000, amplitude_scale: 1, split_channels: true, ...data },
  });
  // Header of 24 bytes, then per bin and channel a 16-bit min and max.
  const view = new DataView(self.postMessage.mock.calls[0][0].buffer, 24);
  return Array.from({ length: view.byteLength / 2 }, (_, i) => view.getInt16(2 * i, true));
}

describe('the worker script', () => {
  it('keeps both channels in the final partial bin of a 16-bit waveform', async () => {
    const values = await runScript({
      channels: [
        Float32Array.of(0, 0, 0, 0.25, 0.5).buffer,
        Float32Array.of(0, 0, 0, -0.5, -1).buffer,
      ],
      length: 5,
      scale: 3,
    });
    expect(values.slice(4)).toEqual([8191, 16383, -32767, -16384]);
  });

  it('gives a sample as the min and max of its own peak at a scale of 1, also over full scale', async () => {
    const channel = Float32Array.of(0.5, 1.25, -1.25).buffer;
    const pairs = [16383, 16383, 32767, 32767, -32768, -32768];
    const mono = { channels: [channel], length: 3, scale: 1 };
    expect(await runScript(mono)).toEqual(pairs);
    const stereo = { ...mono, channels: [channel, channel] };
    const both = [...pairs.slice(0, 2), ...pairs.slice(0, 4), ...pairs.slice(2), ...pairs.slice(4)];
    expect(await runScript(stereo)).toEqual(both);
    expect(await runScript({ ...stereo, split_channels: false })).toEqual(pairs);
  });
});

describe("core's cut of the audio (`cutAudioPeaks`)", () => {
  it.each([5, 100, 300])(
    'gives what the worker makes at a scale of %d, from its peaks of 128 samples',
    async (zoom) => {
      const length = 5000;
      let state = 1;
      const samples = Float32Array.from({ length }, () => {
        state = (state * 16807) % 2147483647;
        return 1.2 * (state / 1073741823 - 1); // over full scale too
      });
      const job = { channels: [samples.slice().buffer], length };
      const base = await runScript({ ...job, scale: 128 });
      const generated = {
        scale: 128,
        bits: 16,
        length: base.length / 2,
        channel: () => ({
          min_sample: (i: number) => base[2 * i],
          max_sample: (i: number) => base[2 * i + 1],
        }),
      };
      const audio = {
        length,
        sampleRate: 48000,
        numberOfChannels: 1,
        getChannelData: () => samples,
      } as unknown as AudioBuffer;
      const view = { samplesPerPixel: zoom, viewRate: 48000, mono: false };
      const cut = cutAudioPeaks(audio, generated, view);
      expect([...cut.data[0]]).toEqual(await runScript({ ...job, scale: zoom }));
    }
  );
});

describe('peakGenerationFailureText', () => {
  it('names the failure, and gives up at the limit', () => {
    expect(peakGenerationFailureText(1, new Error('x'))).toBe(
      'Worker peak generation failed: Error: x'
    );
    expect(peakGenerationFailureText(MAX_PEAK_GENERATION_ATTEMPTS, 'x')).toBe(
      'Worker peak generation failed 3 times, giving up on this audio buffer: x'
    );
  });
});
