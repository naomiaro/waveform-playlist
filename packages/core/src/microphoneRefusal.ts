/**
 * Why a take cannot record from `stream`, or `null` when it can: there is no
 * stream, or its track has ended, which delivers silence and fires no further
 * event. Both editors refuse a start with it, before the start and again when
 * it is about to capture (`isStarting`): a page that opens another microphone
 * meanwhile stops this one, and a stopped track fires no `ended`.
 */
export function microphoneRefusal(
  stream: MediaStream | null | undefined,
  isStarting = false
): Error | null {
  if (!stream) return new Error('No microphone stream available');
  if (stream.getAudioTracks()[0]?.readyState !== 'ended') return null;
  return new Error(
    isStarting
      ? 'The microphone changed or was disconnected while recording was starting. Start recording again.'
      : 'The microphone stream has ended (the device was disconnected or its permission revoked).'
  );
}
