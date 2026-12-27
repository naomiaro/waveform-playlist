import React, { createContext, use, useMemo } from 'react';
import type { ClipShortcutMap, SnapTo } from '@waveform-playlist/core';

/** A snap: an absolute timeline position in samples in, the snapped position out. */
export type SnapFunction = (samplePosition: number) => number;

/** What the clips below are told about interaction. */
export interface ClipInteractionContextValue {
  /** Clips can be dragged and trimmed. */
  enabled: boolean;
  /**
   * Touch handling below: clips widen their trim handles, and a touch on an
   * annotation edge must be held (250 ms), then moved more than 3 px, before
   * the edge moves.
   */
  touchOptimized: boolean;
  /**
   * Snapping of clip moves and trims, of a selection drawn on the timeline and
   * a click that seeks (both also with clips that do not drag), and of a
   * dragged annotation edge: a value of core's `SnapTo`, or a function. `'off'`: no snap. `'smart'`: the smallest step the ruler on
   * screen draws at the zoom. A musical value (`'bar'`, `'beat'`, `'1/16'` …)
   * snaps to the beats grid of the `BeatsAndBarsProvider` above, in either of
   * its scale modes (without one it does not snap, with a development
   * warning); a time value (`'second'` … `'millisecond'`, `'sample'`) snaps to
   * that step whatever the ruler shows. A function: your own snap, for all of
   * these; it receives an absolute timeline position in samples (of
   * the view's sample rate) and returns the snapped position. Keep its
   * identity stable (`useMemo`, `useCallback`): the drag modifiers are rebuilt
   * when it changes. `useSnapFunction` gives the built-in snap of a value for
   * a drag setup of your own. The resolved value.
   */
  snap: SnapTo | SnapFunction;
  /** The keys of a focused clip that replace the defaults; `null`: none does. */
  shortcuts: ClipShortcutMap | null;
}

const NO_CLIP_INTERACTION: ClipInteractionContextValue = {
  enabled: false,
  touchOptimized: false,
  snap: 'off',
  shortcuts: null,
};

const ClipInteractionContext = createContext<ClipInteractionContextValue>(NO_CLIP_INTERACTION);

export interface ClipInteractionOptionsProps {
  /**
   * Clips below can be dragged and trimmed. Left out: inherited (false at the
   * top). For a view under `WebAudioProvider`: nothing edits the one track of
   * a `MediaElementProvider`.
   */
  enabled?: boolean;
  /**
   * Touch handling below: clips get wider trim handles, a swipe that starts
   * on a clip header, a trim handle, an annotation edge or a track's grip
   * scrolls, and a touch on an annotation edge must be held (250 ms) and
   * then moved more than 3 px. A clip and a grip wait for the hold under
   * `ClipInteractionProvider`, or with your own
   * `useDragSensors({ touchOptimized: true })`. Left out: inherited (false at
   * the top).
   */
  touchOptimized?: boolean;
  /**
   * Snapping of clip moves and trims, of a selection drawn on the timeline and
   * a click that seeks (both also with clips that do not drag), and of a
   * dragged annotation edge: a value of core's `SnapTo`, or a function. `'off'`: no snap. `'smart'`: the smallest step the ruler on
   * screen draws at the zoom. A musical value (`'bar'`, `'beat'`, `'1/16'` …)
   * snaps to the beats grid of the `BeatsAndBarsProvider` above, in either of
   * its scale modes (without one it does not snap, with a development
   * warning); a time value (`'second'` … `'millisecond'`, `'sample'`) snaps to
   * that step whatever the ruler shows. A function: your own snap, for all of
   * these; it receives an absolute timeline position in samples (of
   * the view's sample rate) and returns the snapped position. Keep its
   * identity stable (`useMemo`, `useCallback`): the drag modifiers are rebuilt
   * when it changes. `useSnapFunction` gives the built-in snap of a value for
   * a drag setup of your own. Left out or `null`:
   * inherited (`'off'` at the top).
   */
  snap?: SnapTo | SnapFunction | null;
  /**
   * Keys of a focused clip in place of the defaults (core's
   * `DEFAULT_CLIP_SHORTCUTS`): one binding per action, and an action left out
   * keeps its own. Left out or `null`: inherited (the defaults at the top).
   */
  shortcuts?: ClipShortcutMap | null;
  children: React.ReactNode;
}

/**
 * The one source of the clip interaction options (#690). Every clip below
 * reads them from here; `<Waveform>` takes neither as a prop.
 *
 * `ClipInteractionProvider` renders this for you. Use it directly when you
 * wire up your own `DragDropProvider`, or nested inside a
 * `ClipInteractionProvider` to change one option for part of the tree: an
 * option you leave out keeps the value from above.
 *
 * Under `MediaElementProvider`, where clips are not edited, `snap` and
 * `touchOptimized` are for the selection, the click that seeks and the
 * annotation edges.
 */
export const ClipInteractionOptions: React.FC<ClipInteractionOptionsProps> = ({
  enabled: enabledProp,
  touchOptimized: touchOptimizedProp,
  snap: snapProp,
  shortcuts: shortcutsProp,
  children,
}) => {
  const inherited = use(ClipInteractionContext);
  const enabled = enabledProp ?? inherited.enabled;
  const touchOptimized = touchOptimizedProp ?? inherited.touchOptimized;
  // The resolved options in, one object out: the value changes only when one
  // of them does, however often the parent renders.
  const snap = snapProp ?? inherited.snap;
  const shortcuts = shortcutsProp ?? inherited.shortcuts;
  const value = useMemo(
    () => ({ enabled, touchOptimized, snap, shortcuts }),
    [enabled, touchOptimized, snap, shortcuts]
  );
  return <ClipInteractionContext value={value}>{children}</ClipInteractionContext>;
};

/** The options for the clip that calls it. */
export function useClipInteraction(): ClipInteractionContextValue {
  return use(ClipInteractionContext);
}

/** True when clips here can be dragged and trimmed. */
export function useClipInteractionEnabled(): boolean {
  return use(ClipInteractionContext).enabled;
}
