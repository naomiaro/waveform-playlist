import { audioElementOf, mayElementPlay } from './audioElementOf';
import { isNewElementAllowed } from './isNewElementAllowed';
import { needsResume } from './needsResume';

type StartableContext = Pick<BaseAudioContext, 'state' | 'currentTime'>;

/**
 * The browser's own context: Tone.js's default `rawContext` is a wrapper
 * (standardized-audio-context) around it, and keeps it in a private field. Tone.js's
 * context itself (`Tone.getContext()`) has no such field and is not unwrapped.
 * Firefox answers for no other object, and its `state` can be ahead of the
 * wrapper's. playout's `toneInternals.test.ts` fails when an update no longer has
 * the field.
 */
function browserContextOf(context: StartableContext): StartableContext {
  return (
    (context as { _nativeAudioContext?: StartableContext | null })._nativeAudioContext ?? context
  );
}

/** Firefox's own answer for this context; `null` where there is none. */
function policyOf(context: StartableContext): 'allowed' | 'disallowed' | null {
  try {
    const asked = navigator as { getAutoplayPolicy?: (context: StartableContext) => unknown };
    // The context itself, not the text 'audiocontext': with the setting
    // `media.autoplay.blocking_policy` at 1 or 2 every context starts, and the
    // answer for the text is 'disallowed'.
    const policy = asked.getAutoplayPolicy?.(context);
    // Another answer ('allowed-muted' is one for media elements) says nothing of a context.
    return policy === 'allowed' || policy === 'disallowed' ? policy : null;
  } catch {
    // It takes the browser's own live contexts only: no wrapper that
    // `browserContextOf` does not know, no offline one. Or there is no `navigator`.
    return null;
  }
}

/** One of the browser's contexts that is no `AudioContext` of this page: a popup's, or an offline one. */
function isNotOfThisPage(context: StartableContext): boolean {
  const kind = Object.prototype.toString.call(context);
  // An object that is none of the browser's: this page's code made it.
  if (kind !== '[object AudioContext]' && kind !== '[object OfflineAudioContext]') return false;
  return typeof AudioContext === 'undefined' || !(context instanceof AudioContext);
}

/**
 * Whether an element that plays a stream may play. In WebKit it may, as a context
 * may, while the page captures the microphone, and an empty element may not.
 */
function isStreamAllowed(page: Document): boolean {
  try {
    const element = audioElementOf(page);
    element.srcObject = new MediaStream();
    const isAllowed = mayElementPlay(element);
    // Or it waits for data for ever, and in Chromium the page's `load` event for it.
    element.srcObject = null;
    return isAllowed;
  } catch {
    // No `MediaStream`, or none that can be made empty: the other answer stands.
    return false;
  }
}

function mayStart(context: StartableContext): boolean {
  if (!needsResume(context)) return true;
  // First, also for one that has run: Firefox does not start it again when it ran
  // by an open microphone that is closed since.
  const policy = policyOf(context);
  if (policy !== null) return policy === 'allowed';
  // Elsewhere one that has run may always run again. Only the context knows that:
  // in WebKit, 5 seconds after the click that started it, a new element is refused.
  if (context.currentTime > 0) return true;
  // A click counts for the page it was made in, and this page's element says
  // nothing of another's. An offline context needs no click.
  if (isNotOfThisPage(context)) return true;
  if (typeof document === 'undefined') return true;
  return isNewElementAllowed(document) || isStreamAllowed(document);
}

/**
 * Asks the browser whether it lets this audio context start now, and throws an
 * error named `NotAllowedError` when it does not: mostly a play without a
 * click. Without it nobody is told: the browser leaves the context's `resume()`
 * pending, and it never resolves or rejects.
 *
 * Call it right before `resume()`, in the task of the click, with nothing
 * awaited before it. In the `init()` of a playout adapter of your own:
 *
 * ```ts
 * async init() {
 *   askToStart(this.audioContext);
 *   await this.audioContext.resume();
 * }
 * ```
 *
 * It returns when the context may start, runs already, is closed, or cannot be
 * asked about (one of another window, the browser's own offline context, no
 * document; Firefox is asked about one of another window too). It takes the
 * browser's own context or Tone.js's `rawContext` (`Tone.getContext().rawContext`),
 * not `Tone.getContext()` itself; of another library's wrapper give it the context
 * inside. It changes nothing on it.
 *
 * A context may start without a click while the page captures the microphone,
 * and it returns then. In WebKit it also returns for some that may not start,
 * and those wait as they would without it: a play by Escape, one in a frame
 * from another site by a message at the moment of a click outside, and, more
 * than about 5 seconds after the last click, one while another element or
 * context of the page sounds.
 *
 * Refused although it could start, in WebKit, and in Chromium started with
 * `--autoplay-policy=user-gesture-required`: a context that a click resumed and
 * that was suspended before it had processed any audio (`currentTime` is still
 * 0), started again without a click more than about 5 seconds later. Let it run
 * for a moment before you suspend it.
 */
export function askToStart(context: StartableContext): void {
  if (mayStart(browserContextOf(context))) return;
  const error = new Error(
    '[waveform-playlist] The browser does not let audio start now: usually it needs a click or a key press first'
  );
  error.name = 'NotAllowedError';
  throw error;
}
