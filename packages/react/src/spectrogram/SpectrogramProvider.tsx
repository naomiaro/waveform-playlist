import type { ClipId, TrackId } from '@waveform-playlist/core';
import React, { useState, useEffect, useRef, useCallback, useMemo, type ReactNode } from 'react';
import {
  clipSourceSamples,
  firstTempoZoom,
  changeTrackView,
  type SpectrogramConfig,
  type ColorMapValue,
  type RenderMode,
  type ArrangementTrack,
  type SpectrogramCanvasRegistration,
  type TimelineAxis,
  type TrackClip,
  trackSpectrogramConfig,
} from '@waveform-playlist/core';
import {
  getColorMap,
  getFrequencyScale,
  createSpectrogramWorkerPool,
  clipAudioChanges,
  type SpectrogramWorkerApi,
} from '@dawcore/spectrogram';
import { resolveRenderMode, buildConfigKey } from './spectrogram-helpers';
import { CanvasRegistry, type RegisteredCanvas } from './canvasRegistry';
import { planPaint } from './paintPlan';
import { SpectrogramPainter } from './spectrogramPainter';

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
  const [registry] = useState(() => new CanvasRegistry());
  // The development warning for a canvas id registered twice is said once.
  const warnedDuplicateIdRef = useRef(false);
  const [spectrogramCanvasVersion, setSpectrogramCanvasVersion] = useState(0);

  // Spectrogram refs
  // The look each clip had at the last run, by clip: a clip can move to another track.
  const prevLooksRef = useRef<ReadonlyMap<string, string>>(new Map());
  const spectrogramWorkerRef = useRef<SpectrogramWorkerApi | null>(null);
  const prevCanvasVersionRef = useRef(0);
  const prevDevicePixelRatioRef = useRef(devicePixelRatio);
  const prevViewSampleRateRef = useRef(viewSampleRate);
  // The audio key of each clip at the last run: a clip whose buffer is
  // replaced under the same id is drawn again.
  const prevClipAudioRef = useRef<ReadonlyMap<string, string | null>>(new Map());
  // The clips and the axis of the latest render, read before each draw: a clip
  // can move while a pass runs.
  const placesRef = useRef<{ clips: ReadonlyMap<ClipId, TrackClip>; axis: TimelineAxis } | null>(
    null
  );
  // Draws the canvases registered, those that are not drawn yet.
  const [painter] = useState(() => new SpectrogramPainter(registry, () => placesRef.current));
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
      painter.abort();
      spectrogramWorkerRef.current?.terminate();
      spectrogramWorkerRef.current = null;
    };
  }, [painter]);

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

    const looks = new Map(
      tracks.flatMap((track) => {
        const mode = resolveRenderMode(track.renderMode);
        if (mode === 'waveform') return [];
        const cfg = trackSpectrogramConfig(spectrogramConfig, track.spectrogramConfig);
        const cm = track.spectrogramColorMap ?? spectrogramColorMap;
        const key = buildConfigKey({ mode, cfg, cm, mono });
        return track.clips.map(({ id }) => [id, key] as const);
      })
    );
    const prevLooks = prevLooksRef.current;
    prevLooksRef.current = looks;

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
    // Clips whose audio is new (a buffer replaced under the same clip id, or
    // audio that arrived after the canvases): drawn again, as the
    // orchestrator's registerClip does (#1003).
    const clipAudio = clipAudioKeys(tracks, audioKeyOf);
    const newAudio = new Set(clipAudioChanges(prevClipAudioRef.current, clipAudio).replaced);
    prevClipAudioRef.current = clipAudio;

    // A clip whose FFT the worker already has costs a cache hit, not an FFT.
    const isOutdated = ({ clipId }: RegisteredCanvas) =>
      ratioChanged ||
      sampleRateChanged ||
      newAudio.has(clipId) ||
      prevLooks.get(clipId) !== looks.get(clipId);
    const outdated = registry.canvases().filter(isOutdated);

    // Nothing new to draw: what is being drawn, if anything, goes on. A render
    // that changes nothing here (a mixer move gives new tracks) must not restart
    // it. A clip that has moved can need it to stop for the screen.
    if (!canvasVersionChanged && outdated.length === 0) {
      painter.stopForScreen();
      return;
    }
    const pool = ensureWorkerPool();
    if (!pool) return;

    painter.redraw(outdated);
    painter.paint(
      pool,
      planPaint({
        tracks,
        registry,
        audioKeyOf,
        config: spectrogramConfig,
        colorMap: spectrogramColorMap,
        mono,
        samplesPerPixel,
        viewSampleRate,
        devicePixelRatio,
        // By the tracks of the latest render (a clip held to be moved is still at
        // its old place there). A trim leaves the audio where it is on the
        // timeline: the part a view draws begins as much later or earlier than
        // the tracks' as it does in the audio.
        leftOf: (clipId, sampleRate, offsetSamples) => {
          const places = placesRef.current!;
          const clip = places.clips.get(clipId);
          if (!clip) return 0; // removed: its canvases go too
          const later =
            (offsetSamples - clipSourceSamples(clip, sampleRate).offsetSamples) / sampleRate;
          return places.axis.clipBox({ start: clip.start + later, duration: clip.duration }).left;
        },
        firstContainer: () => getScrollContainers()[0] ?? null,
      })
    );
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
    registry,
    painter,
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

  // A registration comes before this provider's effects have the render it
  // belongs to (a new zoom, say): the painter is told of it in the effect above.
  const canvasesChanged = useCallback(() => setSpectrogramCanvasVersion((v) => v + 1), []);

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

      const replaced = registry.add(reg);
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
    [ensureWorkerPool, registry, canvasesChanged]
  );

  const unregisterSpectrogramCanvas = useCallback(
    (canvasId: string) => {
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

      if (registry.remove(canvasId)) canvasesChanged();
    },
    [registry, canvasesChanged]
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
