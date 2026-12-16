/**
 * `<daw-editor>` draws its tracks from the arrangement, their owner (#1010):
 * a change the adapter throws on stands in the arrangement (the engine emits
 * no `statechange` for it), and the editor shows it all the same, as the
 * React editor does. The engine's `statechange` brings the playback state.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  type FakeAdapter,
} from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import { sampleClip } from './helpers/samples';

const SAMPLE_RATE = 48000;
const TRACK_IDS = ['x', 'y'];
const TRACK_CALLS = ['setTracks', 'addTrack', 'removeTrack', 'updateTrack'] as const;

beforeAll(async () => {
  await import('../elements/daw-editor');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function midiTrack(id: string) {
  return {
    ...createTrack({
      name: id,
      kind: 'midi',
      clips: [
        {
          ...sampleClip({
            startSample: 0,
            durationSamples: SAMPLE_RATE,
            offsetSamples: 0,
            sampleRate: SAMPLE_RATE,
            sourceDurationSamples: SAMPLE_RATE,
            midiNotes: [],
          }),
          id: 'clip-' + id,
        },
      ],
    }),
    id,
  };
}

function audioTrack(id: string) {
  return {
    ...createTrack({
      name: id,
      clips: [
        {
          ...sampleClip({
            startSample: 0,
            durationSamples: SAMPLE_RATE,
            audioBuffer: makeAudioBuffer(1, SAMPLE_RATE),
          }),
          id: 'clip-' + id,
        },
      ],
    }),
    id,
  };
}

async function mountWithAdapter(): Promise<{
  editor: DawEditorElement;
  arrangement: Arrangement;
  fake: FakeAdapter;
}> {
  const fake = makeFakeAdapter({ sampleRate: SAMPLE_RATE });
  const editor = await mountEditor({ adapter: fake.adapter });
  const arrangement = createArrangement({ tracks: TRACK_IDS.map(midiTrack) });
  editor.arrangement = arrangement;
  await editor.updateComplete;
  expect(editor.engine).not.toBeNull();
  return { editor, arrangement, fake };
}

/** From now on, every track call of the adapter throws. */
function breakTrackCalls(fake: FakeAdapter): void {
  for (const name of TRACK_CALLS) {
    (fake.adapter[name] as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('adapter boom');
    });
  }
}

const rowIds = (editor: DawEditorElement, selector: string) =>
  Array.from(
    editor.shadowRoot!.querySelectorAll<HTMLElement>(selector),
    (row) => row.dataset.trackId
  );

interface Internals {
  _clipBuffers: Map<string, AudioBuffer>;
  _recomputeDuration(): void;
}

describe('<daw-editor> follows the arrangement when the adapter throws (#1010)', () => {
  it('a clip moved past the end makes the timeline longer', async () => {
    const { editor, arrangement, fake } = await mountWithAdapter();
    expect(editor.duration).toBe(1);
    breakTrackCalls(fake);

    expect(() => arrangement.moveClip('clip-x', 4)).toThrow('adapter boom');
    await editor.updateComplete;

    expect(editor.duration).toBe(5);
  });

  it('a removed track leaves the controls rows and the lanes', async () => {
    const { editor, arrangement, fake } = await mountWithAdapter();
    expect(rowIds(editor, '.controls-row')).toEqual(TRACK_IDS);
    breakTrackCalls(fake);

    expect(() => arrangement.removeTrack('y')).toThrow('adapter boom');
    await editor.updateComplete;

    expect(arrangement.getTracks().map((t) => t.id)).toEqual(['x']);
    expect(rowIds(editor, '.controls-row')).toEqual(['x']);
    expect(rowIds(editor, '.track-row')).toEqual(['x']);
  });

  it('a track added with its audio gets the clip drawn (its buffer taken for peaks)', async () => {
    const { editor, arrangement, fake } = await mountWithAdapter();
    breakTrackCalls(fake);

    expect(() => arrangement.addTrack(audioTrack('z'))).toThrow('adapter boom');
    await editor.updateComplete;

    expect((editor as unknown as Internals)._clipBuffers.has('clip-z')).toBe(true);
    expect(rowIds(editor, '.controls-row')).toEqual(['x', 'y', 'z']);
  });
});

describe('<daw-editor> draws what changed while it was out of the page (#1010)', () => {
  // A disconnect lets the adapter go: the reconnect has no engine to draw from.
  it('a track added meanwhile gets its clip taken for peaks when the editor is back', async () => {
    const { editor, arrangement } = await mountWithAdapter();
    editor.remove();

    arrangement.addTrack(audioTrack('z'));
    document.body.appendChild(editor);
    await editor.updateComplete;

    expect(editor.engine).toBeNull();
    expect((editor as unknown as Internals)._clipBuffers.has('clip-z')).toBe(true);
    expect(rowIds(editor, '.controls-row')).toEqual(['x', 'y', 'z']);
  });
});

describe('<daw-editor> draws a tracks change once (#1010)', () => {
  it('a clip move with a working adapter recomputes the duration once', async () => {
    const { editor, arrangement } = await mountWithAdapter();
    const recompute = vi.spyOn(editor as unknown as Internals, '_recomputeDuration');

    arrangement.moveClip('clip-x', 4);
    await editor.updateComplete;

    expect(editor.duration).toBe(5);
    expect(recompute).toHaveBeenCalledTimes(1);
  });

  it('a clip move with no engine recomputes the duration once', async () => {
    const editor = await mountEditor({ adapter: null });
    const arrangement = createArrangement({ tracks: TRACK_IDS.map(midiTrack) });
    editor.arrangement = arrangement;
    await editor.updateComplete;
    const recompute = vi.spyOn(editor as unknown as Internals, '_recomputeDuration');

    arrangement.moveClip('clip-x', 4);
    await editor.updateComplete;

    expect(editor.duration).toBe(5);
    expect(recompute).toHaveBeenCalledTimes(1);
  });
});
