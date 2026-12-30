// @vitest-environment jsdom
//
// #1039: random sequences of what a user and an app can do to the selected
// track and to the tracks, with `WebAudioProvider` shown and hidden in an
// `<Activity>`, compared with one model after every step. dawcore's test of
// this name runs the same sequences on `<daw-editor>`.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import React from 'react';
import { createTrack } from '@waveform-playlist/core';
import {
  compareSelections,
  createAnswers,
  FIXED_SELECTION_SEQUENCES,
  selectionSequence,
  SEQUENCE_TRACK_IDS,
} from '../../../../scripts/testing/selection-sequences.mjs';
import type { SelectionEditor } from '../../../../scripts/testing/selection-sequences.mjs';
import { adapterFactory, testArrangement, TestProvider } from './helpers/arrangementProvider';
import {
  useEditorControls,
  useEngineRefs,
  useSelectedTrackId,
  useTrackUse,
} from '../contexts/providerContexts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const makeTrack = (id: string) => ({
  ...createTrack({ name: id, kind: 'midi' as const, clips: [] }),
  id,
});

let probe: ReturnType<typeof useSelectedTrackId> &
  Pick<ReturnType<typeof useEditorControls>, 'setSelectedTrackId'> &
  Pick<ReturnType<typeof useEngineRefs>, 'playoutRef'> & {
    trackUse: ReturnType<typeof useTrackUse>;
  };
const Probe: React.FC = () => {
  const { setSelectedTrackId } = useEditorControls();
  const { playoutRef } = useEngineRefs();
  probe = { ...useSelectedTrackId(), setSelectedTrackId, playoutRef, trackUse: useTrackUse() };
  return null;
};

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1));
  });

async function createSelectionEditor(isStrict: boolean) {
  const arrangement = testArrangement(SEQUENCE_TRACK_IDS.map(makeTrack));
  const answers = createAnswers(arrangement);
  const factory = adapterFactory();
  let createAdapter = factory.createAdapter;
  let mode: 'visible' | 'hidden' = 'visible';
  const tree = () => {
    const shown = (
      <React.Activity mode={mode}>
        <TestProvider arrangement={arrangement} createAdapter={createAdapter}>
          <Probe />
        </TestProvider>
      </React.Activity>
    );
    return isStrict ? <React.StrictMode>{shown}</React.StrictMode> : shown;
  };
  const view = render(tree());
  const isBuilt = async () => {
    for (let turn = 0; turn < 20 && !probe.playoutRef.current; turn++) await settle();
    expect(probe.playoutRef.current).not.toBeNull();
    await settle();
  };
  await isBuilt();
  const editor: SelectionEditor = {
    // No result of act() is handed back: awaiting one lets timers run.
    choose: (id) => {
      act(() => probe.setSelectedTrackId(id));
    },
    chooseAfterEvent: (id) => {
      act(() => probe.trackUse.selectAfterEvent(id));
    },
    eventEnds: settle,
    edit: (change) => {
      act(change);
    },
    leave: () => {
      mode = 'hidden';
      view.rerender(tree());
    },
    comeBack: async () => {
      mode = 'visible';
      view.rerender(tree());
      await isBuilt();
    },
    newEngine: async () => {
      createAdapter = () => factory.createAdapter();
      view.rerender(tree());
      await isBuilt();
    },
    look: () => ({
      selected: probe.selectedTrackId,
      inEngine: probe.playoutRef.current?.getState().selectedTrackId,
    }),
  };
  return { arrangement, answers, makeTrack, editor };
}

// SELECTION_SEQUENCES=2000 SELECTION_SEED=5000 for a longer run by hand.
const RUNS = Number(process.env.SELECTION_SEQUENCES ?? 150);
const FIRST = Number(process.env.SELECTION_SEED ?? 1);

describe('the selected track of WebAudioProvider (#1039)', { timeout: 600_000 }, () => {
  it.each(FIXED_SELECTION_SEQUENCES.map((sequence, index) => ({ sequence, index })))(
    'is the model’s after every step of the written sequence $index',
    async ({ sequence }) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(await compareSelections(sequence, await createSelectionEditor(false))).toBeNull();
    }
  );

  it('is the model’s after every step of a random sequence', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const differences = [];
    for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
      const difference = await compareSelections(
        selectionSequence(seed),
        await createSelectionEditor(seed % 2 === 0)
      );
      if (difference) differences.push({ seed, ...difference });
      cleanup();
    }
    expect(differences).toEqual([]);
  });
});
