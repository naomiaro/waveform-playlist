import { beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * `read-channel` on the real worker module: a copy of one channel of the audio
 * registered under an id. The pool gives it to the worker of that channel.
 */
const post = vi.fn();
let handler: (e: { data: unknown }) => void;

const read = (clipId: string, channelIndex: number) => {
  post.mockClear();
  handler({ data: { type: 'read-channel', id: '1', clipId, channelIndex } });
  expect(post).toHaveBeenCalledOnce();
  return post.mock.calls[0];
};

beforeAll(async () => {
  (self as unknown as { postMessage: unknown }).postMessage = post;
  await import('../src/worker/spectrogram.worker');
  handler = self.onmessage as unknown as typeof handler;
});

describe('read-channel', () => {
  it('answers with a copy it gives away, and keeps its own', () => {
    const channelDataArrays = [new Float32Array([1, 2]), new Float32Array([3, 4])];
    const audio = { clipId: 'clip', channelDataArrays, sampleRate: 48000 };
    handler({ data: { type: 'register-audio-data', ...audio } });
    const [answer, transfer] = read('clip', 1);
    expect(answer).toEqual({
      id: '1',
      type: 'channel-audio',
      channelData: new Float32Array([3, 4]),
      sampleRate: 48000,
    });
    expect(transfer).toEqual([answer.channelData.buffer]);
    expect(answer.channelData.buffer).not.toBe(channelDataArrays[1].buffer);
    expect(read('clip', 1)[0].channelData).toEqual(new Float32Array([3, 4]));
  });

  it.each([
    ['an id with no audio', 'other', 0],
    ['a channel the audio does not have', 'clip', 2],
  ])('answers with an error for %s', (_, clipId, channelIndex) => {
    expect(read(clipId, channelIndex)[0]).toEqual({
      id: '1',
      type: 'error',
      error: `no audio registered for channel ${channelIndex} of "${clipId}"`,
    });
  });
});
