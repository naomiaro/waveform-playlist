import type { ReactiveController, ReactiveControllerHost } from 'lit';
import {
  SpectrogramOrchestrator,
  type ClipRegistration,
  type CanvasRegistration,
  type SpectrogramTrackSettings,
  type ViewportState,
} from '@dawcore/spectrogram';
import type { SpectrogramConfig, ColorMapValue, ClipId, TrackId } from '@waveform-playlist/core';
import { DEFAULT_SPECTROGRAM_COLOR_MAP } from '@waveform-playlist/core';
import { getDevicePixelRatio, subscribeDevicePixelRatio } from '../utils/device-pixel-ratio';

export interface SpectrogramControllerHost extends ReactiveControllerHost {
  dispatchEvent(event: Event): boolean;
}

/**
 * Lit reactive controller that owns a `SpectrogramOrchestrator` for the
 * `<daw-editor>` host. Creates the orchestrator lazily on first canvas
 * registration so editors without spectrogram tracks pay nothing.
 *
 * Holds the editor's config and colour map, which count for every track. A
 * track's own are the editor's to keep: `readTrackSettings` gives them, and
 * `syncTrackSettings` tells the orchestrator what they are now.
 */
export class SpectrogramController implements ReactiveController {
  private host: SpectrogramControllerHost;
  private workerFactory: () => Worker;
  private orchestrator: SpectrogramOrchestrator | null = null;

  private editorConfig: SpectrogramConfig | null = null;
  private editorColorMap: ColorMapValue | null = null;
  private readTrackSettings: () => ReadonlyMap<TrackId, SpectrogramTrackSettings>;
  /** The tracks the orchestrator was given settings for. */
  private toldTracks: ReadonlySet<TrackId> = new Set();
  private unsubscribeRatio: (() => void) | null = null;
  /**
   * The clips whose audio this controller gave the orchestrator, so a release
   * reaches it once: a clip can be released by the path that removed it
   * (`removeClip`, a track's removal, the page removing the element) and by
   * the arrangement change that follows, and the orchestrator warns about a
   * clip it does not hold.
   */
  private clipsWithAudio = new Set<string>();

  constructor(
    host: SpectrogramControllerHost,
    workerFactory: () => Worker,
    readTrackSettings: () => ReadonlyMap<TrackId, SpectrogramTrackSettings>
  ) {
    this.readTrackSettings = readTrackSettings;
    this.host = host;
    this.workerFactory = workerFactory;
    this.host.addController(this);
  }

  hostConnected(): void {
    // Lazy — orchestrator created on first registerCanvas. The ratio is
    // followed from the start (#998): <daw-spectrogram> sizes its canvases at
    // the new ratio, and the orchestrator draws at it.
    this.unsubscribeRatio = subscribeDevicePixelRatio(() => {
      this.orchestrator?.setDevicePixelRatio(getDevicePixelRatio());
    });
  }

  hostDisconnected(): void {
    this.unsubscribeRatio?.();
    this.unsubscribeRatio = null;
    this.dispose();
  }

  setEditorConfig(config: SpectrogramConfig | null): void {
    this.editorConfig = config;
    this.orchestrator?.setConfig(config ?? {});
  }

  setEditorColorMap(colorMap: ColorMapValue | null): void {
    this.editorColorMap = colorMap;
    this.orchestrator?.setColorMap(colorMap ?? DEFAULT_SPECTROGRAM_COLOR_MAP);
  }

  /** Give the orchestrator the tracks' settings as they are now; it draws those that changed. */
  syncTrackSettings(): void {
    const { orchestrator } = this;
    if (!orchestrator) return;
    const now = this.readTrackSettings();
    for (const trackId of this.toldTracks) {
      if (!now.has(trackId)) orchestrator.setTrackSettings(trackId, null);
    }
    now.forEach((settings, trackId) => orchestrator.setTrackSettings(trackId, settings));
    this.toldTracks = new Set(now.keys());
  }

  registerClipAudio(reg: ClipRegistration): void {
    this.ensureOrchestrator().registerClip(reg);
    this.clipsWithAudio.add(reg.clipId);
  }

  /** The part of its audio that a clip's next canvases are drawn from; its audio was registered. */
  setClipPart(clipId: ClipId, part: Parameters<SpectrogramOrchestrator['setClipPart']>[1]): void {
    if (this.clipsWithAudio.has(clipId)) this.orchestrator?.setClipPart(clipId, part);
  }

  /** Release a clip's audio; a clip this controller did not register is left alone. */
  unregisterClipAudio(clipId: ClipId): void {
    if (!this.clipsWithAudio.delete(clipId)) return;
    this.orchestrator?.unregisterClip(clipId);
  }

  registerCanvas(reg: CanvasRegistration): void {
    this.ensureOrchestrator().registerCanvas(reg);
  }

  unregisterCanvas(canvasId: string): void {
    this.orchestrator?.unregisterCanvas(canvasId);
  }

  setViewport(state: ViewportState): void {
    this.orchestrator?.setViewport(state);
  }

  dispose(): void {
    this.clipsWithAudio.clear();
    if (this.orchestrator) {
      this.orchestrator.dispose();
      this.orchestrator = null;
      this.toldTracks = new Set();
    }
  }

  private ensureOrchestrator(): SpectrogramOrchestrator {
    if (!this.orchestrator) {
      this.orchestrator = new SpectrogramOrchestrator({
        workerFactory: this.workerFactory,
        workerPoolSize: 2,
        config: this.editorConfig ?? {},
        colorMap: this.editorColorMap ?? DEFAULT_SPECTROGRAM_COLOR_MAP,
        devicePixelRatio: getDevicePixelRatio(),
      });
      this.orchestrator.addEventListener('viewport-ready', (e: Event) => {
        const detail = (e as CustomEvent<{ trackId: TrackId; generation: number }>).detail;
        this.host.dispatchEvent(
          new CustomEvent('daw-spectrogram-ready', {
            detail: { trackId: detail.trackId, generation: detail.generation },
            bubbles: true,
            composed: true,
          })
        );
      });
      this.orchestrator.addEventListener('viewport-error', (e: Event) => {
        const detail = (e as CustomEvent<{ trackId: TrackId; generation: number; error: Error }>)
          .detail;
        this.host.dispatchEvent(
          new CustomEvent('daw-spectrogram-error', {
            detail: {
              trackId: detail.trackId,
              generation: detail.generation,
              error: detail.error,
            },
            bubbles: true,
            composed: true,
          })
        );
      });
      this.syncTrackSettings();
    }
    return this.orchestrator;
  }
}
