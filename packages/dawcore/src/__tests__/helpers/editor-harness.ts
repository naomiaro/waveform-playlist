/**
 * One harness for `<daw-editor>` tests that load audio (#848): a complete
 * fake `PlayoutAdapter` whose context decodes tagged bytes into buffers the
 * test chooses, a stubbed `fetch`, and helpers to mount an editor and wait
 * for its arrangement to finish loading.
 *
 * The editor's arrangement loads with its default loader (fetch, then
 * `audioContext.decodeAudioData`), so a test drives loading through these
 * two stubs instead of replacing editor internals.
 */
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { drawnChannelCount } from '@waveform-playlist/core';
import type { DawEditorElement } from '../../elements/daw-editor';

/** The minimal AudioBuffer the editor and the arrangement read. */
export function makeAudioBuffer(
  seconds = 2,
  sampleRate = 48000,
  channels = 1,
  /** Every sample. */
  sample = 0
): AudioBuffer {
  const length = Math.round(seconds * sampleRate);
  const data = Array.from({ length: channels }, () => new Float32Array(length).fill(sample));
  return {
    length,
    duration: length / sampleRate,
    sampleRate,
    numberOfChannels: channels,
    getChannelData: (channel: number) => data[channel],
    copyFromChannel: () => {},
    copyToChannel: () => {},
  } as unknown as AudioBuffer;
}

/** Bytes handed out by the stubs, by the tag the fake decoder reads. */
const tags = new WeakMap<ArrayBuffer, string>();

function taggedBytes(tag: string): ArrayBuffer {
  const bytes = new ArrayBuffer(8);
  tags.set(bytes, tag);
  return bytes;
}

interface Held {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
}

export interface FakeAdapter {
  adapter: {
    audioContext: AudioContext;
    ppqn: number;
    [method: string]: unknown;
  } & Record<string, Mock | unknown>;
  /** The buffer (or the error) the bytes of `tag` decode to. */
  setDecoded(tag: string, result: AudioBuffer | Error): void;
  /** Hold every later decode of `tag` until the test settles it. */
  holdDecode(tag: string): { resolve: () => void; reject: (error: Error) => void };
  /** How many times the bytes of `tag` were decoded. */
  decodeCount(tag: string): number;
}

/**
 * A fake playout adapter. `movesEnd`: one that has `setPlayEnd` and says
 * whether it plays, as both real adapters do; without it, the engine starts it
 * again for a moved end or a seek during playback.
 */
export function makeFakeAdapter(
  options: { sampleRate?: number; movesEnd?: boolean } = {}
): FakeAdapter {
  const sampleRate = options.sampleRate ?? 48000;
  const results = new Map<string, AudioBuffer | Error>();
  const held = new Map<string, Held>();
  const counts = new Map<string, number>();
  const decodeAudioData = vi.fn(async (bytes: ArrayBuffer): Promise<AudioBuffer> => {
    const tag = tags.get(bytes) ?? '';
    counts.set(tag, (counts.get(tag) ?? 0) + 1);
    const wait = held.get(tag);
    if (wait) await wait.promise;
    const result = results.get(tag) ?? makeAudioBuffer(2, sampleRate);
    if (result instanceof Error) throw result;
    return result;
  });
  let position = 0;
  let playing = false;
  const adapter = {
    audioContext: {
      sampleRate,
      state: 'running',
      outputLatency: 0,
      currentTime: 0,
      decodeAudioData,
      resume: vi.fn().mockResolvedValue(undefined),
    } as unknown as AudioContext,
    ppqn: 960,
    init: vi.fn().mockResolvedValue(undefined),
    setTracks: vi.fn(),
    addTrack: vi.fn(),
    removeTrack: vi.fn(),
    updateTrack: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn((t: number) => {
      position = t;
    }),
    getCurrentTime: vi.fn(() => position),
    isPlaying: vi.fn().mockReturnValue(false),
    setMasterVolume: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    setMusicalTime: vi.fn(),
    setLoop: vi.fn(),
    dispose: vi.fn(),
    ...(options.movesEnd
      ? {
          setPlayEnd: vi.fn(),
          play: vi.fn((start: number) => {
            playing = true;
            position = start;
          }),
          pause: vi.fn(() => {
            playing = false;
          }),
          stop: vi.fn(() => {
            playing = false;
          }),
          isPlaying: vi.fn(() => playing),
        }
      : {}),
  };
  return {
    adapter,
    setDecoded: (tag, result) => results.set(tag, result),
    holdDecode: (tag) => {
      let resolve!: () => void;
      let reject!: (error: Error) => void;
      const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      // A rejection the decoder never reads (the load was aborted) is not unhandled.
      promise.catch(() => {});
      held.set(tag, { promise, resolve, reject });
      return {
        resolve: () => {
          held.delete(tag);
          resolve();
        },
        reject: (error) => {
          held.delete(tag);
          reject(error);
        },
      };
    },
    decodeCount: (tag) => counts.get(tag) ?? 0,
  };
}

/**
 * The adapter's audio context is suspended: a play waits until `resume()`, or
 * is refused with the error of `refuse()`.
 */
export function suspendAudio(adapter: FakeAdapter['adapter']): {
  resume: () => void;
  refuse: (error: Error) => void;
} {
  const context = adapter.audioContext as unknown as { state: string };
  context.state = 'suspended';
  const waits: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
  adapter.init = vi.fn(
    () => new Promise<void>((resolve, reject) => void waits.push({ resolve, reject }))
  );
  return {
    resume: () => {
      context.state = 'running';
      waits.splice(0).forEach((wait) => wait.resolve());
    },
    refuse: (error) => waits.splice(0).forEach((wait) => wait.reject(error)),
  };
}

/** What a stubbed URL answers: bytes tagged with the URL, an HTTP status, or a rejection. */
export type FetchAnswer = 'ok' | number | Error;

let fetchAnswers: Map<string, FetchAnswer> | null = null;

/**
 * Stub `fetch` for these URLs (and any added later with another call). An
 * unknown URL rejects, so a test notices a fetch it did not expect.
 */
export function stubFetch(answers: Record<string, FetchAnswer>): Mock {
  fetchAnswers = new Map([...(fetchAnswers ?? []), ...Object.entries(answers)]);
  const map = fetchAnswers;
  const fetchStub = vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const answer = map.get(url);
    if (answer === undefined) throw new Error('fetch not stubbed for ' + url);
    if (answer instanceof Error) throw answer;
    const ok = answer === 'ok';
    return {
      ok,
      status: ok ? 200 : answer,
      statusText: ok ? 'OK' : 'Error',
      arrayBuffer: async () => taggedBytes(url),
    } as unknown as Response;
  });
  vi.stubGlobal('fetch', fetchStub);
  return fetchStub;
}

export function restoreFetch(): void {
  fetchAnswers = null;
  vi.unstubAllGlobals();
}

/** A `File` whose bytes decode under `tag` (its name by default). */
export function makeAudioFile(name: string, tag: string = name, type = 'audio/wav'): File {
  const file = new File([new Uint8Array(8)], name, { type });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => taggedBytes(tag) });
  return file;
}

/** Let timers of 0 ms (the deferred connects, the entry flush) and microtasks run. */
export async function tick(times = 1): Promise<void> {
  for (let i = 0; i < times; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

interface EditorInternals {
  _arrangement: {
    sources: { getSnapshot(): { isLoading: boolean } };
  };
}

/**
 * Append a `<daw-editor>` holding `html`, with `adapter` set before it
 * connects (a fresh fake by default; `null` for none), and wait for the
 * deferred connects and the entry flush.
 */
export async function mountEditor(
  options: {
    adapter?: FakeAdapter['adapter'] | null;
    html?: string;
    parent?: HTMLElement;
    /** Called with the editor before it connects (stub internals here). */
    before?: (editor: DawEditorElement) => void;
  } = {}
): Promise<DawEditorElement> {
  const editor = document.createElement('daw-editor') as DawEditorElement;
  options.before?.(editor);
  const adapter = options.adapter === undefined ? makeFakeAdapter().adapter : options.adapter;
  if (adapter) (editor as unknown as { adapter: unknown }).adapter = adapter;
  if (options.html) editor.innerHTML = options.html;
  (options.parent ?? document.body).appendChild(editor);
  await tick(2);
  return editor;
}

/**
 * The inner control (`[part="control"]`) of one of the elements in a
 * track's `<daw-track-controls>` strip (`daw-mute-button`,
 * `daw-solo-button`, `daw-volume-slider`, `daw-pan-slider`), once the
 * editor, the strip and the element have drawn.
 */
export async function stripControl(
  editor: HTMLElement,
  trackId: string,
  tag: 'daw-mute-button' | 'daw-solo-button' | 'daw-volume-slider' | 'daw-pan-slider'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  type Drawn = HTMLElement & { updateComplete: Promise<unknown> };
  await (editor as Drawn).updateComplete;
  const strip = [...(editor.shadowRoot?.querySelectorAll('daw-track-controls') ?? [])].find(
    (s) => (s as unknown as { trackId: string }).trackId === trackId
  ) as Drawn | undefined;
  if (!strip) throw new Error('stripControl: no strip for track ' + trackId);
  await strip.updateComplete;
  const el = strip.shadowRoot?.querySelector(tag) as Drawn | null;
  if (!el) throw new Error('stripControl: no <' + tag + '> in the strip');
  await el.updateComplete;
  return el.shadowRoot?.querySelector('[part="control"]');
}

/**
 * Give the editor's timeline a width: happy-dom measures every element at
 * zero, and a pointer is held to the timeline drawn, so every press would be
 * at 0. `vi.restoreAllMocks()` undoes it.
 */
export function stubTimelineWidth(width = 100_000): void {
  const measure = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: Element
  ): DOMRect {
    const rect = measure.call(this);
    return this.classList?.contains('timeline')
      ? new DOMRect(rect.x, rect.y, width, rect.height)
      : rect;
  });
}

/**
 * Give the editor's control rows (the `.controls-row` wrappers) a box: happy-dom
 * measures every element at zero, and a reorder grab whose row has no box
 * is refused (#484). Row i of its column is `height` tall at `i * height`;
 * every other element measures as before. `vi.restoreAllMocks()` undoes it.
 */
export function stubTrackRowRects(height = 40): void {
  const measure = Element.prototype.getBoundingClientRect;
  // Stubbed already in this test: a second spy would measure through the first.
  if (vi.isMockFunction(measure)) return;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: Element
  ): DOMRect {
    if (!this.classList?.contains('controls-row')) return measure.call(this);
    const column = this.closest('.controls-column');
    const rows = column ? [...column.querySelectorAll('.controls-row')] : [this];
    const top = Math.max(0, rows.indexOf(this)) * height;
    return {
      top,
      height,
      bottom: top + height,
      left: 0,
      right: 100,
      width: 100,
      x: 0,
      y: top,
      toJSON: () => ({}),
    } as DOMRect;
  });
}

/** Wait until no source of the editor's arrangement is pending, then one more tick. */
export async function settle(editor: DawEditorElement, maxTicks = 50): Promise<void> {
  const internals = editor as unknown as EditorInternals;
  for (let i = 0; i < maxTicks; i++) {
    await tick();
    if (!internals._arrangement.sources.getSnapshot().isLoading) {
      await tick();
      return;
    }
  }
  throw new Error('settle: sources still loading after ' + maxTicks + ' ticks');
}

/** Peak data with no samples: enough for the editor to draw a clip. */
export function makePeakData(channels = 1) {
  return {
    data: Array.from({ length: channels }, () => new Int16Array(0)),
    length: 0,
    bits: 16 as const,
  };
}

/**
 * A stub pipeline's `drawnChannels`: the real rule (core's `drawnChannelCount`)
 * for a buffer with no peaks file.
 */
export function stubDrawnChannels(audioBuffer: AudioBuffer, mono: boolean): number {
  return drawnChannelCount({ mono, audioChannels: audioBuffer.numberOfChannels });
}

/** Every method of `PeakPipeline` the editor and its parts call, as a stub. */
export type PipelineStub = Record<
  | 'generatePeaks'
  | 'cacheWaveformData'
  | 'hasPeaks'
  | 'needsGeneration'
  | 'needsWorker'
  | 'reextractPeaks'
  | 'segmentScale'
  | 'segmentPeaks'
  | 'keepOnly'
  | 'failedAttempts'
  | 'drawnChannels'
  | 'terminate',
  Mock
>;

function pipelineStubMethods(): PipelineStub {
  return {
    // Cut with the channels the clip is drawn with, as the real pipeline does:
    // a cut with other channels is cut again and, with no data here, dropped.
    generatePeaks: vi.fn((buffer: AudioBuffer, _spp: number, viewMono: boolean) =>
      Promise.resolve(makePeakData(stubDrawnChannels(buffer, viewMono)))
    ),
    cacheWaveformData: vi.fn(),
    hasPeaks: vi.fn().mockReturnValue(false),
    needsGeneration: vi.fn().mockReturnValue(false),
    needsWorker: vi.fn().mockReturnValue(true),
    reextractPeaks: vi.fn().mockReturnValue(new Map()),
    segmentScale: vi.fn().mockReturnValue(null),
    segmentPeaks: vi.fn().mockReturnValue(null),
    keepOnly: vi.fn(),
    failedAttempts: vi.fn().mockReturnValue(0),
    drawnChannels: vi.fn(stubDrawnChannels),
    terminate: vi.fn(),
  };
}

/**
 * The one fake `PeakPipeline` of the tests (its Web Worker does not run under
 * happy-dom): every method stubbed, resolving empty peaks at once, with the
 * test's own methods in `overrides`. A new pipeline method is added here.
 */
export function makePipelineStub<
  T extends Partial<Record<keyof PipelineStub, unknown>> = Record<never, never>,
>(overrides?: T): Omit<PipelineStub, keyof T> & T {
  // Descriptors, not a spread: an override can be a getter (a call count).
  return Object.defineProperties(
    pipelineStubMethods(),
    Object.getOwnPropertyDescriptors(overrides ?? {})
  ) as unknown as Omit<PipelineStub, keyof T> & T;
}

/** Replace the editor's peak pipeline with `makePipelineStub()`. */
export function stubPeakPipeline(editor: DawEditorElement): PipelineStub {
  const pipeline = makePipelineStub();
  (editor as unknown as { _peakPipeline: unknown })._peakPipeline = pipeline;
  return pipeline;
}

/** A clip of `appendTrackElement`'s config (the shape `editor.addTrack` takes). */
interface ElementClipConfig {
  src?: string;
  peaksSrc?: string;
  start?: number;
  duration?: number;
  offset?: number;
  gain?: number;
  name?: string;
  fadeIn?: number;
  fadeOut?: number;
  fadeInType?: string;
  fadeOutType?: string;
  midiNotes?: unknown[];
  midiChannel?: number;
  midiProgram?: number;
}

/**
 * Append a `<daw-track>` (with clip elements of its kind) built from a track
 * config and wait for it to enter the arrangement: the page markup that
 * `editor.addTrack()` made until #848 PR 3 (it makes no element since).
 * Resolves with the element. A page track that enters into an empty history
 * is not an undo step (the page-load rule).
 */
export async function appendTrackElement(
  editor: HTMLElement,
  config: {
    name?: string;
    volume?: number;
    pan?: number;
    muted?: boolean;
    soloed?: boolean;
    kind?: 'audio' | 'midi';
    renderMode?: string;
    clips?: ElementClipConfig[];
    midi?: { notes: unknown[]; channel?: number; program?: number };
  } = {}
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const trackEl = document.createElement('daw-track') as any;
  if (config.name !== undefined) trackEl.setAttribute('name', config.name);
  if (config.volume !== undefined) trackEl.setAttribute('volume', String(config.volume));
  if (config.pan !== undefined) trackEl.setAttribute('pan', String(config.pan));
  if (config.muted) trackEl.setAttribute('muted', '');
  if (config.soloed) trackEl.setAttribute('soloed', '');
  const kind = config.kind ?? (config.midi ? 'midi' : undefined);
  if (kind) trackEl.setAttribute('kind', kind);
  if (config.renderMode) trackEl.setAttribute('render-mode', config.renderMode);
  const clips = [...(config.clips ?? [])];
  if (config.midi) {
    clips.push({
      midiNotes: config.midi.notes,
      midiChannel: config.midi.channel,
      midiProgram: config.midi.program,
    });
  }
  for (const c of clips) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const clipEl = document.createElement(
      kind === 'midi' ? 'daw-midi-clip' : 'daw-audio-clip'
    ) as any;
    const attrs: [string, unknown][] = [
      ['src', c.src],
      ['peaks-src', c.peaksSrc],
      ['start', c.start],
      ['duration', c.duration],
      ['offset', c.offset],
      ['gain', c.gain],
      ['name', c.name],
      ['fade-in', c.fadeIn],
      ['fade-out', c.fadeOut],
      ['fade-in-type', c.fadeInType],
      ['fade-out-type', c.fadeOutType],
      ['midi-channel', c.midiChannel],
      ['midi-program', c.midiProgram],
    ];
    for (const [name, value] of attrs) {
      if (value !== undefined) clipEl.setAttribute(name, String(value));
    }
    if (c.midiNotes !== undefined) clipEl.midiNotes = c.midiNotes;
    trackEl.appendChild(clipEl);
  }
  editor.appendChild(trackEl);
  const internals = editor as unknown as {
    _arrangement: { getTracks(): readonly { id: string }[] };
  };
  for (let i = 0; i < 50; i++) {
    if (internals._arrangement.getTracks().some((t) => t.id === trackEl.trackId)) return trackEl;
    await tick();
  }
  throw new Error('appendTrackElement: the track did not enter (no adapter?)');
}
