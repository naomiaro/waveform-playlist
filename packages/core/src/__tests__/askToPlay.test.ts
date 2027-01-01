import { expect, it, vi } from 'vitest';
import { askToPlay } from '../askToPlay';

const refusal = () => new DOMException('no gesture', 'NotAllowedError');

/** What is done to the element, in order; `play()` answers with `answer`. */
function elementOf(answer: () => unknown, sound: { muted?: boolean; volume?: number } = {}) {
  const done: string[] = [];
  let { muted = false, volume = 1 } = sound;
  return {
    done,
    get muted() {
      return muted;
    },
    set muted(value) {
      muted = value;
      done.push(`muted=${value}`);
    },
    get volume() {
      return volume;
    },
    set volume(value) {
      volume = value;
      done.push(`volume=${value}`);
    },
    play() {
      done.push('play');
      return answer() as Promise<void>;
    },
    pause() {
      done.push('pause');
    },
  };
}

it("rejects with the browser's own error when the play is refused", async () => {
  const error = refusal();
  await expect(askToPlay(elementOf(() => Promise.reject(error)))).rejects.toBe(error);
});

it('takes the refusal of an element from another frame, which is no Error of this one', async () => {
  const error = { name: 'NotAllowedError' };
  await expect(askToPlay(elementOf(() => Promise.reject(error)))).rejects.toBe(error);
});

it('takes a refusal that is thrown', async () => {
  const error = refusal();
  const element = elementOf(() => {
    throw error;
  });
  await expect(askToPlay(element)).rejects.toBe(error);
});

it.each([
  ['the browser allows it', () => Promise.resolve()],
  ['the pause ended it', () => Promise.reject(new DOMException('', 'AbortError'))],
  ['nothing can be played', () => Promise.reject(new DOMException('', 'NotSupportedError'))],
  ['play() returns no promise', () => undefined],
  ['play() rejects with nothing', () => Promise.reject(undefined)],
  [
    'play() throws for another reason',
    () => {
      throw new TypeError('not a refusal');
    },
  ],
])('resolves when %s', async (_name, answer) => {
  await expect(askToPlay(elementOf(answer))).resolves.toBeUndefined();
});

it('waits for the answer', async () => {
  let allow = () => {};
  const settled = vi.fn();
  void askToPlay(elementOf(() => new Promise<void>((resolve) => (allow = resolve)))).then(settled);
  await Promise.resolve();
  await Promise.resolve();
  expect(settled).not.toHaveBeenCalled();
  allow();
  await vi.waitFor(() => expect(settled).toHaveBeenCalled());
});

it('plays and pauses before it returns, and leaves the sound alone when it is on', () => {
  const element = elementOf(() => Promise.resolve(), { volume: 0.4 });
  void askToPlay(element);
  expect(element.done).toEqual(['play', 'pause']);
});

const allowed = () => Promise.resolve();
const refused = () => Promise.reject(refusal());
const thrown = () => {
  throw refusal();
};

it.each([
  ['allowed', allowed],
  ['refused', refused],
  ['thrown', thrown],
])('asks with the sound on, and puts it back once paused (%s)', (_name, answer) => {
  const muted = elementOf(answer, { muted: true, volume: 0.4 });
  askToPlay(muted).catch(() => {});
  expect(muted.done).toEqual(['muted=false', 'play', 'pause', 'muted=true']);

  const silent = elementOf(answer, { volume: 0 });
  askToPlay(silent).catch(() => {});
  expect(silent.done).toEqual(['volume=1', 'play', 'pause', 'volume=0']);
});
