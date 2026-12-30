// @vitest-environment jsdom
//
// A MIDI clip that names its file: the app gives the loader to the arrangement,
// and the provider draws the clip while it loads and is ready once it has.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, waitFor } from '@testing-library/react';
import { isMidiClip } from '@waveform-playlist/core';
import type { LoadingMidiClip, NewTrack } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import type { Arrangement, LoadMidiSource, MidiSource } from '@waveform-playlist/engine';
import { Waveform } from '../components/Waveform';
import { useCreateArrangement } from '../hooks/useCreateArrangement';
import { WebAudioProvider } from '../WebAudioProvider';
import { adapterFactory, renderWithArrangement } from './helpers/arrangementProvider';
import { render } from '@testing-library/react';

afterEach(cleanup);

const FILE: MidiSource = {
  tracks: [
    {
      name: 'Bass',
      notes: [{ midi: 40, name: 'E2', startBeat: 0, durationBeats: 4, velocity: 1 }],
      channel: 1,
      programNumber: 33,
    },
  ],
};
const clip: LoadingMidiClip = { kind: 'midi', id: 'bass', src: '/song.mid', durationBeats: 4 };
const track: NewTrack = {
  id: 'M',
  name: 'M',
  kind: 'midi',
  clips: [clip],
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
};
const midiNotesOf = (arrangement: Arrangement) => {
  const [held] = arrangement.getTracks()[0].clips;
  return isMidiClip(held) ? held.midiNotes : null;
};

describe('a MIDI clip that names its file', () => {
  it('is drawn as a loading clip, and as its notes once they are there', async () => {
    let arrive: (file: MidiSource) => void = () => {};
    const arrangement = createArrangement({
      tracks: [track],
      loadMidiSource: () => new Promise((resolve) => (arrive = resolve)),
    });
    const { container } = renderWithArrangement([], { arrangement, children: <Waveform /> });
    await waitFor(() =>
      expect(container.querySelectorAll('[data-clip-placeholder="true"]')).toHaveLength(1)
    );
    expect(container.querySelector('[data-waveform-state="ready"]')).toBeNull();

    await act(async () => arrive(FILE));
    await waitFor(() =>
      expect(container.querySelector('[data-waveform-state="ready"]')).not.toBeNull()
    );
    expect(container.querySelector('[data-clip-placeholder]')).toBeNull();
    expect(container.querySelectorAll('[data-clip-container]')).toHaveLength(1);
    expect(midiNotesOf(arrangement)).toEqual(FILE.tracks[0].notes);
  });

  it('loads with the loader given to useCreateArrangement', async () => {
    const loadMidiSource = vi.fn<LoadMidiSource>(async () => FILE);
    const { createAdapter } = adapterFactory();
    let arrangement: Arrangement | undefined;
    const App: React.FC = () => {
      arrangement = useCreateArrangement(() => [track], { loadMidiSource });
      return (
        <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
          {null}
        </WebAudioProvider>
      );
    };
    render(<App />);
    await waitFor(() => expect(midiNotesOf(arrangement!)).toEqual(FILE.tracks[0].notes));
    expect(loadMidiSource).toHaveBeenCalledTimes(1);
  });
});
