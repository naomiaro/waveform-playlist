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
  presentChunkIndices,
  groupContiguousIndices,
  classifyChunkTiers,
  computeChunkSampleRange,
  resolveRenderMode,
  buildConfigKey,
  mapsDiffer,
  registeredClipRange,
  resolveClipRange,
  type ChunkTiers,
  type RegisteredAudioRange,
} from './spectrogram-helpers';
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
    if (
      !configChanged &&
      !canvasVersionChanged &&
      !ratioChanged &&
      !sampleRateChanged &&
      audioChanged.size === 0
    ) {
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
      /** The pixel its box begins on in this view. */
      clipLeft: number;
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
          // A trim leaves the audio where it is on the timeline: the part a view
          // draws begins as much later or earlier than the tracks' as it does in
          // the audio.
          const later = (offsetSamples - sourceRange.offsetSamples) / clip.audioBuffer.sampleRate;
          const drawnClip = { start: clip.start + later, duration: clip.duration };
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
            clipLeft: axis.clipBox(drawnClip).left,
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

    // Three-tier chunk classification:
    // - viewportIndices: chunks intersecting the exact viewport (phase 1a — fast first paint)
    // - bufferIndices: chunks in the 1.5× overscan buffer but outside viewport (phase 1b)
    // - remainingIndices: chunks outside the buffer (phase 2 — background batches)
    // The view's own element (its getter, read now: a canvas registers
    // before its view's element may be known), else the provider's first view.
    const getVisibleChunkRange = (
      channelInfo: { canvasIds: string[]; canvasWidths: number[] },
      clipPixelOffset: number,
      view: ViewCanvases
    ): ChunkTiers => {
      const container = view.getScrollContainer?.() ?? getScrollContainers()[0];
      return classifyChunkTiers(
        channelInfo,
        clipPixelOffset,
        container
          ? { scrollLeft: container.scrollLeft, viewportWidth: container.clientWidth }
          : null
      );
    };

    // The canvases a phase has drawn, with the callback each had when its draw
    // was asked for: the id can name another canvas by now.
    type Drawn = Array<[canvasId: string, onDrawn: () => void]>;

    // After every channel of the phase: a view registers its next canvases when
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
      requestedIndices: number[],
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
      // Indices are derived from channel 0's registry; this channel may have
      // registered fewer canvases so far (#562). Skipped chunks render on the
      // next pass — registration bumps spectrogramCanvasVersion.
      const indices = presentChunkIndices(channelInfo, requestedIndices);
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
      indices: number[],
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

    const computeAsync = async () => {
      // Render off-screen chunks in idle-callback batches, computing FFT
      // per contiguous group to avoid allocating one giant Float32Array for the
      // full clip (which OOMs on 1hr+ files — e.g., 310K frames × 2048 bins = 2.5GB).
      // Groups remaining indices into contiguous runs (e.g., [0,1,4,5] → [0,1]+[4,5])
      // so each FFT only covers the sample range actually needed.
      // Returns true when a newer pass replaced this one (caller returns).
      const renderBackgroundBatches = async (
        channelRanges: Array<{
          ch: number;
          channelInfo: { canvasIds: string[]; canvasWidths: number[] };
          remainingIndices: number[];
        }>,
        item: {
          audioKey: string;
          channelDataArrays: Float32Array[];
          config: SpectrogramConfig;
          sampleRate: number;
          offsetSamples: number;
          durationSamples: number;
          segments: readonly ClipSegment[] | undefined;
          monoFlag: boolean;
          colorMap: ColorMapValue;
        }
      ): Promise<boolean> => {
        // Collect all contiguous groups across channels, then render
        // each group for ALL channels before moving to the next group
        // (multi-channel fairness — avoids ch1 starvation).
        const allGroups: Array<{
          group: number[];
          channelRangeEntries: Array<{
            ch: number;
            channelInfo: { canvasIds: string[]; canvasWidths: number[] };
          }>;
        }> = [];

        // Build contiguous groups from the first channel's remaining indices
        // (all channels have the same chunk layout).
        if (channelRanges.length > 0) {
          const { channelInfo, remainingIndices } = channelRanges[0];
          const groups = groupContiguousIndices(channelInfo, remainingIndices);
          for (const group of groups) {
            allGroups.push({
              group,
              channelRangeEntries: channelRanges.map(({ ch, channelInfo: ci }) => ({
                ch,
                channelInfo: ci,
              })),
            });
          }
        }

        for (const { group, channelRangeEntries } of allGroups) {
          if (spectrogramGenerationRef.current !== generation) return true;

          await new Promise<void>((resolve) => {
            if (typeof requestIdleCallback === 'function') {
              requestIdleCallback(() => resolve());
            } else {
              setTimeout(resolve, 0);
            }
          });

          if (spectrogramGenerationRef.current !== generation) return true;

          // Compute FFT once for this contiguous group (covers all channels)
          const { channelInfo: firstChannelInfo } = channelRangeEntries[0];
          const cacheKey = await computeFFTForChunks(
            workerApi!,
            firstChannelInfo,
            group,
            item,
            generation
          );

          // Render all channels from the cached FFT data
          const drawn: Drawn = [];
          for (const { ch, channelInfo: ci } of channelRangeEntries) {
            if (spectrogramGenerationRef.current !== generation) return true;
            drawn.push(
              ...(await renderChunkSubset(workerApi!, cacheKey, ci, group, item, ch, generation))
            );
          }
          reportDrawn(drawn);
        }
        return false;
      };

      for (const item of clipsToRender) {
        if (spectrogramGenerationRef.current !== generation) return;

        try {
          const clipCanvasInfo = item.view.channels;
          if (clipCanvasInfo.size > 0) {
            const numChannels = item.monoFlag ? 1 : item.channelDataArrays.length;
            const clipPixelOffset = item.clipLeft;

            // Three-phase rendering:
            // Phase 1a: viewport-only chunks (fast first paint)
            // Phase 1b: buffer-zone chunks (prevents black chunks on scroll)
            // Phase 2: off-screen chunks (background batches)
            const channelRanges: Array<{
              ch: number;
              channelInfo: { canvasIds: string[]; canvasWidths: number[] };
              viewportIndices: number[];
              bufferIndices: number[];
              remainingIndices: number[];
            }> = [];

            for (let ch = 0; ch < numChannels; ch++) {
              const channelInfo = clipCanvasInfo.get(ch);
              if (!channelInfo) continue;
              const range = getVisibleChunkRange(channelInfo, clipPixelOffset, item.view);
              channelRanges.push({ ch, channelInfo, ...range });
            }

            // Phase 1a: Compute FFT for viewport chunks only, render all channels
            if (channelRanges.length > 0 && channelRanges[0].viewportIndices.length > 0) {
              const cacheKey = await computeFFTForChunks(
                workerApi!,
                channelRanges[0].channelInfo,
                channelRanges[0].viewportIndices,
                item,
                generation
              );

              if (spectrogramGenerationRef.current !== generation) return;

              const drawn: Drawn = [];
              for (const { ch, channelInfo, viewportIndices } of channelRanges) {
                drawn.push(
                  ...(await renderChunkSubset(
                    workerApi!,
                    cacheKey,
                    channelInfo,
                    viewportIndices,
                    item,
                    ch,
                    generation
                  ))
                );
              }
              reportDrawn(drawn);
            }

            if (spectrogramGenerationRef.current !== generation) return;

            // Phase 1b: Compute FFT for buffer-zone chunks, render all channels.
            // Buffer indices may be non-contiguous (e.g., chunks [10,14,15] from
            // indices [0,3,4,5]), so group them to avoid spanning a huge FFT range.
            if (channelRanges.length > 0 && channelRanges[0].bufferIndices.length > 0) {
              const bufferGroups = groupContiguousIndices(
                channelRanges[0].channelInfo,
                channelRanges[0].bufferIndices
              );

              for (const group of bufferGroups) {
                if (spectrogramGenerationRef.current !== generation) return;

                const cacheKey = await computeFFTForChunks(
                  workerApi!,
                  channelRanges[0].channelInfo,
                  group,
                  item,
                  generation
                );

                if (spectrogramGenerationRef.current !== generation) return;

                const drawn: Drawn = [];
                for (const { ch, channelInfo } of channelRanges) {
                  drawn.push(
                    ...(await renderChunkSubset(
                      workerApi!,
                      cacheKey,
                      channelInfo,
                      group,
                      item,
                      ch,
                      generation
                    ))
                  );
                }
                reportDrawn(drawn);
              }
            }

            if (spectrogramGenerationRef.current !== generation) return;

            // Phase 2: Render off-screen chunks in background batches
            // (each batch computes its own bounded FFT range).
            if (await renderBackgroundBatches(channelRanges, item)) return;
          }
        } catch (err) {
          // The rule both editors follow (@dawcore/spectrogram): a pass no
          // longer current ends; an abort in the current one means this
          // clip's audio was replaced or removed while it ran (#928), and the
          // rest of the pass still draws (#1003).
          const action = clipErrorAction(err, spectrogramGenerationRef.current === generation);
          if (action === 'end-pass') return;
          if (action === 'report') {
            console.warn(
              `[waveform-playlist] Spectrogram worker error for clip ${item.clipId}: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }
        // Done (skipped, or failed with a warning) in this view: a newer
        // pass need not draw it there again.
        if (spectrogramGenerationRef.current === generation) {
          const next = new Map(unfinishedRef.current);
          const views = new Set(next.get(item.clipId));
          views.delete(item.viewKey);
          if (views.size === 0) next.delete(item.clipId);
          else next.set(item.clipId, views);
          unfinishedRef.current = next;
        }
      }
    };

    computeAsync().catch((err) => {
      console.error(
        `[waveform-playlist] Spectrogram computation failed: ${err instanceof Error ? err.message : String(err)}`
      );
    });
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
