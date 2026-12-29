// @vitest-environment jsdom
//
// Both providers publish the song's tempos and time signatures to what they
// hold: `WebAudioProvider` those of its arrangement, `MediaElementProvider`
// its `musicalTime` prop.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import type { MusicalTime } from '@waveform-playlist/core';
import { useBeatsAndBars, type BeatsAndBarsContextValue } from '@waveform-playlist/ui-components';
import { adapterFactory, testArrangement } from './helpers/arrangementProvider';
import { WebAudioProvider } from '../web-audio';
import { MediaElementProvider } from '../media-element';
import { useSnapFunction } from '../hooks/useSnapFunction';

let seen!: BeatsAndBarsContextValue;
let snap: ReturnType<typeof useSnapFunction>;
let renders = 0;
const Probe = React.memo(() => {
  seen = useBeatsAndBars();
  snap = useSnapFunction('beat');
  renders += 1;
  return null;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  renders = 0;
});

const song = (): MusicalTime => ({
  tempos: [
    { beat: 0, bpm: 120 },
    { beat: 4, bpm: 60 },
  ],
  meters: [{ beat: 0, numerator: 3, denominator: 4 }],
});

describe('WebAudioProvider', () => {
  it("gives the arrangement's, and follows a change of it", async () => {
    const arrangement = testArrangement([]);
    arrangement.setMusicalTime(song());
    const { createAdapter } = adapterFactory();
    render(
      <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
        <Probe />
      </WebAudioProvider>
    );
    await act(async () => {});
    expect(seen.scaleMode).toBe('temporal');
    expect(seen.musicalTime).toBe(arrangement.musicalTime);
    // Beat 5 is at 3 s: at 120 bpm all along it would be at 2.5 s.
    expect(snap!(2.6 * 48000)).toBe(3 * 48000);

    act(() => arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] }));
    expect(seen.musicalTime).toBe(arrangement.musicalTime);
    expect(seen.musicalTime.tempos).toEqual([expect.objectContaining({ beat: 0, bpm: 60 })]);
    expect(snap!(0.6 * 48000)).toBe(48000);
  });
});

describe('MediaElementProvider', () => {
  const fake = () => ({
    addTrack: vi.fn(),
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on() {},
    off() {},
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seekTo: vi.fn(),
    setPlaybackRate() {},
    getCurrentTime: () => 0,
    dispose: vi.fn(),
  });
  const track = { source: 'a.mp3', waveformData: { sample_rate: 48000, duration: 10 } } as never;

  async function mount(first: MusicalTime | undefined) {
    const player = fake();
    const createPlayout = () => player as unknown as MediaElementPlayout;
    const child = <Probe />;
    const ui = (musicalTime: MusicalTime | undefined) => (
      <MediaElementProvider
        track={track}
        samplesPerPixel={1000}
        createPlayout={createPlayout}
        musicalTime={musicalTime}
      >
        {child}
      </MediaElementProvider>
    );
    const view = render(ui(first));
    await waitFor(() => expect(player.addTrack).toHaveBeenCalled());
    await act(async () => {});
    return (next: MusicalTime | undefined) => act(() => view.rerender(ui(next)));
  }

  it('is 120 bpm in 4/4 without the prop', async () => {
    await mount(undefined);
    expect(seen.musicalTime).toEqual({ tempos: [], meters: [] });
    expect(snap!(0.6 * 48000)).toBe(24000);
  });

  it('gives its prop, as one object while the content is the same', async () => {
    const rerender = await mount(song());
    const first = seen.musicalTime;
    expect(first).toEqual(song());
    expect(snap!(2.6 * 48000)).toBe(3 * 48000);

    const before = renders;
    rerender(song());
    expect(seen.musicalTime).toBe(first);
    expect(renders).toBe(before);
  });

  it('follows a change of the prop, and its removal', async () => {
    const rerender = await mount(song());
    rerender({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
    expect(snap!(0.6 * 48000)).toBe(48000);
    rerender(undefined);
    expect(snap!(0.6 * 48000)).toBe(24000);
  });

  it('follows an object the app changed in place, at the next render', async () => {
    const tempos = [{ beat: 0, bpm: 120 }];
    const given = { tempos, meters: [] };
    const rerender = await mount(given);
    tempos[0].bpm = 60;
    // Nothing has rendered with it yet.
    expect(seen.musicalTime.tempos[0].bpm).toBe(120);
    rerender(given);
    expect(seen.musicalTime.tempos[0].bpm).toBe(60);
    expect(snap!(0.6 * 48000)).toBe(48000);
  });

  it('draws 120 bpm for a value that is not a song, with one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bad = { tempos: [{ beat: 0, bpm: NaN }], meters: [] };
    const rerender = await mount(bad);
    rerender({ ...bad });
    expect(snap!(0.6 * 48000)).toBe(24000);
    const said = warn.mock.calls.filter(([text]) => String(text).includes('musicalTime: '));
    expect(said).toHaveLength(1);
  });
});
