import { trackKind } from './trackKind';
import { isSameSpectrogramConfig } from './spectrogramSettings';
import type { ClipTrack } from './types/clip';
import type { ColorMapValue, RenderMode, SpectrogramConfig } from './types/spectrogram';

/** A change of how a track is drawn. A field left out (`undefined`) stays; `null` takes it away. */
export interface TrackViewChange {
  readonly renderMode?: RenderMode;
  readonly spectrogramConfig?: SpectrogramConfig | null;
  readonly spectrogramColorMap?: ColorMapValue | null;
}

/** The fields of a track that {@link changeTrackView} reads. */
export type TrackView = Pick<
  ClipTrack,
  'kind' | 'renderMode' | 'spectrogramConfig' | 'spectrogramColorMap'
>;

/**
 * A track with a change of how it is drawn, or the same object when the change
 * draws nothing else (an arrangement makes no undo step of that): in both
 * editors. A config is compared by its fields, a list of colours by its
 * colours. A MIDI track is drawn as a piano roll: its render mode stays.
 */
export function changeTrackView<T extends TrackView>(track: T, change: TrackViewChange): T {
  const { renderMode, spectrogramConfig, spectrogramColorMap } = change;
  const newMode =
    renderMode != null &&
    trackKind(track) !== 'midi' &&
    renderMode !== (track.renderMode ?? 'waveform');
  const newConfig =
    spectrogramConfig !== undefined &&
    !isSameSpectrogramConfig(track.spectrogramConfig, spectrogramConfig);
  const newColorMap =
    spectrogramColorMap !== undefined &&
    !sameColorMap(track.spectrogramColorMap, spectrogramColorMap);
  if (!newMode && !newConfig && !newColorMap) return track;
  const next = {
    ...track,
    ...(newMode && { renderMode }),
    ...(newConfig && { spectrogramConfig }),
    ...(newColorMap && { spectrogramColorMap }),
  };
  if (next.spectrogramConfig === null) delete next.spectrogramConfig;
  if (next.spectrogramColorMap === null) delete next.spectrogramColorMap;
  return next as T;
}

function sameColorMap(
  a: ColorMapValue | null | undefined,
  b: ColorMapValue | null | undefined
): boolean {
  if (a == null || b == null || typeof a === 'string' || typeof b === 'string') {
    return (a ?? null) === (b ?? null);
  }
  return (
    a.length === b.length &&
    a.every((color, i) => color.length === b[i].length && color.every((c, j) => c === b[i][j]))
  );
}
