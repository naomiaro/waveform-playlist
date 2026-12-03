/**
 * An editor with no engine (no adapter) follows its arrangement by itself
 * (#973): no engine `statechange` brings the render or the timeline's
 * duration, so the arrangement's own delivery does.
 */
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import { mountEditor } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import { sampleClip } from './helpers/samples';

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

    arrangement.moveClip('one', 'clip-one', 4);
    await editor.updateComplete;

    expect(editor.duration).toBe(5);
  });

  it('a clip moved while the editor is out of the page: the timeline is longer when it is back', async () => {
    const { editor, arrangement } = await mountWithoutEngine();
    editor.remove();

    arrangement.moveClip('one', 'clip-one', 4);
    document.body.appendChild(editor);
    await editor.updateComplete;

    expect(editor.duration).toBe(5);
  });
});
