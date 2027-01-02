import { afterEach, beforeEach, expect, vi } from 'vitest';
import type { SpectrogramConfig } from '@waveform-playlist/core';

interface Message {
  type: string;
  id?: string;
  clipId?: string;
  canvasId?: string;
  generation?: number;
  offsetSamples?: number;
  channelDataArrays?: Float32Array[];
}

interface Request {
  readonly generation: number;
  /** As the worker answers one it has dropped, or that failed in it. */
  abort(): void;
  fail(message: string): void;
  /** As it answers one it has done. */
  answer(): void;
}

/** One for each computation: of the first channel, or of the mono mix. */
export interface FftRequest extends Request {
  /** What the audio is known by in the workers. */
  readonly clipId: string;
  readonly config: SpectrogramConfig;
  readonly offsetSamples: number;
  readonly durationSamples: number;
  readonly mono: boolean;
  readonly sampleRange: { start: number; end: number };
  readonly cacheKey: string;
}

/** One for each channel. */
export interface DrawRequest extends Request {
  readonly canvasIds: string[];
  readonly cacheKey: string;
  readonly canvasHeight: number;
  readonly devicePixelRatio: number;
  readonly samplesPerPixel: number;
  readonly contextSampleRate: number;
  readonly columnSamples?: Float64Array[];
}

/** One that answers at once, or, for what the test holds, when it says so. */
export class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  readonly messages: Message[] = [];
  /** The ids of the audio it has. */
  readonly audio = new Set<string>();
  terminated = false;
  private readonly isFirst: boolean;

  constructor(url: string | URL) {
    if (!String(url).includes('spectrogram.worker')) throw new Error(`No fake worker for ${url}`);
    // A pool starts with two, and has more only for audio with more channels.
    this.isFirst = workers.all.length % 2 === 0;
    workers.all.push(this);
  }

  postMessage(message: Message) {
    if (this.terminated) workers.afterTerminate.push(message);
    this.messages.push(message);
    const { type, clipId = '', canvasId = '', generation = 0 } = message;
    if (type === 'abort-generation' && this.isFirst) {
      workers.aborted.push(generation);
      workers.heldFfts.filter((fft) => fft.generation < generation).forEach((fft) => fft.abort());
    }
    if (type === 'register-canvas') workers.canvasIds.push(canvasId);
    if (type.endsWith('register-audio-data')) {
      if (this.isFirst) {
        workers.heldFfts.filter((fft) => fft.clipId === clipId).forEach((fft) => fft.abort());
      }
      if (type === 'register-audio-data') this.audio.add(clipId);
      else this.audio.delete(clipId);
    }
    if (type === 'read-channel') {
      this.reply(message, {
        type: 'channel-audio',
        channelData: new Float32Array(1),
        sampleRate: 48000,
      });
    }
    if (type === 'compute-fft') this.compute(message);
    if (type === 'render-chunks') this.draw(message);
  }

  private compute(message: Message) {
    const cacheKey = `fft-${message.id}-${workers.ffts.length}`;
    const done = { type: 'cache-key', cacheKey };
    if (!this.isFirst) return this.reply(message, done);
    const fft = this.request(message, 'heldFfts', () => this.reply(message, done));
    workers.ffts.push(Object.assign(fft, { cacheKey }) as unknown as FftRequest);
    if (workers.holdsFfts) workers.heldFfts.push(fft as unknown as FftRequest);
    else fft.answer();
  }

  private draw(message: Message) {
    const draw = this.request(message, 'heldDraws', () => {
      workers.draws.push(draw as unknown as DrawRequest);
      this.reply(message, { type: 'done' });
      this.reply(message, { type: 'shown' });
    });
    if (workers.holdsDraws) workers.heldDraws.push(draw as unknown as DrawRequest);
    else draw.answer();
  }

  private request(
    message: Message,
    held: 'heldFfts' | 'heldDraws',
    answer: () => void
  ): Message & Request {
    const end = (how: () => void) => () => {
      const at = (workers[held] as Request[]).indexOf(request);
      if (at >= 0) workers[held].splice(at, 1);
      how();
    };
    const request: Message & Request = Object.assign({}, message as Message & Request, {
      answer: end(answer),
      abort: end(() => this.reply(message, { type: 'aborted' })),
      fail: (error: string) => end(() => this.reply(message, { type: 'error', error }))(),
    });
    return request;
  }

  private reply({ id }: Message, answer: object) {
    queueMicrotask(() => {
      if (!this.terminated) this.onmessage?.({ data: { id, ...answer } } as MessageEvent);
    });
  }

  terminate() {
    this.terminated = true;
    this.audio.clear();
  }
}

/** What the workers have been asked, over all of them, and what they wait with. */
const workers = {
  all: [] as FakeWorker[],
  /** Messages to a worker that was terminated. */
  afterTerminate: [] as Message[],
  ffts: [] as FftRequest[],
  /** Those that have been answered. */
  draws: [] as DrawRequest[],
  /** The generations before which everything was dropped. */
  aborted: [] as number[],
  /** The canvases handed over. */
  canvasIds: [] as string[],
  holdsFfts: false,
  holdsDraws: false,
  heldFfts: [] as FftRequest[],
  heldDraws: [] as DrawRequest[],
  live: () => workers.all.filter((worker) => !worker.terminated),
  /** The ids of the audio held in the workers in use. */
  audio: () => [...new Set(workers.live().flatMap((worker) => [...worker.audio]))],
  /** Forgets what has been asked until now. */
  clear() {
    for (const list of [workers.ffts, workers.draws, workers.aborted, workers.canvasIds]) {
      list.length = 0;
    }
  },
};

/**
 * Fake workers for the real orchestrator, pool and client of `@dawcore/spectrogram`:
 * new ones for each test of the file that calls this. Call it before the file's own
 * `afterEach`, which then runs first and unmounts: no worker may be left after it, and
 * none asked once it was terminated.
 */
export function installFakeWorkers() {
  beforeEach(() => {
    workers.clear();
    for (const list of [workers.all, workers.afterTerminate, workers.heldFfts, workers.heldDraws]) {
      list.length = 0;
    }
    workers.holdsFfts = false;
    workers.holdsDraws = false;
    vi.stubGlobal('Worker', FakeWorker);
  });
  afterEach(() => {
    expect(workers.live()).toEqual([]);
    expect(workers.afterTerminate).toEqual([]);
  });
  return workers;
}
