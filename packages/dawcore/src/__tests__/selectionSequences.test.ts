// #1039: random sequences of what a user and an app can do to the selected
// track and to the tracks, with `<daw-editor>` in the page and out of it,
// compared with one model after every step. browser's test of this name runs
// the same sequences on the React provider.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import {
  compareSelections,
  createAnswers,
  FIXED_SELECTION_SEQUENCES,
  selectionSequence,
  SEQUENCE_TRACK_IDS,
} from '../../../../scripts/testing/selection-sequences.mjs';
import type { SelectionEditor } from '../../../../scripts/testing/selection-sequences.mjs';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const makeTrack = (id: string) => ({
  ...createTrack({ name: id, kind: 'midi' as const, clips: [] }),
  id,
});

async function createSelectionEditor() {
  const element = await mountEditor();
  const arrangement = createArrangement({ tracks: SEQUENCE_TRACK_IDS.map(makeTrack) });
  const answers = createAnswers(arrangement);
  element.arrangement = arrangement;
  await tick();
  const giveAdapter = () => {
    element.adapter = makeFakeAdapter().adapter as unknown as typeof element.adapter;
  };
  const editor: SelectionEditor = {
    choose: (id) => {
      element.selectedTrackId = id;
    },
    // What the click of a checkbox in a custom controls row does.
    chooseAfterEvent: (trackId) =>
      (
        element as unknown as { _selectAfterEvent(event: { currentTarget: unknown }): void }
      )._selectAfterEvent({ currentTarget: { dataset: { trackId } } }),
    eventEnds: () => tick(2),
    edit: (change) => change(),
    leave: () => element.remove(),
    comeBack: async ({ withEngine }) => {
      document.body.append(element);
      if (withEngine) giveAdapter();
      await tick(2);
    },
    newEngine: async () => {
      if (!element.engine) giveAdapter();
      await tick(2);
    },
    look: () => {
      const selected = element.selectedTrackId;
      // The engine holds none while the track is gone (setTracks dropped it).
      const isThere = selected === null || arrangement.getTracks().some((t) => t.id === selected);
      const inEngine = isThere ? element.engine?.getState().selectedTrackId : undefined;
      return { selected, inEngine };
    },
  };
  return { arrangement, answers, makeTrack, editor };
}

// SELECTION_SEQUENCES=2000 SELECTION_SEED=5000 for a longer run by hand.
const RUNS = Number(process.env.SELECTION_SEQUENCES ?? 150);
const FIRST = Number(process.env.SELECTION_SEED ?? 1);

describe('the selected track of daw-editor (#1039)', { timeout: 600_000 }, () => {
  it.each(FIXED_SELECTION_SEQUENCES.map((sequence, index) => ({ sequence, index })))(
    'is the model’s after every step of the written sequence $index',
    async ({ sequence }) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(await compareSelections(sequence, await createSelectionEditor())).toBeNull();
    }
  );

  it('is the model’s after every step of a random sequence', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const differences = [];
    for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
      const difference = await compareSelections(
        selectionSequence(seed),
        await createSelectionEditor()
      );
      if (difference) differences.push({ seed, ...difference });
      document.body.innerHTML = '';
    }
    expect(differences).toEqual([]);
  });
});
