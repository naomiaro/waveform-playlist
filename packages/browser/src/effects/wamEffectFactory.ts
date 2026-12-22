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

export function createWamEffectInstance(plugin: WamPluginInstance): WamEffectInstance {
  const node = plugin.audioNode as unknown as AudioNode;
  const instanceId = 'wam_' + ++wamInstanceCounter;
  const name = plugin.descriptor?.name ?? plugin.url ?? 'plugin';
  // A plugin destroyed while it is asked for its state never answers (the WAM
  // SDK closes its port), and the export would wait for ever.
  let onDispose: () => void = () => {};
  const disposed = new Promise<void>((resolve) => (onDispose = resolve));
  const readState = async (): Promise<unknown> =>
    Promise.race([
      plugin.getState(),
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
      const state = readState();
      // Reported by the render that clones it, which can come much later.
      state.catch(() => {});
      return { ...plugin, getState: () => state };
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
