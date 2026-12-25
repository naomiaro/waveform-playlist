/**
 * The internal channel between `<daw-editor>` and the eight elements linked
 * to a track (`<daw-mute-button>`, `<daw-solo-button>`,
 * `<daw-volume-slider>`, `<daw-pan-slider>`, `<daw-track-name>`,
 * `<daw-remove-track-button>`, `<daw-move-track-button>`,
 * `<daw-track-grip>`, and the strip that is made of them). The editor
 * notifies from the owners (every arrangement delivery, an arrangement
 * swap, a waiting track's declaration, a new strings object, the reorder
 * flag), not from its own render, so a detached editor (no engine, no
 * render on a change) still reaches its elements. Not public: the editor
 * adds no change event. The editor is the only implementer.
 */
import type { TrackId } from '@waveform-playlist/core';
import type { TrackMixerValues } from '@waveform-playlist/engine';
import type { TrackConfig, UpdateTrackOptions } from '../types';
import type { ResolvedTrackControlStrings } from '../elements/track-control-strings';

/** What a control draws for its track. */
export interface TrackControlState {
  /** The mix as the track plays it (muted while a take records onto it). */
  mix: TrackMixerValues;
  name: string;
  /** A take records onto the track (Mute is disabled). */
  recording: boolean;
  /** `removeTrack()` would not throw: no take is on the track, from its start until it is saved. */
  mayRemove: boolean;
}

export interface TrackControlHost {
  /** null: the editor neither holds nor waits for the track (removed, detached, unknown). */
  _trackControlState(trackId: TrackId): TrackControlState | null;
  /** The app's strings resolved over English. */
  _trackControlStrings(): ResolvedTrackControlStrings;
  /** Called on every source of a change a control draws; returns the unsubscribe. */
  _subscribeTrackControls(listener: () => void): () => void;
  updateTrack(trackId: TrackId, partial: Partial<TrackConfig>, options?: UpdateTrackOptions): void;
  /** `<daw-editor track-reordering>`: the grip and the move buttons are enabled. */
  readonly trackReordering: boolean;
  /** `<daw-editor touch-optimized>`: a finger holds before it drags the grip. */
  readonly touchOptimized: boolean;
  /** The editor is in the page: the grip is enabled only then (a drag needs the drawn rows). */
  readonly isConnected: boolean;
  /**
   * The track's position in the arrangement played and that arrangement's
   * length; `index` is -1 for a track not in it (a waiting track).
   */
  _trackPosition(trackId: TrackId): { index: number; count: number };
  removeTrack(trackId: TrackId): void;
  reorderTrack(trackId: TrackId, toIndex: number): void;
  /**
   * Take a grip's pointerdown, which may become the reorder drag of `trackId`; nothing
   * when the editor is not connected or reordering is off.
   */
  _beginTrackReorder(trackId: TrackId, e: PointerEvent, gripEl: HTMLElement): void;
  /** Cancel the reorder drag in progress when `gripEl` started it (a grip that leaves mid-drag). */
  _cancelTrackReorderFrom(gripEl: HTMLElement): void;
}

/**
 * The host when `el` is a defined `<daw-editor>`; `'undefined-yet'` when it
 * is a `<daw-editor>` not yet upgraded (no conclusion: it may be defined
 * later); null otherwise.
 */
export function trackControlHostOf(el: Element | null): TrackControlHost | 'undefined-yet' | null {
  if (!el || el.localName !== 'daw-editor') return null;
  const candidate = el as unknown as Partial<TrackControlHost>;
  if (typeof candidate._subscribeTrackControls === 'function')
    return el as unknown as TrackControlHost;
  // Defined but not upgraded (an element outside the document): nothing to wait for.
  return customElements.get('daw-editor') ? null : 'undefined-yet';
}
