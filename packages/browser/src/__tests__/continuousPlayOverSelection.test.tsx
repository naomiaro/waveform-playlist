// @vitest-environment jsdom
//
// Continuous play switched on during a play of an annotation drops its end
// (#1271). An annotation whose range is the highlighted selection is a play of
// the selection (core's `isSelectionPlay`) and keeps it, under both providers
// and in `<daw-editor>` (daw-editor-annotation-continuous-play.test.ts).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect } from 'vitest';
import { act } from '@testing-library/react';
import {
  installManualFrames,
  mountMediaElement,
  mountWebAudio,
  playA,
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

describe.each(PROVIDERS)('%s: continuous play switched on while annotation A plays', (_, mount) => {
  const at = async (player: Player, seconds: number) => {
    player.setTime(seconds);
    await runFrame();
  };

  it('the selection is A: it ends with A, and the cursor returns to its start', async () => {
    const player = mount();
    await ready();
    await act(async () => probe.controls.setSelection(2, 6));
    await playA(player);
    await act(async () => probe.controls.setContinuousPlay(true));
    await at(player, 5.9);
    expect(probe.phase).toBe('playing');
    await at(player, 6.1);
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(2);
  });

  it('A starts inside a selection that ends with it: played as the selection, to its start', async () => {
    const player = mount();
    await ready();
    await act(async () => probe.controls.setSelection(1, 6));
    await playA(player);
    await act(async () => probe.controls.setContinuousPlay(true));
    await at(player, 6.1);
    expect(probe.phase).toBe('stopped');
    expect(probe.refs.currentTimeRef.current).toBe(1);
  });

  it.each([
    ['no selection', null],
    ['a selection that ends elsewhere', [2, 5]],
    ['a selection of another place', [10, 12]],
  ])('%s: it plays on past A', async (_name, selection) => {
    const player = mount();
    await ready();
    if (selection) await act(async () => probe.controls.setSelection(selection[0], selection[1]));
    await playA(player);
    await act(async () => probe.controls.setContinuousPlay(true));
    await at(player, 6.1);
    expect(probe.phase).toBe('playing');
  });

  it('the selection is A, carried on after a pause: it follows the toggle again', async () => {
    const player = mount();
    await ready();
    await act(async () => probe.controls.setSelection(2, 6));
    await playA(player);
    await act(async () => probe.controls.pause());
    await act(async () => probe.controls.play());
    await act(async () => probe.controls.setContinuousPlay(true));
    await at(player, 6.1);
    expect(probe.phase).toBe('playing');
  });

  it('the selection is A, paused and carried on with continuous play on: it plays on', async () => {
    const player = mount();
    await ready();
    await act(async () => probe.controls.setSelection(2, 6));
    await playA(player);
    await act(async () => probe.controls.pause());
    await act(async () => probe.controls.setContinuousPlay(true));
    await act(async () => probe.controls.play());
    await at(player, 6.1);
    expect(probe.phase).toBe('playing');
  });
});
