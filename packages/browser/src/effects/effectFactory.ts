/**
 * Factory for creating Tone.js effect instances from effect definitions
 */
import {
  Reverb,
  Freeverb,
  JCReverb,
  FeedbackDelay,
  PingPongDelay,
  Chorus,
  Phaser,
  Tremolo,
  Vibrato,
  AutoPanner,
  AutoFilter,
  AutoWah,
  EQ3,
  Distortion,
  BitCrusher,
  Chebyshev,
  Compressor,
  Limiter,
  Gate,
  StereoWidener,
  ToneAudioNode,
  connect,
} from 'tone';
import type { InputNode } from 'tone';
import { getGlobalContext } from '@waveform-playlist/playout';
import type { EffectDefinition } from './effectDefinitions';

// Type for effect instance with common methods
export interface EffectInstance {
  /** Where the chain connects into the effect. */
  input: ToneAudioNode | AudioNode;
  /** Where the chain continues from. The same node as `input` for a Tone.js
   *  effect or a WAM plugin; a registered custom effect may have two. */
  output: ToneAudioNode | AudioNode;
  id: string;
  instanceId: string;
  dispose: () => void;
  setParameter: (name: string, value: number | string | boolean) => void;
  getParameter: (name: string) => number | string | boolean | undefined;
  connect: (destination: InputNode) => void;
  disconnect: () => void;
}

// Each Tone.js effect constructor accepts different option types (ReverbOptions,
// ChorusOptions, etc.) but all produce ToneAudioNode subclasses. We use a
// permissive constructor signature to unify them in a single lookup map.
type EffectConstructor = new (options?: Record<string, number | string | boolean>) => ToneAudioNode;

/** Centralizes the single unavoidable cast from a specific Tone.js effect constructor to EffectConstructor. */
function asEffectConstructor(ctor: new (...args: never[]) => ToneAudioNode): EffectConstructor {
  return ctor as unknown as EffectConstructor;
}

// Map of effect IDs to their Tone.js constructors
const effectConstructors: Record<string, EffectConstructor> = {
  reverb: asEffectConstructor(Reverb),
  freeverb: asEffectConstructor(Freeverb),
  jcReverb: asEffectConstructor(JCReverb),
  feedbackDelay: asEffectConstructor(FeedbackDelay),
  pingPongDelay: asEffectConstructor(PingPongDelay),
  chorus: asEffectConstructor(Chorus),
  phaser: asEffectConstructor(Phaser),
  tremolo: asEffectConstructor(Tremolo),
  vibrato: asEffectConstructor(Vibrato),
  autoPanner: asEffectConstructor(AutoPanner),
  autoFilter: asEffectConstructor(AutoFilter),
  autoWah: asEffectConstructor(AutoWah),
  eq3: asEffectConstructor(EQ3),
  distortion: asEffectConstructor(Distortion),
  bitCrusher: asEffectConstructor(BitCrusher),
  chebyshev: asEffectConstructor(Chebyshev),
  compressor: asEffectConstructor(Compressor),
  limiter: asEffectConstructor(Limiter),
  gate: asEffectConstructor(Gate),
  stereoWidener: asEffectConstructor(StereoWidener),
};

/**
 * Tone's Chorus, Tremolo, AutoPanner and AutoFilter build their LFO stopped
 * and run it only after `start()`: never started, each is a fixed delay, gain,
 * pan and filter (#820). The factory starts them, once: an effect in a chain
 * is on for as long as it exists (bypass is done by the chain), and
 * `dispose()` disposes the LFO.
 *
 * The four are named, not found by "has a `start()`": on Tone 15.5.x Phaser
 * has one too (it shares a base class with Tremolo there) and still starts
 * itself, and a second `start()` at the same time throws "Start time must be
 * strictly greater than previous start time".
 * `src/__tests__/toneLfoEffects.test.ts` reads the installed Tone build and
 * fails when one of the four begins to start itself, or Phaser or Vibrato
 * stops doing so.
 *
 * The LFO is not tied to the transport: live it runs from when the effect is
 * added (from the first resume when the context is still suspended), in a WAV
 * export from time 0.
 */
const EFFECTS_WITH_A_STOPPED_LFO: ReadonlySet<string> = new Set([
  'chorus',
  'tremolo',
  'autoPanner',
  'autoFilter',
]);

// Generate unique instance ID
let instanceCounter = 0;
const generateInstanceId = (): string => {
  return `effect_${Date.now()}_${++instanceCounter}`;
};

/**
 * Create an effect instance from a definition with initial parameter values.
 *
 * Chorus, tremolo, auto panner and auto filter have their LFO started here:
 * immediately when the context is running or offline, or once a suspended
 * live context transitions to running (so Tone does not log its suspended
 * context warning before the first user action). Do not call `start()` on the
 * node (`instance.input`) again: a second start at the same audio time throws
 * in Tone.js, and that is what a call right after this one is (also while the
 * context is suspended, and in an offline render).
 */
export function createToneEffectInstance(
  definition: EffectDefinition,
  initialParams?: Record<string, number | string | boolean>
): EffectInstance {
  const Constructor = effectConstructors[definition.id];
  if (!Constructor) {
    throw new Error(`Unknown effect type: ${definition.id}`);
  }

  // Build initial options from definition defaults and any overrides
  const options: Record<string, number | string | boolean> = {};
  definition.parameters.forEach((param) => {
    const value = initialParams?.[param.name] ?? param.default;
    options[param.name] = value;
  });

  // Tone nodes are created on whatever context is current AT CONSTRUCTION.
  // The playlist's tracks live on playout's global context, which replaces
  // Tone's default one the first time it is requested — and the provider
  // only requests it once its engine has loaded. An effect added before that
  // (e.g. a default effect added on mount) was built on Tone's throwaway
  // default context, and wiring it to a track then failed with
  // "cannot connect to an AudioNode belonging to a different AudioContext",
  // leaving the playlist stuck loading. Establish the shared context first.
  // (A no-op once it exists — in particular it does not disturb the offline
  // context a WAV export temporarily installs as Tone's current one.)
  getGlobalContext();

  // Create the effect instance
  const effect = new Constructor(options);
  let stopWaitingForContext: (() => void) | undefined;
  if (EFFECTS_WITH_A_STOPPED_LFO.has(definition.id)) {
    const ctx = effect.context as
      | {
          isOffline?: boolean;
          state?: AudioContextState;
          immediate?: () => number;
          on?: (event: 'statechange', listener: (state: AudioContextState) => void) => void;
          off?: (event: 'statechange', listener: (state: AudioContextState) => void) => void;
        }
      | undefined;
    if (
      ctx &&
      !ctx.isOffline &&
      ctx.state === 'suspended' &&
      typeof ctx.on === 'function' &&
      typeof ctx.off === 'function'
    ) {
      // Tone's start() logs 'The AudioContext is "suspended"' once per LFO when
      // called before a live context first runs (#1039). Wait until it runs,
      // matching Tone 15.5's own self-starts.
      const onStateChange = (state: AudioContextState) => {
        if (state !== 'running') return;
        stopWaitingForContext?.();
        try {
          const started = effect as ToneAudioNode & { start: (time?: number) => unknown };
          if (typeof ctx.immediate === 'function') started.start(ctx.immediate());
          else started.start();
        } catch (err) {
          console.warn(
            `[waveform-playlist] Error starting effect "${definition.id}" when the AudioContext resumed: ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      };
      ctx.on('statechange', onStateChange);
      stopWaitingForContext = () => {
        ctx.off?.('statechange', onStateChange);
        stopWaitingForContext = undefined;
      };
    } else {
      try {
        (effect as ToneAudioNode & { start: () => unknown }).start();
      } catch (err) {
        // Nobody else holds the node yet: without this it would stay built,
        // with whichever LFO did start still running. The start's error is the
        // one to report, also when the dispose fails too.
        try {
          effect.dispose();
        } catch (disposeError) {
          console.warn(
            `[waveform-playlist] Error disposing effect "${definition.id}" after its start failed: ${
              disposeError instanceof Error ? disposeError.message : String(disposeError)
            }`
          );
        }
        throw err;
      }
    }
  }
  const instanceId = generateInstanceId();

  // Dynamic property access on Tone.js effects for parameter get/set.
  // Each effect type (Reverb, Chorus, EQ3, etc.) exposes different parameters as
  // properties or Signals. We cast to a record type for safe dynamic access.
  const effectRecord = effect as unknown as Record<string, { value?: unknown } | unknown>;

  return {
    input: effect,
    output: effect,
    id: definition.id,
    instanceId,

    dispose() {
      stopWaitingForContext?.();
      try {
        effect.disconnect();
        effect.dispose();
      } catch (e) {
        console.warn(
          `[waveform-playlist] Error disposing effect "${definition.id}" (${instanceId}): ${
            e instanceof Error ? e.message : String(e)
          }`
        );
      }
    },

    setParameter(name: string, value: number | string | boolean) {
      // Handle special cases for different effect types
      const prop = effectRecord[name];
      if (name === 'wet') {
        const wetProp = effectRecord['wet'] as { value?: number } | undefined;
        if (wetProp && typeof wetProp === 'object' && 'value' in wetProp) {
          wetProp.value = value as number;
          return;
        }
      }
      if (prop !== undefined) {
        // Check if it's a Tone.js Signal (has .value property)
        if (prop && typeof prop === 'object' && 'value' in prop) {
          (prop as { value: unknown }).value = value;
        } else {
          effectRecord[name] = value;
        }
      }
    },

    getParameter(name: string): number | string | boolean | undefined {
      if (name === 'wet') {
        const wetProp = effectRecord['wet'] as { value?: number } | undefined;
        if (wetProp && typeof wetProp === 'object' && 'value' in wetProp) {
          return wetProp.value;
        }
      }
      const prop = effectRecord[name];
      if (prop !== undefined) {
        if (prop && typeof prop === 'object' && 'value' in prop) {
          return (prop as { value: unknown }).value as number | string | boolean;
        }
        return prop as number | string | boolean;
      }
      return undefined;
    },

    connect(destination: InputNode) {
      effect.connect(destination);
    },

    disconnect() {
      try {
        effect.disconnect();
      } catch (e) {
        console.warn(
          `[waveform-playlist] Error disconnecting effect "${definition.id}" (${instanceId}): ${
            e instanceof Error ? e.message : String(e)
          }`
        );
      }
    },
  };
}

/**
 * Create a chain of effects connected in series
 */
export function createEffectChain(effects: EffectInstance[]): {
  input: ToneAudioNode | AudioNode;
  output: ToneAudioNode | AudioNode;
  dispose: () => void;
} {
  if (effects.length === 0) {
    throw new Error('Cannot create effect chain with no effects');
  }

  // Connect effects in series
  for (let i = 0; i < effects.length - 1; i++) {
    connect(effects[i].output, effects[i + 1].input);
  }

  return {
    input: effects[0].input,
    output: effects[effects.length - 1].output,
    dispose() {
      effects.forEach((e) => e.dispose());
    },
  };
}
