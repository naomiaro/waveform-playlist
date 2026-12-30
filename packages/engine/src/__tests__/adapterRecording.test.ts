/**
 * The engine tells its adapter that a take runs (`PlayoutAdapter.setRecording`):
 * the native transport counts in for one, with no call by the app.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { createArrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { fakeTake } from './helpers/fakeTake';
import { recordingAdapter } from './helpers/recordingAdapter';

function setup() {
  const arrangement = createArrangement({
    tracks: [{ ...createTrack({ name: 'A', clips: [] }), id: 'A' }],
  });
  const calls: string[] = [];
  const adapter = {
    ...recordingAdapter(),
    setRecording: vi.fn((recording: boolean) => void calls.push(`recording ${recording}`)),
    play: vi.fn(() => void calls.push('play')),
    dispose: vi.fn(() => void calls.push('dispose')),
  };
  return { arrangement, adapter, calls };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PlayoutAdapter.setRecording', () => {
  it('is told before the play of a take, once, and again when the take has ended', () => {
    const { arrangement, adapter, calls } = setup();
    const engine = new EditorEngine({ arrangement, adapter });
    const { take, publish } = fakeTake('A', 'starting');
    const remove = arrangement.addTake(take);
    publish('recording');
    engine.play();
    expect(calls).toEqual(['recording true', 'play']);
    publish('stopping');
    remove();
    expect(calls).toEqual(['recording true', 'play', 'recording false']);
  });

  it('a start that is refused or cancelled: the next play has no take', () => {
    const { arrangement, adapter, calls } = setup();
    const engine = new EditorEngine({ arrangement, adapter });
    const { take, publish } = fakeTake('A', 'starting');
    const remove = arrangement.addTake(take);
    publish('stopping');
    remove();
    engine.play();
    expect(calls).toEqual(['recording true', 'recording false', 'play']);
  });

  it('two takes: until the last has ended', () => {
    const { arrangement, adapter, calls } = setup();
    new EditorEngine({ arrangement, adapter });
    const [first, second] = [fakeTake('A'), fakeTake('A')];
    arrangement.addTake(first.take);
    arrangement.addTake(second.take);
    first.publish('stopping');
    expect(calls).toEqual(['recording true']);
    second.publish('stopping');
    expect(calls).toEqual(['recording true', 'recording false']);
  });

  it('without a take it is never called: what the page set itself stays', () => {
    const { arrangement, adapter } = setup();
    const engine = new EditorEngine({ arrangement, adapter });
    engine.play();
    engine.stop();
    arrangement.setTrackVolume('A', 0.5);
    engine.dispose();
    expect(adapter.setRecording).not.toHaveBeenCalled();
  });

  it('an engine built while a take runs tells its adapter before it plays', () => {
    const { arrangement, adapter, calls } = setup();
    arrangement.addTake(fakeTake('A').take);
    const engine = new EditorEngine({ arrangement, adapter });
    engine.play();
    expect(calls).toEqual(['recording true', 'play']);
  });

  it('dispose during a take: an adapter that is kept is told, before it is let go', () => {
    const { arrangement, adapter, calls } = setup();
    const engine = new EditorEngine({ arrangement, adapter });
    const { take, publish } = fakeTake('A');
    arrangement.addTake(take);
    engine.dispose({ keepAdapter: true });
    expect(calls).toEqual(['recording true', 'recording false']);
    publish('stopping');
    expect(calls).toHaveLength(2);
  });

  it('dispose during a take: told before the adapter is disposed', () => {
    const { arrangement, adapter, calls } = setup();
    const engine = new EditorEngine({ arrangement, adapter });
    arrangement.addTake(fakeTake('A').take);
    engine.dispose();
    expect(calls).toEqual(['recording true', 'recording false', 'dispose']);
  });

  it('an adapter that throws on it does not fail the capture, and is asked again by play()', () => {
    const { arrangement, adapter, calls } = setup();
    const engine = new EditorEngine({ arrangement, adapter });
    const failed = vi.fn();
    engine.on('adaptererror', failed);
    adapter.setRecording.mockImplementationOnce(() => {
      throw new Error('no');
    });
    arrangement.addTake(fakeTake('A').take);
    expect(failed).toHaveBeenCalledTimes(1);
    engine.play();
    expect(calls).toEqual(['recording true', 'play']);
  });

  it('an adapter without it plays a take', () => {
    const { arrangement, adapter } = setup();
    const { setRecording: _, ...plain } = adapter;
    const engine = new EditorEngine({ arrangement, adapter: plain });
    arrangement.addTake(fakeTake('A').take);
    engine.play();
    expect(plain.play).toHaveBeenCalledTimes(1);
    engine.dispose();
  });
});
