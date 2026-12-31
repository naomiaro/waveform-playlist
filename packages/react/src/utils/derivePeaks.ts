/**
 * derivePeaks
 *
 * Turns `tracks` into the per-track, per-clip peaks the visualization draws,
 * reusing everything from the previous pass that still applies (#692).
 *
 * Three identities are preserved, because three different things are keyed on
 * them downstream:
 *  - the typed arrays (`ClipPeaks.peaks`): `Channel` redraws its canvas when
 *    they change;
 *  - the `ClipPeaks` object: a memoized clip re-renders when it changes;
 *  - the per-track array: a memoized track row re-renders when it changes.
 *
 * Peak sources, in priority order:
 *   A) `clip.waveformData` — external pre-computed peaks (e.g. BBC audiowaveform)
 *   B) worker-generated WaveformData for `clip.audioBuffer`: of a clip without A,
 *      and with `regeneratePeaks` where core's `peaksToDraw` says so
 *   C) empty peaks — the worker is not done, A does not reach the zoom, or the
 *      clip is a MIDI clip
 *
 * A clip holds seconds. Two rates turn them into samples here:
 *  - the view's (`options.sampleRate`, the provider's): `startSample` and
 *    `durationSamples` of the record, which the pixel math divides by
 *    `samplesPerPixel`;
 *  - the source's (the buffer's, or the pre-computed peaks'): `offsetSamples`
 *    and `sampleRate` of the record, and the slice taken from the peaks.
 *
 * The function does not mutate `previous`; the caller keeps the returned cache
 * and passes it to the next call.
 */

import {
  beatPixels,
  clipPixelWidth,
  clipSourceSamples,
  clipTimelineSamples,
  cutAudioPeaks,
  cutSegmentPeaks,
  drawnChannelCount,
  drawnRows,
  fitPeaksToWidth,
  isMidiClip,
  peaksReachZoom,
  peaksScaleAtZoom,
  peaksToDraw,
  sampleLinePeaks,
  sampleLineZoom,
  usableWaveformData,
  wantsGeneratedPeaks,
} from '@waveform-playlist/core';
import type {
  TrackClip,
  ClipTrack,
  PeakData,
  PixelAtBeat,
  SongTempo,
  ClipId,
  TrackId,
  TimelineAxis,
} from '@waveform-playlist/core';
import type WaveformData from 'waveform-data';
import { extractPeaksFromWaveformDataFull } from '../waveformDataLoader';
import type { ClipPeaks, TrackClipPeaks } from '../WebAudioProvider';
import { clipSpanSamples, drawsClipsAlike } from './axisSamples';
import { warnCoarsePeaks } from './givenPeaks';
import { sameItems } from './sameItems';

export interface DerivePeaksOptions {
  /** Where the clips are drawn, with the view's sample rate. */
  axis: TimelineAxis;
  /** The zoom the peaks are chosen for: core's `firstTempoZoom` of the axis. */
  zoom: number;
  /** The arrangement's (engine's `songTempoOf`): where the notes of a MIDI clip are drawn. */
  tempo: SongTempo;
  mono: boolean;
  /** Peaks are generated for a clip that was given some, too (core's `PeaksView`). */
  regeneratePeaks?: boolean;
  /** False while the view's sample rate is an assumed one, which warns of nothing. Default: true. */
  isRateKnown?: boolean;
  /** Worker-generated waveform data for a buffer, when it is ready. */
  getGeneratedWaveformData: (audioBuffer: AudioBuffer) => WaveformData | undefined;
}

/** What a clip's typed arrays were computed from. */
export interface PeakInputs {
  waveformData: WaveformData | undefined;
  /** What `generated` was made from, and is cut with. */
  audio: AudioBuffer | undefined;
  /** Compared only when it can be drawn (`usesGenerated`). */
  generated: WaveformData | undefined;
  /** The part of the source the clip plays, in samples at `sourceRate`. */
  offsetSamples: number;
  sourceSamples: number;
  /** The rate of the clip's source: its buffer's, else its own peaks', else the view's. */
  sourceRate: number;
  /** The clip on the timeline, in samples at `viewRate` (`clipSpanSamples`). */
  startSample: number;
  durationSamples: number;
  /** The box a cut must fit in (`isFitted`). A move can change its width by one pixel. */
  fitWidth: number | undefined;
  viewRate: number;
  /** Only with even bars, where the pixels of a clip can be of different lengths. */
  axis: TimelineAxis | undefined;
  /** The clip's times in seconds: what the slices are taken from. */
  start: number;
  offset: number;
  duration: number;
  samplesPerPixel: number;
  /** On, and it matters for the clip's own peaks at this zoom. */
  regeneratePeaks: boolean;
  mono: boolean;
  /** Channel count used for empty peaks (path C). */
  fallbackChannels: number;
  isMidi: boolean;
}

/** What `clipPeaksFor` returns: a clip's drawing record and what it was computed from. */
export interface ClipPeaksEntry {
  inputs: PeakInputs;
  /** True when path A was absent or gives way to `generated`, so that matters. */
  usesGenerated: boolean;
  peaks: PeakData;
  /** Where the notes of a MIDI clip are. */
  notes: PlacedNotes | undefined;
  clipPeaks: ClipPeaks;
}

/** The mapping a piano roll is drawn with, and what it was made from. */
interface PlacedNotes {
  readonly clip: TrackClip;
  readonly tempo: SongTempo;
  readonly axis: TimelineAxis;
  readonly pixelAtBeat: PixelAtBeat;
}

/** The same mapping while the clip, the tempo and the zoom are: a piano roll is redrawn for another. */
function placedNotes(
  clip: TrackClip,
  { tempo, axis }: DerivePeaksOptions,
  before: PlacedNotes | undefined
): PlacedNotes | undefined {
  if (!isMidiClip(clip)) return undefined;
  if (before?.clip === clip && before.tempo === tempo && drawsClipsAlike(before.axis, axis)) {
    return before;
  }
  const pixelAtBeat = beatPixels(clip, axis, tempo, axis.clipBox(clip).left);
  return { clip, tempo, axis, pixelAtBeat };
}

export interface PeaksCache {
  readonly clips: ReadonlyMap<ClipId, ClipPeaksEntry>;
  readonly tracks: ReadonlyMap<TrackId, TrackClipPeaks>;
  readonly result: TrackClipPeaks[];
}

export const EMPTY_PEAKS_CACHE: PeaksCache = {
  clips: new Map(),
  tracks: new Map(),
  result: [],
};

/** The view one clip is cut for. */
interface CutView {
  samplesPerPixel: number;
  sampleRate: number;
  mono: boolean;
  /** Width of the box on the timeline. A slice alone includes its last partial pixel. */
  fitWidth?: number;
}

/** Cut in the data's samples. At different rates a whole scale alone drifts
 *  from the ruler, so fit the cut to the view's pixels (#1279). At the closest
 *  zooms it keeps each sample, for the line drawn through them. */
export function extractClipPeaks(
  clip: Pick<TrackClip, 'start' | 'offset' | 'duration'>,
  waveformData: WaveformData,
  view: CutView
): PeakData {
  const dataRate = waveformData.sample_rate;
  const { offsetSamples, durationSamples } = clipSourceSamples(clip, dataRate);
  const { samplesPerPixel, sampleRate } = view;
  const lineZoom = sampleLineZoom(waveformData.scale, samplesPerPixel, sampleRate, dataRate);
  const scale = lineZoom ? 1 : peaksScaleAtZoom(samplesPerPixel, sampleRate, dataRate);
  const peaks = extractPeaksFromWaveformDataFull(
    waveformData,
    scale,
    view.mono,
    offsetSamples,
    // A line with the next sample: it ends on the way there.
    lineZoom ? durationSamples + 1 : durationSamples
  );
  if (!lineZoom && dataRate === view.sampleRate) return peaks;
  const width =
    view.fitWidth ??
    Math.ceil(clipTimelineSamples(clip, view.sampleRate).durationSamples / view.samplesPerPixel);
  if (lineZoom) return sampleLinePeaks(peaks, lineZoom, { played: durationSamples, width });
  return fitPeaksToWidth(peaks, width, durationSamples / scale);
}

/** The slice rule for a clip drawn from its own pre-computed peaks (path A). */
export function extractFromOwnWaveformData(
  clip: Pick<TrackClip, 'start' | 'offset' | 'duration'>,
  waveformData: WaveformData,
  view: CutView
): PeakData | undefined {
  try {
    return extractClipPeaks(clip, waveformData, view);
  } catch (err) {
    console.warn('[waveform-playlist] Failed to extract peaks from waveformData: ' + String(err));
    return undefined;
  }
}

function extractFromGenerated(
  clip: Pick<TrackClip, 'start' | 'offset' | 'duration'>,
  audio: AudioBuffer,
  generated: WaveformData,
  { samplesPerPixel, sampleRate: viewRate, mono, fitWidth: width }: CutView
): PeakData | undefined {
  try {
    const part = clipSourceSamples(clip, audio.sampleRate);
    return cutAudioPeaks(audio, generated, { samplesPerPixel, viewRate, mono, width, ...part });
  } catch (err) {
    console.warn('[waveform-playlist] Failed to extract peaks from cache: ' + String(err));
    return undefined;
  }
}

/** Cut for even bars (core's `cutSegmentPeaks`). `audio`: what `data` was generated from. */
export function extractOnAxis(
  clip: Pick<TrackClip, 'start' | 'offset' | 'duration'>,
  axis: TimelineAxis,
  { data, audio }: { data: WaveformData; audio?: AudioBuffer },
  view: { samplesPerPixel: number; mono: boolean }
): PeakData | undefined {
  try {
    const extract = (offsetSamples: number, durationSamples: number) =>
      extractPeaksFromWaveformDataFull(data, data.scale, view.mono, offsetSamples, durationSamples);
    return cutSegmentPeaks(clip, axis, { peaks: data, audio, extract }, view);
  } catch (err) {
    console.warn('[waveform-playlist] Failed to extract peaks: ' + String(err));
    return undefined;
  }
}

/** The peaks with a row per drawn channel (core's `drawnRows`), so that the
 *  height of a track does not follow what its clips are drawn from. */
export function withDrawnRows(peaks: PeakData, channels: number): PeakData {
  return { ...peaks, data: drawnRows(channels, peaks.data) };
}

function emptyPeaks(inputs: PeakInputs): PeakData {
  // MIDI clips: derive pixel width from the duration in view samples so the clip renders at
  // the correct width instead of zero-width. Audio clips keep the buffer's
  // channel count so the track height does not shift when peaks arrive.
  const pixelLength = inputs.isMidi
    ? (inputs.axis?.clipBox(inputs).width ??
      Math.ceil(inputs.durationSamples / inputs.samplesPerPixel))
    : 0;
  return {
    length: pixelLength,
    data: Array.from({ length: inputs.fallbackChannels }, () => new Int16Array(pixelLength * 2)),
    bits: 16,
  };
}

function sameInputs(a: PeakInputs, b: PeakInputs, usesGenerated: boolean): boolean {
  return (
    a.waveformData === b.waveformData &&
    (!usesGenerated || a.generated === b.generated) &&
    a.offsetSamples === b.offsetSamples &&
    a.sourceSamples === b.sourceSamples &&
    a.sourceRate === b.sourceRate &&
    a.durationSamples === b.durationSamples &&
    a.fitWidth === b.fitWidth &&
    a.viewRate === b.viewRate &&
    a.axis === b.axis &&
    (a.axis === undefined || a.start === b.start) &&
    a.samplesPerPixel === b.samplesPerPixel &&
    a.regeneratePeaks === b.regeneratePeaks &&
    a.mono === b.mono &&
    a.fallbackChannels === b.fallbackChannels &&
    a.isMidi === b.isMidi
  );
}

function computePeaks(inputs: PeakInputs): { peaks: PeakData; usesGenerated: boolean } {
  const { waveformData, audio, generated, samplesPerPixel, mono, axis } = inputs;
  const view = { samplesPerPixel, sampleRate: inputs.viewRate, mono, fitWidth: inputs.fitWidth };
  const { viewRate, regeneratePeaks } = inputs;
  const choice = { samplesPerPixel, viewRate, regeneratePeaks };
  const cutOwn = () => {
    const cut =
      waveformData &&
      (axis
        ? extractOnAxis(inputs, axis, { data: waveformData }, view)
        : extractFromOwnWaveformData(inputs, waveformData, view));
    return cut && withDrawnRows(cut, inputs.fallbackChannels);
  };
  // The worker's are there where they are wanted (`useWaveformDataCache` asks).
  const usesGenerated = wantsGeneratedPeaks(waveformData, choice);
  const drawn = peaksToDraw(waveformData, generated, choice);
  const fromWorker =
    audio && generated && drawn === generated
      ? axis
        ? extractOnAxis(inputs, axis, { data: generated, audio }, view)
        : extractFromGenerated(inputs, audio, generated, view)
      : undefined;
  if (fromWorker) return { peaks: fromWorker, usesGenerated };
  // Own peaks, also when the worker's could not be cut; blank where neither reaches.
  const own = peaksToDraw(waveformData, undefined, choice) ? cutOwn() : undefined;
  return { peaks: own ?? emptyPeaks(inputs), usesGenerated };
}

function sameClipPeaks(
  a: ClipPeaks,
  clip: TrackClip,
  inputs: PeakInputs,
  trackName: string,
  peaks: PeakData,
  notes: PlacedNotes | undefined
): boolean {
  return (
    a.peaks === peaks &&
    a.clipName === clip.name &&
    a.trackName === trackName &&
    a.startSample === inputs.startSample &&
    a.durationSamples === inputs.durationSamples &&
    a.fadeIn === clip.fadeIn &&
    a.fadeOut === clip.fadeOut &&
    a.midiNotes === clip.midiNotes &&
    a.pixelAtBeat === notes?.pixelAtBeat &&
    a.sampleRate === inputs.sourceRate &&
    a.offsetSamples === inputs.offsetSamples &&
    a.sourceSamples === inputs.sourceSamples &&
    a.gain === clip.gain
  );
}

/**
 * One clip's peaks and drawing record, reusing `previous` (the entry of the
 * same clip from the last pass) when nothing it depends on changed. The step
 * `derivePeaks` runs for every clip, exported so that a clip drawn with a
 * trim preview's geometry is computed by the same code (#812).
 */
export function clipPeaksFor(
  clip: TrackClip,
  trackName: string,
  options: DerivePeaksOptions,
  previous?: ClipPeaksEntry
): ClipPeaksEntry {
  const waveformData = usableWaveformData(clip) as WaveformData | undefined;
  const { axis, zoom } = options;
  const viewRate = axis.sampleRate;
  const isEvenBars = axis.timebase === 'beats';
  const sourceRate = clip.audioBuffer?.sampleRate ?? waveformData?.sample_rate ?? viewRate;
  const inSource = clipSourceSamples(clip, sourceRate);
  const onTimeline = clipSpanSamples(clip, axis);
  const channels = drawnChannelCount({
    mono: options.mono,
    audioChannels: clip.audioBuffer?.numberOfChannels,
    peaksChannels: waveformData?.channels,
  });
  // Bars at a whole zoom of the view's own rate keep to the pixels of the audio.
  const isFitted =
    !isEvenBars &&
    (sourceRate !== viewRate ||
      (waveformData !== undefined && waveformData.sample_rate !== viewRate) ||
      !Number.isInteger(zoom) ||
      sampleLineZoom(1, zoom) !== undefined);
  const inputs: PeakInputs = {
    waveformData,
    audio: clip.audioBuffer,
    generated: clip.audioBuffer ? options.getGeneratedWaveformData(clip.audioBuffer) : undefined,
    offsetSamples: inSource.offsetSamples,
    sourceSamples: inSource.durationSamples,
    sourceRate,
    startSample: onTimeline.startSample,
    durationSamples: onTimeline.durationSamples,
    fitWidth: isFitted
      ? clipPixelWidth(onTimeline.startSample, onTimeline.durationSamples, zoom)
      : undefined,
    viewRate,
    axis: isEvenBars ? axis : undefined,
    start: clip.start,
    offset: clip.offset,
    duration: clip.duration,
    samplesPerPixel: zoom,
    regeneratePeaks:
      options.regeneratePeaks === true &&
      waveformData !== undefined &&
      wantsGeneratedPeaks(waveformData, {
        samplesPerPixel: zoom,
        viewRate,
        regeneratePeaks: true,
      }),
    mono: channels === 1,
    fallbackChannels: channels,
    isMidi: Boolean(clip.midiNotes),
  };

  const reusable = previous && sameInputs(previous.inputs, inputs, previous.usesGenerated);
  // With the option on, a clip that has audio is blank only until the worker is done.
  const generating = options.regeneratePeaks && clip.audioBuffer;
  const reaches = !waveformData || peaksReachZoom(waveformData, zoom, viewRate);
  if (!reaches && !generating && !inputs.isMidi && options.isRateKnown !== false) {
    warnCoarsePeaks(waveformData, viewRate, clip, Boolean(clip.audioBuffer));
  }
  const { peaks, usesGenerated } = reusable
    ? { peaks: previous.peaks, usesGenerated: previous.usesGenerated }
    : computePeaks(inputs);

  const notes = placedNotes(clip, options, previous?.notes);

  if (
    previous &&
    reusable &&
    sameClipPeaks(previous.clipPeaks, clip, inputs, trackName, peaks, notes)
  ) {
    return previous;
  }

  return {
    inputs,
    usesGenerated,
    peaks,
    notes,
    clipPeaks: {
      clipId: clip.id,
      clipName: clip.name,
      trackName,
      peaks,
      startSample: inputs.startSample,
      durationSamples: inputs.durationSamples,
      fadeIn: clip.fadeIn,
      fadeOut: clip.fadeOut,
      midiNotes: clip.midiNotes,
      pixelAtBeat: notes?.pixelAtBeat,
      sampleRate: sourceRate,
      offsetSamples: inputs.offsetSamples,
      sourceSamples: inputs.sourceSamples,
      gain: clip.gain,
      isPlaceholder: false,
    },
  };
}

export function derivePeaks(
  tracks: readonly ClipTrack[],
  options: DerivePeaksOptions,
  previous: PeaksCache
): PeaksCache {
  const clips = new Map<string, ClipPeaksEntry>();
  const trackPeaks = new Map<string, TrackClipPeaks>();

  const derived = tracks.map((track) => {
    const clipPeaks = track.clips.map((clip) => {
      const entry = clipPeaksFor(clip, track.name, options, previous.clips.get(clip.id));
      clips.set(clip.id, entry);
      return entry.clipPeaks;
    });
    const before = previous.tracks.get(track.id);
    const stable = sameItems(before, clipPeaks) ? before : clipPeaks;
    trackPeaks.set(track.id, stable);
    return stable;
  });

  return {
    clips,
    tracks: trackPeaks,
    result: sameItems(previous.result, derived) ? previous.result : derived,
  };
}
