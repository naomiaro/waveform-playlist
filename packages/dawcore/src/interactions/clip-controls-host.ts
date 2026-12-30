/**
 * The internal channel between `<daw-editor>` and `<daw-clip-controls>`
 * (#1113). The editor owns the selected clip, the words and the edits; the
 * panel reads them when it draws and keeps no copy. Not public: the editor is
 * the only implementer.
 */
import type { ClipControlsText, ClipId } from '@waveform-playlist/core';
import type { ClipEditing, ClipFacts } from '@waveform-playlist/engine';

export interface ClipControlsHost {
  /** The selected clip; `null` with none. */
  _selectedClip(): ClipFacts | null;
  /** The page's words over the English ones. */
  _clipControlsText(): ClipControlsText;
  /** Called after every change of the two above; returns the unsubscribe. */
  _subscribeClipControls(listener: () => void): () => void;
  /** The edits, the same as the clip keys'. */
  readonly _clipEditing: Pick<ClipEditing, 'step' | 'setStart' | 'setDuration'>;
  /** Remove a clip as the user's edit. */
  _removeClipAsEdit(clipId: ClipId): void;
}

/**
 * The host when `el` is a defined `<daw-editor>`; `'undefined-yet'` when it is
 * one that is not upgraded yet; null for anything else.
 */
export function clipControlsHostOf(
  el: Element | null
): (ClipControlsHost & Element) | 'undefined-yet' | null {
  if (!el || el.localName !== 'daw-editor') return null;
  if (typeof (el as Partial<ClipControlsHost>)._subscribeClipControls === 'function') {
    return el as ClipControlsHost & Element;
  }
  // Defined but not upgraded (an element outside the document): nothing to wait for.
  return customElements.get('daw-editor') ? null : 'undefined-yet';
}
