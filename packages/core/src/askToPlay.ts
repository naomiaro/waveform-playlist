/**
 * Asks the browser whether it lets this audio element play now, with a `play()`
 * and a `pause()` in one task. Rejects with the browser's own error when it
 * refuses (`NotAllowedError`: the autoplay policy, mostly a play without a
 * click). Resolves when it does not, also when the play ends for another
 * reason, such as audio that cannot be loaded.
 *
 * It is for a start that waits for an audio context: without a click its
 * `resume()` stays pending and says nothing. An element connected to a context
 * that does not run is not heard; of any other a moment can be (Chromium).
 *
 * Asked with the sound on, and put back before this returns: Firefox and WebKit
 * let an element that is muted or at volume 0 play, which says nothing of the
 * audio context.
 *
 * Give it a paused element; it is paused afterwards. The element sends `play`
 * and `pause` when the browser allows it, and `volumechange` when its sound was
 * off. One that stands at its end is moved to its start, as by any `play()`.
 */
export async function askToPlay(
  element: Pick<HTMLMediaElement, 'muted' | 'volume' | 'play' | 'pause'>
): Promise<void> {
  const { muted, volume } = element;
  try {
    let asked: Promise<void>;
    try {
      if (muted) element.muted = false;
      if (volume === 0) element.volume = 1;
      asked = element.play();
    } finally {
      element.pause();
      if (muted) element.muted = true;
      if (volume === 0) element.volume = 0;
    }
    await asked;
  } catch (err) {
    // By name: the error of an element from another frame is no Error of this one.
    if ((err as { name?: unknown } | null | undefined)?.name === 'NotAllowedError') throw err;
  }
}
