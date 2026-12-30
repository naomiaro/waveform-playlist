import React, {
  FunctionComponent,
  useCallback,
  useRef,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react';
import { runAnnotationAction } from '../utils/runAnnotationAction';
import { useRowKeys } from '../utils/useRowKeys';
import {
  FOCUS_RING_WIDTH,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  INSET_FOCUS_RING_OFFSET,
  TOGGLE_FOCUS_RING_OFFSET,
  annotationProblemMessage,
  annotationRowKey,
  changedDerivedSeconds,
  changedBeatBasedAnnotation,
  formatAnnotationTime,
  ignoreHeldEnter,
  isComposingKey,
  isContextMenuClick,
  updateAnnotationsIfValid,
  scrollInNearestContainer,
} from '@waveform-playlist/core';
import styled from 'styled-components';
import { defaultTheme } from '@waveform-playlist/ui-components';
import type {
  AnnotationData,
  AnnotationAction,
  AnnotationActionOptions,
  RenderAnnotationItemProps,
  AnnotationStore,
  TakesKeyFirst,
} from '@waveform-playlist/core';

interface ContainerProps {
  $height?: number;
}

/** The colour of the active row (theme: `annotationTextItemActiveColor`). */
const activeColor = (props: { theme?: { annotationTextItemActiveColor?: string } }) =>
  props.theme?.annotationTextItemActiveColor || defaultTheme.annotationTextItemActiveColor;
/** That colour at an opacity, as the tints and glows of the active row use it. */
const activeTint = (percent: number) => (props: Parameters<typeof activeColor>[0]) =>
  `color-mix(in srgb, ${activeColor(props)} ${percent}%, transparent)`;

const Container = styled.div<ContainerProps>`
  background: ${(props) => props.theme?.backgroundColor || defaultTheme.backgroundColor};
  ${(props) => (props.$height ? `height: ${props.$height}px;` : 'max-height: 200px;')}
  overflow-y: auto;
  padding: 8px;
`;

// Three looks: the selected row (edge, tint and glow in the active colour),
// the row the playhead is in while playing (a lighter tint and a lighter
// edge), and any other row. A row that is both shows the selected look.
const playingBackground = (props: {
  theme?: { annotationTextItemActiveColor?: string; annotationTextItemPlayingBackground?: string };
}) => props.theme?.annotationTextItemPlayingBackground || activeTint(8)(props);

const AnnotationItem = styled.div<{ $isActive?: boolean; $isPlaying?: boolean }>`
  padding: 12px;
  margin-bottom: 6px;
  border-left: 4px solid
    ${(props) =>
      props.$isActive
        ? activeColor(props)
        : props.$isPlaying
          ? activeTint(45)(props)
          : 'transparent'};
  background: ${(props) =>
    props.$isActive
      ? activeTint(15)(props)
      : props.$isPlaying
        ? playingBackground(props)
        : 'transparent'};
  border-radius: 4px;
  transition: all 0.2s;
  cursor: pointer;
  box-shadow: ${(props) =>
    props.$isActive
      ? `0 2px 8px ${activeTint(25)(props)}, inset 0 0 0 1px ${activeTint(30)(props)}`
      : 'none'};

  &:hover {
    background: ${(props) =>
      props.$isActive
        ? activeTint(20)(props)
        : props.theme?.annotationTextItemHoverBackground ||
          defaultTheme.annotationTextItemHoverBackground};
    border-left-color: ${(props) =>
      props.$isActive ? activeColor(props) : props.theme?.borderColor || defaultTheme.borderColor};
  }

  /* The list's focused row (#723): an outline, which forced colours keep. */
  &:focus-visible {
    outline: ${FOCUS_RING_WIDTH}px solid
      ${(props) => props.theme?.textColor || defaultTheme.textColor};
    /* Inside the row: the list scrolls, and clips a ring drawn outside it. */
    outline-offset: ${INSET_FOCUS_RING_OFFSET}px;
  }

  @media ${FORCED_COLORS_QUERY} {
    &:focus-visible {
      outline-color: ${FORCED_SYSTEM_COLORS.focusRing};
    }
  }
`;

/** A custom row's cell: the focusable part of the row. */
const CustomCell = styled.div`
  &:focus-visible {
    outline: ${FOCUS_RING_WIDTH}px solid
      ${(props) => props.theme?.textColor || defaultTheme.textColor};
    /* Inside the row: the list scrolls, and clips a ring drawn outside it. */
    outline-offset: ${INSET_FOCUS_RING_OFFSET}px;
  }

  @media ${FORCED_COLORS_QUERY} {
    &:focus-visible {
      outline-color: ${FORCED_SYSTEM_COLORS.focusRing};
    }
  }
`;

const AnnotationHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
`;

const AnnotationInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const AnnotationIdLabel = styled.span<{ $isEditable?: boolean }>`
  font-size: 11px;
  font-weight: 600;
  color: ${(props) => props.theme?.textColorMuted || defaultTheme.textColorMuted};
  background: transparent;
  padding: 2px 6px;
  border-radius: 3px;
  min-width: 20px;
  outline: ${(props) =>
    props.$isEditable
      ? `1px dashed ${props.theme?.borderColor || defaultTheme.borderColor}`
      : 'none'};

  &[contenteditable='true']:focus {
    outline: ${FOCUS_RING_WIDTH}px solid
      ${(props) => props.theme?.textColor || defaultTheme.textColor};
    outline-offset: ${TOGGLE_FOCUS_RING_OFFSET}px;
    background: ${activeTint(10)};
  }

  @media ${FORCED_COLORS_QUERY} {
    &[contenteditable='true']:focus {
      outline-color: ${FORCED_SYSTEM_COLORS.focusRing};
    }
  }
`;

const TimeRange = styled.span`
  font-size: 12px;
  font-weight: 500;
  color: ${(props) => props.theme?.textColorMuted || defaultTheme.textColorMuted};
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
  letter-spacing: 0.5px;
`;

const AnnotationControls = styled.div`
  display: flex;
  gap: 6px;
`;

const ControlButton = styled.button`
  background: ${(props) => props.theme?.surfaceColor || defaultTheme.surfaceColor};
  border: 1px solid ${(props) => props.theme?.borderColor || defaultTheme.borderColor};
  color: ${(props) => props.theme?.textColor || defaultTheme.textColor};
  padding: 4px 8px;
  font-size: 14px;
  cursor: pointer;
  border-radius: 4px;
  transition: all 0.15s ease;

  &:hover {
    background: ${(props) => props.theme?.inputBackground || defaultTheme.inputBackground};
    border-color: ${(props) => props.theme?.textColorMuted || defaultTheme.textColorMuted};
    transform: scale(1.05);
  }

  &:active {
    transform: scale(0.95);
  }

  &:focus-visible {
    outline: ${FOCUS_RING_WIDTH}px solid
      ${(props) => props.theme?.textColor || defaultTheme.textColor};
    outline-offset: ${TOGGLE_FOCUS_RING_OFFSET}px;
  }

  @media ${FORCED_COLORS_QUERY} {
    &:focus-visible {
      outline-color: ${FORCED_SYSTEM_COLORS.focusRing};
    }
  }
`;

const AnnotationTextContent = styled.div<{ $isEditable?: boolean }>`
  font-size: 14px;
  line-height: 1.6;
  color: ${(props) => props.theme?.textColor || defaultTheme.textColor};
  white-space: pre-wrap;
  word-break: break-word;
  outline: ${(props) =>
    props.$isEditable
      ? `1px dashed ${props.theme?.borderColor || defaultTheme.borderColor}`
      : 'none'};
  padding: ${(props) => (props.$isEditable ? '6px' : '0')};
  border-radius: 3px;
  min-height: 20px;

  &[contenteditable='true']:focus {
    outline: ${FOCUS_RING_WIDTH}px solid
      ${(props) => props.theme?.textColor || defaultTheme.textColor};
    outline-offset: ${TOGGLE_FOCUS_RING_OFFSET}px;
    background: ${activeTint(10)};
  }

  @media ${FORCED_COLORS_QUERY} {
    &[contenteditable='true']:focus {
      outline-color: ${FORCED_SYSTEM_COLORS.focusRing};
    }
  }
`;

export interface AnnotationTextProps {
  /** What the list draws. */
  annotations: readonly AnnotationData[];
  /** The selected annotation. */
  activeAnnotationId?: string;
  /** The annotation the playhead is in while playing, or the cursor while paused. */
  playingAnnotationId?: string;
  /**
   * Whether the list scrolls a row into view: the selected row when the
   * selection changes, the playing row when playback moves to it.
   */
  shouldScrollToActive?: boolean;
  /** Where a row the list scrolls to (the selected one, the playing one) is put: 'center', 'start', 'end', or 'nearest'. Defaults to 'center'. */
  scrollActivePosition?: ScrollLogicalPosition;
  /** Which scrollable containers to scroll: 'nearest' (only the annotation list) or 'all' (including viewport). Defaults to 'nearest'. */
  scrollActiveContainer?: 'nearest' | 'all';
  editable?: boolean;
  controls?: AnnotationAction[];
  annotationListConfig?: AnnotationActionOptions;
  height?: number;
  onAnnotationClick?: (annotation: AnnotationData) => void;
  /**
   * Where the edits are written (#867): text, id and control edits call
   * `store.update`, find their annotation by id in the store's current list,
   * and a field whose edit was not stored shows the stored value again.
   * `annotations` stays what the list draws. Without `store` the list is
   * read-only: no field can be edited and no control is drawn, whatever
   * `editable` says.
   */
  store?: AnnotationStore;
  /**
   * Custom render function for annotation items.
   * When provided, completely replaces the default annotation item rendering.
   * Use this to customize the appearance of each annotation in the list.
   * Give `fieldTabIndex` to each focusable element of the row.
   */
  renderAnnotationItem?: (props: RenderAnnotationItemProps) => React.ReactNode;
  /**
   * The list's grid attributes and key handler (#723): `role`,
   * `aria-label`, `onKeyDown`, which gets the keys pressed on a row, and
   * `onFocus`, called for every focus inside the list.
   * Without them the rows still take focus, and only F2 and Escape work.
   */
  gridProps?: {
    role: 'grid';
    'aria-label': string;
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
    onFocus?: (event: React.FocusEvent<HTMLElement>) => void;
  };
  /** The annotation whose row is the list's Tab stop. Default: the first. */
  tabStopId?: string | null;
  /**
   * Asked before F2 enters a row: `true` leaves the key to a shortcut that
   * goes first. `<AnnotationList>` gives the check of its own provider (the
   * app's shortcuts, #1170); a list of your own can give
   * `(event) => takenByShortcutsFirst(editor, event)`, with core's function
   * and the provider's `currentTimeRef` as `editor`. Without it F2 always
   * enters the row.
   */
  takesKeyFirst?: TakesKeyFirst;
  /**
   * Whether there is a tempo that says where a beat is, asked when an action
   * button is pressed. While there is one, a button may change `startBeat` and
   * `endBeat`, and a change of only the seconds of a beat-based annotation is
   * refused, since they follow the beats. Without one, or without this
   * function, any change of a beat-based annotation's times is refused.
   */
  hasTempo?: () => boolean;
}

const NO_CONTROLS: AnnotationAction[] = [];

const getIconClass = (classString: string) => {
  return classString.replace(/\./g, ' ');
};

/** The row's cell around an element of the row. */
const cellOf = (element: Element | null): HTMLElement | null =>
  (element?.closest?.('[role="gridcell"]') as HTMLElement | null) ?? null;

/**
 * Enter in a text field keeps its edit: focus goes back to the row, and the
 * field's blur stores the edit. Escape (the list's `handleKeyDown`) puts the
 * stored text back first, so its blur stores nothing. An Enter that confirms
 * an input method's text is left to the input method (#1292).
 */
const backToRowOnEnter = (e: React.KeyboardEvent<HTMLElement>) => {
  if (isComposingKey(e.nativeEvent)) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    cellOf(e.currentTarget)?.focus();
  }
};

/**
 * What F2 can move focus to in a row, the default one or an app's own. One
 * `:is()`: jsdom gives the matches of a list with `:enabled` in it one selector
 * after the other, not in the order of the row.
 */
const ROW_FIELDS =
  ':is([contenteditable="true"], button:enabled, input:enabled, select:enabled, textarea:enabled, a[href])';

/** Beats too: the seconds of a beat-based list can all be the same. */
const isAtTimesOf = (a: AnnotationData, b: AnnotationData) =>
  a.start === b.start && a.end === b.end && a.startBeat === b.startBeat && a.endBeat === b.endBeat;

/**
 * The id `edited` has after an edit of its id: the typed one, else the new id
 * at the same times (a store whose `beforeChange` stores another form of the
 * typed id: an edit of the id leaves the times, which no other annotation
 * has, zero-length ones aside),
 * else its own (the edit was refused).
 */
function idAfterEdit(
  edited: AnnotationData,
  typedId: string,
  before: readonly AnnotationData[],
  after: readonly AnnotationData[]
): string {
  const idsBefore = new Set(before.map((a) => a.id));
  const added = after.filter((a) => !idsBefore.has(a.id));
  const stored = added.find((a) => a.id === typedId) ?? added.find((a) => isAtTimesOf(a, edited));
  return stored?.id ?? edited.id;
}

interface AnnotationListItemProps {
  annotation: AnnotationData;
  /** The row's React key: it stays the same through an edit of the id. */
  rowKey: number;
  index: number;
  isActive: boolean;
  isPlaying: boolean;
  /** The row is the list's Tab stop. */
  isTabStop: boolean;
  /** `0` once focus has moved into the row (F2), else `-1`. */
  fieldTabIndex: 0 | -1;
  /** Set on the selected and on the playing item, so the list can scroll to them. */
  itemRef?: React.Ref<HTMLDivElement>;
  editable: boolean;
  controls: AnnotationAction[];
  onAnnotationClick?: (annotation: AnnotationData) => void;
  onRowFocus: (rowKey: number, event: React.FocusEvent<HTMLElement>) => void;
  onTextEdit: (id: string, newText: string, field: HTMLElement) => void;
  onIdEdit: (id: string, newId: string, field: HTMLElement) => void;
  onControlClick: (control: AnnotationAction, id: string) => void;
  renderAnnotationItem?: (props: RenderAnnotationItemProps) => React.ReactNode;
}

/**
 * One row of the list. Memoized: the playing annotation changes at every
 * annotation boundary during playback, and only the row that stops being
 * the playing one and the row that becomes it have a changed prop (#740). Every
 * function handed to it must therefore keep its identity across a render of
 * the list that did not change it.
 */
const AnnotationListItem = React.memo(function AnnotationListItem({
  annotation,
  rowKey,
  index,
  isActive,
  isPlaying,
  isTabStop,
  fieldTabIndex,
  itemRef,
  editable,
  controls,
  onAnnotationClick,
  onRowFocus,
  onTextEdit,
  onIdEdit,
  onControlClick,
  renderAnnotationItem,
}: AnnotationListItemProps) {
  const handleClick = () => onAnnotationClick?.(annotation);
  const handleRowFocus = (event: React.FocusEvent<HTMLElement>) => onRowFocus(rowKey, event);
  // The default row: a click in a field that is being edited places the
  // caret, it does not choose the annotation. (The action buttons stop their
  // own clicks.)
  const handleRowClick = (event: React.MouseEvent<HTMLElement>) => {
    const target = event.target as Element | null;
    if (target?.closest?.('[contenteditable="true"]')) return;
    if (isContextMenuClick(event)) return;
    handleClick();
  };

  // The row's one cell is what takes focus (#723).
  const cellProps = {
    role: 'gridcell',
    tabIndex: isTabStop ? 0 : -1,
    'aria-selected': isActive,
    'aria-current': isPlaying ? ('true' as const) : undefined,
    'data-annotation-id': annotation.id,
  };

  // Use custom render function if provided
  if (renderAnnotationItem) {
    return (
      <div role="row" onFocus={handleRowFocus}>
        <CustomCell ref={itemRef} {...cellProps}>
          {renderAnnotationItem({
            annotation,
            index,
            isActive,
            isPlaying,
            onClick: handleClick,
            formatTime: formatAnnotationTime,
            fieldTabIndex,
          })}
        </CustomCell>
      </div>
    );
  }

  // Default rendering
  return (
    <div role="row" onFocus={handleRowFocus}>
      <AnnotationItem
        ref={itemRef}
        {...cellProps}
        $isActive={isActive}
        $isPlaying={isPlaying}
        onClick={handleRowClick}
      >
        <AnnotationHeader>
          <AnnotationInfo>
            <AnnotationIdLabel
              $isEditable={editable}
              contentEditable={editable}
              suppressContentEditableWarning
              tabIndex={editable ? fieldTabIndex : undefined}
              onBlur={(e) =>
                onIdEdit(annotation.id, e.currentTarget.textContent || '', e.currentTarget)
              }
              onKeyDown={backToRowOnEnter}
            >
              {annotation.id}
            </AnnotationIdLabel>
            <TimeRange>
              {formatAnnotationTime(annotation.start)} - {formatAnnotationTime(annotation.end)}
            </TimeRange>
          </AnnotationInfo>
          {controls.length > 0 && (
            <AnnotationControls onClick={(e) => e.stopPropagation()}>
              {controls.map((control, idx) => (
                <ControlButton
                  key={idx}
                  title={control.title}
                  tabIndex={fieldTabIndex}
                  onClick={() => onControlClick(control, annotation.id)}
                  onKeyDown={control.repeats ? undefined : ignoreHeldEnter}
                >
                  {control.text ? (
                    control.text
                  ) : (
                    <i className={getIconClass(control.class || '')} />
                  )}
                </ControlButton>
              ))}
            </AnnotationControls>
          )}
        </AnnotationHeader>
        <AnnotationTextContent
          $isEditable={editable}
          contentEditable={editable}
          suppressContentEditableWarning
          tabIndex={editable ? fieldTabIndex : undefined}
          onBlur={(e) =>
            onTextEdit(annotation.id, e.currentTarget.textContent || '', e.currentTarget)
          }
          onKeyDown={backToRowOnEnter}
        >
          {annotation.lines.join('\n')}
        </AnnotationTextContent>
      </AnnotationItem>
    </div>
  );
});

const AnnotationTextComponent: FunctionComponent<AnnotationTextProps> = ({
  annotations,
  activeAnnotationId,
  playingAnnotationId,
  shouldScrollToActive = false,
  scrollActivePosition = 'center',
  scrollActiveContainer = 'nearest',
  editable = false,
  controls = NO_CONTROLS,
  annotationListConfig,
  height,
  onAnnotationClick,
  store,
  renderAnnotationItem,
  gridProps,
  tabStopId,
  takesKeyFirst,
  hasTempo,
}) => {
  // Nowhere to write: the list is read-only.
  const writable = store !== undefined;
  const fieldsEditable = editable && writable;
  const shownControls = writable ? controls : NO_CONTROLS;
  const activeAnnotationRef = useRef<HTMLDivElement>(null);
  const playingAnnotationRef = useRef<HTMLDivElement>(null);
  // A row takes one ref: the row that is both selected and playing sets both.
  const selectedAndPlayingRef = useCallback((row: HTMLDivElement | null) => {
    activeAnnotationRef.current = row;
    playingAnnotationRef.current = row;
  }, []);

  // The list follows both: the selected row when the selection changes, the
  // playing row when playback moves to it. Each scroll is made by the change
  // of its own value, so playback does not pull the list back to the
  // selection and a selection does not wait for playback.
  // Only if the parent says so (no scroll on a remount after a pause).
  const scrollRowIntoView = useCallback(
    (row: HTMLDivElement | null, keepFocusInView: boolean) => {
      if (!row || !shouldScrollToActive) return;
      const options = { block: scrollActivePosition };
      // Not in every DOM of a test.
      if (scrollActiveContainer === 'all') row.scrollIntoView?.(options);
      else scrollInNearestContainer(row, { ...options, keepFocusInView });
    },
    [shouldScrollToActive, scrollActivePosition, scrollActiveContainer]
  );
  useEffect(() => {
    if (activeAnnotationId) scrollRowIntoView(activeAnnotationRef.current, true);
  }, [activeAnnotationId, scrollRowIntoView]);
  useEffect(() => {
    if (playingAnnotationId) scrollRowIntoView(playingAnnotationRef.current, false);
  }, [playingAnnotationId, scrollRowIntoView]);

  // The three handlers below are props of every memoized row. Each row gives
  // the id it was drawn with, so they need no list: a change to one annotation
  // (each move of an edge drag) re-renders that annotation's row and not all
  // of them, and an edit belongs to the annotation its row shows, whatever the
  // store or an unfinished render holds.
  //
  // The options an action is called with are only needed when its button is
  // pressed. Read through a ref, a change of them (a link-endpoints or
  // continuous-play toggle) does not give every row a new handler. The
  // committed ones: an unfinished render is not on the screen.
  const annotationListConfigRef = useRef(annotationListConfig);
  useLayoutEffect(() => {
    annotationListConfigRef.current = annotationListConfig;
  }, [annotationListConfig]);

  const { rowKeys, renameKey } = useRowKeys(annotations);

  /** Show the stored value in a field whose edit was not stored. */
  const showStored = (field: HTMLElement, stored: string | undefined) => {
    if (stored !== undefined && field.textContent !== stored) field.textContent = stored;
  };

  // The field Escape cancelled (#723): its blur stores nothing and shows
  // what the store holds now, a change made while it had focus included, as
  // <daw-annotation-list> does.
  const cancelledFieldRef = useRef<HTMLElement | null>(null);
  const wasCancelled = (field: HTMLElement) => {
    if (cancelledFieldRef.current !== field) return false;
    cancelledFieldRef.current = null;
    return true;
  };

  const handleTextEdit = useCallback(
    (id: string, newText: string, field: HTMLElement) => {
      if (wasCancelled(field)) {
        showStored(
          field,
          store
            ?.getAnnotations()
            .find((a) => a.id === id)
            ?.lines.join('\n')
        );
        return;
      }
      if (!editable) return;
      if (store) {
        const lines = newText.split('\n');
        store.update((current) => {
          const at = current.findIndex((a) => a.id === id);
          if (at < 0 || current[at].lines.join('\n') === lines.join('\n')) return current;
          const next = [...current];
          next[at] = { ...current[at], lines };
          return next;
        });
        showStored(
          field,
          store
            .getAnnotations()
            .find((a) => a.id === id)
            ?.lines.join('\n')
        );
      }
    },
    [editable, store]
  );

  const handleIdEdit = useCallback(
    (id: string, newId: string, field: HTMLElement) => {
      if (wasCancelled(field)) {
        showStored(field, id);
        return;
      }
      if (!editable) return;
      const trimmedId = newId.trim();
      if (store) {
        const before = store.getAnnotations();
        // An empty id and one another annotation has are refused (#867).
        // `rename` tells the store's subscribers it was a rename, so the
        // selection follows the annotation (#1083); a store of the app's own
        // without it gets a removal and an add.
        if (trimmedId && trimmedId !== id && store.rename) {
          store.rename(id, trimmedId);
        } else if (trimmedId && trimmedId !== id) {
          store.update((current) => {
            const at = current.findIndex((a) => a.id === id);
            if (at < 0 || current.some((a) => a.id === trimmedId)) return current;
            const next = [...current];
            next[at] = { ...current[at], id: trimmedId };
            return next;
          });
        }
        const edited = before.find((a) => a.id === id);
        const storedId = edited
          ? idAfterEdit(edited, trimmedId, before, store.getAnnotations())
          : id;
        // The row stays the same row, with the focus moving to or in it.
        if (storedId !== id) renameKey(id, storedId);
        showStored(field, storedId);
      }
    },
    [editable, store, renameKey]
  );

  const handleControlClick = useCallback(
    (control: AnnotationAction, id: string) => {
      if (store) {
        // An action whose list breaks a rule of a list (#960: an overlap, an
        // end before its start) changes nothing, with a warning. So does one
        // that changes the seconds of a beat-based annotation without its
        // beats, which the seconds follow, and, where no tempo says where a
        // beat is, any change of its times (#1099).
        const isTempoThere = hasTempo?.() ?? false;
        const changed = isTempoThere ? changedDerivedSeconds : changedBeatBasedAnnotation;
        const refused = { beatBased: null as string | null };
        const problem = updateAnnotationsIfValid(store, (current) => {
          const next = runAnnotationAction(
            current,
            id,
            control,
            annotationListConfigRef.current || {}
          );
          const beatBased = changed(current, next);
          if (beatBased === null) return next;
          refused.beatBased = beatBased;
          return current;
        });
        if (refused.beatBased !== null) {
          console.warn(
            '[waveform-playlist] annotation "' +
              refused.beatBased +
              (isTempoThere
                ? '" is beat-based: its start and end follow its startBeat and endBeat; ' +
                  'change those. '
                : '" is beat-based, and there is no tempo to move its beats by: that needs a ' +
                  'WebAudioProvider, or a MediaElementProvider with a musicalTime. ') +
              'The change is refused.'
          );
        } else if (problem) {
          console.warn(
            '[waveform-playlist] ' + annotationProblemMessage(problem) + ' The change is refused.'
          );
        }
      }
    },
    [store, hasTempo]
  );

  // The row focus is inside (F2, or a click into a field): its fields and
  // buttons are in the Tab order while it is. Held by the row's key: the blur
  // that stores a new id and the focus after it can come with no render in
  // between (Firefox), when the page still shows the old id.
  const [enteredRowKey, setEnteredRowKey] = useState<number | null>(null);

  const handleRowFocus = useCallback((rowKey: number, event: React.FocusEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    const cell = cellOf(target);
    if (cell) setEnteredRowKey(cell === target ? null : rowKey);
  }, []);

  const handleBlur = useCallback((event: React.FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Element | null;
    const leftCell = cellOf(event.target as Element);
    if (leftCell && (!next || !leftCell.contains(next))) setEnteredRowKey(null);
  }, []);

  const gridKeyDown = gridProps?.onKeyDown;
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      const target = event.target as HTMLElement;
      const cell = cellOf(target);
      if (!cell) return;
      const inside = cell !== target;
      // A key of an input method's composition stays in its field: an Escape
      // that reached the page could close the app's modal (#1292).
      if (inside && isComposingKey(event.nativeEvent)) {
        event.stopPropagation();
        return;
      }
      const rowKey = annotationRowKey(event.nativeEvent, inside);
      if (rowKey === 'enter') {
        // A shortcut that goes before the annotation keys keeps F2, as in
        // <daw-annotation-list>.
        if (takesKeyFirst?.(event.nativeEvent)) return;
        // The first that takes focus (a hidden one does not). Its focus enters
        // the row (`handleRowFocus`).
        const entered = Array.from(cell.querySelectorAll<HTMLElement>(ROW_FIELDS)).some((field) => {
          field.focus();
          return field.matches(':focus');
        });
        if (!entered) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (rowKey === 'leave') {
        event.preventDefault();
        event.stopPropagation();
        // Escape cancels the field's edit, as in <daw-annotation-list>: the
        // blur that follows stores nothing.
        if (target.getAttribute('contenteditable') === 'true') cancelledFieldRef.current = target;
        cell.focus();
        return;
      }
      // A key pressed in a field or on a button of the row is theirs.
      if (inside) return;
      gridKeyDown?.(event);
    },
    [gridKeyDown, takesKeyFirst]
  );

  // Without a Tab stop given, the first row is one: the list stays reachable.
  const shownTabStopId = tabStopId ?? annotations[0]?.id ?? null;

  const rowRef = (isActive: boolean, isPlaying: boolean) => {
    if (isActive && isPlaying) return selectedAndPlayingRef;
    if (isActive) return activeAnnotationRef;
    return isPlaying ? playingAnnotationRef : undefined;
  };

  return (
    <Container
      $height={height}
      role={gridProps?.role ?? 'grid'}
      aria-label={gridProps?.['aria-label']}
      onKeyDown={handleKeyDown}
      onFocus={gridProps?.onFocus}
      onBlur={handleBlur}
    >
      {annotations.map((annotation, index) => {
        const isActive = annotation.id === activeAnnotationId;
        const isPlaying = annotation.id === playingAnnotationId;
        return (
          <AnnotationListItem
            key={rowKeys[index]}
            rowKey={rowKeys[index]}
            annotation={annotation}
            index={index}
            isActive={isActive}
            isPlaying={isPlaying}
            isTabStop={annotation.id === shownTabStopId}
            fieldTabIndex={rowKeys[index] === enteredRowKey ? 0 : -1}
            itemRef={rowRef(isActive, isPlaying)}
            editable={fieldsEditable}
            controls={shownControls}
            onAnnotationClick={onAnnotationClick}
            onRowFocus={handleRowFocus}
            onTextEdit={handleTextEdit}
            onIdEdit={handleIdEdit}
            onControlClick={handleControlClick}
            renderAnnotationItem={renderAnnotationItem}
          />
        );
      })}
    </Container>
  );
};

// Memoize to prevent unnecessary remounting when parent re-renders
export const AnnotationText = React.memo(AnnotationTextComponent);
