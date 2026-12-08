/**
 * The base of the four mix controls (`<daw-mute-button>`,
 * `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>`): the
 * linking of `TrackLinkedElement`, plus the element's own word (its text
 * content, followed by a content observer), the spoken name built from the
 * word and the track's name, focus delegation, and the change it asks for
 * (`editor.updateTrack`). It keeps no copy of the mix.
 */
import { LitElement } from 'lit';
import { property } from 'lit/decorators.js';
import {
  DEFAULT_TRACK_CONTROL_TEXT,
  readableText,
  trackControlName,
} from '@waveform-playlist/core';
import type { TrackConfig } from '../types';
import type { TrackControlKey } from './track-control-strings';
import { TrackLinkedElement } from './track-linked-element';

/** The spoken name's English word, by control (`M` would be read as a letter). */
const ENGLISH_NAMES: Record<TrackControlKey, string> = {
  mute: DEFAULT_TRACK_CONTROL_TEXT.mute,
  solo: DEFAULT_TRACK_CONTROL_TEXT.solo,
  volume: DEFAULT_TRACK_CONTROL_TEXT.volume,
  pan: DEFAULT_TRACK_CONTROL_TEXT.pan,
};

const LABEL_OF = {
  mute: 'muteLabel',
  solo: 'soloLabel',
  volume: 'volumeLabel',
  pan: 'panLabel',
} as const;

export abstract class TrackControlElement extends TrackLinkedElement {
  /** A click on the word, the readout or padding focuses the control; `focus()` too. */
  static shadowRootOptions: ShadowRootInit = {
    ...LitElement.shadowRootOptions,
    delegatesFocus: true,
  };

  /** The spoken name, replacing the one built from the word and the track's name. */
  @property() label = '';

  private _contentObserver: MutationObserver | null = null;

  connectedCallback(): void {
    super.connectedCallback();
    this._contentObserver = new MutationObserver(() => this.requestUpdate());
    this._contentObserver.observe(this, { childList: true, characterData: true, subtree: true });
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._contentObserver?.disconnect();
    this._contentObserver = null;
  }

  /** Ask the editor for a change (one undo step per gesture). */
  protected _update(partial: Partial<TrackConfig>, gesture?: string): void {
    const host = this._linkedHost;
    const trackId = this._linkedTrackId;
    if (!host || trackId === null || !this._writable) return;
    host.updateTrack(trackId, partial, gesture === undefined ? undefined : { gesture });
  }

  /** The element's own word: its text content, trimmed ('' when only whitespace). */
  protected get _content(): string {
    return (this.textContent ?? '').trim();
  }

  /** Own trimmed content, else the strings' word (the app's, else English). */
  protected _visibleWord(key: TrackControlKey): string {
    return this._content || this._strings[key];
  }

  /**
   * The spoken name: `label` (when not blank); else `${content}, ${track}`; else the app's
   * label function; else `${app word}, ${track}` when the app gave the word;
   * else English (`Mute, Kick`). A track with an empty name is spoken as
   * `untitledTrack` (`Mute, Untitled`); with no track, the word alone.
   */
  protected _spokenName(key: TrackControlKey): string {
    const label = readableText(this.label);
    if (label) return label;
    const strings = this._strings;
    const trackName = this._trackName;
    const join = (word: string) => trackControlName(word, trackName);
    const content = this._content;
    if (content) return join(content);
    // No label function without a track: the word alone (step 5).
    const fromLabel = trackName ? strings[LABEL_OF[key]]?.(trackName) : undefined;
    if (fromLabel) return fromLabel;
    if (strings.supplied.has(key)) return join(strings[key]);
    return join(ENGLISH_NAMES[key]);
  }
}
