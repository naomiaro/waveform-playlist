import React, { use, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { drawnScaleY, isToggleInput, shownTrackName } from '@waveform-playlist/core';
import type {
  DecidedPanLaw,
  PanLaw,
  RenderMode,
  TrackKind,
  TrackId,
} from '@waveform-playlist/core';
import type { MixerChangeOptions } from '@waveform-playlist/engine';
import { warnMisplacedPart } from './partWarnings';
import {
  useMixer,
  useEditorControls,
  useRecordingTrack,
  useSelectedTrackId,
  useTrackUse,
} from '../contexts/providerContexts';
import { SpectrogramIntegrationContext } from '../SpectrogramIntegrationContext';
import {
  UntitledTrackContext,
  useWaveformRows,
  WaveformPartPlaceContext,
  WaveformViewIdentityContext,
} from './waveformLayoutContext';
import {
  createColumnFocus,
  FocusAfterTrackRemoval,
  type ColumnFocus,
} from './FocusAfterTrackRemoval';
import { DefaultTrackControls } from './DefaultTrackControls';
import { ControlSlot, SelectedTrackMark, TracksLayout } from './visualizationLayout';
import { useTrackReorderDrag } from '../providerInternals/useTrackReorderDrag';
import { useStableTemplate } from '../utils/stableTemplate';
import {
  TrackContext,
  TrackControlsSharedContext,
  TrackSlotWiringContext,
  type ReorderRows,
  type TrackContextValue,
  type TrackControlsShared,
  type TrackSlotWiring,
} from './trackContext';

/** Width of the controls column when the part does not say. */
export const DEFAULT_TRACK_CONTROLS_WIDTH = 200;

export interface WaveformTrackControlsProps {
  /**
   * Width of the controls column in pixels. Default 200. The root reads it
   * from the element (the column is its own, beside the scrolling area), so it
   * must be on the part itself.
   */
  width?: number;
  /**
   * The control panel of a track, as a template: it is rendered once per
   * track, inside that track's context, which `useTrack()` and the built-in
   * pieces (`<TrackName />`, `<TrackMuteButton />`, …) read. Default:
   * `<DefaultTrackControls />`.
   */
  children?: ReactNode;
}

/** What the part renders for a track when it has no children. */
const DEFAULT_TEMPLATE = <DefaultTrackControls />;

/** Fills the slot and holds the panel (`data-track-controls`). */
const SLOT_BODY_STYLE = { height: '100%' } as const;

/** An element of the app's, as React tells one: a name with a `-`. */
const isCustomElement = (target: EventTarget): boolean =>
  target instanceof Element && target.localName.includes('-');

interface TrackControlsSlotProps {
  trackId: TrackId;
  index: number;
  kind: TrackKind;
  name: string;
  untitledTrack: string;
  muted: boolean;
  soloed: boolean;
  volume: number;
  pan: number;
  panLaw: PanLaw;
  isSelected: boolean;
  isFirst: boolean;
  isLast: boolean;
  renderMode: RenderMode;
  hasSpectrogram: boolean;
  isRecording: boolean;
  height: number;
  top: number;
  animate: boolean;
  template: ReactNode;
  /** The column's own, the same for its whole life. */
  columnFocus: ColumnFocus;
  /** Stable too: `TrackSlotWiring.measureRows`. */
  measureRows: TrackSlotWiring['measureRows'];
  /** Stable too: `TrackSlotWiring.previewDrop`. */
  previewDrop: TrackSlotWiring['previewDrop'];
  /** Stable too: `TrackSlotWiring.beginDrag`. */
  beginDrag: TrackSlotWiring['beginDrag'];
}

/**
 * One track's slot in the controls column: the height-synced box, the track's
 * context around the template, and the click, focus or change of a slider that
 * selects the track.
 * It is a group named after the track, `aria-current` while it is selected.
 *
 * Memoized, and every prop is a primitive or the template: the column renders
 * on each mixer change (it reads the mixer state), and only the slot whose
 * track changed renders with it. The template is the same object for every
 * slot and across renders (see `useStableTemplate`), so inside a slot that
 * does render React skips every element of it and only the components that
 * read the track's context follow.
 */
function TrackControlsSlotImpl({
  trackId,
  index,
  kind,
  name,
  untitledTrack,
  muted,
  soloed,
  volume,
  pan,
  panLaw,
  isSelected,
  isFirst,
  isLast,
  renderMode,
  hasSpectrogram,
  isRecording,
  height,
  top,
  animate,
  template,
  columnFocus,
  measureRows,
  previewDrop,
  beginDrag,
}: TrackControlsSlotProps) {
  const {
    setTrackMute,
    setTrackSolo,
    setTrackVolume,
    setTrackPan,
    setTrackPanLaw,
    reorderTrack,
    setSelectedTrackId,
  } = useEditorControls();
  const shared = use(TrackControlsSharedContext);

  // The position is read when an action runs, so the actions do not change
  // with it.
  const indexRef = useRef(index);
  indexRef.current = index;

  const actions = useMemo(
    () => ({
      setMuted: (value: boolean, options?: MixerChangeOptions) =>
        setTrackMute(trackId, value, options),
      setSoloed: (value: boolean, options?: MixerChangeOptions) =>
        setTrackSolo(trackId, value, options),
      setVolume: (value: number, options?: MixerChangeOptions) =>
        setTrackVolume(trackId, value, options),
      setPan: (value: number, options?: MixerChangeOptions) => setTrackPan(trackId, value, options),
      setPanLaw: (value: DecidedPanLaw, options?: MixerChangeOptions) =>
        setTrackPanLaw(trackId, value, options),
      select: () => setSelectedTrackId(trackId),
      // The engine clamps the target and ignores a move to the same place.
      moveUp: () => reorderTrack(trackId, indexRef.current - 1),
      moveDown: () => reorderTrack(trackId, indexRef.current + 1),
      setRenderMode: (mode: RenderMode) => shared?.setTrackRenderMode(trackId, mode),
      openSpectrogramSettings: () => shared?.openSpectrogramSettings(trackId),
    }),
    [
      trackId,
      setTrackMute,
      setTrackSolo,
      setTrackVolume,
      setTrackPan,
      setTrackPanLaw,
      setSelectedTrackId,
      reorderTrack,
      shared,
    ]
  );

  const value = useMemo<TrackContextValue>(
    () => ({
      id: trackId,
      kind,
      index,
      name: shownTrackName(name, untitledTrack),
      muted,
      soloed,
      volume,
      pan,
      panLaw,
      renderMode,
      isSelected,
      isFirst,
      isLast,
      hasSpectrogram,
      isRecording,
      ...actions,
    }),
    [
      trackId,
      kind,
      index,
      name,
      untitledTrack,
      muted,
      soloed,
      volume,
      pan,
      panLaw,
      renderMode,
      isSelected,
      isFirst,
      isLast,
      hasSpectrogram,
      isRecording,
      actions,
    ]
  );

  // For a reorder handle inside the panel (`useTrackReorderHandle`): the
  // slot's own element, the node React keys and reorders, is the item
  // that is dragged (#796).
  const elementRef = useRef<HTMLDivElement | null>(null);
  const [isDragSource, setDragSource] = useState(false);
  const wiring = useMemo<TrackSlotWiring>(
    () => ({
      elementRef,
      setDragSource: (isSource) => {
        if (isSource) columnFocus.draggedTrackId = trackId;
        else if (columnFocus.draggedTrackId === trackId) columnFocus.draggedTrackId = null;
        setDragSource(isSource);
      },
      measureRows,
      previewDrop,
      beginDrag,
    }),
    [columnFocus, trackId, measureRows, previewDrop, beginDrag]
  );

  // A press focuses the button it lands on and then clicks: the click finds
  // the track selected, so one press selects once. WebKit gives a pressed
  // button no focus, so the click has to select there, and it is caught on its
  // way down (capture): Remove, the grip, the move buttons, the menu button and
  // an unavailable button stop their click on its way up. A finger on a slider
  // gives neither, and a mouse drag released outside it no click: the change of
  // its value selects there. Not `pointerdown`: a press can be given up, and a
  // scroll can start on a slider.
  //
  // A control's new value must reach its `onChange` before this renders: React
  // writes the old value back into a controlled input it renders, and the
  // change is lost. So it is `onChangeCapture`, which runs in one batch with
  // the control's `onChange` (`onInputCapture` runs and renders before it). The
  // click of a checkbox or a radio button is also its change, so it does not
  // select here: its change does, in `onChangeCapture`, or, when nothing
  // changed, a timer after the event. Not a transition: an async action of the
  // app that is pending holds every transition back.
  const trackUse = useTrackUse();
  const select = () => trackUse.select(trackId);
  // Also for a focus in the track's menu, which is drawn through a portal.
  const onFocus = () => {
    if (elementRef.current) columnFocus.rows.enter(trackId, elementRef.current);
    // The focus of a removed track arrives here: that is no use of this one.
    if (!columnFocus.isMoving) select();
  };

  return (
    <ControlSlot
      ref={elementRef}
      role="group"
      aria-label={value.name}
      aria-current={isSelected ? 'true' : undefined}
      $height={height}
      $top={top}
      $animate={animate}
      $isSelected={isSelected}
      $isDragSource={isDragSource}
      onClickCapture={(e) => {
        if (isToggleInput(e.target)) trackUse.selectAfterEvent(trackId);
        else select();
      }}
      // A slider inside an app's custom element: React's `onChange` does not
      // follow the `input` of an element it does not know.
      onInputCapture={(e) => {
        if (isCustomElement(e.target)) select();
      }}
      onChangeCapture={select}
      onFocus={onFocus}
    >
      <div data-track-controls={trackId} style={SLOT_BODY_STYLE}>
        <TrackSlotWiringContext value={wiring}>
          <TrackContext value={value}>{template}</TrackContext>
        </TrackSlotWiringContext>
      </div>
      {isSelected && <SelectedTrackMark $place="controls" />}
    </ControlSlot>
  );
}

const TrackControlsSlot = React.memo(TrackControlsSlotImpl);

/**
 * The control panels of all tracks, one height-synced slot per track, for the
 * ControlsColumn outside the scroll area: the track-controls part of the view
 * (#685). Its children are the panel of ONE track, a template it renders once
 * per track inside that track's context (#687); without children the panel is
 * `<DefaultTrackControls />`.
 *
 * Memoized (#693): it takes the rows and the layout from the root's rows
 * value, reads the selected track itself, and no time selection, cursor or
 * annotation state, so a selection drag or an active-annotation change during
 * playback does not re-render the panels. It reads the mixer state itself
 * (#768), so a volume or pan step renders this column, the slot of that track
 * and the pieces of that track, and not the root above it.
 */
function WaveformTrackControlsImpl({ children }: WaveformTrackControlsProps) {
  // `<WaveformViewOptions untitledTrack>`, resolved by the root: the clip
  // headers read the same word.
  const untitled = use(UntitledTrackContext);
  const {
    rows: tracks,
    renderModeById,
    trackLayout,
    trackHeightById,
    animateTrackLayout,
    dragSourceTrackId,
    setSettingsModalTrackId,
  } = useWaveformRows('The track controls');
  if (use(WaveformPartPlaceContext) !== 'controls') {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnMisplacedPart(
          '<WaveformTrackControls> is drawn among the tracks, not in the controls column: the root ' +
            'recognises a part by its element type, so it must be a child of the root (a fragment ' +
            'is fine), not wrapped in another component.'
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  const { selectedTrackId } = useSelectedTrackId();
  // The track a take is recorded onto (#812): its slot alone renders when a take starts or ends.
  const { recordingTrackId } = useRecordingTrack();
  const spectrogram = use(SpectrogramIntegrationContext);
  const { trackStates } = useMixer();

  const [columnFocus] = useState(createColumnFocus);
  const columnRef = useRef<HTMLDivElement>(null);
  const viewIdentity = use(WaveformViewIdentityContext);

  // For the reorder handles: the committed order and heights, read when a drag
  // asks, so the slots' wiring does not change with them.
  const rowsRef = useRef({ tracks, trackHeightById });
  rowsRef.current = { tracks, trackHeightById };
  const measureRows = useCallback((): ReorderRows | null => {
    const column = columnRef.current;
    if (!column) return null;
    const ids = rowsRef.current.tracks.map(({ id }) => id);
    return {
      top: column.getBoundingClientRect().top,
      scale: drawnScaleY(column),
      ids,
      heights: ids.map((id) => rowsRef.current.trackHeightById.get(id) ?? 0),
    };
  }, []);

  const { setTrackDragPreview } = useEditorControls();
  const previewDrop = useCallback(
    (trackId: TrackId, toIndex: number | null) =>
      setTrackDragPreview((shown) => {
        if (toIndex !== null) return { trackId, toIndex };
        return shown?.trackId === trackId ? null : shown;
      }),
    [setTrackDragPreview]
  );
  const beginDrag = useTrackReorderDrag();

  // The panels that give way to the dragged one slide with their rows, and back
  // when the drag leaves the tracks in the order it found them (Escape, or a
  // drop at the track's own place). After a drop at another place nothing moves.
  const [lastDrag, setLastDrag] = useState<{ trackId: TrackId; order: string } | null>(null);
  const order = tracks.map(({ id }) => id).join('\n');
  if (
    dragSourceTrackId !== null &&
    (lastDrag?.trackId !== dragSourceTrackId || lastDrag.order !== order)
  ) {
    setLastDrag({ trackId: dragSourceTrackId, order });
  }
  const slides = (trackId: TrackId) =>
    animateTrackLayout && lastDrag?.order === order && lastDrag.trackId !== trackId;

  // `null` and `undefined` both mean "not given".
  const template = useStableTemplate(children ?? DEFAULT_TEMPLATE);

  // The spectrogram integration's value changes with the provider's config
  // and colour map; the slots and the pieces get functions that read the
  // latest one, in a value that changes only when a menu comes or goes.
  const spectrogramRef = useRef(spectrogram);
  spectrogramRef.current = spectrogram;
  const menuAvailable = Boolean(spectrogram?.renderMenuItems);
  const shared = useMemo<TrackControlsShared>(
    () => ({
      menuAvailable,
      menuItems: (args) => spectrogramRef.current?.renderMenuItems?.(args) ?? [],
      setTrackRenderMode: (trackId, mode) =>
        spectrogramRef.current?.setTrackRenderMode(trackId, mode),
      openSpectrogramSettings: (trackId) => {
        if (spectrogramRef.current) setSettingsModalTrackId(trackId);
      },
    }),
    [menuAvailable, setSettingsModalTrackId]
  );

  return (
    <TrackControlsSharedContext value={shared}>
      <TracksLayout
        ref={columnRef}
        $height={trackLayout.totalHeight}
        // A press may lift a panel that is still sliding back.
        onPointerDownCapture={() => setLastDrag(null)}
      >
        {tracks.map((track, trackIndex) => {
          // One entry per track, also while its audio loads (#812): a
          // change made then is kept.
          const state = trackStates[trackIndex];
          return (
            <TrackControlsSlot
              key={track.id}
              trackId={track.id}
              index={trackIndex}
              kind={track.kind}
              name={state.name}
              untitledTrack={untitled}
              muted={state.muted}
              soloed={state.soloed}
              volume={state.volume}
              pan={state.pan}
              panLaw={state.panLaw}
              isSelected={track.id === selectedTrackId}
              isFirst={trackIndex === 0}
              isLast={trackIndex === tracks.length - 1}
              renderMode={renderModeById.get(track.id) ?? 'waveform'}
              hasSpectrogram={spectrogram !== null && track.kind !== 'midi'}
              isRecording={track.id === recordingTrackId}
              height={trackHeightById.get(track.id) ?? 0}
              top={trackLayout.topById.get(track.id) ?? 0}
              // `top` is animated while a drag preview is live and, for the
              // panels that slide back, in the 200 ms after it that the
              // waveform rows keep, or up to a press in the column. Never for
              // the slot that was dragged, nor after a drop at another place
              // (#796): dnd-kit copies a slot's
              // computed `transition` when it lifts it, and the slot's own
              // applies again when dnd-kit releases it: a `top` transition on
              // at either moment animated between the slot's column position
              // and dnd-kit's viewport one (a released slot appeared ~300 px
              // away; a slot lifted soon after a drop flew in from ~400 px).
              animate={slides(track.id)}
              template={template}
              columnFocus={columnFocus}
              measureRows={measureRows}
              previewDrop={previewDrop}
              beginDrag={beginDrag}
            />
          );
        })}
      </TracksLayout>
      <FocusAfterTrackRemoval
        tracks={tracks}
        columnFocus={columnFocus}
        columnRef={columnRef}
        getTimeline={viewIdentity?.getScrollContainer}
      />
    </TrackControlsSharedContext>
  );
}

export const WaveformTrackControls = React.memo(WaveformTrackControlsImpl);
