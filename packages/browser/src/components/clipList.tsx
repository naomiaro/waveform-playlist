import {
  Component,
  use,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  type RefObject,
} from 'react';
import {
  DEFAULT_CLIP_LIST_LABEL,
  DEFAULT_CLIP_SHORTCUTS,
  clipAfter,
  clipBoxName,
  clipFocusAfterChange,
  clipStepOf,
  clipTabStop,
  clipWidgetAction,
  holdClipInView,
  isElementShown,
  isMainButtonPress,
  readableText,
  remapBindings,
  shownValue,
  takenByShortcutsFirst,
} from '@waveform-playlist/core';
import { clipFacts, clipRows } from '@waveform-playlist/engine';
import type { ClipId, ClipListRow } from '@waveform-playlist/core';
import {
  useArrangementOptional,
  useAudioSettings,
  useClipListWiringOptional,
  useEditorControlsOptional,
  useSelectedClipIdOptional,
  useShortcutsEditor,
  useZoom,
} from '../contexts/providerContexts';
import { useClipInteraction } from '../contexts/ClipInteractionContext';
import { useViewSnap } from '../hooks/useSnapFunction';
import type { TrackClipPeaks } from '../WebAudioProvider';
import { warnOnce } from './partWarnings';
import { UntitledTrackContext, WaveformViewIdentityContext } from './waveformLayoutContext';

/** What the tracks part puts on its element while the clips are a list. */
type ClipListProps = Pick<
  React.HTMLAttributes<HTMLDivElement>,
  | 'role'
  | 'aria-label'
  | 'onKeyDown'
  | 'onKeyUp'
  | 'onFocus'
  | 'onBlur'
  | 'onPointerDownCapture'
  | 'onMouseDown'
>;

/** The clips of a view as one keyboard list (#1113). */
export interface ClipList {
  /** The clips drawn, in the order of the list. */
  readonly rows: readonly ClipListRow[];
  readonly selectedClipId: ClipId | null;
  /** The clip Tab goes to. */
  readonly tabStopClipId: ClipId | null;
  readonly props: ClipListProps;
}

const NO_CLIPS: ClipList = { rows: [], selectedClipId: null, tabStopClipId: null, props: {} };

/** The clip whose box `target` is in. */
const clipIdAt = (target: EventTarget): ClipId | null =>
  (target instanceof Element &&
    target.closest<HTMLElement>('[data-clip-option]')?.dataset.clipOption) ||
  null;

/** Focus a clip's box, and scroll only as far as it takes to see it. */
function focusClip(list: Element | null, clipId: ClipId): void {
  // By the value, not in the selector: an id can hold any character.
  const box = [...(list?.querySelectorAll<HTMLElement>('[data-clip-option]') ?? [])].find(
    (element) => element.dataset.clipOption === clipId
  );
  box?.focus({ preventScroll: true });
  // jsdom has none.
  box?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

/** The clip's box that has the focus, when it is in `list`. */
function focusedBox(list: Element | null): HTMLElement | null {
  const focused = (list?.getRootNode() as Document | ShadowRoot | undefined)?.activeElement;
  return list && focused && list.contains(focused)
    ? focused.closest<HTMLElement>('[data-clip-option]')
    : null;
}

/** The rows without the clips that are not drawn: one still loading whose length is not known. */
function drawnRows(
  rows: readonly ClipListRow[],
  peaksDataArray: readonly TrackClipPeaks[]
): readonly ClipListRow[] {
  const drawn = new Set(peaksDataArray.flatMap((row) => row.map((clip) => clip.clipId)));
  return rows.map(({ trackId, clips }) => ({
    trackId,
    clips: clips.filter((clip) => drawn.has(clip.id)),
  }));
}

/**
 * The list, for the tracks part: empty, with nothing to put on the element,
 * while clips cannot be edited here and where there is none.
 */
export function useClipList(peaksDataArray: readonly TrackClipPeaks[], label: unknown): ClipList {
  const arrangement = useArrangementOptional();
  const wiring = useClipListWiringOptional();
  const controls = useEditorControlsOptional();
  const selectedClipId = useSelectedClipIdOptional()?.selectedClipId ?? null;
  const { enabled, shortcuts } = useClipInteraction();
  const { sampleRate } = useAudioSettings();
  const { samplesPerPixel } = useZoom();
  const snap = useViewSnap(sampleRate, samplesPerPixel);
  const editor = useShortcutsEditor();
  const bindings = useMemo(() => remapBindings(DEFAULT_CLIP_SHORTCUTS, shortcuts), [shortcuts]);

  if (label != null && typeof label !== 'string') {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          `<WaveformTracks clipLabel> must be a string: ${shownValue(label)} ` +
            `is replaced by ${DEFAULT_CLIP_LIST_LABEL}.`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }

  const rows =
    enabled && arrangement ? drawnRows(clipRows(arrangement.getTracks()), peaksDataArray) : [];
  const editing = wiring?.editing;
  const isList = !!editing && !!controls && rows.some(({ clips }) => clips.length > 0);

  // The list goes with a key held in it, and its `onBlur` with it: editing was
  // switched off, or the view removed or hidden. Nobody let go of the key.
  const isHeldHereRef = useRef(false);
  useLayoutEffect(() => {
    if (!isList) return;
    return () => {
      if (isHeldHereRef.current) editing?.cancel();
    };
  }, [isList, editing]);

  if (!isList || !arrangement || !wiring) return NO_CLIPS;
  const { lastSelectedClipIdRef } = wiring;

  /** The focus or a pointer goes elsewhere: a held key is made where it is. */
  const release = (event: { target: EventTarget }) => {
    isHeldHereRef.current = false;
    if (isElementShown(event.target as Element)) editing.release();
    else editing.cancel();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const native = event.nativeEvent;
    if (native.key === 'Meta') editing.keyUp(native);
    const clipId = clipIdAt(event.target);
    if (clipId === null || native.defaultPrevented) return;
    if (takenByShortcutsFirst(editor, native)) return;
    const action = clipWidgetAction(native, bindings, {
      editable: clipFacts(arrangement.getTracks(), clipId, '')?.editable ?? false,
      editing: editing.heldClipId === clipId,
    });
    if (action === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (clipStepOf(action)) {
      isHeldHereRef.current = true;
      editing.begin(snap)?.keyDown(native, clipId, action);
    } else if (action === 'removeClip') editing.remove(clipId);
    else if (action === 'cancelEdit') editing.cancel();
    else {
      const next = clipAfter(action, rows, clipId);
      if (next !== null) focusClip(event.currentTarget, next);
    }
  };

  const selectAt = (target: EventTarget) => {
    const clipId = clipIdAt(target);
    if (clipId !== null) controls.setSelectedClipId(clipId);
  };

  return {
    rows,
    selectedClipId,
    tabStopClipId: clipTabStop(rows, selectedClipId, lastSelectedClipIdRef.current),
    props: {
      role: 'listbox',
      'aria-label': readableText(label) ?? DEFAULT_CLIP_LIST_LABEL,
      onKeyDown: handleKeyDown,
      onKeyUp: (event) => {
        if (isElementShown(event.target as Element)) editing.keyUp(event.nativeEvent);
        else editing.cancel();
      },
      onFocus: (event) => selectAt(event.target),
      // Its header and trim handles focus the box, which may have the focus already.
      onMouseDown: (event) => {
        if (isMainButtonPress(event)) selectAt(event.target);
      },
      // Its key-up goes elsewhere from now on.
      onBlur: release,
      // Before the drag that may start here reads the clip.
      onPointerDownCapture: release,
    },
  };
}

/**
 * The spoken name of a clip, with its times as the arrangement has them: while
 * a key is held the clip is drawn where it would go, and some screen readers
 * would read each new name.
 */
export function useClipOptionLabel(clipId: ClipId): string {
  const arrangement = useArrangementOptional();
  const untitled = use(UntitledTrackContext);
  const facts = arrangement && clipFacts(arrangement.getTracks(), clipId, untitled);
  if (!facts) return '';
  const { name, start, duration } = facts;
  return clipBoxName(name, start, duration === null ? null : start + duration);
}

/**
 * Draws nothing. Scrolls the view with the clip a held key moves or trims, once
 * the step is drawn (core's `holdClipInView`): the view whose clip has the focus.
 */
export function FollowHeldClip({ listRef }: { listRef: RefObject<HTMLElement | null> }) {
  const editing = useClipListWiringOptional()?.editing;
  const view = use(WaveformViewIdentityContext);
  const pendingRef = useRef<(() => void) | null>(null);
  const [, afterDraw] = useReducer((count: number) => count + 1, 0);
  useLayoutEffect(
    () =>
      editing?.onFollow(({ part }) => {
        const container = view?.getScrollContainer();
        const box = focusedBox(listRef.current);
        if (!container || !box) return;
        pendingRef.current = holdClipInView(container, box, part);
        afterDraw();
      }),
    [editing, view, listRef]
  );
  useLayoutEffect(() => {
    const follow = pendingRef.current;
    pendingRef.current = null;
    follow?.();
  });
  return null;
}

interface FocusAfterClipChangeProps {
  rows: readonly ClipListRow[];
  listRef: RefObject<HTMLElement | null>;
}

/**
 * Draws nothing. When the focused clip leaves (its Delete key, an Undo, the
 * app), the focus goes to the clip core's `clipFocusAfterChange` names, or to
 * the timeline when none is left, and not to `<body>`; a clip that only moves
 * in the page keeps it.
 *
 * A class, as `FocusAfterTrackRemoval` is: `getSnapshotBeforeUpdate` is the one
 * place that sees the page as it is just before React changes it.
 */
export class FocusAfterClipChange extends Component<FocusAfterClipChangeProps> {
  static contextType = WaveformViewIdentityContext;

  private focusedClipId(): ClipId | null {
    return focusedBox(this.props.listRef.current)?.dataset.clipOption || null;
  }

  getSnapshotBeforeUpdate(): ClipId | null {
    return this.focusedClipId();
  }

  componentDidUpdate(
    previous: FocusAfterClipChangeProps,
    _state: unknown,
    focused: ClipId | null
  ): void {
    if (focused === null) return;
    const next = clipFocusAfterChange(focused, previous.rows, this.props.rows);
    if (next === null) {
      // Not a declared field: the website's compiler refuses `declare` there.
      const view = this.context as React.ContextType<typeof WaveformViewIdentityContext>;
      view?.getScrollContainer()?.focus({ preventScroll: true });
    } else if (this.focusedClipId() !== next) focusClip(this.props.listRef.current, next);
  }

  render() {
    return null;
  }
}
