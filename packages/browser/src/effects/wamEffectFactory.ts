/**
 * WAM-flavored EffectInstance. The plugin's audioNode (a native
 * AudioWorkletNode) joins the same ordered chain as Tone effects; linking
 * goes through Tone's connect()/disconnect() helpers, which bridge
 * native↔Tone in both directions. Requires native-context mode (the caller
 * guards: `EffectsRack.addWam` in effectsRack.ts, which `addWamEffect` and
 * `addWamEffectToTrack` of the effects hooks call).
 */
import { connect, disconnect } from 'tone';
import type { InputNode } from 'tone';
import type { WamPluginInstance } from '@dawcore/wam'; // type-only — erased at runtime
import type { EffectInstance } from './effectFactory';

export interface WamEffectInstance extends EffectInstance {
  kind: 'wam';
  plugin: WamPluginInstance;
  url?: string;
  /**
   * The plugin for an export: its settings are asked for now, once, so every
   * render gets the same ones, also after the plugin has changed or is gone.
   */
  captureForExport: () => WamPluginInstance;
}

interface WamParamTarget {
  setParameterValues?: (
    values: Record<string, { id: string; value: number; normalized: boolean }>
  ) => Promise<void>;
}

let wamInstanceCounter = 0;

/**
 * Gives a new copy of `state`, as it is now, on every call: the plugin may keep
 * editing the object it returned, and a clone the one it was given. A state
 * that cannot be copied (it holds a function or a DOM node) is given as it is,
 * with a warning: the export works, without that protection.
 */
function stateCopies(state: unknown, name: string): () => unknown {
  try {
    const taken: unknown = structuredClone(state);
    return () => structuredClone(taken);
  } catch (err) {
    console.warn(
      `[waveform-playlist] WAV export: the state of the WAM plugin "${name}" cannot be copied, so ` +
        'a change the plugin makes to it before the export has rendered it gets into the file: ' +
        (err instanceof Error ? err.message : String(err))
    );
    return () => state;
  }
}

export function createWamEffectInstance(plugin: WamPluginInstance): WamEffectInstance {
  const node = plugin.audioNode as unknown as AudioNode;
  const instanceId = 'wam_' + ++wamInstanceCounter;
  const name = plugin.descriptor?.name ?? plugin.url ?? 'plugin';
  // A plugin destroyed while it is asked for its state never answers (the WAM
  // SDK closes its port), and the export would wait for ever.
  let onDispose: () => void = () => {};
  const disposed = new Promise<void>((resolve) => (onDispose = resolve));
  const takeState = async (): Promise<() => unknown> =>
    Promise.race([
      (async () => stateCopies(await plugin.getState(), name))(),
      disposed.then(() => {
        throw new Error(
          `[waveform-playlist] WAV export: the WAM plugin "${name}" was removed while the export ` +
            'read its settings, so there is no file. The effects chain you hear is as you left ' +
            'it: export again to render it.'
        );
      }),
    ]);
  return {
    kind: 'wam',
    plugin,
    url: plugin.url,
    input: node,
    output: node,
    id: 'wam:' + name,
    instanceId,
    captureForExport: () => {
      const copies = takeState();
      // Reported by the render that clones it, which can come much later.
      copies.catch(() => {});
      return { ...plugin, getState: async () => (await copies)() };
    },
    dispose: () => {
      onDispose();
      try {
        plugin.destroy();
      } catch (err) {
        console.warn(
          '[waveform-playlist] Error destroying WAM plugin: ' +
            (err instanceof Error ? err.message : String(err))
        );
      }
    },
    setParameter: (name, value) => {
      if (typeof value !== 'number') return;
      const target = plugin.audioNode as unknown as WamParamTarget;
      void target.setParameterValues?.({ [name]: { id: name, value, normalized: false } });
    },
    getParameter: () => undefined, // WAM params are async; read via the plugin GUI
    connect: (destination: InputNode) => connect(node, destination),
    disconnect: () => disconnect(node),
  };
}
