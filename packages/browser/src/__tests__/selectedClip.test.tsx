// @vitest-environment jsdom
//
// The selected clip (#1113): `WebAudioProvider` owns it beside the selected
// track, and it is always a clip of that track.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup } from '@testing-library/react';
import React, { Activity } from 'react';
import type { ArrangementTrack, AudioClip, ClipTrack } from '@waveform-playlist/core';
import { renderWithArrangement } from './helpers/arrangementProvider';
import {
  useEditorControls,
  useSelectedClipId,
  useTrackUse,
  useSelectedTrackId,
} from '../contexts/providerContexts';
import { resetPartWarnings } from '../components/partWarnings';

const clip = (id: string, start: number) =>
  ({
    id,
    name: id,
    start,
    duration: 1,
    offset: 0,
    sourceDuration: 1,
    gain: 1,
  }) satisfies AudioClip;

const track = (id: string, clips: AudioClip[]) =>
  ({
    id,
    name: id,
    kind: 'audio',
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  }) satisfies ClipTrack;

const TRACKS: ArrangementTrack[] = [
  track('one', [clip('a', 0), clip('b', 2)]),
  track('two', [clip('c', 0)]),
];

let seen: { clipId: string | null; trackId: string | null };
let controls: ReturnType<typeof useEditorControls>;
let trackUse: ReturnType<typeof useTrackUse>;
const Probe: React.FC = () => {
  controls = useEditorControls();
  trackUse = useTrackUse();
  seen = {
    clipId: useSelectedClipId().selectedClipId,
    trackId: useSelectedTrackId().selectedTrackId,
  };
  return null;
};

async function mount(children: React.ReactNode = <Probe />) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const view = renderWithArrangement(TRACKS, { children });
  await act(async () => {});
  return view;
}
const select = (id: string | null) => act(() => controls.setSelectedClipId(id));

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
  resetPartWarnings();
});

describe('the selected clip', () => {
  it('is none at first, and choosing one chooses its track', async () => {
    await mount();
    expect(seen).toEqual({ clipId: null, trackId: null });
    select('c');
    expect(seen).toEqual({ clipId: 'c', trackId: 'two' });
    select('b');
    expect(seen).toEqual({ clipId: 'b', trackId: 'one' });
  });

  it('is cleared by null, and the track stays', async () => {
    await mount();
    select('b');
    select(null);
    expect(seen).toEqual({ clipId: null, trackId: 'one' });
  });

  it('is cleared when another track is chosen, not when its own is', async () => {
    await mount();
    select('b');
    act(() => controls.setSelectedTrackId('one'));
    expect(seen.clipId).toBe('b');
    act(() => controls.setSelectedTrackId('two'));
    expect(seen).toEqual({ clipId: null, trackId: 'two' });
  });

  it('stays through a move of the clip on its track', async () => {
    const { arrangement } = await mount();
    select('b');
    act(() => void arrangement.moveClip('b', 1));
    expect(seen.clipId).toBe('b');
  });

  it('is cleared when the clip is removed, and an Undo does not choose it again', async () => {
    const { arrangement } = await mount();
    select('b');
    act(() => arrangement.removeClip('b'));
    expect(seen).toEqual({ clipId: null, trackId: 'one' });
    act(() => void arrangement.undo());
    expect(seen.clipId).toBeNull();
  });

  it('stays while the app empties the tracks and sets them again', async () => {
    const { arrangement } = await mount();
    select('b');
    act(() => arrangement.setTracks([]));
    act(() => arrangement.setTracks(TRACKS));
    expect(seen).toEqual({ clipId: 'b', trackId: 'one' });
  });

  it('is a later choice than the use of a track control that waits for its event', async () => {
    await mount();
    await act(async () => {
      trackUse.selectAfterEvent('two');
      controls.setSelectedClipId('b');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(seen).toEqual({ clipId: 'b', trackId: 'one' });
  });

  it('is cleared when the clip goes to another track', async () => {
    const { arrangement } = await mount();
    select('b');
    act(() => {
      const [one, two] = arrangement.getTracks();
      const moved = one.clips[1];
      arrangement.updateTrack('one', () => ({ ...one, clips: [one.clips[0]] }));
      arrangement.updateTrack('two', () => ({ ...two, clips: [two.clips[0], moved] }));
    });
    expect(seen).toEqual({ clipId: null, trackId: 'one' });
  });

  it('does not take an id that no track holds: what was chosen stays', async () => {
    await mount();
    select('b');
    select('nowhere');
    expect(seen).toEqual({ clipId: 'b', trackId: 'one' });
    expect(vi.mocked(console.warn).mock.calls.flat().join()).toContain('no track holds clip');
  });

  it('is cleared at the reveal when the clip went while the provider was hidden', async () => {
    const wrapped = { mode: 'visible' as 'visible' | 'hidden' };
    const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
      <Activity mode={wrapped.mode}>{children}</Activity>
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = renderWithArrangement(TRACKS, { children: <Probe />, wrapper: Wrapper });
    await act(async () => {});
    select('b');
    await act(async () => {
      wrapped.mode = 'hidden';
      view.update({});
    });
    act(() => view.arrangement.removeClip('b'));
    await act(async () => {
      wrapped.mode = 'visible';
      view.update({});
    });
    expect(seen).toEqual({ clipId: null, trackId: 'one' });
  });
});
