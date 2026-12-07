/**
 * The default way an arrangement turns a clip's source into an `AudioBuffer`:
 * fetch and decode for a URL, `arrayBuffer()` and decode for a Blob or File.
 * The abort signal is checked before the work starts and after each await, so
 * a cancelled load never decodes or resolves.
 *
 * A fetch that stops arriving fails: no response, or no new bytes of the
 * body, for `stallTimeout` milliseconds (core's `fetchArrayBuffer`). A
 * download that keeps arriving is never cut off. Reading a Blob and decoding
 * are not timed.
 */

import {
  DEFAULT_STALL_TIMEOUT,
  assertTimeLimit,
  fetchArrayBuffer,
  sourceLabel,
  type ClipSource,
} from '@waveform-playlist/core';

export type LoadSource = (
  src: ClipSource,
  context: {
    signal: AbortSignal;
    audioContext: BaseAudioContext;
    /**
     * The arrangement's `sourceStallTimeout`, in milliseconds (`Infinity`: no
     * limit): how long a load may go without receiving data. The arrangement
     * does not enforce it. `defaultLoadSource` applies it to a fetch, and
     * takes 30 seconds when it is not given: a loader that calls
     * `defaultLoadSource` passes this whole argument on to keep the setting.
     */
    stallTimeout?: number;
  }
) => Promise<AudioBuffer>;

async function readBytes(
  src: ClipSource,
  signal: AbortSignal,
  stallTimeout: number
): Promise<ArrayBuffer> {
  if (typeof src === 'string') return fetchArrayBuffer(src, { signal, stallTimeout });
  const bytes = await src.arrayBuffer();
  signal.throwIfAborted();
  return bytes;
}

function isUsable(buffer: AudioBuffer | null | undefined): buffer is AudioBuffer {
  return (
    !!buffer && buffer.length > 0 && typeof buffer.sampleRate === 'number' && buffer.sampleRate > 0
  );
}

export const defaultLoadSource: LoadSource = async (
  src,
  { signal, audioContext, stallTimeout }
) => {
  const stallLimit = stallTimeout ?? DEFAULT_STALL_TIMEOUT;
  assertTimeLimit(stallLimit, 'stallTimeout');
  signal.throwIfAborted();
  const label = sourceLabel(src);
  const bytes = await readBytes(src, signal, stallLimit);
  let buffer: AudioBuffer;
  try {
    buffer = await audioContext.decodeAudioData(bytes);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error) throw error;
    throw new Error('Failed to decode audio: ' + label);
  }
  signal.throwIfAborted();
  if (!isUsable(buffer)) throw new Error('Decoded audio is empty: ' + label);
  return buffer;
};
