import {
  VIEWPORT_OVERSCAN,
  MAX_CANVAS_WIDTH,
  calculateViewportBounds,
  clipSourceSamples,
  drawnChannelCount,
  initialViewportWidth,
  type ArrangementTrack,
  type ClipId,
  type ClipSegment,
  type ClipTrack,
  type SpectrogramCanvasRegistration,
  type TimelineAxis,
  type TrackClip,
  type TrackId,
} from '@waveform-playlist/core';
import type {
  CanvasRegistration,
  SpectrogramOrchestrator,
  ViewportBounds,
} from '@dawcore/spectrogram';

/** The clips drawn as spectrograms, and where they are: of the latest render. */
export interface Places {
  readonly tracks: readonly ArrangementTrack[];
  readonly clips: ReadonlyMap<ClipId, { readonly clip: TrackClip; readonly trackId: TrackId }>;
  readonly axis: TimelineAxis;
  readonly mono: boolean;
}

export const isDrawn = ({ renderMode }: Pick<ClipTrack | ArrangementTrack, 'renderMode'>) =>
  (renderMode ?? 'waveform') !== 'waveform';

/** Tells the orchestrator how each track is drawn, of those there are. */
export function syncTracks(
  orchestrator: SpectrogramOrchestrator,
  tracks: readonly ArrangementTrack[],
  before: readonly ArrangementTrack[]
): void {
  const ids = new Set(tracks.map(({ id }) => id));
  for (const { id } of before) if (!ids.has(id)) orchestrator.setTrackSettings(id, null);
  for (const { id, spectrogramConfig: config, spectrogramColorMap: colorMap } of tracks) {
    orchestrator.setTrackSettings(id, { config, colorMap });
  }
}

/** Tells the orchestrator the clips there are; it draws again what looks different. */
export function syncClips(orchestrator: SpectrogramOrchestrator, { clips }: Places): void {
  for (const [clipId, { clip, trackId }] of clips) {
    const { audioBuffer } = clip;
    if (!audioBuffer) continue;
    orchestrator.registerClip({
      clipId,
      trackId,
      audio: audioBuffer,
      get channelData() {
        return Array.from({ length: audioBuffer.numberOfChannels }, (_, channel) =>
          audioBuffer.getChannelData(channel)
        );
      },
      sampleRate: audioBuffer.sampleRate,
      ...clipSourceSamples(clip, audioBuffer.sampleRate),
    });
  }
  // After the others: audio that passes to another clip stays in the workers.
  for (const clipId of orchestrator.registeredClipIds()) {
    if (!clips.get(clipId)?.clip.audioBuffer) orchestrator.unregisterClip(clipId);
  }
}

const converted = new WeakMap<object, readonly ClipSegment[]>();
/**
 * In seconds, from samples of the clip's audio: one list for all the canvases of a clip.
 * The view makes another list for audio at another rate.
 */
function inSeconds(samples: readonly ClipSegment[], sampleRate: number): readonly ClipSegment[] {
  const known = converted.get(samples);
  if (known) return known;
  const segments = samples.map((s) => ({
    ...s,
    start: s.start / sampleRate,
    end: s.end / sampleRate,
  }));
  converted.set(samples, segments);
  return segments;
}

/** A canvas as the orchestrator takes it: its place, track and channels are those of the moment. */
export function canvasOf(
  reg: SpectrogramCanvasRegistration,
  places: () => Places | null,
  viewBounds: () => ViewportBounds
): CanvasRegistration {
  const { clipId, chunkIndex, offsetSamples, durationSamples, segments } = reg;
  const at = () => places()?.clips.get(clipId);
  return {
    canvasId: reg.canvasId,
    canvas: reg.canvas,
    clipId,
    channelIndex: reg.channelIndex,
    chunkIndex,
    widthPx: reg.widthPx,
    heightPx: reg.heightPx,
    onDrawn: reg.onDrawn,
    viewBounds,
    part:
      offsetSamples !== undefined && durationSamples !== undefined
        ? { offsetSamples, durationSamples }
        : undefined,
    get segments() {
      const { sampleRate } = at()?.clip.audioBuffer ?? {};
      return segments && sampleRate ? inSeconds(segments, sampleRate) : undefined;
    },
    get trackId() {
      return at()?.trackId ?? '';
    },
    get mono() {
      const clip = at()?.clip;
      return (
        drawnChannelCount({
          mono: places()?.mono ?? false,
          audioChannels: clip?.audioBuffer?.numberOfChannels ?? 1,
          peaksChannels: clip?.waveformData?.channels,
        }) === 1
      );
    },
    // A trim leaves the audio where it is on the timeline: the part a view draws begins
    // as much later or earlier than the tracks' as it does in the audio.
    get globalPixelOffset() {
      const clip = at()?.clip;
      if (!clip?.audioBuffer) return chunkIndex * MAX_CANVAS_WIDTH;
      const { sampleRate } = clip.audioBuffer;
      const own = clipSourceSamples(clip, sampleRate).offsetSamples;
      const start = clip.start + ((offsetSamples ?? own) - own) / sampleRate;
      const { left } = places()!.axis.clipBox({ start, duration: clip.duration });
      return left + chunkIndex * MAX_CANVAS_WIDTH;
    },
  };
}

/** What a view shows; before its element is known, the range the virtualizer starts from. */
export function boundsOf(element: HTMLElement | null): ViewportBounds {
  const start = element?.scrollLeft ?? 0;
  const width = element?.clientWidth ?? initialViewportWidth();
  const { visibleStart, visibleEnd } = calculateViewportBounds(start, width, VIEWPORT_OVERSCAN);
  return {
    visibleStartPx: start,
    visibleEndPx: start + width,
    bufferStartPx: visibleStart,
    bufferEndPx: visibleEnd,
  };
}
