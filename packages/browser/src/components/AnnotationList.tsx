import React, { use, useCallback, useMemo } from 'react';
import {
  DEFAULT_ANNOTATION_WIDGET_LABEL,
  takenBeforeAnnotationKeys,
} from '@waveform-playlist/core';
import type { AnnotationAction, RenderAnnotationItemProps } from '@waveform-playlist/core';
import { AnnotationIntegrationContext } from '../AnnotationIntegrationContext';
import {
  useActiveAnnotation,
  useAnnotationOptions,
  useAnnotations,
  usePlaybackControls,
  useAnnotationEdgeEnd,
  usePlayoutAdapterSource,
  useShortcutsEditor,
} from '../contexts/providerContexts';
import { useAnnotationsWithPreview } from '../hooks/useAnnotationsWithPreview';
import { useAnnotationKeyboardControls } from '../hooks/useAnnotationKeyboardControls';
import { warnOnce } from './partWarnings';
import { docsUrl } from '../utils/docsUrl';
import { installCommand } from '../utils/installCommand';

export interface AnnotationListProps {
  /** Height of the list in pixels. Without it the list is at most 200 px high. */
  height?: number;
  /**
   * Buttons shown on each row while the provider's `editable` option is on
   * (delete, split, …). An action is called with the annotation, its index,
   * the annotations and `{ linkEndpoints, continuousPlay }` as the provider
   * has them. Pass an array that keeps its identity: a new one renders every
   * row.
   */
  actions?: AnnotationAction[];
  /**
   * Where a row is put when the list scrolls to it: the selected row when
   * the selection changes, the playing row when playback moves to it.
   * `'none'` for a list that does not follow either. Default: `'center'`.
   */
  scrollActivePosition?: ScrollLogicalPosition | 'none';
  /** Which containers scroll: only the list (`'nearest'`), or the page too (`'all'`). Default: `'nearest'`. */
  scrollActiveContainer?: 'nearest' | 'all';
  /**
   * Draws a row, in place of the default one: called with
   * `{ annotation, index, isActive, isPlaying, onClick, formatTime, fieldTabIndex }`.
   * Give `fieldTabIndex` to each button, field or link of the row: the row is one
   * stop of the list, and F2 moves focus into it. Define the
   * function outside the component (or memoize it): one written inline is a
   * new function on every render of your component and renders every row.
   */
  children?: (item: RenderAnnotationItemProps) => React.ReactNode;
  /**
   * The name of the list, a grid of the annotations (#723). Default:
   * `'Annotations'` (core's `DEFAULT_ANNOTATION_WIDGET_LABEL`).
   */
  'aria-label'?: string;
}

/**
 * The annotation text list, for both providers (#686). Render it anywhere
 * under the provider: below the view, in a sidebar, more than once. It reads
 * everything from the provider (the annotations, the selected and the playing one, the
 * `editable` / `linkEndpoints` / `continuousPlay` options) and writes edits
 * to the provider's annotation store. A click on a row plays the
 * annotation, as a click on its box does.
 *
 * Needs the annotation integration (`<AnnotationProvider>` from
 * `@waveform-playlist/annotations`). Without it, and without annotations, it
 * draws nothing.
 *
 * It renders at every annotation boundary during playback, and the rows are
 * memoized, so everything it hands down except the playing annotation's id
 * keeps its identity across such a render.
 */
export const AnnotationList: React.FC<AnnotationListProps> = ({
  height,
  actions,
  scrollActivePosition = 'center',
  scrollActiveContainer = 'nearest',
  children,
  'aria-label': ariaLabel = DEFAULT_ANNOTATION_WIDGET_LABEL,
}) => {
  const integration = use(AnnotationIntegrationContext);
  const { annotations } = useAnnotations();
  const { editable, linkEndpoints, continuousPlay, shortcuts } = useAnnotationOptions();
  const { activeAnnotationId, playingAnnotationId } = useActiveAnnotation();
  const {
    annotationStore,
    annotationPreview,
    playAnnotation,
    setActiveAnnotationId,
    getScrollContainers,
  } = usePlaybackControls();
  // While an edge is dragged, the times in the list follow it.
  const shownAnnotations = useAnnotationsWithPreview(annotations, annotationPreview);

  // The fourth argument of an action. Memoized: it is a dependency of a
  // handler given to every memoized row.
  const actionOptions = useMemo(
    () => ({ linkEndpoints, continuousPlay }),
    [linkEndpoints, continuousPlay]
  );

  // The list is a grid (#723): its keys act while one of its rows has focus.
  // An end stops where the lane's edge drag stops it.
  const edgeEnd = useAnnotationEdgeEnd();
  const { onKeyDown, onFocus, tabStopId } = useAnnotationKeyboardControls({
    store: annotationStore,
    activeAnnotationId,
    onActiveAnnotationChange: setActiveAnnotationId,
    duration: edgeEnd,
    linkEndpoints,
    editable,
    shortcuts,
    getScrollContainers,
    onPlay: playAnnotation,
  });
  const gridProps = useMemo(
    () => ({ role: 'grid' as const, 'aria-label': ariaLabel, onKeyDown, onFocus }),
    [ariaLabel, onKeyDown, onFocus]
  );
  // The list's row keys (F2) ask what the hook asks for the others.
  const editor = useShortcutsEditor();
  const takesKeyFirst = useCallback(
    (event: KeyboardEvent) => takenBeforeAnnotationKeys(editor, event),
    [editor]
  );
  // Asked at a press: an engine that arrives renders nothing here.
  const adapters = usePlayoutAdapterSource();
  const hasTempo = useCallback(() => (adapters?.tempo() ?? null) !== null, [adapters]);

  if (annotations.length === 0) return null;

  if (!integration) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          '<AnnotationList> draws nothing without the annotation components: ' +
            'install @waveform-playlist/annotations (' +
            installCommand('@waveform-playlist/annotations') +
            ') and render <AnnotationProvider> above it. ' +
            `See: ${docsUrl('react/guides/annotations')}`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
    return null;
  }

  const { AnnotationText } = integration;
  const follows = scrollActivePosition !== 'none';

  return (
    <AnnotationText
      annotations={shownAnnotations}
      activeAnnotationId={activeAnnotationId ?? undefined}
      playingAnnotationId={playingAnnotationId ?? undefined}
      shouldScrollToActive={follows}
      scrollActivePosition={follows ? scrollActivePosition : undefined}
      scrollActiveContainer={scrollActiveContainer}
      editable={editable}
      controls={editable ? actions : undefined}
      annotationListConfig={actionOptions}
      height={height}
      onAnnotationClick={playAnnotation}
      store={annotationStore}
      renderAnnotationItem={children}
      gridProps={gridProps}
      tabStopId={tabStopId}
      takesKeyFirst={takesKeyFirst}
      hasTempo={hasTempo}
    />
  );
};
