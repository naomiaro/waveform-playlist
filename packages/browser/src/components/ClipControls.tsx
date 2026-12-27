import React from 'react';
import { clipControlsText } from '@waveform-playlist/core';
import type { ClipControlsText } from '@waveform-playlist/core';
import { clipFacts } from '@waveform-playlist/engine';
import {
  useArrangement,
  useAudioSettings,
  useClipListWiring,
  useSelectedClipId,
  useZoom,
} from '../contexts/providerContexts';
import { useArrangementTracks } from '../hooks/useArrangementTracks';
import { useViewSnap } from '../hooks/useSnapFunction';
import { ClipControlsPanel } from './ClipControlsPanel';

export interface ClipControlsProps {
  /**
   * The words of the panel (core's `ClipControlsText`). One left out is the
   * English one of `DEFAULT_CLIP_CONTROLS_TEXT`.
   */
  text?: Partial<ClipControlsText>;
}

/**
 * Moves, trims and removes the selected clip without a drag (#1113, WCAG 2.5.7):
 * its name, its start and length to type, a button for each step and one that
 * removes it. A press is one undo step. A step is the `snap` of the
 * `ClipInteractionProvider` or `ClipInteractionOptions` above, or a pixel
 * without one, so place the panel under the same one as the view.
 *
 * `<WaveformEditor>` draws it below the tracks while clips can be dragged; a
 * view built by hand places it itself. Under `WebAudioProvider`.
 */
export const ClipControls: React.FC<ClipControlsProps> = ({ text }) => {
  const { editing } = useClipListWiring();
  const { selectedClipId } = useSelectedClipId();
  const tracks = useArrangementTracks(useArrangement());
  const { sampleRate } = useAudioSettings();
  const { samplesPerPixel } = useZoom();
  const snap = useViewSnap(sampleRate, samplesPerPixel);
  const untitled = clipControlsText(text).untitledTrack;
  const clip = selectedClipId === null ? null : clipFacts(tracks, selectedClipId, untitled);

  return (
    <ClipControlsPanel
      clip={clip}
      text={text}
      onStep={(clipId, action) => editing.begin(snap)?.step(clipId, action)}
      onStart={(clipId, seconds) => editing.begin(snap)?.setStart(clipId, seconds)}
      onLength={(clipId, seconds) => editing.begin(snap)?.setDuration(clipId, seconds)}
      onRemove={editing.remove}
    />
  );
};
