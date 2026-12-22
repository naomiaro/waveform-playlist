// @vitest-environment jsdom
//
// #812, the maintainer's QJ and QM, and #843. While a take records, the
// track it records onto is muted by the arrangement (`recordingTrackIds`, #1294),
// outside the history: `trackStates`, `useTrack().muted` and its
// Mute button show it muted, the built-in Mute button of that track is
// disabled, and `getMixer()` keeps the track's own mute, which nothing writes
// for the take. A mute changed during the take stays after it.
// `useTrack().isRecording` tells an app's own mute control. The take is on the
// arrangement (`addTake()`), so it does not end with the provider.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import type { ArrangementTrack, AudioClip } from '@waveform-playlist/core';
import { renderWithArrangement, type ArrangementRender } from './helpers/arrangementProvider';
import { record } from './helpers/fakeTake';
import { resetPartWarnings } from '../components/partWarnings';
const layoutCounts = vi.hoisted(() => ({ slots: 0 }));
vi.mock('../components/visualizationLayout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/visualizationLayout')>();
  const { createElement } = await import('react');
  return {
    ...actual,
    // Rendered once per render of a track's slot.
    ControlSlot: (props: React.ComponentProps<typeof actual.ControlSlot>) => {
      layoutCounts.slots++;
      return createElement(actual.ControlSlot, props);
    },
  };
});
import { useRecordingTrack } from '../contexts/providerContexts';
import { WaveformTracks } from '../index';
import {
  WaveformRoot,
  WaveformTrackControls,
  TrackMuteButton,
  useTrack,
  useTimeline,
  useEditorControls,
  type EditorControlsContextValue,
  type TrackContextValue,
} from '../web-audio';
import { MediaElementProvider } from '../media-element';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const RATE = 48000;

function makeTrack(id: string, muted = false): ArrangementTrack {
  const clip: AudioClip = {
    id: id + '-clip',
    start: 0,
    duration: 1,
    offset: 0,
    sourceDuration: 1,
    gain: 1,
  };
  return {
    id,
    kind: 'audio',
    name: 'Name ' + id,
    clips: [clip],
    muted,
    soloed: false,
    volume: 1,
    pan: 0,
  };
}

// What the panel of each track saw, and how often it rendered, by track id.
const seen = new Map<string, TrackContextValue>();
const renders = new Map<string, number>();
const Spy: React.FC = () => {
  const track = useTrack();
  seen.set(track.id, track);
  renders.set(track.id, (renders.get(track.id) ?? 0) + 1);
  return null;
};

let probe: { isReady: boolean; controls: EditorControlsContextValue };
const Probe: React.FC = () => {
  probe = { isReady: useTimeline().isReady, controls: useEditorControls() };
  return null;
};

const VIEW = (
  <WaveformRoot>
    <WaveformTrackControls>
      <Spy />
      <TrackMuteButton />
    </WaveformTrackControls>
    <WaveformTracks />
  </WaveformRoot>
);

async function mount(
  tracks: ArrangementTrack[],
  wrapper?: React.ComponentType<{ children: React.ReactNode }>
): Promise<ArrangementRender> {
  const view = renderWithArrangement(tracks, {
    children: (
      <>
        <Probe />
        {VIEW}
      </>
    ),
    wrapper,
  });
  await waitFor(() => expect(probe.isReady).toBe(true));
  return view;
}

/** The track's own mute, in the arrangement's mix (the take's mute is not in it). */
const stored = (view: ArrangementRender, id: string) => view.arrangement.getMixer().get(id)?.muted;
/** What the track's panel reports: its own mute or the take's mute. */
const reported = (id: string) => seen.get(id)!.muted;
const recordingIds = (view: ArrangementRender) => [...view.arrangement.recordingTrackIds];

/** The built-in Mute button in the panel of track `id`. */
function muteButtonOf(id: string): HTMLButtonElement {
  const button = screen
    .getAllByRole('button', { name: /^Mute, / })
    .find((b) => b.closest('[data-track-controls]')?.getAttribute('data-track-controls') === id);
  if (!button) throw new Error('no Mute button for ' + id);
  return button as HTMLButtonElement;
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
  resetPartWarnings();
  seen.clear();
  renders.clear();
});

// Unavailable (#726): `aria-disabled="true"`, never `disabled`, so the button keeps focus.
const unavailable = (button: HTMLElement) =>
  button.getAttribute('aria-disabled') === 'true' && !(button as HTMLButtonElement).disabled;
describe("the take's track shows as muted during a take (QJ, QM, #843)", () => {
  it("the take's track reports muted and getMixer keeps its own mute", async () => {
    const view = await mount([makeTrack('a'), makeTrack('b'), makeTrack('c')]);
    const writes = vi.spyOn(view.arrangement, 'setTrackMute');
    expect(unavailable(muteButtonOf('b'))).toBe(false);
    expect(muteButtonOf('b').getAttribute('aria-pressed')).toBe('false');
    expect(seen.get('b')!.isRecording).toBe(false);
    const before = new Map(renders);
    const aValue = seen.get('a');
    const slotsBefore = layoutCounts.slots;

    act(() => record(view.arrangement, 'b'));

    expect(recordingIds(view)).toEqual(['b']);
    expect(reported('b')).toBe(true);
    // Rule (#843): the take's mute is not the mix; before, the mix itself was muted.
    expect(stored(view, 'b')).toBe(false);
    expect(writes).not.toHaveBeenCalled();
    expect(view.arrangement.canUndo).toBe(false);
    expect(muteButtonOf('b').getAttribute('aria-pressed')).toBe('true');
    expect(unavailable(muteButtonOf('b'))).toBe(true);
    expect(unavailable(muteButtonOf('a'))).toBe(false);
    expect(unavailable(muteButtonOf('c'))).toBe(false);
    expect(seen.get('b')!.isRecording).toBe(true);
    expect(renders.get('b')).toBe(before.get('b')! + 1);
    expect(renders.get('a')).toBe(before.get('a'));
    expect(renders.get('c')).toBe(before.get('c'));
    expect(seen.get('a')).toBe(aValue);
    // One slot rendered: b's (its mute and its isRecording change in one render).
    expect(layoutCounts.slots).toBe(slotsBefore + 1);

    // A click on the unavailable button changes nothing.
    fireEvent.click(muteButtonOf('b'));
    expect(stored(view, 'b')).toBe(false);
    expect(reported('b')).toBe(true);

    act(() => record(view.arrangement, null));
    expect(recordingIds(view)).toEqual([]);
    expect(reported('b')).toBe(false);
    expect(stored(view, 'b')).toBe(false);
    expect(unavailable(muteButtonOf('b'))).toBe(false);
    expect(muteButtonOf('b').getAttribute('aria-pressed')).toBe('false');
    expect(seen.get('b')!.isRecording).toBe(false);
    expect(writes).not.toHaveBeenCalled();
  });

  it('a track muted before the take reports muted during it and after it', async () => {
    const view = await mount([makeTrack('a', true)]);
    act(() => record(view.arrangement, 'a'));
    expect(reported('a')).toBe(true);
    expect(stored(view, 'a')).toBe(true);
    act(() => record(view.arrangement, null));
    expect(reported('a')).toBe(true);
    expect(stored(view, 'a')).toBe(true);
  });

  // Rule (#843): the take writes no mute, so nothing is written back at its
  // end. Before, the mute from before the take always came back.
  it('a mute changed during the take stays after it', async () => {
    const view = await mount([makeTrack('a', true), makeTrack('b')]);

    act(() => record(view.arrangement, 'a'));
    // The app unmutes the take's track during the take: it plays muted by the
    // take, and comes out of the take unmuted.
    act(() => view.arrangement.setTrackMute('a', false));
    expect(stored(view, 'a')).toBe(false);
    expect(reported('a')).toBe(true);
    act(() => record(view.arrangement, null));
    expect(stored(view, 'a')).toBe(false);
    expect(reported('a')).toBe(false);

    // The other way round: unmuted before, muted by the app during the take.
    act(() => record(view.arrangement, 'b'));
    act(() => view.arrangement.setTrackMute('b', true));
    act(() => record(view.arrangement, null));
    expect(stored(view, 'b')).toBe(true);
    expect(reported('b')).toBe(true);
  });

  it("undo during a take does not end the take's mute", async () => {
    const view = await mount([makeTrack('a')]);
    act(() => probe.controls.setTrackVolume('a', 0.5));
    act(() => record(view.arrangement, 'a'));
    act(() => probe.controls.undo());
    expect(seen.get('a')!.volume).toBe(1);
    expect(recordingIds(view)).toEqual(['a']);
    expect(reported('a')).toBe(true);
    act(() => record(view.arrangement, null));
    expect(reported('a')).toBe(false);
  });

  it('a take on another track after one on the first: each track is muted for its own take', async () => {
    const view = await mount([makeTrack('a'), makeTrack('b', true), makeTrack('c')]);
    act(() => record(view.arrangement, 'a'));
    act(() => view.arrangement.setTrackMute('a', true));
    act(() => record(view.arrangement, 'c'));
    expect(recordingIds(view)).toEqual(['c']);
    // A mute the app set on the first meanwhile stays.
    expect(stored(view, 'a')).toBe(true);
    expect(seen.get('a')!.isRecording).toBe(false);
    expect(seen.get('c')!.isRecording).toBe(true);
    expect(reported('c')).toBe(true);
    expect(unavailable(muteButtonOf('a'))).toBe(false);
    expect(unavailable(muteButtonOf('c'))).toBe(true);
    act(() => record(view.arrangement, null));
    expect(recordingIds(view)).toEqual([]);
    expect(reported('c')).toBe(false);
  });

  it.each<[string, { undoable?: boolean }]>([
    ['an undoable removal', {}],
    ['a removal that is not an undo step', { undoable: false }],
  ])(
    "the take's track removed during a take (%s): the end of the take throws nothing and adds no mixer entry",
    async (_name, options) => {
      const view = await mount([makeTrack('a'), makeTrack('b')]);
      act(() => record(view.arrangement, 'b'));
      act(() => view.arrangement.removeTrack('b', options));
      const mixer = view.arrangement.getMixer();
      const version = view.arrangement.mixerVersion;
      const hadEntry = mixer.has('b');

      expect(() => act(() => record(view.arrangement, null))).not.toThrow();

      expect(recordingIds(view)).toEqual([]);
      expect(view.arrangement.getMixer()).toBe(mixer);
      expect(view.arrangement.mixerVersion).toBe(version);
      expect(view.arrangement.getMixer().has('b')).toBe(hadEntry);
      if (options.undoable === false) expect(hadEntry).toBe(false);
    }
  );

  it('the provider unmounting leaves the take, and its mute, on the arrangement', async () => {
    const view = await mount([makeTrack('a')]);
    act(() => record(view.arrangement, 'a'));
    await act(async () => {
      view.unmount();
    });
    expect(recordingIds(view)).toEqual(['a']);
    expect(view.arrangement.takes).toHaveLength(1);
    record(view.arrangement, null);
    expect(recordingIds(view)).toEqual([]);
  });

  it('an app that never records onto a track: nothing is disabled, nothing is recording and every isRecording is false', async () => {
    const view = await mount([makeTrack('a'), makeTrack('b')]);
    const buttons = screen.getAllByRole('button', { name: /^Mute, / }) as HTMLButtonElement[];
    expect(buttons.every((b) => !b.disabled)).toBe(true);
    expect(recordingIds(view)).toEqual([]);
    expect(seen.get('a')!.isRecording).toBe(false);
    expect(seen.get('b')!.isRecording).toBe(false);
  });
});

describe('the recording-track context is internal and WebAudio only', () => {
  it('is not exported from the package entry or `/tone`', async () => {
    for (const api of [await import('../index'), await import('../tone')]) {
      expect('useRecordingTrack' in api).toBe(false);
      expect('RecordingTrackContext' in api).toBe(false);
    }
  });

  it('the MediaElement provider blocks it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const playout = {
      on: () => () => {},
      addTrack: () => {},
      dispose: () => {},
      setOnPlaybackComplete: () => {},
    };
    const Reader: React.FC = () => {
      useRecordingTrack();
      return null;
    };
    expect(() =>
      render(
        <MediaElementProvider
          track={{
            source: 'x.mp3',
            waveformData: WaveformData.create({
              version: 2,
              channels: 1,
              sample_rate: RATE,
              samples_per_pixel: 256,
              bits: 8,
              length: 4,
              data: [0, 0, 0, 0, 0, 0, 0, 0],
            }),
          }}
          createPlayout={() => playout as never}
        >
          <Reader />
        </MediaElementProvider>
      )
    ).toThrow(
      'useRecordingTrack needs WebAudioProvider, and the nearest playlist provider here ' +
        'is MediaElementProvider, which does not provide it'
    );
  });
});
