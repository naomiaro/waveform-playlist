import React, { FunctionComponent, useCallback, useRef, useEffect } from 'react';
import { runAnnotationAction } from '../utils/runAnnotationAction';
import {
  annotationProblemMessage,
  isTickBasedAnnotation,
  updateAnnotationsIfValid,
} from '@waveform-playlist/core';
import styled from 'styled-components';
import type {
  AnnotationData,
  AnnotationAction,
  AnnotationActionOptions,
  RenderAnnotationItemProps,
  AnnotationStore,
} from '@waveform-playlist/core';

interface ContainerProps {
  $height?: number;
}

/** The colour of the active row and of the focus rings (theme: `annotationTextItemActiveColor`). */
const activeColor = (props: { theme?: { annotationTextItemActiveColor?: string } }) =>
  props.theme?.annotationTextItemActiveColor || '#ff9800';
/** That colour at an opacity, as the tints and glows of the active row use it. */
const activeTint = (percent: number) => (props: Parameters<typeof activeColor>[0]) =>
  `color-mix(in srgb, ${activeColor(props)} ${percent}%, transparent)`;

const Container = styled.div<ContainerProps>`
  background: ${(props) => props.theme?.backgroundColor || '#fff'};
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
        : props.theme?.annotationTextItemHoverBackground || 'rgba(0, 0, 0, 0.05)'};
    border-left-color: ${(props) =>
      props.$isActive ? activeColor(props) : props.theme?.borderColor || '#ddd'};
  }

  &:focus-visible {
    outline: 2px solid ${activeColor};
    outline-offset: 2px;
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
  color: ${(props) => props.theme?.textColorMuted || '#666'};
  background: transparent;
  padding: 2px 6px;
  border-radius: 3px;
  min-width: 20px;
  outline: ${(props) =>
    props.$isEditable ? `1px dashed ${props.theme?.borderColor || '#ddd'}` : 'none'};

  &[contenteditable='true']:focus {
    outline: 2px solid ${activeColor};
    background: ${activeTint(10)};
  }
`;

const TimeRange = styled.span`
  font-size: 12px;
  font-weight: 500;
  color: ${(props) => props.theme?.textColorMuted || '#555'};
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
  letter-spacing: 0.5px;
`;

const AnnotationControls = styled.div`
  display: flex;
  gap: 6px;
`;

const ControlButton = styled.button`
  background: ${(props) => props.theme?.surfaceColor || '#f5f5f5'};
  border: 1px solid ${(props) => props.theme?.borderColor || '#ccc'};
  color: ${(props) => props.theme?.textColor || '#333'};
  padding: 4px 8px;
  font-size: 14px;
  cursor: pointer;
  border-radius: 4px;
  transition: all 0.15s ease;

  &:hover {
    background: ${(props) => props.theme?.inputBackground || '#3d3d3d'};
    border-color: ${(props) => props.theme?.textColorMuted || '#999'};
    transform: scale(1.05);
  }

  &:active {
    transform: scale(0.95);
  }
`;

const TIME_FIELDS = ['start', 'end', 'startTick', 'endTick'] as const;

/**
 * The id of an annotation that is tick-based before or after the change and
 * whose times `next` changes, or null.
 */
function changedTickBasedTimes(
  current: readonly AnnotationData[],
  next: readonly AnnotationData[]
): string | null {
  if (next === current) return null;
  const before = new Map(current.map((a) => [a.id, a]));
  for (const a of next) {
    const was = before.get(a.id);
    if (!was || (!isTickBasedAnnotation(was) && !isTickBasedAnnotation(a))) continue;
    if (TIME_FIELDS.some((key) => was[key] !== a[key])) return a.id;
  }
  return null;
}

const AnnotationTextContent = styled.div<{ $isEditable?: boolean }>`
  font-size: 14px;
  line-height: 1.6;
  color: ${(props) => props.theme?.textColor || '#2a2a2a'};
  white-space: pre-wrap;
  word-break: break-word;
  outline: ${(props) =>
    props.$isEditable ? `1px dashed ${props.theme?.borderColor || '#ddd'}` : 'none'};
  padding: ${(props) => (props.$isEditable ? '6px' : '0')};
  border-radius: 3px;
  min-height: 20px;

  &[contenteditable='true']:focus {
    outline: 2px solid ${activeColor};
    background: ${activeTint(10)};
  }
`;

export interface AnnotationTextProps {
  /** What the list draws. */
  annotations: readonly AnnotationData[];
  /** The selected annotation. */
  activeAnnotationId?: string;
  /** The annotation the playhead is in while playing. */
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
   */
  renderAnnotationItem?: (props: RenderAnnotationItemProps) => React.ReactNode;
}

const NO_CONTROLS: AnnotationAction[] = [];

/** A whole number in plain digits: `String()` switches to exponent notation at 1e21. */
const digits = (whole: number): string =>
  whole < 1e21 ? String(whole) : whole.toLocaleString('en-US', { useGrouping: false });

/**
 * m:ss.mmm. The seconds are rounded as they always were,
 * `(seconds % 60).toFixed(3)`; a rounding that reaches 60 carries into the
 * minutes, so 59.9996 s is `1:00.000`, never `0:60.000`. A negative, `NaN` or
 * infinite time is 0.
 */
const formatTime = (seconds: number): string => {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const remainder = safe % 60;
  const rounded = remainder.toFixed(3);
  const carry = Number(rounded) >= 60;
  const minutes = Math.round((safe - remainder) / 60) + (carry ? 1 : 0);
  return `${digits(minutes)}:${(carry ? '0.000' : rounded).padStart(6, '0')}`;
};

const getIconClass = (classString: string) => {
  return classString.replace(/\./g, ' ');
};

const blurOnEnter = (e: React.KeyboardEvent<HTMLElement>) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    e.currentTarget.blur();
  }
};

interface AnnotationListItemProps {
  annotation: AnnotationData;
  index: number;
  isActive: boolean;
  isPlaying: boolean;
  /** Set on the selected and on the playing item, so the list can scroll to them. */
  itemRef?: React.Ref<HTMLDivElement>;
  editable: boolean;
  controls: AnnotationAction[];
  onAnnotationClick?: (annotation: AnnotationData) => void;
  onTextEdit: (index: number, newText: string, field: HTMLElement) => void;
  onIdEdit: (index: number, newId: string, field: HTMLElement) => void;
  onControlClick: (control: AnnotationAction, index: number) => void;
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
  index,
  isActive,
  isPlaying,
  itemRef,
  editable,
  controls,
  onAnnotationClick,
  onTextEdit,
  onIdEdit,
  onControlClick,
  renderAnnotationItem,
}: AnnotationListItemProps) {
  const handleClick = () => onAnnotationClick?.(annotation);
  // The default row: a click in a field that is being edited places the
  // caret, it does not choose the annotation. (The action buttons stop their
  // own clicks.)
  const handleRowClick = (event: React.MouseEvent<HTMLElement>) => {
    const target = event.target as Element | null;
    if (target?.closest?.('[contenteditable="true"]')) return;
    handleClick();
  };

  // Use custom render function if provided
  if (renderAnnotationItem) {
    return (
      <div ref={itemRef} aria-current={isPlaying ? 'true' : undefined}>
        {renderAnnotationItem({
          annotation,
          index,
          isActive,
          isPlaying,
          onClick: handleClick,
          formatTime,
        })}
      </div>
    );
  }

  // Default rendering
  return (
    <AnnotationItem
      ref={itemRef}
      $isActive={isActive}
      $isPlaying={isPlaying}
      aria-current={isPlaying ? 'true' : undefined}
      onClick={handleRowClick}
    >
      <AnnotationHeader>
        <AnnotationInfo>
          <AnnotationIdLabel
            $isEditable={editable}
            contentEditable={editable}
            suppressContentEditableWarning
            onBlur={(e) => onIdEdit(index, e.currentTarget.textContent || '', e.currentTarget)}
            onKeyDown={blurOnEnter}
          >
            {annotation.id}
          </AnnotationIdLabel>
          <TimeRange>
            {formatTime(annotation.start)} - {formatTime(annotation.end)}
          </TimeRange>
        </AnnotationInfo>
        {controls.length > 0 && (
          <AnnotationControls onClick={(e) => e.stopPropagation()}>
            {controls.map((control, idx) => (
              <ControlButton
                key={idx}
                title={control.title}
                onClick={() => onControlClick(control, index)}
              >
                {control.text ? control.text : <i className={getIconClass(control.class || '')} />}
              </ControlButton>
            ))}
          </AnnotationControls>
        )}
      </AnnotationHeader>
      <AnnotationTextContent
        $isEditable={editable}
        contentEditable={editable}
        suppressContentEditableWarning
        onBlur={(e) => onTextEdit(index, e.currentTarget.textContent || '', e.currentTarget)}
        onKeyDown={blurOnEnter}
      >
        {annotation.lines.join('\n')}
      </AnnotationTextContent>
    </AnnotationItem>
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
    (row: HTMLDivElement | null) => {
      if (!row || !shouldScrollToActive) return;
      row.scrollIntoView({
        behavior: 'smooth',
        block: scrollActivePosition,
        container: scrollActiveContainer,
      } as ScrollIntoViewOptions);
    },
    [shouldScrollToActive, scrollActivePosition, scrollActiveContainer]
  );
  useEffect(() => {
    if (activeAnnotationId) scrollRowIntoView(activeAnnotationRef.current);
  }, [activeAnnotationId, scrollRowIntoView]);
  useEffect(() => {
    if (playingAnnotationId) scrollRowIntoView(playingAnnotationRef.current);
  }, [playingAnnotationId, scrollRowIntoView]);

  // The three handlers below are props of every memoized row. They read the
  // list through a ref, so their dependencies (`editable`, `store`) do not
  // change when the active annotation or one annotation does: a change to one
  // annotation (each move of an edge drag) re-renders that annotation's row
  // and not all of them.
  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  // The options an action is called with are only needed when its button is
  // pressed. Read through a ref, a change of them (a link-endpoints or
  // continuous-play toggle) does not give every row a new handler.
  const annotationListConfigRef = useRef(annotationListConfig);
  annotationListConfigRef.current = annotationListConfig;

  /** Show the stored value in a field whose edit was not stored. */
  const showStored = (field: HTMLElement, stored: string | undefined) => {
    if (stored !== undefined && field.textContent !== stored) field.textContent = stored;
  };

  const handleTextEdit = useCallback(
    (index: number, newText: string, field: HTMLElement) => {
      if (!editable) return;
      const id = annotationsRef.current[index]?.id;
      if (store) {
        if (id === undefined) return;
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
    (index: number, newId: string, field: HTMLElement) => {
      if (!editable) return;
      const trimmedId = newId.trim();
      const id = annotationsRef.current[index]?.id;
      if (store) {
        if (id === undefined) return;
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
        const list = store.getAnnotations();
        const renamed = !list.some((a) => a.id === id) && list.some((a) => a.id === trimmedId);
        showStored(field, renamed ? trimmedId : id);
      }
    },
    [editable, store]
  );

  const handleControlClick = useCallback(
    (control: AnnotationAction, index: number) => {
      if (store) {
        const id = annotationsRef.current[index]?.id;
        if (id === undefined) return;
        // An action whose list breaks a rule of a list (#960: an overlap, an
        // end before its start) changes nothing, with a warning. So does one
        // that changes the times of a tick-based annotation: the React editor
        // edits seconds, and a tick-based annotation's seconds follow its
        // ticks (#1099 is editing ticks here).
        const refused = { tickBased: null as string | null };
        const problem = updateAnnotationsIfValid(store, (current) => {
          const next = runAnnotationAction(
            current,
            id,
            control,
            annotationListConfigRef.current || {}
          );
          const tickBased = changedTickBasedTimes(current, next);
          if (tickBased === null) return next;
          refused.tickBased = tickBased;
          return current;
        });
        if (refused.tickBased !== null) {
          console.warn(
            '[waveform-playlist] annotation "' +
              refused.tickBased +
              '" is tick-based: the React editor edits seconds-based annotations only. ' +
              'The change is refused.'
          );
        } else if (problem) {
          console.warn(
            '[waveform-playlist] ' + annotationProblemMessage(problem) + ' The change is refused.'
          );
        }
      }
    },
    [store]
  );

  const rowRef = (isActive: boolean, isPlaying: boolean) => {
    if (isActive && isPlaying) return selectedAndPlayingRef;
    if (isActive) return activeAnnotationRef;
    return isPlaying ? playingAnnotationRef : undefined;
  };

  return (
    <Container $height={height}>
      {annotations.map((annotation, index) => {
        const isActive = annotation.id === activeAnnotationId;
        const isPlaying = annotation.id === playingAnnotationId;
        return (
          <AnnotationListItem
            key={annotation.id}
            annotation={annotation}
            index={index}
            isActive={isActive}
            isPlaying={isPlaying}
            itemRef={rowRef(isActive, isPlaying)}
            editable={fieldsEditable}
            controls={shownControls}
            onAnnotationClick={onAnnotationClick}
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
