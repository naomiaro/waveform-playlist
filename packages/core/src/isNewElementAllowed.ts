/**
 * Whether the browser lets a new audio element of this page play now, with its
 * sound on. Nobody hears the element or its events, and it is let go of.
 *
 * It says what the browser allows the page. In WebKit a click is a few seconds
 * old at most, and an element or an audio context that a click has started
 * before may start again later, when a new element may not: ask `askToPlay` or
 * `askToStart` about one that exists.
 *
 * The page is the one the sound belongs to: a click in a popup counts for the
 * popup, not for the page that opened it.
 */
export function isNewElementAllowed(page: Document): boolean {
  // By its namespace: `createElement` of an SVG or XML page makes no audio element.
  const element = page.createElementNS('http://www.w3.org/1999/xhtml', 'audio') as HTMLAudioElement;
  const started = element.play() as Promise<void> | undefined;
  // No promise: a document that plays nothing (jsdom) has no rule about it either.
  if (!started) return true;
  started.catch(() => {});
  // A `play()` that is refused leaves it paused.
  const isAllowed = !element.paused;
  element.pause();
  return isAllowed;
}
