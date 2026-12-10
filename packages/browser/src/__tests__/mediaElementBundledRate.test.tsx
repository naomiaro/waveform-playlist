// @vitest-environment jsdom
//
// The bundled MediaElement engine is CREATED at the speed the provider has
// when the engine is built (the prop's, or one chosen while it loaded), and
// is told a speed again only when it changed after that. A custom player is
// told a speed when it differs from the one it plays at. The provider shows
// the speed the player reports: the audio element decides which rates play
// (#1185). The fake refuses as Chromium did in our runs: above 16, and what
// is not finite.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';

const engine = vi.hoisted(() => ({
  created: [] as Array<{
    createdAt: number;
    playbackRate: number;
    setPlaybackRate: ReturnType<typeof vi.fn>;
    addTrack: ReturnType<typeof vi.fn>;
  }>,
  // Holds the engine's import until released, to choose a speed while it loads.
  gate: null as Promise<void> | null,
}));

// Stands in for the bundled engine: no `createPlayout` is passed below, so the
// provider asks this module for a player and gives it the prop's speed.
vi.mock('../playout/resolveMediaElementPlayout', () => ({
  resolveMediaElementPlayout: async (options: { playbackRate?: () => number }) => {
    const plays = (r: number) => Number.isFinite(r) && r <= 16;
    await (engine.gate ?? Promise.resolve()); // the engine's import
    const createdAt = options.playbackRate?.() ?? 1;
    let current = plays(createdAt) ? createdAt : 1;
    const fake = {
      createdAt,
      get playbackRate() {
        return current;
      },
      addTrack: vi.fn(),
      getTrack: () => undefined,
      setOnPlaybackComplete() {},
      on() {},
      off() {},
      play: vi.fn(),
      pause: vi.fn(),
      stop: vi.fn(),
      seekTo: vi.fn(),
      setPlaybackRate: vi.fn((r: number) => {
        if (plays(r)) current = r;
      }),
      getCurrentTime: () => 0,
      dispose: vi.fn(),
    };
    engine.created.push(fake);
    return fake;
  },
}));

import { MediaElementProvider } from '../MediaElementProvider';
import { usePlaybackRate } from '../contexts/mediaElementContexts';

const LENGTH = 800;
const waveformData = WaveformData.create({
  version: 2,
  channels: 1,
  sample_rate: 44100,
  samples_per_pixel: 441,
  bits: 8,
  length: LENGTH,
  data: Array.from({ length: LENGTH * 2 }, (_, i) => (i % 2 === 0 ? -10 : 10)),
});
const TRACK = { source: 'test.mp3', waveformData, name: 'Test' };
const RENAMED = { ...TRACK, name: 'Renamed' };

let rate: ReturnType<typeof usePlaybackRate>;
const Probe: React.FC = () => {
  rate = usePlaybackRate();
  return null;
};

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  engine.created.length = 0;
  vi.restoreAllMocks();
});

const ui = (playbackRate: number, track = TRACK) => (
  <MediaElementProvider track={track} playbackRate={playbackRate}>
    <Probe />
  </MediaElementProvider>
);

describe('the bundled engine and the playbackRate prop', () => {
  it('is created at the prop as given and is not told it again, also outside the speed menu', async () => {
    render(ui(5));
    await waitFor(() => expect(engine.created[0]?.addTrack).toHaveBeenCalled());
    expect(engine.created[0].createdAt).toBe(5);
    expect(engine.created[0].setPlaybackRate).not.toHaveBeenCalled();
    expect(rate.playbackRate).toBe(5);
  });

  it('a changed prop creates the next player at it, without a second instruction', async () => {
    const view = render(ui(1));
    await waitFor(() => expect(engine.created[0]?.addTrack).toHaveBeenCalled());
    view.rerender(ui(1.5));
    await waitFor(() => expect(engine.created[1]?.addTrack).toHaveBeenCalled());
    expect(engine.created[1].createdAt).toBe(1.5);
    expect(engine.created[1].setPlaybackRate).not.toHaveBeenCalled();
  });

  it("a replaced player is created at the user's speed and is not told it again", async () => {
    const view = render(ui(1));
    await waitFor(() => expect(engine.created[0]?.addTrack).toHaveBeenCalled());
    act(() => rate.setPlaybackRate(1.5));
    expect(engine.created[0].setPlaybackRate).toHaveBeenLastCalledWith(1.5);
    view.rerender(ui(1, RENAMED));
    await waitFor(() => expect(engine.created[1]?.addTrack).toHaveBeenCalled());
    expect(engine.created[1].createdAt).toBe(1.5);
    expect(engine.created[1].setPlaybackRate).not.toHaveBeenCalled();
  });

  it('a speed chosen while the engine loads is the one it is built at; refused, it plays at 1, as <daw-player>', async () => {
    let release!: () => void;
    engine.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    render(ui(2));
    act(() => rate.setPlaybackRate(32));
    expect(rate.playbackRate).toBe(32);
    engine.gate = null;
    await act(async () => release());
    await waitFor(() => expect(engine.created[0]?.addTrack).toHaveBeenCalled());
    expect(engine.created[0].createdAt).toBe(32);
    expect(engine.created[0].setPlaybackRate).not.toHaveBeenCalled();
    await waitFor(() => expect(rate.playbackRate).toBe(1));
  });

  it('a refused prop is not told again, and a replaced player is created at the speed that plays', async () => {
    const view = render(ui(32));
    await waitFor(() => expect(engine.created[0]?.addTrack).toHaveBeenCalled());
    await waitFor(() => expect(rate.playbackRate).toBe(1));
    expect(engine.created[0].setPlaybackRate).not.toHaveBeenCalled();
    view.rerender(ui(32, RENAMED));
    await waitFor(() => expect(engine.created[1]?.addTrack).toHaveBeenCalled());
    expect(engine.created[1].createdAt).toBe(1);
  });

  it('shows the speed the player plays at when its element refuses the prop', async () => {
    render(ui(32));
    await waitFor(() => expect(engine.created[0]?.addTrack).toHaveBeenCalled());
    await waitFor(() => expect(rate.playbackRate).toBe(1));
  });

  it("keeps the speed that plays when the player's element refuses a chosen one", async () => {
    render(ui(1));
    await waitFor(() => expect(engine.created[0]?.addTrack).toHaveBeenCalled());
    act(() => rate.setPlaybackRate(8));
    expect(rate.playbackRate).toBe(8);
    act(() => rate.setPlaybackRate(20));
    expect(engine.created[0].setPlaybackRate).toHaveBeenLastCalledWith(20);
    expect(rate.playbackRate).toBe(8);
  });
});
