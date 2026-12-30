// @vitest-environment jsdom
//
// A moved end, a seek and a new selection change the play that runs: with an
// adapter that has `setPlayEnd` (both of ours do) nothing is stopped and
// played again, so there is no gap, no event and no new count-in. As in
// `<daw-editor>` (daw-editor-play-moves-without-restart.test.ts).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi } from 'vitest';
import { act } from '@testing-library/react';
import {
  LIST,
  engineRefs,
  installManualFrames,
  mountWebAudio,
  playA,
  plays,
  probe,
  ready,
  runFrame,
} from './helpers/annotationPlayers';
import type { WebAudioPlayer } from './helpers/annotationPlayers';

installManualFrames();

const callsOf = ({ adapter }: WebAudioPlayer, method: string) =>
  adapter.calls.filter((call) => call.method === method).map((call) => call.args);
const setEnd = (player: WebAudioPlayer, end: number) =>
  act(async () =>
    player.store.update((list) => list.map((a) => (a.id === 'a' ? { ...a, end } : a)))
  );

/** Plays annotation `a` (2 to 6), and is at 4. */
async function playing(movesEnd = true) {
  const player = mountWebAudio(undefined, { movesEnd });
  await ready();
  await playA(player);
  const events: string[] = [];
  const engine = engineRefs.playoutRef.current!;
  for (const type of ['play', 'pause', 'stop', 'statechange'] as const) {
    engine.on(type, () => events.push(type));
  }
  player.adapter.calls.length = 0;
  return { player, events, engine };
}

function expectNoRestart(player: WebAudioPlayer) {
  expect(plays(player.adapter)).toEqual([]);
  expect(callsOf(player, 'stop')).toEqual([]);
  expect(probe.phase).toBe('playing');
}

describe('WebAudioProvider: a change of the running play is no new play', () => {
  it('a moved end is given to the adapter, and nobody hears of it', async () => {
    const { player, events } = await playing();
    await setEnd(player, 8);
    expect(callsOf(player, 'setPlayEnd')).toEqual([[8]]);
    expect(events).toEqual([]);
    expectNoRestart(player);
    player.setTime(8);
    await runFrame();
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(2);
  });

  it('thirty moves of the end, a held boundary key, restart nothing', async () => {
    const { player, events } = await playing();
    for (let i = 1; i <= 30; i++) await setEnd(player, 6 + i / 100);
    expect(callsOf(player, 'setPlayEnd')).toHaveLength(30);
    expect(events).toEqual([]);
    expectNoRestart(player);
  });

  it('continuous play switched on takes the end away', async () => {
    const { player, events } = await playing();
    await act(async () => probe.controls.setContinuousPlay(true));
    expect(callsOf(player, 'setPlayEnd')).toEqual([[undefined]]);
    expect(events).toEqual([]);
    expectNoRestart(player);
  });

  it.each([
    ['seekTo()', () => probe.controls.seekTo(9), undefined],
    ['a new selection', () => probe.controls.setSelection(9, 11), 11],
    ['the cursor moved', () => probe.controls.setSelection(9, 9), undefined],
  ])('%s moves it, and a Stop returns there', async (_name, move, end) => {
    const { player, events, engine } = await playing();
    await act(async () => move());
    expect(callsOf(player, 'seek')).toEqual([[9]]);
    expect(callsOf(player, 'setPlayEnd')).toEqual([[end]]);
    expect(events.filter((event) => event !== 'statechange')).toEqual([]);
    expectNoRestart(player);
    // Not a play of the annotation any more: its end moves nothing.
    await setEnd(player, 7);
    expect(callsOf(player, 'setPlayEnd')).toHaveLength(1);
    player.setTime(10);
    await act(async () => probe.controls.stop());
    expect(probe.refs.currentTimeRef.current).toBe(9);
    expect(engine.getCurrentTime()).toBe(9);
  });

  it('during a count-in the transport stops for a seek: the play begins there', async () => {
    const { player } = await playing();
    const seek = player.adapter.seek;
    player.adapter.seek = (time) => {
      player.adapter.pause(); // as `Transport.seek()` does while it counts in
      player.adapter.seek = seek;
      seek(time);
    };
    await act(async () => probe.controls.setSelection(9, 11));
    expect(plays(player.adapter)).toEqual([[9, undefined]]);
    expect(callsOf(player, 'setPlayEnd')).toEqual([[11]]);
    expect(probe.phase).toBe('playing');
  });

  it.each([
    ['the end', 4.5, (player: WebAudioPlayer) => setEnd(player, 8)],
    ['a seek', 9, () => act(async () => probe.controls.seekTo(9))],
  ])('%s refused by the adapter ends the play', async (_name, rest, change) => {
    const { player } = await playing();
    player.adapter.setPlayEnd = () => {
      throw new Error('no device');
    };
    player.setTime(4.5); // past the last frame, as in a hidden tab
    await change(player);
    expect(probe.phase).toBe('stopped');
    expect(player.onPlayRefused).toHaveBeenCalledTimes(1);
    expect(probe.refs.currentTimeRef.current).toBe(rest);
    await act(async () => probe.controls.stop());
    expect(probe.refs.currentTimeRef.current).toBe(rest);
  });

  // The engine stopped where the play it refused to move had begun; a Play from
  // there on, the app's on the engine included, starts at the cursor.
  it.each(['seek', 'setPlayEnd'] as const)(
    'after a seek the adapter refuses in %s(), the next play starts at the cursor',
    async (method) => {
      const { player, engine } = await playing();
      const works = { [method]: player.adapter[method] };
      const refuses = () => {
        Object.assign(player.adapter, works);
        throw new Error('no device');
      };
      Object.assign(player.adapter, { [method]: refuses });
      await act(async () => probe.controls.seekTo(9));
      expect(probe.phase).toBe('stopped');
      expect(probe.refs.currentTimeRef.current).toBe(9);
      expect(engine.getCurrentTime()).toBe(9);
      player.adapter.calls.length = 0;
      await act(async () => engine.play());
      expect(plays(player.adapter)).toEqual([[9, undefined]]);
    }
  );

  // The engine's own stop after the refusal failed too, and it reads as stopped.
  it('an adapter that refuses the seek and then the stop is stopped all the same', async () => {
    const { player, events } = await playing();
    const { setPlayEnd, stop } = player.adapter;
    player.adapter.setPlayEnd = () => {
      player.adapter.setPlayEnd = setPlayEnd;
      throw new Error('no device');
    };
    player.adapter.stop = () => {
      player.adapter.stop = stop;
      throw new Error('no device');
    };
    await act(async () => probe.controls.seekTo(9));
    expect(callsOf(player, 'stop')).toHaveLength(1);
    const methods = player.adapter.calls.map((call) => call.method);
    expect(methods.lastIndexOf('seek')).toBeGreaterThan(methods.indexOf('stop'));
    expect(events).toContain('stop');
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(9);
    expect(player.onPlayRefused).toHaveBeenCalledTimes(1);
  });

  it('an end moved behind the playhead whose stop is refused stops the adapter all the same', async () => {
    const { player } = await playing();
    const { stop } = player.adapter;
    player.adapter.stop = () => {
      player.adapter.stop = stop;
      throw new Error('no device');
    };
    await setEnd(player, 3);
    expect(callsOf(player, 'stop')).toHaveLength(1);
    expect(probe.phase).toBe('stopped');
  });

  it('a first play that is refused stops nothing', async () => {
    const player = mountWebAudio((adapter) => {
      adapter.play = () => {
        throw new Error('no device');
      };
    });
    await ready();
    const stopped = vi.fn();
    engineRefs.playoutRef.current!.on('stop', stopped);
    await act(async () => probe.controls.play(3));
    expect(probe.phase).toBe('stopped');
    expect(player.onPlayRefused).toHaveBeenCalledTimes(1);
    // The one before every play.
    expect(stopped).toHaveBeenCalledTimes(1);
  });

  it('an adapter that refuses every seek ends the play all the same, reported once', async () => {
    const { player } = await playing();
    player.adapter.seek = () => {
      throw new Error('no device');
    };
    await act(async () => probe.controls.seekTo(9));
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(9);
    expect(player.onPlayRefused).toHaveBeenCalledTimes(1);
  });

  it('an adapter without setPlayEnd is started again, with no event for it', async () => {
    const { player, events } = await playing(false);
    await setEnd(player, 8);
    expect(callsOf(player, 'stop')).toHaveLength(1);
    expect(plays(player.adapter)).toEqual([[4, 8]]);
    expect(events).toEqual([]);
    expect(probe.phase).toBe('playing');
  });
});

describe('WebAudioProvider: a play asked for with an end at its start', () => {
  it('moves the cursor and plays nothing, as in <daw-editor>', async () => {
    const player = mountWebAudio(undefined, { movesEnd: true });
    await ready();
    await act(async () => {
      await probe.controls.play(5, 0);
    });
    expect(plays(player.adapter)).toEqual([]);
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(5);
  });

  it('one of an annotation of the list as it is starts there', async () => {
    const player = mountWebAudio(undefined, { movesEnd: true });
    await ready();
    await act(async () => probe.controls.playAnnotation(LIST[1]));
    expect(plays(player.adapter)).toEqual([[10, 12]]);
  });
});
