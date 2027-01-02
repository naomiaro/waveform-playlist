/**
 * A new audio element of this page, in no document. By its namespace:
 * `createElement` of an SVG or XML page makes no audio element.
 */
export function audioElementOf(page: Document): HTMLAudioElement {
  return page.createElementNS('http://www.w3.org/1999/xhtml', 'audio') as HTMLAudioElement;
}

/** Whether the browser lets this element, made for the question, play now. It is paused afterwards. */
export function mayElementPlay(element: HTMLAudioElement): boolean {
  const started = element.play() as Promise<void> | undefined;
  // No promise: a document that plays nothing (jsdom) has no rule about it either.
  if (!started) return true;
  started.catch(() => {});
  // A `play()` that is refused leaves it paused.
  const isAllowed = !element.paused;
  element.pause();
  return isAllowed;
}
