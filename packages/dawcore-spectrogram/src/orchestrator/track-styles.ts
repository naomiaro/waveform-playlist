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

/** The settings of a track, and the style they make with the shared ones. */
interface OwnStyle {
  readonly settings: SpectrogramTrackSettings;
  readonly style: TrackStyle;
}

/**
 * The shared config and colour map, and those a track has of its own. Each setter
 * says whether a style is another one now.
 */
export class TrackStyles {
  private readonly own = new Map<TrackId, OwnStyle>();
  /** Of every track without settings of its own. */
  private shared: TrackStyle;

  constructor(
    private config: SpectrogramConfig,
    private colorMap: ColorMapValue
  ) {
    this.shared = this.styleWith({});
  }

  of(trackId: TrackId): TrackStyle {
    return this.own.get(trackId)?.style ?? this.shared;
  }

  private styleWith(settings: SpectrogramTrackSettings): TrackStyle {
    const config = trackSpectrogramConfig(this.config, settings.config);
    const colorMap = settings.colorMap ?? this.colorMap;
    return { config, colorMap, key: JSON.stringify([config, colorMap]) };
  }

  setConfig(config: SpectrogramConfig): boolean {
    this.config = config;
    return this.follow();
  }

  setColorMap(colorMap: ColorMapValue): boolean {
    this.colorMap = colorMap;
    return this.follow();
  }

  setOwn(trackId: TrackId, settings: SpectrogramTrackSettings | null): boolean {
    const old = this.own.get(trackId)?.settings;
    const { config = null, colorMap = null } = settings ?? {};
    if ((old?.config ?? null) === config && (old?.colorMap ?? null) === colorMap) return false;
    const before = this.of(trackId);
    if (config === null && colorMap === null) this.own.delete(trackId);
    else this.keep(trackId, { config, colorMap });
    return this.of(trackId).key !== before.key;
  }

  private keep(trackId: TrackId, settings: SpectrogramTrackSettings): void {
    this.own.set(trackId, { settings, style: this.styleWith(settings) });
  }

  /** After a change of the shared ones: no track's own style changes without that of the rest. */
  private follow(): boolean {
    const { key } = this.shared;
    this.shared = this.styleWith({});
    for (const [trackId, { settings }] of [...this.own]) this.keep(trackId, settings);
    return this.shared.key !== key;
  }

  clear(): void {
    this.own.clear();
  }
}
