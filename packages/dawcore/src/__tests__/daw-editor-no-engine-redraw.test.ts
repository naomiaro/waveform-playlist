/**
 * An editor with no engine (no adapter) follows its arrangement by itself
 * (#973): no engine `statechange` brings the render or the timeline's
 * duration, so the arrangement's own delivery does. The load events of a
 * track change come the same way (#1009).
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import { makeAudioBuffer, mountEditor, stubPeakPipeline } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import { sampleClip, sampleMidiClip } from './helpers/samples';

const SAMPLE_RATE = 48000;
const TRACK_IDS = ['one', 'two', 'three'];

beforeAll(async () => {
  await import('../elements/daw-editor');
});

afterEach(() => {
  document.body.innerHTML = '';
});

function midiArrangement(): Arrangement {
  return createArrangement({
    tracks: TRACK_IDS.map((id) => ({
      ...createTrack({
        name: id,
        kind: 'midi',
        clips: [
          {
            ...sampleMidiClip({
              startSample: 0,
              durationSamples: SAMPLE_RATE,
              offsetSamples: 0,
              sampleRate: SAMPLE_RATE,
              midiNotes: [],
            }),
            id: 'clip-' + id,
          },
        ],
      }),
      id,
    })),
  });
}

async function mountWithoutEngine(): Promise<{
  editor: DawEditorElement;
  arrangement: Arrangement;
}> {
  const editor = await mountEditor({ adapter: null });
  const arrangement = midiArrangement();
  editor.arrangement = arrangement;
  await editor.updateComplete;
  return { editor, arrangement };
}

const rowIds = (editor: DawEditorElement, selector: string) =>
  Array.from(
    editor.shadowRoot!.querySelectorAll<HTMLElement>(selector),
    (row) => row.dataset.trackId
  );

describe('<daw-editor> with no engine follows its arrangement (#973)', () => {
  it('a track reorder redraws the controls rows and the lanes', async () => {
    const { editor, arrangement } = await mountWithoutEngine();
    expect(rowIds(editor, '.controls-row')).toEqual(TRACK_IDS);

    arrangement.reorderTrack('three', 0);
    await editor.updateComplete;

    const expected = ['three', 'one', 'two'];
    expect(rowIds(editor, '.controls-row')).toEqual(expected);
    expect(rowIds(editor, '.track-row')).toEqual(expected);
  });

  it('a clip moved past the end makes the timeline longer', async () => {
    const { editor, arrangement } = await mountWithoutEngine();
    expect(editor.duration).toBe(1);

    arrangement.moveClip('clip-one', 4);
    await editor.updateComplete;

    expect(editor.duration).toBe(5);
  });

  it('a clip moved while the editor is out of the page: the timeline is longer when it is back', async () => {
    const { editor, arrangement } = await mountWithoutEngine();
    editor.remove();

    arrangement.moveClip('clip-one', 4);
    document.body.appendChild(editor);
    await editor.updateComplete;

    expect(editor.duration).toBe(5);
  });
});

describe('<daw-editor> with no engine sends the load events of a track change (#1009)', () => {
  /** Every load event from now on, as "type trackId". */
  function loadEvents(editor: DawEditorElement): string[] {
    const heard: string[] = [];
    for (const type of ['daw-track-ready', 'daw-track-error', 'daw-clip-ready', 'daw-clip-error']) {
      editor.addEventListener(type, (event) =>
        heard.push(type + ' ' + (event as CustomEvent<{ trackId: string }>).detail.trackId)
      );
    }
    return heard;
  }

  it('a track added with its audio is announced once, and its removal announces nothing', async () => {
    const { editor, arrangement } = await mountWithoutEngine();
    stubPeakPipeline(editor);
    const heard = loadEvents(editor);
    const sourcesChanged = vi.fn();
    arrangement.sources.subscribe(sourcesChanged);
    const clip = sampleClip({
      startSample: 0,
      durationSamples: SAMPLE_RATE,
      audioBuffer: makeAudioBuffer(1, SAMPLE_RATE),
    });

    arrangement.addTrack({ ...createTrack({ name: 'four', clips: [clip] }), id: 'four' });
    expect(heard).toEqual(['daw-track-ready four']);

    arrangement.removeTrack('four');
    await editor.updateComplete;
    expect(heard).toEqual(['daw-track-ready four']);
    // No source changed: the events came from the change of the tracks alone.
    expect(sourcesChanged).not.toHaveBeenCalled();
  });
});
