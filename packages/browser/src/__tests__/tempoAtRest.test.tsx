// @vitest-environment jsdom
//
// While nothing plays, the cursor, the place a Stop returns to and the selection
// stay on their beats when the tempo changes. While something plays, or waits
// to, the arrangement refuses the change.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, waitFor } from '@testing-library/react';
import React, { use } from 'react';
import { createClipFromSeconds, createTrack, type MusicalTime } from '@waveform-playlist/core';
import type { EditorEngine } from '@waveform-playlist/engine';
import { adapterFactory, renderWithArrangement } from './helpers/arrangementProvider';
import {
  useCurrentTime,
  useEngineRefs,
  usePlaybackControls,
  usePlaybackRefs,
  useSelection,
} from '../contexts/providerContexts';
import { SelectionDragContext } from '../hooks/useSelectionDragTarget';

const single = (bpm: number): MusicalTime => ({ tempos: [{ tick: 0, bpm }], meters: [] });

function useProbe() {
  return {
    time: useCurrentTime(),
    refs: usePlaybackRefs(),
    selection: useSelection(),
    controls: usePlaybackControls(),
    engineRef: useEngineRefs().playoutRef as React.RefObject<EditorEngine | null>,
    drag: use(SelectionDragContext)!,
  };
}
let probe: ReturnType<typeof useProbe>;
const Probe: React.FC = () => {
  probe = useProbe();
  return null;
};

async function mount() {
  const factory = adapterFactory();
  const clip = createClipFromSeconds({ start: 4, duration: 1, sourceDuration: 1 });
  const view = renderWithArrangement([createTrack({ name: 'a', clips: [clip] })], {
    createAdapter: factory.createAdapter,
    children: <Probe />,
  });
  await waitFor(() => expect(probe.engineRef.current).not.toBeNull());
  const setTempo = (bpm: number) => act(() => view.arrangement.setMusicalTime(single(bpm)));
  const lastPlay = () => factory.adapters[0].calls.filter((c) => c.method === 'play').pop()!.args;
  return { ...view, adapters: factory.adapters, setTempo, lastPlay };
}
const cursor = () => [
  probe.time.currentTime,
  probe.refs.currentTimeRef.current,
  probe.refs.visualTimeRef.current,
  probe.engineRef.current!.getCurrentTime(),
];
const selected = () => {
  const { selectionStart, selectionEnd } = probe.engineRef.current!.getState();
  return [
    [probe.selection.selectionStart, probe.selection.selectionEnd],
    [selectionStart, selectionEnd],
  ];
};

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe('WebAudioProvider: a tempo change at rest', () => {
  it('the stopped cursor stays on its beat, and Play starts there', async () => {
    const { setTempo, lastPlay } = await mount();
    act(() => probe.controls.seekTo(4));
    setTempo(60);
    expect(cursor()).toEqual([8, 8, 8, 8]);
    await act(async () => probe.controls.play());
    expect(lastPlay()[0]).toBe(8);
  });

  it('a pause goes on from its beat, and Stop returns to the beat the play began on', async () => {
    const { adapters, setTempo, lastPlay } = await mount();
    await act(async () => probe.controls.play(1));
    adapters[0].setTime(3);
    act(() => probe.controls.pause());
    setTempo(60);
    expect(cursor()).toEqual([6, 6, 6, 6]);
    await act(async () => probe.controls.play());
    expect(lastPlay()[0]).toBe(6);
    act(() => probe.controls.pause());
    setTempo(120);
    act(() => probe.controls.stop());
    expect(cursor()).toEqual([3, 3, 3, 3]);
  });

  it('Stop straight after the change returns there too', async () => {
    const { adapters, setTempo } = await mount();
    await act(async () => probe.controls.play(1));
    adapters[0].setTime(3);
    act(() => probe.controls.pause());
    setTempo(60);
    act(() => probe.controls.stop());
    expect(cursor()).toEqual([2, 2, 2, 2]);
  });

  it.each(['stop', 'pause'] as const)(
    'a change in the engine’s own %s event: the engine is on the beat of the cursor',
    async (how) => {
      const { arrangement, adapters, lastPlay } = await mount();
      await act(async () => probe.controls.play(1));
      adapters[0].setTime(3);
      const change = vi.fn(() => arrangement.setMusicalTime(single(60)));
      probe.engineRef.current!.on(how, change);
      act(() => probe.controls[how]());
      expect(change).toHaveBeenCalledTimes(1);
      const place = how === 'stop' ? 2 : 6;
      expect(cursor()).toEqual([place, place, place, place]);
      await act(async () => probe.controls.play());
      expect(lastPlay()[0]).toBe(place);
    }
  );

  it('the engine’s own Stop after a change at a pause goes straight to that beat', async () => {
    const { adapters, setTempo } = await mount();
    await act(async () => probe.controls.play(1));
    adapters[0].setTime(3);
    act(() => probe.controls.pause());
    setTempo(60);
    const engine = probe.engineRef.current!;
    const at = vi.fn(() => engine.getCurrentTime());
    engine.on('stop', at);
    act(() => engine.stop());
    expect(at.mock.results.map(({ value }) => value)).toEqual([2]);
    expect(cursor()).toEqual([2, 2, 2, 2]);
  });

  it('the selection stays on its beats, here and in the engine', async () => {
    const { setTempo } = await mount();
    act(() => probe.controls.setSelection(4, 5));
    setTempo(60);
    expect(selected()).toEqual([
      [8, 10],
      [8, 10],
    ]);
    expect(probe.time.currentTime).toBe(8);
  });

  it('so does the one a cancelled drag goes back to', async () => {
    const { setTempo } = await mount();
    act(() => probe.controls.setSelection(4, 5));
    act(() => probe.drag.draw(1, 2));
    setTempo(60);
    act(() => probe.drag.putBack());
    expect(selected()).toEqual([
      [8, 10],
      [8, 10],
    ]);
    expect(probe.time.currentTime).toBe(8);
  });
});

describe('WebAudioProvider: a tempo change is refused', () => {
  it('while it plays, and while a play waits for the engine', async () => {
    const { arrangement, setTempo } = await mount();
    let playing!: Promise<void>;
    act(() => {
      playing = probe.controls.play();
    });
    expect(probe.engineRef.current!.getState().isPlaying).toBe(false);
    expect(() => arrangement.setMusicalTime(single(60))).toThrow('Pause or stop it first');
    await act(async () => playing);
    expect(probe.engineRef.current!.getState().isPlaying).toBe(true);
    expect(() => arrangement.setMusicalTime(single(60))).toThrow('Pause or stop it first');
    act(() => probe.controls.pause());
    setTempo(60);
    expect(probe.engineRef.current!.getState().bpm).toBe(60);
  });
});
