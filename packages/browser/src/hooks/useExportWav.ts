import type { TrackId } from '@waveform-playlist/core';
import { useState, useCallback, useRef } from 'react';
import {
  gainToDb,
  exportChannelCount,
  exportDuration,
  exportRenderFrames,
  exportTracksWithTail,
  exportFramesPast,
  exportEndFrame,
  cutExport,
  trackPanLaw,
  createPanStage,
  scheduleClipFades,
  isDecidedPanLaw,
  clipKind,
  trackKind,
  type ClipTrack,
  type DecidedPanLaw,
  type ExportChannels,
  type PanLaw,
} from '@waveform-playlist/core';
import { prepareExportMidi, warnMidiLeftOut } from '@waveform-playlist/engine';
import { getGlobalAudioContext } from '@waveform-playlist/playout';
import type { Volume, Gain, ToneAudioNode } from 'tone';
import { useOptionalAnnouncer, usePlayoutAdapterSource } from '../contexts/providerContexts';
import { captureOfflineEffects } from '../effects/offlineCapture';
import { renderToneOffline } from '../utils/renderToneOffline';
import { encodeWav, downloadBlob, type WavEncoderOptions } from '../utils/wavEncoder';
import { timelineDuration } from '../utils/timelineDuration';

/** Cleanup returned by an offline effects function (disposes offline instances / WAM clones). */
export type OfflineEffectsCleanup = void | (() => void);

/**
 * Master-chain effects function for offline rendering. May return a Promise —
 * WAM entries are re-instantiated asynchronously on the offline context.
 * Every live EffectsFunction is assignable to this type.
 */
export type OfflineEffectsFunction = (
  masterVolume: Volume,
  destination: ToneAudioNode,
  isOffline: boolean
) => OfflineEffectsCleanup | Promise<OfflineEffectsCleanup>;

/**
 * Per-track variant of OfflineEffectsFunction. Pre-fader, like the live
 * TrackEffectsFunction: wire `trackInput` through the effects into
 * `faderInput` (the track's volume stage) — never straight to the master.
 */
export type OfflineTrackEffectsFunction = (
  trackInput: Gain,
  faderInput: ToneAudioNode,
  isOffline: boolean
) => OfflineEffectsCleanup | Promise<OfflineEffectsCleanup>;

export interface ExportOptions extends WavEncoderOptions {
  /**
   * Filename for download (without extension). A single track's file is
   * named `<filename>_<track name>`, with control characters and
   * `/ \ : * ? " < > |` in the track name replaced by `_`.
   */
  filename?: string;
  /**
   * The id of the one track to export. Left out (`undefined`), the mix of every
   * audible track is exported. Given, that track alone is exported as it
   * sounds on its own: with its volume, pan and track effects, through the
   * master chain when `effectsFunction` is given; its mute and the other
   * tracks' solo are ignored. Any other value that is not the id of one of the
   * tracks (`null` included) rejects the export.
   */
  trackId?: TrackId;
  /**
   * Channels of the file: 2, or 1 for the mix of both sides,
   * (left + right) / 2. `undefined` and `null` are the default; any other
   * value rejects the export.
   * @default 2
   */
  channels?: ExportChannels;
  /**
   * Length of the file in seconds: exactly this much is rendered, the mix and
   * one track alike, and what it cuts off is not faded. Give each track the
   * `duration` of the mix's `ExportResult` for files of one length that do not
   * each measure the mix again. `undefined` and `null` are the default; a value
   * that is not a finite number above 0 rejects the export.
   * @default to the end of the content, and with effects on until their tail
   * is quiet, at most 60 s
   */
  duration?: number;
  /** Whether to trigger automatic download */
  autoDownload?: boolean;
  /**
   * Optional effects function for master effects. When provided, export renders
   * through the effects chain (WAM entries included — re-instantiated on the
   * offline context). The function receives isOffline=true and may be async.
   * Clip fades are always rendered, with or without effect chains.
   */
  effectsFunction?: OfflineEffectsFunction;
  /**
   * Optional function to create offline track effects.
   * Takes a trackId and returns an offline effects function for that track.
   * The live chain cannot be used: its nodes belong to the live AudioContext.
   */
  createOfflineTrackEffects?: (trackId: TrackId) => OfflineTrackEffectsFunction | undefined;
  /**
   * Reports milestones before the offline render (0.1), after it (0.9),
   * and after WAV encoding (1). No updates within the offline render.
   */
  onProgress?: (progress: number) => void;
}

export interface ExportResult {
  /** The rendered audio buffer */
  audioBuffer: AudioBuffer;
  /** The WAV file as a Blob */
  blob: Blob;
  /** Duration of `audioBuffer` in seconds, the tail of the effects included */
  duration: number;
}

export interface UseExportWavReturn {
  /**
   * Export the playlist to WAV. The file ends at the end of the last clip, or
   * of the last MIDI note still fading out, and with effects runs on until
   * their tail is quiet (at most 60 s). One track's file is as long as the
   * mix's. A given `duration` is the file's length instead.
   *
   * `trackStates[i]` is the mix of `tracks[i]`; a track with no entry is
   * rendered with its own `muted`, `soloed`, `volume` and `pan` (the values it
   * was created with, not the arrangement's current mix). An export refused at
   * once (no tracks or no clips and no `duration`, an unknown `trackId`, a
   * `channels` or `duration` that is not valid) rejects and sets `error`
   * without changing `isExporting` or `progress`.
   */
  exportWav: (
    tracks: readonly ClipTrack[],
    trackStates: readonly (TrackState | undefined)[],
    options?: ExportOptions
  ) => Promise<ExportResult>;
  /** True while any export started from this hook call is running */
  isExporting: boolean;
  /**
   * Milestone of the export started last from this hook call (0–1).
   * Resets to 0 on start and does not track progress within the render.
   */
  progress: number;
  /**
   * Message of the last export from this hook call that failed; cleared when an
   * export starts
   */
  error: string | null;
}

interface TrackState {
  muted: boolean;
  soloed: boolean;
  volume: number;
  pan: number;
  /** The track's pan law. Left out or `'auto'`: the track's own, else the law of its clips. */
  panLaw?: PanLaw;
}

/** The law a track is rendered with: the state's when decided, else the track's (`trackPanLaw`). */
function renderPanLaw(track: ClipTrack, state: TrackState): DecidedPanLaw {
  // Both live MIDI constructors use the mono law, even for stereo effects.
  if (trackKind(track) === 'midi') return 'mono';
  return isDecidedPanLaw(state.panLaw) ? state.panLaw : trackPanLaw(track);
}

/**
 * What an export is asked to render: the position of the chosen track (-1 for
 * the mix), the file's channels and its length when one is given. Throws for a
 * request that is refused.
 */
function exportRequest(
  tracks: readonly ClipTrack[],
  { trackId, channels, duration }: ExportOptions
): { chosenIndex: number; outputChannels: ExportChannels; givenDuration: number | undefined } {
  // First, as in `<daw-editor>`'s `exportAudio()`: the same refusal in both.
  const outputChannels = exportChannelCount(channels);
  const givenDuration = exportDuration(duration);
  // Without a length to render there is nothing to take one from.
  if (givenDuration === undefined) {
    if (tracks.length === 0) throw new Error('No tracks to export');
    if (timelineDuration(tracks) === 0) throw new Error('No clips to export');
  }
  const chosenIndex =
    trackId === undefined ? -1 : tracks.findIndex((track) => track.id === trackId);
  if (trackId !== undefined && chosenIndex === -1) {
    throw new Error(`No track with id "${trackId}" to export`);
  }
  return { chosenIndex, outputChannels, givenDuration };
}

/**
 * Hook for exporting the waveform playlist to WAV format.
 * Uses a Tone offline render (native OfflineAudioContext in native-context mode),
 * mirroring the live playback graph. MIDI tracks are rendered by the playout
 * adapter of the `WebAudioProvider` above, with the voices that play them
 * (`PlayoutAdapter.prepareMidiRender`; the Tone.js adapter has it). Without one
 * they are left out of the file, with a warning.
 */
export function useExportWav(): UseExportWavReturn {
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Exports of this hook call that have not settled, and the number of the
  // last one started: `isExporting` ends with the last of them, and only the
  // export started last writes `progress`.
  const runningRef = useRef(0);
  const startedRef = useRef(0);
  const adapterSource = usePlayoutAdapterSource();
  const announcer = useOptionalAnnouncer();

  const renderWav = useCallback(
    async (
      tracks: readonly ClipTrack[],
      trackStates: readonly (TrackState | undefined)[],
      options: ExportOptions = {}
    ): Promise<ExportResult> => {
      const {
        filename = 'export',
        autoDownload = true,
        effectsFunction,
        createOfflineTrackEffects,
        bitDepth = 16,
        onProgress,
      } = options;

      // An export refused before it starts sets only `error`: it is not
      // counted, so the exports still running keep `isExporting` and `progress`.
      let request: ReturnType<typeof exportRequest>;
      try {
        request = exportRequest(tracks, options);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        throw err;
      }
      const { chosenIndex, outputChannels, givenDuration } = request;

      startedRef.current += 1;
      const exportNumber = startedRef.current;
      runningRef.current += 1;
      setIsExporting(true);
      setProgress(0);
      setError(null);

      try {
        // The chains of the effects hooks as they are now: whether there is a
        // tail to render and every render of this export read the same ones.
        const masterEffects = captureOfflineEffects(effectsFunction);
        const trackEffects = tracks.map((track) =>
          captureOfflineEffects(createOfflineTrackEffects?.(track.id))
        );

        // The adapter plays the MIDI, so it renders it: an engine that is being
        // built is waited for, as a play waits for it.
        const hasMidi = tracks.some((track) => trackKind(track) === 'midi');
        const adapter = hasMidi ? ((await adapterSource?.next()) ?? null) : null;
        const midi = prepareExportMidi(tracks, adapter);

        // Use AudioContext sample rate — the single source of truth for all audio
        const sampleRate = getGlobalAudioContext().sampleRate;

        // The end of the last clip, or of the last MIDI note still fading out
        // after it; the tail of the effects is found in the render. Every
        // track counts, also one that is not rendered, so the files of tracks
        // exported one by one have one length.
        const contentEnd = Math.max(timelineDuration(tracks), midi.endTime);
        const contentFrames = Math.round((givenDuration ?? contentEnd) * sampleRate);
        if (contentFrames === 0) {
          throw new Error('Nothing to export: the file would be shorter than one sample');
        }

        // Determine which tracks to render. `trackStates[i]` is the mix of
        // `tracks[i]`; under the provider both have one entry per track. A
        // direct caller may pass fewer states: a track without one is
        // rendered with its own fields.
        const stateOf = (index: number): TrackState =>
          trackStates[index] ?? {
            muted: tracks[index].muted,
            soloed: tracks[index].soloed,
            volume: tracks[index].volume,
            pan: tracks[index].pan,
          };
        const mixer = tracks.map((track, index): RenderedTrack => {
          const effects = trackEffects[index];
          return {
            track,
            state: stateOf(index),
            effects,
            hasEffect: effects !== undefined,
            plays: midi.endTimes.has(track.id) || playsAudio(track),
          };
        });
        // The audible tracks: a muted track is silent, soloed or not (as in
        // live playback), and with a solo only soloed tracks are heard. Only
        // these are built.
        const hasSolo = mixer.some(({ state }) => state.soloed);
        const mix = mixer.filter(({ state }) => !state.muted && (!hasSolo || state.soloed));
        // One chosen track is exported as it sounds alone: choosing it is the
        // choice, so its own mute is ignored, as is every other track's solo.
        const rendered = chosenIndex === -1 ? mix : [mixer[chosenIndex]];

        const midiWindow = { startTime: 0, duration: contentFrames / sampleRate, sampleRate };
        warnMidiLeftOut(
          midi,
          rendered.map(({ track }) => track),
          midiWindow
        );

        const reportProgress = (p: number) => {
          if (startedRef.current === exportNumber) setProgress(p);
          onProgress?.(p);
        };

        reportProgress(0.1);

        const render = async (tracksToRender: readonly RenderedTrack[], frames: number) => {
          const duration = frames / sampleRate;
          // Before the graph is built: a build holds Tone's global context. One
          // track after the other, so one track's sound is in memory at a time.
          const midiMix = await midi.mix(
            tracksToRender.map(({ track: { id }, state: { volume, pan }, effects }) => ({
              id,
              volume,
              pan,
              applyEffects:
                effects && ((notes) => renderTrackEffects(notes, effects, duration, sampleRate)),
            })),
            midiWindow,
            frames
          );
          return renderOffline(
            tracksToRender.filter(({ track }) => !midi.endTimes.has(track.id)),
            midiMix,
            duration,
            sampleRate,
            outputChannels,
            masterEffects
          );
        };
        // A given length is the caller's choice: no tail is looked for.
        const renderedBuffer =
          givenDuration !== undefined
            ? await render(rendered, contentFrames)
            : await renderWithTail({
                rendered,
                mix,
                masterHasEffect: masterEffects !== undefined,
                contentFrames,
                sampleRate,
                render,
              });

        reportProgress(0.9);

        // Encode to WAV
        const blob = encodeWav(renderedBuffer, { bitDepth });

        reportProgress(1);

        // Auto download if requested
        if (autoDownload) {
          const exportFilename =
            chosenIndex === -1 ? filename : `${filename}_${fileSafe(tracks[chosenIndex].name)}`;
          downloadBlob(blob, `${exportFilename}.wav`);
        }

        return {
          audioBuffer: renderedBuffer,
          blob,
          duration: renderedBuffer.length / renderedBuffer.sampleRate,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Export failed';
        setError(message);
        throw err;
      } finally {
        runningRef.current -= 1;
        if (runningRef.current === 0) setIsExporting(false);
      }
    },
    [adapterSource]
  );
  const exportWav = useCallback<UseExportWavReturn['exportWav']>(
    (...request) => {
      const exporting = renderWav(...request);
      return announcer ? announcer.followExport(exporting) : exporting;
    },
    [renderWav, announcer]
  );

  return {
    exportWav,
    isExporting,
    progress,
    error,
  };
}

/**
 * The characters replaced in a track name used in a file name: control
 * characters (U+0000-U+001F, U+007F-U+009F) and / \ : * ? " < > |. Windows
 * also refuses reserved names such as `CON` and a trailing dot or space; those
 * are not handled here.
 */
// eslint-disable-next-line no-control-regex -- control characters are what it matches
const UNSAFE_FILE_NAME_CHARACTERS = /[\u0000-\u001f\u007f-\u009f/\\:*?"<>|]/g;

/** A track name made usable in a file name: each refused character becomes `_`. */
function fileSafe(name: string): string {
  return name.replace(UNSAFE_FILE_NAME_CHARACTERS, '_');
}

/** A track to render: its mix, and its effects when it has a function for them. */
interface RenderedTrack {
  track: ClipTrack;
  state: TrackState;
  effects: OfflineTrackEffectsFunction | undefined;
  hasEffect: boolean;
  plays: boolean;
}

/** Whether an audio track has a clip that is rendered. */
function playsAudio(track: ClipTrack): boolean {
  return (
    trackKind(track) !== 'midi' &&
    track.clips.some((clip) => clipKind(clip) !== 'midi' && clip.audioBuffer != null)
  );
}

/**
 * Renders `rendered` for as long as the mix lasts: its content, and with
 * effects on until their tail is quiet. With no effect to render nothing past
 * the content is rendered (core's `exportTracksWithTail`).
 *
 * One track's file has the length of the mix, so files exported one by one
 * line up. Each is an export of its own, so the end of the mix is found here,
 * by rendering what can ring on in it.
 */
async function renderWithTail({
  rendered,
  mix,
  masterHasEffect,
  contentFrames,
  sampleRate,
  render,
}: {
  rendered: readonly RenderedTrack[];
  mix: readonly RenderedTrack[];
  masterHasEffect: boolean;
  contentFrames: number;
  sampleRate: number;
  render: (tracks: readonly RenderedTrack[], frames: number) => Promise<AudioBuffer>;
}): Promise<AudioBuffer> {
  const tailFrames = exportRenderFrames(contentFrames, sampleRate);
  const renderToQuiet = async () => {
    const buffer = await render(rendered, tailFrames);
    return cutExport(buffer, exportEndFrame(buffer, contentFrames));
  };

  const ringingInMix = exportTracksWithTail(mix, masterHasEffect);
  const mixRings = ringingInMix.length > 0;
  // The mix itself, or the only track that rings on in it: this render has the
  // tail that decides the length.
  const hasTheTail = ringingInMix.every((entry) => rendered.includes(entry));
  if (mixRings && hasTheTail) return renderToQuiet();

  let endFrame = contentFrames;
  if (mixRings) {
    try {
      endFrame = exportEndFrame(await render(ringingInMix, tailFrames), contentFrames);
    } catch (err) {
      console.warn(
        '[waveform-playlist] WAV export: the mix could not be rendered, so the file of this ' +
          'track has the length of its own sound, not of the mix: ' +
          (err instanceof Error ? err.message : String(err))
      );
      return renderToQuiet();
    }
  }
  const rings = exportTracksWithTail(rendered, masterHasEffect).length > 0;
  return cutExport(
    await render(rendered, rings ? exportFramesPast(endFrame, sampleRate) : endFrame),
    endFrame
  );
}

/**
 * Render the tracks offline, with the mix of the MIDI tracks beside them on the
 * master volume. Uses renderToneOffline, a hand-rolled Tone.Offline variant that
 * renders on a NATIVE OfflineAudioContext in native-context mode so mixed
 * Tone + WAM chains can be hosted (#536).
 * Mirrors the live playback graph: Player → fadeGain → trackInput →
 * [track effects] → trackVolume → trackPan → trackMute → masterVolume →
 * destination. Track effects are pre-fader inserts (#660), as in live
 * playback. Effects chains (master and per-track) are inserted when their
 * functions are given; their cleanups (which destroy offline WAM clones)
 * always run after the render. Clip fades are always rendered.
 */
async function renderOffline(
  tracksToRender: readonly RenderedTrack[],
  midiMix: AudioBuffer | null,
  duration: number,
  sampleRate: number,
  outputChannels: ExportChannels,
  effectsFunction: OfflineEffectsFunction | undefined
): Promise<AudioBuffer> {
  const { Volume, Gain, Player, ToneAudioBuffer, connect } = await import('tone');

  return withCleanups((cleanups) =>
    renderToneOffline(
      async (context) => {
        // Master volume at unity gain
        const masterVolume = new Volume(0);

        // Insert the master effects chain when given (may be async — WAM cloning)
        if (effectsFunction) {
          const cleanup = await effectsFunction(masterVolume, context.destination, true);
          if (cleanup) cleanups.push(cleanup);
        } else {
          masterVolume.connect(context.destination);
        }

        if (midiMix) new Player(new ToneAudioBuffer(midiMix)).connect(masterVolume).start(0);

        for (const { track, state, effects: trackEffects } of tracksToRender) {
          // Track-level nodes mirror ToneTrack: input → [effects] → volume → pan → mute
          const trackInput = new Gain({ gain: 1 });
          const trackVolume = new Volume(gainToDb(state.volume));
          // Same pan stage as live playback (core's createPanStage, native
          // nodes on the raw offline context): the law is the track's own, and
          // a stereo effect on a mono track stays stereo.
          const trackPan = createPanStage(
            context.rawContext as BaseAudioContext,
            state.pan,
            renderPanLaw(track, state)
          );
          // Unity: a muted track is not built, and a chosen one ignores its mute.
          const trackMute = new Gain(1);

          // Insert the track's effects chain when given (may be async — WAM cloning)
          // PRE-FADER: trackInput → effects → trackVolume, so volume and pan
          // never change how hard the effects work (parity with ToneTrack).
          if (trackEffects) {
            const cleanup = await trackEffects(trackInput, trackVolume, true);
            if (cleanup) cleanups.push(cleanup);
          } else {
            trackInput.connect(trackVolume);
          }

          // Connect track chain: trackVolume → trackPan → trackMute → master
          trackMute.connect(masterVolume);
          connect(trackPan.output, trackMute); // native → Tone edge
          trackVolume.connect(trackPan.input);

          // The notes of a MIDI track are in the mix, or left out with a warning.
          if (trackKind(track) === 'midi') continue;

          // Schedule each audio clip
          for (const clip of track.clips) {
            const {
              audioBuffer: clipBuffer,
              // A clip's times are seconds, whatever rate its buffer is at.
              start: startTime,
              duration: clipDuration,
              offset,
              gain: clipGain,
              fadeIn,
              fadeOut,
            } = clip;

            // Not exportable: a clip without audio (peaks only), and, from a
            // direct caller, a MIDI clip on an audio track, which playback
            // leaves out too.
            if (clipKind(clip) === 'midi') {
              console.warn(
                '[waveform-playlist] Skipping MIDI clip "' +
                  (clip.name || clip.id) +
                  '" on audio track "' +
                  (track.name || track.id) +
                  '"'
              );
              continue;
            }
            if (!clipBuffer) {
              console.warn(
                '[waveform-playlist] Skipping clip "' +
                  (clip.name || clip.id) +
                  '" - no audioBuffer for export'
              );
              continue;
            }

            // Create player and clip-level fade gain
            const toneBuffer = new ToneAudioBuffer(clipBuffer);
            const player = new Player(toneBuffer);
            const fadeGain = new Gain(clipGain);

            // Connect: player → fadeGain → trackInput (pre-fader, pre-effects)
            player.connect(fadeGain);
            fadeGain.connect(trackInput);

            // The fade envelope, by the function playback uses, on the native
            // AudioParam. `Gain.input` is the native GainNode (public Tone
            // API) — no private field needed.
            scheduleClipFades(fadeGain.input.gain, {
              startTime,
              clipDuration,
              gain: clipGain,
              fadeIn,
              fadeOut,
            });

            player.start(startTime, offset, clipDuration);
          }
        }

        context.transport.start(0);
      },
      duration,
      outputChannels,
      sampleRate
    )
  );
}

/**
 * The notes of a MIDI track through its effects, on an offline context of
 * their own: `duration` seconds, before the track's volume and pan.
 */
async function renderTrackEffects(
  notes: AudioBuffer | null,
  trackEffects: OfflineTrackEffectsFunction,
  duration: number,
  sampleRate: number
): Promise<AudioBuffer> {
  const { Volume, Gain, Player, ToneAudioBuffer } = await import('tone');
  return withCleanups((cleanups) =>
    renderToneOffline(
      async (context) => {
        const trackInput = new Gain({ gain: 1 });
        // What the effects take for the track's volume stage, at unity.
        const faderInput = new Volume(0);
        faderInput.connect(context.destination);
        const cleanup = await trackEffects(trackInput, faderInput, true);
        if (cleanup) cleanups.push(cleanup);
        if (notes) new Player(new ToneAudioBuffer(notes)).connect(trackInput).start(0);
        context.transport.start(0);
      },
      duration,
      2,
      sampleRate
    )
  );
}

/**
 * Runs a render, and after it, success or failure, the cleanups it collected:
 * they dispose offline effect instances and destroy WAM clones.
 */
async function withCleanups(
  render: (cleanups: Array<() => void>) => Promise<AudioBuffer>
): Promise<AudioBuffer> {
  const cleanups: Array<() => void> = [];
  try {
    return await render(cleanups);
  } catch (err) {
    if (err instanceof Error) {
      throw err;
    }
    throw new Error('Offline rendering failed: ' + String(err));
  } finally {
    // Warn-and-continue per cleanup.
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch (err) {
        console.warn(
          '[waveform-playlist] Export cleanup error: ' +
            (err instanceof Error ? err.message : String(err))
        );
      }
    }
  }
}

/**
 * Export types
 */
export type { WavEncoderOptions };
