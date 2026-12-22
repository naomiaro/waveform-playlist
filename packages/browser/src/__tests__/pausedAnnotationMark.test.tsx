// @vitest-environment jsdom
//
// While playback is paused the playing mark follows the cursor (#1084,
// maintainer): it is on the annotation the cursor is in, as it is on a frame
// of a running play, and on none in a gap. Only a pause has a mark at rest.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect } from 'vitest';
import { act } from '@testing-library/react';
import {
  installManualFrames,
  loop,
  mountMediaElement,
  mountWebAudio,
  playA,
  probe,
  ready,
  runFrame,
} from './helpers/annotationPlayers';
import type { Player } from './helpers/annotationPlayers';

installManualFrames();

const mark = () => probe.playingAnnotationId;

describe.each([
  ['WebAudioProvider', () => mountWebAudio() as Player],
  ['MediaElementProvider', mountMediaElement],
])('%s: the playing mark while paused (#1084)', (_name, mount) => {
  /** `a` is 2 to 6 and `b` 10 to 12: paused at 4, in `a`. */
  async function paused(): Promise<Player> {
    const player = mount();
    await ready();
    await playA(player);
    await act(async () => probe.controls.pause());
    expect(probe.phase).toBe('paused');
    expect(mark()).toBe('a');
    return player;
  }

  it('a seek moves it to the annotation the cursor is in, and to none in a gap', async () => {
    await paused();
    await act(async () => probe.controls.seekTo(11));
    expect(mark()).toBe('b');
    await act(async () => probe.controls.seekTo(8));
    expect(mark()).toBeNull();
    await act(async () => probe.controls.seekTo(2));
    expect(mark()).toBe('a');
    await act(async () => probe.controls.seekTo(6)); // the end is outside, as on a frame
    expect(mark()).toBeNull();
  });

  it('a selection moves the cursor, and the mark with it', async () => {
    await paused();
    await act(async () => probe.controls.setSelection(10.5, 11));
    expect(mark()).toBe('b');
    await act(async () => probe.controls.setSelection(8, 8));
    expect(mark()).toBeNull();
  });

  it('an annotation moved under the cursor is marked, one moved away or removed is not', async () => {
    const player = await paused();
    await act(async () => player.store.update((list) => list.filter((a) => a.id !== 'a')));
    expect(mark()).toBeNull();
    await act(async () =>
      player.store.update((list) => [{ id: 'c', start: 3, end: 5, lines: [] }, ...list])
    );
    expect(mark()).toBe('c');
  });

  it('a Play after the seek starts with the mark where the cursor is', async () => {
    const player = await paused();
    await act(async () => probe.controls.seekTo(11));
    await act(async () => probe.controls.play());
    expect(mark()).toBe('b');
    player.setTime(13);
    await runFrame();
    expect(mark()).toBeNull();
  });

  it('stopped, a seek marks nothing: after a Stop, and before any play', async () => {
    const player = mount();
    await ready();
    await act(async () => probe.controls.seekTo(11));
    expect(mark()).toBeNull();
    await playA(player);
    await act(async () => probe.controls.pause());
    await act(async () => probe.controls.stop());
    expect(mark()).toBeNull();
    await act(async () => probe.controls.seekTo(11));
    expect(mark()).toBeNull();
  });
});

it('WebAudioProvider: setCurrentTime moves the mark too', async () => {
  const player = mountWebAudio();
  await ready();
  await playA(player);
  await act(async () => probe.controls.pause());
  await act(async () => loop.setCurrentTime(11));
  expect(mark()).toBe('b');
});
