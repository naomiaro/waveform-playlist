import { expect, vi } from 'vitest';

/**
 * The browser ends the microphone track: every `ended` listener on it runs,
 * in the order they were added (the stream's owner first, then the take).
 */
export function endedListener(stream: MediaStream): () => void {
  const track = stream.getAudioTracks()[0] as unknown as {
    readyState: MediaStreamTrackState;
    addEventListener: ReturnType<typeof vi.fn>;
  };
  const listeners = track.addEventListener.mock.calls
    .filter(([type]) => type === 'ended')
    .map(([, listener]) => listener as () => void);
  expect(listeners.length).toBeGreaterThan(0);
  return () => {
    // The browser ends the track before it fires the event.
    track.readyState = 'ended';
    listeners.forEach((listener) => listener());
  };
}
