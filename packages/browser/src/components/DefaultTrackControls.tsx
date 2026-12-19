import React, { type ReactNode } from 'react';
import styled from 'styled-components';
import { MIN_TARGET_SIZE, SELECTED_TRACK_LINE_WIDTH } from '@waveform-playlist/core';
import { ButtonGroup, Controls, Header } from '@waveform-playlist/ui-components';
import { useSlidersThatFit } from '../hooks/useSlidersThatFit';
import {
  TrackMenuButton,
  TrackMuteButton,
  TrackName,
  TrackPanSlider,
  TrackSoloButton,
  TrackVolumeSlider,
} from './TrackControlPieces';
import { SELECTED_TRACK_MARK_Z_INDEX } from './visualizationLayout';

/** Width kept for Mute and Solo, which take 84 px side by side in a serif font. */
const BUTTONS_ROOM = 100;

/**
 * The frame of the default panel. It makes room on both sides when a
 * `<TrackReorderGrip />` is rendered beside it (the grip sits at the right
 * edge of the slot, over the panel, and is one target wide). The left side,
 * there to keep the panel centred, gives its room up first: a narrow column
 * keeps Mute and Solo on one line.
 */
const Frame = styled(Controls)`
  *:has(> [data-track-reorder-grip]) > & {
    padding-left: clamp(0px, 100% - ${MIN_TARGET_SIZE + BUTTONS_ROOM}px, ${MIN_TARGET_SIZE}px);
    padding-right: ${MIN_TARGET_SIZE}px;
  }
`;

/** No box of its own: only where the hook looks for the focus. */
const SliderRow = styled.div`
  display: contents;
`;

/** The line of the frame, in CSS pixels (`Controls`). */
const FRAME_LINE_WIDTH = 1;

/**
 * The app's content, measured as one row (0 px high without any). Empty and
 * below the pan slider, it keeps that slider's focus ring off the selected
 * track's line, which is wider than the frame's own. The row with the name
 * gives the room (it is the only one that shrinks); with none left to give, the
 * margin is cut. It is a margin, so the limits of the sliders do not count it.
 */
const ChildrenRow = styled.div<{ $belowPan: boolean }>`
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;

  &:empty {
    margin-bottom: ${({ $belowPan }) =>
      $belowPan ? SELECTED_TRACK_LINE_WIDTH - FRAME_LINE_WIDTH : 0}px;
  }
`;

/**
 * The row with the name keeps the height the slider limits count it with. A
 * slider kept for its focus in a row too low for it is cut, not the name, and
 * the buttons hardly move when it goes: a press that takes the focus away
 * still ends on the button it began on.
 */
const HEADER_STYLE = {
  justifyContent: 'center',
  position: 'relative',
  minHeight: MIN_TARGET_SIZE,
} as const;
// Above the selected track's mark, whose top line would cover its focus ring.
const MENU_ANCHOR_STYLE = {
  position: 'absolute',
  right: 0,
  top: 0,
  zIndex: SELECTED_TRACK_MARK_Z_INDEX + 1,
} as const;

/**
 * The default control panel of a track: its name, the track menu (under a
 * `<SpectrogramProvider>`, for an audio track), mute, solo, volume and pan.
 * It is what `<WaveformTrackControls />` renders when it has no children
 * (#687). It has no remove button and no reorder grip: render
 * `<TrackRemoveButton />` or `<TrackReorderGrip />` beside it for those (both
 * place themselves at an edge of the slot), or compose a panel from the
 * pieces.
 *
 * A row too low for all of it leaves out the pan slider, then the volume
 * slider (core's `trackSliderMinHeights`, as `<daw-editor>` does), so no
 * control and no name is cut.
 *
 * Its children are drawn inside the panel, below the sliders: the place for
 * one more control of your own. Their height counts: at the default 100 px
 * the panel has no free row, so a child takes the pan slider's place (give
 * the row the child's height more to keep both). An element rendered BESIDE
 * the panel is outside it, and the panel fills the slot, so that element is
 * only visible when it positions itself, as the remove button and the grip do.
 *
 * It reads no context itself: the pieces read the track.
 */
export interface DefaultTrackControlsProps {
  /** Drawn inside the panel, below the sliders. Takes its own height from the sliders' room. */
  children?: ReactNode;
}

function DefaultTrackControlsImpl({ children }: DefaultTrackControlsProps) {
  const { fit, panelRef, buttonsRef, volumeRef, panRef, childrenRef } = useSlidersThatFit();
  return (
    <Frame ref={panelRef}>
      <Header style={HEADER_STYLE}>
        <TrackName />
        <span style={MENU_ANCHOR_STYLE}>
          <TrackMenuButton />
        </span>
      </Header>
      <ButtonGroup ref={buttonsRef}>
        <TrackMuteButton />
        <TrackSoloButton />
      </ButtonGroup>
      {fit.volume && (
        <SliderRow ref={volumeRef}>
          <TrackVolumeSlider />
        </SliderRow>
      )}
      {fit.pan && (
        <SliderRow ref={panRef}>
          <TrackPanSlider />
        </SliderRow>
      )}
      <ChildrenRow ref={childrenRef} $belowPan={fit.pan}>
        {children}
      </ChildrenRow>
    </Frame>
  );
}

export const DefaultTrackControls = React.memo(DefaultTrackControlsImpl);
