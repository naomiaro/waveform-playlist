/**
 * The base of every element linked to one track: the four mix controls
 * (`<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`,
 * `<daw-pan-slider>`, through `TrackControlElement`) and the elements that
 * name, remove and move a track. Linking to a track, following it, and the
 * words it reads.
 *
 * - Linking: `for` names a `<daw-track>` by DOM id in the element's own tree
 *   (its editor is the track's `closest('daw-editor')`), or `trackId` +
 *   `editor` name a track with no element, or, with neither, the element is
 *   nested in a `<daw-track>` (through shadow roots, to the first one; an
 *   `editor` alone must be that track's editor). The link is re-resolved, never
 *   trusted: on connect and a move, a change of `for` / `trackId` /
 *   `editor`, for `for` a mutation of the tree (an element added or
 *   removed, an `id` changed), and the definition of `<daw-editor>` /
 *   `<daw-track>` when one was found not yet upgraded (no warning, no
 *   conclusion).
 * - Following: the editor's track-control channel (every arrangement
 *   delivery, a swap, a waiting track's declaration, new strings, the
 *   reorder flag), and the linked `<daw-track>`'s `daw-track-update` (a
 *   declaration change with or without an editor).
 * - The element keeps no copy of what it draws and writes no attribute of
 *   its own host: it reads the editor at render and asks the editor for a
 *   change.
 */
import { LitElement } from 'lit';
import { property } from 'lit/decorators.js';
import type { PropertyValues } from 'lit';
import { shownTrackName } from '@waveform-playlist/core';
import type { TrackId } from '@waveform-playlist/core';
import {
  trackControlHostOf,
  type TrackControlHost,
  type TrackControlState,
} from '../interactions/track-control-host';
import {
  DEFAULT_RESOLVED_TRACK_CONTROL_STRINGS,
  type ResolvedTrackControlStrings,
} from './track-control-strings';
import { setCustomState } from '../interactions/element-links';
import { warnOnce } from '../utils/transport-capability';

/** The parts of a `<daw-track>` a control reads (a type only: no import of the element). */
interface TrackElementLike extends HTMLElement {
  trackId: TrackId;
  name: string;
  volume: number;
  pan: number;
  muted: boolean;
  soloed: boolean;
  panLaw: TrackControlState['mix']['panLaw'];
}

/**
 * What the element is linked to, resolved from `for` or `trackId` + `editor`,
 * or the `<daw-track>` it is nested in.
 */
interface Link {
  trackId: TrackId;
  /** The editor's channel; null for a `<daw-track>` in no editor. */
  host: TrackControlHost | null;
  /** The `<daw-track>`, when there is one. */
  trackEl: TrackElementLike | null;
}

// --- One MutationObserver per tree, for the elements that link by `for` ---

interface RootWatch {
  observer: MutationObserver;
  elements: Set<TrackLinkedElement>;
}
const rootWatches = new WeakMap<Node, RootWatch>();

function watchRoot(root: Node, el: TrackLinkedElement): void {
  let watch = rootWatches.get(root);
  if (!watch) {
    const elements = new Set<TrackLinkedElement>();
    const observer = new MutationObserver((records) => {
      for (const element of [...elements]) element._relink(records);
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['id'],
      // A rename and a removal in one task: the records still show the rename.
      attributeOldValue: true,
    });
    watch = { observer, elements };
    rootWatches.set(root, watch);
  }
  watch.elements.add(el);
}

function unwatchRoot(root: Node, el: TrackLinkedElement): void {
  const watch = rootWatches.get(root);
  if (!watch) return;
  watch.elements.delete(el);
  if (watch.elements.size > 0) return;
  watch.observer.disconnect();
  rootWatches.delete(root);
}

/** How a warning names an editor: its id, `<daw-editor>` without one, `no editor` for null. */
function describeEditor(el: Element | null): string {
  if (!el) return 'no editor';
  return el.id ? '#' + el.id : '<daw-editor>';
}

function isUpgradedTrack(el: Element): el is TrackElementLike {
  return typeof (el as Partial<TrackElementLike>).trackId === 'string';
}

export abstract class TrackLinkedElement extends LitElement {
  /** The DOM id of the `<daw-track>` this element is linked to (wins over `trackId`). */
  @property() for = '';
  /** The id of a track with no element (`editor.addTrack` resolves with it); with `editor`. */
  @property({ attribute: false }) trackId: TrackId | null = null;
  /** The `<daw-editor>` that holds `trackId` (upgraded or not). */
  @property({ attribute: false }) editor: Element | null = null;

  private _internals: ElementInternals | null = this.attachInternals?.() ?? null;
  private _link: Link | null = null;
  private _unsubscribe: (() => void) | null = null;
  /** Ends the listeners of the current link (the `<daw-track>`'s update event). */
  private _linkController: AbortController | null = null;
  /** Ends the waits of the current connection (`whenDefined`). */
  private _connection = new AbortController();
  private _watchedRoot: Node | null = null;
  /**
   * The track and editor `for` last found. While no element with that id is
   * in the tree (an Undo of removeTrack() brings a track back with no
   * element; a reparented editor takes its children out of the tree), the
   * control follows that track through its editor. A new `for` forgets it.
   */
  private _remembered: { trackId: TrackId; editor: Element } | null = null;
  /** A warning the last `_relink` found; given in `updated()`, after Lit's property batch. */
  private _nestWarning: string | null = null;

  connectedCallback(): void {
    super.connectedCallback();
    if (this._connection.signal.aborted) {
      this._connection = new AbortController();
      this._awaitedDefinitions = new Set();
    }
    this._relink();
  }

  /** `moveBefore()`: no disconnect, a new place; the link is resolved there. */
  connectedMoveCallback(): void {
    this._relink();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._connection.abort();
    this._setWatchedRoot(null);
    this._setLink(null);
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('for')) this._remembered = null;
    if (changed.has('for') || changed.has('trackId') || changed.has('editor')) this._relink();
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    if (this._nestWarning) warnOnce(this, this._nestWarning);
    setCustomState(this._internals, 'unlinked', this._state === null);
  }

  /** @internal Resolve the link again from `for` / `trackId` + `editor` and the tree. */
  _relink(records?: readonly MutationRecord[]): void {
    if (this._remembered && records) this._forgetIfRenamed(records);
    this._nestWarning = null;
    if (!this.isConnected) {
      this._setWatchedRoot(null);
      this._setLink(null);
      return;
    }
    const root = this.getRootNode();
    this._setWatchedRoot(this.for ? root : null);
    this._setLink(
      this.for
        ? this._resolveFor(root)
        : this.trackId
          ? this._resolveTrackId()
          : this._resolveNested()
    );
    // A link that stays null runs no update: the warning is given in updated().
    if (this._nestWarning) this.requestUpdate();
  }

  /**
   * Nested in a `<daw-track>` (no `for`, no `trackId`): the first one up the
   * tree, through shadow roots; a `<daw-editor>` on the way ends the search.
   * An `editor` set must be the `<daw-track>`'s own. The control leaves with
   * its track's element, so nothing is remembered.
   */
  private _resolveNested(): Link | null {
    const track = this._enclosingTrack();
    return track ? this._nestedIn(track) : null;
  }

  /** The first `<daw-track>` up the tree through shadow roots; null past a `<daw-editor>`. */
  private _enclosingTrack(): Element | null {
    let node: Node | null = this.parentNode;
    while (node) {
      if (node instanceof ShadowRoot) {
        node = node.host;
        continue;
      }
      const name = (node as Element).localName;
      if (name === 'daw-editor') return null;
      if (name === 'daw-track') return node as Element;
      node = node.parentNode;
    }
    return null;
  }

  private _nestedIn(target: Element): Link | null {
    if (!isUpgradedTrack(target)) {
      if (!customElements.get('daw-track')) this._whenDefined('daw-track');
      return null;
    }
    const trackEditor = target.closest('daw-editor');
    const chosen = this.editor;
    if (chosen) {
      if (chosen.localName !== 'daw-editor') {
        this._nestWarning = this._notAnEditorWarning(chosen);
        return null;
      }
      if (chosen !== trackEditor) {
        this._nestWarning =
          '[dawcore] <' +
          this.localName +
          '>: editor is not the <daw-editor> its <daw-track> is in (' +
          describeEditor(chosen) +
          ' vs ' +
          describeEditor(trackEditor) +
          '); unlinked';
        return null;
      }
    }
    return { trackId: target.trackId, host: this._hostOf(trackEditor), trackEl: target };
  }

  private _notAnEditorWarning(editor: Element): string {
    return (
      '[dawcore] <' +
      this.localName +
      '>: editor is a <' +
      editor.localName +
      '>, not a <daw-editor>'
    );
  }

  private _resolveFor(root: Node): Link | null {
    if (this.trackId) {
      warnOnce(
        this,
        '[dawcore] <' + this.localName + '>: both for and trackId are set; for is used'
      );
    }
    const finder = root as Partial<Document>;
    // (Resolved by element first; the remembered track when none has the id.)
    const target =
      typeof finder.getElementById === 'function' ? finder.getElementById(this.for) : null;
    if (!target) return this._rememberedLink();
    if (target.localName !== 'daw-track') {
      // A custom element not defined yet may still turn out to be something else: wait.
      const undefinedCustom =
        target.localName.includes('-') && !customElements.get(target.localName);
      if (!undefinedCustom) {
        warnOnce(
          this,
          '[dawcore] <' +
            this.localName +
            ' for="' +
            this.for +
            '">: the element with that id is a <' +
            target.localName +
            '>, not a <daw-track>'
        );
      }
      return null;
    }
    if (!isUpgradedTrack(target)) {
      if (!customElements.get('daw-track')) this._whenDefined('daw-track');
      return null;
    }
    const editorEl = target.closest('daw-editor');
    this._remembered = editorEl ? { trackId: target.trackId, editor: editorEl } : null;
    return { trackId: target.trackId, host: this._hostOf(editorEl), trackEl: target };
  }

  /**
   * The page renamed the remembered track's element away from `for` (seen in
   * the observer's records, also when the element was removed in the same
   * task): the link is gone for good, as `_rememberedLink` decides when it
   * finds the renamed element still in the tree.
   */
  private _forgetIfRenamed(records: readonly MutationRecord[]): void {
    const trackId = this._remembered?.trackId;
    const renamed = records.some(
      (r) =>
        r.type === 'attributes' &&
        r.attributeName === 'id' &&
        r.oldValue === this.for &&
        isUpgradedTrack(r.target as Element) &&
        (r.target as TrackElementLike).trackId === trackId &&
        (r.target as Element).id !== this.for
    );
    if (renamed) this._remembered = null;
  }

  /**
   * The remembered track through its editor, when `for` finds no element and
   * the track has none in this tree: removed (an Undo brought the track back
   * without one) or inside an editor out of the page. An element of the
   * track still here under another id means the page renamed it: unlinked.
   */
  private _rememberedLink(): Link | null {
    const remembered = this._remembered;
    if (!remembered) return null;
    const { editor, trackId } = remembered;
    const trackEl =
      ([...editor.querySelectorAll('daw-track')].find(
        (el) => isUpgradedTrack(el) && el.trackId === trackId
      ) as TrackElementLike | undefined) ?? null;
    if (trackEl && editor.getRootNode() === this.getRootNode()) {
      // Renamed by the page: the link is gone for good (not followed again
      // if the element is later removed and its track restored).
      this._remembered = null;
      return null;
    }
    const host = this._hostOf(editor);
    // On an editor out of the page the element is still there: its
    // declaration changes (daw-track-update) are followed through it.
    return host ? { trackId, host, trackEl } : null;
  }

  private _resolveTrackId(): Link | null {
    if (!this.trackId) return null;
    if (!this.editor) {
      if (this._enclosingTrack()) {
        this._nestWarning =
          '[dawcore] <' +
          this.localName +
          '>: trackId is set without editor inside a <daw-track>; unlinked (set editor too, or neither to link to the <daw-track>)';
      }
      return null;
    }
    if (this.editor.localName !== 'daw-editor') {
      warnOnce(this, this._notAnEditorWarning(this.editor));
      return null;
    }
    const host = this._hostOf(this.editor);
    if (!host) return null;
    const trackEl =
      ([...this.editor.querySelectorAll('daw-track')].find(
        (el) => isUpgradedTrack(el) && el.trackId === this.trackId
      ) as TrackElementLike | undefined) ?? null;
    return { trackId: this.trackId, host, trackEl };
  }

  private _hostOf(editorEl: Element | null): TrackControlHost | null {
    const host = trackControlHostOf(editorEl);
    if (host === 'undefined-yet') {
      this._whenDefined('daw-editor');
      return null;
    }
    return host;
  }

  /** The definitions this connection waits for (one wait per name). */
  private _awaitedDefinitions = new Set<string>();

  private _whenDefined(name: string): void {
    if (this._awaitedDefinitions.has(name)) return;
    this._awaitedDefinitions.add(name);
    const signal = this._connection.signal;
    customElements.whenDefined(name).then(
      () => {
        this._awaitedDefinitions.delete(name);
        if (!signal.aborted) this._relink();
      },
      () => {}
    );
  }

  private _setWatchedRoot(root: Node | null): void {
    if (root === this._watchedRoot) return;
    if (this._watchedRoot) unwatchRoot(this._watchedRoot, this);
    this._watchedRoot = root;
    if (root) watchRoot(root, this);
  }

  private _setLink(link: Link | null): void {
    const old = this._link;
    const same =
      old !== null &&
      link !== null &&
      old.trackId === link.trackId &&
      old.host === link.host &&
      old.trackEl === link.trackEl;
    if (same || (old === null && link === null)) return;
    this._unsubscribe?.();
    this._unsubscribe = null;
    this._linkController?.abort();
    this._linkController = null;
    this._link = link;
    this._linkChanged();
    if (link) {
      const redraw = () => this.requestUpdate();
      if (link.host) this._unsubscribe = link.host._subscribeTrackControls(redraw);
      if (link.trackEl) {
        this._linkController = new AbortController();
        link.trackEl.addEventListener('daw-track-update', redraw, {
          signal: this._linkController.signal,
        });
      }
    }
    this.requestUpdate();
  }

  /** Called when the link changes (another track or editor, or none); nothing by default. */
  protected _linkChanged(): void {}

  /** What the control draws: the editor's state of its track, a track's declaration, or null. */
  protected get _state(): TrackControlState | null {
    const link = this._link;
    if (!link) return null;
    if (link.host) return link.host._trackControlState(link.trackId);
    const el = link.trackEl;
    if (!el) return null;
    return {
      mix: {
        volume: el.volume,
        pan: el.pan,
        muted: el.muted,
        soloed: el.soloed,
        panLaw: el.panLaw,
      },
      name: el.name,
      recording: false,
      mayRemove: true,
    };
  }

  /** Whether a change can go anywhere: an editor that holds or waits for the track. */
  protected get _writable(): boolean {
    return this._link?.host != null && this._state !== null;
  }

  /** The editor's resolved strings, else the English defaults. */
  protected get _strings(): ResolvedTrackControlStrings {
    return this._link?.host?._trackControlStrings() ?? DEFAULT_RESOLVED_TRACK_CONTROL_STRINGS;
  }

  /** The editor the element is linked through; null when unlinked, or for a track in no editor. */
  protected get _linkedHost(): TrackControlHost | null {
    return this._link?.host ?? null;
  }

  /** The id of the linked track; null when unlinked. */
  protected get _linkedTrackId(): TrackId | null {
    return this._link?.trackId ?? null;
  }

  /**
   * The track's name to draw or speak: `''` with no state, else its name, or
   * `untitledTrack` for an empty or blank one (core's `shownTrackName`).
   */
  protected get _trackName(): string {
    const state = this._state;
    return state ? shownTrackName(state.name, this._strings.untitledTrack) : '';
  }

  /** @internal Set a custom state of this element (`:state(name)`). */
  protected _setState(name: string, on: boolean): void {
    setCustomState(this._internals, name, on);
  }
}
