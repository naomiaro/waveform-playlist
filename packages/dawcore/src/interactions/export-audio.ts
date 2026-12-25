import {
  createPanStage,
  scheduleClipFades,
  trackKind,
  trackPanLaw,
  isPositiveFinite,
  exportChannelCount,
  exportDuration,
  exportRenderFrames,
  exportTracksWithTail,
  exportEndFrame,
  cutExport,
} from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, ExportChannels, TrackId } from '@waveform-playlist/core';
import {
  createEffectInstance,
  ensureEffectPrepared,
  getEffectDefinitions,
  shownValue,
} from '@waveform-playlist/core';
import { prepareExportMidi, warnMidiLeftOut } from '@waveform-playlist/engine';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import '../effects/effect-registry'; // registers the native-* built-ins
import { loadWamModule, loadFaustModule } from '../effects/optional-modules';
import type { SerializedEffectEntry } from '../effects/types';

const PREFIX = '[waveform-playlist] ';

export interface ExportOptions {
  /** Default: the host's sample rate. */
  sampleRate?: number;
  /** Window start in seconds. Default: 0. */
  startTime?: number;
  /**
   * Window length in seconds: exactly this much is rendered, and what it cuts
   * off is not faded. `undefined` and `null` are the default; a value that is
   * not a finite number above 0 rejects the export. Default: to the
   * end of the session (its duration minus `startTime`), and with effects on
   * until their tail is quiet, at most 60 s.
   */
  duration?: number;
  /**
   * Channels of the buffer: 2, or 1 for the mix of both sides,
   * (left + right) / 2. `undefined` and `null` are the default; any other
   * value rejects the export. Default: 2 (stereo).
   */
  channels?: ExportChannels;
}

/** What the editor provides to the export pipeline. */
export interface ExportAudioHost {
  effectiveSampleRate: number;
  /** Natural session duration in seconds. */
  duration: number;
  tracks: readonly ClipTrack[];
  /** Master output gain (engine setMasterVolume). Default 1. Without it the
   *  export renders louder/quieter than what the user mixed against. */
  masterVolume?: number;
  /** Renders the MIDI tracks (`prepareMidiRender`); without one they are left out. */
  adapter?: PlayoutAdapter | null;
  getMasterEffectsState(): Promise<SerializedEffectEntry[]>;
  getTrackEffectsState(trackId: TrackId): Promise<SerializedEffectEntry[]>;
}

/** A track that is heard, with what decides whether it can ring on. */
interface AudibleTrack {
  track: ClipTrack;
  effects: SerializedEffectEntry[];
  hasEffect: boolean;
  /** Whether a clip of it is heard in the window. */
  plays: boolean;
}

interface OfflineChain {
  input: AudioNode;
  output: AudioNode;
  dispose: () => void;
}

/**
 * Render the session offline through all effect chains (per-track + master).
 *
 * No Transport involved: clips are known upfront, so sources are scheduled
 * statically on an OfflineAudioContext. Effect chains rebuild from their
 * persisted form (#424) — natives via the registry (definitions take
 * BaseAudioContext for exactly this; a definition's async `prepare` hook is
 * awaited on the offline context first), WAM plugins re-instantiated on the
 * offline context with their saved state (worklets are context-bound, the
 * wam-studio cloneInto pattern). All offline plugin instances are destroyed
 * after rendering, success or failure.
 *
 * Clip fades are rendered by the function both adapters play them with
 * (core's `scheduleClipFades`), so the export and playback place them by the
 * same code.
 *
 * MIDI tracks are rendered by the adapter, with the voices that play them now,
 * and mixed one at a time: a track's notes go through its chain on an offline
 * context of their own, and the mix joins the clips on the master volume.
 */
export async function exportAudioImpl(
  host: ExportAudioHost,
  options: ExportOptions = {}
): Promise<AudioBuffer> {
  const sampleRate = options.sampleRate ?? host.effectiveSampleRate;
  const startTime = options.startTime ?? 0;
  const channels = exportChannelCount(options.channels);
  const givenDuration = exportDuration(options.duration);
  if (!isPositiveFinite(sampleRate)) {
    throw new Error(PREFIX + 'exportAudio: invalid sampleRate ' + shownValue(sampleRate));
  }
  // The end of the last clip, or of the last MIDI note still fading out after
  // it. Every track counts, also one that is not heard.
  const midi = prepareExportMidi(host.tracks, host.adapter);
  const contentEnd = Math.max(host.duration, midi.endTime);
  const duration = givenDuration ?? Math.max(0, contentEnd - startTime);
  // A length of less than half a sample is none: an offline context needs one.
  const contentFrames = Math.round(duration * sampleRate);
  if (!isPositiveFinite(contentFrames)) {
    throw new Error(
      PREFIX + 'exportAudio: nothing to render (duration ' + shownValue(duration) + ')'
    );
  }

  const anySoloed = host.tracks.some((t) => t.soloed);
  const masterEffects = await host.getMasterEffectsState();
  const audible: AudibleTrack[] = [];
  for (const track of host.tracks) {
    if (track.muted || (anySoloed && !track.soloed)) {
      continue;
    }
    const effects = await host.getTrackEffectsState(track.id);
    audible.push({
      track,
      effects,
      hasEffect: hasActiveEffect(effects),
      plays:
        (midi.endTimes.get(track.id) ?? 0) > startTime ||
        track.clips.some(
          (clip) => clip.audioBuffer && clip.duration > 0 && clip.start + clip.duration > startTime
        ),
    });
  }

  const midiWindow = { startTime, duration: contentFrames / sampleRate, sampleRate };
  warnMidiLeftOut(
    midi,
    audible.map(({ track }) => track),
    midiWindow
  );

  // An effect may ring on after the content: render the longest tail and cut
  // it where it is quiet. A given duration is the caller's choice, and a
  // session without effects renders no more than its content.
  const rings =
    givenDuration === undefined &&
    exportTracksWithTail(audible, hasActiveEffect(masterEffects)).length > 0;

  const length = rings ? exportRenderFrames(contentFrames, sampleRate) : contentFrames;

  // One MIDI track after the other, so one track's sound is in memory at a time.
  const midiMix = await midi.mix(
    audible.map(({ track: { id, volume, pan }, effects, hasEffect }) => ({
      id,
      volume,
      pan,
      applyEffects: hasEffect
        ? (notes) => renderTrackEffects(notes, effects, length, sampleRate)
        : undefined,
    })),
    midiWindow,
    length
  );

  const ctx = new OfflineAudioContext({ numberOfChannels: channels, length, sampleRate });

  const cleanups: Array<() => void> = [];
  try {
    const masterChain = await buildOfflineChain(ctx, masterEffects);
    cleanups.push(masterChain.dispose);
    // Master volume stage BEFORE the master chain — parity with live
    // playback, where MasterNode's gain feeds connectMasterOutput → chain.
    // Order matters for nonlinear master effects (compressor, distortion):
    // volume→chain and chain→volume compress differently.
    const masterVolume = ctx.createGain();
    masterVolume.gain.value = host.masterVolume ?? 1;
    masterVolume.connect(masterChain.input);
    masterChain.output.connect(ctx.destination);

    if (midiMix) playFromStart(ctx, midiMix, masterVolume);

    for (const { track, effects } of audible) {
      // It is in the mix. A MIDI track without notes still has its effects.
      if (midi.endTimes.has(track.id)) continue;
      const chain = await buildOfflineChain(ctx, effects);
      cleanups.push(chain.dispose);

      // Live track order (TrackNode, #660): clips → effects → volume → pan.
      // The chain is a PRE-FADER insert — it sees the clips' own level and
      // channel layout, so the fader and pan never change how hard a
      // compressor works. Order matters for every nonlinear effect.
      const volume = ctx.createGain();
      volume.gain.value = track.volume;
      // Same pan stage as live (#669): the law is the track's own (#684),
      // not whatever layout the effects chain outputs.
      // A MIDI track is played with the mono law, whatever its own is.
      const panLaw = trackKind(track) === 'midi' ? 'mono' : trackPanLaw(track);
      const panStage = createPanStage(ctx, track.pan, panLaw);
      cleanups.push(panStage.dispose);
      chain.output.connect(volume);
      volume.connect(panStage.input);
      panStage.output.connect(masterVolume);

      for (const clip of track.clips) {
        scheduleClip(ctx, clip, startTime, duration, chain.input);
      }
    }

    const rendered = await ctx.startRendering();
    return rings ? cutExport(rendered, exportEndFrame(rendered, contentFrames)) : rendered;
  } finally {
    for (const dispose of cleanups) {
      try {
        dispose();
      } catch (err) {
        console.warn(PREFIX + 'exportAudio: cleanup error: ' + String(err));
      }
    }
  }
}

/** The notes of a MIDI track through its effects, on a context of their own. */
async function renderTrackEffects(
  notes: AudioBuffer | null,
  effects: SerializedEffectEntry[],
  length: number,
  sampleRate: number
): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate });
  const chain = await buildOfflineChain(ctx, effects);
  try {
    if (notes) playFromStart(ctx, notes, chain.input);
    chain.output.connect(ctx.destination);
    return await ctx.startRendering();
  } finally {
    chain.dispose();
  }
}

function playFromStart(
  ctx: OfflineAudioContext,
  buffer: AudioBuffer,
  destination: AudioNode
): void {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(destination);
  source.start(0);
}

/**
 * Whether a chain holds an effect that is heard: neither bypassed nor the
 * placeholder of a plugin that failed to load.
 */
function hasActiveEffect(entries: readonly SerializedEffectEntry[]): boolean {
  return entries.some((entry) => !entry.bypassed && !entry.placeholder);
}

/** Schedule one clip's source into the render window, clamping at both edges. */
function scheduleClip(
  ctx: OfflineAudioContext,
  clip: AudioClip,
  windowStart: number,
  windowDuration: number,
  destination: AudioNode
): void {
  if (!clip.audioBuffer || !(clip.duration > 0)) {
    return;
  }
  const clipStart = clip.start;
  const clipDuration = clip.duration;
  let offset = clip.offset;

  let when = clipStart - windowStart;
  let remaining = clipDuration;
  // Seconds of the clip that lie before the window.
  let elapsed = 0;
  if (when < 0) {
    // Window begins mid-clip: start immediately, further into the file.
    elapsed = -when;
    offset += elapsed;
    remaining -= elapsed;
    when = 0;
  }
  remaining = Math.min(remaining, windowDuration - when);
  if (remaining <= 0) {
    return;
  }

  const source = ctx.createBufferSource();
  source.buffer = clip.audioBuffer;
  let out: AudioNode = source;
  const gain = clip.gain ?? 1;
  const hasFades = (clip.fadeIn?.duration ?? 0) > 0 || (clip.fadeOut?.duration ?? 0) > 0;
  if (gain !== 1 || hasFades) {
    const gainNode = ctx.createGain();
    gainNode.gain.value = gain;
    if (hasFades) {
      // Placed against the whole clip: a window that starts mid-clip
      // continues the fades, and one that ends early does not move the
      // fade-out to its own end.
      scheduleClipFades(gainNode.gain, {
        startTime: when,
        clipDuration,
        gain,
        elapsed,
        fadeIn: clip.fadeIn,
        fadeOut: clip.fadeOut,
      });
    }
    out.connect(gainNode);
    out = gainNode;
  }
  out.connect(destination);
  source.start(when, offset, remaining);
}

/**
 * Rebuild a persisted effects chain on the offline context.
 * Bypass parity with live playback: wet-style entries are created with their
 * wet zeroed; disconnect-style entries (including bypassed WAM plugins and
 * placeholders) are skipped from the series entirely.
 */
async function buildOfflineChain(
  ctx: OfflineAudioContext,
  entries: SerializedEffectEntry[]
): Promise<OfflineChain> {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const cleanups: Array<() => void> = [];
  const dispose = (): void => {
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch (err) {
        console.warn(PREFIX + 'exportAudio: chain cleanup error: ' + String(err));
      }
    }
  };
  let previous: AudioNode = input;

  try {
    await wireEntries();
  } catch (err) {
    // A failure partway through must not leak the plugin worklets already
    // created for this chain — the caller never gets a dispose handle for a
    // chain that threw.
    dispose();
    throw err;
  }

  previous.connect(output);
  return { input, output, dispose };

  async function wireEntries(): Promise<void> {
    for (const entry of entries) {
      // Failed-plugin placeholders (any kind) are silent passthroughs live —
      // skip them here too, regardless of their SAVED bypassed flag.
      // Instantiating would either fail the export (dead URL / unregistered
      // type) or render an effect absent from live playback. Warn: the only
      // other evidence the effect is missing is a daw-effect-error that
      // fired back at restore time.
      if (entry.placeholder) {
        console.warn(
          PREFIX +
            'exportAudio: skipping failed-plugin placeholder "' +
            (entry.kind === 'native' ? entry.type : (entry.url ?? 'Faust effect')) +
            '"'
        );
        continue;
      }
      if (entry.kind === 'native') {
        // Disconnect-style bypass (no wet param): the effect is out of the
        // series, exactly as live — so do not prepare or create it. A
        // bypassed worklet effect whose module fails to load must not fail
        // an export it takes no part in. (Unknown types fall through to
        // createEffectInstance, which reports them.)
        const definition = getEffectDefinitions().get(entry.type);
        if (entry.bypassed && definition && !definition.wetParam) {
          continue;
        }
        // Async per-context setup (#657) — e.g. an AudioWorklet module must be
        // added to THIS offline context, which only the export ever holds.
        // Shared across the chains of one context: one run per type for each.
        await ensureEffectPrepared(entry.type, ctx);
        const created = createEffectInstance(entry.type, ctx, entry.params);
        if (entry.bypassed && created.wetParam) {
          created.instance.applyParams({ [created.wetParam]: 0 });
        }
        if (created.instance.dispose) {
          cleanups.push(created.instance.dispose);
        }
        previous.connect(created.instance.input);
        previous = created.instance.output;
        continue;
      }

      // kind 'wam'
      if (entry.bypassed) {
        continue; // disconnection bypass
      }
      const wamModule = await loadWamModule('exportAudio() with WAM effects');
      const { hostGroupId } = await wamModule.ensureWamHost(ctx);
      let plugin: import('@dawcore/wam').WamPluginInstance;
      if (entry.faustDsp !== undefined) {
        // Faust entries have no URL — recompile the persisted DSP source on
        // demand (worklets are context-bound, so the realtime instance can't
        // be reused; the compiled factory path mirrors setEffectsState).
        const faustModule = await loadFaustModule('exportAudio() with Faust effects');
        const compiled = await faustModule.compileFaustToWam(entry.faustDsp, {
          name: entry.faustName,
        });
        plugin = await wamModule.createWamInstanceFromFactory(
          compiled.factory as import('@dawcore/wam').WamFactory,
          ctx,
          hostGroupId,
          { initialState: entry.state, label: compiled.name }
        );
      } else {
        plugin = await wamModule.createWamInstance(entry.url ?? '', ctx, hostGroupId, {
          initialState: entry.state,
        });
      }
      cleanups.push(() => plugin.destroy());
      previous.connect(plugin.audioNode);
      previous = plugin.audioNode;
    }
  }
}
