// @vitest-environment jsdom
/**
 * A media key, or the page on the audio element, pauses and plays what a
 * `MediaElementProvider` plays: it follows, as `<daw-player>` does. The real
 * engine tells such a call from its own; `playSequences.test.tsx` runs both at
 * random.
 */
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import React from 'react';
import { createAnnotationStore } from '@waveform-playlist/core';
import { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { FakeAudio } from '../../../../scripts/testing/fake-audio.mjs';
import { MediaElementProvider } from '../MediaElementProvider';
import { usePlaybackRate } from '../contexts/mediaElementContexts';
import {
  usePlaybackControls,
  usePlaybackPhaseContext,
  usePlaybackRefs,
} from '../contexts/providerContexts';

const ANNOTATION = { id: 'a', start: 2, end: 6, lines: ['a'] };
const waveformData = { sample_rate: 48000, duration: 60 } as never;
const audio = () => FakeAudio.last;

let probe: {
  phase: string;
  controls: ReturnType<typeof usePlaybackControls>;
  refs: ReturnType<typeof usePlaybackRefs>;
  rate: ReturnType<typeof usePlaybackRate>;
};
const Probe: React.FC = () => {
  probe = {
    phase: usePlaybackPhaseContext().phase,
    controls: usePlaybackControls(),
    refs: usePlaybackRefs(),
    rate: usePlaybackRate(),
  };
  return null;
};

const settle = (ms = 0) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const [onError, onPlayRefused, onReady] = [vi.fn(), vi.fn(), vi.fn()];
let rerender: (source: string, context?: AudioContext) => void;
let makePlayout: () => MediaElementPlayout;
const look = () => [probe.phase, probe.refs.currentTimeRef.current];

beforeEach(async () => {
  FakeAudio.isRefusing = false;
  FakeAudio.lag = 0;
  FakeAudio.rounded = (time) => time;
  FakeAudio.seekingDelay = 0;
  for (const told of [onError, onPlayRefused, onReady]) told.mockClear();
  vi.stubGlobal('Audio', FakeAudio);
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // the made-up peaks
  const store = createAnnotationStore([ANNOTATION]);
  makePlayout = () => new MediaElementPlayout();
  const createPlayout = () => makePlayout();
  const ui = (source: string, context?: AudioContext) => (
    <MediaElementProvider
      track={{ source, waveformData, name: 'A' }}
      createPlayout={createPlayout}
      audioContext={context}
      annotationStore={store}
      onError={onError}
      onPlayRefused={onPlayRefused}
      onReady={onReady}
    >
      <Probe />
    </MediaElementProvider>
  );
  const view = render(ui('a.mp3'));
  rerender = (source, context) => view.rerender(ui(source, context));
  await settle(5);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const at = (time: number) => {
  audio().currentTime = time;
  audio().emit('timeupdate');
};

it('follows a pause and a play, and says the pause', async () => {
  await act(async () => void probe.controls.play(3));
  await settle();
  at(5);
  audio().pause();
  await settle();
  expect(look()).toEqual(['paused', 5]);
  await settle(300);
  expect(document.body.textContent).toContain('Paused at 5 seconds');
  void audio().play();
  await settle();
  expect(probe.phase).toBe('playing');
  // The sound was not started a second time, which would be heard.
  expect(audio().currentTime).toBe(5);
  act(() => probe.controls.stop());
  expect(audio().paused).toBe(true);
});

it.each([
  ['pause', 'paused'],
  ['stop', 'stopped'],
] as const)('a play and a %s in one task end %s, as asked', async (how, phase) => {
  await act(async () => {
    void probe.controls.play(3);
    await Promise.resolve();
    probe.controls[how]();
  });
  await settle(5);
  expect(look()).toEqual([phase, 3]);
  expect(audio().paused).toBe(true);
});

describe('a play with no click, with an AudioContext whose resume() stays pending,', () => {
  const node = () => ({
    connect() {},
    disconnect() {},
    gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {} },
  });
  let context: { state: string; resume: () => Promise<void> };
  const start = async (source: string) => {
    context = {
      state: 'suspended',
      currentTime: 0,
      destination: {},
      createMediaElementSource: node,
      createGain: node,
      resume: () => new Promise<void>(() => {}),
    } as typeof context;
    rerender(source, context as unknown as AudioContext);
    await settle(5);
    FakeAudio.isRefusing = true;
    await act(async () => void probe.controls.play(3));
    await settle();
  };
  const click = async () => {
    FakeAudio.isRefusing = false;
    context.resume = async () => void (context.state = 'running');
    await act(async () => void probe.controls.play());
    await settle();
  };
  const refusals = () =>
    onPlayRefused.mock.calls.map(([err]) => /Not\w+Error/.exec(String(err))?.[0]);

  it('ends, and the next one plays', async () => {
    await start('b.mp3');
    expect([look(), refusals()]).toEqual([['stopped', 3], ['NotAllowedError']]);
    await click();
    expect([probe.phase, audio().paused, audio().currentTime]).toEqual(['playing', false, 3]);
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
  });

  it('ends after the audio has failed to load, and so does the next one', async () => {
    await start('bad.mp3');
    expect(onError).toHaveBeenCalledTimes(1);
    expect([probe.phase, refusals()]).toEqual(['stopped', ['NotAllowedError']]);
    await click();
    expect([probe.phase, refusals()]).toEqual([
      'stopped',
      ['NotAllowedError', 'NotSupportedError'],
    ]);
  });
});

it('a paused play of an annotation keeps its end', async () => {
  await act(async () => void probe.controls.playAnnotation(ANNOTATION));
  await settle();
  at(4);
  audio().pause();
  await settle();
  void audio().play();
  await settle();
  act(() => at(5.9));
  expect(probe.phase).toBe('playing');
  act(() => at(6.1));
  expect(look()).toEqual(['stopped', 2]);
  expect(audio().paused).toBe(true);
});

// Measured in Chromium: `play` arrives with the clock 0.06 s on, and a time
// the element is given comes back rounded.
it.each(['the provider', 'the element'])(
  'a play of an annotation paused on %s keeps its end, though the clock has run',
  async (who) => {
    FakeAudio.lag = 0.0623;
    await act(async () => void probe.controls.playAnnotation(ANNOTATION));
    await settle();
    act(() => at(4));
    if (who === 'the element') audio().pause();
    else act(() => probe.controls.pause());
    await settle();
    void audio().play();
    await settle();
    expect(probe.phase).toBe('playing');
    act(() => at(6.1));
    expect(look()).toEqual(['stopped', 2]);
  }
);

it('a selection played from its start on the element has its end, however the element rounds', async () => {
  FakeAudio.rounded = (time) => time - 2e-6;
  act(() => probe.controls.setSelection(2.1234567, 6));
  await settle();
  void audio().play();
  await settle();
  act(() => at(6.1));
  expect(look()).toEqual(['stopped', 2.1234567]);
});

// As the Play button would, at that moment.
it.each<[string, () => void, number | null]>([
  ['stops at the end of the selection', () => {}, 6],
  ['of a selection moved while paused', () => probe.controls.setSelection(4, 9), 9],
  ['no longer has the end of one that was cleared', () => probe.controls.setSelection(4, 4), null],
  ['has none past the selection', () => probe.controls.seekTo(7), null],
])('a paused play of a selection, played on from outside: %s', async (_name, change, end) => {
  act(() => probe.controls.setSelection(2, 6));
  await act(async () => void probe.controls.play(2, 4));
  await settle();
  at(4);
  audio().pause();
  await settle();
  act(change);
  void audio().play();
  await settle();
  act(() => at((end ?? 30) - 0.1));
  expect(probe.phase).toBe('playing');
  act(() => at((end ?? 30) + 0.1));
  expect(probe.phase).toBe(end === null ? 'playing' : 'stopped');
  if (end !== null) expect(probe.refs.currentTimeRef.current).toBe(end === 9 ? 4 : 2);
});

it('a media key after the selection has played plays it again, to its end', async () => {
  act(() => probe.controls.setSelection(2, 6));
  void audio().play();
  await settle();
  expect(look()).toEqual(['playing', 2]);
  act(() => at(6.1));
  expect(look()).toEqual(['stopped', 2]);
});

it('the end of the audio is an end, not a pause', async () => {
  await act(async () => void probe.controls.play(3));
  await settle();
  act(() => audio().end());
  await settle();
  expect(look()).toEqual(['stopped', 3]);
  await settle(300);
  expect(document.body.textContent).toContain('Playback ended');
  expect(document.body.textContent).not.toContain('Paused');
});

// `daw-player-playback.test.ts` has the same rows for `<daw-player>`.
describe('what the player reports, in each state of the provider', () => {
  /** Stopped at 1, or a play from 3 that is at 5. */
  const bring = async (phase: string) => {
    if (phase === 'stopped') act(() => probe.controls.seekTo(1));
    else {
      await act(async () => void probe.controls.play(3));
      await settle();
      act(() => at(5));
      if (phase === 'paused') act(() => probe.controls.pause());
    }
    await settle();
  };
  const said = async () => {
    await settle(300);
    return document.body.textContent ?? '';
  };

  it.each(['stopped', 'paused'])('a seek of the app while %s moves the cursor', async (phase) => {
    await bring(phase);
    const seeks = vi.fn();
    audio().addEventListener('seeking', seeks);
    audio().currentTime = 7;
    await settle(5);
    expect(look()).toEqual([phase, 7]);
    // The element is there: it is not told to seek once more.
    expect(seeks).toHaveBeenCalledTimes(1);
    await act(async () => void probe.controls.play());
    expect(audio().currentTime).toBe(7);
    act(() => probe.controls.stop());
    expect(look()).toEqual(['stopped', 7]);
  });

  it('a seek of the app and a play in one task play from there', async () => {
    await bring('stopped');
    audio().currentTime = 7;
    await act(async () => void probe.controls.play());
    expect([look(), audio().currentTime]).toEqual([['playing', 7], 7]);
  });

  it('a seek of the app during a play does not make another play of it', async () => {
    await bring('playing');
    audio().currentTime = 9;
    await settle();
    expect(probe.phase).toBe('playing');
    act(() => probe.controls.stop());
    expect(look()).toEqual(['stopped', 3]);
  });

  it.each(['stopped', 'paused'])(
    'the clock while %s, which may settle, moves nothing',
    async (phase) => {
      await bring(phase);
      const before = look();
      audio()._time -= 0.2;
      act(() => audio().emit('timeupdate'));
      expect(look()).toEqual(before);
    }
  );

  it.each([
    ['load()', 'playing'],
    ['load()', 'paused'],
    ['load()', 'stopped'],
    ['another src', 'playing'],
    ['another src', 'paused'],
  ])('%s of the app while %s: stopped at 0, and not said', async (how, phase) => {
    await bring(phase);
    await said();
    if (how === 'load()') audio().load();
    else audio().src = 'app.mp3';
    await settle();
    expect(look()).toEqual(['stopped', 0]);
    const text = await said();
    expect(text).not.toContain('at 0 seconds');
    expect(text).not.toContain('Stopped');
    await act(async () => void probe.controls.play());
    expect(audio().currentTime).toBe(0);
  });

  it.each(['playing', 'paused'])(
    'a load of the app while %s that it plays at once is another play',
    async (phase) => {
      await bring(phase);
      audio().src = 'app.mp3';
      void audio().play();
      await settle();
      expect([probe.phase, audio().paused]).toEqual(['playing', false]);
      act(() => probe.controls.stop());
      expect(look()).toEqual(['stopped', 0]);
    }
  );

  it.each([
    ['seekTo', () => probe.controls.seekTo(6), 6],
    ['setSelection', () => probe.controls.setSelection(6, 8), 6],
    ['setPlaybackRate', () => probe.rate.setPlaybackRate(2), 0],
  ])('%s in the task of a load of the app does not play on', async (_name, call, time) => {
    for (const load of [() => audio().load(), () => void (audio().src += '?')]) {
      await act(async () => void probe.controls.play(3));
      await settle();
      await act(async () => {
        load();
        call();
      });
      await settle(5);
      expect([look(), audio().paused]).toEqual([['stopped', time], true]);
    }
  });

  it('a seek in the task of a pause made on the element does not play on', async () => {
    await bring('playing');
    audio().pause();
    act(() => probe.controls.seekTo(6));
    await settle();
    expect([look(), audio().paused]).toEqual([['paused', 6], true]);
  });

  it('a seek after a play of the provider in the task of a load moves that play', async () => {
    await bring('playing');
    audio().load();
    await act(async () => {
      void probe.controls.play(2);
      await Promise.resolve();
      probe.controls.seekTo(6);
    });
    await settle(5);
    expect([look(), audio().paused, audio().currentTime]).toEqual([['playing', 6], false, 6]);
  });

  it('a pause and a seek past the end of an annotation, on the element, is a pause there', async () => {
    await act(async () => void probe.controls.playAnnotation(ANNOTATION));
    await settle();
    audio().pause();
    audio().currentTime = 6.5;
    // Browsers send it before the `pause`.
    act(() => audio().emit('timeupdate'));
    await settle(5);
    expect(look()).toEqual(['paused', 6.5]);
    expect(await said()).toContain('Paused at 6.5 seconds');
  });

  it('a seek as the audio reaches its end is no pause', async () => {
    await bring('playing');
    audio().addEventListener('timeupdate', () => probe.controls.seekTo(5), { once: true });
    act(() => audio().end());
    await settle(5);
    expect(look()).toEqual(['stopped', 5]);
    const text = await said();
    expect(text).toContain('Playback ended');
    expect(text).not.toContain('Paused');
  });

  it('two loads of the app in one task put the speed back too', async () => {
    act(() => probe.rate.setPlaybackRate(2));
    await settle();
    audio().src = 'app.mp3';
    audio().load();
    await settle(5);
    expect([audio().playbackRate, probe.rate.playbackRate]).toEqual([1, 1]);
  });

  it.each([
    ['seekTo', () => probe.controls.seekTo(8)],
    ['setSelection', () => probe.controls.setSelection(8, 9)],
  ])('%s while the context has been suspended is heard, or refused', async (_name, move) => {
    const node = () => ({ connect() {}, disconnect() {}, gain: { cancelScheduledValues() {} } });
    const waits: { resolve: () => void; reject: (error: Error) => void }[] = [];
    const context = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createMediaElementSource: node,
      createGain: () => ({
        ...node(),
        gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {} },
      }),
      resume: () => new Promise<void>((resolve, reject) => waits.push({ resolve, reject })),
    };
    rerender('a.mp3', context as unknown as AudioContext);
    await settle(5);
    await bring('playing');
    context.state = 'suspended';
    act(move);
    expect(waits).toHaveLength(1);
    waits[0].resolve();
    await settle();
    expect([look(), audio().paused]).toEqual([['playing', 8], false]);
    act(move);
    const refusal = new Error('no');
    waits[1].reject(refusal);
    await settle();
    expect([look(), audio().paused]).toEqual([['stopped', 8], true]);
    expect(onPlayRefused).toHaveBeenCalledExactlyOnceWith(refusal);
  });

  it('a player that gives no element is not taken for the silent one before it', async () => {
    let frame: FrameRequestCallback = () => {};
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((next) => {
      frame = next;
      return 1;
    });
    makePlayout = () => {
      const playout = new MediaElementPlayout();
      const add = playout.addTrack.bind(playout);
      playout.addTrack = ((options: Parameters<typeof add>[0]) => {
        add(options);
      }) as unknown as typeof playout.addTrack;
      return playout;
    };
    rerender('b.mp3');
    await settle(5);
    await act(async () => void probe.controls.play(3, 3));
    await settle();
    audio().currentTime = 6.5;
    act(() => frame(0));
    expect(look()).toEqual(['stopped', 3]);
  });

  it('a frame between a load of the app and its event does not end the play at its end', async () => {
    let frame: FrameRequestCallback = () => {};
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((next) => {
      frame = next;
      return 1;
    });
    await act(async () => void probe.controls.play(3, 3));
    await settle();
    audio().load();
    audio().currentTime = 6.5;
    act(() => frame(0));
    await settle(5);
    expect([look(), audio().paused]).toEqual([['stopped', 6.5], true]);
  });

  it('an element of a player that was replaced is not followed any more', async () => {
    await bring('paused');
    const old = audio();
    rerender('b.mp3');
    await settle(5);
    expect(audio()).not.toBe(old);
    act(() => {
      probe.controls.seekTo(4);
      probe.rate.setPlaybackRate(2);
    });
    old.currentTime = 9;
    old.playbackRate = 3;
    await settle(5);
    expect([look(), probe.rate.playbackRate]).toEqual([['stopped', 4], 2]);
    old.load();
    await settle(5);
    expect([look(), probe.rate.playbackRate]).toEqual([['stopped', 4], 2]);
  });

  it('a play of the provider in the task of a load of the app goes on', async () => {
    await bring('playing');
    audio().src = 'app.mp3';
    await act(async () => void probe.controls.playAnnotation(ANNOTATION));
    await settle();
    expect([look(), audio().paused, audio().currentTime]).toEqual([['playing', 2], false, 2]);
    // With its end.
    act(() => at(6.1));
    expect(look()).toEqual(['stopped', 2]);
  });

  it('a src of the app that fails: stopped, then the error', async () => {
    await bring('playing');
    const phases: string[] = [];
    onError.mockImplementation(() => phases.push(probe.phase));
    audio().src = 'bad.mp3';
    await settle();
    expect(phases).toEqual(['stopped']);
    expect([look(), onError.mock.calls.length]).toEqual([['stopped', 0], 1]);
  });

  it.each([
    ['playing', 'stopped', 5],
    ['paused', 'paused', 5],
    ['stopped', 'stopped', 1],
  ])('an error while %s', async (phase, after, time) => {
    await bring(phase);
    act(() => audio().emit('error'));
    expect(look()).toEqual([after, time]);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['paused', 5],
    ['stopped', 1],
  ])('an end reported while %s ends nothing', async (phase, time) => {
    await bring(phase);
    act(() => audio().emit('ended'));
    expect(look()).toEqual([phase, time]);
  });

  it('a refusal of a play that is paused already is not told', async () => {
    await bring('stopped');
    FakeAudio.isRefusing = true;
    await act(async () => {
      void probe.controls.play(3);
      probe.controls.pause();
    });
    await settle();
    expect([look(), onPlayRefused.mock.calls.length]).toEqual([['paused', 3], 0]);
  });

  it.each(['playing', 'paused', 'stopped'])(
    'the speed of the element and its metadata are followed while %s',
    async (phase) => {
      await bring(phase);
      audio().playbackRate = 2;
      await settle();
      expect(probe.rate.playbackRate).toBe(2);
      const ready = onReady.mock.calls.length;
      act(() => audio().emit('loadedmetadata'));
      expect(onReady).toHaveBeenCalledTimes(ready + 1);
      expect(probe.phase).toBe(phase);
      // A load puts it back.
      audio().load();
      await settle();
      expect(probe.rate.playbackRate).toBe(1);
    }
  );
});
