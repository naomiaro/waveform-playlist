import { trackSpectrogramConfig } from '@waveform-playlist/core';
import type { ColorMapValue, SpectrogramConfig, TrackId } from '@waveform-playlist/core';
import type { SpectrogramTrackSettings } from './registrations';

/** How a track is drawn. */
export interface TrackStyle {
  readonly config: SpectrogramConfig;
  readonly colorMap: ColorMapValue;
  /** The same in words: another one is another look. */
  readonly key: string;
}

/**
 * The shared config and colour map, and those a track has of its own. Each setter
 * says whether a track that was asked for looks different now.
 */
export class TrackStyles {
  private own = new Map<TrackId, SpectrogramTrackSettings>();
  private known = new Map<TrackId, TrackStyle>();

  constructor(
    private config: SpectrogramConfig,
    private colorMap: ColorMapValue
  ) {}

  of(trackId: TrackId): TrackStyle {
    const known = this.known.get(trackId);
    if (known) return known;
    const own = this.own.get(trackId);
    const config = trackSpectrogramConfig(this.config, own?.config);
    const colorMap = own?.colorMap ?? this.colorMap;
    const style = { config, colorMap, key: JSON.stringify([config, colorMap]) };
    this.known.set(trackId, style);
    return style;
  }

  setConfig(config: SpectrogramConfig): boolean {
    this.config = config;
    return this.hasNewLook();
  }

  setColorMap(colorMap: ColorMapValue): boolean {
    this.colorMap = colorMap;
    return this.hasNewLook();
  }

  setOwn(trackId: TrackId, settings: SpectrogramTrackSettings | null): boolean {
    const old = this.own.get(trackId);
    const { config = null, colorMap = null } = settings ?? {};
    if ((old?.config ?? null) === config && (old?.colorMap ?? null) === colorMap) return false;
    if (config === null && colorMap === null) this.own.delete(trackId);
    else this.own.set(trackId, { config, colorMap });
    return this.hasNewLook([trackId]);
  }

  private hasNewLook(tracks: Iterable<TrackId> = [...this.known.keys()]): boolean {
    let isNew = false;
    for (const trackId of tracks) {
      const before = this.known.get(trackId);
      if (!before) continue;
      this.known.delete(trackId);
      if (this.of(trackId).key !== before.key) isNew = true;
    }
    return isNew;
  }

  clear(): void {
    this.own.clear();
    this.known.clear();
  }
}
