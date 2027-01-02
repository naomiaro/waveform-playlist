/**
 * Global AudioContext Manager
 *
 * Provides a single AudioContext shared across the entire application.
 * This context is used by Tone.js for playback and by all recording/monitoring hooks.
 *
 * Supports both native AudioContext (WAM 2.0 plugin hosting, requires
 * AudioListener AudioParams — Firefox fallback to standardized-audio-context)
 * and standardized-audio-context wrapper for cross-browser compatibility.
 */

import { Context, setContext } from 'tone';
import { askToStart } from '@waveform-playlist/core';

let globalToneContext: Context | null = null;
let _nativeMode = false;

export interface AudioContextOptions {
  /**
   * Create the global context around a NATIVE AudioContext instead of
   * standardized-audio-context. Required for WAM 2.0 plugin hosting — WAM
   * worklets subclass the native AudioWorkletNode and cannot join a
   * standardized-audio-context graph. Falls back to the default context
   * (with a console warning) on browsers missing AudioListener AudioParams
   * (Firefox), where Tone.js Listener initialization would throw.
   */
  nativeAudioContext?: boolean;
  /** Desired sample rate. Honoured in native mode, and in the default mode
   *  with Tone.js 15.5.x (`tone@next`). Tone.js 15.1.22 ignores it in the
   *  default mode: the context runs at the hardware rate and a warning is
   *  logged. The return value is always the rate actually in use. */
  sampleRate?: number;
  /** Latency hint passed to the AudioContext constructor. */
  latencyHint?: AudioContextLatencyCategory | number;
}

/**
 * Whether this browser can run Tone.js on a raw native AudioContext.
 * Firefox lacks the AudioListener AudioParams (positionX/…/upZ) that Tone's
 * Listener wraps eagerly at context initialization (Tone.js #681) —
 * standardized-audio-context polyfills them, native contexts cannot.
 */
export function supportsNativeContextMode(): boolean {
  return (
    typeof AudioContext !== 'undefined' &&
    typeof AudioListener !== 'undefined' &&
    'positionX' in AudioListener.prototype
  );
}

/**
 * True when the global context wraps a native AudioContext (WAM-capable).
 */
export function isNativeGlobalContext(): boolean {
  return _nativeMode && globalToneContext !== null;
}

/** Test-only: clears the module singleton. Not exported from the package index. */
export function _resetGlobalContextForTests(): void {
  globalToneContext = null;
  _nativeMode = false;
}

/**
 * Configure the global AudioContext with sample rate and latency hints.
 * Supports both native AudioContext (for WAM 2.0 hosting) and standardized-audio-context.
 *
 * Should be called BEFORE getGlobalContext(). If the context already exists
 * (e.g., from resumeGlobalAudioContext), warns and returns the existing rate.
 *
 * ```ts
 * configureGlobalContext({ sampleRate: 48000, latencyHint: 0 })
 * configureGlobalContext({ nativeAudioContext: true, sampleRate: 48000 })
 * ```
 */
export function configureGlobalContext(options: AudioContextOptions): number {
  if (globalToneContext) {
    const existingRate = (globalToneContext.rawContext as AudioContext).sampleRate;
    if (options.nativeAudioContext && !_nativeMode) {
      console.warn(
        '[playout] configureGlobalContext: context already created — nativeAudioContext ' +
          'ignored. Call configureGlobalContext before any audio operations.'
      );
    }
    if (options.sampleRate !== undefined && options.sampleRate !== existingRate) {
      console.warn(
        '[playout] configureGlobalContext: context already created at ' +
          existingRate +
          ' Hz (requested ' +
          options.sampleRate +
          ' Hz). Call configureGlobalContext before any audio operations for sample rate control.'
      );
    }
    return existingRate;
  }

  if (options.nativeAudioContext) {
    if (supportsNativeContextMode()) {
      const nativeCtx = new AudioContext({
        ...(options.sampleRate !== undefined ? { sampleRate: options.sampleRate } : {}),
        ...(options.latencyHint !== undefined ? { latencyHint: options.latencyHint } : {}),
      });
      // Tone's Context constructor accepts an existing context; its typing is
      // standardized-audio-context's, so cast through the constructor params.
      globalToneContext = new Context(
        nativeCtx as unknown as ConstructorParameters<typeof Context>[0]
      );
      setContext(globalToneContext);
      _nativeMode = true;
      return nativeCtx.sampleRate;
    }
    console.warn(
      '[playout] nativeAudioContext requested but this browser does not implement the ' +
        'AudioListener AudioParams Tone.js needs on a native context (Firefox). Falling back ' +
        'to the standardized-audio-context default — WAM plugin hosting is unavailable.'
    );
  }

  // Default (standardized-audio-context) path. Both options are handed to
  // Tone's Context constructor:
  // - latencyHint: Tone's ContextOptions types it category-only, but runtime
  //   forwards numeric seconds to the AudioContext constructor unchanged — cast.
  // - sampleRate: honoured by Tone 15.5.x (the `next` line); Tone 15.1.22
  //   drops it and its ContextOptions type has no such field, hence the
  //   loosely typed object. The mismatch warning below covers 15.1.22.
  const contextOptions: { latencyHint?: AudioContextLatencyCategory; sampleRate?: number } = {
    ...(options.latencyHint !== undefined
      ? { latencyHint: options.latencyHint as AudioContextLatencyCategory }
      : {}),
    ...(options.sampleRate !== undefined ? { sampleRate: options.sampleRate } : {}),
  };
  globalToneContext =
    Object.keys(contextOptions).length > 0 ? new Context(contextOptions) : new Context();
  setContext(globalToneContext);
  const actualRate = (globalToneContext.rawContext as AudioContext).sampleRate;
  if (options.sampleRate !== undefined && options.sampleRate !== actualRate) {
    console.warn(
      '[playout] Requested sampleRate ' +
        options.sampleRate +
        ' but AudioContext is running at ' +
        actualRate +
        ' — pre-computed peaks at ' +
        options.sampleRate +
        ' Hz do not match: they are drawn scaled to their clips (regeneratePeaks on the editor replaces them with peaks generated from the audio)'
    );
  }
  return actualRate;
}

/**
 * Get the global Tone.js Context
 * This is the main context for cross-browser audio operations.
 * Use context.createAudioWorkletNode(), context.createMediaStreamSource(), etc.
 * @returns The Tone.js Context instance
 */
export function getGlobalContext(): Context {
  if (!globalToneContext) {
    globalToneContext = new Context();
    setContext(globalToneContext);
  }
  return globalToneContext;
}

/**
 * Get or create the global AudioContext
 * Uses Tone.js Context for cross-browser compatibility
 * @returns The global AudioContext instance (rawContext from Tone.Context)
 */
export function getGlobalAudioContext(): AudioContext {
  return getGlobalContext().rawContext as AudioContext;
}

/**
 * The browser's own context: Tone.js's default one is a wrapper
 * (standardized-audio-context) around it, and keeps it in a private field:
 * `toneInternals.test.ts` fails when an update no longer has it. Not exported
 * from the package index.
 */
export function browserContext(context: AudioContext): AudioContext {
  const wrapper = context as { _nativeAudioContext?: AudioContext | null };
  return wrapper._nativeAudioContext ?? context;
}

/**
 * The `outputLatency` the browser reports for a context, in seconds; 0 when it
 * says none. Tone.js's wrapper does not pass the value on. Not exported from
 * the package index.
 */
export function browserOutputLatency(context: AudioContext): number {
  const { outputLatency } = context as { outputLatency?: number };
  return outputLatency ?? browserContext(context).outputLatency ?? 0;
}

/**
 * @deprecated Use getGlobalContext() instead
 * Get the Tone.js Context's rawContext typed as IAudioContext
 * @returns The rawContext cast as IAudioContext
 */
export function getGlobalToneContext(): Context {
  return getGlobalContext();
}

/**
 * Resume the global AudioContext when it does not run. Call it in a click or a
 * key press, with nothing awaited before it.
 *
 * @returns Promise that resolves when the context runs. It rejects with an error
 *   named `NotAllowedError` when the browser does not let audio start now, mostly
 *   without a click: the browser's own `resume()` stays pending then (core's
 *   `askToStart`).
 */
export async function resumeGlobalAudioContext(): Promise<void> {
  const context = getGlobalContext();
  if (context.state !== 'running') {
    askToStart(browserContext(context.rawContext as AudioContext));
    await context.resume();
  }
}

/**
 * Get the current state of the global AudioContext
 * @returns The AudioContext state ('suspended', 'running', or 'closed')
 */
export function getGlobalAudioContextState(): AudioContextState {
  return globalToneContext?.rawContext.state || 'suspended';
}

/**
 * Close the global AudioContext
 * Should only be called when the application is shutting down
 */
export async function closeGlobalAudioContext(): Promise<void> {
  if (!globalToneContext) return;
  // Skip close() when the raw context is already closed (a consumer can close
  // it directly via getGlobalAudioContext()), but ALWAYS reset the singleton —
  // otherwise every future getGlobalContext() returns the dead context forever.
  if (globalToneContext.rawContext.state !== 'closed') {
    await globalToneContext.close();
  }
  globalToneContext = null;
  _nativeMode = false;
}
