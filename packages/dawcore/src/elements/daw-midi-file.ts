import { shownValue, type TrackId } from '@waveform-playlist/core';
import type { MidiLoadOptions } from '@dawcore/midi';
import { LitElement, css, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { ATTRIBUTE_TEXT, requestedNumber } from '../utils/html-numbers';
import { hostEditorOf } from '../utils/host-editor';
import { MIDI_FILE_NUMBERS } from '../utils/number-specs';

type MusicalTimeChoice = NonNullable<MidiLoadOptions['musicalTime']>;
const CHOICES: readonly MusicalTimeChoice[] = ['ifUnset', 'replace', 'region', 'keep'];

/** What the element asks its `<daw-editor>`. */
interface MidiFileHost {
  _midiFileChanged(el: DawMidiFileElement): void;
  _midiFileTracks(el: DawMidiFileElement): readonly TrackId[];
  _retryMidiFile(el: DawMidiFileElement): void;
}

/**
 * A whole MIDI file in a `<daw-editor>`: one track for each track of the file that
 * has notes, among the `<daw-track>` elements where this one is. What
 * `editor.loadMidi()` does, declared; it needs the `@dawcore/midi` package too.
 * Taking the element out takes its tracks out, and moving it moves them.
 *
 * @fires daw-midi-file-ready - its tracks are in; `detail` is what `loadMidi()` resolves to
 * @fires daw-midi-file-error - it could not be loaded, and nothing of it is in the song
 */
@customElement('daw-midi-file')
export class DawMidiFileElement extends LitElement {
  static styles = css`
    :host {
      display: none;
    }
  `;

  /** The file. A change once it has loaded does nothing, with a warning: remove the element and add another. */
  @property() src = '';

  /** Where the file begins, in seconds. A value that is not a number of 0 or more is ignored with a warning. */
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get start(): number {
    return this._start;
  }
  set start(given: number | string | null) {
    const value = requestedNumber(given, MIDI_FILE_NUMBERS.start);
    if (value == null) return;
    const old = this._start;
    this._start = value;
    this.requestUpdate('start', old);
  }
  private _start = 0;

  /**
   * Whether the song takes the tempos and time signatures of the file: `'ifUnset'`
   * (a song with no tracks takes those it has not set), `'replace'`, `'region'` (only
   * where the file plays) or `'keep'`.
   * Another value is ignored with a warning. Left out, a console warning says so when
   * the file sets a tempo where a song with tracks has another.
   */
  @property({ attribute: 'musical-time', noAccessor: true })
  get musicalTime(): MusicalTimeChoice {
    return this._givenMusicalTime ?? 'ifUnset';
  }
  set musicalTime(given: MusicalTimeChoice | null) {
    if (given != null && !CHOICES.includes(given)) {
      console.warn(
        "[dawcore] <daw-midi-file>: musical-time must be 'ifUnset', 'replace', 'region' or 'keep', got " +
          `${shownValue(given)}; ignored`
      );
      return;
    }
    const old = this.musicalTime;
    this._givenMusicalTime = given ?? undefined;
    this.requestUpdate('musicalTime', old);
  }
  /** @internal `undefined` when the page says nothing: only then a song that keeps another tempo is warned about. */
  _givenMusicalTime: MusicalTimeChoice | undefined;

  /** The tracks it added, in the order of the file; empty until it has loaded. */
  get trackIds(): readonly TrackId[] {
    return this._host?._midiFileTracks(this) ?? [];
  }

  /** Load the file again after a failure. Does nothing otherwise. */
  retry(): void {
    this._host?._retryMidiFile(this);
  }

  private get _host(): MidiFileHost | null {
    return hostEditorOf<MidiFileHost>(this, '_retryMidiFile');
  }

  // A moveBefore() move announces the new place too.
  connectedMoveCallback(): void {
    this._announceConnected();
  }

  connectedCallback() {
    super.connectedCallback();
    this._announceConnected();
  }

  /** Tell the editor this element is here, a task later, as `<daw-track>` does. */
  private _announceConnected(): void {
    setTimeout(() => {
      this.dispatchEvent(
        new CustomEvent('daw-midi-file-connected', {
          bubbles: true,
          composed: true,
          detail: { element: this },
        })
      );
    }, 0);
  }

  updated() {
    this._host?._midiFileChanged(this);
  }

  render() {
    return nothing;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-midi-file': DawMidiFileElement;
  }
}
