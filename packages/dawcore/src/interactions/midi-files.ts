/**
 * The `<daw-midi-file>` elements of one editor: what each has loaded, and which
 * tracks came from it. The one owner of a file's state: before it is parsed there
 * is no track that could hold it. The element reads it here.
 *
 * Files load side by side and enter in document order, so which one gives the
 * song its tempos does not depend on the network. A parsed file waits here, not
 * in the editor's entry queue: it enters in one go, once the editor has an engine
 * and plays its own arrangement.
 */
import { sourceLabel, type TrackId } from '@waveform-playlist/core';
import type { DawMidiFileElement } from '../elements/daw-midi-file';
import type { DawMidiFileErrorDetail } from '../events';
import { enterMidi, parseMidi } from './midi-loader';
import type { MidiLoaderHost, MidiLoadResult, ParsedMidi } from './midi-loader';

export const MIDI_FILE_TAG = 'daw-midi-file';

/** What the element declares, as it was when its load began. */
type Declared = Pick<DawMidiFileElement, 'src' | 'start' | 'musicalTime'>;

type FileState =
  /** Nothing asked for yet: no `src`, or an arrangement handed in is played. */
  | { readonly kind: 'waiting' }
  | { readonly kind: 'loading'; readonly declared: Declared; readonly ends: AbortController }
  | {
      readonly kind: 'parsed';
      readonly declared: Declared;
      readonly ends: AbortController;
      readonly midi: ParsedMidi;
    }
  | {
      readonly kind: 'entering' | 'loaded';
      readonly declared: Declared;
      readonly ends: AbortController;
      readonly trackIds: readonly TrackId[];
    }
  | { readonly kind: 'failed'; readonly declared: Declared };

const WAITING: FileState = { kind: 'waiting' };
const NO_TRACKS: readonly TrackId[] = [];

/** What the files need from `<daw-editor>`. */
export interface MidiFilesHost {
  /** The files declared in the editor's own light DOM, in document order. */
  elements(): readonly DawMidiFileElement[];
  /** The page declares a `<daw-track>`: the song has a track, also before that one has entered. */
  hasTrackElement(): boolean;
  /** The arrangement of the page's elements is the one played. */
  playsOwn(): boolean;
  /** Tracks can enter it now. */
  canEnter(): boolean;
  /** Enter every queued track at once. */
  flush(): void;
  /** What waits has changed: the first ready is held, or let go. */
  waitingChanged(): void;
  /** Take a file's tracks out for good, out of the undo states too. */
  takeOut(trackIds: readonly TrackId[]): void;
  readonly loader: MidiLoaderHost;
}

export class MidiFiles {
  private _states = new Map<DawMidiFileElement, FileState>();
  private _isScheduled = false;

  constructor(private readonly _host: MidiFilesHost) {}

  /** An element is here, or is back from a move. */
  register(el: DawMidiFileElement): void {
    if (!this._states.has(el)) this._states.set(el, WAITING);
    this.advance();
  }

  has(el: Element): el is DawMidiFileElement {
    return this._states.has(el as DawMidiFileElement);
  }

  /** The elements registered now. */
  registered(): readonly DawMidiFileElement[] {
    return [...this._states.keys()];
  }

  /** An element left the editor: its load ends, and its tracks go. */
  remove(el: DawMidiFileElement): void {
    const state = this._states.get(el);
    if (!state) return;
    this._states.delete(el);
    if ('ends' in state) state.ends.abort();
    if ('trackIds' in state) this._host.takeOut(state.trackIds);
    this.advance();
  }

  /** The tracks that came from a file, from their entry on. One the user removed stays listed: an Undo brings it back. */
  tracksOf(el: DawMidiFileElement): readonly TrackId[] {
    const state = this._states.get(el);
    return state && 'trackIds' in state ? state.trackIds : NO_TRACKS;
  }

  /** What `el.trackIds` reads: the same, once the whole file is in. */
  loadedTracksOf(el: DawMidiFileElement): readonly TrackId[] {
    return this._states.get(el)?.kind === 'loaded' ? this.tracksOf(el) : NO_TRACKS;
  }

  /** Whether a file declared the track. */
  declares(trackId: TrackId): boolean {
    return this.registered().some((el) => this.tracksOf(el).includes(trackId));
  }

  /** How many files are on their way into the editor's own arrangement. */
  get pendingCount(): number {
    return this._host.elements().filter((el) => this._isOnItsWay(el)).length;
  }

  /**
   * The state of what the element declares now. Until a file is in, one that has
   * another `src`, `start` or `musical-time` than was loaded is to be loaded anew;
   * `changed()` hears of that a microtask late.
   */
  private _stateOf(el: DawMidiFileElement): FileState {
    const state = this._states.get(el) ?? WAITING;
    if (state.kind === 'waiting' || state.kind === 'entering' || state.kind === 'loaded') {
      return state;
    }
    return isSame(state.declared, el) ? state : WAITING;
  }

  /** One that has not announced itself yet counts too. */
  private _isOnItsWay(el: DawMidiFileElement): boolean {
    const { kind } = this._stateOf(el);
    // A `src` that was removed, or that a page set to null or undefined, is none.
    return kind === 'waiting' ? Boolean(el.src) : kind !== 'loaded' && kind !== 'failed';
  }

  /** An attribute changed. Until the file is in, it is loaded again as declared now. */
  changed(el: DawMidiFileElement): void {
    const state = this._states.get(el);
    if (!state) return;
    if (state.kind === 'waiting') {
      this.advance();
      return;
    }
    if (isSame(state.declared, el)) return;
    if (state.kind === 'loaded' || state.kind === 'entering') {
      console.warn(
        `[dawcore] <${MIDI_FILE_TAG}>: "${sourceLabel(state.declared.src)}" has loaded, so a change of src, ` +
          'start or musical-time changes nothing. Remove the element and add a new one to load another file.'
      );
      return;
    }
    this._reset(el, state);
  }

  /** Load a file that failed again. */
  retry(el: DawMidiFileElement): void {
    const state = this._states.get(el);
    if (state?.kind === 'failed') this._reset(el, state);
  }

  private _reset(el: DawMidiFileElement, state: FileState): void {
    if ('ends' in state) state.ends.abort();
    this._states.set(el, WAITING);
    this.advance();
  }

  /** Start what can load and enter what can enter, once this task's changes are done. */
  advance(): void {
    this._host.waitingChanged();
    if (this._isScheduled) return;
    this._isScheduled = true;
    queueMicrotask(() => {
      this._isScheduled = false;
      this._advance();
    });
  }

  private _advance(): void {
    // The elements declare the editor's own arrangement: they wait for it.
    if (!this._host.playsOwn()) return;
    const elements = this._host.elements();
    for (const el of elements) {
      const state = this._states.get(el);
      if (!state || this._stateOf(el).kind !== 'waiting') continue;
      if ('ends' in state) state.ends.abort();
      this._states.set(el, WAITING);
      if (el.src) void this._load(el);
    }
    const next = elements.find((el) => this._isOnItsWay(el));
    const state = next && this._states.get(next);
    if (next && state?.kind === 'parsed' && this._host.canEnter()) {
      void this._enter(next, state.declared, state.midi, state.ends);
    }
  }

  private async _load(el: DawMidiFileElement): Promise<void> {
    const declared: Declared = { src: el.src, start: el.start, musicalTime: el.musicalTime };
    const ends = new AbortController();
    this._states.set(el, { kind: 'loading', declared, ends });
    try {
      const midi = await parseMidi(`<${MIDI_FILE_TAG}>`, declared.src, {
        start: declared.start,
        signal: ends.signal,
      });
      if (ends.signal.aborted) return;
      this._states.set(el, { kind: 'parsed', declared, ends, midi });
      this.advance();
    } catch (error) {
      if (!ends.signal.aborted) this._fail(el, declared, error);
    }
  }

  private async _enter(
    el: DawMidiFileElement,
    declared: Declared,
    midi: ParsedMidi,
    ends: AbortController
  ): Promise<void> {
    const setTracks = (kind: 'entering' | 'loaded', trackIds: readonly TrackId[]) =>
      this._states.set(el, { kind, declared, ends, trackIds });
    setTracks('entering', NO_TRACKS);
    const swapped = this._host.loader._operationSignal();
    let result: MidiLoadResult;
    try {
      const entered = enterMidi(this._host.loader, midi, {
        caller: `<${MIDI_FILE_TAG}>`,
        undoable: false,
        musicalTime: el._givenMusicalTime,
        isPartOfSong: this._host.hasTrackElement(),
        signal: ends.signal,
        // Known before the first of them enters: its place is worked out from them.
        onEntry: (trackIds) => setTracks('entering', trackIds),
      });
      // In this task, after what the page has queued: no swap or disconnect finds half a file.
      this._host.flush();
      result = await entered;
    } catch (error) {
      if (ends.signal.aborted) return;
      // An arrangement was handed in during the entry: the file waits, as any does then.
      if (swapped.aborted) this._reset(el, WAITING);
      else this._fail(el, declared, error);
      return;
    }
    if (ends.signal.aborted) return;
    setTracks('loaded', result.trackIds);
    el.dispatchEvent(
      new CustomEvent<MidiLoadResult>('daw-midi-file-ready', {
        bubbles: true,
        composed: true,
        detail: result,
      })
    );
    this.advance();
  }

  private _fail(el: DawMidiFileElement, declared: Declared, error: unknown): void {
    if (!this._host.elements().includes(el)) {
      // It has left an editor that is out of the page, which hears of it at its reconnect.
      this.remove(el);
      return;
    }
    this._states.set(el, { kind: 'failed', declared });
    console.warn(
      `[dawcore] <${MIDI_FILE_TAG}> "${sourceLabel(declared.src)}" failed to load: ${String(error)}`
    );
    // Before the next file is let in: a handler can give this one another `src`, or retry().
    el.dispatchEvent(
      new CustomEvent<DawMidiFileErrorDetail>('daw-midi-file-error', {
        bubbles: true,
        composed: true,
        detail: { error },
      })
    );
    this.advance();
  }
}

const isSame = (a: Declared, b: Declared): boolean =>
  a.src === b.src && a.start === b.start && a.musicalTime === b.musicalTime;

/** The `<daw-midi-file>` elements of `node`, itself included. */
export function midiFilesIn(node: Element): Element[] {
  const inside = [...node.querySelectorAll(MIDI_FILE_TAG)];
  return node.localName === MIDI_FILE_TAG ? [node, ...inside] : inside;
}
