/**
 * Shared offline effects chain builder for WAV export (master + per-track).
 * Tone.js built-ins are re-created fresh on the current (offline) context; WAM entries
 * are re-instantiated on the offline context from their URL-cached factories
 * with the live instance's state transferred (cloneInstanceInto — worklets
 * are context-bound); registered custom effects run their `prepare` hook on
 * the offline context (an AudioWorklet module has to be added to every
 * context) and are created there with the live parameters. Any failure disposes the partially-built chain and
 * rethrows: a WAV export must never silently render without an effect the
 * live chain has (#536).
 */
import { connect } from 'tone';
import type { ToneAudioNode } from 'tone';
import type { WamPluginInstance } from '@dawcore/wam'; // type-only — erased at runtime
import { ensureEffectPrepared } from '@waveform-playlist/core';
import type { EffectDefinition } from './effectDefinitions';
import { createToneEffectInstance, type EffectInstance } from './effectFactory';
import { createWamEffectInstance } from './wamEffectFactory';
import { createCustomEffectInstance } from './customEffectFactory';
import { loadWamModule } from './loadWam';
import { awaitBeforeRender } from '../utils/beforeRender';

/** Structural subset of ActiveEffect / TrackActiveEffect used offline. */
export interface OfflineChainEntry {
  instanceId: string;
  kind: 'tone' | 'wam' | 'custom';
  definition: EffectDefinition;
  params: Record<string, number | string | boolean>;
}

export interface OfflineChain {
  /** Offline effect instances, in chain order. */
  instances: EffectInstance[];
  /** Disposes every offline instance (destroys WAM clones). Never throws. */
  dispose: () => void;
}

export async function buildOfflineChain(
  entries: OfflineChainEntry[],
  getLivePlugin: (instanceId: string) => WamPluginInstance | undefined,
  rawContext: BaseAudioContext
): Promise<OfflineChain> {
  const instances: EffectInstance[] = [];
  const dispose = (): void => {
    // EffectInstance.dispose implementations catch internally — safe to run all.
    instances.forEach((inst) => inst.dispose());
  };
  try {
    for (const entry of entries) {
      if (entry.kind === 'tone') {
        const instance = createToneEffectInstance(entry.definition, entry.params);
        instances.push(instance);
        // Tone's Reverb makes its impulse response asynchronously and is
        // silent until it has one. The render waits for it, not this build,
        // which runs with the offline context as Tone's global one.
        const { ready } = instance.input as { ready?: Promise<unknown> };
        if (ready) awaitBeforeRender(rawContext, ready);
        continue;
      }
      if (entry.kind === 'custom') {
        await ensureEffectPrepared(entry.definition.id, rawContext);
        instances.push(createCustomEffectInstance(entry.definition.id, rawContext, entry.params));
        continue;
      }
      const livePlugin = getLivePlugin(entry.instanceId);
      if (!livePlugin) {
        throw new Error(
          '[waveform-playlist] WAV export: no live WAM plugin found for "' +
            entry.definition.name +
            '" (' +
            entry.instanceId +
            ') — cannot re-instantiate it offline.'
        );
      }
      const wam = await loadWamModule();
      // ensureWamHost is idempotent per context — repeated calls share one init.
      const { hostGroupId } = await wam.ensureWamHost(rawContext);
      const clone = await wam.cloneInstanceInto(livePlugin, rawContext, hostGroupId);
      instances.push(createWamEffectInstance(clone));
    }
  } catch (err) {
    dispose();
    throw err;
  }
  return { instances, dispose };
}

/** Wire from → instances (in order) → to via Tone's native↔Tone bridging connect(). */
export function connectOfflineChain(
  from: ToneAudioNode | AudioNode,
  instances: EffectInstance[],
  to: ToneAudioNode | AudioNode
): void {
  let current: ToneAudioNode | AudioNode = from;
  for (const inst of instances) {
    connect(current, inst.input);
    current = inst.output;
  }
  connect(current, to);
}
