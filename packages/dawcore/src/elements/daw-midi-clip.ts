import { customElement, property } from 'lit/decorators.js';
import type { MidiNoteData } from '@waveform-playlist/core';
import type { MidiClipLinkValues } from '../interactions/element-links';
import { ATTRIBUTE_TEXT, requestedNumber } from '../utils/html-numbers';
import { MIDI_CLIP_NUMBERS } from '../utils/number-specs';
import { ClipElementBase, NO_CLIP_VALUES } from './clip-element';

/**
 * A MIDI clip of a `<daw-track kind="midi">`: it plays the notes of `midiNotes`,
 * or those of one track of the MIDI file at `src`.
 */
@customElement('daw-midi-clip')
export class DawMidiClipElement extends ClipElementBase<MidiClipLinkValues> {
  /**
   * A MIDI file to load the notes from (with the `@dawcore/midi` package). Read,
   * as `midiTrack` is, when the clip enters: a later change loads nothing.
   */
  @property() src = '';

  /**
   * Which track of `src`, from 0: the tracks that have notes, in the order
   * `editor.loadMidi()` adds them. Without it the clip plays the first, and a
   * warning lists them when the file has several. A value that is not a whole
   * number of 0 or more is ignored with a warning.
   */
  @property({ attribute: 'midi-track', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get midiTrack(): number | null {
    return this._midiTrack;
  }
  set midiTrack(given: number | string | null) {
    const value = requestedNumber(given, MIDI_CLIP_NUMBERS.midiTrack);
    if (value === undefined) return;
    const old = this._midiTrack;
    this._midiTrack = value;
    this.requestUpdate('midiTrack', old);
  }
  private _midiTrack: number | null = null;

  /**
   * MIDI notes — JS property only, not reflected (note arrays are too large for
   * attributes). They count before `src`. `null` while those of `src` load; set
   * then, they take the place of the file's.
   */
  @property({ attribute: false, noAccessor: true })
  get midiNotes(): readonly MidiNoteData[] | null {
    return this._linked('midiNotes');
  }
  set midiNotes(value: readonly MidiNoteData[] | null) {
    this._request('midiNotes', value ?? null);
  }

  /** MIDI channel (0-indexed). Channel 9 = GM percussion. A value that is not
   *  a whole number from 0 to 15 ("3.5" and "3x" too) is ignored with a
   *  warning. */
  @property({ attribute: 'midi-channel', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get midiChannel(): number | null {
    return this._linked('midiChannel');
  }
  set midiChannel(given: number | string | null) {
    const value = requestedNumber(given, MIDI_CLIP_NUMBERS.midiChannel);
    if (value !== undefined) this._request('midiChannel', value);
  }

  /** MIDI program (GM instrument 0-127). Used by SoundFontToneTrack. Read
   *  as `midiChannel` is, from 0 to 127. */
  @property({ attribute: 'midi-program', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get midiProgram(): number | null {
    return this._linked('midiProgram');
  }
  set midiProgram(given: number | string | null) {
    const value = requestedNumber(given, MIDI_CLIP_NUMBERS.midiProgram);
    if (value !== undefined) this._request('midiProgram', value);
  }

  protected readonly _times = MIDI_CLIP_NUMBERS;
  protected _declared: MidiClipLinkValues = {
    ...NO_CLIP_VALUES,
    midiNotes: null,
    midiChannel: null,
    midiProgram: null,
  };

  protected _announcedProperties(): readonly string[] {
    return ['src', 'midiTrack', ...super._announcedProperties()];
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-midi-clip': DawMidiClipElement;
  }
}
