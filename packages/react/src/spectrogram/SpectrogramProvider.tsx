import type { ClipId, TrackId } from '@waveform-playlist/core';
import React, { useState, useEffect, useRef, useCallback, useMemo, type ReactNode } from 'react';
import {
  MAX_CANVAS_WIDTH,
  clipSourceSamples,
  firstTempoZoom,
  segmentPosition,
  type ClipSegment,
  changeTrackView,
  type SpectrogramConfig,
  type ColorMapValue,
  type RenderMode,
  type ArrangementTrack,
  type SpectrogramCanvasRegistration,
  type TimelineAxis,
  type TrackClip,
  drawnChannelCount,
  trackSpectrogramConfig,
} from '@waveform-playlist/core';
import {
  getColorMap,
  getFrequencyScale,
  createSpectrogramWorkerPool,
  clipErrorAction,
  clipAudioChanges,
  type SpectrogramWorkerApi,
} from '@dawcore/spectrogram';
import {
  extractChunkNumber,
  chunksOfChannels,
  indicesOfChunks,
  computeChunkSampleRange,
  resolveRenderMode,
  buildConfigKey,
  mapsDiffer,
  registeredClipRange,
  resolveClipRange,
  type RegisteredAudioRange,
} from './spectrogram-helpers';
import { DrawOrder } from './drawOrder';
import { CanvasRegistry, type ViewCanvases } from './canvasRegistry';

// Replaced by bundlers; read inside `try` where there is none (no bundler).
declare const process: { env: { NODE_ENV?: string } };
import {
  createAudioKeyOf,
  spectrogramAudio,
  clipAudioKeys,
  channelData,
} from './audioRegistration';
import { useStableByContent } from './useStableByContent';
import { docsUrl } from '../utils/docsUrl';
import { spectrogramMenuItems } from './components';
import { SpectrogramSettingsModal } from './components';
import { SpectrogramIntegrationContext, type SpectrogramIntegration } from '../web-audio';
import { usePlaybackControls, useAudioSettings, useTimelineAxis } from '../index';
import { callPastAdapter } from '@waveform-playlist/engine';
import { useArrangement, useTimeline } from '../web-audio';
import { useBeatsAndBars, useDevicePixelRatio } from '../ui/index';

export interface SpectrogramProviderProps {
  config?: SpectrogramConfig;
  colorMap?: ColorMapValue;
  /** Number of Web Workers for parallel FFT computation. Defaults to 2 (one per stereo channel). */
  workerPoolSize?: number;
  children: ReactNode;
}

export const SpectrogramProvider: React.FC<SpectrogramProviderProps> = ({
  config,
  colorMap,
  workerPoolSize,
  children,
}) => {
  // By content: the guide writes `config={{ … }}` inline (#821).
  const spectrogramConfig = useStableByContent(config);
  const spectrogramColorMap = useStableByContent(colorMap);
  const { mono, sampleRate: viewSampleRate } = useAudioSettings();
  const axis = useTimelineAxis();
  const { tempos } = useBeatsAndBars().musicalTime;
  // For a clip without `segments`, whose song has one tempo: on even bars not the zoom at 120 bpm.
  const samplesPerPixel = firstTempoZoom(axis, tempos);
  const { tracks } = useTimeline();
  const { getScrollContainers } = usePlaybackControls();
  // The ratio the view's canvases are sized for: the app provider's
  // DevicePixelRatioProvider, which this provider sits under (#998).
  const devicePixelRatio = useDevicePixelRatio();
  // The owner of each track's render mode, spectrogram config and colour map
  // (#814): the setters below change the track, and everything here reads it.
  const arrangement = useArrangement();

  // OffscreenCanvas registry for worker-rendered spectrograms: by clip, then
  // by view (its number, 0 without one), then by channel. One clip drawn in
  // two views has a set of canvases in each (#803).
  const spectrogramCanvasRegistryRef = useRef(new CanvasRegistry());
  // The development warning for a canvas id registered twice is said once.
  const warnedDuplicateIdRef = useRef(false);
  // The height each canvas registered with, by canvas id. The row height is an
  // option of the view (#689), so this provider, which sits above the views,
  // learns it from the canvases: a view draws at its own height, and in
  // "both" mode a canvas is half a row tall.
  const canvasHeightsRef = useRef<Map<string, number>>(new Map());
  // The range of the audio each canvas registered with, by canvas id: the view
  // draws a trim being dragged before the tracks have it (#812), so a clip is
  // rendered for the range its canvases were drawn for, not the track's. Kept
  // only as part of the registration and never written anywhere else.
  const canvasRangesRef = useRef<Map<string, RegisteredAudioRange>>(new Map());
  // `onDrawn` of each canvas that has not had it called, by canvas id.
  const onDrawnRef = useRef<Map<string, () => void>>(new Map());
  const [spectrogramCanvasVersion, setSpectrogramCanvasVersion] = useState(0);

  // Spectrogram refs
  const prevSpectrogramConfigRef = useRef<Map<string, string>>(new Map());
  const spectrogramWorkerRef = useRef<SpectrogramWorkerApi | null>(null);
  const spectrogramGenerationRef = useRef(0);
  const prevCanvasVersionRef = useRef(0);
  const prevDevicePixelRatioRef = useRef(devicePixelRatio);
  const prevViewSampleRateRef = useRef(viewSampleRate);
  // The audio key of each clip at the last run: a clip whose buffer is
  // replaced under the same id is drawn again.
  const prevClipAudioRef = useRef<ReadonlyMap<string, string | null>>(new Map());
  // The clips the latest pass set out to draw and has not finished, with the
  // views each is unfinished in. A newer pass replaces it (a new look, a
  // canvas registered, a new ratio) and draws these too, or what the replaced
  // pass was asked to draw is lost. Per view: a clip drawn in one view and
  // not yet in another is unfinished (#803).
  const unfinishedRef = useRef<ReadonlyMap<string, ReadonlySet<number>>>(new Map());
  // The clips and the axis of the latest render, read before each draw: a clip
  // can move while a pass runs.
  const placesRef = useRef<{ clips: ReadonlyMap<ClipId, TrackClip>; axis: TimelineAxis } | null>(
    null
  );
  // Asks the latest pass to stop its draw when that holds up the screen.
  const stopForScreenRef = useRef(() => {});
  // One key per AudioBuffer: clips that share a buffer share its registration.
  const [audioKeyOf] = useState(createAudioKeyOf);

  // The one place the pool is made: lazily, on the first need. The pool is
  // created once; a later workerPoolSize applies only to a pool made after a
  // cleanup terminated this one.
  const ensureWorkerPool = useCallback((): SpectrogramWorkerApi | null => {
    if (spectrogramWorkerRef.current) return spectrogramWorkerRef.current;
    try {
      const pool = createSpectrogramWorkerPool(
        () =>
          new Worker(new URL('@dawcore/spectrogram/worker/spectrogram.worker', import.meta.url), {
            type: 'module',
          }),
        workerPoolSize
      );
      spectrogramWorkerRef.current = pool;
      return pool;
    } catch (err) {
      console.warn(
        `[waveform-playlist] Spectrogram Web Worker unavailable: ${err instanceof Error ? err.message : String(err)}`
      );
      return null;
    }
  }, [workerPoolSize]);

  // Terminate the pool in every cleanup: an unmount, and also when React keeps
  // the component and runs its effects again (a hidden <Activity> shown again,
  // StrictMode). What the pool held goes with it; the effects below ask the
  // next pool what it holds (#821).
  useEffect(() => {
    return () => {
      spectrogramWorkerRef.current?.terminate();
      spectrogramWorkerRef.current = null;
    };
  }, []);

  // Pre-register with the pool the audio of every clip on a track that draws a
  // spectrogram, once per buffer, and release what no such clip uses any more.
  // The pool is the one owner of what it holds (`registeredAudioClipIds`).
  // Not gated on the playlist's isReady: a track whose audio is decoded draws
  // while others still load, and its FFT requests would carry its audio.
  useEffect(() => {
    const wanted = spectrogramAudio(tracks, audioKeyOf);
    // Nothing wanted and no pool yet: nothing to release, and no pool to make.
    const pool = wanted.size > 0 ? ensureWorkerPool() : spectrogramWorkerRef.current;
    if (!pool) return;

    const held = new Set(pool.registeredAudioClipIds());
    for (const [key, buffer] of wanted) {
      if (!held.has(key)) pool.registerAudioData(key, channelData(buffer), buffer.sampleRate);
    }
    for (const key of held) {
      if (!wanted.has(key)) pool.unregisterAudioData(key);
    }
  }, [tracks, audioKeyOf, ensureWorkerPool]);

  // Main spectrogram computation effect
  useEffect(() => {
    if (tracks.length === 0) return;
    const clips = new Map(tracks.flatMap((track) => track.clips.map((clip) => [clip.id, clip])));
    placesRef.current = { clips, axis };

    const currentKeys = new Map<string, string>();
    tracks.forEach((track) => {
      const mode = resolveRenderMode(track.renderMode);
      if (mode === 'waveform') return;
      const cfg = trackSpectrogramConfig(spectrogramConfig, track.spectrogramConfig);
      const cm = track.spectrogramColorMap ?? spectrogramColorMap;
      currentKeys.set(track.id, buildConfigKey({ mode, cfg, cm, mono }));
    });

    const prevKeys = prevSpectrogramConfigRef.current;
    const configChanged = mapsDiffer(prevKeys, currentKeys);

    const canvasVersionChanged = spectrogramCanvasVersion !== prevCanvasVersionRef.current;
    prevCanvasVersionRef.current = spectrogramCanvasVersion;
    // A new ratio: the view resized its canvases, and the worker resizes the
    // transferred bitmaps from the ratio it is sent, so every one is drawn again.
    const ratioChanged = devicePixelRatio !== prevDevicePixelRatioRef.current;
    prevDevicePixelRatioRef.current = devicePixelRatio;
    // A late-arriving real AudioContext rate (useEngineLifetime supplies it
    // after first render) rescales every pixel-derived position, so registered
    // canvases are drawn again.
    const sampleRateChanged = viewSampleRate !== prevViewSampleRateRef.current;
    prevViewSampleRateRef.current = viewSampleRate;
    // Clips with canvases whose audio is new (a buffer replaced under the same
    // clip id, or audio that arrived after the canvases): drawn again, as the
    // orchestrator's registerClip does (#1003). A clip not seen before is
    // drawn by its canvases' registration, not here.
    const clipAudio = clipAudioKeys(tracks, audioKeyOf);
    const audioChanged = new Set(
      clipAudioChanges(prevClipAudioRef.current, clipAudio).replaced.filter((clipId) =>
        spectrogramCanvasRegistryRef.current.hasClip(clipId)
      )
    );
    prevClipAudioRef.current = clipAudio;

    // Nothing new to draw: the pass in flight, if any, goes on. A render that
    // changes nothing here (a mixer move gives new tracks) must not restart it.
    // A clip that has moved can need the draw under way to stop for the screen.
    if (
      !configChanged &&
      !canvasVersionChanged &&
      !ratioChanged &&
      !sampleRateChanged &&
      audioChanged.size === 0
    ) {
      stopForScreenRef.current();
      return;
    }
    const unfinished = unfinishedRef.current;

    if (configChanged) {
      prevSpectrogramConfigRef.current = currentKeys;
    }

    const generation = ++spectrogramGenerationRef.current;

    const workerApi = ensureWorkerPool();
    if (!workerApi) return;
    // Tell the worker to abort any in-flight FFT from previous generations
    workerApi.abortGeneration(generation);

    // Every clip of a track whose look changed or whose canvases registered
    // (or, at a new ratio, have canvases).
    // A clip whose FFT the worker already has costs a cache hit, not an FFT.
    const clipsToRender: Array<{
      clipId: ClipId;
      /** The view these canvases are in (`viewKey`), and its canvases. */
      viewKey: number;
      view: ViewCanvases;
      /** The key the clip's audio is registered under: one per AudioBuffer. */
      audioKey: string;
      channelDataArrays: Float32Array[];
      config: SpectrogramConfig;
      sampleRate: number;
      offsetSamples: number;
      durationSamples: number;
      /** The clip's stretches on even bars, in samples of the buffer. */
      segments: readonly ClipSegment[] | undefined;
      monoFlag: boolean;
      colorMap: ColorMapValue;
    }> = [];

    tracks.forEach((track) => {
      const mode = resolveRenderMode(track.renderMode);
      if (mode === 'waveform') return;

      const trackConfigChanged =
        configChanged && currentKeys.get(track.id) !== prevKeys.get(track.id);
      const hasRegisteredCanvases =
        (canvasVersionChanged || ratioChanged || sampleRateChanged) &&
        track.clips.some((clip) => spectrogramCanvasRegistryRef.current.hasClip(clip.id));
      const leftUnfinished = track.clips.some((clip) => unfinished.has(clip.id));
      const newAudio = track.clips.some((clip) => audioChanged.has(clip.id));
      if (!trackConfigChanged && !hasRegisteredCanvases && !leftUnfinished && !newAudio) return;

      const cfg = trackSpectrogramConfig(spectrogramConfig, track.spectrogramConfig);
      const cm = track.spectrogramColorMap ?? spectrogramColorMap ?? 'viridis';

      for (const clip of track.clips) {
        if (!clip.audioBuffer) continue;
        const views = spectrogramCanvasRegistryRef.current.viewsOf(clip.id);
        if (!views) continue;

        // One spectrogram per channel the waveform is drawn with.
        const monoFlag =
          drawnChannelCount({
            mono,
            audioChannels: clip.audioBuffer.numberOfChannels,
            peaksChannels: clip.waveformData?.channels,
          }) === 1;
        const sourceRange = clipSourceSamples(clip, clip.audioBuffer.sampleRate);
        for (const [key, view] of views) {
          // The part of the buffer this view draws the clip for, in the
          // buffer's own samples: a view draws a trim being dragged before the
          // tracks have it (#812), and another view may not.
          const { offsetSamples, durationSamples, segments } = resolveClipRange(
            sourceRange,
            registeredClipRange(view.channels, canvasRangesRef.current)
          );
          clipsToRender.push({
            clipId: clip.id,
            viewKey: key,
            view,
            audioKey: audioKeyOf(clip.audioBuffer),
            channelDataArrays: channelData(clip.audioBuffer),
            config: cfg,
            sampleRate: clip.audioBuffer.sampleRate,
            offsetSamples,
            durationSamples,
            segments,
            monoFlag,
            colorMap: cm,
          });
        }
      }
    });

    const nextUnfinished = new Map<string, Set<number>>();
    for (const { clipId, viewKey } of clipsToRender) {
      const views = nextUnfinished.get(clipId) ?? new Set<number>();
      views.add(viewKey);
      nextUnfinished.set(clipId, views);
    }
    unfinishedRef.current = nextUnfinished;
    if (clipsToRender.length === 0) return;

    // The pixel a clip's box begins on in its view, by the tracks of the latest
    // render (a clip held to be moved is still at its old place there). A trim leaves the audio
    // where it is on the timeline: the part a view draws begins as much later or
    // earlier than the tracks' as it does in the audio.
    const clipLeft = ({ clipId, sampleRate, offsetSamples }: (typeof clipsToRender)[number]) => {
      const { clips, axis } = placesRef.current!;
      const clip = clips.get(clipId);
      if (!clip) return 0; // removed: its canvases go too, which ends the pass
      const later =
        (offsetSamples - clipSourceSamples(clip, sampleRate).offsetSamples) / sampleRate;
      return axis.clipBox({ start: clip.start + later, duration: clip.duration }).left;
    };

    // The view's own element (its getter, read now: a canvas registers
    // before its view's element may be known), else the provider's first view.
    const firstContainer = () => getScrollContainers()[0] ?? null;
    const containers = new Map<() => HTMLElement | null, () => HTMLElement | null>();
    const containerOf = ({ getScrollContainer: own }: ViewCanvases) => {
      if (!own) return firstContainer;
      const container = containers.get(own) ?? (() => own() ?? firstContainer());
      containers.set(own, container);
      return container;
    };

    // The canvases a draw has drawn, with the callback each had when its draw
    // was asked for: the id can name another canvas by now.
    type Drawn = Array<[canvasId: string, onDrawn: () => void]>;

    // After every channel of the group: a view registers its next canvases when
    // it hears this, which ends the pass.
    const reportDrawn = (drawn: Drawn) => {
      for (const [canvasId, onDrawn] of drawn) {
        if (onDrawnRef.current.get(canvasId) !== onDrawn) continue;
        onDrawnRef.current.delete(canvasId);
        try {
          onDrawn();
        } catch (err) {
          console.warn(`[waveform-playlist] onDrawn failed for ${canvasId}: ${String(err)}`);
        }
      }
    };

    const renderChunkSubset = async (
      api: SpectrogramWorkerApi,
      cacheKey: string,
      channelInfo: { canvasIds: string[]; canvasWidths: number[] },
      chunks: readonly number[],
      item: {
        config: SpectrogramConfig;
        colorMap: ColorMapValue;
        offsetSamples: number;
        segments: readonly ClipSegment[] | undefined;
      },
      channelIndex: number,
      gen: number
    ): Promise<Drawn> => {
      if (spectrogramGenerationRef.current !== gen) return [];
      // This channel may have registered fewer canvases so far (#562). Skipped
      // chunks render on the next pass — registration bumps
      // spectrogramCanvasVersion.
      const indices = indicesOfChunks(channelInfo, chunks);
      if (indices.length === 0) return [];

      const canvasIds = indices.map((i) => channelInfo.canvasIds[i]);
      const canvasWidths = indices.map((i) => channelInfo.canvasWidths[i]);
      // The chunks of one channel are all as tall as the first.
      const canvasHeight = canvasHeightsRef.current.get(canvasIds[0]);
      if (canvasHeight === undefined) return [];
      const drawn = canvasIds.flatMap((id): Drawn => {
        const onDrawn = onDrawnRef.current.get(id);
        return onDrawn ? [[id, onDrawn]] : [];
      });

      // Compute correct global pixel offsets by extracting chunk numbers from
      // canvas IDs. With virtual scrolling, the registry may contain non-consecutive
      // chunks (e.g., chunks 50-55), so summing widths from index 0 gives wrong offsets.
      const globalPixelOffsets: number[] = [];
      for (const idx of indices) {
        const chunkNumber = extractChunkNumber(channelInfo.canvasIds[idx]);
        globalPixelOffsets.push(chunkNumber * MAX_CANVAS_WIDTH);
      }

      const { segments } = item;
      const inClip = segments && segmentPosition(segments);
      const columnSamples =
        inClip &&
        canvasWidths.map((width, i) =>
          Float64Array.from(
            { length: width },
            (_, x) => item.offsetSamples + inClip(globalPixelOffsets[i] + x)
          )
        );

      const colorLUT = getColorMap(item.colorMap);

      await api.renderChunks(
        {
          cacheKey,
          canvasIds,
          canvasWidths,
          globalPixelOffsets,
          columnSamples,
          canvasHeight,
          devicePixelRatio,
          samplesPerPixel,
          contextSampleRate: viewSampleRate,
          colorLUT,
          frequencyScale: item.config.frequencyScale ?? 'mel',
          minFrequency: item.config.minFrequency ?? 0,
          maxFrequency: item.config.maxFrequency ?? 0,
          gainDb: item.config.gainDb ?? 20,
          rangeDb: item.config.rangeDb ?? 80,
          channelIndex,
        },
        gen
      );
      return drawn;
    };

    // Compute FFT for the sample range covered by a set of chunk indices.
    // Returns the cache key (data covers all channels).
    // This avoids computing a single full-clip FFT (which OOMs on 1hr+ files)
    // by computing per-batch ranges on demand.
    const computeFFTForChunks = async (
      api: SpectrogramWorkerApi,
      channelInfo: { canvasIds: string[]; canvasWidths: number[] },
      indices: readonly number[],
      item: {
        audioKey: string;
        channelDataArrays: Float32Array[];
        config: SpectrogramConfig;
        sampleRate: number;
        offsetSamples: number;
        durationSamples: number;
        segments: readonly ClipSegment[] | undefined;
        monoFlag: boolean;
      },
      gen: number
    ): Promise<string> => {
      // Determine the (window-padded) sample range these chunks cover.
      const { paddedStart, paddedEnd } = computeChunkSampleRange({
        channelInfo,
        indices,
        fftSize: item.config.fftSize ?? 2048,
        offsetSamples: item.offsetSamples,
        durationSamples: item.durationSamples,
        samplesPerPixel,
        bufferSampleRate: item.sampleRate,
        contextSampleRate: viewSampleRate,
        segments: item.segments,
      });

      const { cacheKey } = await api.computeFFT(
        {
          // The pool's "clip id" names the registered audio: the buffer's key.
          clipId: item.audioKey,
          channelDataArrays: item.channelDataArrays,
          config: item.config,
          sampleRate: item.sampleRate,
          offsetSamples: item.offsetSamples,
          durationSamples: item.durationSamples,
          mono: item.monoFlag,
          sampleRange: { start: paddedStart, end: paddedEnd },
        },
        gen
      );

      return cacheKey;
    };

    // Done (or skipped, or failed with a warning) in this view: a newer pass
    // need not draw it there again.
    const finish = ({ clipId, viewKey }: (typeof clipsToRender)[number]) => {
      // This pass's own map: a copy for each clip would grow with their square.
      const views = nextUnfinished.get(clipId);
      views?.delete(viewKey);
      if (views?.size === 0) nextUnfinished.delete(clipId);
    };

    const computeAsync = async () => {
      // The pass takes another generation when it stops a draw of its own.
      let current = generation;
      const isOver = () => spectrogramGenerationRef.current !== current;

      // Each clip of a view with its chunks over all channels, and which wait.
      const jobs = new Set(
        clipsToRender.flatMap((item) => {
          const numChannels = item.monoFlag ? 1 : item.channelDataArrays.length;
          const channels = Array.from({ length: numChannels }, (_, ch) => ({
            ch,
            channelInfo: item.view.channels.get(ch)!,
          })).filter(({ channelInfo }) => channelInfo);
          if (channels.length === 0) {
            finish(item);
            return [];
          }
          const chunks = chunksOfChannels(channels.map(({ channelInfo }) => channelInfo));
          const waiting = new Set(chunks.canvasIds.keys());
          const left = () => clipLeft(item);
          return [{ item, channels, chunks, waiting, left, container: containerOf(item.view) }];
        })
      );
      // One group has one FFT, never one for the whole clip (which OOMs on 1hr+
      // files, e.g. 310K frames x 2048 bins = 2.5GB).
      const order = new DrawOrder(jobs, () => placesRef.current);
      let drawing: ReturnType<typeof order.next> = null;
      const stopForScreen = () => {
        if (isOver() || !drawing || !order.holdsUpScreen(drawing)) return;
        order.putBack(drawing);
        drawing = null;
        current = ++spectrogramGenerationRef.current;
        workerApi.abortGeneration(current);
      };
      stopForScreenRef.current = stopForScreen;

      for (;;) {
        let next = order.next();
        if (next?.tier === 'remainingIndices') {
          await new Promise<void>((resolve) => {
            if (typeof requestIdleCallback === 'function') {
              requestIdleCallback(() => resolve());
            } else {
              setTimeout(resolve, 0);
            }
          });
          if (isOver()) return;
          next = order.next();
        }
        if (!next) return;
        const { job, group } = next;
        const { item, channels, chunks, waiting } = job;
        for (const index of group) waiting.delete(index);
        drawing = next;
        const isStopped = () => drawing !== next;
        const chunkNumbers = group.map((index) => extractChunkNumber(chunks.canvasIds[index]));

        try {
          // One FFT covers every channel.
          const gen = current;
          const cacheKey = await computeFFTForChunks(workerApi!, chunks, group, item, gen);
          const drawn: Drawn = [];
          for (const { ch, channelInfo } of channels) {
            drawn.push(
              ...(await renderChunkSubset(
                workerApi!,
                cacheKey,
                channelInfo,
                chunkNumbers,
                item,
                ch,
                gen
              ))
            );
          }
          reportDrawn(drawn);
        } catch (err) {
          // The rule both editors follow (@dawcore/spectrogram): a pass no
          // longer current ends; an abort in the current one means this
          // clip's audio was replaced or removed while it ran (#928), and the
          // rest of the pass still draws (#1003).
          const action = clipErrorAction(err, !isOver());
          if (action === 'end-pass') return;
          // An abort of its own: the clip waits again.
          if (!isStopped()) waiting.clear();
          if (action === 'report') {
            console.warn(
              `[waveform-playlist] Spectrogram worker error for clip ${item.clipId}: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }
        if (isOver()) return;
        drawing = null;
        if (waiting.size === 0) {
          jobs.delete(job);
          finish(item);
        }
      }
    };

    // Not only a move: a scroll that mounts no canvas renders nothing here.
    const onScroll = () => stopForScreenRef.current();
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    computeAsync()
      .catch((err) => {
        console.error(
          `[waveform-playlist] Spectrogram computation failed: ${err instanceof Error ? err.message : String(err)}`
        );
      })
      .finally(() => document.removeEventListener('scroll', onScroll, { capture: true }));
  }, [
    tracks,
    mono,
    spectrogramConfig,
    spectrogramColorMap,
    axis,
    samplesPerPixel,
    viewSampleRate,
    spectrogramCanvasVersion,
    devicePixelRatio,
    getScrollContainers,
    audioKeyOf,
    ensureWorkerPool,
  ]);

  // Setters: each a change of the track in the arrangement, so an undo step
  // (#814). Returning the track as it is changes nothing and pushes no step:
  // the mode it is already drawn with (an unset one is 'waveform'), and any
  // mode for a MIDI track, which is drawn as a piano roll (review of #930).
  // A change of the view reaches the playout adapter only after an earlier
  // failure (every track is sent again): an error then is the provider's to
  // report (`onAdapterError`), and the choice stands.
  const setTrackRenderMode = useCallback(
    (trackId: TrackId, mode: RenderMode) => {
      callPastAdapter(arrangement, () =>
        arrangement.updateTrack(trackId, (track: ArrangementTrack) =>
          changeTrackView(track, { renderMode: mode })
        )
      );
    },
    [arrangement]
  );

  const setTrackSpectrogramConfig = useCallback(
    (trackId: TrackId, config: SpectrogramConfig, colorMap?: ColorMapValue) => {
      // The render mode is left as it is (review of #926).
      callPastAdapter(arrangement, () =>
        arrangement.updateTrack(trackId, (track: ArrangementTrack) =>
          changeTrackView(track, {
            spectrogramConfig: config,
            spectrogramColorMap: colorMap ?? undefined,
          })
        )
      );
    },
    [arrangement]
  );

  // The next pass draws them. The pass in flight ends now, not when that one
  // starts: its indices are of the canvases there were, and an id can name a
  // new canvas, which it would draw from the part of the old one.
  const canvasesChanged = useCallback(() => {
    spectrogramGenerationRef.current += 1;
    setSpectrogramCanvasVersion((v) => v + 1);
  }, []);

  const registerSpectrogramCanvas = useCallback(
    (reg: SpectrogramCanvasRegistration) => {
      const pool = ensureWorkerPool();
      if (!pool) return;

      try {
        pool.registerCanvas(reg.canvasId, reg.canvas);
      } catch (err) {
        console.warn(
          `[waveform-playlist] registerCanvas failed for ${reg.canvasId}: ${err instanceof Error ? err.message : String(err)}`
        );
        return;
      }

      canvasHeightsRef.current.set(reg.canvasId, reg.heightPx);
      if (reg.onDrawn) onDrawnRef.current.set(reg.canvasId, reg.onDrawn);
      else onDrawnRef.current.delete(reg.canvasId);
      if (reg.offsetSamples !== undefined || reg.durationSamples !== undefined) {
        canvasRangesRef.current.set(reg.canvasId, {
          offsetSamples: reg.offsetSamples,
          durationSamples: reg.durationSamples,
          segments: reg.segments,
        });
      } else {
        canvasRangesRef.current.delete(reg.canvasId);
      }
      const replaced = spectrogramCanvasRegistryRef.current.add(reg);
      if (replaced && !warnedDuplicateIdRef.current) {
        warnedDuplicateIdRef.current = true;
        try {
          if (process.env.NODE_ENV !== 'production') {
            console.warn(
              `[waveform-playlist] Spectrogram canvas "${reg.canvasId}" was registered by a second canvas while the first is registered: two views draw this clip with the same canvas ids, and one of them stays blank. A view built from the components of @dawcore/react/ui gives SpectrogramChannel getters that return its view number when a canvas registers: ${docsUrl('react/guides/composing-the-view#a-view-built-from-the-ui-entry')}`
            );
          }
        } catch {
          /* no process: production */
        }
      }
      canvasesChanged();
    },
    [ensureWorkerPool, canvasesChanged]
  );

  const unregisterSpectrogramCanvas = useCallback(
    (canvasId: string) => {
      canvasHeightsRef.current.delete(canvasId);
      canvasRangesRef.current.delete(canvasId);
      onDrawnRef.current.delete(canvasId);
      const pool = spectrogramWorkerRef.current;
      if (pool) {
        try {
          pool.unregisterCanvas(canvasId);
        } catch (err) {
          console.warn(
            `[waveform-playlist] unregisterCanvas failed for ${canvasId}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }

      if (spectrogramCanvasRegistryRef.current.remove(canvasId)) canvasesChanged();
    },
    [canvasesChanged]
  );

  const renderMenuItems = useCallback(
    (props: {
      renderMode: string;
      onRenderModeChange: (mode: RenderMode) => void;
      onOpenSettings: () => void;
      onClose?: () => void;
    }) => {
      return spectrogramMenuItems({
        renderMode: props.renderMode as RenderMode,
        onRenderModeChange: props.onRenderModeChange,
        onOpenSettings: props.onOpenSettings,
        onClose: props.onClose,
      });
    },
    []
  );

  const value: SpectrogramIntegration = useMemo(
    () => ({
      spectrogramConfig,
      spectrogramColorMap,
      setTrackRenderMode,
      setTrackSpectrogramConfig,
      registerSpectrogramCanvas,
      unregisterSpectrogramCanvas,
      renderMenuItems,
      SettingsModal: SpectrogramSettingsModal,
      getColorMap,
      getFrequencyScale: getFrequencyScale as (
        name: string
      ) => (f: number, minF: number, maxF: number) => number,
    }),
    [
      spectrogramConfig,
      spectrogramColorMap,
      setTrackRenderMode,
      setTrackSpectrogramConfig,
      registerSpectrogramCanvas,
      unregisterSpectrogramCanvas,
      renderMenuItems,
    ]
  );

  return <SpectrogramIntegrationContext value={value}>{children}</SpectrogramIntegrationContext>;
};
