import {
  clipSourceSamples,
  drawnChannelCount,
  trackSpectrogramConfig,
  type TrackClip,
  type ClipId,
  type ClipSegment,
  type ClipTrack,
  type ColorMapValue,
  type SpectrogramConfig,
} from '@waveform-playlist/core';
import { channelData, type AudioKeyOf } from './audioRegistration';
import type { CanvasRegistry, RegisteredCanvas, ViewCanvases } from './canvasRegistry';
import type { DrawJob } from './drawOrder';
import {
  extractChunkNumber,
  infoOf,
  resolveClipRange,
  resolveRenderMode,
} from './spectrogram-helpers';

/** What the canvases of a job are drawn from, and how. */
export interface Picture {
  clipId: ClipId;
  /** The key the clip's audio is registered under: one per AudioBuffer. */
  audioKey: string;
  channelDataArrays: Float32Array[];
  sampleRate: number;
  offsetSamples: number;
  durationSamples: number;
  /** The clip's stretches on even bars, in samples of the buffer. */
  segments: readonly ClipSegment[] | undefined;
  mono: boolean;
  config: SpectrogramConfig;
  colorMap: ColorMapValue;
  samplesPerPixel: number;
  viewSampleRate: number;
  devicePixelRatio: number;
}

/** Canvases of a clip in one view that show the same part of it. */
export interface PaintJob extends DrawJob {
  readonly picture: Picture;
  /** The canvases of each of `chunks`: one per channel that has registered it. */
  readonly canvases: ReadonlyArray<readonly RegisteredCanvas[]>;
}

type IsWaiting = (canvas: RegisteredCanvas) => boolean;

/** The jobs of the canvases that wait. */
export type PaintPlan = (isWaiting: IsWaiting) => PaintJob[];

/** What a render of the provider says of every clip. */
export interface PaintSettings {
  tracks: readonly ClipTrack[];
  registry: CanvasRegistry;
  audioKeyOf: AudioKeyOf;
  config: SpectrogramConfig | undefined;
  colorMap: ColorMapValue | undefined;
  mono: boolean;
  samplesPerPixel: number;
  viewSampleRate: number;
  devicePixelRatio: number;
  /** The pixel a clip's box begins on now, drawn from a sample of its audio on. */
  leftOf: (clipId: ClipId, sampleRate: number, offsetSamples: number) => number;
  /** The scrolling element of the provider's first view, for a view without a getter. */
  firstContainer: () => HTMLElement | null;
}

export const planPaint =
  (settings: PaintSettings): PaintPlan =>
  (isWaiting) => {
    const containerOf = containersOf(settings.firstContainer);
    return settings.tracks.flatMap((track) => {
      if (resolveRenderMode(track.renderMode) === 'waveform') return [];
      const look = {
        config: trackSpectrogramConfig(settings.config, track.spectrogramConfig),
        colorMap: track.spectrogramColorMap ?? settings.colorMap ?? 'viridis',
      };
      return track.clips.flatMap((clip) =>
        [...(settings.registry.viewsOf(clip.id)?.values() ?? [])].flatMap((view) =>
          jobsOfView(settings, clip, look, view, containerOf(view), isWaiting)
        )
      );
    });
  };

function jobsOfView(
  settings: PaintSettings,
  clip: TrackClip,
  look: Pick<Picture, 'config' | 'colorMap'>,
  view: ViewCanvases,
  container: DrawJob['container'],
  isWaiting: IsWaiting
): PaintJob[] {
  const { audioBuffer } = clip;
  if (!audioBuffer) return [];
  // One spectrogram per channel the waveform is drawn with.
  const channelCount = drawnChannelCount({
    mono: settings.mono,
    audioChannels: audioBuffer.numberOfChannels,
    peaksChannels: clip.waveformData?.channels,
  });
  const mono = channelCount === 1;
  const waiting = [...view.channels]
    .filter(([channel]) => channel < (mono ? 1 : audioBuffer.numberOfChannels))
    .flatMap(([, { canvasIds }]) => canvasIds.map((id) => settings.registry.canvasOf(id)!))
    .filter(isWaiting);
  if (waiting.length === 0) return [];

  const { sampleRate } = audioBuffer;
  const sourceRange = clipSourceSamples(clip, sampleRate);
  const channelDataArrays = channelData(audioBuffer);
  return byPart(waiting, sourceRange).map(({ part, canvases }) => {
    const picture: Picture = {
      clipId: clip.id,
      audioKey: settings.audioKeyOf(audioBuffer),
      channelDataArrays,
      sampleRate,
      offsetSamples: part.offsetSamples,
      durationSamples: part.durationSamples,
      segments: part.segments,
      mono,
      ...look,
      samplesPerPixel: settings.samplesPerPixel,
      viewSampleRate: settings.viewSampleRate,
      devicePixelRatio: settings.devicePixelRatio,
    };
    const left = () => settings.leftOf(clip.id, sampleRate, part.offsetSamples);
    return makeJob(picture, canvases, { left, container }, isWaiting);
  });
}

type Part = ReturnType<typeof resolveClipRange>;

/**
 * The canvases by the part of the audio each registered with: a view draws a
 * trim being dragged before the tracks have it (#812), and one channel can have
 * its canvases for the new part before the other.
 */
function byPart(
  canvases: readonly RegisteredCanvas[],
  sourceRange: Parameters<typeof resolveClipRange>[0]
): Array<{ part: Part; canvases: RegisteredCanvas[] }> {
  const groups: Array<{ part: Part; canvases: RegisteredCanvas[] }> = [];
  for (const canvas of canvases) {
    const part = resolveClipRange(sourceRange, canvas);
    const group = groups.find((other) => isSamePart(other.part, part));
    if (group) group.canvases.push(canvas);
    else groups.push({ part, canvases: [canvas] });
  }
  return groups;
}

const isSamePart = (a: Part, b: Part) =>
  a.offsetSamples === b.offsetSamples &&
  a.durationSamples === b.durationSamples &&
  a.segments === b.segments;

function makeJob(
  picture: Picture,
  registered: readonly RegisteredCanvas[],
  place: Pick<DrawJob, 'left' | 'container'>,
  isWaiting: IsWaiting
): PaintJob {
  const byChunk = new Map<number, RegisteredCanvas[]>();
  for (const canvas of registered) {
    const chunk = extractChunkNumber(canvas.canvasId);
    const own = byChunk.get(chunk);
    if (own) own.push(canvas);
    else byChunk.set(chunk, [canvas]);
  }
  // By chunk number: the channels register one after the other, so one can have
  // more canvases than another, or the same in another order (#562).
  const canvases = [...byChunk.values()];
  return {
    ...place,
    picture,
    chunks: infoOf(canvases.map(([canvas]) => canvas)),
    canvases,
    isWaiting: (index) => canvases[index].some(isWaiting),
  };
}

/**
 * The view's own element (its getter, read at each draw: a canvas registers
 * before its view's element may be known), else the provider's first view. One
 * function for all the clips of a view: `DrawOrder` measures each once.
 */
function containersOf(firstContainer: () => HTMLElement | null) {
  const containers = new Map<() => HTMLElement | null, () => HTMLElement | null>();
  return ({ getScrollContainer: own }: ViewCanvases) => {
    if (!own) return firstContainer;
    const container = containers.get(own) ?? (() => own() ?? firstContainer());
    containers.set(own, container);
    return container;
  };
}
