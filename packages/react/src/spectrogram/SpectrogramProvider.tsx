import type { TrackId } from '@waveform-playlist/core';
import React, { useState, useEffect, useRef, useCallback, useMemo, type ReactNode } from 'react';
import {
  DEFAULT_SPECTROGRAM_COLOR_MAP,
  firstTempoZoom,
  changeTrackView,
  type SpectrogramConfig,
  type ColorMapValue,
  type RenderMode,
  type ArrangementTrack,
  type SpectrogramCanvasRegistration,
} from '@waveform-playlist/core';
import {
  getColorMap,
  getFrequencyScale,
  SpectrogramOrchestrator,
  type ViewportState,
} from '@dawcore/spectrogram';
import {
  boundsOf,
  canvasOf,
  isDrawn,
  syncClips,
  syncTracks,
  type Places,
} from './spectrogramClips';

// Replaced by bundlers; read inside `try` where there is none (no bundler).
declare const process: { env: { NODE_ENV?: string } };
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

  // The development warning for a canvas id registered twice is said once.
  const warnedDuplicateIdRef = useRef(false);
  const orchestratorRef = useRef<SpectrogramOrchestrator | null>(null);
  // Of the latest render, read before each draw: a clip can move while a pass runs.
  const placesRef = useRef<Places | null>(null);
  const viewportRef = useRef<ViewportState | null>(null);
  // One function per view: the orchestrator measures each once.
  const [boundsByView] = useState(() => new WeakMap<object, () => ReturnType<typeof boundsOf>>());

  // The one place it is made: lazily, on the first need. A later workerPoolSize
  // applies only to one made after a cleanup ended this one.
  const ensureOrchestrator = useCallback((): SpectrogramOrchestrator | null => {
    if (orchestratorRef.current) return orchestratorRef.current;
    try {
      return (orchestratorRef.current = new SpectrogramOrchestrator({
        workerFactory: () =>
          new Worker(new URL('@dawcore/spectrogram/worker/spectrogram.worker', import.meta.url), {
            type: 'module',
          }),
        workerPoolSize,
        config: {},
      }));
    } catch (err) {
      console.warn(
        `[waveform-playlist] Spectrogram Web Worker unavailable: ${err instanceof Error ? err.message : String(err)}`
      );
      return null;
    }
  }, [workerPoolSize]);

  // In every cleanup: an unmount, and also when React keeps the component and runs
  // its effects again (a hidden <Activity> shown again, StrictMode).
  useEffect(
    () => () => {
      orchestratorRef.current?.dispose();
      orchestratorRef.current = null;
    },
    []
  );

  // A scroll that mounts no canvas renders nothing.
  useEffect(() => {
    const onScroll = () => {
      if (viewportRef.current) orchestratorRef.current?.setViewport(viewportRef.current);
    };
    const options = { capture: true, passive: true };
    document.addEventListener('scroll', onScroll, options);
    return () => document.removeEventListener('scroll', onScroll, options);
  }, []);

  // Tells the orchestrator what there is now: it draws what is new or looks different.
  useEffect(() => {
    const drawn = tracks.filter(isDrawn);
    const before = placesRef.current?.tracks ?? [];
    const places = {
      tracks,
      axis,
      mono,
      clips: new Map(
        drawn.flatMap(({ id: trackId, clips }) =>
          clips.map((clip) => [clip.id, { clip, trackId }] as const)
        )
      ),
    };
    placesRef.current = places;
    const hasAudio = [...places.clips.values()].some(({ clip }) => clip.audioBuffer);
    const orchestrator = hasAudio ? ensureOrchestrator() : orchestratorRef.current;
    if (!orchestrator) return;
    orchestrator.setConfig(spectrogramConfig ?? {});
    orchestrator.setColorMap(spectrogramColorMap ?? DEFAULT_SPECTROGRAM_COLOR_MAP);
    syncTracks(orchestrator, tracks, before);
    orchestrator.setDevicePixelRatio(devicePixelRatio);
    syncClips(orchestrator, places);
    viewportRef.current = {
      ...boundsOf(getScrollContainers()[0] ?? null),
      samplesPerPixel,
      sampleRate: viewSampleRate,
    };
    orchestrator.setViewport(viewportRef.current);
  }, [
    tracks,
    mono,
    spectrogramConfig,
    spectrogramColorMap,
    axis,
    samplesPerPixel,
    viewSampleRate,
    devicePixelRatio,
    getScrollContainers,
    ensureOrchestrator,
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

  const registerSpectrogramCanvas = useCallback(
    (reg: SpectrogramCanvasRegistration) => {
      const orchestrator = ensureOrchestrator();
      if (!orchestrator) return;
      if (orchestrator.hasCanvas(reg.canvasId) && !warnedDuplicateIdRef.current) {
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
      const own = reg.getScrollContainer ?? getScrollContainers;
      const viewBounds =
        boundsByView.get(own) ??
        (() => boundsOf(reg.getScrollContainer?.() ?? getScrollContainers()[0] ?? null));
      boundsByView.set(own, viewBounds);
      try {
        orchestrator.registerCanvas(canvasOf(reg, () => placesRef.current, viewBounds));
      } catch (err) {
        console.warn(
          `[waveform-playlist] registerCanvas failed for ${reg.canvasId}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    },
    [ensureOrchestrator, boundsByView, getScrollContainers]
  );

  const unregisterSpectrogramCanvas = useCallback((canvasId: string) => {
    const orchestrator = orchestratorRef.current;
    if (orchestrator?.hasCanvas(canvasId)) orchestrator.unregisterCanvas(canvasId);
  }, []);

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
