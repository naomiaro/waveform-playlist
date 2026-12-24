import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What the mocked `TonePlayout`s of the page share: Tone.js has one transport. */
const transport = vi.hoisted(() => ({ seconds: 0, running: false }));

vi.mock('../audioContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../audioContext')>()),
  getGlobalAudioContext: () => ({ sampleRate: 48000, currentTime: 0 }),
  getGlobalContext: () => ({ lookAhead: 0 }),
  isNativeGlobalContext: () => true,
}));

vi.mock('../TonePlayout', () => ({
  TonePlayout: vi.fn(function () {
    return {
      init: async () => {},
      getTrackIds: () => [],
      applyInitialSoloState: () => {},
      setOnPlaybackComplete: () => {},
      setLoop: () => {},
      setMasterGain: () => {},
      play: (_when: number | undefined, from?: number) => {
        transport.seconds = from ?? 0;
        transport.running = true;
      },
      pause: () => {
        transport.running = false;
      },
      stop: () => {
        transport.running = false;
        transport.seconds = 0;
      },
      seekTo: (seconds: number) => {
        transport.seconds = seconds;
      },
      getCurrentTime: () => transport.seconds,
      dispose: () => {},
    };
  }),
}));

import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { createToneAdapter } from '../TonePlayoutAdapter';

/**
 * The engine and this adapter together (#1296): the transport is the page's,
 * so where it is says nothing about an editor that does not play.
 */
describe('EditorEngine with createToneAdapter: the position at rest', () => {
  beforeEach(() => {
    transport.seconds = 0;
    transport.running = false;
  });

  it('an editor at rest does not read where another editor plays', () => {
    const playing = new EditorEngine({ adapter: createToneAdapter() });
    const resting = new EditorEngine({ adapter: createToneAdapter() });
    playing.play(0);
    transport.seconds = 4;
    expect(playing.getCurrentTime()).toBe(4);
    expect(resting.getCurrentTime()).toBe(0);
    // Its pause is one of the page's transport, so it holds the other editor
    // too (#805), but it takes no position from there.
    resting.pause();
    expect(transport.running).toBe(false);
    expect(resting.getState().currentTime).toBe(0);
  });

  it('a new engine on the adapter of the last one is at 0, and another editor plays on', () => {
    const playing = new EditorEngine({ adapter: createToneAdapter() });
    const adapter = createToneAdapter();
    const first = new EditorEngine({ adapter, arrangement: createArrangement() });
    playing.play(0);
    transport.seconds = 4;
    first.dispose({ keepAdapter: true });
    const next = new EditorEngine({ adapter, arrangement: createArrangement() });
    expect(next.getCurrentTime()).toBe(0);
    expect(transport).toEqual({ seconds: 4, running: true });
  });
});
