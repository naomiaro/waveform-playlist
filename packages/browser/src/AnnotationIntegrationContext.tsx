import { createContext, use } from 'react';
import { docsUrl } from './utils/docsUrl';
import { installCommand } from './utils/installCommand';
import type {
  AnnotationData,
  AnnotationAction,
  AnnotationStore,
  AnnotationActionOptions,
  RenderAnnotationItemProps,
  TakesKeyFirst,
} from '@waveform-playlist/core';

/**
 * Props the browser package passes to the AnnotationText component.
 * Mirrors what `AnnotationList` actually uses.
 */
export interface AnnotationTextIntegrationProps {
  annotations: readonly AnnotationData[];
  /** The selected annotation. */
  activeAnnotationId?: string;
  /** The annotation the playhead is in while playing. */
  playingAnnotationId?: string;
  shouldScrollToActive?: boolean;
  scrollActivePosition?: ScrollLogicalPosition;
  scrollActiveContainer?: 'nearest' | 'all';
  editable?: boolean;
  controls?: AnnotationAction[];
  annotationListConfig?: AnnotationActionOptions;
  height?: number;
  /** A click on a row (not in a field being edited, not on an action button). */
  onAnnotationClick?: (annotation: AnnotationData) => void;
  /** Where the list's edits are written: the provider's annotation store. */
  store?: AnnotationStore;
  renderAnnotationItem?: (props: RenderAnnotationItemProps) => React.ReactNode;
  /**
   * The list is a grid (#723): put these on the element that holds the rows;
   * its `onKeyDown` gets the keys pressed on a row (not in a row's field),
   * and its `onFocus` every focus inside the list (it moves focus on when the
   * focused annotation is removed).
   * Each row is a `row` holding one `gridcell`, the element that takes focus,
   * with `aria-selected` and `data-annotation-id`.
   */
  gridProps?: {
    role: 'grid';
    'aria-label': string;
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
    onFocus: (event: React.FocusEvent<HTMLElement>) => void;
  };
  /** The annotation whose row is the list's Tab stop (`tabIndex` 0; the others -1). */
  tabStopId?: string | null;
  /**
   * Whether a shortcut of this provider goes before the list's own keys (an
   * app's shortcut, Stop while playing or recording): ask it before acting on a key that
   * `gridProps.onKeyDown` does not handle (F2). Keeps its identity.
   */
  takesKeyFirst?: TakesKeyFirst;
  /**
   * Whether there is a tempo that says where a tick is, asked when an action
   * button is pressed. While there is one, a button may change `startTick` and
   * `endTick`, and a change of only the seconds of a tick-based annotation is
   * refused, since they follow the ticks. Without one, or without this
   * function, any change of a tick-based annotation's times is refused.
   */
  hasTempo?: () => boolean;
}

/**
 * Props the browser package passes to the AnnotationBox component.
 * Mirrors what `WaveformAnnotationBoxes` actually uses.
 */
export interface AnnotationBoxIntegrationProps {
  annotationId: string;
  annotationIndex: number;
  startPosition: number;
  endPosition: number;
  label?: string;
  color?: string;
  /** The box is the selected annotation's. */
  isActive?: boolean;
  /** The playhead is in the box's annotation while playing. */
  isPlaying?: boolean;
  onClick?: () => void;
  editable?: boolean;
  /**
   * A finger drags an edge only after a hold (`touchOptimized` of
   * `ClipInteractionOptions`): give the edges core's `TOUCH_HOLD_ACTION` as
   * their `touch-action`, so a swipe that starts on one scrolls, and `none`
   * without it.
   */
  touchOptimized?: boolean;
  /**
   * The box is an `option` of the lane's listbox (#723): `0` on the box that
   * is the lane's Tab stop, `-1` on the others. Put it, with
   * `role="option"`, `aria-selected={isActive}` and
   * `data-annotation-id={annotationId}`, on the element that takes focus.
   */
  tabIndex?: 0 | -1;
  /** The box's accessible name (`aria-label`): its label and its time range. */
  accessibleName?: string;
}

/**
 * What makes the lane a listbox (#723). Spread it onto the element that
 * holds the boxes; its `onKeyDown` handles the lane's keys, and its
 * `onFocus` moves focus on when the focused annotation is removed.
 */
export interface AnnotationLaneWidgetProps {
  role: 'listbox';
  'aria-orientation': 'horizontal';
  'aria-label': string;
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  onFocus: (event: React.FocusEvent<HTMLElement>) => void;
}

/**
 * Props the browser package passes to the AnnotationBoxesWrapper component.
 * Mirrors what `WaveformAnnotationBoxes` actually uses.
 */
export interface AnnotationBoxesWrapperIntegrationProps {
  children?: React.ReactNode;
  height?: number;
  width?: number;
  /** Spread onto the element that holds the boxes (see `AnnotationLaneWidgetProps`). */
  widgetProps?: AnnotationLaneWidgetProps;
}

/**
 * Interface for annotation integration provided by @waveform-playlist/annotations.
 *
 * The browser package defines what its views need, and the optional annotations
 * package provides it via <AnnotationProvider>.
 */
export interface AnnotationIntegration {
  // Parser functions
  parseAeneas: (data: unknown) => AnnotationData;
  serializeAeneas: (annotation: AnnotationData) => unknown;

  // The components browser's own views draw (typed with the props it passes).
  // The checkboxes and the download button are not here: the app renders
  // those itself, from @waveform-playlist/annotations.
  AnnotationText: React.ComponentType<AnnotationTextIntegrationProps>;
  AnnotationBox: React.ComponentType<AnnotationBoxIntegrationProps>;
  AnnotationBoxesWrapper: React.ComponentType<AnnotationBoxesWrapperIntegrationProps>;
}

export const AnnotationIntegrationContext = createContext<AnnotationIntegration | null>(null);

/**
 * Hook to access annotation integration provided by @waveform-playlist/annotations.
 * Throws if used without <AnnotationProvider> wrapping the component tree.
 *
 * Follows the Kent C. Dodds pattern:
 * https://kentcdodds.com/blog/how-to-use-react-context-effectively
 */
export function useAnnotationIntegration(): AnnotationIntegration {
  const context = use(AnnotationIntegrationContext);
  if (!context) {
    throw new Error(
      'useAnnotationIntegration must be used within <AnnotationProvider>. ' +
        'Install @waveform-playlist/annotations (' +
        installCommand('@waveform-playlist/annotations') +
        ') and wrap your app with <AnnotationProvider>. ' +
        `See: ${docsUrl('react/guides/annotations')}`
    );
  }
  return context;
}
