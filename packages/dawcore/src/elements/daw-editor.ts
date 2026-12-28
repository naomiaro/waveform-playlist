import { LitElement, html, css, nothing, unsafeCSS } from 'lit';
import type { ReactiveController } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { classMap } from 'lit/directives/class-map.js';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import type {
  AnnotationData,
  ArrangementTrack,
  NewTrack,
  AudioClip,
  ClipSegment,
  ClipTrack,
  Fade,
  FadeType,
  Timebase,
  TrackKind,
  LoadingClip,
  MidiClip,
  NotesPlace,
  PixelAtBeat,
  PeakData,
  SnapTo,
  MeterEntry,
  MusicalTime,
  SnapTempo,
  SpectrogramConfig,
  StoredSelection,
  ColorMapValue,
  ClipControlsText,
  ClipId,
  ClipShortcutAction,
  ClipShortcutMap,
  ShortcutBindings,
  TrackClip,
  TrackId,
} from '@waveform-playlist/core';
import type {
  StoredTrackDescriptor,
  TrackExtras,
  TrackRenderMode,
  TrackWithId,
  ClipDescriptor,
  DeclaredClipDescriptor,
  DeclaredDomClipDescriptor,
  DeclaredDropClipDescriptor,
  TrackConfig,
  UpdateTrackOptions,
  EditorCallOptions,
  ClipConfig,
  RefusedClip,
} from '../types';
import { renamedAnnotation } from '../annotations/annotation-play';
import type { AnnotationPlayTrack } from '../annotations/annotation-play';
import { createEditorPlayback } from '../controllers/editor-playback';
import {
  drawnRenderMode,
  isDomClip,
  trackDescriptorRenderMode,
  warnBothDrawnAsSpectrogram,
} from '../types';
import {
  createMixerGesture,
  clipBoxName,
  clipControlsText,
  clipPixelWidth,
  clipTabStop,
  fitTakePeaks,
  isPlayingOrStarting,
  selectedTrackAfterAbsence,
  tempoOf,
  shownPhase,
  storedSelection,
  clipEndUnits,
  clipSourceSamples,
  clipTimeSeconds,
  clipTimeUnits,
  clipTimelineSamples,
  isDecidedPanLaw,
  isLoadingClip,
  isMidiClip,
  isSnapTo,
  isValidPpqn,
  isValidTempo,
  beatPixels,
  latencySamples,
  microphoneRefusal,
  refuseSignalAsOptions,
  trackKind,
  endlessTimelineEnd,
  DEFAULT_WAVE_HEIGHT,
  DEFAULT_TIMESCALE_HEIGHT,
  DEFAULT_BAR_WIDTH,
  DEFAULT_BAR_GAP,
  shownClipName,
  shownTrackName,
  FORCED_COLORS_QUERY,
  FORCED_SELECTED_TRACK_BAR_WIDTH,
  FORCED_SYSTEM_COLORS,
  TOUCH_HOLD_ACTION,
  SELECTED_TRACK_BAR_WIDTH,
  SELECTED_TRACK_LINE_WIDTH,
  shownValue,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  DEFAULT_ZOOM_LEVELS,
  type NumberRule,
  POSITIVE_RULE,
  WHOLE_PIXELS_RULE,
  isGridDrawn,
  DEFAULT_CLIP_HEADER_HEIGHT,
  DEFAULT_CLIP_LIST_LABEL,
  DEFAULT_CLIP_SHORTCUTS,
  DEFAULT_EMPTY_TRACKS_HEIGHT,
  recordingPreviewName,
  timelineLabel as shownTimelineLabel,
  DEFAULT_EDITOR_LABEL,
  annotationHandleWidth,
  DEFAULT_TIMELINE_LABEL,
  DEFAULT_FADE_TYPE,
  isToggleInput,
  mixPeaksToMono,
  readableText,
  remapBindings,
  sampleLineZoom,
  drawnRows,
  createClipId,
  createTrackId,
} from '@waveform-playlist/core';
import { PeakPipeline, type PeakSlice } from '../workers/peakPipeline';
import { audioOf, peaksSourceOf, sourceRateOf, type PeaksSource } from '../workers/peaksSource';
import { KeptByClip } from '../workers/keptByClip';
import { segmentsBetween, TempoSteps } from '../workers/tempoSteps';
import type { TempoEdge } from '../workers/tempoSteps';
import { warnCoarsePeaks } from '../workers/coarsePeaks';
import { PeaksFiles } from '../interactions/peaks-files';
import {
  DEFAULT_TIME_SIGNATURE,
  firstTimeSignature,
  meterFrom,
  meterPpqnProblem,
  metersIn,
  readMeterEntries,
  readTimeSignature,
  sameMeters,
  type TimeSignature,
} from '../utils/editor-meter';
import type { DawTrackElement } from './daw-track';
import type { DawPlayheadElement } from './daw-playhead';
// Register the visual child elements this editor's template always renders.
// The shadow template emits <daw-playhead>/<daw-waveform>/<daw-ruler> directly,
// so the editor must guarantee they're defined. Without these side-effect
// imports, importing daw-editor alone (not the package barrel) leaves the
// elements un-upgraded — querySelector returns generic HTMLElements, and calls
// like playhead.setPosition() throw "is not a function". (Module caching +
// @customElement make this safe to import here and from the index barrel.)
import './daw-playhead';
import './daw-waveform';
import './daw-ruler';
import {
  announceArrangement,
  announceFailure,
  attachPlayback,
  playStateChanged,
  songTempoOf,
  midiClipAt,
  callPastAdapter,
  clipFacts,
  clipRows,
  createArrangement,
  EditorEngine,
  takeRefusal,
  trackRemovalRefusal,
  isClipInPlace,
} from '@waveform-playlist/engine';
import type {
  Arrangement,
  ArrangementChangeInfo,
  ArrangementRemovedClip,
  ClipFacts,
  MixerChangeOptions,
  PlayoutAdapter,
  RecordingTake,
  TrackMixerValues,
} from '@waveform-playlist/engine';
import { DEFAULT_TRACK_MIX, declaredPanLaw, mixOfElement, mixOfTrack } from '../utils/track-mix';
import { TRACK_CONTROLS_PARTS } from '../elements/daw-track-controls';
import '../elements/daw-grid';
import { clipStyles, themeVar } from '../styles/theme';
import { ViewportController } from '../controllers/viewport-controller';
import { AudioResumeController } from '../controllers/audio-resume-controller';
import { RecordingController } from '../controllers/recording-controller';
import type {
  ReadonlyRecordingSession,
  RecordingOptions,
  SavedTake,
} from '../controllers/recording-controller';
import { AnnotationController } from '../controllers/annotation-controller';
import type { DawAnnotationTrackElement } from './daw-annotation-track';
import { clipAudioChanges } from '@dawcore/spectrogram';
import { SpectrogramController } from '../controllers/spectrogram-controller';
import { PointerHandler } from '../interactions/pointer-handler';
import type { ClipControlsHost } from '../interactions/clip-controls-host';
import { ClipList } from '../interactions/clip-list';
import { ClipPointerHandler } from '../interactions/clip-pointer-handler';
import { AnnotationDragHandler } from '../interactions/annotation-drag';
import { CANCELABLE_TOUCH } from '../interactions/touch-hold';
import { TrackReorderHandler } from '../interactions/track-reorder-handler';
import type {
  DawSelectionDetail,
  DawTrackIdDetail,
  DawTrackSelectDetail,
  DawTrackUpdateDetail,
  DawTrackErrorDetail,
  DawClipErrorDetail,
  DawClipIdDetail,
  DawClipSelectDetail,
  DawRecordingErrorDetail,
  DawErrorDetail,
  DawTimeFormatChangeDetail,
  LoadFilesResult,
} from '../events';
import {
  isTimeDisplayFormat,
  TIME_DISPLAY_FORMATS,
  type TimeDisplayFormat,
} from '../utils/time-display-format';
import { AnnouncingElement, announcementStyles } from './announcing-element';
import type { EntryGroup } from '../interactions/entry-group';
import { loadFiles as loadFilesImpl, type DroppedFileEntry } from '../interactions/file-loader';
import {
  loadMidiImpl,
  type MidiLoaderHost,
  type MidiLoadOptions,
  type MidiLoadResult,
} from '../interactions/midi-loader';
import { AdapterErrorInbox } from '../interactions/adapter-error-inbox';
import { addRecordedClip } from '../interactions/recording-clip';
import { splitAtPlayhead as performSplitAtPlayhead } from '../interactions/split-handler';
import {
  cancelPeaksInProgress,
  peakSlice,
  syncPeaksForChangedClips,
} from '../interactions/clip-peak-sync';
import {
  isSameAudio,
  spectrogramPart,
  type SpectrogramPart,
} from '../interactions/spectrogram-parts';
import {
  buildArrangementTrack,
  buildLoadingClip,
  buildMidiClip,
  clipKindError,
  clipOverlapError,
  clipRefusal,
  clipSourceOf,
  entryIndex,
  isMidiDescriptor,
  wrongFieldError,
} from '../interactions/track-entry';
import { LoadAnnouncer } from '../interactions/load-announcer';
import { clipSeconds, loadedTrack, mixOf } from '../interactions/arrangement-view';
import { normalizeHandedIn, swapArrangement } from '../interactions/arrangement-swap';
import { trackDragChanged } from '../interactions/drag-watch';
import { moveClipToTrack, trackHoldingClip, takeOverClips } from '../interactions/clip-rehome';
import { abortError, PlaySignals, reasonOf } from '../interactions/abort';
import {
  CLIP_ELEMENT_SELECTOR,
  clipElementsIn,
  isClipElement,
  isMidiClipElement,
  peaksSrcOf,
  type ClipElement,
} from '../interactions/clip-elements';
import {
  refreshLinkStates,
  detachedWarning,
  isUpgradedClip,
  type AudioClipLinkValues,
  type BaseClipLinkValues,
  type ClipChange,
  type MidiClipLinkValues,
  type LinkState,
  type TrackLinkValues,
} from '../interactions/element-links';
import {
  fadeValues,
  requestedFade,
  type FadeSide,
  withFades,
  withValidFadeTypes,
} from '../interactions/clip-fades';
import { EffectsManager } from '../effects/effects-manager';
import { exportAudioImpl } from '../interactions/export-audio';
import { renderClipFades, type ClipFadeSource } from '../interactions/clip-fade-overlay';
import type { ExportOptions } from '../interactions/export-audio';
import type { EffectState, SerializedEffectEntry } from '../effects/types';
import { loadWaveformDataFromUrl } from '../interactions/peaks-loader';
import { ScrollSyncController } from '../controllers/scroll-sync-controller';
import { TimelineFocusController } from '../controllers/timeline-focus-controller';
import { PlaybackAnimationController } from '../controllers/playback-animation-controller';
import { installCommand } from '../utils/install-command';
import { warnOnce } from '../utils/transport-capability';
import { enclosingEditorOf } from '../utils/host-editor';
import { FocusAfterTrackRemoval } from '../interactions/focus-after-track-removal';
import { assignEditorSlots, hasControlsContent } from '../interactions/controls-rows';
import { holdControlsFocus } from '../interactions/focus-across-reorder';
import type { TrackControlHost, TrackControlState } from '../interactions/track-control-host';
import {
  resolveTrackControlStrings,
  type DawTrackControlStrings,
  type ResolvedTrackControlStrings,
} from './track-control-strings';
import {
  ATTRIBUTE_TEXT,
  drawnNumber,
  requestedNumber,
  waveformNumbers,
} from '../utils/html-numbers';
import {
  AUDIO_CLIP_NUMBERS,
  MIDI_CLIP_NUMBERS,
  TRACK_NUMBERS,
  withValidNumbers,
} from '../utils/number-specs';
import { declaredTimebase } from '../utils/declared-timebase';
import type { DataNumberSpec, DrawnNumberSpec } from '../utils/html-numbers';

/** The scroll area's height before its first render: its default `min-height`. */
const UNRENDERED_SCROLL_AREA_HEIGHT = DEFAULT_EMPTY_TRACKS_HEIGHT;

/**
 * A track registered and not in the arrangement yet (#848): a `<daw-track>`
 * (read when it enters, with clips `addClip()` gave it meanwhile), or a
 * declaration with no element (`addTrack()`, a dropped file) and its mix.
 */
type PendingEntry =
  | { element: DawTrackElement; extraClips: DeclaredDropClipDescriptor[] }
  | { descriptor: StoredTrackDescriptor; mix: TrackMixerValues };

/**
 * The values an audio clip's change is computed from: the live values with
 * the request applied (#848), and the fades as the arrangement will hold them
 * (#489; a fade the request does not name is the clip's own object).
 */
type AudioClipUpdate = Omit<AudioClipLinkValues, FadeField> & {
  fadeIn: Fade | undefined;
  fadeOut: Fade | undefined;
};
type FadeField = 'fadeIn' | 'fadeOut' | 'fadeInType' | 'fadeOutType';

/** What a row of the template reads about its track (#848: from the arrangement and the extras). */
interface RowInfo {
  name: string;
  kind: TrackKind;
  renderMode: TrackRenderMode;
}

/** The times and the name of a clip, as its element and `editor.tracks` show them. */
function baseClipValues(clip: TrackClip | LoadingClip): BaseClipLinkValues {
  return { ...clipSeconds(clip), name: clip.name ?? '' };
}
function audioClipValues(clip: AudioClip | LoadingClip) {
  return { ...baseClipValues(clip), gain: clip.gain ?? 1, ...fadeValues(clip) };
}
function midiClipValues(clip: MidiClip) {
  return {
    ...baseClipValues(clip),
    midiNotes: clip.midiNotes,
    midiChannel: clip.midiChannel ?? null,
    midiProgram: clip.midiProgram ?? null,
  };
}

/** Whether two times share a unit of the clip-time grid: the same time to the arrangement. */
const sameTime = (a: number, b: number): boolean => clipTimeUnits(a) === clipTimeUnits(b);

/**
 * Where a clip given a `start` is. On a track placed by ticks `startTick`
 * decides: a clip given a new start leaves its old tick, and the arrangement gives
 * it the tick of the new start, as `moveClip()` does. A start that is the same
 * keeps both.
 */
function placeFrom(clip: TrackClip, start: number): Pick<TrackClip, 'start' | 'startTick'> {
  return sameTime(start, clip.start)
    ? { start: clip.start, startTick: clip.startTick }
    : { start, startTick: undefined };
}

/** The fields of a clip config or change that the rules take, each other one left out with a warning (#980). */
function validClipFields<T extends Partial<ClipConfig>>(
  given: T,
  isMidi: boolean,
  call: string
): T {
  return isMidi
    ? withValidNumbers(given, MIDI_CLIP_NUMBERS, call)
    : withValidFadeTypes(withValidNumbers(given, AUDIO_CLIP_NUMBERS, call), call);
}

/**
 * The descriptor of a clip from an `addTrack()` / `addClip()` config: no
 * element, a new id, the kind of its track. The config has no field of the
 * other kind (`wrongFieldError`).
 */
function clipDescriptorOf(
  given: ClipConfig,
  kind: TrackKind,
  call: string
): DeclaredDropClipDescriptor & { clipId: ClipId } {
  const config = validClipFields(given, kind === 'midi', call);
  const base = {
    kind: 'drop' as const,
    clipId: createClipId(),
    start: config.start ?? 0,
    duration: config.duration ?? 0,
    offset: config.offset ?? 0,
    name: config.name ?? '',
  };
  if (kind === 'midi') {
    return {
      ...base,
      midiNotes: config.midiNotes ?? [],
      midiChannel: config.midiChannel ?? null,
      midiProgram: config.midiProgram ?? null,
    };
  }
  return {
    ...base,
    src: config.src ?? '',
    peaksSrc: config.peaksSrc ?? '',
    gain: config.gain ?? 1,
    fadeIn: config.fadeIn ?? 0,
    fadeOut: config.fadeOut ?? 0,
    fadeInType: config.fadeInType ?? null,
    fadeOutType: config.fadeOutType ?? null,
  };
}

/** The extras of a track entering with this declaration: every clip it takes, with its `peaks-src`. */
function extrasOf(descriptor: StoredTrackDescriptor): TrackExtras {
  return {
    kind: descriptor.kind,
    renderMode: descriptor.renderMode,
    spectrogramConfig: descriptor.spectrogramConfig,
    src: descriptor.src,
    peaksSrc: new Map(
      descriptor.clips.flatMap((c) => (c.clipId ? [[c.clipId, c.peaksSrc ?? ''] as const] : []))
    ),
  };
}

/** A `<daw-track>` of kind audio whose `render-mode` is `'both'`, drawn as a spectrogram (#491). */
function bothOnAudioTrack(trackEl: DawTrackElement): boolean {
  return trackEl.kind !== 'midi' && trackEl.renderMode === 'both';
}
/**
 * The name a track stores: a string as it is given (`''` included, drawn
 * as `untitledTrack`); any other value (`0`, `false`, `null`) is `''` (#484).
 */
function storedTrackName(name: unknown): string {
  return typeof name === 'string' ? name : '';
}

// Built when thrown, so a bundler can drop it with the code that throws it.
const noAdapterError = (): string =>
  'No PlayoutAdapter set on <daw-editor>. ' +
  'Set editor.adapter before use.\n\n' +
  '  // Option 1: Native Web Audio (no Tone.js)\n' +
  '  ' +
  installCommand('@dawcore/transport') +
  '\n' +
  "  import { NativePlayoutAdapter } from '@dawcore/transport';\n" +
  '  editor.adapter = new NativePlayoutAdapter(new AudioContext());\n\n' +
  '  // Option 2: Tone.js (effects, MIDI synths)\n' +
  '  ' +
  installCommand('@waveform-playlist/playout') +
  '\n' +
  "  import { createToneAdapter } from '@waveform-playlist/playout';\n" +
  '  editor.adapter = createToneAdapter();';

const WAVEFORM = waveformNumbers('daw-editor');
const drawn = (attribute: string, fallback: number, rule: NumberRule): DrawnNumberSpec => ({
  element: 'daw-editor',
  attribute,
  fallback,
  rule,
});
const SAMPLES_PER_PIXEL = drawn('samples-per-pixel', DEFAULT_SAMPLES_PER_PIXEL, POSITIVE_RULE);
const TICKS_PER_PIXEL = drawn('ticks-per-pixel', 24, POSITIVE_RULE);
const CLIP_HEADER_HEIGHT = drawn(
  'clip-header-height',
  DEFAULT_CLIP_HEADER_HEIGHT,
  WHOLE_PIXELS_RULE
);

/**
 * The name in a clip's header, with the whole name as its tooltip: a long one
 * is cut with an ellipsis. React's `ClipHeader` draws it the same way (#1168).
 */
const clipHeaderName = (name: string) => html`<span title=${name}>${name}</span>`;

/** The tempo of a timeline that was given none. */
const DEFAULT_BPM = 120;
const firstBpm = (tempos: MusicalTime['tempos']): number => tempos[0]?.bpm ?? DEFAULT_BPM;

/** The times a clip's box is drawn from. A MIDI clip's length in ticks counts before its seconds. */
type DrawnTimes = Pick<TrackClip, 'start' | 'duration' | 'startTick' | 'durationTicks'>;

type TempoConversions = Pick<SnapTempo, 'secondsToTicks' | 'ticksToSeconds'>;

/** What a page does instead when the timeline has several tempos. */
const SET_THEM_ALL = 'Set them with arrangement.setMusicalTime()';

/** The tempo and the tick resolution place clips and tick-based annotations in
 *  time: an invalid value is refused, so a typo moves nothing (#980). */
const BPM: DataNumberSpec = {
  element: 'daw-editor',
  attribute: 'bpm',
  fallback: DEFAULT_BPM,
  // Text must be all a number; the number itself is core's tempo rule.
  rule: { kind: 'float', strict: true, isValid: isValidTempo },
};
const PPQN: DataNumberSpec = {
  element: 'daw-editor',
  attribute: 'ppqn',
  fallback: 960,
  // Text must be all digits; the number itself is core's ppqn rule.
  rule: { kind: 'integer', strict: true, isValid: isValidPpqn },
};

/** The outcome of `_settleEntry` for a track that entered. */
const ENTERED: unique symbol = Symbol('entered');

/** The strip's parts, forwarded by the editor as `track-controls-<part>`. */
const TRACK_CONTROLS_EXPORTPARTS = TRACK_CONTROLS_PARTS.map(
  (part) => part + ': track-controls-' + part
).join(', ');

/** What a clip under a changing tempo is drawn from (`_tempoPeaks`). */
type TempoPeaks = PeakData & { segments?: ClipSegment[] };

/** The attributes that name a part for a screen reader, and what a blank one is read as. */
const SPOKEN_LABELS = [
  ['timelineLabel', DEFAULT_TIMELINE_LABEL],
  ['clipLabel', DEFAULT_CLIP_LIST_LABEL],
] as const;

/** Drawn over the selected clip, inside its box. */
const SELECTED_CLIP_MARK = html`<div class="selected-clip-mark" aria-hidden="true"></div>`;

/** Drawn over the selected track's controls row and timeline row. */
const SELECTED_MARK = html`<div class="selected-mark" aria-hidden="true"></div>`;

/**
 * The changes of an arrangement for which the engine gives its adapter tracks,
 * so an adapter may build its audio nodes again (engine's `TracksChange`); for
 * the others it calls the mix setters, or nothing (an adapter without
 * `setTrackPanLaw` is sent the track again; one without `updateTrack` too,
 * every track: its chains then wait for the next change of the tracks). By
 * name, not by `tracksVersion`: that is the arrangement's own, and while a
 * change is delivered it can be past what the adapter has.
 */
const REACHES_ADAPTER_TRACKS: Record<ArrangementChangeInfo['type'], boolean> = {
  set: true,
  add: true,
  remove: true,
  update: true,
  restore: true,
  load: true,
  recompute: true,
  reorder: false,
  restoreMix: false,
  mixer: false,
  recording: false,
  history: false,
};

@customElement('daw-editor')
export class DawEditorElement
  extends AnnouncingElement
  implements MidiLoaderHost, TrackControlHost, ClipControlsHost
{
  /** The zoom, in samples per pixel. The text is read by HTML's float rules;
   *  a value that is not a number above 0 draws the default, 1024, with a
   *  warning (the native rule, #980; until then it kept the previous zoom). No
   *  clip's peaks limit it (#1262). */
  @property({ attribute: 'samples-per-pixel', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get samplesPerPixel(): number {
    return this._samplesPerPixel;
  }
  set samplesPerPixel(given: number | string | null) {
    const old = this._samplesPerPixel;
    this._samplesPerPixel = drawnNumber(given, SAMPLES_PER_PIXEL);
    this.requestUpdate('samplesPerPixel', old);
  }
  private _samplesPerPixel = DEFAULT_SAMPLES_PER_PIXEL;

  private _timeFormat: TimeDisplayFormat = 'hh:mm:ss.sss';

  /**
   * Time display format used by <daw-time-display> and (future, #463) the
   * selection inputs. Lives on the editor — the target element owns the
   * state, and the transport controls show it and set it.
   *
   * The `time-format` attribute is the page's declaration of the starting
   * format, as `<input value>` is: `timeFormat` is live, and setting it (a
   * pick in `<daw-time-format>` too) never writes the attribute (#976). An
   * invalid value is ignored with a warning; the attribute keeps the page's
   * text. Unlike `<input>`, there is no dirty flag: a later attribute change
   * is a request, as for `<daw-track volume>`, and sets the format also after
   * a pick, and removing the attribute goes back to `'hh:mm:ss.sss'`.
   */
  // useDefault: removing the attribute hands the setter the default rather
  // than null.
  @property({ attribute: 'time-format', noAccessor: true, useDefault: true })
  get timeFormat(): TimeDisplayFormat {
    return this._timeFormat;
  }
  set timeFormat(value: TimeDisplayFormat) {
    if (!isTimeDisplayFormat(value)) {
      console.warn(
        '[dawcore] timeFormat: invalid format ' +
          shownValue(value) +
          ' ignored. Valid formats: ' +
          TIME_DISPLAY_FORMATS.join(', ')
      );
      return;
    }
    if (value === this._timeFormat) return;
    const old = this._timeFormat;
    this._timeFormat = value;
    this.requestUpdate('timeFormat', old);
    this.dispatchEvent(
      new CustomEvent<DawTimeFormatChangeDetail>('daw-time-format-change', {
        bubbles: true,
        composed: true,
        detail: { format: value },
      })
    );
  }

  /** Set the time display format. Sugar over the `timeFormat` property. */
  setTimeFormat(format: TimeDisplayFormat): void {
    this.timeFormat = format;
  }

  // wave-height, bar-width, bar-gap and clip-header-height follow the native
  // rule (#980): the text is read by HTML's rules (integer for the heights,
  // float for the bars), and an invalid value draws the default, with a
  // warning; the attribute keeps the page's text.
  @property({ attribute: 'wave-height', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get waveHeight(): number {
    return this._waveHeight;
  }
  set waveHeight(given: number | string | null) {
    const old = this._waveHeight;
    this._waveHeight = drawnNumber(given, WAVEFORM.waveHeight);
    this.requestUpdate('waveHeight', old);
  }
  private _waveHeight = DEFAULT_WAVE_HEIGHT;
  @property({ type: Boolean }) timescale = false;
  /** Draws the timeline grid behind the tracks: the ruler's lines in time mode, bars and beats in beats mode. */
  @property({ type: Boolean }) grid = false;
  /** Draws every clip as one channel. Bars average the channels' lowest and highest
   *  values; the line at the closest zooms is their true mix. */
  @property({ type: Boolean }) mono = false;
  /**
   * Whether peaks are generated from the audio of a clip that was given some
   * (its `waveformData`, a `peaks-src` file). Off (the default), the clip is
   * drawn only from those: scaled to the clip when they are at another sample
   * rate than the AudioContext, and blank at a zoom finer than they reach. On,
   * generated ones replace peaks at another rate as soon as they are ready, and
   * serve the zooms that peaks at the context's rate do not reach. The React
   * editor's `regeneratePeaks`.
   */
  @property({ type: Boolean, attribute: 'regenerate-peaks' }) regeneratePeaks = false;
  @property({ attribute: 'bar-width', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get barWidth(): number {
    return this._barWidth;
  }
  set barWidth(given: number | string | null) {
    const old = this._barWidth;
    this._barWidth = drawnNumber(given, WAVEFORM.barWidth);
    this.requestUpdate('barWidth', old);
  }
  private _barWidth = DEFAULT_BAR_WIDTH;
  @property({ attribute: 'bar-gap', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get barGap(): number {
    return this._barGap;
  }
  set barGap(given: number | string | null) {
    const old = this._barGap;
    this._barGap = drawnNumber(given, WAVEFORM.barGap);
    this.requestUpdate('barGap', old);
  }
  private _barGap = DEFAULT_BAR_GAP;
  @property({ type: Boolean, attribute: 'rounded-bars' }) roundedBars = false;
  @property({ type: Boolean, attribute: 'file-drop' }) fileDrop = false;
  @property({ type: Boolean, attribute: 'clip-headers' }) clipHeaders = false;
  /** Draws each clip's fades: a see-through fill above the fade curve and a 1 px line along it (React's `<WaveformFades />`). Fades are heard either way. */
  @property({ type: Boolean }) fades = false;
  /** Scale each clip's drawn waveform by its `gain` (clamped to the channel
   *  height), so levelled clips look the way they sound. Off by default:
   *  waveforms show source level. Draw-time only — no peak regeneration. */
  @property({ type: Boolean, attribute: 'gain-scaled-waveforms' }) gainScaledWaveforms = false;
  @property({ attribute: 'clip-header-height', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get clipHeaderHeight(): number {
    return this._clipHeaderHeight;
  }
  set clipHeaderHeight(given: number | string | null) {
    const old = this._clipHeaderHeight;
    this._clipHeaderHeight = drawnNumber(given, CLIP_HEADER_HEIGHT);
    this.requestUpdate('clipHeaderHeight', old);
  }
  private _clipHeaderHeight = DEFAULT_CLIP_HEADER_HEIGHT;
  @property({ type: Boolean, attribute: 'interactive-clips' }) interactiveClips = false;
  /**
   * For fingers, as React's `touchOptimized`: one holds for 250 ms (core's
   * `TOUCH_HOLD_DELAY`), within 5 px, before it picks up a clip, a trim handle,
   * an annotation's edge or a track's grip, which moves once the finger has
   * moved more than 3 px, so a swipe that starts on one scrolls; and the trim handles are 24 px wide instead of 8. A mouse and a
   * pen drag as without it. Read at each press.
   */
  @property({ type: Boolean, attribute: 'touch-optimized', noAccessor: true })
  get touchOptimized(): boolean {
    return this._touchOptimized;
  }
  set touchOptimized(value: boolean) {
    const next = Boolean(value);
    const old = this._touchOptimized;
    if (next === old) return;
    this._touchOptimized = next;
    this.requestUpdate('touchOptimized', old);
    this._notifyTrackControls(); // the grips draw it
  }
  private _touchOptimized = false;
  /**
   * The spoken name of the scroll area, a `role="region"` that is a Tab stop
   * while it has something to scroll (#1122). Empty, blank or removed:
   * `Timeline` (core's `DEFAULT_TIMELINE_LABEL`), as React's
   * `<WaveformViewOptions timelineLabel>`. A region is a landmark: give each
   * editor on a page its own name.
   */
  @property({ attribute: 'timeline-label' }) timelineLabel = '';
  /**
   * The spoken name of the list of clips (#1113), a `role="listbox"` that is
   * there while `interactive-clips` is on. Empty, blank or removed: `Clips`
   * (core's `DEFAULT_CLIP_LIST_LABEL`), as React's `<WaveformTracks clipLabel>`.
   */
  @property({ attribute: 'clip-label' }) clipLabel = '';
  /**
   * Keys of the clip list in place of the defaults (core's
   * `DEFAULT_CLIP_SHORTCUTS`): one binding per action, and an action left out
   * keeps its own. They act on the clip that has the focus.
   */
  @property({ attribute: false, noAccessor: true })
  get clipShortcuts(): ClipShortcutMap | null {
    return this._clipShortcuts;
  }
  set clipShortcuts(value: ClipShortcutMap | null) {
    this._clipShortcuts = value;
    this._clipBindings = remapBindings(DEFAULT_CLIP_SHORTCUTS, value);
  }
  private _clipShortcuts: ClipShortcutMap | null = null;
  /** @internal */
  _clipBindings: ShortcutBindings<ClipShortcutAction> = remapBindings(DEFAULT_CLIP_SHORTCUTS, null);
  /**
   * The words of a `<daw-clip-controls>` linked to this editor, English for
   * each key left out or blank (core's `ClipControlsText`). A new object is a
   * new value; changing the object in place redraws nothing.
   */
  @property({ attribute: false, noAccessor: true })
  get clipControlsText(): Partial<ClipControlsText> | undefined {
    return this._clipControlsWords;
  }
  set clipControlsText(value: Partial<ClipControlsText> | undefined) {
    this._clipControlsWords = value;
    this._notifyClipControls();
  }
  private _clipControlsWords: Partial<ClipControlsText> | undefined = undefined;
  /**
   * Enable vertical track reordering UI: grip + move up/down buttons on each
   * track's controls (the strip's, and every `<daw-track-grip>` /
   * `<daw-move-track-button>` linked to this editor). Reordering is purely
   * organizational. Turning it off cancels a reorder drag in progress.
   */
  @property({ type: Boolean, attribute: 'track-reordering', noAccessor: true })
  get trackReordering(): boolean {
    return this._trackReordering;
  }
  set trackReordering(value: boolean) {
    // Any value reads as a boolean (`1`, `'yes'`); only a change notifies.
    const next = Boolean(value);
    const old = this._trackReordering;
    if (next === old) return;
    this._trackReordering = next;
    this.requestUpdate('trackReordering', old);
    if (!next) this._trackReorderDrag.cancel();
    this._notifyTrackControls();
  }
  private _trackReordering = false;
  /**
   * Default spectrogram FFT/render config inherited by tracks with
   * `render-mode="spectrogram"` that do not set their own. Wired into the
   * orchestrator by `SpectrogramController`.
   */
  @property({ attribute: false, noAccessor: true })
  get spectrogramConfig(): SpectrogramConfig | null {
    return this._spectrogramConfig;
  }
  set spectrogramConfig(value: SpectrogramConfig | null) {
    const old = this._spectrogramConfig;
    this._spectrogramConfig = value;
    this._spectrogramController?.setEditorConfig(value);
    this.requestUpdate('spectrogramConfig', old);
  }
  private _spectrogramConfig: SpectrogramConfig | null = null;

  /**
   * Default color map for spectrogram tracks. Tracks may override via
   * their own per-track property in a future iteration. Separate from
   * `spectrogramConfig` because `ColorMapValue` is not part of the
   * `SpectrogramConfig` shape.
   */
  @property({ attribute: false, noAccessor: true })
  get spectrogramColorMap(): ColorMapValue | null {
    return this._spectrogramColorMap;
  }
  set spectrogramColorMap(value: ColorMapValue | null) {
    const old = this._spectrogramColorMap;
    this._spectrogramColorMap = value;
    this._spectrogramController?.setEditorColorMap(value);
    this.requestUpdate('spectrogramColorMap', old);
  }
  private _spectrogramColorMap: ColorMapValue | null = null;

  private _ensureSpectrogramController(): SpectrogramController {
    if (!this._spectrogramController) {
      this._spectrogramController = new SpectrogramController(
        this,
        () =>
          new Worker(new URL('@dawcore/spectrogram/worker/spectrogram.worker', import.meta.url), {
            type: 'module',
          })
      );
      if (this._spectrogramConfig) {
        this._spectrogramController.setEditorConfig(this._spectrogramConfig);
      }
      if (this._spectrogramColorMap) {
        this._spectrogramController.setEditorColorMap(this._spectrogramColorMap);
      }
      for (const [trackId, { spectrogramConfig }] of this._extras) {
        if (spectrogramConfig)
          this._spectrogramController.setTrackConfig(trackId, spectrogramConfig);
      }
    }
    return this._spectrogramController;
  }

  /** Called by <daw-spectrogram> after transferControlToOffscreen. */
  _spectrogramRegisterCanvas(reg: {
    canvasId: string;
    canvas: OffscreenCanvas;
    clipId: ClipId;
    trackId: TrackId;
    channelIndex: number;
    chunkIndex: number;
    globalPixelOffset: number;
    widthPx: number;
    heightPx: number;
    mono?: boolean;
    segments?: readonly ClipSegment[];
    onDrawn?: () => void;
  }): void {
    const controller = this._ensureSpectrogramController();
    const part = this._spectrogramParts.get(reg.clipId);
    if (part) controller.setClipPart(reg.clipId, this._shownSpectrogramPart(reg.clipId, part));
    controller.registerCanvas(reg);
  }

  /** What the canvases of a clip show of its audio: while the pointer or a key holds its
   *  edge, the held part. */
  private _shownSpectrogramPart(clipId: ClipId, part: SpectrogramPart): SpectrogramPart {
    const { edit } = this._clips;
    const held = this._clipPointer.trimmedTimes(clipId) ?? (edit?.clipId === clipId ? edit : null);
    return held ? spectrogramPart(part, part.buffer, part.trackId, held) : part;
  }

  /** Called by <daw-spectrogram> on chunk unmount / element disconnect. */
  _spectrogramUnregisterCanvas(canvasId: string): void {
    this._spectrogramController?.unregisterCanvas(canvasId);
  }

  /**
   * Bring the spectrogram in line with the tracks: what each clip gives it
   * (its audio, its track and the part of the buffer it plays; `null` for a
   * clip on a track that does not draw a spectrogram, or without audio) is
   * compared with the last look by `@dawcore/spectrogram`'s
   * `clipAudioChanges`. A part that changed in any way (new audio, a move to
   * another track) is registered again, one that is only another part of the
   * same audio (a trim, a split) is told as that; a clip that moved off
   * a spectrogram track, lost its audio or left has its audio released. The
   * record of a part is the same object while nothing in it changes, so the
   * identity compare sees only real changes. Called on each structural change
   * and on a render-mode switch, by a `<daw-track>` or by `updateTrack`
   * (`_renderModeChanged`).
   */
  private _syncSpectrogramAudio(tracks: readonly ClipTrack[]): void {
    const parts = new Map<string, SpectrogramPart | null>();
    for (const track of tracks) {
      const drawn = this._renderModeOf(track.id) === 'spectrogram';
      for (const clip of track.clips) {
        // The clip's own audio only, as its waveform (clip-peak-sync.ts).
        const buffer = clip.audioBuffer;
        parts.set(
          clip.id,
          drawn && buffer
            ? spectrogramPart(this._spectrogramParts.get(clip.id), buffer, track.id, clip)
            : null
        );
      }
    }
    const previous = this._spectrogramParts;
    const { added, replaced, dropped, removed } = clipAudioChanges(previous, parts);
    this._spectrogramParts = parts;
    // The controller releases only what it registered, once.
    for (const clipId of [...dropped, ...removed]) {
      this._spectrogramController?.unregisterClipAudio(clipId);
    }
    for (const clipId of [...added, ...replaced]) {
      const [before, part] = [previous.get(clipId), parts.get(clipId)!];
      if (before && isSameAudio(before, part))
        this._spectrogramController?.setClipPart(clipId, part);
      else this._registerSpectrogramPart(clipId, part);
    }
  }
  /**
   * Give the spectrogram controller a clip's part. Eagerly creates the
   * controller via `_ensureSpectrogramController` so the audio data is queued
   * for the first render, even if no canvases have been registered yet. The
   * canvases there are are drawn again from what is registered here, so it is
   * the part they show.
   */
  private _registerSpectrogramPart(clipId: ClipId, part: SpectrogramPart): void {
    const { buffer, trackId } = part;
    const { offsetSamples, durationSamples } = this._shownSpectrogramPart(clipId, part);
    const channelData: Float32Array[] = [];
    for (let i = 0; i < buffer.numberOfChannels; i++) {
      channelData.push(buffer.getChannelData(i));
    }
    this._ensureSpectrogramController().registerClipAudio({
      clipId,
      trackId,
      channelData,
      sampleRate: buffer.sampleRate,
      offsetSamples,
      durationSamples,
    });
  }
  /**
   * What the timeline draws evenly: time (`'temporal'`) or bars (`'beats'`).
   * Audio tracks without a `timebase` go by it at a tempo change: in even time
   * they stay where they are, in even bars they stay on their beats. Changing it
   * moves nothing. Between two engines a change counts from the next one on,
   * and a tempo set in between goes by the value before it. Before the first
   * engine a tempo moves no clip that has no `startTick`.
   */
  @property({ attribute: 'scale-mode', noAccessor: true })
  get scaleMode(): 'temporal' | 'beats' {
    return this._scaleMode;
  }
  set scaleMode(value: 'temporal' | 'beats') {
    const old = this._scaleMode;
    this._scaleMode = value;
    // At once: a tempo set next in the same task goes by it.
    this._engine?.setAudioTimebase(this._audioTimebase);
    this.requestUpdate('scaleMode', old);
  }
  private _scaleMode: 'temporal' | 'beats' = 'temporal';
  private get _audioTimebase(): Timebase {
    return this._scaleMode === 'beats' ? 'ticks' : 'seconds';
  }
  /** The zoom in beats mode, in ticks per pixel; read as `samplesPerPixel`
   *  is (default 24). */
  @property({ attribute: 'ticks-per-pixel', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get ticksPerPixel(): number {
    return this._ticksPerPixel;
  }
  set ticksPerPixel(given: number | string | null) {
    const old = this._ticksPerPixel;
    this._ticksPerPixel = drawnNumber(given, TICKS_PER_PIXEL);
    this.requestUpdate('ticksPerPixel', old);
  }
  private _ticksPerPixel = 24;
  // Declared before bpm: Lit sets values given before the element upgraded in
  // declaration order, and with both of these `bpm` is only a number to show.
  /** Seconds to ticks, for a page that keeps its tempos outside the arrangement.
   *  With `ticksToSeconds` set too, the editor draws and snaps by the two, and `bpm`
   *  is only a number to show (#407). Without them it goes by every tempo of the
   *  arrangement (`arrangement.setMusicalTime()`), as the notes of MIDI clips always do. */
  @property({ attribute: false, noAccessor: true })
  get secondsToTicks(): ((seconds: number) => number) | undefined {
    return this._secondsToTicksFn;
  }
  set secondsToTicks(fn: ((seconds: number) => number) | undefined) {
    const old = this._secondsToTicksFn;
    this._secondsToTicksFn = fn;
    this.requestUpdate('secondsToTicks', old);
    if (fn !== old) this._onTempoCallbackSet();
  }
  private _secondsToTicksFn: ((seconds: number) => number) | undefined = undefined;
  /** Ticks to seconds, the other half of `secondsToTicks`: set both, or neither. */
  @property({ attribute: false, noAccessor: true })
  get ticksToSeconds(): ((ticks: number) => number) | undefined {
    return this._ticksToSecondsFn;
  }
  set ticksToSeconds(fn: ((ticks: number) => number) | undefined) {
    const old = this._ticksToSecondsFn;
    this._ticksToSecondsFn = fn;
    this.requestUpdate('ticksToSeconds', old);
    if (fn !== old) this._onTempoCallbackSet();
  }
  private _ticksToSecondsFn: ((ticks: number) => number) | undefined = undefined;
  /** The tempo the timeline starts with: the arrangement's
   *  (`arrangement.musicalTime`), whoever set it, and 120 when it has none. The
   *  editor holds no tempo of its own: setting `bpm` sets the tempo of the
   *  arrangement the editor plays now, and one handed in later keeps its own;
   *  one set before the element is defined keeps its own in either order.
   *  Only text that is all a number above 0 is taken ("96", not
   *  "96bpm" or "12o"), as `<input type=range>` does; anything else is ignored
   *  with a warning, and the tempo stays as it was (#980: a tempo change moves
   *  the clips). So is a tempo at which a clip would start or end at 2^22 s
   *  or later, one that would replace the several tempos of the timeline, and
   *  another tempo while the editor plays, waits to play or records.
   *  Removing the attribute sets 120. With both tick callbacks it is a number
   *  to show, which changes no tempo (#407). The clips move to their beats. */
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get bpm(): number {
    if (this._bpmToShow !== null) return this._bpmToShow;
    return firstBpm(this._arrangement.musicalTime.tempos);
  }
  set bpm(given: number | string | null) {
    const value = requestedNumber(given, BPM);
    if (value == null) return;
    if (this._hasTickCallbacks) {
      this._bpmToShow = value;
      this._updateMusicalTime();
      return;
    }
    const { tempos } = this._arrangementToSet.musicalTime;
    // 120 in a song with no tempo is one that is set: a file that is loaded keeps it.
    const isSet = tempos.length > 0 || given === null;
    const isOther = value !== firstBpm(tempos);
    if (isSet && !isOther) return;
    if (tempos.length > 1) {
      this._ignored('bpm', value, `the timeline has ${tempos.length} tempos. ${SET_THEM_ALL}`);
    } else {
      this._setMusicalTime({ tempos: [{ tick: 0, bpm: value }] }, 'bpm', value, isOther);
    }
  }
  /** The number the page gave while its tick callbacks are the tempo; `null`: none. */
  private _bpmToShow: number | null = null;
  /** The arrangement a tempo or a time signature that is set goes to: the one
   *  played, but the editor's own for what the page set before the element was
   *  defined. The order it was set in is not known then, and an arrangement
   *  handed in keeps its own (maintainer, 2026-12-27). */
  private get _arrangementToSet(): Arrangement {
    return this._isSettingPresets ? this._ownArrangement : this._arrangement;
  }
  /** Lit's first update sets again what the page set before the definition. */
  private _isSettingPresets = false;
  protected performUpdate(): void {
    this._isSettingPresets = !this.hasUpdated;
    try {
      super.performUpdate();
    } finally {
      this._isSettingPresets = false;
    }
  }
  /** Asks the arrangement for one of its two lists. A change it refuses, or
   *  the adapter, leaves everything as it was; one the adapter threw on while it
   *  was sent the tracks again stands. False when it was refused. `isHeard`: false
   *  for 120 or 4/4 in a song that has none set, which moves nothing. */
  private _setMusicalTime(
    change: Partial<MusicalTime>,
    name: string,
    value: unknown,
    isHeard = true
  ): boolean {
    const arrangement = this._arrangementToSet;
    try {
      this._hearAdapter(arrangement, `${name} changed`, () =>
        arrangement.setMusicalTime({ ...arrangement.musicalTime, ...change })
      );
    } catch (error) {
      this._ignored(name, value, String(error));
      return false;
    }
    // Out of the page the arrangement tells the editor of nothing.
    if (isHeard) this._hearMusicalTime();
    else this._updateMusicalTime();
    this._adapterErrors.flush();
    return true;
  }
  private _ignored(name: string, value: unknown, problem: string): void {
    console.warn(`[dawcore] daw-editor: ${name} ${shownValue(value)} ignored: ${problem}`);
  }
  /** What the last update was told, for the old values of the next: not read as a tempo. */
  private _heard: Pick<DawEditorElement, 'bpm' | 'timeSignature' | 'meterEntries'> = {
    bpm: DEFAULT_BPM,
    timeSignature: DEFAULT_TIME_SIGNATURE,
    meterEntries: undefined,
  };
  /** `bpm` is the first of these only: a change of a later one is drawn too. */
  private get _songTempos(): MusicalTime['tempos'] {
    return this._arrangement.musicalTime.tempos;
  }
  private _heardTempos: MusicalTime['tempos'] | null = null;
  /** The arrangement's musical time may be another: what reads it is drawn
   *  again, and the seconds of tick-based annotations follow the tempo (#983). */
  private _hearMusicalTime(): void {
    this._updateMusicalTime();
    this._sweepAnnotationTimes();
  }
  private _updateMusicalTime(): void {
    const old = this._heard;
    const { bpm, timeSignature, meterEntries } = this;
    this._heard = { bpm, timeSignature, meterEntries };
    if (shownValue(timeSignature) !== shownValue(old.timeSignature)) {
      this.requestUpdate('timeSignature', old.timeSignature);
    }
    if (!sameMeters(meterEntries, old.meterEntries)) {
      this.requestUpdate('meterEntries', old.meterEntries);
    }
    this.requestUpdate('bpm', old.bpm);
    const tempos = this._heardTempos;
    this._heardTempos = this._songTempos;
    if (tempos !== this._heardTempos) this.requestUpdate('_songTempos', tempos);
  }
  /** Ticks per quarter note: a whole number from 1 to 2^53 - 1, written as digits;
   *  anything else is ignored with a warning, as for `bpm` (it places
   *  tick-based annotations in time), and so is a ppqn the meter cannot use
   *  (a beat that is not a whole number of ticks, a meter change off its bar
   *  line). Removing the attribute sets 960. When the engine is built, the
   *  `ppqn` of the adapter it is built with replaces it if that one is valid
   *  (with a warning when that replaces a value the page set), and the meter
   *  gives way to it. While an engine exists, a set that asks for another
   *  ppqn is ignored with a warning: the engine's ppqn decides, and the editor
   *  keeps it (#1146). */
  // Declared before timeSignature and meterEntries: Lit sets values given
  // before the element upgraded in declaration order, and a meter is checked
  // at the ppqn the editor has when it is set.
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get ppqn(): number {
    return this._ppqn;
  }
  set ppqn(given: number | string | null) {
    const value = requestedNumber(given, PPQN);
    if (value == null) return;
    // A refused set marks nothing. Removing the attribute (null) asks for the
    // default: the editor's ppqn is then no longer a value the page set.
    if (!this._acceptPpqn(value)) return;
    this._ppqnSetByPage = given !== null;
    // A removed attribute says nothing of the ticks a list was written in.
    const { meters } = this._arrangement.musicalTime;
    if (given !== null && this._metersGivenAt.has(meters)) this._metersGivenAt.set(meters, value);
  }
  private _ppqn = 960;
  /** Whether the editor's ppqn is a value the page set (by the attribute or
   *  the property): an accepted page set marks it, an accepted attribute
   *  removal clears it, a refused set changes nothing. A build that replaces
   *  it with a different valid adapter ppqn warns and clears it; a build that
   *  keeps it (an equal adapter ppqn, a `setPpqn` that takes it, an invalid
   *  adapter ppqn) leaves it, so a later build that replaces it warns. */
  private _ppqnSetByPage = false;
  /** Takes a ppqn the rule allows, unless an engine or the meter in use
   *  refuses it (with a warning); true when the editor holds it. */
  private _acceptPpqn(value: number): boolean {
    const old = this._ppqn;
    // An engine cannot change its ppqn once built, and it took the adapter's:
    // a set that asks for another is refused, so the editor, the engine and
    // the adapter count in the same ticks.
    if (this._engine && value !== old) {
      console.warn(
        '[dawcore] daw-editor: ppqn ' +
          shownValue(value) +
          ' ignored: the engine was built with ppqn ' +
          shownValue(old) +
          ' and keeps it'
      );
      return false;
    }
    const meter = meterPpqnProblem(value, this._metersAt(value));
    if (meter !== null) {
      console.warn('[dawcore] daw-editor: ppqn ' + shownValue(value) + ' ignored: ' + meter);
      return false;
    }
    this._countIn(value);
    return true;
  }
  private _countIn(value: number): void {
    const old = this._ppqn;
    this._ppqn = value;
    this.requestUpdate('ppqn', old);
    // The seconds of tick-based annotations follow (#983, the sweep's
    // triggers); a drag in progress is cancelled first.
    if (value !== old) this._sweepAnnotationTimes();
  }
  /** The time signature the timeline starts with: the arrangement's
   *  (`arrangement.musicalTime`), whoever set it, and 4/4 when it has none. Set,
   *  it is the arrangement's, as `bpm` is. While the timeline has several, one
   *  is ignored with a warning: clear `meterEntries` first, or set it to a list
   *  of one. A whole numerator from 1 to 32 over a power of 2 up to 32 whose
   *  beat is a whole number of ticks at `ppqn` (core's
   *  `meterProblem`), and, while no engine plays it, at the ppqn the arrangement's
   *  lists name (`arrangement.musicalTime.ppqn`). Anything else is ignored with a warning and the meter
   *  stays as it was; `null` and `undefined` set 4/4. What is read is frozen. */
  @property({ attribute: false, noAccessor: true })
  get timeSignature(): TimeSignature {
    return firstTimeSignature(this._arrangement.musicalTime.meters);
  }
  set timeSignature(given: TimeSignature | null | undefined) {
    const read = readTimeSignature(given, this._ppqn);
    if ('problem' in read) {
      this._ignored('timeSignature', given, read.problem);
      return;
    }
    const { meters } = this._arrangementToSet.musicalTime;
    // As `bpm`: 4/4 in a song with no time signature is one that is set.
    const isSet = meters.length > 0 || given == null;
    const isOther = shownValue(read.value) !== shownValue(firstTimeSignature(meters));
    if (isSet && !isOther) return;
    if (meters.length > 1) {
      const problem = `the timeline has ${meters.length} time signatures. Set meterEntries to replace or clear them`;
      this._ignored('timeSignature', read.value, problem);
    } else {
      this._setMeters([meterFrom(read.value)], 'timeSignature', read.value, isOther);
    }
  }
  /** The time signatures of the timeline when there are several, else
   *  `undefined`: the arrangement's, as `timeSignature`, in ticks of `ppqn`.
   *  The first at tick 0, ticks increasing, each on a bar line
   *  of the meter before it, each meter as `timeSignature` takes it (core's
   *  `meterEntriesProblem`), at both ppqns `timeSignature` names. A list that breaks a rule is ignored with a
   *  warning and the old one is kept; a list of one is a `timeSignature`.
   *  `null`, `undefined` and an empty list clear the changes: the first time
   *  signature is then the only one. */
  @property({ attribute: false, noAccessor: true })
  get meterEntries(): readonly MeterEntry[] | undefined {
    const meters = this._metersAt(this._ppqn);
    return meters.length > 1 ? meters : undefined;
  }
  set meterEntries(given: readonly MeterEntry[] | null | undefined) {
    const read = readMeterEntries(given, this._ppqn);
    if ('problem' in read) {
      console.warn('[dawcore] daw-editor: meterEntries ignored: ' + read.problem);
      return;
    }
    const arrangement = this._arrangementToSet;
    const inUse = this._metersAt(this._ppqn, arrangement);
    const first = [meterFrom(firstTimeSignature(inUse))];
    const entries = read.value ?? first;
    if (inUse.length > 0 ? sameMeters(entries, inUse) : !read.value) {
      this._metersGivenAt.set(arrangement.musicalTime.meters, this._ppqn);
      return;
    }
    this._setMeters(
      entries,
      'meterEntries',
      given,
      !sameMeters(entries, inUse.length > 0 ? inUse : first)
    );
  }
  /** `entries` are in ticks of `ppqn`; the arrangement may count in others. */
  private _setMeters(
    entries: readonly MeterEntry[],
    name: string,
    value: unknown,
    isHeard: boolean
  ): void {
    const arrangement = this._arrangementToSet;
    const counted = arrangement.musicalTime.ppqn ?? this._ppqn;
    const meters = metersIn(entries, this._ppqn, counted);
    if (!this._setMusicalTime({ meters }, name, value, isHeard)) return;
    // A listener may have put another list there by now.
    const taken = arrangement.musicalTime.meters;
    if (sameMeters(taken, meters)) this._metersGivenAt.set(taken, this._ppqn);
  }
  /** The ppqn the page wrote a list for: the editor's when it was set, or one
   *  the page set after it. Not known of a list set on the arrangement. */
  private _metersGivenAt = new WeakMap<readonly MeterEntry[], number>();
  /** Before the first engine of an arrangement its ticks are taken as that
   *  engine's, of clips and time signatures alike: a list written for another
   *  ppqn keeps its ticks and falls on other bars (maintainer, 2026-12-27: warn). */
  private _warnOfShiftedMeters(): void {
    const ppqn = this._ppqn;
    const { ppqn: counted, meters } = this._arrangement.musicalTime;
    const given = this._metersGivenAt.get(meters);
    if (given === undefined || given === ppqn || meters.length < 2) return;
    if (counted !== undefined) return; // they are converted
    if (meterPpqnProblem(ppqn, meters) !== null) return; // left out, which the engine says
    console.warn(
      `[dawcore] daw-editor: meterEntries were set at ppqn ${given} and are counted at ppqn ` +
        `${ppqn}, the engine's, which puts their changes on other bars. Write them in ticks ` +
        `of ppqn ${ppqn}, and set ppqn to ${ppqn} before them.`
    );
  }
  /** The arrangement's time signatures in ticks of `ppqn`. Between two engines
   *  it counts in those of the last one, and the page may have set another. */
  private _metersAt(ppqn: number, arrangement = this._arrangement): readonly MeterEntry[] {
    const { ppqn: counted = ppqn, meters } = arrangement.musicalTime;
    return metersIn(meters, counted, ppqn);
  }
  /** For the grid and the ruler: also a single time signature, as a list. */
  get _meterEntries(): readonly MeterEntry[] {
    return this.meterEntries ?? [meterFrom(this.timeSignature)];
  }
  /** The snap of clip moves and trims, selections, seek clicks and annotation
   *  edges, in either scale mode: a value of core's `SnapTo`. `'off'` (the
   *  default, also for a removed attribute, `null` and `undefined`) does not
   *  snap; `'smart'` snaps to the smallest step the ruler draws; a musical
   *  value snaps to the beats grid of the tempo; a time value to its step. A
   *  value that is not a `SnapTo` is kept as given and snaps nothing, with a
   *  warning once per value. */
  @property({ attribute: 'snap-to', noAccessor: true })
  get snapTo(): SnapTo {
    return this._snapTo;
  }
  set snapTo(given: SnapTo | null | undefined) {
    const old = this._snapTo;
    const value = given ?? 'off';
    if (!isSnapTo(value)) {
      const shown = shownValue(value);
      if (!this._snapToWarned.has(shown)) {
        this._snapToWarned = new Set([...this._snapToWarned, shown]);
        console.warn(
          '[dawcore] daw-editor: snap-to ' + shown + ' is not a snap value; snapping is off.'
        );
      }
    }
    this._snapTo = value;
    this.requestUpdate('snapTo', old);
  }
  private _snapTo: SnapTo = 'off';
  /** The unknown snap values already warned about, one warning each. */
  private _snapToWarned: ReadonlySet<string> = new Set();
  /** A tempo callback changed: a drag in progress is cancelled
   *  and the seconds of tick-based annotations follow (#983). No sweep while
   *  only one of the two is set: a page setting both sets one first, and a
   *  sweep then would give the missing-callback warning. */
  private _onTempoCallbackSet(): void {
    this._annotationDrag.cancel();
    if (!this._hasTickCallbacks) this._bpmToShow = null;
    this._updateMusicalTime();
    if (!this._secondsToTicksFn === !this._ticksToSecondsFn) this._sweepAnnotationTimes();
  }
  /** The tempo may have changed: the seconds of tick-based annotations are
   *  derived again, after a drag in progress is cancelled. */
  private _sweepAnnotationTimes(): void {
    this._annotationDrag.cancel();
    this._annotations.deriveSecondsCaches();
  }
  /** True when the consumer provided BOTH tick conversion callbacks — the
   *  external tempo map is authoritative and `bpm` is display/grid-only (#407). */
  get _hasTickCallbacks(): boolean {
    return !!(this.secondsToTicks && this.ticksToSeconds);
  }
  /**
   * Sample rate: the adapter's AudioContext rate. Without an adapter (after a
   * disconnect let it go), the rate of the audio the arrangement's clips hold,
   * else core's `DEFAULT_SAMPLE_RATE`, 48000. Audio the editor decodes is at the
   * context's rate; a buffer the app decoded itself can be at another, and its
   * clips are then drawn again when an adapter arrives (#1263).
   */
  get sampleRate(): number {
    return (
      this._externalAdapter?.audioContext.sampleRate ??
      this._loadedClipSampleRate() ??
      DEFAULT_SAMPLE_RATE
    );
  }
  private _loadedClipSampleRate(): number | null {
    for (const track of this._arrangement.getTracks()) {
      for (const clip of track.clips) {
        const rate = isLoadingClip(clip) ? undefined : clip.audioBuffer?.sampleRate;
        if (typeof rate === 'number') return rate;
      }
    }
    return null;
  }
  /**
   * The editor's own arrangement (#848): the one owner of the tracks, the
   * clips, the mix, the undo history and loading of what the `<daw-track>`
   * children declare. Made with the editor, kept across a disconnect.
   */
  readonly _ownArrangement: Arrangement = createArrangement();
  /** An arrangement the app handed in (`editor.arrangement`), played alone; null: the own one. */
  _handedIn: Arrangement | null = null;
  /** The arrangement played now: a handed-in one, else the editor's own. */
  get _arrangement(): Arrangement {
    return this._handedIn ?? this._ownArrangement;
  }
  /**
   * The arrangement the editor plays (#848 PR 3): one handed in by the app,
   * or else the editor's own, whose content the `<daw-track>` children
   * declare. Setting one plays it alone, like `video.srcObject`: the
   * children are not added to it and show `:state(detached)` while it is
   * set; `null` (or the editor's own) goes back to the own arrangement with
   * what it held. A swap keeps the adapter: playback stops, a new engine is
   * built on the new arrangement. A running take ends, and is saved into the
   * arrangement it was started on (#1294).
   * The editor never disposes or clears an arrangement it was handed.
   * Throws a `TypeError` for a value that is not an arrangement, and an
   * `Error` naming the id for one that shares a track id or a clip id with
   * the own arrangement (maintainer, 2026-12-21): nothing changes.
   *
   * A value set while the editor was not defined yet is an own property of
   * the plain element; `connectedCallback` sends it through this setter
   * (`_replayPresetArrangement`, #981).
   */
  get arrangement(): Arrangement {
    return this._arrangement;
  }
  set arrangement(value: Arrangement | null) {
    swapArrangement(this, normalizeHandedIn(value, this));
  }
  /**
   * The ids the page holds outside the own arrangement's tracks, which an
   * arrangement handed in may not hold (`normalizeHandedIn`): every
   * registered `<daw-track>` (waiting, live, or detached after the own
   * arrangement let go of it), every clip that an element declared and that the
   * editor still keeps (`_elementClipIds`), and the clips the editor took for
   * those tracks (their take records: a `<daw-track src>` shorthand's clip
   * has no element, so only its track's record names it).
   */
  _pageHeldIds(): { trackIds: ReadonlySet<TrackId>; clipIds: ReadonlySet<ClipId> } {
    const trackIds = new Set(this._trackElements.keys());
    const clipIds = new Set(this._elementClipIds);
    for (const id of trackIds) {
      for (const clipId of this._extras.get(id)?.peaksSrc.keys() ?? []) clipIds.add(clipId);
    }
    return { trackIds, clipIds };
  }
  /** Sends the load events, read from the arrangement played (#848; a new one per swap). */
  private _announcer = new LoadAnnouncer((event) => this.dispatchEvent(event));
  /** Stops following the arrangement played (its sources and its tracks). */
  private _unfollow: () => void = () => {};
  constructor() {
    super();
    // A group with a name around the controls and the timeline (#481), as
    // React's `<WaveformRoot>`. Default semantics: the page's own `role`,
    // `aria-label` or `aria-labelledby` wins, and the host gets no attribute.
    // Guarded: happy-dom and older browsers have no attachInternals.
    const internals = this.attachInternals?.();
    if (internals) {
      internals.role = 'group';
      internals.ariaLabel = DEFAULT_EDITOR_LABEL;
    }
    this._follow(this._ownArrangement);
    this._playback.subscribe(() => {
      this._followPlayState();
      // An undo that brings back another tempo is there at rest only.
      playStateChanged(this._arrangement);
      this.requestUpdate();
    });
    // The scroll area's tabindex by core's rule: a Tab stop while it
    // overflows (#1122). Held by the element through addController.
    new TimelineFocusController(this);
  }
  /**
   * Follow the arrangement played: a source that fails changes no track,
   * only `sources` tells of it (the events, the failed look); the elements'
   * link states follow its tracks (a structural change only, not every
   * mixer frame). Everything drawn from the tracks follows them here, engine
   * or not (#1010): a change the adapter threw on stands in the arrangement,
   * and the engine sends no `statechange` for it.
   */
  private _follow(arrangement: Arrangement): void {
    this._unfollow();
    // The clip may have gone while nothing was heard, or with the arrangement.
    this._dropLostClip();
    // A hold on the arrangement followed until now is let go (a swap, a
    // reconnect), and one is taken on this one when tracks still wait for it
    // (a loadMidi() in progress, an addTrack() made while out of the page,
    // children not registered), also while this editor has no adapter.
    this._releaseWaitingHold();
    this._syncWaitingHold();
    const stopSources = arrangement.sources.subscribe(() => {
      this._announceLoading();
      this._announceFirstReady(arrangement);
      this.requestUpdate();
    });
    // A take starts at rest, at the cursor (maintainer, #1294).
    const stopPlayback = attachPlayback(arrangement, {
      isPlaying: () => isPlayingOrStarting(this._playback.getSnapshot()),
      position: () => this.currentTime,
      followTempo: (moved) => this._followTempo(moved),
    });
    const stopAnnouncing = announceArrangement(arrangement, this._announcements);
    let tracksVersion = arrangement.tracksVersion;
    let held = arrangement.takes.length > 0;
    const stopTracks = arrangement.subscribe((info) => {
      // The engine has brought its adapter in step with this change before
      // subscribers are told, also when the adapter threw (#1254). First: a
      // page may hear of the change below. Not while an engine is being built
      // (its attach can change the tracks before the adapter was sent any):
      // `_buildEngine` connects them.
      const reachesAdapterTracks = REACHES_ADAPTER_TRACKS[info.type];
      if (reachesAdapterTracks && this._engine) this._rewireTrackChains();
      const holds = arrangement.takes.length > 0;
      if (holds !== held) {
        held = holds;
        this._onTakesChange(holds);
      }
      if (info.removedClips) this._reportRemovedClips(info.removedClips);
      // The engine's rule: only a change that took the selected track away.
      if (this._selectedTrackId !== null && info.removedTrackIds?.includes(this._selectedTrackId)) {
        this._clearSelectionIfUnlisted();
      }
      if (info.type !== 'set') this._dropLostClip();
      // setTracks keeps the selection (the engine's rule), and the engine holds
      // none while its track is gone: the track is the engine's selection again
      // when it is back, by another setTracks, an addTrack, a new id or a redo.
      if (reachesAdapterTracks) this._handSelectionToEngine();
      // A tempo or a time signature was set, at the start or at a tick.
      if (info.type === 'recompute') {
        this._hearMusicalTime();
      }
      this._watchDrags();
      if (arrangement.tracksVersion === tracksVersion) return;
      tracksVersion = arrangement.tracksVersion;
      this._refreshLinkStates();
      this._drawTracks();
    });
    this._unfollow = () => {
      stopSources();
      stopTracks();
      stopPlayback();
      stopAnnouncing();
    };
    this._hearMusicalTime();
  }
  /**
   * The first take begins, or the last one ends (#1294). It begins where the
   * cursor rests, and a Stop returns there. The playback that runs with it
   * was started for it, and stops with it, however the take ended.
   */
  private _onTakesChange(isTakeRunning: boolean): void {
    if (isTakeRunning) {
      // The cursor of a press or a drag at rest is where the take begins.
      this._isTakeBeginning = true;
      try {
        this._settleRestingDrag();
      } finally {
        this._isTakeBeginning = false;
      }
    }
    this._playback.send({ type: isTakeRunning ? 'takeBegan' : 'takesEnded' });
  }
  /**
   * The clips the arrangement took out by itself because nothing of their
   * audio was left after their offset (#859; `cause: 'noAudioLeft'`),
   * reported with `daw-clip-error` (maintainer, "a"); a clip element of one
   * stays on the page. A clip a caller listed in `updateTrack`'s
   * `removedClips` (`cause: 'requested'`) is not reported here (#1067,
   * maintainer's ruling 5): an app's own removal fires nothing, and a take
   * reports its dropped tails itself (`addRecordedClip`).
   */
  private _reportRemovedClips(removed: readonly ArrangementRemovedClip[]): void {
    for (const { trackId, clipId, cause } of removed) {
      if (cause !== 'noAudioLeft') continue;
      this.dispatchEvent(
        new CustomEvent<DawClipErrorDetail>('daw-clip-error', {
          bubbles: true,
          composed: true,
          detail: { trackId, clipId, error: removedOnArrival(clipId) },
        })
      );
    }
  }
  /**
   * A change to the arrangement while a drag is in progress came from
   * elsewhere (a drag writes nothing until its release): cancel the drag
   * when it changed what is dragged (#848 P2, interactions/drag-watch.ts).
   */
  private _watchDrags(): void {
    const clip = this._clipPointer.draggedClip;
    if (clip && !isClipInPlace(this._arrangement.getTracks(), clip)) this._pointer.cancelClipDrag();
    const track = this._trackReorderDrag.draggedTrack;
    if (track && trackDragChanged(this._arrangement, track)) this._trackReorderDrag.cancel();
  }
  // --- The swap (interactions/arrangement-swap.ts) ---
  /** @internal */
  _isSwapping = false;
  /** @internal */
  _releaseEngine(): void {
    const engine = this._engine;
    // Let go of it first, as `_disposeEngine` does: it is not asked for anything more.
    this._engine = null;
    try {
      engine?.dispose({ keepAdapter: true });
    } catch (err) {
      console.warn('[dawcore] Error releasing the engine: ' + String(err));
    }
    // While the arrangement that goes is still the one played: its takes end, not the next one's.
    this._playback.send({ type: 'audioChanged' });
  }
  /** @internal */
  _disposeTrackChain(trackId: TrackId): void {
    this._effectsManager?.disposeTrackChain(trackId);
  }
  /** @internal */
  _playArrangement(next: Arrangement | null): void {
    this._clips.cancel();
    // The waits on the arrangement played until now end (D2): an addClip()
    // rejects, a loadFiles() wait ends as loaded, a peaks fetch is aborted.
    this._playSignals.swappedOut(
      this._arrangement,
      abortError('the arrangement was swapped out (editor.arrangement) before it finished')
    );
    this._forgetPeaksFetches();
    this._handedIn = next;
    // A refused play warns again for the arrangement now played (#1203).
    this._warnedPlayBeforeReady = false;
    // The selection names no track the arrangement now played lacks.
    this._clearSelectionIfUnlisted();
    // The track controls follow the arrangement now played.
    this._unfollowForControls();
    this._followForControls();
    // A new load cycle: every track of the arrangement now played is announced.
    this._announcer = new LoadAnnouncer((event) => this.dispatchEvent(event));
    this._follow(this._arrangement);
    this._refreshLinkStates();
    this._drawTracks();
    this._notifyTrackControls();
  }
  /** @internal The end of a swap: the page and the transport controls read `canPlay` again (#1203). */
  _announceArrangementChange(): void {
    this.dispatchEvent(
      new CustomEvent('daw-arrangement-change', { bubbles: true, composed: true })
    );
  }
  /** @internal */
  _buildEngineIfReady(): void {
    if (this._externalAdapter && this._inPage && !this._engine) this._buildEngineReporting();
  }
  // --- The first ready (#1203) ---
  /** The arrangements this editor has sent `daw-ready` for (#1203). */
  private _readyAnnounced = new WeakSet<Arrangement>();
  /** A refused play warned already, for the arrangement played. */
  private _warnedPlayBeforeReady = false;
  /** The hold on the arrangement played while tracks wait to enter it. */
  private _waitingHold: (() => void) | null = null;
  /**
   * Read-only: a `play()` would play (#1203): the `canPlay` of the
   * arrangement played (engine's `Arrangement.canPlay`, which the React
   * provider reads too). False until its first ready (an engine built, no
   * source pending and no track still waiting to enter, the first time),
   * when `play()` and `startRecording()` do nothing; true from then on, also
   * while a later engine is built and while a later source loads. Each
   * arrangement has one first ready: one swapped in again keeps its own.
   * `<daw-play-pause-button>` and `<daw-record-button>` are unavailable while
   * it is false.
   */
  get canPlay(): boolean {
    return this._arrangement.canPlay;
  }
  /**
   * Send `daw-ready` once for each arrangement this editor plays (maintainer,
   * #1203), as the React provider calls `onReady` once per mount for each:
   * when an engine is built on it and it can play. Also for an arrangement
   * that another editor made ready; not again for one this editor announced
   * (swapped back in, a reconnect).
   */
  private _announceFirstReady(arrangement: Arrangement): void {
    if (
      arrangement !== this._arrangement ||
      this._engine === null ||
      !arrangement.canPlay ||
      this._readyAnnounced.has(arrangement)
    ) {
      return;
    }
    this._readyAnnounced.add(arrangement);
    this.dispatchEvent(new CustomEvent('daw-ready', { bubbles: true, composed: true }));
  }
  /**
   * Queued ids still waiting: an entry a swap ended (`_abortEntry`) leaves its id
   * in the queue, where it enters nothing, and is not on its way.
   */
  private _waitingQueue(): readonly string[] {
    return this._entryQueue.filter((id) => this._pending.has(id));
  }
  /** @internal Whether tracks are on their way into the arrangement played, ahead of a load made now. */
  get _hasWaitingTracks(): boolean {
    return this._entriesWaitingForEngine() > this._midiLoadsOnArrangement();
  }
  /**
   * Tracks of the arrangement played that have not entered it yet: queued for
   * the next flush, `<daw-track>` children not registered yet (a child
   * announces itself a task after it connects), and the `loadMidi()` calls in
   * progress (their tracks are queued once the file is fetched and parsed).
   * Page tracks wait while a handed-in arrangement plays: not counted.
   */
  private _entriesWaitingForEngine(): number {
    if (this._handedIn) {
      return (
        this._midiLoadsOnArrangement() +
        this._waitingQueue().filter((id) => !this._trackElements.has(id)).length
      );
    }
    let unregistered = 0;
    for (const el of this._ownChildren('daw-track')) {
      const trackId = (el as Partial<DawTrackElement>).trackId;
      if (typeof trackId === 'string' && this._trackElements.get(trackId) !== el) unregistered++;
    }
    return this._midiLoadsOnArrangement() + this._waitingQueue().length + unregistered;
  }
  /**
   * Hold the first ready of the arrangement played while tracks wait to
   * enter it (`holdFirstReady()`), and let it go when none does. A swap and
   * a disconnect let it go (`_follow`, `disconnectedCallback`), and an editor
   * out of the page takes none: a hold left on an arrangement this editor no
   * longer plays keeps it from ever being ready. A swap and a reconnect take
   * it again on the arrangement played (`_follow`).
   */
  private _syncWaitingHold(): void {
    const arrangement = this._arrangement;
    const waiting = this._inPage && !arrangement.canPlay && this._entriesWaitingForEngine() > 0;
    if (waiting && !this._waitingHold) {
      this._waitingHold = arrangement.holdFirstReady();
    } else if (!waiting) {
      this._releaseWaitingHold();
    }
  }
  private _releaseWaitingHold(): void {
    this._waitingHold?.();
    this._waitingHold = null;
  }
  /** `_syncWaitingHold` once what this task changes is done. */
  private _queueHoldSync(): void {
    queueMicrotask(() => this._syncWaitingHold());
  }
  /**
   * The arrangement each `loadMidi()` in progress adds its tracks to (the one
   * played when it was called): counted as tracks on their way to it only.
   * A swap ends such a load; until it has, it does not hold the arrangement
   * swapped in.
   */
  private _midiLoadTargets: readonly Arrangement[] = [];
  private _midiLoadsOnArrangement(): number {
    return this._midiLoadTargets.filter((target) => target === this._arrangement).length;
  }
  /**
   * Run `work` (a MIDI load, whose tracks are queued only once the file is
   * fetched and parsed) counted as tracks on their way, so the waiting hold
   * keeps the first ready back, through a disconnect and a reconnect too.
   */
  private async _whileMidiLoads<T>(work: () => Promise<T>): Promise<T> {
    const target = this._arrangement;
    this._midiLoadTargets = [...this._midiLoadTargets, target];
    this._syncWaitingHold();
    try {
      return await work();
    } finally {
      const index = this._midiLoadTargets.indexOf(target);
      this._midiLoadTargets = this._midiLoadTargets.filter((_, i) => i !== index);
      this._syncWaitingHold();
    }
  }
  /**
   * Ids of tracks registered (a `<daw-track>` connected, a file dropped) and
   * not yet in the arrangement: they enter at the next flush, once there is
   * an engine (#848).
   */
  private _entryQueue: string[] = [];
  /**
   * The queued tracks of one user call (a drop, `loadFiles()`, `loadMidi()`)
   * share a token: they enter together as one undo step (#994).
   */
  private _entryGroups = new Map<string, EntryGroup>();
  /**
   * `<daw-track>` elements the editor's `removeTrack()` took out of the
   * page while connected: their removal is the user's edit, one undo step.
   * The page's own removal of an element is not (#994). Read once, by the
   * observer or by the reconnect sweep, so a later page removal of the same
   * element is the page's (review of #995).
   */
  private _editRemovals = new WeakSet<Element>();
  /** The same for a clip element `removeClip()` took out, by its id (unique per element). */
  private _editRemovedClipIds = new Set<string>();
  private _entryFlushScheduled = false;
  /**
   * Clips an `addClip()` is waiting for, with their track and the way to
   * reject the call: a removal of the clip or of its track before the clip
   * loads settles it here, without a public event (#917), and so does the end
   * of its track's entry (`_settleEntry`, #997).
   */
  private _awaitedClips = new Map<string, { trackId: TrackId; reject: (error: unknown) => void }>();
  /** Reject the `addClip()` calls waiting for clips that match `which`. */
  private _rejectAwaitedClips(
    which: (clipId: ClipId, trackId: TrackId) => boolean,
    reason: unknown
  ): void {
    for (const [clipId, awaited] of [...this._awaitedClips]) {
      if (which(clipId, awaited.trackId)) awaited.reject(reason);
    }
  }
  /**
   * Tracks registered and not in the arrangement yet, with their declaration
   * (#848): a `<daw-track>` is read when it enters (its clips and attributes
   * as they are then); a dropped file carries its descriptor. The one place a
   * track's state lives until it enters.
   */
  _pending: Map<string, PendingEntry> = new Map();
  /** What the arrangement has no field for, by track id (#848; render mode, `peaks-src`). */
  @state() _extras: Map<string, TrackExtras> = new Map();
  /**
   * The ids of the clips a clip element declared, kept when the element goes:
   * on reconnect, only such a clip can have been removed by the page while
   * the editor was detached. A `<daw-track src>` shorthand's clip has no
   * element and is not one (#990).
   */
  private _elementClipIds = new Set<string>();
  @state() _peaksData: Map<string, PeakData> = new Map();
  @state() _duration = 0;
  @state() _selectedTrackId: TrackId | null = null;
  /** The selected clip, always one of the selected track (#1113). */
  @state() private _selectedClipId: ClipId | null = null;
  /** The clip selected last, also after it was cleared: the list's Tab stop. */
  private _lastSelectedClipId: ClipId | null = null;
  @state() _dragOver = false;
  // Not @state — updated directly to avoid 60fps Lit re-renders
  _selectionStartTime = 0;
  _selectionEndTime = 0;
  /** @internal The range a selection drag draws while playback runs: shown in
   *  place of the selection, which it becomes at the release (#1270). */
  _selectionPreview: StoredSelection | null = null;
  /** What plays, where it ends and where the cursor rests: the one owner (#1341). */
  private readonly _playback = createEditorPlayback(this);
  /** Where a press or a selection drag has drawn the cursor while nothing plays, a preview:
   *  a release moves the cursor there, and so does a Play, a Stop or a take meanwhile. */
  private _dragCursor: number | null = null;
  /** The play state, and the resting cursor, that were drawn last. */
  private _drawnPlay = this._playback.getSnapshot();
  private _drawnRest = 0;
  /** The first take is being told of: the cursor can still be placed for it. */
  private _isTakeBeginning = false;
  /** @internal */
  _engineContext: AudioContext | null = null;
  /** The editor had an engine, and has no other yet. */
  private _isBetweenEngines = false;
  @property({ attribute: false })
  set adapter(value: PlayoutAdapter | null) {
    // The tempo and the meter are declared before it: what is set from here on,
    // also by a listener while the engine is built, is for the one played.
    this._isSettingPresets = false;
    if (value && value.audioContext.state === 'closed') {
      console.warn('[dawcore] Adapter AudioContext is already closed. Ignoring.');
      return;
    }
    if (this._engine) {
      console.warn(
        '[dawcore] adapter set after engine is built. ' +
          'The engine will continue using the previous adapter.'
      );
    }
    if (this._effectsManager) {
      // Chains are wired into the previous adapter's transport/graph and
      // cannot be migrated. Sever them there BEFORE the swap so the old
      // graph is left clean; consumers re-add effects on the new adapter.
      console.warn(
        '[dawcore] adapter replaced — existing effect chains were disposed. ' +
          'Re-add effects on the new adapter.'
      );
      this._effectsManager.disposeAll();
      this._effectsManager = null;
    }
    this._externalAdapter = value;
    // The engine is built as soon as the editor is connected with an adapter
    // (#848). A disconnect disposed the engine, let go of the adapter and
    // aborted the previews: asked again here (#1151), and not on an adapter set
    // over a built engine, which would fetch failed peaks files again.
    if (value && this._inPage && !this._engine) {
      this._buildEngineReporting();
      this._requestMissingPreviews();
    }
  }
  get adapter(): PlayoutAdapter | null {
    return this._externalAdapter;
  }
  private _externalAdapter: PlayoutAdapter | null = null;

  // --- Effects (master chain; per-track chains delegated from <daw-track>) ---

  private _effectsManager: EffectsManager | null = null;

  private get _effects(): EffectsManager {
    if (!this._effectsManager) {
      this._effectsManager = new EffectsManager(() => this._externalAdapter, this);
    }
    return this._effectsManager;
  }

  /**
   * Run a registered effect type's async `prepare` hook (e.g. an
   * `audioWorklet.addModule`) on this editor's audio context. Await it before
   * the synchronous `addEffect`/`addTrackEffect` for effect types that define
   * one; `setEffectsState()` and `exportAudio()` run it themselves. Idempotent
   * per context, and a no-op for types without a hook.
   */
  prepareEffect(type: string): Promise<void> {
    return this._effects.prepareEffect(type);
  }

  /** Master effects chain — inserted between the master bus and the destination. */
  addEffect(type: string, params?: Record<string, number>): string {
    return this._effects.addMasterEffect(type, params);
  }

  removeEffect(effectId: string): void {
    this._effects.masterOp('remove', effectId);
  }

  setEffectParams(effectId: string, params: Record<string, number>): void {
    this._effects.masterOp('setParams', effectId, params);
  }

  setEffectBypassed(effectId: string, bypassed: boolean): void {
    this._effects.masterOp('setBypassed', effectId, bypassed);
  }

  moveEffect(effectId: string, newIndex: number): void {
    this._effects.masterOp('move', effectId, newIndex);
  }

  get effects(): EffectState[] {
    return this._effectsManager?.masterEffects() ?? [];
  }

  /** Load a WAM plugin (via the optional @dawcore/wam peer) into the master chain. */
  addWamPlugin(url: string, initialState?: unknown): Promise<string> {
    return this._effects.addMasterWamPlugin(url, initialState);
  }

  /**
   * Compile Faust DSP source in the browser (via the optional @dawcore/faust
   * peer) and add the resulting WAM to the master chain. Compile errors keep
   * their Faust line/column diagnostics and leave the chain untouched.
   */
  addFaustEffect(dspCode: string, options?: { name?: string }): Promise<string> {
    return this._effects.addMasterFaustEffect(dspCode, options);
  }

  /**
   * Open (lazily creating) the GUI for a master-chain effect into a
   * consumer-provided container. WAM plugins mount their own GUI; plugins
   * without one — and native effects — get the generic parameter panel from
   * @dawcore/wam. The element is cached: closeEffectGui hides it without
   * interrupting audio, reopening remounts the same element.
   */
  openEffectGui(effectId: string, container: HTMLElement): Promise<HTMLElement> {
    return this._effects.openMasterEffectGui(effectId, container);
  }

  /** Hide a master-chain effect's GUI (cached for reopen — never destroys). */
  closeEffectGui(effectId: string): void {
    this._effects.closeEffectGui(effectId);
  }

  /** Snapshot the master chain in its persisted form (see dawcore README). */
  getEffectsState(): Promise<SerializedEffectEntry[]> {
    return this._effectsManager?.getMasterEffectsState() ?? Promise.resolve([]);
  }

  /** Replace the master chain with a persisted snapshot. */
  setEffectsState(entries: SerializedEffectEntry[]): Promise<void> {
    return this._effects.setMasterEffectsState(entries);
  }

  /**
   * Render the session offline through all effect chains (per-track +
   * master), including WAM plugins (re-instantiated on the offline context
   * with their live state). Returns the rendered AudioBuffer, with two
   * channels unless `channels: 1` asks for one. MIDI tracks are rendered by the
   * adapter (`prepareMidiRender`), with the voices that play them now; an
   * adapter without it leaves them out, with a warning. Without a `duration` the
   * buffer runs on after the session until the last note has faded out and the
   * effects are quiet, at most 60 s for the effects.
   */
  exportAudio(options?: ExportOptions): Promise<AudioBuffer> {
    const rendering = exportAudioImpl(
      {
        effectiveSampleRate: this.effectiveSampleRate,
        duration: this._duration,
        tracks: this._loadedTracks(),
        masterVolume: this._engine?.getState().masterVolume ?? 1,
        adapter: this._externalAdapter,
        getMasterEffectsState: () => this.getEffectsState(),
        getTrackEffectsState: (trackId) => this.getTrackEffectsState(trackId),
      },
      options
    );
    return this._announcements.followExport(rendering);
  }

  // --- Per-track effects API (public, keyed by trackId) ---
  // Mirrors the master-chain methods above and the <daw-track> element methods,
  // but addresses a track by id so element-less tracks (drag-dropped, or
  // programmatic tracks the consumer doesn't hold an element for) can carry
  // their own insert chain. Effect events dispatch from the track's <daw-track>
  // element when one exists, else from the editor (see _trackEventTarget).

  /** Add a native registry effect to a track's chain. */
  addTrackEffect(trackId: TrackId, type: string, params?: Record<string, number>): string {
    return this._effects.addTrackEffect(trackId, this._trackEventTarget(trackId), type, params);
  }

  /** Snapshot of a track's effect chain (empty array for an unknown track). */
  trackEffects(trackId: TrackId): EffectState[] {
    return this._effectsManager?.trackEffects(trackId) ?? [];
  }

  removeTrackEffect(trackId: TrackId, effectId: string): void {
    this._effects.trackOp(trackId, this._trackEventTarget(trackId), 'remove', effectId);
  }

  setTrackEffectParams(trackId: TrackId, effectId: string, params: Record<string, number>): void {
    this._effects.trackOp(trackId, this._trackEventTarget(trackId), 'setParams', effectId, params);
  }

  setTrackEffectBypassed(trackId: TrackId, effectId: string, bypassed: boolean): void {
    this._effects.trackOp(
      trackId,
      this._trackEventTarget(trackId),
      'setBypassed',
      effectId,
      bypassed
    );
  }

  moveTrackEffect(trackId: TrackId, effectId: string, newIndex: number): void {
    this._effects.trackOp(trackId, this._trackEventTarget(trackId), 'move', effectId, newIndex);
  }

  /** Load a WAM plugin (via the optional @dawcore/wam peer) into a track's chain. */
  addTrackWamPlugin(trackId: TrackId, url: string, initialState?: unknown): Promise<string> {
    return this._effects.addTrackWamPlugin(
      trackId,
      this._trackEventTarget(trackId),
      url,
      initialState
    );
  }

  /** Compile Faust DSP (via the optional @dawcore/faust peer) into a track's chain. */
  addTrackFaustEffect(
    trackId: TrackId,
    dspCode: string,
    options?: { name?: string }
  ): Promise<string> {
    return this._effects.addTrackFaustEffect(
      trackId,
      this._trackEventTarget(trackId),
      dspCode,
      options
    );
  }

  /** Open (lazily creating) the GUI for a track-chain effect into a container. */
  openTrackEffectGui(
    trackId: TrackId,
    effectId: string,
    container: HTMLElement
  ): Promise<HTMLElement> {
    return this._effects.openTrackEffectGui(
      trackId,
      this._trackEventTarget(trackId),
      effectId,
      container
    );
  }

  /** Hide a track-chain effect's GUI (cached for reopen — never destroys). */
  closeTrackEffectGui(_trackId: TrackId, effectId: string): void {
    this._effects.closeEffectGui(effectId);
  }

  /** Snapshot a track's chain in its persisted form (see dawcore README). */
  getTrackEffectsState(trackId: TrackId): Promise<SerializedEffectEntry[]> {
    return this._effectsManager?.getTrackEffectsState(trackId) ?? Promise.resolve([]);
  }

  /** Replace a track's chain from a persisted snapshot. */
  setTrackEffectsState(trackId: TrackId, entries: SerializedEffectEntry[]): Promise<void> {
    return this._effects.setTrackEffectsState(trackId, this._trackEventTarget(trackId), entries);
  }

  /**
   * Event-dispatch source for a per-track effect op: the track's `<daw-track>`
   * element when one exists (so `daw-effect-*` bubble from it exactly as the
   * element-method path does), else the editor itself for element-less tracks
   * (drag-dropped / programmatic). Reads the `_trackElements` index the editor
   * already maintains across the track connect/remove lifecycle — O(1), and the
   * same resolution `removeTrack` uses — rather than re-querying the DOM per op.
   */
  private _trackEventTarget(trackId: TrackId): EventTarget {
    return this._trackElements.get(trackId) ?? this;
  }

  get audioContext(): AudioContext {
    if (!this._externalAdapter) {
      throw new Error(noAdapterError());
    }
    return this._externalAdapter.audioContext;
  }
  _engine: EditorEngine | null = null;
  private _warnedMissingTicksToSeconds = false;
  private _warnedMissingSecondsToTicks = false;
  private _peaksCache = new Map<string, Promise<import('waveform-data').default>>();
  /** What each loaded clip's waveform is drawn from: its audio or its own peaks (#1262). */
  _clipSources = new Map<string, PeaksSource>();
  /**
   * What each clip of an audio track gives the spectrogram, as of the last
   * `_syncSpectrogramAudio` (`null` for a clip on a track that does not draw
   * a spectrogram, or without audio; MIDI tracks are left out), by clip id.
   */
  private _spectrogramParts: ReadonlyMap<string, SpectrogramPart | null> = new Map();
  _clipOffsets = new Map<string, PeakSlice>();
  /** The clips' peaks files: their data, their channels, the previews drawn from them. */
  _peaksFiles = new PeaksFiles(this);
  _peakPipeline = new PeakPipeline(
    undefined,
    undefined,
    () => this.sampleRate,
    () => this.regeneratePeaks,
    (clip, spp) => this._clipWidth(clip, spp),
    (...clip) => this._warnCoarsePeaks(...clip),
    () => this._exactSpp
  );
  /** The rate the drawn peaks were cut for: a new adapter's can differ (#1263). */
  private _peaksRate: number | null = null;
  /** Whether that was an adapter's rate, not one assumed until it is there. */
  private _peaksRateKnown = false;
  private _trackElements = new Map<string, DawTrackElement>();
  /**
   * Sees the tracks' and the clips' elements come, go and move. Made
   * at the first connect and kept for the editor's life: a move made out of
   * the page has no other trace (#992).
   */
  private _childObserver: MutationObserver | null = null;
  /**
   * Connected inside another `<daw-editor>` (#1226): refused. It builds no
   * engine, registers no child and observes nothing, as an editor out of the
   * page; a connect outside any editor clears it.
   */
  private _refused = false;
  /**
   * @internal Connected and not refused: the editor loads, plays and
   * observes its children, and its controls and shortcuts act.
   */
  get _inPage(): boolean {
    return this.isConnected && !this._refused;
  }
  /**
   * The controllers that act on the page (a gesture resumes the adapter's
   * context; the annotation listeners and removal observer): taken off the
   * element while it is refused, so its connect does not start them (#1226).
   */
  private _pageControllersOff = false;
  private _pageControllers(): ReactiveController[] {
    return [this._audioResume, this._annotations];
  }
  /**
   * A data element this editor declares from: its nearest `<daw-editor>` is
   * this one. One inside a nested editor belongs to that editor, which is
   * refused (#1226).
   */
  private _ownsChild(el: Element): boolean {
    return el.closest('daw-editor') === this;
  }
  /** Inside another `<daw-editor>` than this one (a nested editor's child, #1226). */
  private _inNestedEditor(el: Element): boolean {
    const owner = el.closest('daw-editor');
    return owner !== null && owner !== this;
  }
  /** The elements matching `selector` that this editor declares from. */
  private _ownChildren<T extends Element = Element>(selector: string): T[] {
    return ([...this.querySelectorAll(selector)] as T[]).filter((el) => this._ownsChild(el));
  }
  private _audioResume = new AudioResumeController(this);
  @property({ attribute: 'eager-resume' })
  eagerResume?: string;
  private _recordingController = new RecordingController(this);
  /**
   * @internal A take runs, or is starting: nothing moves the playhead
   * (maintainer, #1294). A page's own, added with `arrangement.addTake()`,
   * counts as well.
   */
  get _playheadHeld(): boolean {
    return this._arrangement.takes.length > 0 && !this._isTakeBeginning;
  }
  /** @internal The editor's own take captures or is being saved, also into an
   *  arrangement a swap has put aside. The transport controls show it. */
  get _holdsCapture(): boolean {
    return this._recordingController.holdsCapture;
  }
  _addTake(take: RecordingTake): () => void {
    return this._arrangement.addTake(take);
  }
  private _annotations = new AnnotationController(this);
  // Closures (not direct references) — _timeToPixels/_getPlayhead are
  // declared later in the class body; class-field init order would read
  // `undefined` for a direct reference here.
  private _playbackAnimation = new PlaybackAnimationController(this, {
    timeToPixels: (time) => this._timeToPixels(time),
    getPlayhead: () => this._getPlayhead(),
  });
  private _spectrogramController: SpectrogramController | null = null;
  private _clipPointer = new ClipPointerHandler(this);
  private _annotationDrag = new AnnotationDragHandler(this);
  /** @internal Whether an annotation edge is held in a drag: Lit must not move its lane. */
  get _isAnnotationEdgeHeld(): boolean {
    return this._annotationDrag.isActive;
  }

  /** @internal The annotation controller's report that a track left this
   *  editor: a drag on it is cancelled (its edges put back), so no later move
   *  writes the removed track's annotations. */
  _annotationTrackDropped(track: DawAnnotationTrackElement): void {
    this._annotationDrag.cancelOn(track);
  }
  /** @internal `list`, the annotations of `track`, without the moves of an edge
   *  drag in progress: the playing marks read it. */
  _committedAnnotations(
    track: DawAnnotationTrackElement,
    list: readonly AnnotationData[]
  ): readonly AnnotationData[] {
    return this._annotationDrag.committed(track, list);
  }
  /**
   * @internal An edge drag on `track` ended: what it wrote counts now, for the
   * play of an annotation and for the paused mark. The mark in a microtask: a
   * cancelled drag puts its edges back right after this.
   */
  _annotationDragEnded(track: DawAnnotationTrackElement): void {
    this._annotationsChanged(track);
    queueMicrotask(() => {
      this._annotations.markWhilePaused();
      track.dispatchEvent(new Event('daw-annotation-track-drag-end'));
    });
  }
  /** @internal As `_committedAnnotations`, for a track that is played. */
  _committedPlayAnnotations(track: AnnotationPlayTrack): readonly AnnotationData[] {
    return this._annotationDrag.committed(track, track.annotationStore.getAnnotations());
  }
  /**
   * @internal The annotations of `track` changed, or an edge drag on it ended.
   * A play of one of them follows its id and its end (#1295). The end is
   * judged in a microtask, once the edits of a call have all landed, and never
   * inside the engine's own notification of a tempo change; during an edge
   * drag on the track, at its release.
   */
  _annotationsChanged(track: AnnotationPlayTrack, renamed?: ReadonlyMap<string, string>): void {
    if (renamed !== undefined && renamed.size > 0) {
      this._playback.send({
        type: 'annotationsRenamed',
        renamed: (played) => renamedAnnotation(played, track, renamed),
      });
    }
    queueMicrotask(() => this._playback.send({ type: 'annotationsChanged' }));
  }
  /** @internal The selection a press or a drag at rest has drawn over (pointer-handler). */
  _selectionBeforeDrag: StoredSelection | null = null;
  /** At rest: the selection and the cursor stay on their beats. The engine has moved its own. */
  private _followTempo(moved: (seconds: number) => number): void {
    this._selectionStartTime = moved(this._selectionStartTime);
    this._selectionEndTime = moved(this._selectionEndTime);
    const held = this._selectionBeforeDrag;
    this._selectionBeforeDrag = held && { start: moved(held.start), end: moved(held.end) };
    this._playback.send({ type: 'tempoChanged', moved });
  }
  /** @internal The cursor follows a press and a selection drag while nothing plays. */
  _dragRestingCursor(position: number): void {
    this._dragCursor = position;
    this._followPlayState();
  }
  /** @internal The press or drag is cancelled: the cursor goes back, unless a play, a
   *  Stop or a seek has placed it since. */
  _cancelRestingDrag(): void {
    this._dragCursor = null;
    this._followPlayState();
  }
  /** A Play or a Stop during such a press or drag acts on the cursor it has
   *  drawn, as if it had been released there. */
  private _settleRestingDrag(): void {
    const cursor = this._dragCursor;
    if (cursor === null) return;
    this._dragCursor = null;
    this._playback.send({ type: 'select', start: cursor, end: cursor });
  }
  private _trackReorderDrag = new TrackReorderHandler(this);
  /** @internal The clip handler the pointer handler delegates to (null without `interactive-clips`). */
  get _clipHandler() {
    return this.interactiveClips ? this._clipPointer : null;
  }
  // --- The clips as a keyboard list (#1113, interactions/clip-list.ts) ---
  private _clips = new ClipList(this);
  /** @internal */
  get _hasClipList(): boolean {
    return this.interactiveClips && !this._refused;
  }
  /** @internal */
  _clipsNotDrawn(): ReadonlySet<ClipId> {
    const clips = this._arrangement.getTracks().flatMap((t) => t.clips);
    const hidden = clips.filter(
      (clip) => isLoadingClip(clip) && this._peaksFiles.loadingSeconds(clip) === null
    );
    return new Set(hidden.map(({ id }) => id));
  }
  /** @internal A press on a clip's header or trim handle. */
  _pressClip(clipId: ClipId): void {
    this._clips.press(clipId);
  }
  /** @internal A click at `seconds` in the track's row (`null`: below the rows). */
  _selectClipAt(trackId: TrackId | null, seconds: number): void {
    if (!this.interactiveClips) return;
    const row = clipRows(this._arrangement.getTracks()).find((each) => each.trackId === trackId);
    const pressed = row?.clips.find(({ start, end }) => start <= seconds && seconds < end);
    this.selectedClipId = pressed?.id ?? null;
  }
  /** What the box of a clip is in the list; null while the clips are none. */
  private _clipOption(clip: TrackClip | LoadingClip, track: ClipTrack, tabStopId: ClipId | null) {
    if (!this._hasClipList) return null;
    // Given that clip alone: this is asked for every clip of a draw.
    const facts = clipFacts(
      [{ ...track, clips: [clip] }],
      clip.id,
      this._trackControlStrings().untitledTrack
    );
    if (!facts) return null;
    const { name, start, duration } = facts;
    return {
      // Its times in the arrangement: while a key is held some screen readers
      // would read each new name.
      label: clipBoxName(name, start, duration === null ? null : start + duration),
      isSelected: clip.id === this._selectedClipId,
      tabIndex: clip.id === tabStopId ? 0 : -1,
    };
  }
  /** The clip as it is drawn: where a held key has it. */
  private _shownClip(clip: TrackClip): TrackClip {
    const edit = this._clips.edit;
    if (edit?.clipId !== clip.id) return clip;
    const { part, start, duration, offset } = edit;
    if (isMidiClip(clip)) {
      const { startTick, durationTicks, offsetTicks } = edit;
      return { ...clip, start, duration, offset, startTick, durationTicks, offsetTicks };
    }
    // The tick is of the start the clip had.
    const startTick = part === 'right' ? clip.startTick : undefined;
    return { ...clip, start, duration, offset, startTick };
  }
  // --- The panel (interactions/clip-controls-host.ts) ---
  private _clipControlListeners = new Set<() => void>();
  private _notifyClipControls(): void {
    for (const listener of [...this._clipControlListeners]) listener();
  }
  /** @internal */
  _subscribeClipControls(listener: () => void): () => void {
    this._clipControlListeners.add(listener);
    // The clip's name and times follow the arrangement, also out of the page.
    const unsubscribe = this._subscribeTrackControls(listener);
    return () => {
      this._clipControlListeners.delete(listener);
      unsubscribe();
    };
  }
  /** @internal */
  _clipControlsText(): ClipControlsText {
    return clipControlsText(this._clipControlsWords);
  }
  /** @internal */
  _selectedClip(): ClipFacts | null {
    const clipId = this._selectedClipId;
    if (clipId === null || this._refused) return null;
    return clipFacts(this._arrangement.getTracks(), clipId, this._clipControlsText().untitledTrack);
  }
  /** @internal */
  readonly _clipEditing = this._clips.panel;
  /** @internal */
  _removeClipAsEdit(clipId: ClipId): void {
    this._clips.remove(clipId);
  }
  get engine() {
    return this._engine;
  }
  get renderSamplesPerPixel() {
    return this._renderSpp;
  }
  /**
   * @internal The trim drag's peaks (`ClipPointerHost`): re-extract peaks for
   * a clip at new times (seconds) from cached WaveformData, the part of its
   * audio from its offset to its end in the source, counted from the start,
   * the offset and the duration (#1064). `startTick` is the clip's, while its
   * start has not moved. Was the public `reextractClipPeaks`.
   */
  _reextractClipPeaks(
    clipId: ClipId,
    times: Pick<TrackClip, 'start' | 'offset' | 'duration' | 'startTick'>
  ): TempoPeaks | null {
    const source = this._clipSources.get(clipId);
    if (!source) return null;
    return this._tempoPeaks(times, source) ?? this._cutPeaks(clipId, source, times);
  }

  /** The peaks of a clip at the zoom, as `_peaksData` holds them. */
  private _cutPeaks(
    clipId: ClipId,
    source: PeaksSource,
    times: Pick<TrackClip, 'start' | 'offset' | 'duration' | 'startTick'>
  ): PeakData | null {
    const singleClipSources = new Map([[clipId, source]]);
    const singleClipOffsets = new Map([[clipId, peakSlice(times, sourceRateOf(source))]]);
    const result = this._peakPipeline.reextractPeaks(
      singleClipSources,
      this._renderSpp,
      this.mono,
      singleClipOffsets
    );
    return result.get(clipId) ?? null;
  }
  /** The loaded tracks that hold audio: MIDI tracks have no AudioBuffer. */
  private _loadedAudioTracks(): ClipTrack[] {
    return this._loadedTracks().filter((t) => trackKind(t) !== 'midi');
  }
  /** The arrangement's tracks as they are played: loaded clips, the current mix (#848). */
  _loadedTracks(): ClipTrack[] {
    const arrangement = this._arrangement;
    return arrangement
      .getTracks()
      .map((t) =>
        loadedTrack(
          t,
          arrangement.getMixer().get(t.id) ?? mixOfTrack(t as ClipTrack),
          arrangement.recordingTrackIds.has(t.id)
        )
      );
  }

  private _pointer = new PointerHandler(this);
  private _viewport = (() => {
    const v = new ViewportController(this);
    v.scrollSelector = '.scroll-area';
    // Only the empty grid is sized from the area's height (_emptyGridHeight).
    v.rendersOnHeightChange = () => this._gridDrawn && this._getOrderedTracks().length === 0;
    return v;
  })();
  private _scrollSync = (() => {
    const s = new ScrollSyncController(this);
    s.scrollSelector = '.scroll-area';
    // xTargetSelector, yTargetSelector, and wheelForwardSelector are kept
    // truthful by updated() — they start empty and are set before any scroll
    // is possible (updated() runs before paint on every reactive update).
    return s;
  })();

  /**
   * Manual slot assignment (#484): a custom controls row is a slot the editor
   * assigns its `<daw-track>` to; every other child goes to the trailing
   * slot, except a `<daw-track>` with controls content and no custom row,
   * which goes to the hidden slot (`assignEditorSlots`, after each render).
   */
  static shadowRootOptions: ShadowRootInit = {
    ...LitElement.shadowRootOptions,
    slotAssignment: 'manual',
  };

  static styles = [
    announcementStyles,
    css`
      /* The hidden attribute hides the element: :host sets display (modern-web-guidance custom-elements). */
      :host([hidden]) {
        display: none;
      }
      :host {
        display: flex;
        flex-direction: column;
        position: relative;
        background: ${themeVar('--daw-background')};
        overflow: hidden;
      }
      .header-row {
        display: flex;
        flex-shrink: 0;
      }
      .ruler-gap {
        flex-shrink: 0;
        width: var(--daw-controls-width, 180px);
      }
      .ruler-viewport {
        flex: 1;
        position: relative;
        overflow: hidden;
        cursor: text;
      }
      .ruler-content {
        will-change: transform;
      }
      .body {
        flex: 1;
        min-height: 0;
        display: flex;
      }
      .controls-viewport {
        flex-shrink: 0;
        width: var(--daw-controls-width, 180px);
        overflow: hidden;
      }
      .controls-column {
        will-change: transform;
      }
      .controls-row {
        position: relative;
        box-sizing: border-box;
        border-bottom: 1px solid ${themeVar('--daw-track-border')};
        background: ${themeVar('--daw-controls-background')};
        overflow: hidden;
      }
      /* The row has the border and background; these beat the strip's :host.
         Not isolated: its grip and remove button go above the mark. */
      .controls-row > daw-track-controls {
        border-bottom: 0;
        background: none;
        isolation: auto;
      }
      .controls-row ::slotted(daw-track) {
        display: block;
        height: 100%;
        container-type: size;
      }
      /* A <daw-track> with controls content and no custom row: not drawn, not hit. */
      slot.hidden-tracks {
        display: none;
      }
      .scroll-area {
        flex: 1;
        overflow: auto;
        overflow-anchor: none;
        min-height: var(--daw-min-height, ${unsafeCSS(DEFAULT_EMPTY_TRACKS_HEIGHT)}px);
      }
      .timeline {
        position: relative;
        min-height: 100%;
        cursor: text;
      }
      .track-row {
        position: relative;
        box-sizing: border-box;
        background: ${themeVar('--daw-track-background')};
        border-bottom: 1px solid ${themeVar('--daw-track-border')};
      }
      .track-row.selected,
      .track-row[data-track-drag-source] {
        background: ${themeVar('--daw-selected-track-background')};
      }
      /* The mark of the selected track (#1116), as React's SelectedTrackMark:
         core's lines along the top and the bottom of its controls row and of
         its timeline row, and core's bar at the start of the controls. Over
         the content, so it moves nothing and an app's row with a background
         does not hide it. In the timeline row it comes before the clips at
         the z-index of their trim handles: above the headers (1), below the
         handles, the selection and the playhead. */
      .selected-mark {
        position: absolute;
        inset: 0;
        z-index: 2;
        box-sizing: border-box;
        pointer-events: none;
        border: 0 solid ${themeVar('--daw-selected-track-indicator-color')};
        border-top-width: ${unsafeCSS(SELECTED_TRACK_LINE_WIDTH)}px;
        border-bottom-width: ${unsafeCSS(SELECTED_TRACK_LINE_WIDTH)}px;
      }
      .controls-row > .selected-mark {
        border-left-width: ${unsafeCSS(SELECTED_TRACK_BAR_WIDTH)}px;
      }
      @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
        .selected-mark {
          forced-color-adjust: none;
          border-color: ${unsafeCSS(FORCED_SYSTEM_COLORS.selectedTrack)};
        }
        .controls-row > .selected-mark {
          border-left-width: ${unsafeCSS(FORCED_SELECTED_TRACK_BAR_WIDTH)}px;
        }
      }
      .timeline.grid-drawn .track-row {
        background: transparent;
      }
      .timeline.grid-drawn .track-row.selected,
      .timeline.grid-drawn .track-row[data-track-drag-source] {
        background: var(--daw-grid-selected-row-background, rgba(99, 199, 95, 0.08));
      }
      .timeline.grid-drawn .clip-container {
        background: ${themeVar('--daw-track-background')};
      }
      .timeline.grid-drawn .track-row.selected .clip-container {
        box-shadow: inset 0 0 0 1000px rgba(99, 199, 95, 0.06);
      }
      .timeline.drag-over {
        outline: 2px dashed ${themeVar('--daw-selection-color')};
        outline-offset: -2px;
      }
      .annotation-lane {
        position: relative;
        box-sizing: border-box;
        border-bottom: 1px solid var(--daw-annotation-lane-border, rgba(255, 255, 255, 0.08));
        background: var(--daw-annotation-lane-background, rgba(0, 0, 0, 0.15));
        user-select: none;
        -webkit-user-drag: none;
      }
      .annotation-lane-spacer {
        box-sizing: border-box;
        border-bottom: 1px solid var(--daw-annotation-lane-border, rgba(255, 255, 255, 0.08));
        display: flex;
        align-items: center;
        overflow: hidden;
      }
      .annotation-lane-name {
        padding: 0 10px;
        font-size: 11px;
        color: ${themeVar('--daw-controls-text')};
        opacity: 0.8;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .annotation-box {
        position: absolute;
        top: 3px;
        bottom: 3px;
        /* Its annotation's width, border included: a wider box covers the end
           of the one before it, and that box's edge handle. */
        box-sizing: border-box;
        display: flex;
        align-items: center;
        border: 1px solid var(--daw-annotation-box-border, #c49a6c);
        border-radius: 3px;
        background: var(--daw-annotation-box-background, rgba(196, 154, 108, 0.2));
        color: var(--daw-annotation-text-color, #e0d4c8);
        font-size: 11px;
        cursor: pointer;
      }
      .annotation-box.playing {
        box-shadow: inset 0 0 0 1px var(--daw-annotation-box-border, #c49a6c);
        background: var(--daw-annotation-playing-background, rgba(196, 154, 108, 0.32));
      }
      .annotation-box.active {
        background: var(--daw-annotation-active-background, rgba(196, 154, 108, 0.45));
      }
      /* The lane is a listbox, each box an option with a Tab stop (#723): it
         shows the browser's own ring (#1108), inside the border as in the
         React lane, where the lane would clip a ring outside the box. */
      .annotation-box:focus-visible {
        outline-offset: -3px;
      }
      .annotation-box-text {
        /* No wider than the box, which does not clip: in one under 14 px the
           padding alone would stick out. */
        padding: 0 min(6px, 50%);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        pointer-events: none;
      }
      /* The box's edge handles: core's width (WCAG 2.5.8) and the box's
         height, its 1px border included. They draw nothing. */
      .annotation-boundary {
        position: absolute;
        top: -1px;
        bottom: -1px;
        width: ${unsafeCSS(annotationHandleWidth('(100% + 2px)'))};
        cursor: ew-resize;
        flex-shrink: 0;
        /* A finger on it drags the edge: without this the browser scrolls. */
        touch-action: none;
      }
      /* touch-optimized: it drags after a hold, until which it may scroll. */
      .annotation-boundary[data-touch-hold] {
        touch-action: ${unsafeCSS(TOUCH_HOLD_ACTION)};
      }
      .annotation-boundary[data-edge='start'] {
        left: -1px;
      }
      .annotation-boundary[data-edge='end'] {
        right: -1px;
      }
    `,
    clipStyles,
  ];

  get effectiveSampleRate(): number {
    return this.sampleRate;
  }
  /**
   * In beats mode, derive samplesPerPixel from ticksPerPixel so that
   * clip positions, waveforms, and the tick-space grid all align.
   */
  get _renderSpp(): number {
    // Round to integer — WaveformData.resample() uses integer scale math.
    return this.scaleMode === 'beats' ? Math.ceil(this._exactSpp) : this.samplesPerPixel;
  }
  /** @internal The zoom that `_renderSpp` rounds: beats mode lays clips out in ticks. */
  get _exactSpp(): number {
    if (this.scaleMode !== 'beats') return this.samplesPerPixel;
    return (60 * this.effectiveSampleRate * this.ticksPerPixel) / (this.ppqn * this.bpm);
  }
  /**
   * Seconds to ticks of what is drawn, played and snapped to: by the page's callback,
   * else by the song's tempos. (By `bpm` where the page gave only the other callback.)
   */
  _secondsToTicks(seconds: number): number {
    if (this.secondsToTicks) {
      if (!this.ticksToSeconds && !this._warnedMissingTicksToSeconds) {
        this._warnedMissingTicksToSeconds = true;
        console.warn(
          '[waveform-playlist] daw-editor: secondsToTicks is set but ticksToSeconds is missing. Set both callbacks, or neither: ' +
            'without them the editor uses the tempos of the arrangement.'
        );
      }
      return this.secondsToTicks(seconds);
    }
    return this._songTempo?.secondsToTicks(seconds) ?? (seconds * this.bpm * this.ppqn) / 60;
  }
  /** The other way round. */
  _ticksToSeconds(ticks: number): number {
    if (this.ticksToSeconds) {
      if (!this.secondsToTicks && !this._warnedMissingSecondsToTicks) {
        this._warnedMissingSecondsToTicks = true;
        console.warn(
          '[waveform-playlist] daw-editor: ticksToSeconds is set but secondsToTicks is missing. Set both callbacks, or neither: ' +
            'without them the editor uses the tempos of the arrangement.'
        );
      }
      return this.ticksToSeconds(ticks);
    }
    return this._songTempo?.ticksToSeconds(ticks) ?? (ticks * 60) / (this.bpm * this.ppqn);
  }
  /**
   * There is a tempo for tick-based annotations. None between two engines, unless
   * the page gives both tick callbacks: the next adapter may count in another
   * ppqn, and the clips move to a new tempo only when an engine plays it. The
   * seconds there are stay then, and the ticks are not edited, until the next
   * engine (React's rule).
   */
  get _hasAnnotationTempo(): boolean {
    return !this._isBetweenEngines || this._hasTickCallbacks;
  }
  /** The arrangement's tempo in ticks of `ppqn`: none while the page gives a callback. */
  private get _songTempo(): TempoConversions | null {
    return this.secondsToTicks || this.ticksToSeconds ? null : this._tempoInTicks;
  }
  /** The arrangement's tempo in ticks of `ppqn`. */
  private get _tempoInTicks(): SnapTempo {
    const time = this._arrangement.musicalTime;
    const ppqn = this._ppqn;
    const read = this._tempoRead;
    if (read?.time === time && read.ppqn === ppqn) return read.tempo;
    const tempo = tempoOf(time, ppqn);
    this._tempoRead = { time, ppqn, tempo };
    return tempo;
  }
  /** Read for every clip of a render: a long list of tempos is prepared once. */
  private _tempoRead: {
    readonly time: MusicalTime;
    readonly ppqn: number;
    readonly tempo: SnapTempo;
  } | null = null;
  /**
   * The playhead's time the drawn width was last asked to reach: the playing
   * time on every frame, the resting cursor after a stop, a pause or a seek
   * (`_followPlayheadReach`). A plain field: the editor renders when the
   * endless end it gives moves a step, not on every frame.
   */
  private _playheadReachSeconds = 0;
  /** The endless end the last render drew to, in pixels. */
  private _drawnEndlessEnd = 0;
  /**
   * Where the endless timeline is drawn to (#851), in pixels at the current
   * scale: one to two visible widths past the further of the visible right
   * edge and the playhead, in steps of one visible width (core's
   * `endlessTimelineEnd`, the React view's rule). The visible right edge is
   * the viewport controller's, current to its scroll threshold, which is far
   * less than the width the end runs past it. In pixels because a zoom here
   * keeps the scroll position in pixels: the end stays past the right edge at
   * any scale.
   */
  private _endlessEnd(): number {
    const { scrollLeft, containerWidth } = this._viewport;
    // No width measured yet (before the scroll area is attached, or a hidden
    // editor): no endless part, so a playing editor does not render per frame.
    if (!(containerWidth > 0)) return 0;
    const t = this._playheadReachSeconds;
    const playhead =
      this.scaleMode === 'beats'
        ? this._secondsToTicks(t) / this.ticksPerPixel
        : (t * this.effectiveSampleRate) / this.samplesPerPixel;
    return endlessTimelineEnd(Math.max(scrollLeft + containerWidth, playhead), containerWidth);
  }
  /** Follows the playhead: a render only when the endless end moves a step. */
  private _followPlayheadReach(seconds: number): void {
    this._playheadReachSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    if (this._endlessEnd() !== this._drawnEndlessEnd) this.requestUpdate();
  }
  /** The grid is requested and the scale mode draws one (dawcore's tempo is always valid). */
  private get _gridDrawn(): boolean {
    return isGridDrawn({ requested: this.grid, scaleMode: this.scaleMode, hasTempo: true });
  }
  private get _totalWidth(): number {
    const endlessEnd = this._endlessEnd();
    this._drawnEndlessEnd = endlessEnd;
    // To the end of a clip that a held key has taken past the audio, too: the
    // view follows it there.
    const held = this._clips.edit;
    const end = Math.max(this._duration, held ? held.start + held.duration : 0);
    if (this.scaleMode === 'beats') {
      const contentTicks = this._secondsToTicks(end);
      // Floor at 32 bars so the grid is always visible — DAW convention.
      const [num] = this.timeSignature;
      const minTicks = 32 * num * this.ppqn;
      return Math.max(Math.ceil(Math.max(contentTicks, minTicks) / this.ticksPerPixel), endlessEnd);
    }
    // The timeline has no end (#851): past the audio and past annotations
    // that reach beyond it (temporal mode only; beats-mode annotation extent
    // is a documented limitation), to the endless end. That fills the
    // visible area too, and lets the ruler render before any audio is loaded.
    const contentDuration = Math.max(end, this._annotations.maxAnnotationEndSeconds);
    const contentWidth = Math.ceil(
      (contentDuration * this.effectiveSampleRate) / this.samplesPerPixel
    );
    return Math.max(contentWidth, endlessEnd);
  }
  /** The beats grid's height with no tracks: what is left of the scroll area
   *  below the annotation lanes (the grid starts at `totalLaneHeight`), so the
   *  empty editor does not scroll by the height of its lanes. The area's height
   *  is the one the viewport controller holds, and the controller asks for a
   *  render when that height changes while this grid is drawn
   *  (`rendersOnHeightChange`), so a lane that shrinks is followed once the
   *  area has shrunk. Only while the controller holds none (not attached yet)
   *  is the area itself read, or 200 before it is rendered: see
   *  `containerHeight` for why not at any other time. */
  private get _emptyGridHeight(): number {
    const areaHeight = this._viewport.containerHeight ?? this._unmeasuredScrollAreaHeight;
    return Math.max(0, areaHeight - this._annotations.totalLaneHeight);
  }
  private get _unmeasuredScrollAreaHeight(): number {
    const scrollArea = this.shadowRoot?.querySelector('.scroll-area');
    return scrollArea?.clientHeight ?? UNRENDERED_SCROLL_AREA_HEIGHT;
  }
  /**
   * The editor owns the selected track (maintainer, 2026-11-29): it stores
   * the id and gives it to the engine, which holds what it was given (a
   * one-way copy: nothing in dawcore adopts it, `_handSelectionToEngine`
   * reads it only to skip a call that changes nothing; the split reads the
   * editor's, #971). No event: the callers say whether one fires.
   */
  _setSelectedTrackId(trackId: TrackId | null) {
    this._selectionChoices++;
    if (trackId !== this._selectedTrackId) this._writeSelectedClip(null);
    this._selectedTrackId = trackId;
    this._noteSelectionListed();
    this._handSelectionToEngine();
  }
  /** The one place that stores the selected clip. */
  private _writeSelectedClip(clipId: ClipId | null): void {
    if (clipId === this._selectedClipId) return;
    this._selectedClipId = clipId;
    if (clipId !== null) this._lastSelectedClipId = clipId;
    this._notifyClipControls();
  }
  /** The selected clip is none once it is not on the selected track. */
  private _dropLostClip(): void {
    const clipId = this._selectedClipId;
    if (clipId !== null && this._trackOfClip(clipId) !== this._selectedTrackId) {
      this._writeSelectedClip(null);
    }
  }
  private _trackOfClip(clipId: ClipId): TrackId | undefined {
    return this._arrangement.getTracks().find((t) => t.clips.some((c) => c.id === clipId))?.id;
  }
  /**
   * How often the selection was chosen, the same track again included: a
   * selection that waits for the end of an event (`_selectAfterEvent`) gives
   * way to any later choice.
   */
  private _selectionChoices = 0;
  /**
   * Whether the selected id named a listed track when it was chosen, or at a
   * later disconnect. Read at the next connect.
   */
  private _selectionWasListed = false;
  private _noteSelectionListed(): void {
    const id = this._selectedTrackId;
    this._selectionWasListed = id !== null && this._listsTrack(id);
  }
  /**
   * After a time in which nothing was heard of the arrangement: a selected
   * track that went meanwhile is not selected any more, whatever took it away
   * (core's `selectedTrackAfterAbsence`, as in React). False when nothing
   * changed. There is no engine then, which would have to be told.
   */
  private _clearSelectionLostUnheard(): boolean {
    const selected = this._selectedTrackId;
    const next = selectedTrackAfterAbsence(selected, this._selectionWasListed, (id) =>
      this._listsTrack(id)
    );
    if (next === selected) return false;
    // Not `_setSelectedTrackId`: nobody chose this.
    this._selectedTrackId = next;
    return true;
  }
  /** Give the engine the editor's selection when the arrangement holds that track. */
  private _handSelectionToEngine(): void {
    const engine = this._engine;
    if (!engine) return;
    // A selected track still waiting to enter: the engine holds none until
    // the entry hands it over.
    const id =
      this._selectedTrackId !== null && this._isEntered(this._selectedTrackId)
        ? this._selectedTrackId
        : null;
    if (engine.getState().selectedTrackId !== id) engine.selectTrack(id);
  }
  /** Whether `editor.tracks` lists the track: in the arrangement, or waiting to enter. */
  private _listsTrack(trackId: TrackId): boolean {
    return this._isEntered(trackId) || this._waitingTrackIds().includes(trackId);
  }
  /** The tracks `editor.tracks` lists after the arrangement's, in queue order. */
  private _waitingTrackIds(): TrackId[] {
    // While a handed-in arrangement is played, the page's tracks waiting for
    // the own one are not listed (P15).
    const queue = this._handedIn
      ? this._entryQueue.filter((id) => !this._trackElements.has(id))
      : this._entryQueue;
    return queue.filter((id) => this._pendingDescriptor(id) !== null);
  }
  /**
   * The engine's rule, engine or not: the selection is cleared when its
   * track is no longer listed (a removal; an undo, a redo or an abort that
   * takes it away; a new id; a swap). Not called on `setTracks`: a host may
   * empty the tracks and add them again (EditorEngine's own exception). What
   * happens out of the page: `_clearSelectionLostUnheard`.
   */
  private _clearSelectionIfUnlisted(): void {
    const id = this._selectedTrackId;
    if (id === null || this._listsTrack(id)) return;
    // Not `_setSelectedTrackId`: nobody chose this.
    this._selectedTrackId = null;
    this._handSelectionToEngine();
  }
  /**
   * Every track: those in the arrangement, in its order, then those still
   * waiting to enter (#848). A `<daw-track>` whose track an Undo took out of
   * the arrangement is not listed (its descriptor stays for a Redo).
   */
  get tracks(): TrackWithId[] {
    const listed = this._arrangement.getTracks().map((track) => this._listTrack(track));
    // A waiting track's clips are copies, as `_listTrack`'s are: the stored
    // descriptor is what the track enters with, so a page's write to the
    // listed value must not reach it.
    const waiting = this._waitingTrackIds().flatMap((trackId) => {
      const descriptor = this._pendingDescriptor(trackId);
      if (!descriptor) return [];
      const { refusedClips: _refused, ...listedFields } = descriptor;
      // A type not given lists as the default type, as a live clip's does (#489).
      const clips = descriptor.clips.map(
        (clip): ClipDescriptor =>
          isMidiDescriptor(clip)
            ? { ...clip }
            : {
                ...clip,
                fadeInType: clip.fadeInType ?? DEFAULT_FADE_TYPE,
                fadeOutType: clip.fadeOutType ?? DEFAULT_FADE_TYPE,
              }
      );
      // Not taken when the track enters, with a warning then.
      const isRefused = descriptor.kind === 'midi' && descriptor.timebase === 'seconds';
      const timebase = isRefused ? null : descriptor.timebase;
      return [{ trackId, ...listedFields, timebase, clips, ...this._mixOf(trackId) }];
    });
    return [...listed, ...waiting];
  }
  /** A track of the arrangement as `editor.tracks` lists it: everything read from the arrangement. */
  private _listTrack(track: ArrangementTrack): TrackWithId {
    const extras = this._extras.get(track.id);
    // Anywhere in the editor: after an Undo of a move a clip's element sits
    // in another track's element (#848).
    const elementIds = new Set(clipElementsIn(this).map((el) => el.clipId));
    const clips: ClipDescriptor[] = track.clips.map((clip) => {
      const clipId = clip.id;
      const origin = elementIds.has(clipId)
        ? { kind: 'dom' as const, clipId }
        : { kind: 'drop' as const, clipId };
      if (isMidiClip(clip)) return { ...origin, ...midiClipValues(clip) };
      return {
        ...origin,
        src: typeof clip.src === 'string' ? clip.src : '',
        peaksSrc: extras?.peaksSrc.get(clip.id) ?? this._takenPeaksSrc(clip.id) ?? '',
        ...audioClipValues(clip),
      };
    });
    return {
      trackId: track.id,
      name: track.name ?? '',
      src: extras?.src ?? '',
      kind: trackKind(track),
      timebase: track.timebase ?? null,
      renderMode: this._renderModeOf(track.id),
      spectrogramConfig: extras?.spectrogramConfig ?? null,
      clips,
      ...this._mixOf(track.id),
    };
  }
  /** A pending track's declaration: its element's attributes and clips now, or its descriptor. */
  private _pendingDescriptor(trackId: TrackId): StoredTrackDescriptor | null {
    const pending = this._pending.get(trackId);
    if (!pending) return null;
    if (!('element' in pending)) return pending.descriptor;
    const read = this._readTrackDescriptor(pending.element);
    return pending.extraClips.length > 0
      ? { ...read, clips: [...read.clips, ...pending.extraClips] }
      : read;
  }
  /** The extras a track of the arrangement takes when the editor has none for it. */
  private _defaultExtras(trackId: TrackId, arrangement: Arrangement): TrackExtras | null {
    const track = arrangement.getTracks().find((t) => t.id === trackId);
    if (!track) return null;
    const kind = trackKind(track);
    return {
      kind,
      renderMode: trackDescriptorRenderMode(kind, 'waveform'),
      src: '',
      peaksSrc: new Map(),
    };
  }
  /** How a track is drawn: its extras, else from its kind (an undo-restored track has none). */
  _renderModeOf(trackId: TrackId): TrackRenderMode {
    const extras = this._extras.get(trackId);
    if (extras) return extras.renderMode;
    const track = this._arrangement.getTracks().find((t) => t.id === trackId);
    return trackDescriptorRenderMode(track ? trackKind(track) : 'audio', 'waveform');
  }
  /**
   * A track's mix, from its one owner, the arrangement (#843), as the engine
   * plays it: its projection carries the take's mute, which `getMixer()`
   * leaves out (the stored mute comes back when the take ends). A track still
   * waiting to enter shows what its element declares.
   */
  _mixOf(trackId: TrackId): TrackMixerValues {
    const mix = mixOf(this._arrangement, trackId);
    if (mix) return mix;
    const pending = this._pending.get(trackId);
    if (pending && 'mix' in pending) return pending.mix;
    const el = this._trackElements.get(trackId);
    return el ? mixOfElement(el) : DEFAULT_TRACK_MIX;
  }
  // --- Track controls (interactions/track-control-host.ts) ---
  /** The listeners of the track-control elements linked to this editor. */
  private _controlListeners = new Set<() => void>();
  /**
   * The arrangement subscription that drives them, held while any listens:
   * also while the editor is out of the page (its own follower is off then),
   * so a change through one element is drawn by another.
   */
  private _stopControlFollow: (() => void) | null = null;
  /** @internal */
  _subscribeTrackControls(listener: () => void): () => void {
    this._controlListeners.add(listener);
    this._followForControls();
    return () => {
      this._controlListeners.delete(listener);
      if (this._controlListeners.size === 0) this._unfollowForControls();
    };
  }
  private _followForControls(): void {
    if (this._stopControlFollow || this._controlListeners.size === 0) return;
    this._stopControlFollow = this._arrangement.subscribe(() => this._notifyTrackControls());
  }
  private _unfollowForControls(): void {
    this._stopControlFollow?.();
    this._stopControlFollow = null;
  }
  /** @internal Call every listener; one that throws is warned once and the others still run. */
  _notifyTrackControls(): void {
    for (const listener of [...this._controlListeners]) {
      try {
        listener();
      } catch (err) {
        warnOnce(this, '[dawcore] A track control failed to follow a change: ' + String(err));
      }
    }
  }
  /** @internal What a control draws; null when the editor neither holds nor waits for the track. */
  _trackControlState(trackId: TrackId): TrackControlState | null {
    // The track of that id in the arrangement played (a handed-in one may
    // hold a page track's id: its strip draws it), or a waiting one.
    // A refused editor's controls are unavailable (#1226).
    if (this._refused || !this._listsTrack(trackId)) return null;
    const entered = this._arrangement.getTracks().find((t) => t.id === trackId);
    return {
      mix: this._mixOf(trackId),
      name: entered ? (entered.name ?? '') : this._waitingTrackName(trackId),
      recording: this._arrangement.recordingTrackIds.has(trackId),
      mayRemove: trackRemovalRefusal(this._arrangement, trackId) === null,
    };
  }
  /** The name a waiting track will enter with. */
  private _waitingTrackName(trackId: TrackId): string {
    const pending = this._pending.get(trackId);
    if (!pending) return '';
    return 'element' in pending ? pending.element.name : pending.descriptor.name;
  }
  /**
   * Every word the track controls draw or speak (the built-in strip, and
   * each element linked to a track of this editor: the mute, solo, volume
   * and pan controls that have no word of their own, `<daw-track-name>`,
   * `<daw-remove-track-button>`, `<daw-move-track-button>`, `<daw-track-grip>`),
   * English for each key left out. A new object is a new value: assigning
   * one redraws every control; changing the object in place does not. A
   * function that throws falls back to its English default with a warning.
   */
  @property({ attribute: false, noAccessor: true })
  get trackControlStrings(): Partial<DawTrackControlStrings> | undefined {
    return this._trackControlStringsValue;
  }
  set trackControlStrings(value: Partial<DawTrackControlStrings> | undefined) {
    const old = this._trackControlStringsValue;
    if (value === old) return;
    this._trackControlStringsValue = value;
    this.requestUpdate('trackControlStrings', old);
    this._notifyTrackControls();
  }
  private _trackControlStringsValue: Partial<DawTrackControlStrings> | undefined = undefined;
  /** The resolution of the object assigned last (memoised by identity). */
  private _resolvedStrings: {
    from: Partial<DawTrackControlStrings> | undefined;
    strings: ResolvedTrackControlStrings;
  } | null = null;
  /** @internal The app's strings resolved over English. */
  _trackControlStrings(): ResolvedTrackControlStrings {
    const from = this._trackControlStringsValue;
    if (this._resolvedStrings?.from !== from || !this._resolvedStrings) {
      this._resolvedStrings = { from, strings: resolveTrackControlStrings(from, this) };
    }
    return this._resolvedStrings.strings;
  }
  // --- Element links (#848, interactions/element-links.ts) ---
  /** @internal A track's `slot="controls"` content changed: draw the rows again. */
  _controlsContentChanged(): void {
    this.requestUpdate();
  }
  /** @internal */
  _trackLinkState(trackId: TrackId): LinkState {
    // While a handed-in arrangement is set, the children are not played (P7).
    // A track of the same id there is the app's, also before the element is registered.
    if (this._handedIn) return this._hasPageTrack(trackId) ? 'detached' : 'pending';
    if (this._isEntered(trackId)) return 'live';
    return this._hasPageTrack(trackId) && !this._pending.has(trackId) ? 'detached' : 'pending';
  }
  /** @internal */
  _clipLinkState(trackId: TrackId, clipId: ClipId): LinkState {
    const track = this._trackLinkState(trackId);
    if (track !== 'live') return track;
    // Linked by id, wherever the element sits (#848: the editor moves no
    // element, so after an Undo of a move it is in another track's element).
    const held = this._arrangement.getTracks().some((t) => t.clips.some((c) => c.id === clipId));
    if (held) return 'live';
    return this._extras.get(trackId)?.peaksSrc.has(clipId) ? 'detached' : 'pending';
  }
  /** @internal The stored mix (not a take's mute) and the name. */
  _trackValues(trackId: TrackId): TrackLinkValues | null {
    const track = this._arrangement.getTracks().find((t) => t.id === trackId);
    const mix = this._arrangement.getMixer().get(trackId);
    if (!track || !mix) return null;
    return { ...mix, name: track.name ?? '', timebase: track.timebase ?? null };
  }
  /** @internal */
  _clipValues(trackId: TrackId, clipId: ClipId): AudioClipLinkValues | MidiClipLinkValues | null {
    const clip = this._heldClip(trackId, clipId)?.clip;
    if (!clip) return null;
    return isMidiClip(clip) ? midiClipValues(clip) : audioClipValues(clip);
  }
  /** A clip and the track that holds it: `trackId`, or the one it is on after an Undo of a move. */
  private _heldClip(
    trackId: TrackId,
    clipId: ClipId
  ): { clip: TrackClip | LoadingClip; holderId: TrackId } | null {
    const holderId = this._clipHolderId(trackId, clipId);
    const holder = this._arrangement.getTracks().find((t) => t.id === holderId);
    const clip = holder?.clips.find((c) => c.id === clipId);
    return clip ? { clip, holderId } : null;
  }
  /** @internal A property or attribute set on a live `<daw-track>`: one undo step per field kind. */
  _requestTrackChange(trackId: TrackId, partial: Partial<TrackLinkValues>): void {
    const { name, timebase, ...mix } = partial;
    if (Object.keys(mix).length > 0) {
      this._writeMixFields(trackId, mix, this._taskGesture(trackId));
    }
    if (name !== undefined) this._renameTrack(trackId, name);
    if (timebase !== undefined) this._setTimebase(trackId, timebase, '<daw-track>');
    this._adapterErrors.flush();
  }
  /** One gesture id per track for the rest of this task: mix sets made together are one step (#843). */
  private _taskGestures = new Map<string, string>();
  private _taskGesture(trackId: TrackId): string {
    let id = this._taskGestures.get(trackId);
    if (!id) {
      id = createMixerGesture().id;
      this._taskGestures.set(trackId, id);
      if (this._taskGestures.size === 1) queueMicrotask(() => this._taskGestures.clear());
    }
    return id;
  }
  /** @internal A property or attribute set on a live clip element: one undo step. */
  _requestClipChange(
    trackId: TrackId,
    clipId: ClipId,
    change: ClipChange,
    typesAsWritten = false
  ): void {
    const held = this._heldClip(trackId, clipId);
    if (!held) return;
    const { clip, holderId } = held;
    if (isMidiClip(clip)) {
      this._updateMidiClip(holderId, clip, { ...midiClipValues(clip), ...change });
      return;
    }
    // Only the fades the request names change (#489): another one stays
    // the clip's own object, its type included.
    const { fadeIn, fadeOut, fadeInType, fadeOutType, ...rest } =
      change as Partial<AudioClipLinkValues>;
    const label = clip.name || clipId;
    // A fade that gets a length above 0 with no type named takes the type
    // its element's attribute declares (the attributes decide, as at
    // entry); a length of 0 is no fade and takes none.
    const typeOf = (side: FadeSide, length: number | undefined, type?: FadeType | null) =>
      type === undefined && (length ?? 0) > 0 && !clip[side]
        ? (this._declaredFadeType(clipId, side) ?? undefined)
        : type;
    const values: AudioClipUpdate = {
      ...audioClipValues(clip),
      ...rest,
      fadeIn: requestedFade(
        clip.fadeIn,
        fadeIn,
        typeOf('fadeIn', fadeIn, fadeInType),
        'fadeIn',
        label,
        typesAsWritten
      ),
      fadeOut: requestedFade(
        clip.fadeOut,
        fadeOut,
        typeOf('fadeOut', fadeOut, fadeOutType),
        'fadeOut',
        label,
        typesAsWritten
      ),
    };
    if (isLoadingClip(clip)) this._updateLoadingClip(holderId, clip, values);
    else this._updateAudioClip(holderId, clip, values);
  }
  /** The fade type a clip's element declares, null for none or with no element. */
  private _declaredFadeType(clipId: ClipId, side: FadeSide): FadeType | null {
    const el = clipElementsIn(this).find((clipEl) => clipEl.clipId === clipId);
    return el && !isMidiClipElement(el) ? el._declaredFadeType(side) : null;
  }
  /** The clip of that id another track of the arrangement holds (a clip element the page moved here), if any. */
  private _heldElsewhere(trackId: TrackId, clipId: ClipId): TrackClip | LoadingClip | undefined {
    for (const t of this._arrangement.getTracks()) {
      if (t.id === trackId) continue;
      const held = t.clips.find((c) => c.id === clipId);
      if (held) return held;
    }
    return undefined;
  }
  /**
   * The clips of an entering track that another track of the arrangement
   * holds (the page moved their clip element here while the track waited):
   * the track takes the held clip as it is, and `from` names what leaves
   * where. A held clip of the other kind, or one that would overlap a clip of
   * the entering track (#859), is refused and stays. An element's tag does not
   * settle the kind of the clip held under its id: an app can put another clip
   * there through the arrangement (a MIDI track bounced to audio).
   */
  private _takeOverMovedClips(
    trackId: TrackId,
    track: NewTrack
  ): {
    track: NewTrack;
    from: Map<TrackId, Set<ClipId>>;
    movedIds: Set<ClipId>;
    refused: Array<{ clipId: ClipId; error: Error }>;
  } {
    const from = new Map<TrackId, Set<ClipId>>();
    const movedIds = new Set<ClipId>();
    const refused: Array<{ clipId: ClipId; error: Error }> = [];
    const others = this._arrangement.getTracks().filter((t) => t.id !== trackId);
    const kind = trackKind(track);
    const clips: NewTrack['clips'][number][] = [];
    const tempo = songTempoOf(this._arrangement);
    const placed = (c: NewTrack['clips'][number]) => (isMidiClip(c) ? midiClipAt(c, tempo) : c);
    // Where each later clip will be: the held clip for one that moves in; one
    // held of the other kind is refused and will be nowhere on this track.
    const finalOf = (c: NewTrack['clips'][number]): (TrackClip | LoadingClip)[] => {
      const held = this._heldElsewhere(trackId, c.id);
      if (!held) return [placed(c)];
      return isMidiClip(held) === (kind === 'midi') ? [held] : [];
    };
    for (const [i, clip] of track.clips.entries()) {
      const holder = others.find((t) => t.clips.some((c) => c.id === clip.id));
      const held = holder?.clips.find((c) => c.id === clip.id);
      if (!holder || !held) {
        clips.push(clip);
        continue;
      }
      const neighbours = [...clips.map(placed), ...track.clips.slice(i + 1).flatMap(finalOf)];
      const error =
        clipKindError(track.name || 'Untitled', kind, isMidiClip(held), held.name || held.id) ??
        clipOverlapError(track.name || 'Untitled', neighbours, held, held.name || held.id);
      if (error) {
        refused.push({ clipId: clip.id, error });
        continue;
      }
      clips.push(held);
      movedIds.add(clip.id);
      const ids = from.get(holder.id) ?? new Set<ClipId>();
      from.set(holder.id, ids.add(clip.id));
    }
    return {
      track: movedIds.size || refused.length ? { ...track, clips } : track,
      from,
      movedIds,
      refused,
    };
  }
  /**
   * Run `fn` as one undo step of each arrangement it changes. An arrangement
   * with a transaction already open (the app's) is joined, not replaced: the
   * changes become part of that transaction's step (review of #995). One made
   * by another copy of the engine, with no `inTransaction`, is treated as
   * having none.
   */
  private _inOneStep(arrangements: readonly Arrangement[], fn: () => void): void {
    const own = arrangements.filter((a) => a.inTransaction !== true);
    for (const a of own) a.beginTransaction();
    try {
      fn();
    } finally {
      for (const a of own) a.commitTransaction();
    }
  }
  /** The `peaks-src` some track took for a clip element, if any. */
  private _takenPeaksSrc(clipId: ClipId): string | undefined {
    for (const extras of this._extras.values()) {
      const peaksSrc = extras.peaksSrc.get(clipId);
      if (peaksSrc !== undefined) return peaksSrc;
    }
    return undefined;
  }
  /** The track of the arrangement played that holds a clip: `trackId` when it does, or else the one that does. */
  private _clipHolderId(trackId: TrackId, clipId: ClipId): TrackId {
    const tracks = this._arrangement.getTracks();
    if (tracks.some((t) => t.id === trackId && t.clips.some((c) => c.id === clipId)))
      return trackId;
    return tracks.find((t) => t.clips.some((c) => c.id === clipId))?.id ?? trackId;
  }
  /** @internal */
  _trackKind(trackId: TrackId): TrackKind | null {
    const track = this._arrangement.getTracks().find((t) => t.id === trackId);
    return track ? trackKind(track) : null;
  }
  /** @internal */
  _trackIndex(trackId: TrackId): number {
    return this._arrangement.getTracks().findIndex((t) => t.id === trackId);
  }
  /** @internal The track's index in the arrangement played (-1 when not in it) and its length. */
  _trackPosition(trackId: TrackId): { index: number; count: number } {
    const tracks = this._arrangement.getTracks();
    return { index: tracks.findIndex((t) => t.id === trackId), count: tracks.length };
  }
  /** @internal */
  _detachedReason(): string {
    return this._handedIn
      ? 'a handed-in arrangement is set (editor.arrangement)'
      : 'its track or clip is not in the arrangement the editor plays';
  }
  /** Set or clear `:state(detached)` on every registered element (#848). */
  private _refreshLinkStates(): void {
    refreshLinkStates(this, this._trackElements);
  }
  /**
   * Change one mixer field of a track: the arrangement's setter with
   * `options` (an undo step; changes with one `gesture` id are one step). A
   * track that has not entered yet changes nothing. A change the playout
   * adapter threw on stands; the caller reports (`_adapterErrors.flush()`, #1224).
   */
  private _writeMix<K extends keyof TrackMixerValues>(
    trackId: TrackId,
    field: K,
    value: TrackMixerValues[K],
    options?: MixerChangeOptions
  ): void {
    const arrangement = this._arrangement;
    this._hearAdapter(arrangement, 'track "' + trackId + '" changed', () => {
      if (field === 'volume') arrangement.setTrackVolume(trackId, value as number, options);
      else if (field === 'pan') arrangement.setTrackPan(trackId, value as number, options);
      else if (field === 'muted') arrangement.setTrackMute(trackId, value as boolean, options);
      else if (field === 'soloed') arrangement.setTrackSolo(trackId, value as boolean, options);
      // A decided track does not go back to 'auto' (#684): only a law is a request.
      else if (field === 'panLaw' && isDecidedPanLaw(value)) {
        arrangement.setTrackPanLaw(trackId, value, options);
      }
    });
  }
  /**
   * Change the given mixer fields of a track as ONE undo step (#843): all
   * of them carry one fresh gesture id. A field left out is not sent. Every
   * field is written also when the playout adapter throws on one; the caller
   * reports every error (#1224).
   */
  private _writeMixFields(
    trackId: TrackId,
    mix: Partial<TrackMixerValues>,
    gesture: string = createMixerGesture().id
  ): void {
    const options: MixerChangeOptions = { gesture };
    if (mix.volume !== undefined) this._writeMix(trackId, 'volume', mix.volume, options);
    if (mix.pan !== undefined) this._writeMix(trackId, 'pan', mix.pan, options);
    if (mix.muted !== undefined) this._writeMix(trackId, 'muted', mix.muted, options);
    if (mix.soloed !== undefined) this._writeMix(trackId, 'soloed', mix.soloed, options);
    if (mix.panLaw !== undefined) this._writeMix(trackId, 'panLaw', mix.panLaw, options);
  }
  /**
   * The selected track: the one a take records onto and the row drawn
   * selected. Writable, as `select.selectedIndex` is: an id `editor.tracks`
   * lists selects it and fires one `daw-track-select`; the id already
   * selected changes nothing; `null` clears it without an event; any other
   * id is refused with a warning. Not an undo step. Kept across a new
   * engine (an adapter set later, a reparent); cleared when its track is
   * removed or an `editor.arrangement` swap plays one without it, and when the
   * editor comes back into the page and the track has gone meanwhile, also by
   * the arrangement's `setTracks`, which keeps it in the page. A value
   * set before the element is defined goes through this setter once it is
   * (a Lit property, so no own copy shadows the accessor); an id no track
   * has by then is refused like any other.
   */
  @property({ attribute: false, noAccessor: true })
  get selectedTrackId(): TrackId | null {
    return this._selectedTrackId;
  }
  set selectedTrackId(trackId: TrackId | null) {
    if (trackId === this._selectedTrackId) {
      this._selectionChoices++;
      // Chosen again once its track is back (`setTracks`). Without a track it
      // is no new choice: such an id is refused below.
      if (trackId !== null && this._listsTrack(trackId)) this._selectionWasListed = true;
      return;
    }
    if (trackId === null) {
      this._setSelectedTrackId(null);
      return;
    }
    if (!this._listsTrack(trackId)) {
      console.warn(
        '[dawcore] selectedTrackId: no track "' + String(trackId) + '" in editor.tracks; ignored'
      );
      return;
    }
    this._setSelectedTrackId(trackId);
    this.dispatchEvent(
      new CustomEvent<DawTrackSelectDetail>('daw-track-select', {
        bubbles: true,
        composed: true,
        detail: { trackId },
      })
    );
  }
  /**
   * The selected clip (#1113), a clip of the selected track or `null`: the one
   * the clip keys act on and `<daw-clip-controls>` shows. Writable: the id of
   * a clip in the arrangement played selects it, and its track
   * (`daw-track-select` when that is another), and fires one
   * `daw-clip-select`; the id already selected changes nothing, unless
   * `setTracks` put the clip on another track; `null` clears it without an event; any other id is refused with a warning. Not an undo
   * step. Cleared when another track is selected, when the clip is removed or
   * goes to another track, and when an `editor.arrangement` swap plays one
   * without it; the arrangement's `setTracks` keeps it until the next change.
   */
  @property({ attribute: false, noAccessor: true })
  get selectedClipId(): ClipId | null {
    return this._selectedClipId;
  }
  set selectedClipId(clipId: ClipId | null) {
    this._chooseClip(clipId)();
  }
  /** @internal The setter above, without its events: the function returned sends them. */
  _chooseClip(clipId: ClipId | null): () => void {
    const trackId = clipId === null ? null : this._trackOfClip(clipId);
    if (trackId === undefined) {
      console.warn(
        '[dawcore] selectedClipId: no clip "' +
          String(clipId) +
          '" in the arrangement played; ignored'
      );
      return () => {};
    }
    // Also for the clip selected already: a later choice than one that waits.
    this._selectionChoices++;
    // The clip selected already, unless `setTracks` put it on another track.
    if (
      clipId === this._selectedClipId &&
      (trackId === null || trackId === this._selectedTrackId)
    ) {
      return () => {};
    }
    const isOtherTrack = trackId !== null && trackId !== this._selectedTrackId;
    if (isOtherTrack) this._setSelectedTrackId(trackId);
    this._writeSelectedClip(clipId);
    return () => {
      if (clipId === null || trackId === null) return;
      const init = { bubbles: true, composed: true };
      if (isOtherTrack) {
        const detail: DawTrackSelectDetail = { trackId };
        this.dispatchEvent(new CustomEvent('daw-track-select', { ...init, detail }));
      }
      // A listener may have chosen another.
      if (this._selectedClipId !== clipId) return;
      const detail: DawClipSelectDetail = { trackId, clipId };
      this.dispatchEvent(new CustomEvent('daw-clip-select', { ...init, detail }));
    };
  }
  get selection(): { start: number; end: number } | null {
    if (this._selectionStartTime === 0 && this._selectionEndTime === 0) return null;
    return { start: this._selectionStartTime, end: this._selectionEndTime };
  }
  /**
   * Set the selection, in seconds. The two times are put in order and held at
   * 0 or later; the call is ignored with a warning unless both are finite
   * numbers. The cursor moves to the
   * selection's start, and a play that is running, or still starting, starts
   * again there: a range plays to its end (open-ended while looping), and two
   * equal times go on with no end. Any end the play had is gone. While nothing
   * plays, nothing starts. A selection drag on the timeline does the same at
   * its release. During a take it does nothing: the playhead cannot be moved
   * (#1294). As the React editor's `setSelection` (#1270).
   */
  setSelection(start: number, end: number) {
    const stored = storedSelection(start, end);
    if (stored === null) {
      console.warn(
        '[dawcore] setSelection: ignoring a start or an end that is not a finite number: ' +
          shownValue(start) +
          ', ' +
          shownValue(end)
      );
      return;
    }
    // The cursor goes to a new selection, so there is none during a take.
    if (this._playheadHeld) return;
    this._selectionBeforeDrag = null;
    this._selectionStartTime = stored.start;
    this._selectionEndTime = stored.end;
    this._engine?.setSelection(stored.start, stored.end);
    this._dragCursor = null;
    this._playback.send({ type: 'select', ...stored });
    this.requestUpdate();
    // A listener of the events of a refused play may have selected again: that
    // selection has sent its event, and this one is no longer the editor's.
    if (this._selectionStartTime !== stored.start || this._selectionEndTime !== stored.end) return;
    this.dispatchEvent(
      new CustomEvent<DawSelectionDetail>('daw-selection', {
        bubbles: true,
        composed: true,
        detail: { start: stored.start, end: stored.end },
      })
    );
  }
  // --- Lifecycle ---
  connectedCallback() {
    // An editor inside another one is refused (#1226): the other editor's
    // child observer and events would take its children too. It draws its
    // empty shell (maintainer) and acts as an editor out of the page until a
    // connect outside any editor. Decided before Lit's connect, which starts
    // the controllers.
    this._refused = enclosingEditorOf(this) !== null;
    if (this._refused && !this._pageControllersOff) {
      for (const controller of this._pageControllers()) this.removeController(controller);
      this._pageControllersOff = true;
    }
    super.connectedCallback();
    if (this._refused) {
      console.warn(
        '[dawcore] daw-editor: a <daw-editor> inside another <daw-editor> is ignored: ' +
          'it loads and plays nothing there; place it outside the other editor.'
      );
      // Its rows go at the render asked for here: the disconnect of a move in
      // asks for none. Its controls draw unavailable at the notice that
      // disconnect sent them.
      this.requestUpdate();
      return;
    }
    if (this._pageControllersOff) {
      // Added to a connected element, each one connects now.
      for (const controller of this._pageControllers()) this.addController(controller);
      this._pageControllersOff = false;
    }
    if (this._connection.signal.aborted) this._connection = new AbortController();
    this._replayPresetArrangement();
    // Follow the arrangement played again (a disconnect let it go, #848),
    // and show what changed meanwhile (an Undo made while out of the page).
    this._follow(this._arrangement);
    this._refreshLinkStates();
    this._drawTracks();
    // A detached Undo can bring back a loading clip. Let _drawTracks recut
    // its retained file before retrying any fetch the disconnect interrupted.
    this._requestMissingPreviews();
    // A control that reads the connection (the grip) redraws (#484).
    this._notifyTrackControls();
    // A child appended while out of the page is assigned at this render (#484).
    this.requestUpdate();
    // Every listener of this connection goes with its signal (D8).
    const { signal } = this._connection;
    // Capture on window: runs before <daw-keyboard-shortcuts>' document listener.
    window.addEventListener('keydown', this._onDragEscape, { capture: true, signal });
    this.addEventListener('daw-track-connected', this._onTrackConnected as EventListener, {
      signal,
    });
    this.addEventListener('daw-track-update', this._onTrackUpdate as EventListener, { signal });
    this.addEventListener('daw-clip-connected', this._onClipConnected as EventListener, {
      signal,
    });
    this.addEventListener(
      'daw-annotation-track-connected',
      this._onAnnotationTrackConnected as EventListener,
      { signal }
    );
    this.addEventListener('daw-annotation-select', this._onAnnotationSelect as EventListener, {
      signal,
    });
    // Detect track + clip removal via MutationObserver (detached elements can't
    // bubble events). A node present in BOTH removedNodes and addedNodes within
    // one batch, and still inside the editor when the batch is handled, is a
    // MOVE (insertBefore fires remove+insert) — treated as a reorder, never a
    // teardown (#612). One moved and then removed or moved out is a removal (#991).
    // Out of the page only a move is taken from the records (#992): the sweeps
    // below do the rest at the next connect.
    const missed = this._childObserver?.takeRecords() ?? [];
    this._childObserver ??= new MutationObserver((mutations) => {
      if (!this._inPage) {
        this._placeTracksMovedAway(mutations);
        return;
      }
      // A child added or removed: the slot assignment is redone (#484), and
      // a <daw-track> on its way holds the first ready back (#1203).
      if (mutations.some((m) => m.target === this)) this.requestUpdate();
      this._syncWaitingHold();
      if (mutations.some((m) => m.addedNodes.length > 0)) this._warnFormerClipTag();
      const removedTracks = new Map<string, DawTrackElement>();
      const removedClips = new Set<ClipElement>();
      // The clips that left inside a removed <daw-track>, by its id.
      const clipsOfRemoved = new Map<string, ClipElement[]>();
      const addedTrackIds = new Set<string>();
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.tagName === 'DAW-TRACK') {
            addedTrackIds.add((node as DawTrackElement).trackId);
          }
          node.querySelectorAll?.('daw-track').forEach((t) => {
            addedTrackIds.add((t as DawTrackElement).trackId);
          });
        }
        for (const node of mutation.removedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.tagName === 'DAW-TRACK') {
            removedTracks.set((node as DawTrackElement).trackId, node as DawTrackElement);
          } else if (isClipElement(node)) {
            removedClips.add(node);
          }
          node.querySelectorAll?.('daw-track').forEach((t) => {
            removedTracks.set((t as DawTrackElement).trackId, t as DawTrackElement);
          });
          clipElementsIn(node).forEach((c) => removedClips.add(c));
          for (const t of node.tagName === 'DAW-TRACK'
            ? [node]
            : [...(node.querySelectorAll?.('daw-track') ?? [])]) {
            clipsOfRemoved.set((t as DawTrackElement).trackId, clipElementsIn(t));
          }
        }
      }
      const movedTrackIds = new Set<string>();
      for (const [trackId, trackEl] of removedTracks) {
        // Added and removed in one batch is a move only if the element is
        // still in the editor: one moved and then removed has left (#991).
        if (addedTrackIds.has(trackId) && this._ownsChild(trackEl)) {
          movedTrackIds.add(trackId); // move, not removal
          // A removeTrack() mark the page undid by putting it back: read and gone.
          this._editRemovals.delete(trackEl);
          continue;
        }
        this._removeLeftTrack(trackId, trackEl, clipsOfRemoved.get(trackId) ?? [], removedClips);
      }
      // A <daw-track> no record names: taken out of a removed wrapper before
      // this callback, which looks inside the wrapper only now (#991). After
      // a batch every registered element is inside the editor, and in no
      // nested editor (#1226).
      for (const [trackId, trackEl] of [...this._trackElements]) {
        if (this._ownsChild(trackEl)) continue;
        const clips = clipElementsIn(trackEl);
        this._removeLeftTrack(trackId, trackEl, clips, removedClips);
      }
      for (const clip of removedClips) {
        // A clip that moved with its track, or into another track of this
        // editor (its connected event moves it, #848), is still here. One
        // moved out of the editor goes.
        if (this._ownsChild(clip)) {
          // Put back or moved: a removeClip() mark on it is read and gone.
          this._takeClipEditRemoval(clip);
          continue;
        }
        this._onClipRemovedFromDom(clip, this._takeClipEditRemoval(clip));
      }
      if (movedTrackIds.size > 0) this._placeMovedTracks(movedTrackIds);
    });
    this._childObserver.observe(this, { childList: true, subtree: true });
    // A <daw-track> the page removed while the editor was detached (the
    // observer takes only moves then): its track goes now, as the observer
    // would have done (#917; `_trackElements` is kept across a disconnect).
    // Present anywhere in the editor: an element may sit in another track's
    // element than the one holding its clip (an Undo of a move, #848).
    const present = this._presentClipIds();
    for (const [trackId, el] of [...this._trackElements]) {
      // An editor.removeTrack() the observer had not handled at the disconnect
      // is still the user's edit.
      if (!this._ownsChild(el)) {
        this._removeTrackOfPage(trackId, this._editRemovals.delete(el), present);
      }
    }
    // ... and a clip element the page removed meanwhile: its clip goes (#848).
    for (const [trackId] of this._trackElements) {
      for (const clipId of this._extras.get(trackId)?.peaksSrc.keys() ?? []) {
        if (present.has(clipId)) continue;
        // A clip that no element declared (the <daw-track src> shorthand's) was
        // not removed by the page: it has no element to remove (#990).
        if (!this._elementClipIds.has(clipId)) continue;
        // The track that holds the clip, which may be another one than the
        // element's (an Undo of a move, #848): the removal takes it from there.
        const holder = this._ownArrangement
          .getTracks()
          .find((t) => t.clips.some((c) => c.id === clipId));
        if (holder) {
          // The page's removal: not an undo step (#994); an editor.removeClip()
          // the observer had not handled at the disconnect is the user's edit.
          const asEdit = this._editRemovedClipIds.delete(clipId);
          this._removeClipFromTrack(holder.id, clipId, {
            arrangement: this._ownArrangement,
            undoable: asEdit ? undefined : false,
          });
          this._releaseElementClipId(clipId);
        } else {
          this._dropUnheldClip(trackId, clipId);
          this._releaseElementClipId(clipId);
        }
      }
    }
    // ... and one it moved, in this task just before the editor left its place
    // or since: a disconnect and a connect in one task come before the
    // observer's callback (#992).
    this._placeTracksMovedAway(missed);
    // The children already here, once those the page removed are gone (#981).
    this._registerPresentChildren();
    // The controls were told of this connect above, before the clear.
    if (this._clearSelectionLostUnheard()) this._notifyTrackControls();
    if (this._externalAdapter && !this._engine) this._buildEngineReporting();
  }
  /**
   * An `arrangement` set while the editor was not defined yet is an own
   * property that hides the accessor: it goes through the setter here, at
   * the upgrade's connect (#981). A value the setter refuses is reported as
   * the browser reports an exception thrown during an upgrade, and the
   * editor plays its own arrangement (maintainer's choice, #989): a throw
   * here would stop the connect, and one in Lit's first update (where Lit
   * replays its own properties) would stop every update after it.
   */
  private _replayPresetArrangement(): void {
    if (!Object.prototype.hasOwnProperty.call(this, 'arrangement')) return;
    const value = (this as Record<string, unknown>)['arrangement'];
    delete (this as Record<string, unknown>)['arrangement'];
    try {
      this.arrangement = value as Arrangement | null;
    } catch (error) {
      if (typeof reportError === 'function') reportError(error);
      else console.error(error);
    }
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    this._focusAfterRemoval.editorLeft(this);
    // Refused, it heard nothing either: what was noted before that stands.
    const wasHeard = !this._refused;
    // Out of the page it draws its tracks again, as a detached editor (#1226).
    if (this._refused) {
      this._refused = false;
      this.requestUpdate();
    }
    // A removed editor does not follow its arrangement: a handed-in one would
    // keep it alive and run its listeners (review of #919).
    this._unfollow();
    this._unfollow = () => {};
    if (wasHeard) this._noteSelectionListed();
    // No hold on the arrangement outlives the connection (#1203): it may be
    // played by another editor meanwhile; a reconnect takes it again.
    this._releaseWaitingHold();
    // The listeners of this connection go, and its waits end: a track's
    // load wait resolves (the track is kept and loads after a reparent).
    this._connection.abort(abortError('<daw-editor> was disconnected'));
    this._effectsManager?.disposeAll();
    this._effectsManager = null;
    this._clips.cancel();
    // Before the engine is disposed: every pointer interaction ends here. A
    // revert that throws does not stop the rest of the teardown (#1224).
    try {
      this._cancelDrags(true);
    } catch (err) {
      console.warn('[dawcore] Error cancelling a drag at disconnect: ' + String(err));
    }
    // No audio loads while detached (the decode context goes with the
    // engine). A dropped file whose track has entered is kept and counts as
    // loaded (the connection's abort above ended its wait): it loads after a
    // reparent, like the page's tracks (maintainer, #917). One not entered
    // yet is not added.
    for (const trackId of this._entryQueue) {
      const pending = this._pending.get(trackId);
      if (!pending || 'element' in pending || !this._entryWaiters.has(trackId)) continue;
      const nextPending = new Map(this._pending);
      nextPending.delete(trackId);
      this._pending = nextPending;
      this._entryQueue = this._entryQueue.filter((id) => id !== trackId);
      this._entryGroups.delete(trackId);
      this._settleEntry(
        trackId,
        new Error('<daw-editor> was disconnected before the track entered')
      );
    }
    this._notifyTrackControls();
    // `_trackElements` is kept (#917): the build on a fresh adapter can run
    // before the children's deferred reconnect, and its descriptor reconcile
    // must still see which tracks have an element.
    this._forgetPeaksFetches();
    // The worker goes; the pipeline makes a new one on its next use, and the
    // peaks it was making are made again at the next sync.
    this._peakPipeline.terminate();
    cancelPeaksInProgress(this);
    this._spectrogramController?.dispose();
    this._spectrogramController = null;
    // Nothing is registered now: the connect's draw registers every part again.
    this._spectrogramParts = new Map();
    this._lastSpectrogramViewport = null;
    const hadEngine = this._engine !== null;
    try {
      this._disposeEngine();
    } catch (err) {
      console.warn('[dawcore] Error disposing engine: ' + String(err));
    }
    // engine.dispose() disposed the CONSUMER's adapter, also when one of its
    // steps threw: it attempts every step and throws afterwards. Some adapters
    // (NativePlayoutAdapter) leave the AudioContext open, so building on it
    // again would decode into a dead transport graph: waveforms, no audio.
    // The editor lets go of it; a fresh editor.adapter builds a new engine
    // on the kept arrangement (#848).
    if (hadEngine) {
      this._externalAdapter = null;
    }
    // The arrangement stays, as a moved <input> keeps its value (#848), and
    // so do the descriptors and the peak caches that draw it: the editor
    // shows its tracks while detached, and a fresh adapter plays them. The
    // children's reconnect finds their descriptors and enters nothing again.
  }
  willUpdate(changedProperties: Map<string, unknown>) {
    this._isSettingPresets = false;
    // Before the clips are drawn at another tempo or zoom: its cancel puts back what was drawn.
    // And a press or a drag of a clip does not outlive `interactiveClips`.
    if (!this.interactiveClips || this._clipPointer.isOutdated) this._pointer.cancelClipDrag();
    // The same for a held key, and for a held edge of an annotation.
    this._clips.cancelOutdated();
    if (this._annotationDrag.isOutdated) this._annotationDrag.cancel();
    for (const [name, fallback] of SPOKEN_LABELS) {
      const given: unknown = this[name];
      if (!changedProperties.has(name) || given == null || typeof given === 'string') continue;
      try {
        if (process.env.NODE_ENV !== 'production') {
          warnOnce(
            this,
            `[dawcore] <daw-editor> ${name} must be a string: ${shownValue(given)} ` +
              `is replaced by ${fallback}.`
          );
        }
      } catch {
        // No `process` (no bundler): a production page.
      }
    }
    if (changedProperties.has('eagerResume')) {
      this._audioResume.target = this.eagerResume;
    }
    // Restart playhead animation when zoom or beats params change during playback
    if (
      (changedProperties.has('samplesPerPixel') ||
        changedProperties.has('ticksPerPixel') ||
        changedProperties.has('bpm') ||
        changedProperties.has('secondsToTicks')) &&
      this._playback.getSnapshot().kind === 'playing'
    ) {
      this._startPlayhead();
    }
    // Re-extract peaks at new zoom level from cached WaveformData (near-instant).
    // Given peaks serve the zooms they reach, the worker's finer ones with
    // `regeneratePeaks`.
    // In beats mode the adapter's ppqn also sets the scale and the clip widths.
    // `mono` changes the derived peak data too (per-channel vs merged) —
    // without it here, toggling mono keeps the stale channel layout until
    // the next zoom change, then snaps mid-session.
    const rate = this.sampleRate;
    const rateKnown = this._externalAdapter !== null;
    const rateChanged = this._peaksRate !== rate || (rateKnown && !this._peaksRateKnown);
    const regenerateChanged = changedProperties.has('regeneratePeaks');
    this._peaksRate = rate;
    this._peaksRateKnown = rateKnown;
    const peaksInputChanged =
      rateChanged ||
      (this.scaleMode === 'beats' && changedProperties.has('ppqn')) ||
      changedProperties.has('samplesPerPixel') ||
      changedProperties.has('ticksPerPixel') ||
      changedProperties.has('bpm') ||
      changedProperties.has('scaleMode') ||
      changedProperties.has('secondsToTicks') ||
      changedProperties.has('_songTempos') ||
      changedProperties.has('mono') ||
      regenerateChanged;
    if (peaksInputChanged) this._peaksFiles.recut();
    if (peaksInputChanged && this._clipSources.size > 0) {
      const re = this._peakPipeline.reextractPeaks(
        this._clipSources,
        this._renderSpp,
        this.mono,
        this._clipOffsets
      );
      if (re.size > 0) {
        const next = new Map(this._peaksData);
        for (const [id, pd] of re) next.set(id, pd);
        this._peaksData = next;
      }
    }
    // Also when peaks arrive: the view may have zoomed in since they were asked for.
    if (peaksInputChanged || changedProperties.has('_peaksData')) {
      const wanting = [...this._clipSources.values()].some((source) =>
        this._peakPipeline.needsGeneration(source, this._renderSpp)
      );
      if (wanting) syncPeaksForChangedClips(this, this._loadedAudioTracks());
    }
  }

  /**
   * Cache of the last ViewportState forwarded to the spectrogram controller.
   * Lit's `updated()` fires on every reactive state change (the play state,
   * `_selectedTrackId`, etc.) — most of which don't affect the spectrogram
   * viewport. Skip the cross-controller call when nothing changed.
   *
   * The orchestrator dedupes identical viewports too, so removing this cache
   * wouldn't change observable behavior — but it would push a fresh
   * `setViewport` call (with object allocation) into every Lit reactive
   * update for properties unrelated to the viewport.
   */
  private _lastSpectrogramViewport: {
    vs: number;
    ve: number;
    spp: number;
    sr: number;
  } | null = null;

  /**
   * @internal True while the editor puts the focus back on a control whose row
   * the redraw moved, or on another track's when its track is gone. That
   * `focusin` is no use of the control, so neither the row nor the strip
   * selects on it.
   */
  _returningFocus = false;
  private readonly _focusAfterRemoval = new FocusAfterTrackRemoval();

  private _returnFocus = (move: () => void): void => {
    this._returningFocus = true;
    try {
      move();
    } finally {
      this._returningFocus = false;
    }
  };

  protected update(changed: Map<string, unknown>): void {
    const returnFocus = this.shadowRoot ? holdControlsFocus(this.shadowRoot) : null;
    const focusClip = this._clips.beforeDraw();
    super.update(changed);
    if (returnFocus) this._returnFocus(returnFocus);
    focusClip?.();
    this._clips.drawn();
  }

  protected updated(_changed: Map<string, unknown>): void {
    // First: the spectrogram code below returns early (#484).
    this._assignSlots();
    // Keep selectors truthful so the controller can distinguish "intentionally
    // not rendered" from "selector broken" (it warns on the latter when scrolled).
    this._scrollSync.xTargetSelector = this._showRuler ? '.ruler-content' : '';
    this._scrollSync.yTargetSelector = '.controls-column';
    this._scrollSync.wheelForwardSelector = [
      '.controls-viewport',
      this._showRuler ? '.ruler-viewport' : '',
    ]
      .filter(Boolean)
      .join(', ');
    // Re-applies transforms clobbered by the .ruler-content style binding —
    // Lit rewrites the style attribute (width) on _totalWidth changes, wiping
    // the imperatively-set transform. Must run before paint on every update.
    this._scrollSync.sync();
    // After the sync: the browser scrolls to the control that gets the focus.
    if (this.shadowRoot) this._focusAfterRemoval.drawn(this.shadowRoot, this._returnFocus);
    // Forward viewport + zoom into the spectrogram controller on every update
    // so scroll, resize, and zoom all trigger orchestrator.setViewport.
    if (this._spectrogramController) {
      const vs = this._viewport.visibleStart;
      const ve = this._viewport.visibleEnd;
      const spp = this._exactSpp;
      const sr = this.sampleRate;
      if (this._viewport.attached) {
        const prev = this._lastSpectrogramViewport;
        if (prev && prev.vs === vs && prev.ve === ve && prev.spp === spp && prev.sr === sr) return;
        this._lastSpectrogramViewport = { vs, ve, spp, sr };
        const span = ve - vs;
        const bufferPad = span * 0.25;
        this._spectrogramController.setViewport({
          visibleStartPx: vs,
          visibleEndPx: ve,
          bufferStartPx: Math.max(0, vs - bufferPad),
          bufferEndPx: ve + bufferPad,
          samplesPerPixel: spp,
          sampleRate: sr,
        });
      }
    }
  }
  /**
   * The manual slot assignment (#484), from the rows just drawn and the
   * children: derived after every render, never stored.
   */
  private _assignSlots(): void {
    const root = this.shadowRoot;
    const trailing = root?.querySelector<HTMLSlotElement>('slot.trailing');
    const hiddenSlot = root?.querySelector<HTMLSlotElement>('slot.hidden-tracks');
    if (!root || !trailing || !hiddenSlot) return;
    const rows: Array<readonly [HTMLSlotElement, Element]> = [];
    for (const slot of root.querySelectorAll<HTMLSlotElement>(
      '.controls-row > slot[data-track-id]'
    )) {
      const trackEl = this._trackElements.get(slot.dataset.trackId ?? '');
      if (trackEl) rows.push([slot, trackEl]);
    }
    const inRows = new Set<Element>(rows.map(([, trackEl]) => trackEl));
    // A <daw-track> with controls content and no custom row goes to the
    // hidden slot: not drawn, as for a track that is waiting, detached or
    // handed in (#484).
    const hidden = new Set<Node>(
      [...this.children].filter(
        (child) =>
          child.localName === 'daw-track' && !inRows.has(child) && hasControlsContent(child)
      )
    );
    assignEditorSlots(this, trailing, hiddenSlot, rows, hidden);
  }

  // --- Annotation Events ---
  private _onAnnotationTrackConnected = (e: CustomEvent<{ element: HTMLElement }>) => {
    // A nested editor's own: that editor is refused, and warned (#1226).
    if (this._inNestedEditor(e.detail.element)) return;
    // As for a <daw-track>: only the editor's light DOM declares (#978). One in
    // a shadow root, or slotted in, could not reach the editor afterwards, and
    // its removal would not be seen.
    if (!this.contains(e.detail.element)) {
      console.warn(
        '[dawcore] daw-editor: a <daw-annotation-track> outside the light DOM of <daw-editor> ' +
          '(in a shadow root, or slotted into it) is ignored; make it a descendant of the editor itself.'
      );
      return;
    }
    this._annotations.handleTrackConnected(e.detail.element as DawAnnotationTrackElement);
  };
  private _onAnnotationSelect = (e: CustomEvent<{ annotation: { start: number } | null }>) => {
    // A nested editor's track: not this editor's lane (#1226).
    if (e.target instanceof Element && this._inNestedEditor(e.target)) return;
    const annotation = e.detail.annotation;
    if (!annotation) return;
    const scrollArea = this.shadowRoot?.querySelector('.scroll-area') as HTMLElement | null;
    if (!scrollArea) return;
    const px = Math.floor((annotation.start * this.effectiveSampleRate) / this._renderSpp);
    scrollArea.scrollLeft = Math.max(0, px - scrollArea.clientWidth / 2);
  };

  // --- Track Events ---
  private _onTrackConnected = (e: CustomEvent) => {
    const trackId = e.detail?.trackId;
    const trackEl = e.detail?.element;
    if (!trackId || !(trackEl instanceof HTMLElement)) {
      console.warn('[dawcore] Invalid daw-track-connected event detail: ' + String(e.detail));
      return;
    }
    // A nested editor's own: that editor is refused, and warned (#1226).
    if (this._inNestedEditor(trackEl)) return;
    // A <daw-track> declares a track only in the editor's light DOM. One in a
    // shadow root inside it, or slotted into it, reaches the editor through
    // its composed event, but the child observer and contains() do not see
    // it: refused (#991).
    if (!this.contains(trackEl)) {
      console.warn(
        '[dawcore] daw-editor: a <daw-track> outside the light DOM of <daw-editor> ' +
          '(in a shadow root, or slotted into it) is ignored; make it a descendant of the editor itself.'
      );
      return;
    }
    this._registerTrackElement(trackId, trackEl as DawTrackElement);
  };
  /**
   * The data children already inside the editor when it connects (#981).
   * An editor defined after its children connected missed their connected
   * events, sent while it was a plain element; a reparented editor finds its
   * own children again (their events, still to come, find them registered).
   * The children read here are the upgraded ones: one whose own definition
   * has not loaded yet announces itself when it upgrades.
   */
  private _registerPresentChildren(): void {
    this._warnFormerClipTag();
    for (const el of this._ownChildren('daw-track')) {
      const trackId = (el as Partial<DawTrackElement>).trackId;
      if (typeof trackId === 'string') this._registerTrackElement(trackId, el as DawTrackElement);
    }
    const annotationTrack = customElements.get('daw-annotation-track');
    if (!annotationTrack) return;
    for (const el of this._ownChildren('daw-annotation-track')) {
      if (el instanceof annotationTrack)
        this._annotations.handleTrackConnected(el as DawAnnotationTrackElement);
    }
  }
  /**
   * A `<daw-clip>` left in the page: the tag until it became two (#1126). It is
   * a plain element, so nothing else would say why its clip is missing. For one
   * stable release after that, in every build.
   */
  private _warnFormerClipTag(): void {
    if (this._ownChildren('daw-clip').length === 0) return;
    warnOnce(
      this,
      '[dawcore] <daw-clip> is not an element any more, and its clip is not in the editor: ' +
        'use <daw-audio-clip>, or <daw-midi-clip> in a <daw-track kind="midi">.'
    );
  }
  /**
   * Whether the editor has a page track of this id: waiting, in the own
   * arrangement, or let go of by it (it entered that one and was not removed).
   * Settings kept under the id alone do not make one: they may be those of a
   * track of an arrangement handed in.
   */
  private _hasPageTrack(trackId: TrackId): boolean {
    if (this._pending.has(trackId) || this._ownHolds(trackId)) return true;
    return this._enteredInto.get(this._ownArrangement)?.has(trackId) ?? false;
  }
  private _ownHolds(trackId: TrackId): boolean {
    return this._ownArrangement.getTracks().some((t) => t.id === trackId);
  }
  /** A `<daw-track>` is here: from its connected event or found on connect. */
  private _registerTrackElement(trackId: TrackId, trackEl: DawTrackElement): void {
    // A DOM MOVE sends daw-track-connected again for the SAME trackId: an
    // insertBefore runs disconnectedCallback+connectedCallback, a
    // moveBefore() runs connectedMoveCallback, and both announce (#848). If the track is
    // already registered (loading or fully loaded), this is a reconnect from
    // a move, not a first-time registration: refresh the element mapping and
    // bail out WITHOUT re-reading the descriptor or entering it again. The
    // same holds when the EDITOR itself was reparented: the disconnect keeps
    // the arrangement and the descriptors (#848), so the children's
    // reconnect enters nothing again, also a track an Undo took out.
    if (this._hasPageTrack(trackId)) {
      this._recordPageTrack(trackId, trackEl);
      this._trackElements.set(trackId, trackEl);
      this._notifyTrackControls();
      // The row reads the element (#484): an element inserted again for a
      // track the arrangement holds (after an Undo) can make its row custom,
      // and the child observer's render ran before this event.
      this.requestUpdate();
      return;
    }
    // Its declaration is read when it enters (#848 PR 3).
    this._pending = new Map(this._pending).set(trackId, {
      element: trackEl,
      extraClips: [],
    });
    this._trackElements.set(trackId, trackEl);
    // It enters the arrangement at the next flush, in DOM position (#848).
    this._queueEntry(trackId);
    // A control linked to it draws it from now on (waiting, or entered).
    this._notifyTrackControls();
  }
  /**
   * The element of a page track is here. One that was removed and that an Undo
   * brought back is the page's again: the editor let go of its record with the
   * removal, and it gets the default settings.
   */
  private _recordPageTrack(trackId: TrackId, trackEl: DawTrackElement): void {
    this._noteEntered(trackId, this._ownArrangement);
    if (this._extras.has(trackId)) return;
    const extras = this._defaultExtras(trackId, this._ownArrangement);
    if (!extras) return;
    this._extras = new Map(this._extras).set(trackId, extras);
    // Its clips' elements that announced themselves before it. On a reconnect
    // they do so after it, and a new one enters then (`_onClipConnected`).
    for (const el of clipElementsIn(trackEl)) {
      if (this._elementClipIds.has(el.clipId)) {
        this._takeClip(trackId, el.clipId, peaksSrcOf(el));
      }
    }
  }
  /**
   * A `<daw-track>` that left the editor: its track goes, with the clips its
   * children declared (`clips`, those still out of the page are taken out of
   * `removedClips`, which the observer handles next).
   */
  private _removeLeftTrack(
    trackId: TrackId,
    trackEl: DawTrackElement,
    clips: readonly ClipElement[],
    removedClips: Set<ClipElement>
  ): void {
    if (this._keepTrackOfTake(trackId)) {
      this._editRemovals.delete(trackEl);
      // Its children left with it, not on their own: their clips stay too.
      for (const clip of clips) if (!clip.isConnected) removedClips.delete(clip);
      return;
    }
    // The track and what its children declared go together: a child
    // may be the element of another track's clip (after an Undo of a
    // move), which goes with it (the maintainer's choice, #848).
    const children = clips.filter((c) => !c.isConnected);
    // Only the arrangement that holds the track (a page track's children
    // declare clips of the same one): an app's open transaction on
    // another is left alone (review of #919).
    // The page's removal is not an undo step (#994); one the editor's
    // removeTrack() made is.
    const asEdit = this._editRemovals.delete(trackEl);
    this._inOneStep([this._ownArrangement], () => {
      // Not one put in and taken out before it was registered.
      if (this._hasPageTrack(trackId)) {
        this._onTrackRemoved(trackId, asEdit, this._ownArrangement);
      }
      for (const clip of children) {
        removedClips.delete(clip);
        this._onClipRemovedFromDom(clip, asEdit);
      }
    });
  }

  /**
   * A `<daw-track>` that left while the editor was out of the page (its
   * observer takes only moves then): it ends where the same removal in the
   * page ends (`_removeLeftTrack`, #1314). The clips its record of the take
   * names that a clip element declared, and whose element is not in the editor
   * (`present`), went with it: they are taken out wherever the own arrangement
   * holds them (an Undo of a move, or the app's updateTrack, may have put one
   * in another track), in the same step.
   */
  private _removeTrackOfPage(
    trackId: TrackId,
    asEdit: boolean,
    present: ReadonlySet<string>
  ): void {
    if (this._keepTrackOfTake(trackId)) return;
    const declared = [...(this._extras.get(trackId)?.peaksSrc.keys() ?? [])].filter(
      (id) => this._elementClipIds.has(id) && !present.has(id)
    );
    this._inOneStep([this._ownArrangement], () => {
      this._onTrackRemoved(trackId, asEdit, this._ownArrangement);
      for (const clipId of declared) {
        // One the editor's removeClip() removed before is the user's edit too.
        const clipAsEdit = this._editRemovedClipIds.delete(clipId) || asEdit;
        // Its audio and peaks go first: an editor out of the page follows
        // nothing, so they are still here for a clip the app took out of
        // every track, which the removal below, with the record of the take
        // gone with the track, would report as a mismatch. A clip a track
        // holds loses them in the removal anyway.
        this._purgeClipCaches(clipId);
        this._removeClipOfElement(clipId, clipAsEdit);
        this._releaseElementClipId(clipId);
      }
    });
  }
  /**
   * The page took the `<daw-track>` of a take out, which nothing can refuse:
   * the track stays, with its clips and without the element, and the take is
   * saved on it (maintainer, 2026-12-24). True when it does. The same element
   * put back is the track's again (`_registerTrackElement`).
   */
  private _keepTrackOfTake(trackId: TrackId): boolean {
    const refusal = trackRemovalRefusal(this._ownArrangement, trackId);
    if (!refusal) return false;
    this._trackElements.delete(trackId);
    console.warn(
      '[dawcore] A <daw-track> was taken out of <daw-editor> during a take on its track: ' +
        'the track stays, without the element. ' +
        refusal.message
    );
    this.dispatchEvent(
      new CustomEvent<DawErrorDetail>('daw-error', {
        bubbles: true,
        composed: true,
        detail: { operation: 'remove-track', error: refusal },
      })
    );
    return true;
  }
  /** The ids of the clip elements in the editor. */
  private _presentClipIds(): Set<ClipId> {
    return new Set(
      this._ownChildren<ClipElement>(CLIP_ELEMENT_SELECTOR).map((c) => c.clipId as string)
    );
  }
  /**
   * A track leaves `holder`: the own arrangement for a `<daw-track>` that went,
   * also while a handed-in arrangement is played (P7), or the one played for
   * `removeTrack()` and the strip's remove button (maintainer, #966). An
   * arrangement handed in shares no id with the own one (it is refused,
   * maintainer 2026-12-21). An app can give it one later: the page's track of
   * that id then keeps its element, its declaration and its extras.
   */
  private _onTrackRemoved(trackId: TrackId, asEdit = false, holder = this._arrangement): void {
    // Captured before the cleanup below — gates the outbound event so it only
    // fires for a track that was actually registered.
    const existed =
      this._pending.has(trackId) ||
      this._extras.has(trackId) ||
      holder.getTracks().some((t) => t.id === trackId);
    // Detached (a removal made on the arrangement, a refusal): gone for
    // good, also from the undo and redo states (maintainer's choice, #848).
    const isPageTrack = this._trackElements.has(trackId);
    const detached =
      this._extras.has(trackId) &&
      !this._pending.has(trackId) &&
      !holder.getTracks().some((t) => t.id === trackId);
    const detachedClipIds = detached ? [...(this._extras.get(trackId)?.peaksSrc.keys() ?? [])] : [];
    // An addClip() waiting for a clip of this track would never settle (the
    // clip may not even have connected yet): reject it (#917).
    const arrangementTrack = holder.getTracks().find((t) => t.id === trackId);
    const holds = (a: Arrangement) => a.getTracks().some((t) => t.id === trackId);
    // Not for a track of an arrangement that is not played: the app's of that id
    // may be in the one that is (a waiting track's are rejected by `_settleEntry`).
    const clipIds = arrangementTrack?.clips.map((c) => c.id) ?? [];
    if (holder === this._arrangement) {
      this._rejectAwaitedClips(
        (_, awaitedTrackId) => awaitedTrackId === trackId,
        new Error('the track of the clip was removed before the clip loaded')
      );
      this._announcer.forget(trackId, clipIds);
    }
    this._peaksFiles.forget(clipIds);
    this._effectsManager?.disposeTrackChain(trackId);
    // Clean up per-clip data before removing the track
    if (clipIds.length > 0) {
      const nextPeaks = new Map(this._peaksData);
      for (const id of clipIds) {
        this._clipSources.delete(id);
        this._clipOffsets.delete(id);
        nextPeaks.delete(id);
        this._spectrogramController?.unregisterClipAudio(id);
      }
      this._peaksData = nextPeaks;
    }
    // The app's track of the arrangement played: the editor's own of the same id stays.
    const ownStays = holder === this._handedIn && (isPageTrack || this._ownHolds(trackId));
    if (!ownStays) this._forgetTrack(trackId);
    // Gone from the own arrangement: an element put back is a new arrival, also
    // when an app's track of that id was given settings meanwhile.
    if (holder === this._ownArrangement) {
      this._enteredInto.get(holder)?.delete(trackId);
      this._enteredIds.delete(trackId);
    }
    // The page's removal of its element is not an undo step and takes the
    // track out of every state (#994); the editor's removeTrack() is one step.
    // The engine follows (incremental removal, playback goes on).
    const during = 'track "' + trackId + '" was removed';
    const played = this._arrangement;
    if (arrangementTrack) {
      this._callPastAdapter(holder, during, () =>
        holder.removeTrack(trackId, isPageTrack && !asEdit ? { undoable: false } : undefined)
      );
    } else if (detached) {
      // Out of the undo and redo states only: the adapter does not hear of it.
      holder.removeTrack(trackId, { undoable: false });
      // What the editor keeps for the clips its record of the take names goes,
      // also on an editor out of the page, whose draws wait for a reconnect;
      // except a clip the arrangement the track was in still holds (an Undo
      // of a move put it in another track while its element stayed with this
      // one, or the app moved it with updateTrack): the own one for a page
      // track, else the one it entered (`holder`).
      const held = (id: string) => holder.getTracks().some((t) => t.clips.some((c) => c.id === id));
      const unheld = detachedClipIds.filter((id) => !held(id));
      for (const id of unheld) this._purgeClipCaches(id);
      this._peaksFiles.forget(unheld);
      // Its record of the take went with its extras: a clip no arrangement
      // holds, and no other track's record names, is no longer one a page
      // element declares. A held one stays one: a reconnect takes it out
      // with its element (#848, #990).
      for (const id of unheld) this._releaseElementClipId(id);
    }
    // A waiting track's removal is reported by no delivery (nor one on a
    // detached editor, which follows nothing): the selection goes with it,
    // and the controls linked to it are told. An id `setTracks` dropped stays
    // when another track is removed.
    if (trackId === this._selectedTrackId) this._clearSelectionIfUnlisted();
    this._notifyTrackControls();
    this._recomputeDuration();
    this._disposeSpectrogramControllerIfEmpty();
    // A listener of the removal (of its `daw-error`, say) may have brought the
    // track back with an Undo, or swapped out the arrangement it was taken
    // from: nothing is announced then. A page removal while an app's
    // arrangement is played took the own one's track, whatever is played now.
    const swapped = played !== this._arrangement;
    if (holds(holder) || (swapped && holder === played)) return;
    // `existed` gate: the MutationObserver fires this for never-registered
    // <daw-track> churn too (element added+removed before its deferred
    // connect) — that must not rewind the user's cursor on an empty timeline.
    // Stopped, the editor rewinds to 0 when the last track goes away, and the
    // engine follows (engine.removeTrack never touches time), or the next
    // play() would resume from the stale position while the display shows 0.
    // Playing, nothing happens: the timeline has no end, so an empty one
    // plays on until stop() or pause() (#851), as the React editor does.
    // During a take nothing moves the cursor (#1294).
    const { kind } = this._playback.getSnapshot();
    const rests = (kind === 'stopped' || kind === 'paused') && !this._playheadHeld;
    if (existed && !swapped && rests && this._arrangement.getTracks().length === 0) {
      this._dragCursor = null;
      this._playback.send({ type: 'select', start: 0, end: 0 });
    }
    // Outbound notification (symmetric with daw-track-ready) — fired after
    // the removal so handlers reading editor.tracks see it.
    // Only for a track that was registered, and never on a detached editor
    // (a bubbling/composed event from a detached editor can't reach ancestors).
    if (existed && this._inPage) {
      this.dispatchEvent(
        new CustomEvent<DawTrackIdDetail>('daw-track-removed', {
          bubbles: true,
          composed: true,
          detail: { trackId },
        })
      );
    }
  }
  /**
   * What the editor has for a track by its id: its element, its declaration,
   * its extras, its place among the waiting ones.
   */
  private _forgetTrack(trackId: TrackId): void {
    this._entryQueue = this._entryQueue.filter((id) => id !== trackId);
    this._entryGroups.delete(trackId);
    this._settleEntry(trackId, new Error('track "' + trackId + '" was removed before it entered'));
    this._trackElements.delete(trackId);
    const nextPending = new Map(this._pending);
    nextPending.delete(trackId);
    this._pending = nextPending;
    const nextExtras = new Map(this._extras);
    nextExtras.delete(trackId);
    this._extras = nextExtras;
  }
  private _onTrackUpdate = (e: CustomEvent<DawTrackUpdateDetail>) => {
    const trackId = e.detail?.trackId;
    if (!trackId) return;
    const trackEl = (e.target as HTMLElement).closest('daw-track') as DawTrackElement | null;
    if (!trackEl) return;
    // A waiting track's declaration changed: no arrangement delivery says so.
    if (this._pending.has(trackId)) this._notifyTrackControls();
    // A track that has not entered is read when it enters; one an Undo took
    // out keeps what it had (#848). While a handed-in arrangement is played the
    // page's tracks are detached; a track of the same id there is the app's.
    const old = this._extras.get(trackId);
    if (!old || this._handedIn || !this._isEntered(trackId)) return;
    const changed = Array.isArray(e.detail.changed) ? e.detail.changed : [];
    // A `kind` change after entry is refused by the element itself (its
    // live property warns, #848).
    // Only what this update changed: an unrelated change (a volume) must
    // not put back a render mode or a config `updateTrack` gave the track.
    const next: TrackExtras = {
      ...old,
      ...(changed.includes('renderMode') && {
        renderMode: trackDescriptorRenderMode(old.kind, trackEl.renderMode),
      }),
      ...(changed.includes('spectrogramConfig') && {
        spectrogramConfig: trackEl.spectrogramConfig,
      }),
      ...(changed.includes('src') && { src: trackEl.src }),
    };
    this._extras = new Map(this._extras).set(trackId, next);
    // The mix and the name are not handled here: the element's setters ask
    // the editor directly (`_requestTrackChange`, #848, element-links.ts).
    if (old.src !== next.src) this._replaceShorthandClips(trackId, trackEl);
    if (changed.includes('renderMode') && bothOnAudioTrack(trackEl)) warnBothDrawnAsSpectrogram();
    if (next.renderMode !== old.renderMode) this._renderModeChanged(old.renderMode);
    if (next.spectrogramConfig !== old.spectrogramConfig) {
      this._spectrogramController?.setTrackConfig(trackId, next.spectrogramConfig ?? null);
    }
  };
  /** The arrangement that holds a track: the one played, else the own one (a page track while handed in). */
  private _arrangementOf(trackId: TrackId): Arrangement {
    const has = (a: Arrangement) => a.getTracks().some((t) => t.id === trackId);
    return has(this._arrangement) || !has(this._ownArrangement)
      ? this._arrangement
      : this._ownArrangement;
  }
  /**
   * Rename a track in the arrangement (an undo step); the same name changes
   * nothing. A rename the playout adapter threw on stands; the caller
   * reports (#1224).
   */
  private _renameTrack(trackId: TrackId, given: string): void {
    const name = storedTrackName(given);
    const track = this._arrangement.getTracks().find((t) => t.id === trackId);
    if (!track || track.name === name) return;
    this._hearAdapter(this._arrangement, 'track "' + trackId + '" changed', () =>
      this._arrangement.updateTrack(trackId, (current) => ({ ...current, name }))
    );
  }

  /** Set what places a track's clips (an undo step); the same changes nothing. */
  private _setTimebase(trackId: TrackId, given: Timebase | null, caller: string): void {
    const track = this._arrangement.getTracks().find((t) => t.id === trackId);
    if (!track) return;
    const timebase = declaredTimebase(given, caller, trackKind(track));
    if (timebase === undefined || timebase === (track.timebase ?? null)) return;
    this._hearAdapter(this._arrangement, 'track "' + trackId + '" changed', () =>
      this._arrangement.updateTrack(trackId, (current) => ({
        ...current,
        timebase: timebase ?? undefined,
      }))
    );
  }

  /**
   * A track's render mode changed (its `<daw-track>`, or `updateTrack`): a
   * switch into or out of spectrogram mode registers or releases the track's
   * clip audio, by the same comparison as a structural change, and the
   * controller goes when no spectrogram track is left.
   */
  private _renderModeChanged(old: TrackRenderMode): void {
    this._syncSpectrogramAudio(this._loadedAudioTracks());
    if (old === 'spectrogram') this._disposeSpectrogramControllerIfEmpty();
  }
  /** Drop the controller when no spectrogram tracks remain. */
  private _disposeSpectrogramControllerIfEmpty(): void {
    if (!this._spectrogramController) return;
    const stillNeeded = Array.from(this._extras.values()).some(
      (d) => d.renderMode === 'spectrogram'
    );
    if (!stillNeeded) {
      this._spectrogramController.dispose();
      this._spectrogramController = null;
      // A recreated controller diffs new viewports against this cache — a
      // stale entry suppresses the fresh orchestrator's initial setViewport
      // and every canvas stays black until a >=100px scroll or zoom change.
      this._lastSpectrogramViewport = null;
    }
  }

  // --- Clip lifecycle ---
  private _onClipConnected = (e: CustomEvent) => {
    const detail = e.detail as { clipId: ClipId; element: ClipElement };
    const clipEl = detail.element;
    if (!(clipEl instanceof HTMLElement)) return;
    // A nested editor's own (#1226); one moved there from this editor left
    // it, which the child observer sees.
    if (this._inNestedEditor(clipEl)) return;
    const trackEl = clipEl.closest('daw-track') as DawTrackElement | null;
    if (!trackEl) return;
    const trackId = trackEl.trackId;
    // Declared by an element, whichever way it goes in below (a detached
    // track takes it without reading it): a reconnect may remove it (#990).
    this._elementClipIds.add(clipEl.clipId);
    // Moved here from another track of this editor (#848, choice a): the
    // clip moves with it, one undo step.
    if (this._rehomeClip(trackId, clipEl)) return;
    // The children declare the own arrangement (P7), also while a handed-in
    // one is played.
    const holder = this._ownArrangement;
    const entered = holder.getTracks().some((t) => t.id === trackId);
    if (!entered && !this._pending.has(trackId) && this._trackLinkState(trackId) === 'detached') {
      // Added under a detached track (its track removed through the
      // arrangement): it never enters, also after an Undo brings the track
      // back. It is taken, so it shows detached (maintainer's choice, #848).
      this._takeClip(trackId, clipEl.clipId, peaksSrcOf(clipEl));
      console.warn(
        detachedWarning(
          '<daw-track> "' + (trackEl.name || 'Untitled') + '"',
          'a <' + clipEl.localName + '> added to it',
          this._detachedReason()
        )
      );
      this._rejectAwaitedClips(
        (id) => id === clipEl.clipId,
        new Error('addClip: track "' + trackId + '" is detached')
      );
      this._refreshLinkStates();
      return;
    }
    if (!entered) {
      // Neither entered nor waiting to enter: an Undo took the track out
      // between an addClip() and this deferred connect, or the arrangement
      // refused it. Nothing will take the clip, so its addClip() is rejected
      // (#917). A track waiting to enter reads its clip element children when
      // it enters (#848 PR 3), this one included.
      if (!this._entryQueue.includes(trackId)) {
        this._rejectAwaitedClips(
          (id) => id === clipEl.clipId,
          new Error(
            'addClip: track "' +
              trackId +
              '" is not in the editor (an Undo or a removal took it out)'
          )
        );
      }
      return;
    }
    // A clip the editor took already: read when its track entered (this is
    // its own deferred connect), or a reconnect from a DOM move (custom
    // elements fire disconnectedCallback+connectedCallback on insertBefore).
    if (this._extras.get(trackId)?.peaksSrc.has(clipEl.clipId)) return;
    // Also a clip that was not defined yet when its track entered (#981).
    // Not an undo step, like any clip the page appends (#994).
    this._loadAndAppendClip(trackId, this._readClipDescriptor(clipEl), { arrangement: holder });
  };
  /**
   * A clip element now under `trackId` whose clip another track holds: the
   * clip moves to this track (one undo step) when both have entered the same
   * arrangement; a clip of the other kind stays with `daw-clip-error`.
   * Otherwise the old track lets it go and the element goes on as a new
   * arrival. Returns true when nothing more is to be done.
   */
  private _rehomeClip(trackId: TrackId, clipEl: ClipElement): boolean {
    const clipId = clipEl.clipId;
    const takenHere = this._extras.get(trackId)?.peaksSrc.get(clipId);
    // The children declare the own arrangement (P7), also while a handed-in
    // one is played.
    const arrangement = this._ownArrangement;
    // Back in the track that holds its clip (the page moved it back after an
    // Undo of its move, or after another track refused it): what the other
    // tracks took comes here.
    if (
      arrangement.getTracks().some((t) => t.id === trackId && t.clips.some((c) => c.id === clipId))
    ) {
      let peaksSrc = peaksSrcOf(clipEl);
      for (const [id, extras] of this._extras) {
        if (id === trackId || !extras.peaksSrc.has(clipId)) continue;
        peaksSrc = extras.peaksSrc.get(clipId) ?? peaksSrc;
        this._forgetClip(id, clipId);
      }
      if (takenHere === undefined) this._takeClip(trackId, clipId, peaksSrc);
      return true;
    }
    // Declared here already (its own deferred connect, a move inside the
    // track, an Undo that left the element here): not a move.
    if (takenHere !== undefined) return true;
    const fromTrackId = trackHoldingClip(arrangement, clipId, trackId);
    if (!fromTrackId) {
      // Taken by another track of this editor and not held now: that one forgets it.
      for (const [id, extras] of this._extras) {
        if (id !== trackId && extras.peaksSrc.has(clipId)) this._forgetClip(id, clipId);
      }
      return false;
    }
    const entered = arrangement.getTracks().some((t) => t.id === trackId);
    // Into a track waiting to enter: the clip moves when it enters, as it is
    // (the maintainer's choice c, #848; _enterTrack: the move is one step).
    // A track not registered yet waits too: a clip put into a <daw-track>
    // before the track is appended announces itself first, and the track's
    // entry takes it over.
    if (!entered && (this._pending.has(trackId) || !this._trackElements.has(trackId))) return true;
    const toExtras = this._extras.get(trackId) ?? this._defaultExtras(trackId, arrangement);
    if (!entered || !toExtras) {
      // Into a detached track (removed through the arrangement): refused. The clip
      // stays where it is; the element is taken here, shows detached, and is
      // linked to its clip by id once a Redo brings the track back.
      this._takeClip(trackId, clipId, this._takenPeaksSrc(clipId) ?? peaksSrcOf(clipEl));
      console.warn(
        '[dawcore] <' +
          clipEl.localName +
          '> cannot move into <daw-track> "' +
          (this._trackElements.get(trackId)?.name || 'Untitled') +
          '": the track is not in the arrangement. Its clip stays in its track.'
      );
      this.dispatchEvent(
        new CustomEvent<DawClipErrorDetail>('daw-clip-error', {
          bubbles: true,
          composed: true,
          detail: {
            trackId,
            clipId,
            error: new Error('track "' + trackId + '" is not in the arrangement'),
          },
        })
      );
      this._refreshLinkStates();
      return true;
    }
    let error = null as Error | null;
    // No call of the page waits for this move: its adapter errors go out in a microtask.
    this._adapterErrors.during('a <' + clipEl.localName + '> moved to another track', () => {
      error = moveClipToTrack(arrangement, fromTrackId, trackId, clipId, toExtras.kind);
    });
    if (error) {
      // Refused (a clip of the other kind, or one that would overlap: #859):
      // nothing changes, no undo step,
      // and the element stays where the page put it (the editor moves no
      // element, #848). It is taken here too, so a later announcement does
      // not try again, and it stays linked to its clip by id.
      this._takeClip(trackId, clipId, this._extras.get(fromTrackId)?.peaksSrc.get(clipId) ?? '');
      console.warn(
        '[dawcore] <' +
          clipEl.localName +
          '> cannot move to track "' +
          (this._trackElements.get(trackId)?.name || 'Untitled') +
          '" (' +
          String(error) +
          '): its clip stays in its track.'
      );
      this.dispatchEvent(
        new CustomEvent<DawClipErrorDetail>('daw-clip-error', {
          bubbles: true,
          composed: true,
          detail: { trackId, clipId, error },
        })
      );
      return true;
    }
    const peaksSrc = this._takenPeaksSrc(clipId) ?? peaksSrcOf(clipEl);
    // Every other track that took the element forgets it: after an Undo of
    // a move it is still taken where it sat (review of #919, round 2).
    for (const [id, extras] of this._extras) {
      if (id !== trackId && extras.peaksSrc.has(clipId)) this._forgetClip(id, clipId);
    }
    if (!this._extras.has(trackId)) this._extras = new Map(this._extras).set(trackId, toExtras);
    this._takeClip(trackId, clipId, peaksSrc);
    return true;
  }
  /**
   * Whether the editor's `removeClip()` removed this element (read once). By
   * id: a clip element's id is one it generates itself, and the reconnect sweep
   * has only ids (an element mark it could not read outlived it: review of
   * #995, round 3).
   */
  private _takeClipEditRemoval(clipEl: ClipElement): boolean {
    return this._editRemovedClipIds.delete(clipEl.clipId);
  }
  /**
   * A clip element left the page. Its clip goes: for good, with no undo step,
   * when the page removed it (#994); one step when the editor's
   * `removeClip()` / `removeTrack()` did (`asEdit`).
   */
  private _onClipRemovedFromDom(clipEl: ClipElement, asEdit = false) {
    const clipId = clipEl.clipId;
    this._removeClipOfElement(clipId, asEdit);
    // The id follows the editor's take: once no track takes the clip, a
    // reconnect never looks at it, and an element put back is read again (#990).
    this._releaseElementClipId(clipId);
  }
  /**
   * Stop counting `clipId` as one a clip element declared, once the editor
   * holds nothing for it in any track (#990).
   */
  private _releaseElementClipId(clipId: ClipId): void {
    for (const extras of this._extras.values()) if (extras.peaksSrc.has(clipId)) return;
    this._elementClipIds.delete(clipId);
  }
  /** The clip of a clip element that left the page goes (see `_onClipRemovedFromDom`). */
  private _removeClipOfElement(clipId: ClipId, asEdit: boolean): void {
    // A clip element declares the own arrangement (P7), also while a handed-in
    // one is played.
    for (const t of this._ownArrangement.getTracks()) {
      if (t.clips.some((c) => c.id === clipId)) {
        this._removeClipFromTrack(t.id, clipId, {
          arrangement: this._ownArrangement,
          undoable: asEdit ? undefined : false,
        });
        return;
      }
    }
    // A clip the own arrangement does not hold (refused for its kind, its
    // track or its arrival undone, or let go): it goes from what the editor
    // took, and from the own arrangement's undo and redo states.
    for (const [trackId, extras] of this._extras) {
      if (!extras.peaksSrc.has(clipId)) continue;
      this._dropUnheldClip(trackId, clipId);
      return;
    }
    // Removed before its deferred connect, or from a track that has not
    // entered (it reads its clips when it enters) (in the task of its addClip()): the
    // connect will never reach the editor, so the addClip() is rejected (#917).
    this._rejectAwaitedClips(
      (id) => id === clipId,
      new Error('the clip was removed before it loaded')
    );
    // No matching engine clip. May be benign (clip was removed before its load
    // completed), but it can also indicate a DOM/engine id mismatch — purge any
    // orphan cache entries and warn so the leak is visible.
    if (
      this._clipSources.has(clipId) ||
      this._clipOffsets.has(clipId) ||
      this._peaksData.has(clipId)
    ) {
      console.warn(
        '[dawcore] _onClipRemovedFromDom: orphaned cache entries for clip "' +
          clipId +
          '" — purging (DOM/engine id mismatch?)'
      );
      this._purgeClipCaches(clipId);
    }
  }
  /**
   * A clip element appended to a track that has entered, or a clip from
   * `addClip()`: the clip goes in as a loading clip (a loaded one for MIDI),
   * with no undo step (#994). Its audio loads
   * like any other; `daw-clip-ready` or `daw-clip-error` follows (#848).
   */
  private _loadAndAppendClip(
    trackId: TrackId,
    clipDesc: DeclaredClipDescriptor & { clipId: ClipId },
    {
      undoable = false,
      arrangement = this._arrangementOf(trackId),
    }: { undoable?: boolean; arrangement?: Arrangement } = {}
  ) {
    const track = arrangement.getTracks().find((t) => t.id === trackId);
    if (!track) return;
    // A clip element's clip is taken, also when refused: its own deferred
    // connect must not add it again. One from addClip() has no element.
    if (isDomClip(clipDesc)) this._takeClip(trackId, clipDesc.clipId, clipDesc.peaksSrc ?? '');
    const refusal = clipRefusal(track.name || 'Untitled', trackKind(track), clipDesc);
    if (!isMidiDescriptor(clipDesc)) this._announcer.expectClip(clipDesc.clipId);
    let adapterErrors: readonly unknown[];
    try {
      if (refusal) throw refusal;
      // Built inside: a MIDI clip the factory refuses is reported as any refusal.
      const clip = isMidiDescriptor(clipDesc)
        ? buildMidiClip(clipDesc)
        : buildLoadingClip(clipDesc);
      // What the page or its script adds is not an undo step (#994), unless
      // addClip() was asked for one. A clip the playout adapter threw on
      // stays (#1224): it is not a refusal.
      adapterErrors = this._hearAdapter(
        arrangement,
        'a clip was added to track "' + trackId + '"',
        () => arrangement.addClip(trackId, clip, { undoable })
      );
    } catch (err) {
      console.warn('[dawcore] _loadAndAppendClip failed: ' + String(err));
      this.dispatchEvent(
        new CustomEvent<DawClipErrorDetail>('daw-clip-error', {
          bubbles: true,
          composed: true,
          detail: { trackId, clipId: clipDesc.clipId, error: err },
        })
      );
      return;
    }
    this._adapterErrors.flush();
    // As addTrack(): the call rejects with the adapter's error, the clip stays.
    if (adapterErrors.length > 0) {
      this._awaitedClips.get(clipDesc.clipId)?.reject(adapterErrors[0]);
    }
    if (isMidiDescriptor(clipDesc)) return;
    const src = clipSourceOf(clipDesc);
    if (src) {
      // No element and no take record names this file for a reconnect (#1316).
      if (!isDomClip(clipDesc) && clipDesc.peaksSrc) {
        this._peaksFiles.remember(clipDesc.clipId, src, clipDesc.peaksSrc);
      }
      this._peaksFiles.request({ id: clipDesc.clipId, src }, clipDesc.peaksSrc);
    }
  }
  /**
   * Remove a single clip from all per-clip caches: a clip the editor takes
   * out (`removeClip`, the page removing a clip element or a detached
   * `<daw-track>`, a clip no history holds).
   */
  private _purgeClipCaches(clipId: ClipId) {
    const nextSources = new Map(this._clipSources);
    nextSources.delete(clipId);
    this._clipSources = nextSources;
    const nextPeaks = new Map(this._peaksData);
    nextPeaks.delete(clipId);
    this._peaksData = nextPeaks;
    this._clipOffsets.delete(clipId);
    this._spectrogramController?.unregisterClipAudio(clipId);
  }
  /**
   * Replace one loaded clip of a track in the arrangement: an undo step. The
   * function form, so the track's loading clips stay as they are (#848).
   * False when the change was refused (reported with `daw-clip-error`).
   */
  private _replaceClip(trackId: TrackId, clipId: ClipId, clip: TrackClip): boolean {
    if (this._refusedForOverlap(trackId, clip)) return false;
    try {
      // A change the playout adapter threw on stands (#1224): not a refusal.
      this._callPastAdapter(this._arrangement, 'clip "' + clipId + '" changed', () =>
        this._arrangement.updateTrack(trackId, (current) => ({
          ...current,
          clips: current.clips.map((c) => (c.id === clipId ? clip : c)),
        }))
      );
    } catch (error) {
      // Times the arrangement refuses (a time at the limit, no length left):
      // nothing changes, and the page hears of it, as for an overlap.
      console.warn('[dawcore] ' + String(error));
      this.dispatchEvent(
        new CustomEvent<DawClipErrorDetail>('daw-clip-error', {
          bubbles: true,
          composed: true,
          detail: { trackId, clipId, error },
        })
      );
      return false;
    }
    return true;
  }
  /**
   * A clip change that would make `clip` overlap another clip of its track
   * (#859) changes nothing and is reported with `daw-clip-error`, as a change
   * that would give it the other kind is. True when refused.
   */
  private _refusedForOverlap(trackId: TrackId, clip: TrackClip | LoadingClip): boolean {
    const track = this._arrangement.getTracks().find((t) => t.id === trackId);
    if (!track) return false;
    const others = track.clips.filter((c) => c.id !== clip.id);
    const error = clipOverlapError(
      track.name || 'Untitled',
      others,
      clip,
      clip.name || clip.id,
      track.clips
    );
    if (!error) return false;
    console.warn('[dawcore] ' + error.message);
    this.dispatchEvent(
      new CustomEvent<DawClipErrorDetail>('daw-clip-error', {
        bubbles: true,
        composed: true,
        detail: { trackId, clipId: clip.id, error },
      })
    );
    return true;
  }
  /** Change a MIDI clip, one undo step. The values the arrangement holds already change nothing (#848). */
  private _updateMidiClip(trackId: TrackId, clip: MidiClip, values: MidiClipLinkValues): void {
    const { start, offset } = values;
    if (
      values.midiNotes === clip.midiNotes &&
      (values.midiChannel ?? undefined) === clip.midiChannel &&
      (values.midiProgram ?? undefined) === clip.midiProgram &&
      sameTime(start, clip.start) &&
      sameTime(offset, clip.offset) &&
      (values.duration <= 0 || sameTime(values.duration, clip.duration)) &&
      (values.name || clip.name) === clip.name
    ) {
      return;
    }
    // Duration 0 (the attribute removed) keeps the clip's length, as for
    // an audio clip: the default length is taken only when a clip enters.
    const duration = values.duration > 0 ? values.duration : clip.duration;
    // Ticks count before seconds: a time that is given leaves its ticks.
    this._replaceClip(trackId, clip.id, {
      ...clip,
      ...placeFrom(clip, start),
      ...(!sameTime(offset, clip.offset) && { offset, offsetTicks: undefined }),
      ...(!sameTime(duration, clip.duration) && { duration, durationTicks: undefined }),
      name: values.name || clip.name,
      midiNotes: values.midiNotes ?? [],
      midiChannel: values.midiChannel ?? undefined,
      midiProgram: values.midiProgram ?? undefined,
    });
  }
  /** Change a loaded audio clip, one undo step. The values the arrangement holds already change nothing (#848). */
  private _updateAudioClip(trackId: TrackId, oldClip: AudioClip, values: AudioClipUpdate): void {
    const clipId = oldClip.id;
    const { fadeIn, fadeOut } = values;
    const newDuration = values.duration > 0 ? values.duration : oldClip.duration;
    const boundsChanged =
      !sameTime(values.offset, oldClip.offset) || !sameTime(newDuration, oldClip.duration);
    const updatedClip = withFades(
      {
        ...oldClip,
        ...placeFrom(oldClip, values.start),
        duration: newDuration,
        offset: values.offset,
        gain: values.gain,
        name: values.name || oldClip.name,
      },
      fadeIn,
      fadeOut
    );
    if (
      sameTime(values.start, oldClip.start) &&
      !boundsChanged &&
      updatedClip.gain === (oldClip.gain ?? 1) &&
      updatedClip.name === oldClip.name &&
      fadeIn === oldClip.fadeIn &&
      fadeOut === oldClip.fadeOut
    ) {
      return;
    }
    // The caches are written first, so the peak sync the change sets off
    // finds them current; a refused change (an overlap, a time at the limit)
    // puts back what they held for the clip the arrangement kept.
    const keptOffsets = this._clipOffsets.get(clipId);
    const keptPeaks = this._peaksData;
    if (boundsChanged) {
      const source = this._clipSources.get(clipId);
      if (source) {
        this._clipOffsets.set(clipId, peakSlice(updatedClip, sourceRateOf(source)));
        const peaks = this._cutPeaks(clipId, source, updatedClip);
        if (peaks) this._peaksData = new Map(this._peaksData).set(clipId, peaks);
      }
    }

    if (this._replaceClip(trackId, clipId, updatedClip) || !boundsChanged) return;
    if (keptOffsets) this._clipOffsets.set(clipId, keptOffsets);
    else this._clipOffsets.delete(clipId);
    this._peaksData = keptPeaks;
  }
  /**
   * A change to a clip still loading (#848 P10): its times, gain, fades and
   * name in seconds on the `LoadingClip`, one undo step; the audio loads into
   * it.
   */
  private _updateLoadingClip(trackId: TrackId, clip: LoadingClip, values: AudioClipUpdate): void {
    const { fadeIn, fadeOut } = values;
    // Built without a fade key the request removed (#489).
    const next: LoadingClip = withFades(
      {
        ...clip,
        start: values.start,
        ...(values.duration > 0 ? { duration: values.duration } : {}),
        offset: values.offset,
        gain: values.gain,
        ...(values.name ? { name: values.name } : {}),
      },
      fadeIn,
      fadeOut
    );
    if (
      (next.start ?? 0) === (clip.start ?? 0) &&
      next.duration === clip.duration &&
      (next.offset ?? 0) === (clip.offset ?? 0) &&
      (next.gain ?? 1) === (clip.gain ?? 1) &&
      next.name === clip.name &&
      fadeIn === clip.fadeIn &&
      fadeOut === clip.fadeOut
    ) {
      return;
    }
    if (this._refusedForOverlap(trackId, next)) return;
    // A clip still loading is not played, but after an adapter failure the
    // engine sends every track on the next change, this one too.
    this._callPastAdapter(this._arrangement, 'clip "' + clip.id + '" changed', () =>
      this._arrangement.updateTrack(trackId, (current) => ({
        ...current,
        clips: current.clips.map((c) => (c.id === clip.id ? next : c)),
      }))
    );
  }
  /** Remove a clip (loaded or still loading) from a track of the arrangement: an undo step. */
  /**
   * An aborted addClip (D3): its clip leaves for good, from the track it
   * entered or from what a waiting track will enter with.
   */
  private _discardAddedClip(trackId: TrackId, clipId: ClipId): void {
    const pending = this._pending.get(trackId);
    if (pending) {
      this._pending = new Map(this._pending).set(
        trackId,
        'element' in pending
          ? { ...pending, extraClips: pending.extraClips.filter((c) => c.clipId !== clipId) }
          : {
              ...pending,
              descriptor: {
                ...pending.descriptor,
                clips: pending.descriptor.clips.filter((c) => c.clipId !== clipId),
              },
            }
      );
      return;
    }
    const holder = this._arrangementOf(trackId)
      .getTracks()
      .find((t) => t.id === trackId);
    if (holder?.clips.some((c) => c.id === clipId)) {
      this._removeClipFromTrack(trackId, clipId, { undoable: false });
    }
  }
  private _removeClipFromTrack(
    trackId: TrackId,
    clipId: ClipId,
    options: { undoable?: boolean; arrangement?: Arrangement } = {}
  ) {
    const arrangement = options.arrangement ?? this._arrangementOf(trackId);
    const track = arrangement.getTracks().find((t) => t.id === trackId);
    if (!track) {
      console.warn('[dawcore] _removeClipFromTrack: no track for id "' + trackId + '"');
      return;
    }
    if (!track.clips.some((c) => c.id === clipId)) {
      console.warn(
        '[dawcore] _removeClipFromTrack: clip "' + clipId + '" not found in track "' + trackId + '"'
      );
      return;
    }
    this._purgeClipCaches(clipId);
    this._peaksFiles.forget([clipId]);
    // From every track the editor took it under: after an Undo of a move
    // its clip element sits in another track's element than the one holding
    // the clip, and a record left there would make a reconnect read the
    // clip as one the page removed, purging this removal's undo step.
    this._forgetClipEverywhere(clipId);
    const wasLoading = track.clips.some((c) => c.id === clipId && isLoadingClip(c));
    // `undoable: false`: out of every undo and redo state too (an aborted
    // addClip leaves nothing behind, D3).
    this._callPastAdapter(arrangement, 'clip "' + clipId + '" was removed', () => {
      if (options.undoable === false) {
        arrangement.removeClip(clipId, { undoable: false });
      } else {
        arrangement.updateTrack(trackId, (current) => ({
          ...current,
          clips: current.clips.filter((c) => c.id !== clipId),
        }));
      }
    });
    // Its load will never be announced (an addClip() waiting for it watches
    // the arrangement and rejects).
    if (wasLoading) this._announcer.forgetClip(clipId);
  }
  /** Record that the editor took a clip of a track (with its `peaks-src`, '' when none). */
  private _takeClip(trackId: TrackId, clipId: ClipId, peaksSrc: string): void {
    const extras = this._extras.get(trackId);
    if (!extras || extras.peaksSrc.get(clipId) === peaksSrc) return;
    const next = new Map(extras.peaksSrc).set(clipId, peaksSrc);
    this._extras = new Map(this._extras).set(trackId, { ...extras, peaksSrc: next });
  }
  /**
   * A clip element the editor took is removed while the arrangement does not
   * hold its clip (its track or its own arrival undone, or refused): it is
   * gone for good, also from the undo and redo states, so no Redo brings it
   * back (maintainer's choice, #848).
   */
  private _dropUnheldClip(trackId: TrackId, clipId: ClipId): void {
    // A page element's clip: the own arrangement's (P7).
    this._ownArrangement.removeClip(clipId, { undoable: false });
    this._purgeClipCaches(clipId);
    this._peaksFiles.forget([clipId]);
    this._forgetClip(trackId, clipId);
  }
  /** The editor no longer holds anything for a clip, under any track. */
  private _forgetClipEverywhere(clipId: ClipId): void {
    for (const trackId of this._extras.keys()) this._forgetClip(trackId, clipId);
  }
  /** The editor no longer holds anything for a clip of a track. */
  private _forgetClip(trackId: TrackId, clipId: ClipId): void {
    const extras = this._extras.get(trackId);
    if (!extras?.peaksSrc.has(clipId)) return;
    const next = new Map(extras.peaksSrc);
    next.delete(clipId);
    this._extras = new Map(this._extras).set(trackId, { ...extras, peaksSrc: next });
  }
  private _readTrackDescriptor(trackEl: DawTrackElement): StoredTrackDescriptor {
    const clipEls = clipElementsIn(trackEl);
    const clips: DeclaredClipDescriptor[] = [];

    if (clipEls.length === 0 && trackEl.src) {
      // <daw-track src> shorthand — synthetic descriptor with no clip element
      // backing element. No DOM clipId to align with.
      clips.push({
        kind: 'drop',
        src: trackEl.src,
        peaksSrc: '',
        start: 0,
        duration: 0,
        offset: 0,
        gain: 1,
        name: trackEl.name || '',
        fadeIn: 0,
        fadeOut: 0,
        fadeInType: null,
        fadeOutType: null,
      });
    } else {
      // A clip element not defined yet enters from its own event when it
      // upgrades (#981); its plain element has none of the clip's values.
      for (const clipEl of clipEls) {
        if (isUpgradedClip(clipEl)) clips.push(this._readClipDescriptor(clipEl));
      }
    }
    return {
      name: storedTrackName(trackEl.name),
      src: trackEl.src,
      kind: trackEl.kind,
      timebase: trackEl.timebase,
      renderMode: trackDescriptorRenderMode(trackEl.kind, trackEl.renderMode),
      clips,
    };
  }
  private _readClipDescriptor(clipEl: ClipElement): DeclaredDomClipDescriptor {
    this._elementClipIds.add(clipEl.clipId);
    const { clipId, start, duration, offset, name } = clipEl;
    const base = { kind: 'dom' as const, clipId, start, duration, offset, name };
    if (isMidiClipElement(clipEl)) {
      if (clipEl.hasAttribute('src')) {
        warnOnce(
          this,
          '[dawcore] <daw-midi-clip> does not load a file yet: its src is ignored. ' +
            'Set its midiNotes, or load the file with editor.loadMidi().'
        );
      }
      return {
        ...base,
        midiNotes: clipEl.midiNotes ?? [],
        midiChannel: clipEl.midiChannel,
        midiProgram: clipEl.midiProgram,
      };
    }
    return {
      ...base,
      src: clipEl.src,
      peaksSrc: clipEl.peaksSrc,
      gain: clipEl.gain,
      fadeIn: clipEl.fadeIn,
      fadeOut: clipEl.fadeOut,
      fadeInType: clipEl._declaredFadeType('fadeIn'),
      fadeOutType: clipEl._declaredFadeType('fadeOut'),
    };
  }
  // --- Entering the arrangement (#848) ---
  private _rewireTrackChains(): void {
    this._effectsManager?.rewireTrackChains(
      new Set(this._arrangement.getTracks().map((t) => t.id))
    );
  }
  private _isEntered(trackId: TrackId): boolean {
    return this._arrangement.getTracks().some((t) => t.id === trackId);
  }
  /** Queue a registered track for the next flush. */
  _queueEntry(trackId: TrackId): void {
    if (!this._entryQueue.includes(trackId)) this._entryQueue = [...this._entryQueue, trackId];
    // Held at once: the arrangement's own ready check may run before the flush.
    this._syncWaitingHold();
    if (this._entryFlushScheduled) return;
    this._entryFlushScheduled = true;
    // A microtask: tracks connected in one task (an innerHTML, a script
    // appending several) enter together, at once. The page's children connect
    // in tasks of their own and enter one by one; the history rule holds for
    // each, because the flush before cleared what it added.
    queueMicrotask(() => {
      this._entryFlushScheduled = false;
      this._flushTrackEntries();
    });
  }
  /**
   * Enter the queued tracks into the arrangement, in DOM order. Without an
   * engine they wait; the engine's build flushes again. What the page or its script
   * adds (a `<daw-track>`, `addTrack()`) is not an undo step (#994): no
   * Undo takes it out. The tracks of one user call (a drop, `loadFiles()`,
   * `loadMidi()`) are one undo step together.
   */
  _flushTrackEntries(): void {
    if (this._entryQueue.length === 0) return;
    // After the flush: the tracks it entered, and an entry the arrangement
    // refused, no longer hold the first ready back (#1203).
    this._queueHoldSync();
    // Without an engine the queue waits, silently (maintainer, #917; play()
    // without an adapter warns and fires daw-error with the no-adapter error).
    if (!this._engine) return;
    // No drag holds a transaction (#848 PR 3): a track enters during a drag
    // as at any other time.
    const isPageTrack = (id: string) => this._trackElements.has(id);
    // The children declare the editor's OWN arrangement: while a handed-in
    // one is played they wait (P7); addTrack() and drops go to the one played.
    const queued = this._handedIn
      ? this._entryQueue.filter((id) => !isPageTrack(id))
      : this._entryQueue;
    this._entryQueue = this._handedIn ? this._entryQueue.filter(isPageTrack) : [];
    const domOrder: string[] = [...this.querySelectorAll('daw-track')].map(
      (el) => (el as DawTrackElement).trackId
    );
    const position = (id: string) => {
      const at = domOrder.indexOf(id);
      return at === -1 ? domOrder.length : at;
    };
    const ordered = [...queued].sort((a, b) => position(a) - position(b));
    for (const id of ordered.filter(isPageTrack)) this._enterTrack(id);
    // The others in queue order; a call's group enters at its first track, as one step.
    const others = ordered.filter((id) => !isPageTrack(id));
    const enteredGroups = new Set<EntryGroup>();
    for (const id of others) {
      const group = this._entryGroups.get(id);
      if (!group) {
        this._enterTrack(id);
        continue;
      }
      if (enteredGroups.has(group)) continue;
      enteredGroups.add(group);
      const members = others.filter((other) => this._entryGroups.get(other) === group);
      const undoable = group.undoable !== false;
      this._inOneStep(undoable ? [this._arrangement] : [], () => {
        try {
          group.beforeEntry?.(this._arrangement);
        } catch (error) {
          for (const member of members) this._abortEntry(member, error);
          return;
        }
        for (const member of members) this._enterTrack(member, undoable);
      });
    }
    for (const id of others) this._entryGroups.delete(id);
    // A delivery before the entry may have cleared the engine's copy of a
    // selected waiting track (it was not in the arrangement): give it again.
    this._handSelectionToEngine();
  }
  /**
   * The ids that entered each arrangement through this editor (`addTrack`,
   * a page track, a drop), keyed weakly by arrangement: `removeTrack()`
   * while a handed-in arrangement is played accepts a track that
   * arrangement's Undo took out (#966, maintainer's "allow-undone"), not
   * one of another arrangement.
   */
  private _enteredInto = new WeakMap<Arrangement, Set<string>>();
  /**
   * Every id that entered an arrangement through this editor. Kept for the
   * editor's life, as the sets above are (an id is unique; an Undo can bring
   * its track back), except one removed from the own arrangement
   * (`_onTrackRemoved`): a track is refused as "another arrangement's" only
   * when it is known to have entered one that is not played.
   */
  private _enteredIds = new Set<string>();
  private _noteEntered(trackId: TrackId, arrangement: Arrangement): void {
    const entered = this._enteredInto.get(arrangement) ?? new Set<string>();
    entered.add(trackId);
    this._enteredInto.set(arrangement, entered);
    this._enteredIds.add(trackId);
  }
  /** Whether the track entered the arrangement played through this editor. */
  private _enteredPlayed(trackId: TrackId): boolean {
    return this._enteredInto.get(this._arrangement)?.has(trackId) ?? false;
  }
  /** Whether the track entered, through this editor, an arrangement that is not played. */
  private _enteredElsewhere(trackId: TrackId): boolean {
    return this._enteredIds.has(trackId) && !this._enteredPlayed(trackId);
  }
  /** Say which clips of an entering track did not enter it, and why. */
  private _reportRefusedClips(trackId: TrackId, refused: readonly RefusedClip[]): void {
    for (const { clipId, error } of refused) {
      console.warn('[dawcore] ' + error.message);
      this.dispatchEvent(
        new CustomEvent<DawClipErrorDetail>('daw-clip-error', {
          bubbles: true,
          composed: true,
          detail: { trackId, clipId, error },
        })
      );
    }
  }

  /**
   * Enter one registered track. False when it is gone, already in, or
   * refused. No undo step unless `undoable` (#994: a track of a user's drop
   * or load call, entered inside that call's step).
   */
  private _enterTrack(trackId: TrackId, undoable = false): boolean {
    const descriptor = this._pendingDescriptor(trackId);
    if (!descriptor || this._isEntered(trackId)) return false;
    const el = this._trackElements.get(trackId);
    const declared = this._pending.get(trackId);
    // A <daw-track> keeps 'both' as the page set it; the read above draws it
    // silently (it runs on every listing), so the warning is given here, once.
    if (declared && 'element' in declared && bothOnAudioTrack(declared.element)) {
      warnBothDrawnAsSpectrogram();
    }
    const built = buildArrangementTrack(
      trackId,
      descriptor,
      this._mixOf(trackId),
      songTempoOf(this._arrangement),
      (clipId) => this._heldElsewhere(trackId, clipId)
    );
    // From here the arrangement holds it; the editor keeps only what the
    // arrangement has no field for (#848 PR 3).
    const nextPending = new Map(this._pending);
    nextPending.delete(trackId);
    this._pending = nextPending;
    this._extras = new Map(this._extras).set(trackId, extrasOf(built.descriptor));
    this._noteEntered(trackId, this._arrangement);
    this._reportRefusedClips(trackId, built.refused);
    const index = el
      ? entryIndex(
          [...this.querySelectorAll('daw-track')] as DawTrackElement[],
          trackId,
          this._arrangement.getTracks().map((t) => t.id)
        )
      : undefined;
    // A child whose clip another track holds was moved here by the page: the
    // clip moves in as it is (the maintainer's choice c, #848). One of the
    // other kind stays where it is. The track arrives with no step (#994)
    // and the move is one step, so no Undo shows the clip in both tracks.
    const moved = this._takeOverMovedClips(trackId, built.track);
    const entering = moved.track;
    this._reportRefusedClips(trackId, moved.refused);
    // Before the add: the announcement it causes counts the refused clips,
    // and a clip whose source is loaded already is still announced ready.
    this._announcer.expect(trackId, built.refused.length + moved.refused.length);
    for (const clip of entering.clips) {
      if (isLoadingClip(clip)) this._announcer.expectClip(clip.id);
    }
    // A playout adapter that throws after the arrangement made a change: the
    // track has entered (or the clip has moved), so the entry goes on and the
    // error is reported; an addTrack() call rejects with the first (#1130).
    let adapterErrors: readonly unknown[];
    // What refuses a clip only now is a change the page made from an event of the entry.
    let refusedLater: RefusedClip[] = [];
    const arrangement = this._arrangement;
    try {
      // Without the clips it takes over: those arrive with the move below.
      const arriving = moved.movedIds.size
        ? { ...entering, clips: entering.clips.filter((c) => !moved.movedIds.has(c.id)) }
        : entering;
      // A refusal is rethrown (caught below); an add the adapter threw on stands.
      adapterErrors = this._adapterErrors.during('track "' + trackId + '" entered', () => {
        callPastAdapter(arrangement, () => arrangement.addTrack(arriving, { index, undoable }));
        refusedLater = takeOverClips(arrangement, entering, moved.from);
      });
    } catch (err) {
      console.warn('[dawcore] Failed to add track "' + trackId + '": ' + String(err));
      // An element stays linked to the refused track (it is not added
      // again); a track with no element is gone.
      if (!el) {
        const nextExtras = new Map(this._extras);
        nextExtras.delete(trackId);
        this._extras = nextExtras;
      }
      this._refreshLinkStates();
      this._settleEntry(trackId, err instanceof Error ? err : new Error(String(err)));
      this.dispatchEvent(
        new CustomEvent<DawTrackErrorDetail>('daw-track-error', {
          bubbles: true,
          composed: true,
          detail: { trackId, error: err },
        })
      );
      return false;
    }
    const staying = new Set(refusedLater.map(({ clipId }) => clipId));
    for (const [fromId, clipIds] of moved.from) {
      for (const clipId of clipIds) if (!staying.has(clipId)) this._forgetClip(fromId, clipId);
    }
    this._reportRefusedClips(trackId, refusedLater);
    this._adapterErrors.flush();
    this._settleEntry(
      trackId,
      ENTERED,
      adapterErrors.length > 0 ? { error: adapterErrors[0] } : null
    );
    for (const clipDesc of built.descriptor.clips) {
      if (clipDesc.clipId && moved.movedIds.has(clipDesc.clipId)) continue; // loaded as it is
      const src = isMidiDescriptor(clipDesc) ? '' : clipSourceOf(clipDesc);
      if (!isMidiDescriptor(clipDesc) && clipDesc.clipId && src) {
        this._peaksFiles.request({ id: clipDesc.clipId, src }, clipDesc.peaksSrc);
      }
    }
    return true;
  }
  /**
   * The `<daw-track src>` shorthand changed its src: the entered track gets a
   * new loading clip for it, one undo step. A track whose clips are
   * clip element children keeps them. A track still queued reads the new
   * descriptor when it enters.
   */
  private _replaceShorthandClips(trackId: TrackId, trackEl: DawTrackElement): void {
    const descriptor = this._readTrackDescriptor(trackEl);
    if (!this._isEntered(trackId) || descriptor.clips.some(isDomClip)) return;
    const built = buildArrangementTrack(
      trackId,
      descriptor,
      DEFAULT_TRACK_MIX,
      songTempoOf(this._arrangement)
    );
    const extras = this._extras.get(trackId);
    if (extras) {
      this._extras = new Map(this._extras).set(trackId, {
        ...extras,
        peaksSrc: extrasOf(built.descriptor).peaksSrc,
      });
    }
    this._callPastAdapter(this._arrangement, 'the src of track "' + trackId + '" changed', () =>
      this._arrangement.updateTrack(trackId, (current) => ({
        ...current,
        clips: built.track.clips,
      }))
    );
  }
  /** Run the load announcements over the arrangement's current state. */
  private _announceLoading(): void {
    this._announcer.update(
      this._arrangement.getTracks(),
      this._arrangement.sources.getSnapshot().sources
    );
  }
  /**
   * Ask again for the preview of every clip still loading that has a
   * `peaks-src` and no preview: a disconnect aborted its fetch (#1151). Only
   * with an adapter, whose rate the peaks are checked against: a disconnect
   * that disposed the engine let go of it, and setting a new one asks. A clip
   * whose audio is there already waits for its file as well.
   */
  private _requestMissingPreviews(): void {
    if (!this._externalAdapter) return;
    for (const track of this._arrangement.getTracks()) {
      for (const clip of track.clips) {
        if (!isLoadingClip(clip) || this._peaksFiles.hasPreview(clip.id)) continue;
        if (this._peaksFiles.isAskedFor(clip)) continue;
        const peaksSrc = this._takenPeaksSrc(clip.id) ?? this._peaksFiles.rememberedSrc(clip);
        if (peaksSrc) this._peaksFiles.request(clip, peaksSrc);
      }
    }
    this._peaksFiles.requestOwed();
  }
  /** The peaks fetches were aborted (a swap, a disconnect): none is waited for. */
  private _forgetPeaksFetches(): void {
    this._peaksCache.clear();
    this._peaksFiles.interrupt();
  }
  /**
   * A `.dat` that arrived after its clip's audio counts for the buffer
   * (`PeaksFiles.request`), as it does when it arrives first: the peaks of every
   * clip of that buffer are cut again, drawn already or not. What the worker is
   * generating goes on; it is drawn only with `regeneratePeaks`.
   */
  _peaksFileCountedLate(buffer: AudioBuffer, waveformData: import('waveform-data').default): void {
    this._peakPipeline.cacheWaveformData(buffer, waveformData);
    const clips = new Map([...this._clipSources].filter(([, s]) => audioOf(s) === buffer));
    const re = this._peakPipeline.reextractPeaks(
      clips,
      this._renderSpp,
      this.mono,
      this._clipOffsets
    );
    if (re.size > 0) {
      const next = new Map(this._peaksData);
      for (const [id, pd] of re) next.set(id, pd);
      this._peaksData = next;
    }
    this.requestUpdate();
  }
  /** A clip's peaks file did not come: its audio, there already, waited for it. */
  _peaksFileFailed(): void {
    syncPeaksForChangedClips(this, this._loadedAudioTracks());
  }
  /** Without an adapter the rate is an assumed one, and the zoom may be fine at the real one. */
  _warnCoarsePeaks(
    given: import('waveform-data').default,
    clipId: ClipId,
    hasAudio: boolean
  ): void {
    if (this._externalAdapter) warnCoarsePeaks(given, this.sampleRate, clipId, hasAudio);
  }
  /**
   * Whether a loaded clip with no peaks yet keeps the dimmed box of a loading
   * one: its audio waited for its peaks file (#1262, maintainer, 2026-12-24), and
   * the peaks made from the audio, when the file failed, have not failed too.
   */
  private _awaitsPeaks(clip: TrackClip): boolean {
    const { audioBuffer } = clip;
    return (
      audioBuffer !== undefined &&
      this._peaksFiles.hasWaited(audioBuffer) &&
      this._peakPipeline.failedAttempts(audioBuffer) === 0
    );
  }
  _peaksJobSettled(): void {
    this.requestUpdate(); // a failed one ends the wait of `_awaitsPeaks`
  }
  /** A clip has its peaks: its preview goes. */
  _clipPeaksReady(clipId: ClipId): void {
    this._peaksFiles.dropPreviews([clipId]);
  }
  /**
   * The errors of this editor's playout adapter, one for each change of the
   * arrangement it threw on. The change stands, and the page hears of it with
   * `daw-error` (`operation: 'adapter'`). The adapter may not hold that track;
   * to start again, the page removes the editor from the document (which
   * disposes the engine and its adapter), inserts it again and sets a fresh
   * `editor.adapter`: the new engine is sent every track.
   */
  private _adapterErrors = new AdapterErrorInbox((error, during) => {
    console.error('[dawcore] The playout adapter failed while ' + during + ':', error);
    this.dispatchEvent(
      new CustomEvent<DawErrorDetail>('daw-error', {
        bubbles: true,
        composed: true,
        detail: { operation: 'adapter', error },
      })
    );
  });
  /**
   * One arrangement call past a playout adapter that throws (engine's
   * `callPastAdapter`): a change that stands returns the errors this editor's
   * adapter threw on it, a refusal (a throw that changed nothing) is
   * rethrown. The caller reports them with `_adapterErrors.flush()`. The
   * error the call itself threw is not used: it can be the adapter of another
   * editor on the same arrangement, which that editor reports.
   */
  private _hearAdapter(
    arrangement: Arrangement,
    during: string,
    call: () => void
  ): readonly unknown[] {
    return this._adapterErrors.during(during, () => callPastAdapter(arrangement, call));
  }
  /**
   * `_hearAdapter`, reported at once: the call returns normally, as
   * `splitAtPlayhead()` does (maintainer, #1224). `addTrack()` and
   * `addClip()` also reject.
   */
  private _callPastAdapter(arrangement: Arrangement, during: string, call: () => void): void {
    this._hearAdapter(arrangement, during, call);
    this._adapterErrors.flush();
  }
  /** @internal `_callPastAdapter` on the arrangement played (the drags, a
   *  split), or on the one a take was started on. */
  _editPastAdapter(during: string, call: () => void, arrangement = this._arrangement): void {
    this._callPastAdapter(arrangement, during, call);
  }
  /**
   * The adapter's error of a track that entered while it threw, kept for the
   * loader that queued the track (a dropped file, a `loadMidi()` track), which
   * takes it with `_takeEntryAdapterError` once the track has entered.
   */
  private _entryAdapterErrors = new Map<string, { error: unknown }>();
  /** The adapter's error of a track that entered while it threw, once (see above). */
  _takeEntryAdapterError(trackId: TrackId): { error: unknown } | undefined {
    const failure = this._entryAdapterErrors.get(trackId);
    this._entryAdapterErrors.delete(trackId);
    return failure;
  }
  /**
   * Who waits for a track to enter (addTrack, a dropped file, a loadMidi() track).
   * `adapterErrorRejects`: a track that entered while the playout adapter
   * threw rejects the wait with the adapter's error (addTrack, the
   * maintainer's choice on #1221: the track stays, the caller hears of it).
   * Without it the wait resolves and the error is kept for the loader.
   */
  private _entryWaiters = new Map<
    string,
    {
      resolve: (trackId: TrackId) => void;
      reject: (error: unknown) => void;
      adapterErrorRejects: boolean;
    }
  >();
  private _waitForEntry(trackId: TrackId, adapterErrorRejects = false): Promise<TrackId> {
    return new Promise<TrackId>((resolve, reject) => {
      this._entryWaiters.set(trackId, { resolve, reject, adapterErrorRejects });
    });
  }
  /**
   * Settle the wait for a track's entry: entered (`ENTERED`, with the adapter's
   * error when it threw during the entry), or refused or gone (the reason).
   * Every entry that ends without entering ends here, so the `addClip()` calls
   * waiting for a clip of the track reject here too, with that reason (#997).
   */
  private _settleEntry(
    trackId: TrackId,
    outcome: unknown,
    adapterFailure: { error: unknown } | null = null
  ): void {
    // An entry that ends without entering (an abort, a removeTrack(), a failed
    // engine build, a swap) is no longer on its way: the hold follows (#1203).
    if (outcome !== ENTERED) {
      this._queueHoldSync();
      // It is listed no more, and no delivery says so.
      if (trackId === this._selectedTrackId) this._clearSelectionIfUnlisted();
      // Not when the arrangement played keeps a track of that id (#966).
      if (!this._isEntered(trackId)) {
        this._rejectAwaitedClips((_, awaitedTrackId) => awaitedTrackId === trackId, outcome);
      }
    }
    const waiter = this._entryWaiters.get(trackId);
    if (!waiter) return;
    this._entryWaiters.delete(trackId);
    // Anything but ENTERED rejects, also a falsy abort reason ('', 0, null,
    // false: a signal's reason is passed on as it is; review of #919).
    if (outcome !== ENTERED) waiter.reject(outcome);
    else if (adapterFailure && waiter.adapterErrorRejects) waiter.reject(adapterFailure.error);
    else {
      if (adapterFailure) this._entryAdapterErrors.set(trackId, adapterFailure);
      waiter.resolve(trackId);
    }
  }
  /**
   * A dropped file as a track with no element (a File cannot be an attribute):
   * one loading clip whose source is the file. Resolves with the track id once
   * it has entered. The files of one `group` (one drop, one `loadFiles()`
   * call) are one undo step together (#994); without a group, no step.
   */
  _addDroppedFile(file: File, group?: EntryGroup): DroppedFileEntry {
    const trackId = createTrackId();
    const name = file.name.replace(/\.\w+$/, '');
    const descriptor: StoredTrackDescriptor = {
      name,
      src: '',
      kind: 'audio',
      timebase: null,
      renderMode: trackDescriptorRenderMode('audio', 'waveform'),
      clips: [
        {
          kind: 'drop',
          file,
          src: '',
          peaksSrc: '',
          start: 0,
          duration: 0,
          offset: 0,
          gain: 1,
          name,
          fadeIn: 0,
          fadeOut: 0,
          fadeInType: null,
          fadeOutType: null,
        },
      ],
    };
    this._pending = new Map(this._pending).set(trackId, { descriptor, mix: DEFAULT_TRACK_MIX });
    if (group) this._entryGroups.set(trackId, group);
    const entered = this._waitForEntry(trackId);
    // A swap before it enters ends it, as a disconnect does (review of #919).
    this._endEntryOnSwap(trackId, entered);
    this._queueEntry(trackId);
    return { trackId, entered };
  }
  /**
   * Take a track out for good: no undo step, and no undo or redo brings it
   * back (a dropped file that could not be loaded was never a declaration).
   * One with a take on it stays, with a warning: its file loaded, and the
   * user records on it.
   */
  _discardTrack(trackId: TrackId, from: Arrangement = this._arrangement): void {
    const refusal = trackRemovalRefusal(from, trackId);
    if (refusal) {
      console.warn('[dawcore] A track that was to be taken out stays. ' + refusal.message);
      return;
    }
    this._entryAdapterErrors.delete(trackId);
    // From the arrangement it entered: after a swap that is no longer the one
    // played (review of #919). The editor shows nothing of that one, so only
    // its own record of the track goes (no event, no playhead change).
    const forgetExtras = () => {
      if (!this._extras.has(trackId)) return;
      const nextExtras = new Map(this._extras);
      nextExtras.delete(trackId);
      this._extras = nextExtras;
    };
    if (from !== this._arrangement) {
      // Not played here; the adapter of another editor that plays it may throw.
      callPastAdapter(from, () => from.removeTrack(trackId, { undoable: false }));
      forgetExtras();
      return;
    }
    const track = from.getTracks().find((t) => t.id === trackId);
    this._announcer.forget(trackId, track?.clips.map((c) => c.id) ?? []);
    this._callPastAdapter(from, 'track "' + trackId + '" was taken out', () =>
      from.removeTrack(trackId, { undoable: false })
    );
    // Swapped out meanwhile (by a listener of the `daw-error` just sent, or of
    // `from`): a track of that id in the arrangement played now is the app's.
    if (from !== this._arrangement) forgetExtras();
    else this._onTrackRemoved(trackId);
  }
  /** One AbortController per arrangement while it is played (D2, interactions/abort.ts). */
  private _playSignals = new PlaySignals();
  /** The signal of the arrangement played now: aborted when it is swapped out. */
  private get _playSignal(): AbortSignal {
    return this._playSignals.signalOf(this._arrangement);
  }
  /** @internal A caller's signal combined with the arrangement played now (loadMidi, D6). */
  _operationSignal(signal?: AbortSignal): AbortSignal {
    return signal ? AbortSignal.any([signal, this._playSignal]) : this._playSignal;
  }
  /** One AbortController per connection: aborted in disconnectedCallback (D8). */
  private _connection = new AbortController();
  /**
   * Resolves `'loaded'` once the track has loaded (`daw-track-ready`), or
   * when the wait ends with the track kept: the editor is disconnected (it
   * loads after a reparent), or `from`, the arrangement the track entered, is
   * swapped out (the track stays there). Resolves `'removed'` when the track
   * leaves `from` first (an Undo, an `abortTransaction()`, a removal: no load
   * event is sent for a track that is not there, #997). Rejects when its
   * audio failed (`daw-track-error`).
   */
  _whenTrackLoaded(trackId: TrackId, from: Arrangement): Promise<'loaded' | 'removed'> {
    // Swapped out between the track's entry and this call.
    if (from !== this._arrangement) return Promise.resolve('loaded');
    const state = this._announcer.stateOf(trackId);
    if (state === 'ready') return Promise.resolve('loaded');
    if (state === 'failed') return Promise.reject(this._announcer.errorOf(trackId));
    const ended = AbortSignal.any([this._playSignal, this._connection.signal]);
    if (ended.aborted) return Promise.resolve('loaded');
    const isGone = () => !from.getTracks().some((t) => t.id === trackId);
    if (isGone()) return Promise.resolve('removed');
    return new Promise((resolve, reject) => {
      const done = new AbortController();
      const signal = AbortSignal.any([ended, done.signal]);
      const stopWatching = from.subscribe(() => {
        if (!isGone()) return;
        done.abort();
        resolve('removed');
      });
      signal.addEventListener('abort', stopWatching, { once: true });
      this.addEventListener(
        'daw-track-ready',
        (e: Event) => {
          if ((e as CustomEvent<DawTrackIdDetail>).detail.trackId !== trackId) return;
          done.abort();
          resolve('loaded');
        },
        { signal }
      );
      this.addEventListener(
        'daw-track-error',
        (e: Event) => {
          const detail = (e as CustomEvent<DawTrackErrorDetail>).detail;
          if (detail.trackId !== trackId) return;
          done.abort();
          reject(detail.error instanceof Error ? detail.error : new Error(String(detail.error)));
        },
        { signal }
      );
      ended.addEventListener('abort', () => resolve('loaded'), { signal: done.signal });
    });
  }
  /**
   * Load again every failed source the track's clips name (#848). A track
   * whose audio failed stays in the editor, like a broken `<img>`;
   * `daw-track-ready` follows when it loads.
   */
  retryTrack(trackId: TrackId): void {
    const track = this._arrangement.getTracks().find((t) => t.id === trackId);
    if (!track) {
      console.warn('[dawcore] retryTrack: no track found for id "' + trackId + '"');
      return;
    }
    const sources = this._arrangement.sources.getSnapshot().sources;
    const failed = new Set(
      track.clips
        .filter(isLoadingClip)
        .map((clip) => clip.src)
        .filter((src) => sources.get(src)?.status === 'failed')
    );
    for (const src of failed) this._arrangement.retry(src);
  }
  /** @internal Fetch a peaks file (`PeaksFilesHost`). */
  _fetchPeaks(src: string): Promise<import('waveform-data').default> {
    const cached = this._peaksCache.get(src);
    if (cached) return cached;
    // The fetch belongs to the arrangement played now and to this connection:
    // a swap (D2) or a disconnect aborts it, so it gives back its place among
    // the page's two peaks fetches (#1151); a reconnect asks again
    // (`_requestMissingPreviews`). A rejected one is dropped from the cache so
    // a later request fetches again; only its own entry: a move in one step
    // (disconnect, then connect) may have put a new fetch there already.
    const signal = AbortSignal.any([this._playSignal, this._connection.signal]);
    const promise: Promise<import('waveform-data').default> = loadWaveformDataFromUrl(
      src,
      signal
    ).catch((err) => {
      if (this._peaksCache.get(src) === promise) this._peaksCache.delete(src);
      throw err;
    });
    this._peaksCache.set(src, promise);
    return promise;
  }
  /**
   * The timeline's duration, the one writer of `_duration`: the loaded clips,
   * and the clips still loading whose length is known (a duration, or `.dat`
   * peaks), so the timeline is as wide as what is drawn (#848).
   */
  _recomputeDuration() {
    // Ends are compared on the clip-time grid, as every clip time is.
    let end = 0;
    for (const track of this._loadedTracks()) {
      for (const clip of track.clips) {
        end = Math.max(end, clipEndUnits(clip));
      }
    }
    for (const track of this._arrangement.getTracks()) {
      for (const clip of track.clips) {
        if (!isLoadingClip(clip)) continue;
        const seconds = this._peaksFiles.loadingSeconds(clip);
        if (seconds === null) continue;
        end = Math.max(end, clipTimeUnits((clip.start ?? 0) + seconds));
      }
    }
    this._duration = clipTimeSeconds(end);
  }
  // --- Engine ---
  /**
   * The engine, built now when the editor is connected with an adapter.
   * Rejects without an adapter, and on a detached editor (an engine built
   * there would hold the adapter's graph with nothing to dispose it).
   */
  _ensureEngine(): Promise<EditorEngine> {
    if (this._engine) return Promise.resolve(this._engine);
    try {
      if (!this._inPage && this._externalAdapter) {
        throw new Error(
          this._refused
            ? '[dawcore] <daw-editor> is inside another <daw-editor>: no engine is built for it.'
            : '[dawcore] <daw-editor> is not connected: no engine is built for it.'
        );
      }
      return Promise.resolve(this._buildEngine());
    } catch (err) {
      return Promise.reject(err);
    }
  }
  /** Build the engine from the adapter setter or a connect: a failure is reported, not thrown. */
  private _buildEngineReporting(): void {
    try {
      this._buildEngine();
    } catch (err) {
      console.warn('[dawcore] Failed to build the engine: ' + String(err));
      // An addTrack() waiting to enter would wait for an engine that does not
      // come (#848): it fails with the build's error, and its track goes.
      const error = err instanceof Error ? err : new Error(String(err));
      for (const trackId of [...this._entryQueue]) {
        const pending = this._pending.get(trackId);
        if (!pending || 'element' in pending || !this._entryWaiters.has(trackId)) continue;
        const nextPending = new Map(this._pending);
        nextPending.delete(trackId);
        this._pending = nextPending;
        this._entryQueue = this._entryQueue.filter((id) => id !== trackId);
        this._entryGroups.delete(trackId);
        this._settleEntry(trackId, error);
      }
      this.dispatchEvent(
        new CustomEvent<DawErrorDetail>('daw-error', {
          bubbles: true,
          composed: true,
          detail: { operation: 'engine', error: err },
        })
      );
    }
  }
  private _buildEngine(): EditorEngine {
    if (!this._externalAdapter) {
      throw new Error(noAdapterError());
    }
    const adapter = this._externalAdapter;
    const asSet = { ppqn: this._ppqn, isPpqnSetByPage: this._ppqnSetByPage };

    // Try to set the editor's desired PPQN on the adapter, then sync back.
    // Adapter is the source of truth — it may ignore the request.
    adapter.setPpqn?.(this._ppqn);
    // Copied only when it is one by core's rule, a number (the PlayoutAdapter
    // type requires it; the attribute's text rule would take the string
    // "960"): the page's ppqn is not replaced by the default, and the setter's
    // warning would name <daw-editor ppqn> for the adapter's value. The engine
    // ignores an invalid adapter ppqn and uses the editor's as its fallback,
    // so both agree on the page's ppqn (#985).
    // A ppqn the page set and the adapter replaces is named, as a set after
    // the build is; the editor's ppqn is then the adapter's, no longer the
    // page's, so the next build does not name it again.
    if (isValidPpqn(adapter.ppqn)) {
      if (this._ppqnSetByPage && adapter.ppqn !== this._ppqn) {
        console.warn(
          '[dawcore] daw-editor: ppqn ' +
            String(this._ppqn) +
            " replaced by the adapter's ppqn " +
            String(adapter.ppqn) +
            ', which the engine is built with'
        );
        this._ppqnSetByPage = false;
      }
      // It wins over the meter: the arrangement says which time signatures it leaves out.
      this._countIn(adapter.ppqn);
    } else {
      console.warn(
        "[dawcore] the adapter's ppqn " +
          shownValue(adapter.ppqn) +
          ' is not a whole number from 1 to 2^53 - 1; <daw-editor> keeps ' +
          this._ppqn
      );
    }
    this._warnOfShiftedMeters();

    let engine: EditorEngine;
    try {
      engine = new EditorEngine({
        adapter,
        arrangement: this._arrangement,
        sampleRate: adapter.audioContext.sampleRate,
        samplesPerPixel: this.samplesPerPixel,
        ppqn: this._ppqn,
        audioTimebase: this._audioTimebase,
        zoomLevels: [...DEFAULT_ZOOM_LEVELS, this.samplesPerPixel]
          .filter((v, i, a) => a.indexOf(v) === i)
          .sort((a, b) => a - b),
      });
    } catch (error) {
      // The next adapter is asked for what the page set, not for what this one
      // has made of it.
      this._ppqnSetByPage = asSet.isPpqnSetByPage;
      this._countIn(asSet.ppqn);
      throw error;
    }
    // What the page does with the engine itself (#1297), and the engine's own
    // end of a play. Of an engine the editor has let go nothing is heard.
    const hear = (event: Parameters<typeof this._playback.send>[0]) => {
      if (this._engine === engine) this._playback.send(event);
    };
    engine.on('pause', () => hear({ type: 'enginePaused' }));
    // Exactly where it starts: the adapter's clock may have moved on.
    engine.on('play', () => hear({ type: 'enginePlayed', from: engine.getState().currentTime }));
    engine.on('stop', (how) => hear({ type: 'engineStopped', ...how }));
    engine.on('adaptererror', (error) => this._adapterErrors.heard(error));
    this._engine = engine;
    this._engineContext = adapter.audioContext;
    this._isBetweenEngines = false;
    this._hearMusicalTime();
    // A new engine (a swap, a fresh adapter) plays the selection of the editor:
    // under a drag at rest the one it drew over, until the release sets another.
    const selection = this._selectionBeforeDrag ?? {
      start: this._selectionStartTime,
      end: this._selectionEndTime,
    };
    if (selection.start !== 0 || selection.end !== 0) {
      engine.setSelection(selection.start, selection.end);
    }
    // ...and starts where the editor's cursor is: a new engine is at 0, and
    // Play (no start time) and Stop would use that, not the cursor shown (#1120).
    // Under a drag at rest that is the cursor from before it, as above.
    const { cursor } = this._playback.getSnapshot();
    if (cursor !== 0) engine.seek(cursor);
    // The playback state of the new engine. The tracks are drawn already
    // (they follow the arrangement), their spectrogram audio included (the
    // connect's draw registers it again after a disconnect).
    // It sent the adapter every track: the nodes of a track that stays (a swap
    // of the arrangement on the same adapter) are new.
    this._rewireTrackChains();
    this._flushTrackEntries();
    // The engine's attach checks for the first ready in a microtask. An
    // editor connects before its children, and the `<daw-track>` children of
    // the same insert (an innerHTML, an append) connect after it in this
    // task: held until they are counted, so an arrangement still empty now
    // is not ready before its tracks arrive (#1203).
    const builtOn = this._arrangement;
    const buildHold = builtOn.holdFirstReady();
    queueMicrotask(() => {
      this._syncWaitingHold();
      buildHold();
      // An arrangement that can play already (made ready by another editor,
      // or by an engine of this one before a move) sends no `sources` change.
      this._announceFirstReady(builtOn);
    });
    // The engine starts with no selection: give it the editor's (the editor
    // owns it, 2026-11-29).
    this._handSelectionToEngine();
    return engine;
  }
  /**
   * Clips whose audio has just arrived give their `.dat`'s data to the peak
   * pipeline (`PeaksFiles.adopt`), then the spectrogram is brought in line
   * (`_syncSpectrogramAudio`). The peak sync then cuts or generates the peaks.
   */
  private _adoptLoadedClips(tracks: readonly ClipTrack[]): void {
    for (const track of tracks) {
      for (const clip of track.clips) {
        const buffer = clip.audioBuffer;
        if (!buffer) continue;
        const source = peaksSourceOf(clip) ?? buffer;
        const waveformData = this._peaksFiles.adopt(clip, source);
        if (waveformData) this._peakPipeline.cacheWaveformData(buffer, waveformData);
      }
    }
    this._syncSpectrogramAudio(tracks);
  }
  /**
   * The arrangement's tracks changed (or are drawn for the first time: a
   * connect, a swap): the timeline's duration, the clips' audio and peaks,
   * the load events, a render. Called once per structural change, from the
   * arrangement's delivery, engine or not (#1010).
   */
  private _drawTracks(): void {
    this._recomputeDuration();
    // MIDI tracks have no AudioBuffer — skip them to avoid noisy
    // "no AudioBuffer" warnings on every tracksVersion bump.
    const audioTracks = this._loadedAudioTracks();
    this._adoptLoadedClips(audioTracks);
    // Regenerate peaks for new or trimmed clips.
    syncPeaksForChangedClips(this, audioTracks);
    // Only now do the cached buffers and the loading files describe the
    // same arrangement, also after a removal, an undo or a swap.
    this._peaksFiles.syncPreviews(this._clipSources);
    // A swap or an undo can bring back a clip whose file is still owed.
    if (this._externalAdapter && this._inPage) this._peaksFiles.requestOwed();
    this._announceLoading();
    this.requestUpdate();
  }
  private _disposeEngine() {
    const engine = this._engine;
    // Its edges go back while there is a tempo to put them back by.
    this._annotationDrag.cancel();
    // Let go of it first, whatever its teardown does: nothing it says is
    // followed any more, a listener of the `daw-stop` below cannot play on it,
    // and one that threw does not stop a later build (#934).
    this._engine = null;
    this._engineContext = null;
    if (engine) this._isBetweenEngines = true;
    const failures: unknown[] = [];
    const attempt = (step: () => void) => {
      try {
        step();
      } catch (err) {
        failures.push(err);
      }
    };
    if (engine) {
      if (this._playback.getSnapshot().kind !== 'stopped') attempt(() => engine.stop());
      attempt(() => engine.dispose());
    }
    // What played, was paused or waited is over: the cursor goes back to where
    // it began, and `daw-stop` is sent, also out of the page (a disconnect).
    this._playback.send({ type: 'playerGone' });
    // The caller reports it.
    if (failures.length > 0) throw failures[0];
  }
  // --- File Drop ---
  private _onDragOver = (e: DragEvent) => {
    if (!this.fileDrop) return;
    e.preventDefault();
    // A refused editor (inside another <daw-editor>) refuses the file: the
    // cancelled dragover keeps the browser from opening it in the tab.
    if (!this._inPage) {
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
      return;
    }
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    this._dragOver = true;
  };
  private _onDragLeave = (e: DragEvent) => {
    if (!this.fileDrop) return;
    // relatedTarget is null when cursor leaves the browser window — that's fine,
    // we still want to clear _dragOver in that case.
    const timeline = this.shadowRoot?.querySelector('.timeline');
    if (timeline && !timeline.contains(e.relatedTarget as Node)) {
      this._dragOver = false;
    }
  };
  private _onDrop = async (e: DragEvent) => {
    if (!this.fileDrop) return;
    // Also on a refused editor (inside another <daw-editor>), so the browser
    // does not open the file; its loadFiles() refuses it with no event.
    e.preventDefault();
    this._dragOver = false;
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    try {
      await this.loadFiles(files);
    } catch (err) {
      console.warn('[dawcore] File drop failed: ' + String(err));
      this.dispatchEvent(
        new CustomEvent<DawErrorDetail>('daw-error', {
          bubbles: true,
          composed: true,
          detail: { operation: 'file-drop', error: err },
        })
      );
    }
  };
  async loadFiles(
    files: FileList | File[],
    options: EditorCallOptions = {}
  ): Promise<LoadFilesResult> {
    return loadFilesImpl(this, files, options);
  }
  /**
   * Imperatively load a `.mid` file (URL or File) and add N tracks (no
   * element, #848), one per note-bearing MIDI track. On any per-track
   * failure, every track the call added is removed with no undo step, so the
   * editor is as before the call.
   *
   * `options.signal` cancels the fetch, the parse and the tracks still
   * waiting to enter (combined with the arrangement played: a swap cancels
   * too); the call rejects with its `reason` and removes the tracks it added.
   *
   * Requires the optional `@dawcore/midi` peer dep — throws with an install
   * hint (and `console.warn`s the original error) when the dynamic import
   * fails for any reason.
   */
  async loadMidi(source: string | File, options?: MidiLoadOptions): Promise<MidiLoadResult> {
    return this._whileMidiLoads(() => loadMidiImpl(this, source, options));
  }
  // --- Programmatic Track API ---
  /**
   * Build the engine if it hasn't been built yet. Lets consumers obtain a
   * non-null `editor.engine` before any track has been loaded — useful for
   * wiring analyzers, effects, or master taps before content arrives.
   */
  async ready(): Promise<EditorEngine> {
    return this._ensureEngine();
  }
  /**
   * Add a track built from `config` to the arrangement the editor plays when
   * it is called, and resolve with its id once it has entered (#848), before
   * its audio has loaded. Not an undo step unless `options.undoable`
   * (#994: the page's script adds its content; an "Add track" button of the
   * user's passes `true`). A swap of `editor.arrangement` before it enters
   * rejects with an `AbortError` and the track enters nowhere; to add to
   * another arrangement, call that arrangement's own `addTrack`. No element is created: the track is drawn and listed like any
   * other, and `<daw-track>` children stay the page's declaration. To follow
   * loading, add the `daw-track-ready` / `daw-track-error` listener BEFORE
   * calling: for a track with nothing to fetch it fires before this
   * resolves. Without `editor.adapter` it waits for one. Rejects when the
   * arrangement refuses the track, when it is removed before it enters, or
   * when the engine cannot be built.
   *
   * `options.signal` (#848): aborting it before the track has entered takes
   * it out of the queue (it never enters) and rejects with its `reason`;
   * after that it changes nothing (the audio goes on loading). A signal
   * already aborted rejects at once and queues nothing.
   */
  addTrack(given: TrackConfig = {}, options: EditorCallOptions = {}): Promise<TrackId> {
    // A bare signal where the options go (#1074): a rejection, as every other refusal here.
    try {
      refuseSignalAsOptions(options, 'addTrack', 'addTrack(config, { signal })');
    } catch (err) {
      return Promise.reject(err);
    }
    // null options are options not given (#1074), as in every loader.
    const opts = options ?? {};
    // `undoable: true`: a group of one, entered as one step (#994).
    return this._addTrack(given, opts, opts.undoable === true ? {} : undefined, true);
  }
  /**
   * `addTrack`, and for `loadMidi()` the tracks of one call: with a `group`
   * they enter together, as one undo step (#994) unless it says otherwise; without
   * one, no step. `adapterErrorRejects` (addTrack only): a track that entered while the
   * playout adapter threw rejects with the adapter's error and stays.
   * `loadMidi()` leaves it out and takes the error with
   * `_takeEntryAdapterError`: it removes every track of the call then.
   */
  _addTrack(
    given: TrackConfig = {},
    options: EditorCallOptions = {},
    group?: EntryGroup,
    adapterErrorRejects = false
  ): Promise<TrackId> {
    // A volume or pan the rules refuse is left out, with a warning (#980).
    const config = withValidNumbers(given, TRACK_NUMBERS, 'editor.addTrack');
    const signal = options.signal;
    if (signal?.aborted) return Promise.reject(reasonOf(signal));
    const trackId = createTrackId();
    let kind: TrackKind = config.kind ?? (config.midi ? 'midi' : 'audio');
    if (kind !== 'audio' && kind !== 'midi') {
      console.warn(
        '[dawcore] addTrack: kind ' +
          shownValue(kind) +
          " is not a track kind ('audio' or 'midi'); using \"audio\""
      );
      kind = 'audio';
    }
    const renderMode = drawnRenderMode(config.renderMode, kind);
    const clipConfigs: ClipConfig[] = [...(config.clips ?? [])];
    if (config.midi) {
      // Checked here, so a warning names the midi field (`editor.addTrack midi
      // channel 20`), not the clip field it becomes.
      const midi = withValidNumbers(
        { channel: config.midi.channel, program: config.midi.program },
        { channel: MIDI_CLIP_NUMBERS.midiChannel, program: MIDI_CLIP_NUMBERS.midiProgram },
        'editor.addTrack midi'
      );
      clipConfigs.push({
        midiNotes: config.midi.notes,
        midiChannel: midi.channel,
        midiProgram: midi.program,
      });
    }
    const descriptor: StoredTrackDescriptor = {
      name: storedTrackName(config.name),
      src: '',
      kind,
      timebase: declaredTimebase(config.timebase, 'editor.addTrack', kind) ?? null,
      renderMode,
      spectrogramConfig: config.spectrogramConfig ?? null,
      clips: clipConfigs
        .filter((c) => !wrongFieldError(c, kind))
        .map((c) => clipDescriptorOf(c, kind, 'editor.addTrack clip')),
      refusedClips: clipConfigs.flatMap((c) => {
        const wrong = wrongFieldError(c, kind);
        if (!wrong) return [];
        const clip = c.name ? 'clip "' + c.name + '": ' : '';
        return [{ clipId: createClipId(), error: new Error('addTrack: ' + clip + wrong.message) }];
      }),
    };
    const mix: TrackMixerValues = {
      volume: config.volume ?? DEFAULT_TRACK_MIX.volume,
      pan: config.pan ?? DEFAULT_TRACK_MIX.pan,
      muted: config.muted ?? false,
      soloed: config.soloed ?? false,
      panLaw: declaredPanLaw(config.panLaw),
    };
    this._pending = new Map(this._pending).set(trackId, { descriptor, mix });
    if (group) this._entryGroups.set(trackId, group);
    const entered = this._waitForEntry(trackId, adapterErrorRejects);
    // It goes into the arrangement played now: a swap before it enters ends
    // the call (the maintainer's choice, #848: capture it).
    this._endEntryOnSwap(trackId, entered);
    this._queueEntry(trackId);
    if (!signal) return entered;
    const settled = new AbortController();
    signal.addEventListener('abort', () => this._abortEntry(trackId, reasonOf(signal)), {
      signal: settled.signal,
    });
    return entered.finally(() => settled.abort());
  }
  /**
   * A queued track goes into the arrangement played when it was queued: when
   * that one is swapped out first, the track leaves the queue and its wait
   * rejects with the swap's AbortError (addTrack, a dropped file).
   */
  private _endEntryOnSwap(trackId: TrackId, entered: Promise<TrackId>): void {
    const settled = new AbortController();
    this._playSignal.addEventListener(
      'abort',
      (e) => this._abortEntry(trackId, reasonOf(e.target as AbortSignal)),
      { signal: settled.signal }
    );
    void entered.then(
      () => settled.abort(),
      () => settled.abort()
    );
  }
  /**
   * A track that has not entered leaves the queue and its wait rejects with
   * `reason` (D4). Nothing when it has entered already, or is gone.
   */
  private _abortEntry(trackId: TrackId, reason: unknown): void {
    if (!this._pending.has(trackId) || this._isEntered(trackId)) return;
    // Out of what is waiting; its id left in the queue enters nothing.
    const nextPending = new Map(this._pending);
    nextPending.delete(trackId);
    this._pending = nextPending;
    this._entryGroups.delete(trackId);
    this._settleEntry(trackId, reason);
    this.requestUpdate();
  }
  /**
   * Remove a track by id: its `<daw-track>` element is removed (the
   * MutationObserver does the rest), or, for a track with no element
   * (`addTrack`, a dropped file, an Undo), the track itself. One undo step.
   * While a handed-in arrangement is played the call acts on it alone: an
   * id `editor.tracks` does not list is refused with a warning (a page
   * track or a track of the editor's own arrangement is not removed), except
   * a track added through the editor (`addTrack()`, a dropped file) that
   * this arrangement's Undo took out, which is removed for good as on the
   * own arrangement; for an id it holds its track is removed. Such an
   * undone track of another arrangement (one handed in before) is refused
   * the same way while the own one is played. Warns when no track has the
   * id. Throws, changing nothing, while a take is on the track, as
   * `arrangement.removeTrack()` does.
   */
  removeTrack(trackId: TrackId): void {
    const trackEl = this._trackElements.get(trackId);
    // While a handed-in arrangement is played the call is on it alone
    // (maintainer, #966): an id it does not list is refused; one it holds is
    // removed from it.
    if (this._handedIn) {
      // A track of the arrangement played that its Undo took out (no page
      // element) is removed for good, as on the own arrangement.
      const undoneHere = !trackEl && this._enteredPlayed(trackId) && !this._isEntered(trackId);
      if (!this._listsTrack(trackId) && !undoneHere) {
        console.warn(
          '[dawcore] removeTrack: no track "' +
            trackId +
            '" in the arrangement played; nothing removed'
        );
        return;
      }
    }
    // A take is on it: refused before its element is touched, as the arrangement refuses it.
    const refusal = trackRemovalRefusal(this._arrangement, trackId);
    if (refusal) throw refusal;
    if (this._handedIn && this._isEntered(trackId)) {
      this._onTrackRemoved(trackId, true);
      return;
    }
    if (trackEl) {
      // The user's edit: one undo step, also through the observer (#994).
      if (this._inPage) this._editRemovals.add(trackEl);
      trackEl.remove();
      // Detached or refused, the MutationObserver takes no removal: remove the track here (#917).
      if (!this._inPage) this._removeTrackOfPage(trackId, true, this._presentClipIds());
    } else if (
      !this._pending.has(trackId) &&
      !this._isEntered(trackId) &&
      this._extras.has(trackId) &&
      this._enteredElsewhere(trackId)
    ) {
      // An element-less track an Undo took out of another arrangement (one
      // handed in before): its history is not the one played (#966).
      console.warn(
        '[dawcore] removeTrack: no track "' +
          trackId +
          '" in the arrangement played; nothing removed'
      );
    } else if (
      this._pending.has(trackId) ||
      this._extras.has(trackId) ||
      this._isEntered(trackId)
    ) {
      // File-dropped and undo-restored tracks have no DOM element.
      this._onTrackRemoved(trackId);
    } else {
      console.warn('[dawcore] removeTrack: no track found for id "' + trackId + '"');
    }
  }
  /**
   * Move a track to a 0-based position in the arrangement's order (every
   * track counts, those with no element too; `trackEl.index` and
   * `editor.tracks` give the positions). One undo step; no element moves.
   * `toIndex` is handed to the arrangement as given and checked first, also
   * for an id the arrangement does not hold: one that is not a whole number
   * throws its `TypeError` and moves nothing; a whole number past either end
   * moves the track to that end. An id the arrangement does not hold (a
   * track still waiting to enter included) then moves nothing, with a warning.
   */
  reorderTrack(trackId: TrackId, toIndex: number): void {
    const entered = this._isEntered(trackId);
    // The arrangement's order; no element moves (#848: the markup is the
    // starting declaration, order included). The index as given, checked by
    // the arrangement before it looks for the id (#1027); an id it does not
    // hold moves nothing there.
    this._arrangement.reorderTrack(trackId, toIndex);
    if (!entered) console.warn('[dawcore] reorderTrack: no track found for id "' + trackId + '"');
  }

  /**
   * @internal A grip's pointerdown, which may become the reorder drag of its track.
   * Refused while reordering is off (pointer events reach a disabled inner
   * button) and on a disconnected editor (its shadow root still has the
   * controls column; the drag would start on zero rects).
   */
  _beginTrackReorder(trackId: TrackId, e: PointerEvent, gripEl: HTMLElement): void {
    if (!this._inPage || !this.trackReordering) return;
    this._trackReorderDrag.onGrab(trackId, e, gripEl);
  }

  /** @internal A grip that leaves mid-drag cancels the drag it started (no pointerup reaches it). */
  _cancelTrackReorderFrom(gripEl: HTMLElement): void {
    this._trackReorderDrag.cancelFrom(gripEl);
  }

  /**
   * Change a track: the mix (one undo step, #843), the name (an undo step),
   * the render mode and spectrogram config (the editor's). The arrangement
   * is changed, never an element's attributes (#848): a `<daw-track>`'s
   * properties show the change. A track that has not entered yet gets it as
   * the value it enters with. When the playout adapter throws on the change,
   * every field is still applied and the change stands; each field it threw on
   * sends one `daw-error` (`operation: 'adapter'`, #1224).
   */
  updateTrack(trackId: TrackId, given: Partial<TrackConfig>, options?: UpdateTrackOptions): void {
    // A volume or pan the rules refuse is left out, with a warning, and the
    // other fields apply (#980): the same before and after the track entered.
    const partial = withValidNumbers(given, TRACK_NUMBERS, 'editor.updateTrack');
    if (!this._isEntered(trackId)) {
      this._updatePendingTrack(trackId, partial);
      return;
    }
    const mix: Partial<TrackMixerValues> = {
      volume: partial.volume,
      pan: partial.pan,
      muted: partial.muted,
      soloed: partial.soloed,
      ...(partial.panLaw !== undefined && { panLaw: declaredPanLaw(partial.panLaw) }),
    };
    this._writeMixFields(trackId, mix, options?.gesture);
    // An empty name is stored as it is given (#484); what is drawn for it is
    // `untitledTrack`. A name that is not a string is stored as ''.
    if (partial.name !== undefined) this._renameTrack(trackId, partial.name);
    if (partial.timebase !== undefined) {
      this._setTimebase(trackId, partial.timebase, 'editor.updateTrack');
    }
    this._updateTrackView(trackId, partial);
    this._adapterErrors.flush();
  }
  /** `updateTrack`'s fields that are the editor's own: the render mode and the spectrogram config. */
  private _updateTrackView(trackId: TrackId, partial: Partial<TrackConfig>): void {
    const extras = this._extras.get(trackId) ?? this._defaultExtras(trackId, this._arrangement);
    if (!extras) return;
    const renderMode =
      partial.renderMode === undefined
        ? undefined
        : drawnRenderMode(partial.renderMode, extras.kind);
    if (renderMode === undefined && partial.spectrogramConfig === undefined) return;
    const next: TrackExtras = {
      ...extras,
      ...(renderMode !== undefined && { renderMode }),
      ...(partial.spectrogramConfig !== undefined && {
        spectrogramConfig: partial.spectrogramConfig,
      }),
    };
    this._extras = new Map(this._extras).set(trackId, next);
    // One an Undo brought back is the editor's again.
    if (!this._handedIn) this._noteEntered(trackId, this._ownArrangement);
    if (next.renderMode !== extras.renderMode) this._renderModeChanged(extras.renderMode);
    if (next.spectrogramConfig !== extras.spectrogramConfig) {
      this._spectrogramController?.setTrackConfig(trackId, next.spectrogramConfig ?? null);
    }
  }
  /** `updateTrack` on a track waiting to enter: the values it will enter with. */
  private _updatePendingTrack(trackId: TrackId, partial: Partial<TrackConfig>): void {
    const pending = this._pending.get(trackId);
    if (!pending) {
      console.warn('[dawcore] updateTrack: no track found for id "' + trackId + '"');
      return;
    }
    if ('element' in pending) {
      // Before entry an element's properties are its declaration (P9).
      const el = pending.element;
      if (partial.name !== undefined) el.name = storedTrackName(partial.name);
      const timebase = declaredTimebase(partial.timebase, 'editor.updateTrack', el.kind);
      if (partial.timebase !== undefined && timebase !== undefined) el.timebase = timebase;
      if (partial.volume !== undefined) el.volume = partial.volume;
      if (partial.pan !== undefined) el.pan = partial.pan;
      if (partial.panLaw !== undefined) el.panLaw = partial.panLaw;
      if (partial.muted !== undefined) el.muted = partial.muted;
      if (partial.soloed !== undefined) el.soloed = partial.soloed;
      if (partial.renderMode !== undefined) el.renderMode = partial.renderMode;
      if (partial.spectrogramConfig !== undefined) el.spectrogramConfig = partial.spectrogramConfig;
      // No arrangement delivery carries a declaration change.
      this._notifyTrackControls();
      return;
    }
    const { descriptor, mix } = pending;
    const timebase =
      partial.timebase === undefined
        ? undefined
        : declaredTimebase(partial.timebase, 'editor.updateTrack', descriptor.kind);
    this._pending = new Map(this._pending).set(trackId, {
      descriptor: {
        ...descriptor,
        ...(partial.spectrogramConfig !== undefined && {
          spectrogramConfig: partial.spectrogramConfig,
        }),
        ...(partial.name !== undefined && { name: storedTrackName(partial.name) }),
        ...(timebase !== undefined && { timebase }),
        ...(partial.renderMode !== undefined && {
          renderMode: drawnRenderMode(partial.renderMode, descriptor.kind),
        }),
      },
      mix: {
        volume: partial.volume ?? mix.volume,
        pan: partial.pan ?? mix.pan,
        muted: partial.muted ?? mix.muted,
        soloed: partial.soloed ?? mix.soloed,
        panLaw: partial.panLaw !== undefined ? declaredPanLaw(partial.panLaw) : mix.panLaw,
      },
    });
    this._notifyTrackControls();
  }
  /**
   * Add a clip to a track (with or without an element) and resolve with its
   * id: an audio clip's once its audio has loaded (`daw-clip-ready`, before
   * its peaks are drawn; it enters the arrangement as a loading clip), a MIDI
   * clip's once it is in the arrangement. The track decides the kind: a field
   * of the other kind rejects the call. No clip element is created (#848). Not an undo step unless
   * `options.undoable` (#994). Rejects when it fails to load, is refused
   * (its kind, an overlap), or leaves the arrangement before it loads (a
   * removal, an Undo). A clip added while the editor is detached loads once
   * a fresh adapter is set.
   *
   * `options.signal` (#848): aborting it before the clip has loaded rejects
   * with its `reason` and removes the clip for good (no undo step); after it
   * has loaded it changes nothing. A signal already aborted rejects at once
   * and adds nothing. A swap of `editor.arrangement` rejects the call with an
   * `AbortError`; its loading clip stays in the arrangement swapped out.
   */
  addClip(trackId: TrackId, config: ClipConfig, options: EditorCallOptions = {}): Promise<ClipId> {
    // A bare signal where the options go (#1074): a rejection, as every other refusal here.
    try {
      refuseSignalAsOptions(options, 'addClip', 'addClip(trackId, config, { signal })');
    } catch (err) {
      return Promise.reject(err);
    }
    // null options are options not given (#1074), as in every loader.
    const opts = options ?? {};
    const callerSignal = opts.signal;
    if (callerSignal?.aborted) return Promise.reject(reasonOf(callerSignal));
    const pending = this._pending.get(trackId);
    if (!this._isEntered(trackId) && !pending) {
      return Promise.reject(
        new Error(
          'addClip: track "' +
            trackId +
            '" is not in the editor (an Undo took it out, the arrangement refused it, or no ' +
            'track has this id)'
        )
      );
    }
    // The track decides which kind of clip it is.
    const kind =
      this._trackKind(trackId) ??
      (pending && ('element' in pending ? pending.element.kind : pending.descriptor.kind)) ??
      'audio';
    const wrong = wrongFieldError(config, kind);
    if (wrong) return Promise.reject(new Error('addClip: ' + wrong.message));
    if (kind === 'audio' && !config.src) {
      return Promise.reject(
        new Error('addClip: config.src is required for a clip of an audio track: a URL to load')
      );
    }
    const clipDesc = clipDescriptorOf(config, kind, 'editor.addClip');
    const clipId = clipDesc.clipId;
    // Settled by daw-clip-ready / daw-clip-error for this clip; and, since a
    // clip that leaves the arrangement before its audio loads (a removal, an
    // Undo, its track removed) is never announced, rejected once it has been
    // in the arrangement and is gone (#917). Every way out removes all three
    // listeners.
    return new Promise<ClipId>((resolve, reject) => {
      let seen = false;
      // A clip whose audio is loaded already is ready during the arrangement
      // call that adds it (#1010). The call settles after that call returns:
      // when the playout adapter threw on it, it rejects with that error
      // (#1224), though the clip stands and is ready.
      let adding = false;
      let readyWhileAdding = false;
      // One controller for this call: its abort removes every listener.
      const call = new AbortController();
      const cleanup = () => {
        call.abort();
        this._awaitedClips.delete(clipId);
      };
      const ready = () => {
        if (adding) {
          readyWhileAdding = true;
          return;
        }
        cleanup();
        resolve(clipId);
      };
      this.addEventListener(
        'daw-clip-ready',
        (e: Event) => {
          if ((e as CustomEvent<DawClipIdDetail>).detail.clipId === clipId) ready();
        },
        { signal: call.signal }
      );
      this.addEventListener(
        'daw-clip-error',
        (e: Event) => {
          const detail = (e as CustomEvent<DawClipErrorDetail>).detail;
          if (detail.clipId !== clipId) return;
          cleanup();
          reject(detail.error instanceof Error ? detail.error : new Error(String(detail.error)));
        },
        { signal: call.signal }
      );
      // One arrangement, the one the clip goes into, subscribed to and read.
      const watched =
        pending && 'element' in pending && !this._isEntered(trackId)
          ? this._ownArrangement
          : this._arrangement;
      let settled = false;
      const isPresent = () => watched.getTracks().some((t) => t.clips.some((c) => c.id === clipId));
      const stopWatching = watched.subscribe((info) => {
        if (settled) return;
        // The arrangement removed it by itself (#859): its change says so.
        if (
          info.removedClips?.some(
            (c) => c.cause === 'noAudioLeft' && c.trackId === trackId && c.clipId === clipId
          )
        ) {
          settled = true;
          cleanup();
          reject(removedOnArrival(clipId));
          return;
        }
        if (isPresent()) {
          seen = true;
          // A MIDI clip has nothing to load: it is ready once it is there. A
          // microtask later, so that a clip another subscriber takes out in
          // the same change rejects the call instead.
          if (kind === 'midi') {
            queueMicrotask(() => {
              if (!settled && !call.signal.aborted && isPresent()) ready();
            });
          }
        } else if (seen) {
          // Gone. A change delivered before the one that added it can find it
          // gone already (an addClip from a handler of that change): the
          // changes still queued are delivered before a microtask runs, so
          // the removal that names it, if there is one, rejects first.
          queueMicrotask(() => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error('clip "' + clipId + '" was removed before its audio loaded'));
          });
        }
      });
      call.signal.addEventListener('abort', stopWatching);
      // That arrangement swapped out (D2): the call ends; the clip stays there.
      // A swap once the clip is ready (from a `daw-clip-ready` listener
      // during the call that adds it) is after the load: the call settles as
      // it would have.
      this._playSignals.signalOf(watched).addEventListener(
        'abort',
        (e) => {
          if (readyWhileAdding) return;
          cleanup();
          reject(reasonOf(e.target as AbortSignal));
        },
        { signal: call.signal }
      );
      // The caller's abort (D3): the clip goes for good, and the call rejects.
      // Once the clip is ready (also while the call that adds it runs, from a
      // `daw-clip-ready` listener) an abort changes nothing.
      callerSignal?.addEventListener(
        'abort',
        () => {
          if (readyWhileAdding) return;
          cleanup();
          this._discardAddedClip(trackId, clipId);
          reject(reasonOf(callerSignal));
        },
        { signal: call.signal }
      );
      this._awaitedClips.set(clipId, {
        trackId,
        reject: (error) => {
          cleanup();
          reject(error);
        },
      });
      if (this._isEntered(trackId)) {
        seen = true;
        adding = true;
        try {
          this._loadAndAppendClip(trackId, clipDesc, { undoable: opts.undoable === true });
        } finally {
          adding = false;
        }
        if (readyWhileAdding) {
          cleanup();
          resolve(clipId);
        }
      } else if (pending) {
        // It enters with its track.
        this._pending = new Map(this._pending).set(
          trackId,
          'element' in pending
            ? { ...pending, extraClips: [...pending.extraClips, clipDesc] }
            : {
                ...pending,
                descriptor: {
                  ...pending.descriptor,
                  clips: [...pending.descriptor.clips, clipDesc],
                },
              }
        );
      }
    });
  }
  /**
   * Remove a clip by its id, from whichever track holds it: its clip element
   * when there is one (the observer removes the clip, as `select.remove(i)`
   * removes an option), otherwise the clip itself, one undo step. Undo brings
   * the clip back with no element. While a handed-in arrangement is played
   * the call acts on it alone: a clip it does not hold is refused with a
   * warning, and a clip it holds is removed. No-op with a warning when there
   * is no such clip.
   *
   * A clip that an element declared and whose element the page has already taken
   * out of the editor (detached, or before the editor saw it go) goes as the
   * page's removal: for good, with no undo step (maintainer, 2026-12-14).
   * While a handed-in arrangement is played, which holds no clip of the
   * page's, the call is refused with a warning; the page's removal from the
   * own arrangement is made when the editor sees the element go.
   */
  removeClip(clipId: ClipId): void {
    if (!this._handedIn && this._pageRemovedClip(clipId)) {
      this._removeClipOfElement(clipId, false);
      this._releaseElementClipId(clipId);
      return;
    }
    const trackId = this._trackIdOfClip(clipId);
    if (trackId === undefined) {
      console.warn(
        '[dawcore] removeClip: no clip "' +
          clipId +
          (this._handedIn ? '" in the arrangement played' : '"') +
          '; nothing removed'
      );
      return;
    }
    const trackEl = this._trackElements.get(trackId);
    // While a handed-in arrangement is played the call is on it alone
    // (maintainer, #966): a track it does not list, or a clip its track does
    // not hold, is refused.
    if (this._handedIn) {
      if (!this._listsTrack(trackId)) {
        console.warn(
          '[dawcore] removeClip: no track "' +
            trackId +
            '" in the arrangement played; nothing removed'
        );
        return;
      }
      if (this._isEntered(trackId)) {
        const held = this._arrangement
          .getTracks()
          .some((t) => t.id === trackId && t.clips.some((c) => c.id === clipId));
        if (!held) {
          console.warn(
            '[dawcore] removeClip: no clip "' +
              clipId +
              '" in track "' +
              trackId +
              '" of the arrangement played; nothing removed'
          );
          return;
        }
        this._removeClipFromTrack(trackId, clipId, { arrangement: this._arrangement });
        return;
      }
    }
    const clipEl = trackEl ? clipElementsIn(trackEl).find((c) => c.clipId === clipId) : undefined;
    if (clipEl) {
      // The user's edit: one undo step, also through the observer (#994).
      if (this._inPage) this._editRemovedClipIds.add(clipId);
      clipEl.remove();
      // Detached, the MutationObserver takes no removal: remove the clip here, from
      // the track that holds it (after an Undo of a move, not the track
      // whose element holds its clip element).
      if (!this._inPage && this._isEntered(trackId)) {
        this._removeClipFromTrack(this._clipHolderId(trackId, clipId), clipId);
        // No observer will release it: an Undo brings the clip back with no
        // element, which a later removeClip() removes as the user's edit.
        this._releaseElementClipId(clipId);
      }
      return;
    }
    if (this._isEntered(trackId)) {
      this._removeClipFromTrack(trackId, clipId);
      return;
    }
    // A clip addClip() gave a track that has not entered yet.
    const pending = this._pending.get(trackId);
    if (pending) {
      const without = (clips: DeclaredClipDescriptor[]) => clips.filter((c) => c.clipId !== clipId);
      this._pending = new Map(this._pending).set(
        trackId,
        'element' in pending
          ? {
              ...pending,
              extraClips: without(pending.extraClips) as DeclaredDropClipDescriptor[],
            }
          : {
              ...pending,
              descriptor: { ...pending.descriptor, clips: without(pending.descriptor.clips) },
            }
      );
      this._rejectAwaitedClips(
        (id) => id === clipId,
        new Error('the clip was removed before it loaded')
      );
    }
  }
  /** A clip that an element declared and whose element is no longer in the editor. */
  private _pageRemovedClip(clipId: ClipId): boolean {
    if (!this._elementClipIds.has(clipId)) return false;
    return !this._ownChildren<ClipElement>(CLIP_ELEMENT_SELECTOR).some((c) => c.clipId === clipId);
  }
  /**
   * The track `removeClip()` takes a clip from: the track whose element holds
   * its clip element (also after an Undo of a move, when another track holds
   * the clip), else the track of the arrangement played that holds it, else
   * the track still waiting to enter that `addClip()` gave it. While a
   * handed-in arrangement is played, only that arrangement is looked at: the
   * page's elements and the waiting tracks are the own arrangement's.
   */
  private _trackIdOfClip(clipId: ClipId): TrackId | undefined {
    if (!this._handedIn) {
      for (const [trackId, el] of this._trackElements) {
        const owns = clipElementsIn(el).some((c) => c.clipId === clipId);
        if (owns) return trackId;
      }
    }
    const holder = this._arrangement.getTracks().find((t) => t.clips.some((c) => c.id === clipId));
    if (holder) return holder.id;
    if (this._handedIn) return undefined;
    for (const [trackId, pending] of this._pending) {
      const clips = 'element' in pending ? pending.extraClips : pending.descriptor.clips;
      if (clips.some((c) => c.clipId === clipId)) return trackId;
    }
    return undefined;
  }
  /**
   * Change a clip's position (start/duration/offset), gain, name, fades
   * (`fadeIn`, `fadeOut`, `fadeInType`, `fadeOutType`) or MIDI fields
   * (`midiNotes`, `midiChannel`, `midiProgram`): one undo step on the
   * arrangement (#848; a clip still loading changes its loading clip). Only
   * the fades named change: a type keeps its fade's length, a length keeps
   * its fade's type, and a type needs a fade (given where that fade has no
   * length, with none in the same call, it is ignored with a warning). A
   * clip element's properties show the change, its attributes do not.
   *
   * Re-decoding (changing `src`) is not supported via this method — remove and
   * re-add the clip instead.
   */
  updateClip(clipId: ClipId, given: Partial<ClipConfig>): void {
    const track = this._arrangement.getTracks().find((t) => t.clips.some((c) => c.id === clipId));
    if (!track) {
      console.warn('[dawcore] updateClip: no clip "' + clipId + '"; nothing changed');
      return;
    }
    const kind = trackKind(track);
    const wrong = wrongFieldError(given, kind);
    if (wrong) {
      console.warn(
        '[dawcore] updateClip: clip "' + clipId + '": ' + wrong.message + '; nothing changed'
      );
      return;
    }
    // A number field the rules refuse is left out, with a warning (#980).
    const valid = validClipFields(given, kind === 'midi', 'editor.updateClip');
    // What the clip is made of cannot change, and a field that is undefined is not given.
    const { src: _src, peaksSrc: _peaksSrc, ...fields } = valid;
    const change = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined)
    ) as ClipChange;
    this._requestClipChange(track.id, clipId, change);
  }
  // --- Playback ---
  /**
   * Start playback, optionally seeking to `startTime` first. When `endTime`
   * is provided, playback stops at that time (selection playback;
   * `playActive()` plays an annotation through the editor's own path, which a
   * Pause and a Play carry on). With no arguments it plays from the cursor
   * with no end, also while a selection is highlighted: `togglePlayPause()`
   * is what plays the selection.
   * While a take runs this is how an overdub's playback starts: from the
   * cursor, and a second play, or one from anywhere else, does nothing (#1294).
   * Before the first ready (`canPlay` false) it does nothing and queues
   * nothing (#1203); wait for `daw-ready`.
   * The promise resolves when no play waits any more: it has started, was
   * cancelled or was refused. A play that takes its place is waited for too.
   * It never rejects: `daw-error` says why a play did not start.
   */
  async play(startTime?: number, endTime?: number): Promise<void> {
    if (!this._mayAskToPlay()) return;
    this._settleRestingDrag();
    // `null` is not given, as everywhere.
    this._playback.send({ type: 'play', from: startTime ?? undefined, end: endTime ?? undefined });
    return this._playback.settled();
  }
  /**
   * @internal `<daw-annotation-track>`'s `playActive()` (#1082). With the
   * track's continuous play off this is a play OF the annotation: it ends at
   * the annotation's end, and a Pause followed by a Play from the cursor
   * carries it on to that end, as in the React editor (#1080). With it on, a
   * plain play from the annotation's start.
   */
  async _playAnnotation(track: AnnotationPlayTrack, annotation: AnnotationData): Promise<void> {
    if (!this._mayAskToPlay()) return;
    this._settleRestingDrag();
    const { id, start, end } = annotation;
    this._playback.send({ type: 'playAnnotation', annotation: { track, id }, start, end });
    return this._playback.settled();
  }
  /**
   * @internal `<daw-annotation-track>`'s `continuousPlay` switched on (#1271):
   * a play of an annotation of that track loses its end and goes on, as in the
   * React editor. Switching it off leaves playback alone.
   */
  _onAnnotationContinuousPlay(_track: AnnotationPlayTrack): void {
    this._playback.send({ type: 'continuousPlayChanged' });
  }
  /**
   * Whether a play can be asked for. With neither an adapter nor an engine
   * there is nothing that could play later: reported at once, and nothing waits.
   */
  private _mayAskToPlay(): boolean {
    if (this._externalAdapter || this._engine) return !this._refusePlayBeforeReady();
    const error = new Error(noAdapterError());
    console.warn('[dawcore] Playback failed (play): ' + String(error));
    this.dispatchEvent(
      new CustomEvent<DawErrorDetail>('daw-error', {
        bubbles: true,
        composed: true,
        detail: { operation: 'play', error },
      })
    );
    return false;
  }
  /** @internal Whether a play asked for now is before the first ready, and so
   *  does nothing; says so once, in development. */
  _refusePlayBeforeReady(): boolean {
    if ((!this._externalAdapter && !this._engine) || this.canPlay) return false;
    if (!this._warnedPlayBeforeReady) {
      try {
        if (process.env.NODE_ENV !== 'production') {
          this._warnedPlayBeforeReady = true;
          console.warn(
            '[dawcore] play() was called before the editor was ready and did nothing: ' +
              'playback starts once the editor is ready. Wait for `canPlay` or the ' +
              '`daw-ready` event before calling play().'
          );
        }
      } catch {
        // No `process` (no bundler): a production page.
      }
    }
    return true;
  }
  /**
   * Pause playback. A take cannot be paused: while one runs this ends and
   * saves it and stops playback, as `stop()` does (maintainer, #1294).
   */
  pause() {
    this._playback.send({ type: 'pause' });
  }
  /** Stop playback. A running take ends and is saved, and one that is still
   *  starting is cancelled (#1294). */
  stop() {
    this._settleRestingDrag();
    this._playback.send({ type: 'stop' });
  }
  /**
   * Toggle between play and pause: what Space and `<daw-play-pause-button>`
   * do. While nothing plays, a highlighted selection plays to its end (from
   * the cursor when that is inside it) unless looping is on; otherwise it
   * plays from the cursor, as `play()`. While a play waits for the audio it is
   * `pause()`, which cancels it. As the React editor's Play button.
   * During a take it is `stop()`: the take ends and is saved (#1294).
   */
  togglePlayPause() {
    const isAskingToPlay =
      !isPlayingOrStarting(this._playback.getSnapshot()) && !this._playheadHeld;
    if (isAskingToPlay && !this._mayAskToPlay()) return;
    this._settleRestingDrag();
    this._playback.send({ type: 'toggle' });
  }

  /** Move the cursor, and what plays or waits to, to `time`. Also before there is an engine. */
  seekTo(time: number) {
    this._seek(time);
  }

  /** @internal `seekTo()`, and a click on the timeline. */
  _seek(target: number): void {
    // One that is refused leaves a press or a drag as it is.
    if (Number.isFinite(target) && !this._playheadHeld) this._dragCursor = null;
    this._playback.send({ type: 'seek', to: target });
  }

  /** @internal A clip or a track is dragged. */
  get _isPointerDragging(): boolean {
    return this._clipPointer.isDragging || this._trackReorderDrag.isActive;
  }

  /**
   * A clip or track drag is in progress, or a clip key is held: undo and redo
   * do nothing until it ends (#848). A drag counts once its pointer has moved past the drag
   * threshold (or a finger has held); annotation drags do not count (annotations are not in the
   * undo history).
   */
  get _dragInProgress(): boolean {
    return this._isPointerDragging || this._clips.isHeld;
  }

  /**
   * Cancel every drag in progress, as a `pointercancel` would. Returns whether
   * one was. A clip or annotation press that has not moved is not a drag and
   * is left alone, unless `includePresses` (the editor's disconnect, which
   * ends every pointer interaction).
   */
  _cancelDrags(includePresses = false): boolean {
    let cancelled = false;
    // Each cancel runs also when another throws; the first error is thrown
    // once all have run (#1224).
    const errors: unknown[] = [];
    const attempt = (cancel: () => boolean) => {
      try {
        cancelled = cancel() || cancelled;
      } catch (err) {
        errors.push(err);
      }
    };
    if (includePresses) {
      // A press on a grip that is no drag yet too.
      this._trackReorderDrag.cancel();
      // Every press, a seek or selection press included: its listeners are
      // also on the window, which an editor outside the page still hears.
      attempt(() => this._pointer.cancelPress());
    } else if (this._clipPointer.isDragging) {
      attempt(() => this._pointer.cancelClipDrag());
    }
    if (this._trackReorderDrag.isActive) {
      attempt(() => {
        this._trackReorderDrag.cancel();
        return true;
      });
    }
    const annotation = this._annotationDrag;
    if (includePresses ? annotation.isActive : annotation.isDragging) {
      attempt(() => {
        annotation.cancel();
        return true;
      });
    }
    if (errors.length > 0) throw errors[0];
    return cancelled;
  }

  /**
   * Escape during a drag cancels it and does nothing else: the default is
   * prevented, so `<daw-keyboard-shortcuts>` (core's `handleKeyboardEvent`)
   * does not also stop playback. No `stopPropagation`: an app's own listener
   * can read `defaultPrevented`.
   */
  private _onDragEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    if (this._cancelDrags()) e.preventDefault();
  };

  /**
   * Undo the last edit. Does nothing while a drag is in progress. When the
   * playout adapter throws on it, the Undo stands and the error is sent with
   * `daw-error` (`operation: 'adapter'`, #1224). The history is the
   * arrangement's, which outlives its engine, so the arrangement is undone
   * with or without an engine (no adapter yet, or after a reparent), as
   * React's Undo does (#1243); an engine hears of it through the arrangement.
   */
  undo(): void {
    if (this._dragInProgress) return;
    this._abortAppTransaction();
    const arrangement = this._arrangement;
    this._callPastAdapter(arrangement, 'undoing', () => arrangement.undo());
  }

  /** Redo the last undone edit. Does nothing while a drag is in progress. As `undo()`, also without an engine and past an adapter that throws. */
  redo(): void {
    if (this._dragInProgress) return;
    this._abortAppTransaction();
    const arrangement = this._arrangement;
    this._callPastAdapter(arrangement, 'redoing', () => arrangement.redo());
  }
  /**
   * An Undo or a Redo first aborts the app's open transaction (the
   * arrangement's rule). Run here as its own call, so an adapter that throws
   * on the abort is reported as the abort and the step still runs (#1224).
   */
  private _abortAppTransaction(): void {
    const arrangement = this._arrangement;
    if (arrangement.inTransaction !== true) return;
    this._callPastAdapter(arrangement, 'the open transaction was aborted', () =>
      arrangement.abortTransaction()
    );
  }

  /** Whether undo is available: the arrangement's, with or without an engine. */
  get canUndo(): boolean {
    return this._arrangement.canUndo;
  }

  /** Whether redo is available: the arrangement's, with or without an engine. */
  get canRedo(): boolean {
    return this._arrangement.canRedo;
  }

  /** Split the clip under the playhead on the selected track, where the playhead
   *  is drawn and heard: `currentTime` runs ahead of it while playing. */
  splitAtPlayhead(): boolean {
    return performSplitAtPlayhead({
      selectedTrackId: this._selectedTrackId,
      playheadTime:
        this.isPlaying && this._engine ? this._engine.getAudibleTime() : this.currentTime,
      engine: this._engine,
      dispatchEvent: (e: Event) => this.dispatchEvent(e),
      editPastAdapter: (edit: () => void) => this._editPastAdapter('splitting a clip', edit),
    });
  }

  // --- Recording ---
  recordingStream: MediaStream | null = null;
  get currentTime(): number {
    const state = this._playback.getSnapshot();
    if (state.kind === 'playing' && this._engine) return this._engine.getCurrentTime();
    return this._dragCursor ?? state.cursor;
  }
  /** Read-only: whether playback is running (HTMLMediaElement-adjacent). */
  get isPlaying(): boolean {
    return shownPhase(this._playback.getSnapshot()) === 'playing';
  }
  /**
   * Read-only: a play was paused and not stopped since (#726). `false` while
   * playing, and after a stop, the end of a bounded play or before any play.
   * A seek while paused stays paused. `<daw-stop-button>` starts from it.
   */
  get isPaused(): boolean {
    return shownPhase(this._playback.getSnapshot()) === 'paused';
  }
  /**
   * Read-only: a play was asked for and waits for the audio context
   * (`daw-starting`). `pause()` and `stop()` cancel it.
   */
  get isStarting(): boolean {
    return this._playback.getSnapshot().kind === 'starting';
  }
  /** Read-only: total content duration in seconds. */
  get duration(): number {
    return this._duration;
  }
  /** Read-only: a take is starting, recording or being saved; one the page
   *  added itself (`arrangement.addTake()`) counts (#1294). */
  get isRecording(): boolean {
    return this._playheadHeld || this._recordingController.isRecording;
  }
  /** End and save the take, and stop the playback that runs with it. */
  stopRecording(): Promise<void> {
    return this._recordingController.stopRecording();
  }
  _addRecordedClip(
    trackId: TrackId,
    buf: AudioBuffer,
    start: number,
    duration: number,
    offset = 0,
    clipName?: string,
    take?: SavedTake
  ): Promise<void> {
    return addRecordedClip(this, trackId, buf, start, duration, offset, clipName, take);
  }
  // --- RecordingHost bridge methods for cross-context worklet support ---
  // These delegate to the adapter's context type (native or standardized-audio-context).
  // The RecordingController calls these when available, falling back to native APIs.

  addWorkletModule(url: string): Promise<void> {
    return (
      this._externalAdapter?.addWorkletModule?.(url) ??
      this.audioContext.audioWorklet.addModule(url)
    );
  }

  createAudioWorkletNode(name: string, options?: AudioWorkletNodeOptions): AudioWorkletNode {
    return (
      this._externalAdapter?.createAudioWorkletNode?.(name, options) ??
      new AudioWorkletNode(this.audioContext, name, options)
    );
  }

  createMediaStreamSource(stream: MediaStream): MediaStreamAudioSourceNode {
    return (
      this._externalAdapter?.createMediaStreamSource?.(stream) ??
      this.audioContext.createMediaStreamSource(stream)
    );
  }

  async startRecording(stream?: MediaStream, options?: RecordingOptions): Promise<void> {
    const s = stream ?? this.recordingStream;
    const targetId = options?.trackId ?? this._selectedTrackId;
    // Before the refusals below: their daw-recording-error would reset the transport
    // buttons while the running take goes on.
    if (this._recordingController.refusesStart(targetId)) return;
    // Engine's rule, as in the React hook: not without a track, not before the
    // first ready (#1203), not while the playlist plays or is about to (#1294), not on a track the arrangement does not hold, not on a MIDI
    // track (#756), not over a clip whose audio is not loaded. Then core's: not without
    // a stream that is live.
    const error = takeRefusal(this._arrangement, targetId) ?? microphoneRefusal(s);
    if (!targetId || !s || error) {
      console.warn('[dawcore] startRecording: ' + String(error?.message));
      this.dispatchEvent(
        new CustomEvent<DawRecordingErrorDetail>('daw-recording-error', {
          bubbles: true,
          composed: true,
          detail: { trackId: targetId || null, error },
        })
      );
      if (error) announceFailure(this._arrangement, { what: 'recording', error });
      return;
    }
    await this._recordingController.startRecording(s, { ...options, trackId: targetId });
  }

  /** Live-recording preview left/width. Beats mode uses the same tick-space
   * math as finalized clips — the sample÷renderSpp path is ceil-quantized,
   * so the take would visibly jump sideways on finalization (drift grows
   * with distance from t=0; CLAUDE.md live-preview parity invariant). */
  private _previewPosition(
    /** Where the take starts, in seconds. */
    startSec: number,
    /** The samples of it heard so far, at the editor's rate. */
    audibleSamples: number
  ): { left: number; width: number } {
    const sr = this.effectiveSampleRate;
    if (this.scaleMode === 'beats') {
      const startTick = this._secondsToTicks(startSec);
      const endTick = this._secondsToTicks(startSec + audibleSamples / sr);
      const left = Math.round(startTick / this.ticksPerPixel);
      return { left, width: Math.round(endTick / this.ticksPerPixel) - left };
    }
    const renderSpp = this._renderSpp;
    return {
      left: Math.floor(Math.round(startSec * sr) / renderSpp),
      width: Math.floor(audibleSamples / renderSpp),
    };
  }

  /** The steps of a running take under a changing tempo, where its clip will be,
   *  in its peaks without the `skipped` first ones. */
  private _takeSegments(rs: ReadonlyRecordingSession, skipped: number): ClipSegment[] {
    const { captureSampleRate: rate, peaksScale: scale, latencySamples: late } = rs;
    const played = { start: rs.start, offset: 0, duration: (rs.totalSamples - late) / rate };
    const partOfPeak = late / scale - skipped;
    return this._tempoSegments(played, { rate, scale }).map((segment) => ({
      ...segment,
      start: segment.start + partOfPeak,
      end: segment.end + partOfPeak,
    }));
  }

  private _renderRecordingPreview(trackId: TrackId, chH: number) {
    const rs = this._recordingController.getSession(trackId);
    if (!rs) return '';
    // What the clip will have before its offset (a count-in, the latency) is not drawn.
    // Position stays at the take's start (same as finalized clip).
    // Counted at the editor's rate: another than the take's once an adapter on
    // a context of another rate is set during it.
    const viewRate = this.effectiveSampleRate;
    const takenSamples = Math.floor((rs.totalSamples * viewRate) / rs.captureSampleRate);
    const lateSamples = latencySamples(rs.latency, viewRate);
    const audibleSamples = takenSamples - lateSamples;
    if (audibleSamples <= 0) return '';
    const renderSpp = this._renderSpp;
    const peaksRate = rs.captureSampleRate;
    // Of the peaks there are: cut for the zoom of the last audio that came.
    const lineZoom = sampleLineZoom(rs.peaksScale, this._exactSpp, viewRate, peaksRate);
    // As the React editor's preview: the whole samples of the latency, at the
    // rate of what is drawn.
    const tempo = this._hasTempoSegments;
    const skippedPeaks =
      tempo || lineZoom
        ? Math.floor(rs.latencySamples / rs.peaksScale)
        : Math.floor(lateSamples / renderSpp);
    const peaks =
      tempo || lineZoom
        ? rs.peaks
        : fitTakePeaks(rs.peaks, {
            samples: rs.totalSamples,
            bits: rs.bits,
            samplesPerPixel: renderSpp,
            viewRate,
            peaksRate,
          });
    // Beats mode's box is at the zoom before it was rounded up for the bars.
    const bars = Math.floor((peaks[0]?.length ?? 0) / 2) - skippedPeaks;
    const stretch = renderSpp / this._exactSpp;
    let segments: ClipSegment[] | undefined;
    if (tempo) {
      segments = this._takeSegments(rs, skippedPeaks);
    } else if (!lineZoom && stretch !== 1) {
      segments = [{ start: 0, end: bars, pixelStart: 0, pixelEnd: bars * stretch }];
    }
    const { left, width: w } = this._previewPosition(rs.start, audibleSamples);
    // Same container + header chrome as finalized clips so the take reads as
    // a clip WHILE it's being captured, and the waveforms sit at the same
    // vertical offset they'll have after finalization. The container's width
    // stays in sync with the growing take: the RecordingController calls
    // requestUpdate() whenever the preview grows a pixel (overflow:hidden on
    // .clip-container would otherwise clip the live canvas growth).
    const hdrH = this.clipHeaders ? this.clipHeaderHeight : 0;
    // Under mono the mix of the take's channels (core's), as it is drawn once
    // it is a clip, and as the React editor's preview draws it.
    const shown = this.mono && peaks.length > 1 ? [mixPeaksToMono(peaks, rs.bits)] : peaks;
    const height = hdrH + chH * shown.length;
    return html`<div
      class="clip-container recording-preview"
      style="left:${left}px;top:0;width:${w}px;height:${height}px;"
    >
      ${hdrH > 0
        ? html`<div class="clip-header" style="height:${hdrH}px;" data-track-id=${trackId}>
            <span>${recordingPreviewName(rs.clipName)}</span>
          </div>`
        : ''}
      ${shown.map((chPeaks, ch) => {
        // Slice peaks to skip latency prefix (2 entries per peak: min/max)
        const slicedPeaks = skippedPeaks > 0 ? chPeaks.slice(skippedPeaks * 2) : chPeaks;
        return html`
          <daw-waveform
            data-recording-track=${trackId}
            data-recording-channel=${ch}
            style="position:absolute;left:0;top:${hdrH + ch * chH}px;"
            .peaks=${slicedPeaks}
            .lineSamplesPerPixel=${lineZoom}
            .length=${w}
            .waveHeight=${chH}
            .barWidth=${this.barWidth}
            .barGap=${this.barGap}
            .roundedBars=${this.roundedBars}
            .visibleStart=${this._viewport.visibleStart}
            .visibleEnd=${this._viewport.visibleEnd}
            .originX=${left}
            .segments=${segments}
          ></daw-waveform>
        `;
      })}
    </div>`;
  }
  // --- Playback animation (single RAF loop: playhead + daw-timeupdate) ---
  /** Convert playback seconds to a timeline pixel offset for the active mode. */
  private _timeToPixels = (time: number): number => {
    if (this.scaleMode === 'beats') {
      return this._secondsToTicks(time) / this.ticksPerPixel;
    }
    return (time * this.effectiveSampleRate) / this.samplesPerPixel;
  };

  _startPlayhead() {
    if (!this._engine) return;
    const engine = this._engine;
    // engine.getAudibleTime(): while playing, engine time minus hardware DAC
    // latency (outputLatency) and scheduler lookahead (0.1s on Tone-backed
    // adapters, 0 native), held at the play-start position during the
    // pre-roll window. Without the subtraction the playhead leads audio by
    // ~100ms with the Tone adapter.
    this._playbackAnimation.start(() => {
      // Its end is the engine's `stop` event; this is the fallback for an
      // adapter that does not report the end of a play itself.
      if (this._playback.reached(engine.getCurrentTime())) return this.currentTime;
      // No stop at the end of the audio: playback rolls on until Stop, and
      // the timeline is drawn ahead of the playhead (#851).
      this._followPlayheadReach(engine.getCurrentTime());
      return engine.getAudibleTime();
    });
  }
  /** @internal Run or rest the playhead as the play state says. */
  _followPlayState(): void {
    const state = this._playback.getSnapshot();
    const drawn = this._drawnPlay;
    this._drawnPlay = state;
    // What a drag at rest has drawn is over once something else places the cursor.
    if (state.kind !== drawn.kind || state.cursor !== drawn.cursor) this._dragCursor = null;
    if (state.kind === 'playing') {
      if (drawn.kind !== 'playing') this._startPlayhead();
    } else if (drawn.kind === 'playing' || this.currentTime !== this._drawnRest) {
      this._stopPlayhead();
    }
  }
  _stopPlayhead() {
    // Resting playhead displays the raw position — latency compensation is a
    // playback-time concept (Transport scheduling vs audible output). A
    // seeked/stopped/paused cursor shows exactly the commanded position.
    const visualTime = this.currentTime;
    this._drawnRest = visualTime;
    this._followPlayheadReach(visualTime);
    this._playbackAnimation.stop(visualTime);
  }
  private _getPlayhead(): DawPlayheadElement | null {
    return this.shadowRoot?.querySelector('daw-playhead') as DawPlayheadElement | null;
  }

  /** True when the ruler header band should be rendered (and its selector is
   *  valid). The editor always fills its area, empty or not (#851). */
  private get _showRuler(): boolean {
    return this.timescale;
  }

  /**
   * `<daw-track>` elements the page moved (one MutationObserver batch): each
   * is placed after the arrangement track of the nearest `<daw-track>` before
   * it, in DOM order, as one undo step (#848 P13). Elements whose track is
   * not in the arrangement are left alone (a queued one enters at its DOM
   * position). The arrangement's own order changes (an Undo) move no element.
   * The elements declare the editor's own arrangement: while the app's is
   * played, a page move reorders the own one, as a page removal removes there
   * (#966).
   */
  private _placeMovedTracks(movedIds: ReadonlySet<TrackId>): void {
    const els = [...this.querySelectorAll('daw-track')] as DawTrackElement[];
    const arrangement = this._ownArrangement;
    const entered = new Set(arrangement.getTracks().map((t) => t.id));
    const moved = els.filter((el) => movedIds.has(el.trackId) && entered.has(el.trackId));
    if (moved.length === 0) return;
    // Joined, not replaced, when the app has a transaction open (review of #995).
    const own = arrangement.inTransaction !== true;
    if (own) arrangement.beginTransaction();
    try {
      for (const el of moved) {
        const others = arrangement
          .getTracks()
          .map((t) => t.id)
          .filter((id) => id !== el.trackId);
        // The index it already has changes nothing.
        arrangement.reorderTrack(el.trackId, entryIndex(els, el.trackId, others));
      }
    } finally {
      if (own) arrangement.commitTransaction();
    }
  }
  /**
   * The `<daw-track>` elements the page moved while the editor was out of the
   * page, or in the task that took it out (#992): placed as a move in the
   * page is. Only the page's own moves are in the records, so an order the
   * arrangement got otherwise (an Undo, `reorderTrack()`) stays. A registered
   * element that was added had left before, in this batch or an earlier one:
   * out of the page, a removal waits for the next connect. A clip element put
   * back is the page's again: a `removeClip()` mark on it is read and gone.
   */
  private _placeTracksMovedAway(mutations: readonly MutationRecord[]): void {
    const movedIds = new Set<string>();
    for (const { addedNodes } of mutations) {
      for (const node of addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        for (const el of [node, ...clipElementsIn(node)]) {
          if (!isClipElement(el) || !this._ownsChild(el)) continue;
          this._takeClipEditRemoval(el);
        }
        for (const el of [node, ...node.querySelectorAll('daw-track')]) {
          // By the element, not its id alone: a <daw-track-controls> has a trackId too.
          const { trackId } = el as Partial<DawTrackElement>;
          if (trackId === undefined || this._trackElements.get(trackId) !== el) continue;
          if (!this._ownsChild(el)) continue;
          movedIds.add(trackId);
          // A removeTrack() mark the page undid by putting it back: read and gone.
          this._editRemovals.delete(el);
        }
      }
    }
    if (movedIds.size > 0) this._placeMovedTracks(movedIds);
  }

  /**
   * The rows, in the arrangement's order (#848): each track's loaded clips
   * (the engine's projection, with the current mix) and the clips still loading.
   */
  private _getOrderedTracks(): Array<[string, ClipTrack, LoadingClip[]]> {
    const rows: Array<[string, ClipTrack, LoadingClip[]]> = [];
    // A refused editor draws its empty shell (maintainer, #1226).
    if (this._refused) return rows;
    for (const track of this._arrangement.getTracks()) {
      const loaded = loadedTrack(
        track,
        this._mixOf(track.id),
        this._arrangement.recordingTrackIds.has(track.id)
      );
      rows.push([track.id, loaded, track.clips.filter(isLoadingClip)]);
    }
    return rows;
  }
  /**
   * How many channels a clip is drawn with (core's `drawnChannelCount`, as in
   * the React editor): its waveform's and its spectrogram's rows and the
   * spectrogram's mono mix. A loaded clip's from its audio and the peaks file
   * (`PeaksFiles`) or its own peaks, known before its peaks are there; a
   * loading clip's from its own peaks or its `.dat`.
   */
  private _drawnChannels(clip: TrackClip | LoadingClip) {
    const source = isLoadingClip(clip) ? undefined : peaksSourceOf(clip);
    if (source) return this._peakPipeline.drawnChannels(source, this.mono);
    return this._peaksFiles.loadingDrawnChannels(clip, this.mono);
  }
  /**
   * A clip still loading: a placeholder box where its length is known, with
   * its `.dat` peaks when they came, drawn failed when its source failed. Its
   * header carries no clip id, so it cannot be dragged. Only the body below
   * the header is dimmed: the header is text, and dimmed it falls under
   * 4.5:1 (#1110).
   */
  private _renderPlaceholder(
    clip: LoadingClip,
    row: { track: ClipTrack; trackId: TrackId; trackHeight: number; descriptor?: RowInfo },
    tabStopId: ClipId | null
  ) {
    const seconds = this._peaksFiles.loadingSeconds(clip);
    if (seconds === null) return '';
    const option = this._clipOption(clip, row.track, tabStopId);
    const sr = this.effectiveSampleRate;
    const spp = this._renderSpp;
    const startSec = clip.start ?? 0;
    const { clipLeft: left, width } = this._clipBox(
      { start: startSec, duration: seconds },
      sr,
      spp
    );
    const failed =
      this._arrangement.sources.getSnapshot().sources.get(clip.src)?.status === 'failed';
    const peakData = this._peaksFiles.preview(clip.id);
    const hdrH = this.clipHeaders ? this.clipHeaderHeight : 0;
    const chH = this.waveHeight;
    return html`<div
      class="clip-container placeholder ${failed ? 'failed' : ''}"
      style="left:${left}px;top:0;width:${width}px;height:${row.trackHeight}px;"
      data-clip-id=${clip.id}
      data-clip-option=${option ? clip.id : nothing}
      role=${option ? 'option' : nothing}
      aria-label=${option?.label ?? nothing}
      aria-selected=${option ? String(option.isSelected) : nothing}
      tabindex=${option?.tabIndex ?? nothing}
    >
      ${hdrH > 0
        ? html`<div
            class="clip-header"
            style="height:${hdrH}px;"
            aria-hidden=${option ? 'true' : nothing}
          >
            ${clipHeaderName(
              shownClipName(
                clip.name,
                row.descriptor?.name,
                this._trackControlStrings().untitledTrack
              )
            )}
          </div>`
        : ''}
      <div class="placeholder-body" style="top:${hdrH}px;">
        ${(peakData ? drawnRows(this._drawnChannels(clip), peakData.data) : []).map(
          (chPeaks, chIdx) =>
            html`<daw-waveform
              style="position:absolute;left:0;top:${chIdx * chH}px;"
              .peaks=${chPeaks}
              .lineSamplesPerPixel=${peakData?.lineSamplesPerPixel}
              .length=${peakData?.length ?? width}
              .waveHeight=${chH}
              .barWidth=${this.barWidth}
              .barGap=${this.barGap}
              .roundedBars=${this.roundedBars}
              .visibleStart=${this._viewport.visibleStart}
              .visibleEnd=${this._viewport.visibleEnd}
              .originX=${left}
            ></daw-waveform>`
        )}
        ${
          /* Inside the body, so a loading clip's fades are dimmed with it, as
             React's are inside its ChannelsWrapper. */
          this._clipFades(
            {
              start: startSec,
              duration: seconds,
              fadeIn: clip.fadeIn,
              fadeOut: clip.fadeOut,
              gain: clip.gain,
            },
            0,
            row.trackHeight - hdrH
          )
        }
      </div>
      ${option?.isSelected ? SELECTED_CLIP_MARK : nothing}
    </div>`;
  }

  /** A clip's fade drawings below its header, `height` px tall, while `fades` is on. */
  private _clipFades(clip: ClipFadeSource, top: number, height: number) {
    return this.fades ? renderClipFades(this, clip, top, height) : nothing;
  }

  /**
   * A row is the track's `slot="controls"` content while its `<daw-track>` is
   * live, a direct child of the editor (`assign()` slots only the host's
   * children) and has content; else the strip (#484).
   */
  private _hasCustomRow(trackId: TrackId): boolean {
    const trackEl = this._trackElements.get(trackId);
    if (!trackEl || this._trackLinkState(trackId) !== 'live' || !hasControlsContent(trackEl)) {
      return false;
    }
    if (trackEl.parentNode === this) return true;
    // Gone from the editor (removed or moved out in the task of this render,
    // before the child observer runs): no row of its own, and no warning.
    if (!this.contains(trackEl)) return false;
    warnOnce(
      this,
      '[dawcore] <daw-track> "' +
        (trackEl.name || 'Untitled') +
        '" has slot="controls" content but is not a direct child of <daw-editor>: it keeps the built-in strip (a custom row needs the <daw-track> directly inside the editor)'
    );
    return false;
  }
  /**
   * One row of the controls column: the strip, or a slot for the track's own
   * content (#484). One wrapper template for both kinds, so a row that
   * switches kind keeps its element (and a reorder drag's shift on it). A
   * group named after the track, `aria-current` while it is selected.
   *
   * The strip is the row without its 1px line. A browser zoomed out draws
   * that line thicker than 1 CSS px, which must not take a slider away (the
   * strip's container rules read its height): the strip keeps its height when
   * the line is up to 2px, and fills the row's content box under a thicker
   * one (a page's own `::part(controls-row)`).
   */
  private _renderControlsRow(
    t: { trackId: TrackId; trackHeight: number },
    name: string,
    custom: boolean
  ) {
    const selected = t.trackId === this._selectedTrackId;
    return html`<div
      class="controls-row"
      part="controls-row"
      role="group"
      aria-label=${name}
      aria-current=${selected ? 'true' : nothing}
      data-track-id=${t.trackId}
      style="height: ${t.trackHeight}px;"
      @click=${custom ? this._customRowCapture : this._rowCapture}
      @input=${custom ? this._customRowCapture : this._rowCapture}
      @focusin=${this._onRowFocus}
    >
      ${custom
        ? html`<slot data-track-id=${t.trackId}></slot>`
        : html`<daw-track-controls
            .trackId=${t.trackId}
            exportparts=${TRACK_CONTROLS_EXPORTPARTS}
            .editor=${this}
            .reorderable=${this.trackReordering}
            style="height: min(100% + 1px, ${t.trackHeight - 1}px);"
          ></daw-track-controls>`}
      ${selected ? SELECTED_MARK : nothing}
    </div>`;
  }
  /**
   * A row selects its track, on a click, on focus and when a control's value
   * changes. The strip also selects by itself (for when it is used alone); the
   * setter changes nothing for the id already selected.
   */
  private _onRowSelect = (e: Event): void => {
    if (this._returningFocus) return;
    const trackId = (e.currentTarget as HTMLElement).dataset.trackId;
    if (trackId) this.selectedTrackId = trackId;
  };
  private _onRowFocus = (e: Event): void => {
    const row = e.currentTarget as HTMLElement;
    const isCustom = row.querySelector(':scope > slot') !== null;
    this._focusAfterRemoval.enter(
      row,
      isCustom ? this._trackElements.get(row.dataset.trackId ?? '') : undefined
    );
    this._onRowSelect(e);
  };
  /**
   * Caught on the way down. The click: an unavailable button, or a button of
   * the page's in a custom row, may stop it on its way up, and in WebKit a
   * pressed button takes no focus that would have selected. The `input`: a
   * finger on a slider gives no click and no focus, and a mouse drag released
   * outside it no click.
   */
  private _rowCapture = { handleEvent: this._onRowSelect, capture: true };
  /**
   * In a custom row the page's own control must have its new value handled
   * before the selection is announced. A page that draws with React from a
   * store renders at `daw-track-select`, and React writes the old value back
   * into a controlled input it renders: its `onChange` then finds no change.
   * So an `input`, and the click of a checkbox or a radio button (which is
   * its change), select after the event.
   */
  private _customRowCapture = {
    handleEvent: (e: Event): void => {
      if (e.type === 'input' || isToggleInput(e.composedPath()[0])) this._selectAfterEvent(e);
      else this._onRowSelect(e);
    },
    capture: true,
  };
  /** Select the row's track once the event is over, unless a track was chosen since. */
  private _selectAfterEvent(e: Event): void {
    const { trackId } = (e.currentTarget as HTMLElement).dataset;
    if (!trackId) return;
    const choice = ++this._selectionChoices;
    if (trackId === this._selectedTrackId) return;
    setTimeout(() => {
      // Also when the editor has left the page meanwhile, as in React.
      if (choice !== this._selectionChoices) return;
      // A handler that removed the track leaves nothing selected, as the
      // remove button does: the press selects, and the removal clears it.
      this.selectedTrackId = this._listsTrack(trackId) ? trackId : null;
    });
  }
  /**
   * @internal A reorder drag selects its track when it starts, as in React,
   * also when it is then cancelled (no click follows on the grip). Only from a
   * grip in the row: one elsewhere on the page selects nothing.
   */
  _onTrackDragStart(trackId: TrackId, pressPath: readonly EventTarget[]): void {
    const isInRow = pressPath.some(
      (node) =>
        node instanceof HTMLElement &&
        node.classList.contains('controls-row') &&
        node.dataset.trackId === trackId
    );
    if (isInRow) this.selectedTrackId = trackId;
  }

  /** The box the clip and its mixed-rate peaks share (#1279). In beats mode
   *  the grid uses ticks directly, before the zoom is rounded to whole samples. */
  private _clipBox(clip: DrawnTimes, rate: number, spp: number) {
    if (this.scaleMode === 'beats') {
      const { startTick, endTick } = this._playedTicks(clip);
      const clipLeft = Math.round(startTick / this.ticksPerPixel);
      return { clipLeft, width: Math.round(endTick / this.ticksPerPixel) - clipLeft };
    }
    const span = clipTimelineSamples(clip, rate);
    return {
      clipLeft: Math.floor(span.startSample / spp),
      width: clipPixelWidth(span.startSample, span.durationSamples, spp),
    };
  }

  /** @internal The width of a clip's box at a zoom, which mixed-rate peaks are fitted to. */
  _clipWidth(clip: DrawnTimes, spp: number): number {
    return this._clipBox(clip, this.effectiveSampleRate, spp).width;
  }

  /** @internal The box of a clip at these times, at the zoom that is drawn. */
  _drawnBox(clip: DrawnTimes) {
    return this._clipBox(clip, this.effectiveSampleRate, this._renderSpp);
  }

  /** @internal Where a clip is drawn to start, in seconds: in beats mode on its tick. */
  _drawnStart(clip: DrawnTimes): number {
    return this.scaleMode === 'beats' ? this._playedTicks(clip).start : clip.start;
  }

  /** @internal Whether the pixels of one clip can be of different lengths. */
  get _hasTempoSegments(): boolean {
    const isSteady = this._songTempos.length < 2 && !this.secondsToTicks;
    return this.scaleMode === 'beats' && !isSteady;
  }

  /** Where the tempo changes, asked once for all clips. */
  private readonly _tempoSteps = new TempoSteps((tick) => this._ticksToSeconds(tick));

  private _refreshTempoSteps(): void {
    if (!this._hasTempoSegments) return;
    const { ticksPerPixel, secondsToTicks, ticksToSeconds } = this;
    this._tempoSteps.refresh({
      callbacks: [secondsToTicks, ticksToSeconds],
      ticksPerPixel,
      from: this._viewport.visibleStart * ticksPerPixel,
      to: this._viewport.visibleEnd * ticksPerPixel,
    });
  }

  /** From where to where a clip plays: in ticks of the editor, and the seconds of the first. */
  private _playedTicks(clip: DrawnTimes) {
    const given = this._startTickOf(clip);
    const startTick = given ?? this._secondsToTicks(clip.start);
    const start = given === undefined ? clip.start : this._ticksToSeconds(given);
    const endTick =
      clip.startTick !== undefined && clip.durationTicks !== undefined
        ? startTick + this._inOwnTicks(clip.durationTicks)
        : this._secondsToTicks(start + clip.duration);
    return { startTick, start, endTick };
  }

  /** An audio clip that is held has no tick yet: the drop gives it the nearest. */
  private _startTickOf({ start, startTick }: DrawnTimes): number | undefined {
    if (startTick !== undefined) return this._inOwnTicks(startTick);
    return this._engine ? Math.round(this._secondsToTicks(start)) : undefined;
  }

  /**
   * A count of the arrangement's ticks in those of the editor: before an adapter
   * says the ppqn they can be two.
   */
  private _inOwnTicks(ticks: number): number {
    const { ppqn } = songTempoOf(this._arrangement);
    return this._engine || ppqn === this._ppqn ? ticks : (ticks * this._ppqn) / ppqn;
  }

  /** @internal The times of the ticks under a clip (`ClipBoxHost`). */
  _tempoUnder(clip: DrawnTimes): readonly TempoEdge[] {
    if (this.scaleMode !== 'beats') return [];
    const { startTick, endTick } = this._playedTicks(clip);
    if (this._hasTempoSegments) return this._tempoSteps.edges(startTick, endTick);
    return [startTick, endTick].map((tick) => ({ tick, seconds: this._ticksToSeconds(tick) }));
  }

  /** The stretches of even tempo of a clip under a changing one, and the pixels each
   *  fills. `positionAt` gives the unit: it is asked for seconds from the clip's start. */
  private _segmentsOf(
    clip: DrawnTimes,
    positionAt: (seconds: number) => number,
    length: number
  ): ClipSegment[] {
    const { startTick, start, endTick } = this._playedTicks(clip);
    const points = this._tempoSteps.edges(startTick, endTick).map(({ tick, seconds }) => ({
      pixel: (tick - startTick) / this.ticksPerPixel,
      position: positionAt(seconds - start),
    }));
    return segmentsBetween(points, length);
  }

  /** The segments of a clip, counted in the peaks of the part it plays. */
  private _tempoSegments(
    clip: Pick<TrackClip, 'start' | 'offset' | 'duration' | 'startTick'>,
    { rate, scale }: { rate: number; scale: number }
  ): ClipSegment[] {
    const { offsetSamples, durationSamples } = clipSourceSamples(clip, rate);
    const peakAt = (seconds: number) => ((seconds + clip.offset) * rate - offsetSamples) / scale;
    return this._segmentsOf(clip, peakAt, durationSamples / scale);
  }

  /** The last segments of `_secondsSegments`, by clip. */
  private readonly _keptSegments = new KeptByClip<ClipSegment[]>();

  /**
   * The segments of a clip counted in seconds from its start, for its spectrogram:
   * the same list until the clip, the zoom or the tempo is another one.
   * Undefined where one zoom does for the whole clip. The times of a trim drag have no id
   * (`ClipPointerHost`).
   * @internal
   */
  _secondsSegments(
    clip: DrawnTimes & Partial<Pick<TrackClip, 'id'>>
  ): readonly ClipSegment[] | undefined {
    if (!this._hasTempoSegments) return undefined;
    const key = [this._tempoSteps.stamp, this.ticksPerPixel];
    return this._keptSegments.get(clip, key, () =>
      this._segmentsOf(clip, (seconds) => seconds, clip.duration)
    );
  }

  private readonly _keptBeats = new KeptByClip<PixelAtBeat>();

  /**
   * Where the beats of a MIDI clip are drawn, for its notes: the same function until
   * the clip or the zoom is another one (a tempo change makes every MIDI clip a new
   * object). The times of a drag have no id.
   * @internal
   */
  _pixelAtBeat(clip: NotesPlace & DrawnTimes & { readonly id?: ClipId }): PixelAtBeat {
    const { scaleMode, ticksPerPixel } = this;
    const pixelsPerSecond = this.effectiveSampleRate / this._exactSpp;
    const axis = scaleMode === 'beats' ? { ticksPerPixel } : { pixelsPerSecond };
    return this._keptBeats.get(clip, [scaleMode, ...Object.values(axis)], () => {
      // In the ticks its box is counted in: before an adapter says the ppqn, those
      // of the editor and of the arrangement can be two.
      const tempo = scaleMode === 'beats' ? this._tempoInTicks : songTempoOf(this._arrangement);
      return beatPixels(clip, axis, tempo, this._drawnBox(clip).clipLeft);
    });
  }

  /** Those the trim gave the clip's spectrogram, kept through a render while the edge is held. */
  private _heldSegments(clipId: ClipId): readonly ClipSegment[] | undefined {
    const times = this._clipPointer.trimmedTimes(clipId);
    return times ? this._secondsSegments(times) : undefined;
  }

  /** Lets go of what was kept to draw clips that are gone. */
  private _keepDrawingsOf(tracks: readonly { track: ClipTrack }[]): void {
    const ids = new Set(tracks.flatMap(({ track }) => track.clips.map((clip) => clip.id)));
    this._keptSegments.keepOnly(ids);
    this._keptBeats.keepOnly(ids);
    this._peakPipeline.keepOnly(ids);
  }

  /**
   * What to draw of a clip under a tempo that can change, in beats mode, as wide as its box: the pixels of it are of different lengths, so
   * it is cut in stretches of even tempo. Undefined in another mode, and where there
   * is nothing to cut.
   */
  private _tempoPeaks(
    clip: Pick<TrackClip, 'start' | 'offset' | 'duration' | 'startTick'> &
      Partial<Pick<TrackClip, 'id'>>,
    source: PeaksSource
  ): TempoPeaks | undefined {
    if (!this._hasTempoSegments) return undefined;
    const spp = this._renderSpp;
    const unit = this._peakPipeline.segmentScale(source, spp);
    if (!unit) return undefined;
    const { width } = this._clipBox(clip, this.effectiveSampleRate, spp);
    const view = { samplesPerPixel: spp, mono: this.mono, width };
    const cut = this._peakPipeline.segmentPeaks(clip, source, view, {
      tempo: this._tempoSteps.stamp,
      segments: () => this._tempoSegments(clip, unit),
    });
    if (!cut) return undefined;
    // Of peaks that are samples; each segment has its own zoom.
    const lineSamplesPerPixel = unit.scale === 1 && cut.segments ? this._exactSpp : undefined;
    return { ...cut.peaks, length: width, lineSamplesPerPixel, segments: cut.segments };
  }

  // --- Render ---
  render() {
    this._refreshTempoSteps();
    const sr = this.effectiveSampleRate;
    const spp = this._renderSpp;
    // In beats mode, derive selection pixels from tick space (same as clip positions)
    // to avoid 1-2px quantization error from the sample round-trip.
    // A drag during playback shows its range before it is the selection.
    const selection = this._selectionPreview ?? {
      start: this._selectionStartTime,
      end: this._selectionEndTime,
    };
    let selStartPx: number;
    let selEndPx: number;
    if (this.scaleMode === 'beats') {
      const startTick = this._secondsToTicks(selection.start);
      const endTick = this._secondsToTicks(selection.end);
      selStartPx = startTick / this.ticksPerPixel;
      selEndPx = endTick / this.ticksPerPixel;
    } else {
      selStartPx = (selection.start * sr) / spp;
      selEndPx = (selection.end * sr) / spp;
    }

    // Precompute track info once for both controls column and timeline
    const strings = this._trackControlStrings();
    const orderedTracks = this._getOrderedTracks().map(([trackId, track, loading]) => {
      // What the template reads about the track: from the arrangement and the extras.
      const descriptor: RowInfo = {
        name: track.name ?? '',
        kind: trackKind(track),
        renderMode: this._renderModeOf(trackId),
      };
      // As tall as the clip drawn with the most channels, or the take being
      // recorded into it (the React editor's `getTrackChannelCount`).
      const recSession = this._recordingController.getSession(trackId);
      const numChannels = Math.max(
        1,
        ...[...track.clips, ...loading].map((c) => this._drawnChannels(c)),
        recSession ? (this.mono ? 1 : recSession.channelCount) : 0
      );
      return {
        trackId,
        track,
        loading,
        descriptor,
        trackHeight: this.waveHeight * numChannels + (this.clipHeaders ? this.clipHeaderHeight : 0),
      };
    });
    this._keepDrawingsOf(orderedTracks);

    const showRuler = this._showRuler;
    const listed = new Set(
      this._clips.rows.filter(({ clips }) => clips.length > 0).map(({ trackId }) => trackId)
    );
    const tabStopId = clipTabStop(this._clips.rows, this._selectedClipId, this._lastSelectedClipId);

    return html`
      ${showRuler
        ? html`<div class="header-row" style="height: ${DEFAULT_TIMESCALE_HEIGHT}px;">
            <div class="ruler-gap"></div>
            <div class="ruler-viewport" @pointerdown=${this._pointer.onPointerDown}>
              <div
                class="ruler-content"
                style="width: ${this._totalWidth > 0 ? this._totalWidth + 'px' : '100%'};"
              >
                <daw-ruler
                  .samplesPerPixel=${spp}
                  .sampleRate=${this.effectiveSampleRate}
                  .duration=${this._duration}
                  .scaleMode=${this.scaleMode}
                  .ticksPerPixel=${this.ticksPerPixel}
                  .meterEntries=${this._meterEntries}
                  .ppqn=${this.ppqn}
                  .totalWidth=${this._totalWidth}
                  .rulerHeight=${DEFAULT_TIMESCALE_HEIGHT}
                  .visibleStart=${this._viewport.visibleStart}
                  .visibleEnd=${this._viewport.visibleEnd}
                ></daw-ruler>
              </div>
            </div>
          </div>`
        : ''}
      <div class="body">
        <div class="controls-viewport">
          <div class="controls-column">
            ${this._annotations.tracks.map(
              (track) =>
                html`<div
                  class="annotation-lane-spacer"
                  style="height: ${this._annotations.laneHeight(track)}px;"
                >
                  <span class="annotation-lane-name">${track.name}</span>
                </div>`
            )}
            ${repeat(
              orderedTracks,
              // Keyed by track: a swap or an outside reorder must not hand
              // a row (and a slider gesture held in it) to another track.
              (t) => t.trackId,
              (t) =>
                this._renderControlsRow(
                  t,
                  shownTrackName(t.descriptor.name, strings.untitledTrack),
                  this._hasCustomRow(t.trackId)
                )
            )}
          </div>
        </div>
        <div
          class="scroll-area"
          role="region"
          aria-label=${shownTimelineLabel(this.timelineLabel)}
          tabindex="-1"
        >
          <div
            class=${classMap({
              timeline: true,
              'drag-over': this._dragOver,
              'grid-drawn': this._gridDrawn,
            })}
            style="width: ${this._totalWidth > 0 ? this._totalWidth + 'px' : '100%'};"
            data-playing=${this.isPlaying}
            @pointerdown=${this._pointer.onPointerDown}
            @dragover=${this._onDragOver}
            @dragleave=${this._onDragLeave}
            @drop=${this._onDrop}
          >
            ${this._annotations.renderLanes(
              spp,
              this.effectiveSampleRate,
              this._annotationDrag,
              this.scaleMode === 'beats' ? this.ticksPerPixel : null,
              this.touchOptimized
            )}
            ${this._gridDrawn
              ? html`<daw-grid
                  style="top: ${this._annotations.totalLaneHeight}px;"
                  .scaleMode=${this.scaleMode}
                  .samplesPerPixel=${spp}
                  .sampleRate=${this.effectiveSampleRate}
                  .ticksPerPixel=${this.ticksPerPixel}
                  .meterEntries=${this._meterEntries}
                  .ppqn=${this.ppqn}
                  .visibleStart=${this._viewport.visibleStart}
                  .visibleEnd=${this._viewport.visibleEnd}
                  .length=${this._totalWidth}
                  .height=${orderedTracks.length > 0
                    ? orderedTracks.reduce((sum, t) => sum + t.trackHeight, 0)
                    : this._emptyGridHeight}
                ></daw-grid>`
              : ''}
            <daw-selection .startPx=${selStartPx} .endPx=${selEndPx}></daw-selection>
            <daw-playhead></daw-playhead>
            <div
              class="clip-list"
              role=${listed.size > 0 ? 'listbox' : nothing}
              aria-label=${listed.size > 0
                ? (readableText(this.clipLabel) ?? DEFAULT_CLIP_LIST_LABEL)
                : nothing}
              @keydown=${this._clips.onKeyDown}
              @keyup=${this._clips.onKeyUp}
              @focusin=${this._clips.onFocusIn}
              @focusout=${this._clips.onFocusOut}
              @pointerdown=${this._clips.onPointerDown}
            >
              ${repeat(
                orderedTracks,
                (t) => t.trackId,
                (t) => {
                  const channelHeight = this.waveHeight;
                  return html`
                    <div
                      class="track-row ${t.trackId === this._selectedTrackId ? 'selected' : ''}"
                      style="height: ${t.trackHeight}px;"
                      data-track-id=${t.trackId}
                      role=${listed.has(t.trackId) ? 'group' : nothing}
                      aria-label=${listed.has(t.trackId)
                        ? shownTrackName(t.descriptor.name, strings.untitledTrack)
                        : nothing}
                    >
                      ${t.trackId === this._selectedTrackId ? SELECTED_MARK : nothing}
                      ${repeat(
                        // The list is read in the order of the page: the timeline's.
                        [...t.track.clips, ...t.loading].sort(
                          (a, b) => (a.start ?? 0) - (b.start ?? 0)
                        ),
                        // Keyed by clip: a clip that changes its place keeps its box.
                        ({ id }) => id,
                        (committed) => {
                          if (isLoadingClip(committed)) {
                            return this._renderPlaceholder(committed, t, tabStopId);
                          }
                          const clip = this._shownClip(committed);
                          const option = this._clipOption(committed, t.track, tabStopId);
                          const { clipLeft, width } = this._clipBox(clip, sr, spp);
                          const source = this._clipSources.get(clip.id);
                          // Where a drag shows it: the drag sets the box, and a render
                          // for something else hands the notes and peaks over again.
                          const shown = this._clipPointer.trimmedTimes(clip.id) ?? clip;
                          const tempoPeaks = source && this._tempoPeaks(shown, source);
                          // The part it is trimmed to, of the peaks there are.
                          const isTrimmed = shown.duration !== committed.duration;
                          const trimmedPeaks =
                            isTrimmed && !tempoPeaks
                              ? this._reextractClipPeaks(clip.id, shown)
                              : null;
                          const peakData =
                            trimmedPeaks ??
                            this._peaksData.get(clip.id) ??
                            this._peaksFiles.preview(clip.id);
                          const drawnPeaks = tempoPeaks ?? peakData;
                          // Peaks with no audio behind them cannot be cut again for each
                          // step of a held key: they keep their size and their place on
                          // the timeline, and the box cuts them.
                          const waveShift =
                            isTrimmed && !trimmedPeaks && !tempoPeaks
                              ? this._clipBox(committed, sr, spp).clipLeft - clipLeft
                              : 0;
                          // One row per channel the clip is drawn with, also
                          // before its peaks are there (#1281).
                          const channels = drawnRows(this._drawnChannels(clip), drawnPeaks?.data);
                          const hdrH = this.clipHeaders ? this.clipHeaderHeight : 0;
                          const chH = this.waveHeight;
                          const waits = !drawnPeaks && this._awaitsPeaks(clip);
                          return html` <div
                            class="clip-container"
                            style="left:${clipLeft}px;top:0;width:${width}px;height:${t.trackHeight}px;"
                            data-clip-id=${clip.id}
                            data-clip-option=${option ? clip.id : nothing}
                            role=${option ? 'option' : nothing}
                            aria-label=${option?.label ?? nothing}
                            aria-selected=${option ? String(option.isSelected) : nothing}
                            tabindex=${option?.tabIndex ?? nothing}
                          >
                            ${hdrH > 0
                              ? html`<div
                                  class="clip-header"
                                  aria-hidden=${option ? 'true' : nothing}
                                  style="height:${hdrH}px;"
                                  data-clip-id=${clip.id}
                                  data-track-id=${t.trackId}
                                  ?data-interactive=${this.interactiveClips}
                                  ?data-touch-hold=${this.interactiveClips && this.touchOptimized}
                                  @touchmove=${this.touchOptimized ? CANCELABLE_TOUCH : nothing}
                                >
                                  ${clipHeaderName(
                                    shownClipName(
                                      clip.name,
                                      t.descriptor?.name,
                                      strings.untitledTrack
                                    )
                                  )}
                                </div>`
                              : ''}
                            ${t.descriptor?.kind === 'midi'
                              ? html`<daw-piano-roll
                                  style="position:absolute;left:0;top:${hdrH}px;"
                                  .midiNotes=${clip.midiNotes ?? []}
                                  .length=${width}
                                  .waveHeight=${chH * channels.length}
                                  .pixelAtBeat=${this._pixelAtBeat(shown)}
                                  .visibleStart=${this._viewport.visibleStart}
                                  .visibleEnd=${this._viewport.visibleEnd}
                                  .originX=${clipLeft}
                                  ?selected=${t.trackId === this._selectedTrackId}
                                ></daw-piano-roll>`
                              : t.descriptor?.renderMode === 'spectrogram'
                                ? channels.map(
                                    (_chPeaks, chIdx) =>
                                      html`<daw-spectrogram
                                        style="position:absolute;left:0;top:${hdrH +
                                        chIdx * chH}px;height:${chH}px;width:${width}px;"
                                        .clipId=${clip.id}
                                        .trackId=${t.trackId}
                                        .channelIndex=${chIdx}
                                        .mono=${channels.length === 1}
                                        .length=${width}
                                        .waveHeight=${chH}
                                        .samplesPerPixel=${this._exactSpp}
                                        .sampleRate=${this.effectiveSampleRate}
                                        .clipOffsetSeconds=${clip.offset ?? 0}
                                        .segments=${this._heldSegments(clip.id) ??
                                        this._secondsSegments(clip)}
                                        .originX=${clipLeft}
                                      ></daw-spectrogram>`
                                  )
                                : waits
                                  ? html`<div
                                      class="placeholder-body"
                                      style="top:${hdrH}px;"
                                    ></div>`
                                  : // `live`: a drag writes on the elements itself, and the value to
                                    // compare with is the one there, not the last render's.
                                    channels.map(
                                      (chPeaks, chIdx) =>
                                        html` <daw-waveform
                                          style="position:absolute;left:${waveShift}px;top:${hdrH +
                                          chIdx * chH}px;"
                                          .peaks=${chPeaks}
                                          .lineSamplesPerPixel=${live(
                                            drawnPeaks?.lineSamplesPerPixel
                                          )}
                                          .length=${live(drawnPeaks?.length ?? width)}
                                          .waveHeight=${chH}
                                          .barWidth=${this.barWidth}
                                          .barGap=${this.barGap}
                                          .roundedBars=${this.roundedBars}
                                          .gain=${this.gainScaledWaveforms ? (clip.gain ?? 1) : 1}
                                          .visibleStart=${this._viewport.visibleStart}
                                          .visibleEnd=${this._viewport.visibleEnd}
                                          .originX=${clipLeft}
                                          .segments=${live(tempoPeaks?.segments)}
                                        ></daw-waveform>`
                                    )}
                            ${this._clipFades(
                              {
                                start: this._drawnStart(clip),
                                duration: clip.duration,
                                fadeIn: clip.fadeIn,
                                fadeOut: clip.fadeOut,
                                gain: clip.gain,
                              },
                              hdrH,
                              chH * channels.length
                            )}
                            ${this.interactiveClips
                              ? html` <div
                                    class="clip-boundary"
                                    aria-hidden="true"
                                    data-boundary-edge="left"
                                    data-clip-id=${clip.id}
                                    data-track-id=${t.trackId}
                                    ?data-touch-hold=${this.touchOptimized}
                                    @touchmove=${this.touchOptimized ? CANCELABLE_TOUCH : nothing}
                                  ></div>
                                  <div
                                    class="clip-boundary"
                                    aria-hidden="true"
                                    data-boundary-edge="right"
                                    data-clip-id=${clip.id}
                                    data-track-id=${t.trackId}
                                    ?data-touch-hold=${this.touchOptimized}
                                    @touchmove=${this.touchOptimized ? CANCELABLE_TOUCH : nothing}
                                  ></div>`
                              : ''}
                            ${option?.isSelected ? SELECTED_CLIP_MARK : nothing}
                          </div>`;
                        }
                      )}
                      ${this._renderRecordingPreview(t.trackId, channelHeight)}
                    </div>
                  `;
                }
              )}
            </div>
          </div>
        </div>
      </div>
      <slot class="trailing"></slot>
      <slot class="hidden-tracks"></slot>
      ${this._announcementRegions}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-editor': DawEditorElement;
  }
}

/** The error of a clip the arrangement removed because nothing of its audio was left (#859). */
function removedOnArrival(clipId: ClipId): Error {
  return new Error(
    'clip "' + clipId + '": its offset is at or past the end of its audio; the clip is removed'
  );
}
