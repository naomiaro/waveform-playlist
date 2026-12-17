import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWaveformDataWorker } from '../workers/waveformDataWorker';
import {
  MAX_PEAK_GENERATION_ATTEMPTS,
  peakGenerationFailureText,
} from '../workers/peakGenerationAttempts';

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

describe('the worker script', () => {
  it('keeps both channels in the final partial bin of a 16-bit waveform', async () => {
    // Run the same Blob script the browser gets.
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', {
      createObjectURL: (b: Blob) => (blobs.push(b), 'blob:peaks'),
      revokeObjectURL: vi.fn(),
    });
    createWaveformDataWorker();
    const self = { onmessage: vi.fn(), postMessage: vi.fn() };
    runInNewContext(await blobs[0].text(), { self, ArrayBuffer });
    self.onmessage({
      data: {
        channels: [
          Float32Array.of(0, 0, 0, 0.25, 0.5).buffer,
          Float32Array.of(0, 0, 0, -0.5, -1).buffer,
        ],
        length: 5,
        scale: 3,
        bits: 16,
        sample_rate: 48000,
        amplitude_scale: 1,
        split_channels: true,
      },
    });
    // Header of 24 bytes, then per bin and channel a 16-bit min and max.
    const view = new DataView(self.postMessage.mock.calls[0][0].buffer);
    const bin1 = 24 + 2 * 2 * 2;
    expect([view.getInt16(bin1, true), view.getInt16(bin1 + 2, true)]).toEqual([8191, 16383]);
    expect([view.getInt16(bin1 + 4, true), view.getInt16(bin1 + 6, true)]).toEqual([
      -32767, -16384,
    ]);
  });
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
