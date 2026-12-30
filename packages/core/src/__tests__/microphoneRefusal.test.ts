import { describe, expect, it } from 'vitest';
import { microphoneRefusal } from '../index';

const stream = (...states: MediaStreamTrackState[]) =>
  ({
    getAudioTracks: () => states.map((readyState) => ({ readyState })),
  }) as unknown as MediaStream;

describe('microphoneRefusal', () => {
  it('lets a stream with a live track record, before and during the start', () => {
    expect(microphoneRefusal(stream('live'))).toBeNull();
    expect(microphoneRefusal(stream('live'), true)).toBeNull();
  });

  it('does not refuse a stream whose track is not known', () => {
    expect(microphoneRefusal(stream())).toBeNull();
  });

  it('refuses a take without a stream', () => {
    for (const none of [null, undefined]) {
      expect(microphoneRefusal(none)?.message).toBe('No microphone stream available');
    }
  });

  it('refuses a stream whose track has ended, and says when it ended', () => {
    expect(microphoneRefusal(stream('ended'))?.message).toBe(
      'The microphone stream has ended (the device was disconnected or its permission revoked).'
    );
    expect(microphoneRefusal(stream('ended'), true)?.message).toBe(
      'The microphone changed or was disconnected while recording was starting. ' +
        'Start recording again.'
    );
  });
});
