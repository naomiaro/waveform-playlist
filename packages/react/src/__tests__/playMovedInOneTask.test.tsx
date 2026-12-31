// @vitest-environment jsdom
//
// What the app asks of a play in the same task as another request, before any
// render, and where a Stop leaves the cursor (#728): both are read from the
// play state, never from what the last render saw.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect } from 'vitest';
import { act } from '@testing-library/react';
import {
  installManualFrames,
  LIST,
  mountMediaElement,
  mountWebAudio,
  probe,
  ready,
  runFrame,
} from './helpers/annotationPlayers';
import type { Player } from './helpers/annotationPlayers';

installManualFrames();

const PROVIDERS: [string, () => Player][] = [
  ['WebAudioProvider', () => mountWebAudio()],
  ['MediaElementProvider', () => mountMediaElement()],
];

describe.each(PROVIDERS)('%s', (_, mount) => {
  const cursor = () => probe.refs.currentTimeRef.current;

  it('a selection set in the task play() resolves in is what plays, to its end', async () => {
    const player = mount();
    await ready();
    await act(async () => {
      await probe.controls.play(1);
      probe.controls.setSelection(3, 5);
    });
    expect(probe.phase).toBe('playing');
    expect(cursor()).toBe(3);
    player.setTime(4.9);
    await runFrame();
    expect(probe.phase).toBe('playing');
    player.setTime(5.1);
    await runFrame();
    expect(probe.phase).toBe('stopped');
    expect(cursor()).toBe(3);
  });

  it('continuous play switched on in the task that plays an annotation: it plays on', async () => {
    const player = mount();
    await ready();
    await act(async () => {
      probe.controls.playAnnotation(LIST[0]);
      probe.controls.setContinuousPlay(true);
    });
    player.setTime(6.1);
    await runFrame();
    expect(probe.phase).toBe('playing');
  });

  it.each([
    ['seekTo', () => probe.controls.seekTo(8)],
    ['setSelection', () => probe.controls.setSelection(8, 8)],
  ])('a cursor placed at rest with %s stays where it is on Stop', async (_name, place) => {
    mount();
    await ready();
    await act(async () => probe.controls.play(1));
    await act(async () => probe.controls.stop());
    expect(cursor()).toBe(1);
    await act(async () => place());
    await act(async () => probe.controls.stop());
    expect(cursor()).toBe(8);
  });
});

// Under WebAudioProvider: waitingPlayMoved.test.tsx.
it('MediaElementProvider: a new selection while a play waits for the player is what plays, to its end', async () => {
  const player = mountMediaElement();
  await act(async () => {
    void probe.controls.play(1);
    probe.controls.setSelection(3, 5);
    expect(player.starts).toEqual([]);
  });
  await ready();
  expect(player.starts).toEqual([3]);
  expect(probe.phase).toBe('playing');
  player.setTime(5.1);
  await runFrame();
  expect(probe.phase).toBe('stopped');
  expect(probe.refs.currentTimeRef.current).toBe(3);
});
