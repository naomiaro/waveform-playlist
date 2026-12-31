/**
 * The peaks of `<daw-editor>`'s clips when their generations are slow
 * (#1010): a sync while a clip's peaks are being made does not start them
 * again, and a result lands only while it is still the clip's latest and the
 * caches name its buffer and part. The pipeline here holds every generation
 * until the test settles it, and tags each result with what it was made from.
 * Also the peaks of an editor with no engine (#1009).
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { createClipFromSeconds, createTrack, type ArrangementTrack } from '@waveform-playlist/core';
import { makeAudioBuffer, makePipelineStub, mountEditor, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';

beforeAll(async () => {
  await import('../elements/daw-editor');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

interface TaggedPeaks {
  data: Int16Array[];
  length: number;
  bits: 16;
  tag: string;
}

const bufferIds = new WeakMap<object, number>();
let nextBufferId = 1;
function bufferId(buffer: object): number {
  let id = bufferIds.get(buffer);
  if (!id) {
    id = nextBufferId++;
    bufferIds.set(buffer, id);
  }
  return id;
}
const tagOf = (buffer: object, offset: number, duration: number, spp: number, mono: boolean) =>
  bufferId(buffer) + ':' + offset + ':' + duration + ':' + spp + (mono ? ':mono' : '');

interface Held {
  resolve(): void;
  reject(): void;
  abort(): void;
}

/** A peak pipeline whose generations wait for the test; a buffer made once can be re-sliced. */
function heldPipeline(options: { abortOnTerminate?: boolean } = {}) {
  const made = new WeakSet<object>();
  const pending: Held[] = [];
  let calls = 0;
  return makePipelineStub({
    pending,
    get calls() {
      return calls;
    },
    failedAttempts: () => 0,
    generatePeaks(buffer: AudioBuffer, spp: number, mono: boolean, offset = 0, duration = 0) {
      calls++;
      const tag = tagOf(buffer, offset, duration, spp, mono);
      return new Promise<TaggedPeaks>((resolve, reject) => {
        pending.push({
          resolve: () => {
            made.add(buffer);
            resolve({ data: [new Int16Array(2)], length: 1, bits: 16, tag });
          },
          reject: () => reject(new Error('generation failed')),
          abort: () => reject(new DOMException('cancelled', 'AbortError')),
        });
      });
    },
    reextractPeaks(
      buffers: Map<string, AudioBuffer>,
      spp: number,
      mono: boolean,
      offsets?: Map<string, { offsetSamples: number; durationSamples: number }>
    ) {
      const out = new Map<string, TaggedPeaks>();
      for (const [id, buffer] of buffers) {
        if (!made.has(buffer)) continue;
        const part = offsets?.get(id);
        const offset = part?.offsetSamples ?? 0;
        const duration = part?.durationSamples ?? buffer.length - offset;
        const tag = tagOf(buffer, offset, duration, spp, mono);
        out.set(id, { data: [new Int16Array(2)], length: 1, bits: 16, tag });
      }
      return out;
    },
    cacheWaveformData(buffer: AudioBuffer) {
      made.add(buffer);
    },
    /** As the real pipeline: what runs rejects with an AbortError (the editor ended it). */
    terminate() {
      if (!options.abortOnTerminate) return;
      for (const held of pending.splice(0)) held.abort();
    },
  });
}
type Pipeline = ReturnType<typeof heldPipeline>;

interface Internals {
  _peakPipeline: unknown;
  _peaksData: Map<string, TaggedPeaks>;
  _clipSources: Map<string, AudioBuffer>;
  _clipOffsets: Map<string, { offsetSamples: number; durationSamples: number }>;
  _loadedTracks(): {
    clips: { id: string; offset: number; duration: number; audioBuffer?: AudioBuffer }[];
  }[];
  renderSamplesPerPixel: number;
  mono: boolean;
}
const internals = (editor: DawEditorElement) => editor as unknown as Internals;

/**
 * What differs between the editor's peak caches and a fresh generation of
 * every loaded clip: its buffer, its part, its peaks, and nothing for a clip
 * that is gone.
 */
function peakMismatches(editor: DawEditorElement): string[] {
  const host = internals(editor);
  const out: string[] = [];
  const want = new Map<string, string>();
  for (const track of host._loadedTracks()) {
    for (const clip of track.clips) {
      const buffer = clip.audioBuffer;
      if (!buffer) continue;
      const rate = buffer.sampleRate;
      const offset = Math.round(clip.offset * rate);
      const duration = Math.round((clip.offset + clip.duration) * rate) - offset;
      want.set(clip.id, tagOf(buffer, offset, duration, host.renderSamplesPerPixel, host.mono));
      const part = host._clipOffsets.get(clip.id);
      if (part?.offsetSamples !== offset || part?.durationSamples !== duration) {
        out.push('part ' + clip.id);
      }
      if (host._clipSources.get(clip.id) !== buffer) out.push('buffer ' + clip.id);
    }
  }
  for (const [id, tag] of want) {
    const peaks = host._peaksData.get(id);
    if (!peaks) out.push('peaks missing ' + id);
    else if (peaks.tag !== tag) out.push('peaks stale ' + id);
  }
  for (const id of host._peaksData.keys()) if (!want.has(id)) out.push('peaks extra ' + id);
  for (const id of host._clipSources.keys()) if (!want.has(id)) out.push('buffer extra ' + id);
  return out;
}

const RATE = 48000;

function audioTrack(id: string, clipId: string, offset = 0): ArrangementTrack {
  const clip = createClipFromSeconds({
    audioBuffer: makeAudioBuffer(4, RATE),
    start: 0,
    duration: 1,
    offset,
  });
  return { ...createTrack({ name: id, clips: [{ ...clip, id: clipId }] }), id } as ArrangementTrack;
}

async function settle(editor: DawEditorElement): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await tick();
    await editor.updateComplete;
  }
}

async function resolveAll(editor: DawEditorElement, pipeline: Pipeline): Promise<void> {
  while (pipeline.pending.length) pipeline.pending.shift()!.resolve();
  await settle(editor);
}

async function setup(options: { abortOnTerminate?: boolean } = {}): Promise<{
  editor: DawEditorElement;
  arrangement: Arrangement;
  pipeline: Pipeline;
}> {
  const pipeline = heldPipeline(options);
  const editor = await mountEditor({
    before: (e) => {
      internals(e)._peakPipeline = pipeline;
    },
  });
  internals(editor)._peakPipeline = pipeline;
  const arrangement = createArrangement({
    tracks: [audioTrack('x', 'cx', 0.5), audioTrack('y', 'cy')],
  });
  editor.arrangement = arrangement;
  await settle(editor);
  return { editor, arrangement, pipeline };
}

describe('<daw-editor> peaks while their generations are slow (#1010)', () => {
  it('a clip removed and brought back by an undo while its peaks are made keeps its caches', async () => {
    const { editor, arrangement, pipeline } = await setup();

    arrangement.removeClip('cx');
    await settle(editor);
    arrangement.undo();
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
  });

  it('the result of a clip removed meanwhile is dropped', async () => {
    const { editor, arrangement, pipeline } = await setup();

    arrangement.removeClip('cx');
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
  });

  it('the results of clips swapped out meanwhile are dropped', async () => {
    const { editor, pipeline } = await setup();

    editor.arrangement = createArrangement({ tracks: [audioTrack('z', 'cz')] });
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
  });

  it('a trim being made, then updateClip: the earlier result does not replace the later peaks', async () => {
    const { editor, arrangement, pipeline } = await setup();
    await resolveAll(editor, pipeline);

    arrangement.trimClip('cx', 'right', -0.2);
    await settle(editor);
    editor.updateClip('cx', { offset: 1 });
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
  });

  it('a trim being made, updateClip, then an undo back to the part being made', async () => {
    const { editor, arrangement, pipeline } = await setup();
    await resolveAll(editor, pipeline);

    arrangement.trimClip('cx', 'right', -0.2);
    await settle(editor);
    editor.updateClip('cx', { offset: 1 });
    await settle(editor);
    arrangement.undo();
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
  });

  it('a trim whose generation fails is made again by the next change', async () => {
    const { editor, arrangement, pipeline } = await setup();
    await resolveAll(editor, pipeline);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    arrangement.trimClip('cx', 'right', -0.2);
    await settle(editor);
    while (pipeline.pending.length) pipeline.pending.shift()!.reject();
    await settle(editor);
    const before = pipeline.calls;
    arrangement.moveClip('cy', 3);
    await settle(editor);

    expect(pipeline.calls - before).toBe(1);
    await resolveAll(editor, pipeline);
    expect(peakMismatches(editor)).toEqual([]);
  });

  it('two trims before any peaks, the older results first: the latest is not made again', async () => {
    const { editor, arrangement, pipeline } = await setup();

    arrangement.trimClip('cx', 'right', -0.2);
    await settle(editor);
    arrangement.trimClip('cx', 'right', -0.2);
    await settle(editor);
    // Every generation but the latest settles (cy's first, cx's first two).
    while (pipeline.pending.length > 1) pipeline.pending.shift()!.resolve();
    await settle(editor);
    const before = pipeline.calls;
    arrangement.moveClip('cy', 3);
    await settle(editor);

    expect(pipeline.calls - before).toBe(0);
    await resolveAll(editor, pipeline);
    expect(peakMismatches(editor)).toEqual([]);
  });

  it('a trim away and back: the older generation of the same part fails, the later one lands', async () => {
    const { editor, arrangement, pipeline } = await setup();
    await resolveAll(editor, pipeline);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    arrangement.trimClip('cx', 'right', -0.2);
    await settle(editor);
    const older = pipeline.pending.length - 1;
    arrangement.trimClip('cx', 'right', 0.2);
    await settle(editor);
    arrangement.trimClip('cx', 'right', -0.2);
    await settle(editor);
    pipeline.pending.splice(older, 1)[0].reject();
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
  });

  it('a trim away and back with a zoom between: the older result of the same part lands last and is dropped', async () => {
    const { editor, arrangement, pipeline } = await setup();
    await resolveAll(editor, pipeline);

    arrangement.trimClip('cx', 'right', -0.2);
    await settle(editor);
    arrangement.trimClip('cx', 'right', 0.2);
    await settle(editor);
    editor.samplesPerPixel = 2048;
    await settle(editor);
    arrangement.trimClip('cx', 'right', -0.2);
    await settle(editor);
    // The newest first, the oldest last.
    while (pipeline.pending.length) {
      pipeline.pending.pop()!.resolve();
      await settle(editor);
    }

    expect(peakMismatches(editor)).toEqual([]);
  });

  it('an older generation of another part fails: the current part lands', async () => {
    const { editor, arrangement, pipeline } = await setup();
    await resolveAll(editor, pipeline);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    arrangement.trimClip('cx', 'right', -0.2);
    await settle(editor);
    arrangement.trimClip('cx', 'right', -0.1);
    await settle(editor);
    pipeline.pending.shift()!.reject();
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
  });

  it('the same clips in two editors: each makes its own peaks', async () => {
    const first = heldPipeline();
    const second = heldPipeline();
    const one = await mountEditor({ before: (e) => void (internals(e)._peakPipeline = first) });
    const two = await mountEditor({
      adapter: null,
      before: (e) => void (internals(e)._peakPipeline = second),
    });
    internals(one)._peakPipeline = first;
    internals(two)._peakPipeline = second;
    const tracks = [audioTrack('x', 'cx')];
    const a1 = createArrangement({ tracks });
    one.arrangement = a1;
    two.arrangement = createArrangement({ tracks });
    await settle(one);

    a1.trimClip('cx', 'right', -0.3);
    await settle(one);
    await resolveAll(two, second);
    await resolveAll(one, first);

    expect(peakMismatches(one)).toEqual([]);
    expect(peakMismatches(two)).toEqual([]);
  });
});

describe('<daw-editor> moved while its peaks are made (#683)', () => {
  it('moved in the same task: every clip gets its peaks', async () => {
    const { editor, pipeline } = await setup({ abortOnTerminate: true });
    expect(pipeline.pending.length).toBe(2);
    const parent = editor.parentNode!;
    editor.remove();
    parent.appendChild(editor);
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
  });

  it('removed, then put back later: every clip gets its peaks, and nothing is warned', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, pipeline } = await setup({ abortOnTerminate: true });
    const parent = editor.parentNode!;
    editor.remove();
    await settle(editor);
    parent.appendChild(editor);
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
    expect(warn.mock.calls.filter((c) => /peak/i.test(String(c[0])))).toEqual([]);
  });
});

/** What the caches hold of each clip, in samples of its buffer. */
const cachedParts = (editor: DawEditorElement) =>
  Object.fromEntries(
    [...internals(editor)._clipOffsets].map(([id, part]) => [
      id,
      [part.offsetSamples, part.durationSamples],
    ])
  );

describe('<daw-editor> with no engine keeps its peaks in step with its arrangement (#1009)', () => {
  /** Reparented: its engine and its adapter are gone, its peaks are made. */
  async function setupMoved() {
    const made = await setup();
    await resolveAll(made.editor, made.pipeline);
    const parent = made.editor.parentNode!;
    made.editor.remove();
    parent.appendChild(made.editor);
    await settle(made.editor);
    expect(made.editor.engine).toBeNull();
    expect(peakMismatches(made.editor)).toEqual([]);
    return made;
  }

  it('moved in the page, then a trim: the new part gets its peaks', async () => {
    const { editor, arrangement, pipeline } = await setupMoved();
    const calls = pipeline.calls;

    arrangement.trimClip('cx', 'left', 0.25);
    await resolveAll(editor, pipeline);

    expect(cachedParts(editor)).toEqual({ cx: [36000, 36000], cy: [0, 48000] });
    expect(pipeline.calls).toBe(calls + 1);
    expect(peakMismatches(editor)).toEqual([]);
  });

  it('moved in the page, then a split: both halves get their peaks', async () => {
    const { editor, arrangement, pipeline } = await setupMoved();

    arrangement.splitClip('cx', 0.25);
    await resolveAll(editor, pipeline);

    const [left, right] = arrangement.getTracks()[0].clips.map((clip) => clip.id);
    expect(cachedParts(editor)).toEqual({
      [left]: [24000, 12000],
      [right]: [36000, 36000],
      cy: [0, 48000],
    });
    expect(peakMismatches(editor)).toEqual([]);
  });

  it('moved in the page, then a track removed: its audio and its peaks are let go', async () => {
    const { editor, arrangement } = await setupMoved();

    arrangement.removeTrack('x');
    await settle(editor);

    expect([...internals(editor)._clipSources.keys()]).toEqual(['cy']);
    expect([...internals(editor)._peaksData.keys()]).toEqual(['cy']);
    expect(cachedParts(editor)).toEqual({ cy: [0, 48000] });
  });

  it('an arrangement handed in with its audio, and never an adapter: every clip gets its peaks', async () => {
    const pipeline = heldPipeline();
    const editor = await mountEditor({
      adapter: null,
      before: (e) => {
        internals(e)._peakPipeline = pipeline;
      },
    });
    const arrangement = createArrangement({
      tracks: [audioTrack('x', 'cx', 0.5), audioTrack('y', 'cy')],
    });
    editor.arrangement = arrangement;
    await resolveAll(editor, pipeline);

    expect(editor.engine).toBeNull();
    expect([...internals(editor)._peaksData.keys()]).toEqual(['cx', 'cy']);
    expect(peakMismatches(editor)).toEqual([]);

    arrangement.trimClip('cx', 'left', 0.25);
    await resolveAll(editor, pipeline);

    expect(cachedParts(editor)).toEqual({ cx: [36000, 36000], cy: [0, 48000] });
    expect(peakMismatches(editor)).toEqual([]);
  });
});

describe('<daw-editor> peaks made while the zoom changes (#1010)', () => {
  it('a first generation that lands after a zoom is drawn at the new zoom', async () => {
    const { editor, pipeline } = await setup();

    editor.samplesPerPixel = 2048;
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
  });

  it('a first generation that lands after mono is switched on is drawn in mono', async () => {
    const { editor, pipeline } = await setup();

    editor.mono = true;
    await settle(editor);
    await resolveAll(editor, pipeline);

    expect(peakMismatches(editor)).toEqual([]);
  });
});
