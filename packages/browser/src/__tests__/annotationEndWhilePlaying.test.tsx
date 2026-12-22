// @vitest-environment jsdom
//
// A play of an annotation ends at the end the annotation has now (#1295; the
// rule is core's `annotationPlayEnd`, `<daw-editor>`'s too): an end edited
// while it plays moves the end of the play, the audio's included, under both
// providers.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import { createAnnotationStore, updateAnnotationBoundaries } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationStore, ClipTrack } from '@waveform-playlist/core';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { recordingAdapter, TestProvider } from './helpers/arrangementProvider';
import type { RecordingAdapter } from './helpers/arrangementProvider';
import { MediaElementProvider } from '../MediaElementProvider';
import {
  useActiveAnnotation,
  useEditorControls,
  useIsPlaying,
  usePlaybackControls,
  usePlaybackPhaseContext,
  usePlaybackRefs,
} from '../contexts/providerContexts';

const SECONDS = 20;
const LIST: AnnotationData[] = [
  { id: 'a', start: 2, end: 6, lines: ['a'] },
  { id: 'b', start: 10, end: 12, lines: ['b'] },
];

let probe: {
  canPlay: boolean;
  phase: ReturnType<typeof usePlaybackPhaseContext>['phase'];
  playingAnnotationId: string | null;
  controls: ReturnType<typeof usePlaybackControls>;
  refs: ReturnType<typeof usePlaybackRefs>;
};
const Probe: React.FC = () => {
  probe = {
    canPlay: useIsPlaying().canPlay,
    phase: usePlaybackPhaseContext().phase,
    playingAnnotationId: useActiveAnnotation().playingAnnotationId,
    controls: usePlaybackControls(),
    refs: usePlaybackRefs(),
  };
  return null;
};
let loop: ReturnType<typeof useEditorControls>;
const LoopProbe: React.FC = () => {
  loop = useEditorControls();
  return null;
};

interface Player {
  store: AnnotationStore;
  setTime(seconds: number): void;
}
interface WebAudioPlayer extends Player {
  adapter: RecordingAdapter;
  onPlayRefused: ReturnType<typeof vi.fn>;
}

const plays = (adapter: RecordingAdapter) =>
  adapter.calls.filter((call) => call.method === 'play').map((call) => call.args);

function mountWebAudio(prepare: (adapter: RecordingAdapter) => void = () => {}): WebAudioPlayer {
  const adapter = recordingAdapter();
  prepare(adapter);
  const store = createAnnotationStore(LIST);
  const onPlayRefused = vi.fn();
  const track = {
    kind: 'audio',
    id: 't',
    name: 't',
    clips: [{ id: 'c', start: 0, duration: SECONDS, offset: 0 }],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as unknown as ClipTrack;
  render(
    <TestProvider
      tracks={[track]}
      sampleRate={48000}
      createAdapter={() => adapter}
      annotationStore={store}
      onPlayRefused={onPlayRefused}
    >
      <Probe />
      <LoopProbe />
    </TestProvider>
  );
  return { adapter, store, onPlayRefused, setTime: adapter.setTime };
}

const PEAKS_PER_SECOND = 10;
const WAVEFORM_DATA = WaveformData.create({
  version: 2,
  channels: 1,
  sample_rate: 48000,
  samples_per_pixel: 48000 / PEAKS_PER_SECOND,
  bits: 8,
  length: SECONDS * PEAKS_PER_SECOND,
  data: new Array(SECONDS * PEAKS_PER_SECOND * 2).fill(0),
});

function mountMediaElement(): Player {
  let time = 0;
  const store = createAnnotationStore(LIST);
  const playout = {
    addTrack() {},
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on(event: string, listener: () => void) {
      if (event === 'loadedmetadata') queueMicrotask(listener);
    },
    off() {},
    play(_when?: number, offset?: number) {
      time = offset ?? 0;
    },
    pause() {},
    stop() {},
    seekTo(seconds: number) {
      time = seconds;
    },
    setPlaybackRate() {},
    getCurrentTime: () => time,
    dispose() {},
  };
  render(
    <MediaElementProvider
      track={{ source: 'test.mp3', waveformData: WAVEFORM_DATA, name: 'Test' }}
      createPlayout={() => playout as unknown as MediaElementPlayout}
      annotationStore={store}
    >
      <Probe />
    </MediaElementProvider>
  );
  return {
    store,
    setTime: (seconds) => {
      time = seconds;
    },
  };
}

// Manual animation frames: only the test moves time on.
let frames: Map<number, FrameRequestCallback>;
beforeEach(() => {
  frames = new Map();
  let nextId = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(nextId, callback);
    return nextId++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function runFrame() {
  const pending = [...frames.values()];
  frames.clear();
  await act(async () => pending.forEach((callback) => callback(0)));
}

const ready = async () => {
  await waitFor(() => expect(probe.canPlay).toBe(true));
  await act(async () => {});
};

async function playA(player: Player, at = 4) {
  await act(async () => probe.controls.playAnnotation(player.store.getAnnotations()[0]));
  player.setTime(at);
  await runFrame();
  expect(probe.phase).toBe('playing');
}

/** The first of the times (every 0.5 s to 14) playback has stopped at, or null. */
async function stopsAt(player: Player, from = 4): Promise<number | null> {
  for (let time = from; time <= 14; time += 0.5) {
    player.setTime(time);
    await runFrame();
    if (probe.phase === 'stopped') return time;
  }
  return null;
}

const setEnd = (player: Player, end: number) =>
  act(async () =>
    player.store.update((list) => list.map((a) => (a.id === 'a' ? { ...a, end } : a)))
  );
const remove = (player: Player) =>
  act(async () => player.store.update((list) => list.filter((a) => a.id !== 'a')));

describe.each([
  ['WebAudioProvider', () => mountWebAudio() as Player],
  ['MediaElementProvider', mountMediaElement],
])('%s: the end of an annotation edited while it plays (#1295)', (_name, mount) => {
  async function playing(): Promise<Player> {
    const player = mount();
    await ready();
    await playA(player);
    return player;
  }

  it('moved later: playback stops at the new end, the cursor back at the start', async () => {
    const player = await playing();
    await setEnd(player, 8);
    expect(await stopsAt(player)).toBe(8);
    expect(probe.refs.currentTimeRef.current).toBe(2);
    expect(probe.playingAnnotationId).toBeNull();
  });

  it('moved earlier, still ahead of the playhead: playback stops there', async () => {
    const player = await playing();
    await setEnd(player, 5);
    expect(probe.phase).toBe('playing');
    expect(await stopsAt(player)).toBe(5);
    expect(probe.refs.currentTimeRef.current).toBe(2);
  });

  it('moved behind the playhead: playback stops at once, without a frame', async () => {
    const player = await playing();
    await setEnd(player, 3);
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(2);
    expect(probe.playingAnnotationId).toBeNull();
    expect(frames.size).toBe(0);
  });

  it('moved by a linked neighbour', async () => {
    const player = mount();
    player.store.set([LIST[0], { id: 'b', start: 6, end: 12, lines: ['b'] }]);
    await ready();
    await playA(player);
    await act(async () =>
      player.store.update((list) =>
        updateAnnotationBoundaries({
          annotationIndex: 1,
          newTime: 7,
          isDraggingStart: true,
          annotations: [...list],
          duration: SECONDS,
          linkEndpoints: true,
        })
      )
    );
    expect(player.store.getAnnotations()[0].end).toBe(7);
    expect(await stopsAt(player)).toBe(7);
  });

  it('moved and moved back (an Undo): the first end counts again', async () => {
    const player = await playing();
    await setEnd(player, 8);
    await setEnd(player, 6);
    expect(await stopsAt(player)).toBe(6);
  });

  it('the annotation removed: the play keeps the last end it had', async () => {
    const player = await playing();
    await setEnd(player, 7);
    await remove(player);
    expect(probe.phase).toBe('playing');
    expect(await stopsAt(player)).toBe(7);
  });

  it('removed and put back with another end: that end counts', async () => {
    const player = await playing();
    await remove(player);
    await act(async () => player.store.update((list) => [{ ...LIST[0], end: 8 }, ...list]));
    expect(await stopsAt(player)).toBe(8);
  });

  it('renamed, then edited: the play follows the annotation', async () => {
    const player = await playing();
    await act(async () => {
      player.store.rename!('a', 'z');
    });
    await act(async () =>
      player.store.update((list) => list.map((a) => (a.id === 'z' ? { ...a, end: 8 } : a)))
    );
    expect(await stopsAt(player)).toBe(8);
  });

  it('edited while paused: the resumed play ends at the new end', async () => {
    const player = await playing();
    await act(async () => probe.controls.pause());
    await setEnd(player, 8);
    expect(probe.phase).toBe('paused');
    await act(async () => {
      await probe.controls.play();
    });
    expect(await stopsAt(player)).toBe(8);
    expect(probe.refs.currentTimeRef.current).toBe(2);
  });

  it('moved behind the cursor while paused: Play is a plain play', async () => {
    const player = await playing();
    await act(async () => probe.controls.pause());
    await setEnd(player, 3);
    expect(probe.phase).toBe('paused');
    await act(async () => {
      await probe.controls.play();
    });
    expect(await stopsAt(player)).toBeNull();
  });

  it('continuous play switched on during the play: no edit gives it an end again', async () => {
    const player = await playing();
    await act(async () => probe.controls.setContinuousPlay(true));
    await runFrame();
    await act(async () => probe.controls.setContinuousPlay(false));
    await setEnd(player, 8);
    expect(await stopsAt(player)).toBeNull();
  });

  it('continuous play on from the start: an edit gives it no end', async () => {
    const player = mount();
    await ready();
    await act(async () => probe.controls.setContinuousPlay(true));
    await playA(player);
    await setEnd(player, 3);
    expect(await stopsAt(player)).toBeNull();
  });

  it('played from an object older than the list: the end is the one of the list', async () => {
    const player = mount();
    await ready();
    await setEnd(player, 8);
    await act(async () => probe.controls.playAnnotation(LIST[0]));
    expect(await stopsAt(player)).toBe(8);
  });

  it('a play with an end of its own does not follow the annotation it is in', async () => {
    const player = mount();
    await ready();
    await act(async () => {
      await probe.controls.play(2, 4);
    });
    player.setTime(4);
    await runFrame();
    await setEnd(player, 8);
    expect(await stopsAt(player)).toBe(6);
  });
});

describe('WebAudioProvider: the audio of a play whose end is edited (#1295)', () => {
  async function playing() {
    const player = mountWebAudio();
    await ready();
    await playA(player);
    expect(plays(player.adapter)).toEqual([[2, 6]]);
    return player;
  }

  it.each([8, 5])('goes on from where it is, ending at %s', async (end) => {
    const player = await playing();
    // Past the last frame, as in a tab in the background.
    player.setTime(4.5);
    await setEnd(player, end);
    expect(plays(player.adapter)).toEqual([
      [2, 6],
      [4.5, end],
    ]);
    expect(probe.phase).toBe('playing');
    expect(frames.size).toBe(1);
  });

  it('is left alone by an edit that does not move the end, and by a removal', async () => {
    const player = await playing();
    await act(async () =>
      player.store.update((list) =>
        list.map((a) => ({ ...a, lines: ['new'], start: a.start + 0.5 }))
      )
    );
    await remove(player);
    expect(plays(player.adapter)).toEqual([[2, 6]]);
  });

  it('several edits in one batch restart it once', async () => {
    const player = await playing();
    await act(async () => {
      for (const end of [7, 8, 9]) {
        player.store.update((list) => list.map((a) => (a.id === 'a' ? { ...a, end } : a)));
      }
    });
    expect(plays(player.adapter)).toEqual([
      [2, 6],
      [4, 9],
    ]);
  });

  it('with looping on it is still the bounded play, without the loop', async () => {
    const player = mountWebAudio();
    await ready();
    await act(async () => {
      loop.setLoopRegion(1, 5);
      loop.setLoopEnabled(true);
    });
    await playA(player);
    await setEnd(player, 8);
    expect(plays(player.adapter)).toEqual([
      [2, 6],
      [4, 8],
    ]);
    const loops = player.adapter.calls.filter((call) => call.method === 'setLoop');
    expect(loops[loops.length - 1].args[0]).toBe(false);
    expect(await stopsAt(player)).toBe(8);
  });

  it('an annotation whose range is the selection is followed too', async () => {
    const player = mountWebAudio();
    await ready();
    await act(async () => probe.controls.setSelection(2, 6));
    await playA(player);
    await setEnd(player, 8);
    expect(await stopsAt(player)).toBe(8);
    expect(probe.refs.currentTimeRef.current).toBe(2);
  });

  it('an end edited while the play waits for the audio context', async () => {
    let resume = () => {};
    const player = mountWebAudio((adapter) => {
      adapter.init = () => new Promise<void>((resolve) => (resume = resolve));
    });
    await ready();
    await act(async () => probe.controls.playAnnotation(LIST[0]));
    await setEnd(player, 8);
    expect(plays(player.adapter)).toEqual([]);
    await act(async () => resume());
    expect(plays(player.adapter)).toEqual([[2, 8]]);
    expect(await stopsAt(player)).toBe(8);
  });

  it('an annotation moved ahead of a play that waits: nothing starts', async () => {
    let resume = () => {};
    const player = mountWebAudio((adapter) => {
      adapter.init = () => new Promise<void>((resolve) => (resume = resolve));
    });
    await ready();
    await act(async () => probe.controls.playAnnotation(LIST[0]));
    await act(async () =>
      player.store.update((list) =>
        list.map((a) => (a.id === 'a' ? { ...a, start: 0, end: 1 } : a))
      )
    );
    await act(async () => resume());
    expect(plays(player.adapter)).toEqual([]);
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(2);
    expect(frames.size).toBe(0);
  });

  it('an adapter that throws on the stop of an end behind the playhead: nothing plays', async () => {
    const player = await playing();
    player.adapter.stop = () => {
      throw new Error('no device');
    };
    await setEnd(player, 3);
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(2);
    expect(player.onPlayRefused).toHaveBeenCalledTimes(1);
  });

  it('a restart the adapter refuses ends as a refused play', async () => {
    const player = await playing();
    player.adapter.play = () => {
      throw new Error('no device');
    };
    await setEnd(player, 8);
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(4);
    expect(player.onPlayRefused).toHaveBeenCalledTimes(1);
  });
});
