import { audioElementOf, mayElementPlay } from './audioElementOf';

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
  return mayElementPlay(audioElementOf(page));
}
