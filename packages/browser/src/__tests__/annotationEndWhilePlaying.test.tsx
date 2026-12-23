// @vitest-environment jsdom
//
// A play of an annotation ends at the end the annotation has now (#1295; the
// rule is core's `annotationPlayEnd`, `<daw-editor>`'s too): an end edited
// while it plays moves the end of the play, the audio's included, under both
// providers.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect } from 'vitest';
import { act } from '@testing-library/react';
import { updateAnnotationBoundaries } from '@waveform-playlist/core';
import {
  LIST,
  SECONDS,
  frames,
  installManualFrames,
  loop,
  mountMediaElement,
  mountWebAudio,
  playA,
  plays,
  probe,
  ready,
  runFrame,
} from './helpers/annotationPlayers';
import type { Player } from './helpers/annotationPlayers';
import { recordingAdapter } from './helpers/arrangementProvider';

installManualFrames();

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
  ['MediaElementProvider', () => mountMediaElement() as Player],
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

  it('continuous play switched on, the end moved behind the playhead before a frame', async () => {
    const player = await playing();
    await act(async () => probe.controls.setContinuousPlay(true));
    await setEnd(player, 3);
    expect(probe.phase).toBe('playing');
    expect(await stopsAt(player)).toBeNull();
  });

  it.each([
    ['equal to', 2, 6, 2],
    ['inside, ending with', 1, 6, 1],
    ['inside, ending before', 1, 8, 2],
  ])('played %s the selection, the end left alone', async (_case, start, end, returnsTo) => {
    const player = mount();
    await ready();
    await act(async () => probe.controls.setSelection(start, end));
    await playA(player);
    expect(await stopsAt(player)).toBe(6);
    expect(probe.refs.currentTimeRef.current).toBe(returnsTo);
  });

  it('played from an object older than the list, its end now ahead of it: nothing plays', async () => {
    const player = mount();
    await ready();
    await act(async () =>
      player.store.update((list) =>
        list.map((a) => (a.id === 'a' ? { ...a, start: 0, end: 1 } : a))
      )
    );
    await act(async () => probe.controls.playAnnotation(LIST[0]));
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(2);
    expect(frames.size).toBe(0);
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

  describe('an engine rebuilt during the play still waits for its audio context', () => {
    /** The play has moved to a new engine, at 4, whose `init()` is pending. */
    async function carriedOver() {
      const player = await playing();
      const next = recordingAdapter();
      let resume = () => {};
      next.init = () => new Promise<void>((resolve) => (resume = resolve));
      await player.replaceAdapter(next);
      expect(plays(next)).toEqual([]);
      return { player, next, resumes: () => act(async () => resume()) };
    }

    it('its end edited: it starts once, with the new end', async () => {
      const { player, next, resumes } = await carriedOver();
      await setEnd(player, 8);
      expect(plays(next)).toEqual([]);
      await resumes();
      expect(plays(next)).toEqual([[4, 8]]);
    });

    it('its end moved behind it: nothing starts', async () => {
      const { player, next, resumes } = await carriedOver();
      await setEnd(player, 3);
      await resumes();
      expect(plays(next)).toEqual([]);
      expect(probe.phase).toBe('stopped');
      expect(probe.refs.currentTimeRef.current).toBe(2);
    });

    it('continuous play switched on: it starts once, with no end', async () => {
      const { next, resumes } = await carriedOver();
      await act(async () => probe.controls.setContinuousPlay(true));
      expect(plays(next)).toEqual([]);
      await resumes();
      expect(plays(next)).toEqual([[4, undefined]]);
    });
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

describe('MediaElementProvider: a play of an annotation that waits for its player (#1295)', () => {
  /** The play and the edits of `meanwhile` are in the task of the mount. */
  async function waiting(meanwhile: (player: Player) => void) {
    const player = mountMediaElement();
    act(() => probe.controls.playAnnotation(LIST[0]));
    meanwhile(player);
    expect(player.starts).toEqual([]);
    await ready();
    return player;
  }
  const moveA = (player: Player, start: number, end: number) =>
    act(() =>
      player.store.update((list) => list.map((a) => (a.id === 'a' ? { ...a, start, end } : a)))
    );

  it('the annotation moved ahead of it: nothing starts', async () => {
    const player = await waiting((p) => moveA(p, 0, 1));
    expect(player.starts).toEqual([]);
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(2);
    expect(frames.size).toBe(0);
  });

  it('the same with continuous play switched on meanwhile: it plays on', async () => {
    const player = await waiting((p) => {
      moveA(p, 0, 1);
      act(() => probe.controls.setContinuousPlay(true));
    });
    expect(player.starts).toEqual([2]);
    expect(await stopsAt(player)).toBeNull();
  });

  it('its end moved: it ends there', async () => {
    const player = await waiting((p) => moveA(p, 2, 8));
    expect(player.starts).toEqual([2]);
    expect(await stopsAt(player)).toBe(8);
  });
});
