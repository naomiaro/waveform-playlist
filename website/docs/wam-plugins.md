---
sidebar_position: 5
description: 'Host Web Audio Modules (WAM 2.0) plugins in React or Web Components — on the Tone.js backend (native AudioContext mode) or the native Web Audio backend'
---

# WAM Plugins

Waveform Playlist can host third-party [Web Audio Modules (WAM 2.0)](https://www.webaudiomodules.com/) plugins — effects built once and pluggable into any compatible host — mixed freely alongside the built-in Tone.js effects.

## What WAMs are

[WAM 2.0](https://www.webaudiomodules.com/) is a community standard for portable Web Audio plugins. A WAM plugin ships as an ES module URL; any WAM-compatible host (Waveform Playlist, wam-studio, or your own app) can load it, wire it into an audio graph, and mount its GUI. The [webaudiomodules.com community registry](https://www.webaudiomodules.com/community/) lists dozens of ready-to-use effects and instruments you can insert by URL — no bundling or npm install of the plugin itself required.

## Choosing an integration path

There are three ways to host WAM plugins, and their requirements differ:

| Integration                                                                                 | Audio backend    | Native-context setup  | Firefox                                                         | Plugin transport sync                                                 |
| ------------------------------------------------------------------------------------------- | ---------------- | --------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------- |
| [React hooks](#react-hooks)                                                                 | Tone.js          | Required              | ❌ ([Tone#1457](https://github.com/Tonejs/Tone.js/issues/1457)) | ❌ ([#537](https://github.com/naomiaro/waveform-playlist/issues/537)) |
| [`<daw-editor>` + `createToneAdapter()`](#web-components-daw-editor-on-the-tone-backend)    | Tone.js          | Required              | ❌ ([Tone#1457](https://github.com/Tonejs/Tone.js/issues/1457)) | ❌ ([#537](https://github.com/naomiaro/waveform-playlist/issues/537)) |
| [`<daw-editor>` + `NativePlayoutAdapter`](#web-components-daw-editor-on-the-native-backend) | Native Web Audio | None — already native | ✅                                                              | ✅                                                                    |

The **Firefox** and **setup** columns share one root cause: WAM worklets subclass the native `AudioWorkletNode` and can only live on a native `AudioContext`. The Tone.js backends normally run on a `standardized-audio-context` wrapper and must be switched into native mode (next section) — a mode Firefox can't run because of a Tone.js limitation. The native `@dawcore/transport` backend has no Tone.js in it at all, so none of that applies — including in Firefox. Both constraints are tracked upstream: [Tone#1457](https://github.com/Tonejs/Tone.js/issues/1457) for the Firefox limitation, [webaudiomodules/sdk#12](https://github.com/webaudiomodules/sdk/issues/12) for a clearer SDK error when a plugin lands on a wrapped context.

## Enable native AudioContext mode (Tone backends)

This section applies to the two **Tone.js** paths only — the native `NativePlayoutAdapter` path needs no setup and can [skip ahead](#web-components-daw-editor-on-the-native-backend).

Tone.js normally runs on a `standardized-audio-context` wrapper (for cross-browser worklet support), but WAM worklets cannot join that wrapped graph. To host WAM plugins, opt the shared global context into native mode **before any audio initialization** — before the first track loads or `createToneAdapter()` runs:

```ts
import { configureGlobalContext } from '@waveform-playlist/playout';

configureGlobalContext({ nativeAudioContext: true });
```

`configureGlobalContext` must run before `getGlobalContext()` is called by anything else (`createToneAdapter()`, which the function `useToneAdapter` returns calls when `WebAudioProvider` builds its first engine, in an effect after its first render; or a call of your own) — once the context exists, native mode can no longer be applied and a console warning is logged instead.

### Browser support (Tone backends)

| Browser       | Native context mode on Tone.js |
| ------------- | ------------------------------ |
| Chrome / Edge | ✅                             |
| Safari        | ✅                             |
| Firefox       | ❌ — falls back automatically  |

The Firefox limitation is **Tone.js's, not WAM's**: Firefox does not implement the `AudioListener` position `AudioParam`s (`positionX`/`positionY`/`positionZ`, etc.) that Tone.js's `Listener` wraps eagerly at context initialization ([Tone#1457](https://github.com/Tonejs/Tone.js/issues/1457)). `configureGlobalContext` feature-detects this (via `supportsNativeContextMode()`) and falls back to the default `standardized-audio-context` path with a `[playout]` console warning — built-in Tone.js effects keep working. Any subsequent WAM call (`addWamEffect`, `addWamEffectToTrack`, `editor.addWamPlugin`) throws with the same "requires a native AudioContext" instruction.

Firefox users are only excluded from the Tone paths: WAM hosting on the [native backend](#web-components-daw-editor-on-the-native-backend) works in Firefox, since no Tone.js is involved.

Check support yourself, and read back whether native mode actually activated:

```ts
import { supportsNativeContextMode, isNativeGlobalContext } from '@waveform-playlist/playout';

if (supportsNativeContextMode()) {
  configureGlobalContext({ nativeAudioContext: true });
}

// Later, anywhere in the app:
isNativeGlobalContext(); // true only once native mode is actually active
```

Side benefit of native mode: `sampleRate` is honored by the underlying `AudioContext` constructor. (Tone.js 15.1.22's default `standardized-audio-context` path compares the requested rate against the actual one and warns instead of forcing it.)

## React hooks

WAM support is layered onto the existing effects hooks — `useDynamicEffects()` (master chain) and `useTrackDynamicEffects()` (per-track chains), both from `@waveform-playlist/browser/tone`. Each active effect entry (`ActiveEffect` / `TrackActiveEffect`) carries a `kind: 'tone' | 'wam' | 'custom'` discriminator (`'tone'` is a built-in Tone.js effect, `'custom'` a type registered with `registerEffect()`) and, for WAM entries, the plugin's module `url`.

### Adding a WAM plugin

```tsx
import { WebAudioProvider, Waveform } from '@waveform-playlist/browser/web-audio';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  useDynamicEffects,
  useActiveEffects,
  type UseDynamicEffectsReturn,
} from '@waveform-playlist/browser/tone';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

const DELAY_URL = 'https://www.webaudiomodules.com/community/plugins/burns-audio/delay/index.js';

function App({ arrangement }: { arrangement: Arrangement }) {
  // One call: it owns the master chain. A second call would create a second,
  // empty chain, so pass this object down instead of calling the hook again.
  const masterFx = useDynamicEffects();
  const createAdapter = useToneAdapter({ effects: masterFx.masterEffects });

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <MasterRack masterFx={masterFx} />
      <Waveform />
    </WebAudioProvider>
  );
}

function MasterRack({ masterFx }: { masterFx: UseDynamicEffectsReturn }) {
  const { effects, addWamEffect, toggleBypass, removeEffect } = masterFx;
  // The chain is a source; this component re-renders when it changes.
  const activeEffects = useActiveEffects(effects);

  const handleAddDelay = () => {
    // Rejects when native-context mode is not active or the plugin fails to load.
    addWamEffect(DELAY_URL).catch(console.error);
  };

  return (
    <div>
      <button onClick={handleAddDelay}>+ Simple Delay</button>
      {activeEffects.map((effect) => (
        <div key={effect.instanceId}>
          {effect.definition.name}
          <button onClick={() => toggleBypass(effect.instanceId)}>
            {effect.bypassed ? 'Bypassed' : 'On'}
          </button>
          <button onClick={() => removeEffect(effect.instanceId)}>Remove</button>
        </div>
      ))}
    </div>
  );
}
```

`addWamEffect(url, initialState?)` (master) and `addWamEffectToTrack(trackId, url, initialState?)` (per-track) dynamically import the optional `@dawcore/wam` peer, host the plugin on the global native context, and append it to the chain. Both resolve with the new entry's `instanceId`, and both reject if native-context mode isn't active (see [above](#enable-native-audiocontext-mode-tone-backends)). If `clearAllEffects()` / `clearTrackEffects(trackId)` runs while the plugin is still loading, the plugin is destroyed and the promise rejects with an "aborted: the effects chain was cleared" error. An unmount does not abort a load: the chain and its plugins survive a StrictMode remount, Fast Refresh and a hidden `<Activity>`. Call `clearAllEffects()` / `clearTrackEffects(trackId)` to destroy hosted plugins at a known moment; otherwise they are released when the chain is garbage-collected (see [Lifetime of a chain](/docs/react/guides/effects#lifetime-of-a-chain)). `initialState`, when provided, is passed to the plugin as its initial `setState()` snapshot.

### Bypass semantics

Built-in Tone effects that have a `wet` parameter bypass by zeroing it — the node stays connected in the graph. WAM plugins have no `wet` parameter, so `toggleBypass` uses **disconnection bypass** instead: a bypassed WAM entry is dropped from the rebuilt chain entirely rather than silenced in place. Toggling it back on reinserts it at the same position. Built-in effects without a wet control (compressor, limiter, gate, 3-band EQ) and custom effects whose definition names no `wetParam` are bypassed the same way.

### Mounting a plugin's GUI

`getWamPlugin(instanceId)` (master) / `getTrackWamPlugin(trackId, instanceId)` (per-track) return the live `WamPluginInstance` handle for a hosted entry — pass it to `WamEffectGui`:

```tsx
import { WamEffectGui, type UseDynamicEffectsReturn } from '@waveform-playlist/browser/tone';

// masterFx is the object returned by the app's single useDynamicEffects() call
// (the one whose masterEffects is given to the provider). Calling the hook
// again here would create another, empty chain, and getWamPlugin(instanceId)
// would return undefined.
function EffectPanel({
  masterFx,
  instanceId,
}: {
  masterFx: UseDynamicEffectsReturn;
  instanceId: string;
}) {
  return <WamEffectGui plugin={masterFx.getWamPlugin(instanceId)} />;
}
```

`WamEffectGui` mounts the plugin's own GUI (`plugin.createGui()`) when the plugin ships one, falling back to a generic parameter panel (from `@dawcore/wam`) for headless plugins. The GUI is destroyed on unmount — GUI and audio lifecycles are independent, so unmounting the GUI never interrupts sound.

### Discovering plugins

`fetchWamLibrary` / `fetchWamDescriptor` — imported directly from `@dawcore/wam`, not re-exported by `@waveform-playlist/browser` — fetch and validate community plugin manifests:

```ts
import { fetchWamLibrary, fetchWamDescriptor } from '@dawcore/wam';

const { entries, warnings } = await fetchWamLibrary(
  'https://www.webaudiomodules.com/community/plugins.json',
  { baseUrl: 'https://www.webaudiomodules.com/community/plugins/' }
);

// The community registry still lists some WAM 1.0 entries, which addWamEffect
// (createWamInstance) rejects by apiVersion. fetchWamDescriptor gives a more
// reliable per-entry audio-I/O check when the plugin ships a static descriptor.
const descriptor = await fetchWamDescriptor(entries[0].url);
```

Declared `apiVersion` values starting with `1` mark legacy WAM 1.0 entries (rejected on insert), while an absent field usually means a WAM 2.0 SDK build.

Both take `signal` and `stallTimeout`. A manifest whose fetch receives no data for 30 seconds (no response yet, or no new bytes) makes `fetchWamLibrary` reject with an `Error` whose `name` is `'TimeoutError'`; a descriptor that stalls gives `null`, as one that cannot be read. `stallTimeout` changes the time in milliseconds (`Infinity` for no limit). An abort of `signal` rejects with its reason, and neither a stall nor an abort is wrapped in a message of the library. A `stallTimeout` that is not a number above 0 rejects, also with a `fetchFn`. A `fetchFn` of your own (an option of both) receives `{ signal }` as its second argument when a signal was given, and is not timed; an abort that lands while its response's `json()` reads the body rejects with the signal's reason too:

```ts
const controller = new AbortController();
const { entries } = await fetchWamLibrary(manifestUrl, {
  signal: controller.signal,
  stallTimeout: 10_000,
});
```

Install note: `@dawcore/wam` is an **optional peer dependency** of `@waveform-playlist/browser` — install it explicitly:

```bash
npm install @dawcore/wam
```

Without it installed, `addWamEffect`/`addWamEffectToTrack` throw a friendly install-hint error on first call. Nothing is imported eagerly, so consumers who never touch WAM APIs pay zero bundle cost.

### Exporting with WAM plugins

`useExportWav()` renders WAM entries into the exported WAV. The offline render happens on a native `OfflineAudioContext` (wrapped in a Tone `OfflineContext`), and the functions returned by `createOfflineEffectsFunction()` / `createOfflineTrackEffectsFunction(trackId)` re-instantiate each WAM plugin on that context from its URL-cached factory, transferring the state the live instance has when the export starts (`getState()`) — the same pattern as dawcore's `exportAudio()`. A knob turned or a plugin removed after that does not change the file (a plugin whose state cannot be copied, because it holds a function for example, is exported with a warning, and its later changes can get in); only a plugin removed in the moment before it has answered makes the export reject. Bypassed WAM entries stay excluded (disconnection bypass, parity with live playback), and a WAM plugin that fails to re-instantiate fails the export rather than silently rendering without it.

The offline render temporarily swaps Tone's global context while the export graph is built — don't add tracks or mutate effect chains while an export is in flight, or nodes created during that window would land on the offline context. Exports themselves are serialized internally, so overlapping `exportWav()` calls can't corrupt the global context.

## Web Components (`<daw-editor>`) on the Tone backend

The same native-context requirement applies to `<daw-editor>` when using the Tone.js adapter. Call `configureGlobalContext` before `createToneAdapter()`:

```ts
import { createToneAdapter, configureGlobalContext } from '@waveform-playlist/playout';

configureGlobalContext({ nativeAudioContext: true });
const adapter = createToneAdapter();
editor.adapter = adapter;
```

Once wired up, the full dawcore effects surface works unchanged — `editor.addWamPlugin(url)`, per-track `addTrackWamPlugin(trackId, url)`, GUI mounting (`openEffectGui`/`closeEffectGui`), persistence (`getEffectsState`/`setEffectsState`), and offline `exportAudio()` all host WAM plugins on the Tone backend exactly as they do on the native `@dawcore/transport` adapter. See the [`@dawcore/components` README](https://github.com/naomiaro/waveform-playlist/blob/main/packages/dawcore/README.md#effects) for the full effects API — this guide covers only the additional step of enabling native-context mode for the Tone adapter.

Runnable demo: `examples/dawcore-tone/wam.html` (`pnpm example:dawcore-tone`).

## Web Components (`<daw-editor>`) on the native backend

`<daw-editor>` with `NativePlayoutAdapter` (`@dawcore/transport`) is the zero-setup path: the adapter's `AudioContext` is already native, so there is no `configureGlobalContext` step and no mode to fall back from.

```ts
import { NativePlayoutAdapter } from '@dawcore/transport';

editor.adapter = new NativePlayoutAdapter(new AudioContext());
await editor.addWamPlugin(url); // just works — no native-context setup
```

Compared to the Tone paths, this backend also:

- **works in Firefox** — verified with a community plugin hosting and processing audio on Firefox 150;
- **broadcasts transport/tempo events to plugins** — the `wam-transport` bridge (play/stop state, tempo, time signature, bar position) is active here, which the Tone adapter doesn't support yet ([#537](https://github.com/naomiaro/waveform-playlist/issues/537)).

The trade-off: no built-in Tone.js effects — chains here mix WAM plugins with the registry's native Web Audio effects instead.

Runnable demo: `pnpm example:dawcore-wam` — community-library picker, GUIs, persistence, WAV export, and in-browser Faust compilation, all on the native adapter.

## Your own effects with Faust

You can write an effect in [Faust](https://faust.grame.fr/), compile it ahead of time to a WAM plugin, and load it by URL like any other, or compile it to an AudioWorklet effect and register it with `registerEffect()` from `@waveform-playlist/core`. See [Precompiled Faust Effects](./faust-effects.md) — including which generated files are LGPL or GPL, and how to leave the GPL part out.

## Limitations

- **Loading a plugin has no time limit.** `addWamEffect`, `addWamEffectToTrack`, `editor.addWamPlugin`, `editor.addTrackWamPlugin` and `createWamInstance` load the plugin's module with `import()` of its URL, which is not timed and cannot be cancelled: the call waits as long as the import does. The manifest and descriptor fetches above do have a limit. To give up on a plugin, race the call against a timer of your own; a call that resolves later still adds the plugin, so take it out of the chain then.

- **Don't mutate effect chains or add tracks while a WAV export is in flight** — the offline render swaps Tone's global context during the graph build, so nodes created in that window land on the offline context. See [Exporting with WAM plugins](#exporting-with-wam-plugins).
- **No tempo/transport broadcast on the Tone adapter** ([#537](https://github.com/naomiaro/waveform-playlist/issues/537)). `@dawcore/wam`'s transport bridge (tempo-synced delays, LFOs, arpeggiators) needs a query surface the Tone adapter's `transport` doesn't implement yet. WAM plugins on the Tone backend receive audio but no transport/tempo events (a one-time console warning notes the skip). **If you need transport sync today, use the [native backend](#web-components-daw-editor-on-the-native-backend), where the bridge is active — and which also works in Firefox.** In practice no insertable community-registry effect currently consumes transport events — the plugins that do sync (sequencers, modulators) lack effect audio I/O and are rejected at insert — so with registry plugins this gap has no audible impact.
- **Web Components (`<daw-editor>`) on the Tone adapter:** per-track effect chains use the adapter's `transport.connectTrackEffects(trackId, input, output)` hook, which supports audio tracks only — adding a per-track chain to a MIDI-only track throws. Master chains work for all track types.
- **React hooks** are unaffected by this limitation: `useTrackDynamicEffects` wires chains through the track-effects closure, which applies to audio, MIDI, and SoundFont playout tracks alike.

## See also

- [Audio Effects](/docs/react/guides/effects) — built-in Tone.js effects, custom effects registered with `registerEffect()`, and the core `useDynamicEffects`/`useTrackDynamicEffects` API
- [Hooks API Reference](/docs/react/api/hooks#effects-hooks) — full `UseDynamicEffectsReturn`/`UseTrackDynamicEffectsReturn` signatures
- [Web Components Getting Started](/docs/web-components/getting-started)
- Try it: [WAM! Kick It Up a Notch](/examples/wam-effects)
