/**
 * How `<daw-track>` and `<daw-clip>` are linked to the arrangement the editor
 * plays (#848 PR 3): by id. An element is
 *
 * - pending: not in an editor, or registered and not entered yet. Its
 *   properties are its own declaration (the attributes, and any property set
 *   before entry, which is the value the track enters with);
 * - live: the arrangement holds its id. Properties read the arrangement, and
 *   setting one (or changing its attribute) is a request to it, one undo step;
 * - detached: the editor took it, and the arrangement no longer holds its id
 *   (a removal made on the arrangement, a refusal, or for a `<daw-clip>` an
 *   Undo back to a state its clip did not fit into: #994, D5).
 *   Properties read the declaration; a change does nothing, with a warning.
 *   The element carries the custom state `detached` (`:state(detached)`).
 *
 * Attributes are never written by the editor.
 */
import type {
  FadeType,
  MidiNoteData,
  PanLaw,
  TrackKind,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';

export type LinkState = 'pending' | 'live' | 'detached';

/** The `<daw-track>` properties read from the arrangement while live. */
export interface TrackLinkValues {
  volume: number;
  pan: number;
  muted: boolean;
  soloed: boolean;
  /** `'auto'` until the track's first decoded audio decides it (#684). */
  panLaw: PanLaw;
  name: string;
}

/** The `<daw-clip>` properties read from the arrangement while live. */
export interface ClipLinkValues {
  start: number;
  duration: number;
  offset: number;
  gain: number;
  name: string;
  fadeIn: number;
  fadeOut: number;
  // The declaration keeps `null` for "no type given"; the live values and
  // the element's getters read core's `DEFAULT_FADE_TYPE` then (#489).
  fadeInType: FadeType | null;
  fadeOutType: FadeType | null;
  midiNotes: readonly MidiNoteData[] | null;
  midiChannel: number | null;
  midiProgram: number | null;
}

/** What the elements ask the editor that holds them. */
export interface ElementLinkHost {
  _trackLinkState(trackId: TrackId): LinkState;
  _clipLinkState(trackId: TrackId, clipId: ClipId): LinkState;
  /** The live values; null when the track is not live. */
  _trackValues(trackId: TrackId): TrackLinkValues | null;
  _clipValues(trackId: TrackId, clipId: ClipId): ClipLinkValues | null;
  _requestTrackChange(trackId: TrackId, partial: Partial<TrackLinkValues>): void;
  /**
   * `typesAsWritten`: a fade type is stored as asked also when the fade
   * already reads it (an attribute set, #489); otherwise asking for the
   * type a fade reads changes nothing.
   */
  _requestClipChange(
    trackId: TrackId,
    clipId: ClipId,
    partial: Partial<ClipLinkValues>,
    typesAsWritten?: boolean
  ): void;
  /** The track's position in the arrangement, -1 when it is not there. */
  _trackIndex(trackId: TrackId): number;
  /** The kind of a track the arrangement holds, null when it holds none. */
  _trackKind(trackId: TrackId): TrackKind | null;
  /** Why an element of this editor is detached, for the warning. */
  _detachedReason(): string;
  /** A track's `slot="controls"` content changed. */
  _controlsContentChanged(): void;
}

/** The editor an element belongs to, when it is in one that links elements. */
export function linkHostOf(el: Element): ElementLinkHost | null {
  const editor = el.closest('daw-editor') as unknown as Partial<ElementLinkHost> | null;
  return editor && typeof editor._trackLinkState === 'function'
    ? (editor as ElementLinkHost)
    : null;
}

/** An element that can show it is detached. */
export interface DetachableElement {
  _setDetached(detached: boolean): void;
}

/**
 * A `<daw-clip>` element that is upgraded (it has its `clipId`). One that is
 * not defined yet is a plain element: it is read when it upgrades, from its
 * own `daw-clip-connected` event, never before (#981; read earlier, its
 * track's entry took it for a MIDI clip with no source).
 */
export function isUpgradedClip(el: Element): boolean {
  return typeof (el as Partial<{ clipId: unknown }>).clipId === 'string';
}

/**
 * Set or clear the `detached` state on every registered track element and
 * its upgraded clip elements.
 */
export function refreshLinkStates(
  host: ElementLinkHost,
  trackEls: Iterable<[string, Element & DetachableElement]>
): void {
  for (const [trackId, trackEl] of trackEls) {
    trackEl._setDetached(host._trackLinkState(trackId) === 'detached');
    for (const clipEl of trackEl.querySelectorAll('daw-clip')) {
      if (!isUpgradedClip(clipEl)) continue;
      const clip = clipEl as unknown as Element & DetachableElement & { clipId: ClipId };
      clip._setDetached(host._clipLinkState(trackId, clip.clipId) === 'detached');
    }
  }
}

/** The warning for a change on a detached element. */
export function detachedWarning(element: string, change: string, reason: string): string {
  return (
    '[dawcore] ' +
    element +
    ' is detached (' +
    reason +
    '): ' +
    change +
    ' changes nothing. Remove the element and insert it again to declare a new one.'
  );
}

/** Set a custom state on an element's internals; happy-dom and older browsers have none. */
export function setCustomState(
  internals: ElementInternals | null,
  name: string,
  on: boolean
): void {
  const states = internals?.states as unknown as Set<string> | undefined;
  if (!states) return;
  if (on) states.add(name);
  else states.delete(name);
}
