# @dawcore/wam

Web Audio Modules (WAM 2.0) plugin hosting for the dawcore family. [WAM](https://github.com/webaudiomodules) is an open plugin standard for the Web Audio API — the browser equivalent of VST/AU. Plugins are ES modules loaded at runtime that expose an `AudioNode` for graph insertion plus their own GUIs.

This package is framework-agnostic (no Lit, no React). `@dawcore/components` consumes it as an **optional peer dependency** — `<daw-track>.addWamPlugin()` dynamic-imports it on first use, so non-WAM users pay zero bundle cost.

## Installation

```bash
npm install @dawcore/wam
```

`@dawcore/components` declares this package as an _optional_ peer dependency, so package managers won't install it for you — add it to your own dependencies (as above) to enable the WAM methods on `<daw-editor>` and `<daw-track>`. Standalone use (any Web Audio app) needs no other packages.

## Using with `@dawcore/components`

The typical path: install this package next to `@dawcore/components` and use the WAM methods on `<daw-editor>` (master chain) and `<daw-track>` (per-track chain). Host initialization is implicit — the first `addWamPlugin()` call sets up the WAM host on the editor's AudioContext.

```javascript
const editor = document.querySelector('daw-editor');
const track = document.querySelector('daw-track');

// Load a plugin into a chain (the AudioContext must be running — call this
// from a user gesture). WAM entries are ordinary chain entries: bypass,
// move, remove, and the daw-effect-* events all work.
const wamId = await track.addWamPlugin(
  'https://www.webaudiomodules.com/community/plugins/burns-audio/delay/index.js'
);
const masterId = await editor.addWamPlugin(url); // master chain

// Plugin GUIs mount into a container YOU provide. Close hides without
// interrupting audio; the element is cached for instant reopen.
await track.openEffectGui(wamId, myPanelElement);
track.closeEffectGui(wamId);

// Persistence: serialize chains (WAM entries carry the plugin's getState()
// snapshot), restore later. An unreachable URL becomes a bypassed
// passthrough placeholder (daw-effect-error fires, the rest restores).
const saved = await track.getEffectsState();
await track.setEffectsState(saved);

// Transport sync is automatic: dawcore broadcasts wam-transport events
// (tempo, time signature, bar position, playing state) to every loaded
// plugin on play/pause/stop/seek and tempo/meter changes, and during
// playback whenever the playhead crosses a tempo-map boundary or loops
// (driven by the transport's Worker timer, so it keeps working in a
// hidden tab).

// Offline export renders through all chains — WAM plugins are
// re-instantiated on the OfflineAudioContext with their saved state
// (worklets are bound to one context).
const audioBuffer = await editor.exportAudio();
```

See [`examples/dawcore-wam/`](https://github.com/naomiaro/waveform-playlist/tree/main/examples/dawcore-wam) for a runnable end-to-end demo (`pnpm example:dawcore-wam`): URL paste, community-library picker, GUIs, bypass/reorder, localStorage persistence with reload, and WAV export.

**CORS note:** plugins load cross-origin via dynamic `import()`, so they must be served with permissive CORS headers. The [webaudiomodules.com community registry](https://www.webaudiomodules.com/community/plugins.json) plugins (the burns-audio / Sequencer Party pack and the Wimmics WAM 2.x plugins) work; self-hosted plugins need `Access-Control-Allow-Origin` on the plugin files. Note the registry also lists WAM 1.0 and instrument-only plugins — those are rejected at load time with a clear error (this host supports WAM 2.x effects with audio input and output).

## Custom effects with Faust

You don't have to wait for someone to publish the effect you need — [Faust](https://faust.grame.fr/) is a DSP language that compiles to a standard WAM 2.0 bundle via [`@shren/faust2wam`](https://www.npmjs.com/package/@shren/faust2wam). The generated plugins load through `addWamPlugin(url)` with **zero special handling**: descriptor validation, chain insertion, bypass, the auto-generated GUI, `getState()`/`setState()` persistence, and offline export all work out of the box.

This section is the short version. The [Precompiled Faust Effects guide](https://naomiaro.github.io/waveform-playlist/docs/faust-effects) covers it step by step, including a second route that needs no WAM host, loading in React, and the licences of what the compiler writes.

The complete workflow, starting from a one-line lowpass filter:

**1. Write the DSP** (`lowpass.dsp`) — every `hslider`/`vslider`/`checkbox` declaration becomes a WAM parameter _and_ a control in the auto-generated GUI:

```text
import("stdfaust.lib");
process = fi.lowpass(2, hslider("cutoff", 1000, 20, 20000, 1));
```

(That's a mono filter. Track chains are stereo, so in practice duplicate it across both channels: `cutoff = hslider("cutoff", 1000, 20, 20000, 1); process = fi.lowpass(2, cutoff), fi.lowpass(2, cutoff);` — or reach for the stereo demos in the standard library like `dm.zita_light` or `dm.flanger_demo`.)

**2. Compile it** with the `faust2wam` CLI from npm (no Faust toolchain needed — the compiler ships as WebAssembly):

```bash
npm install -D @shren/faust2wam
mkdir -p out   # the CLI does not create missing parent directories
npx faust2wam lowpass.dsp out/lowpass
```

**3. Host the bundle** — `out/lowpass/` is a self-contained static directory (`index.js`, `descriptor.json`, `dsp-module.wasm`, dsp metadata, and vendored `sdk/`, `sdk-parammgr/`, `faustwasm/`, `faust-ui/` runtimes). Serve it from any static host; cross-origin hosting needs `Access-Control-Allow-Origin` headers (see the CORS note above). The `fftw/` and `host/` directories and the `.map`/`.d.ts` files are only needed for `-fft` plugins and standalone testing — safe to omit when hosting plain effects.

**Licences in that folder:** `faustwasm/` is LGPL, the generated `index.js` is LGPL-3.0, the WAM SDK is MIT, and `faust-ui/` (with `gui.js`) is **GPL-3.0-or-later**. If you cannot ship GPL code, delete `faust-ui/` and `gui.js` and remove the `gui.js` import and the `createGui()` method from `index.js`; the plugin then has no GUI of its own and hosts fall back to the generic parameter panel. The guide has the details.

**4. Load it**:

```javascript
await track.addWamPlugin('https://your-host/out/lowpass/index.js');
```

Three pre-compiled Faust effects (the stereo lowpass, a `dm.zita_light` reverb, a `dm.flanger_demo` flanger), built **without faust-ui**, are bundled with the repo's example under [`website/static/faust-wams/`](https://github.com/naomiaro/waveform-playlist/tree/main/website/static/faust-wams) — each directory includes its `.dsp` source. Run `pnpm example:dawcore-wam` and click the buttons in the "Faust effects" section.

Faust-generated plugins are well-behaved WAM citizens; quirks observed (none need host-side handling):

- `getState()` returns a **flat parameter map** keyed by Faust paths (`{ "/Lowpass/cutoff": 250 }`) rather than the `{ params: ... }` envelope some plugins use. State is treated as an opaque snapshot, so persistence and offline cloning work unchanged.
- The descriptor always reports `hasMidiInput: true`, even for pure audio effects — harmless (effect validation only requires audio input + output).
- With faust-ui kept, the GUI element sizes itself from faust-ui's computed `minWidth`/`minHeight` (inline styles, scrollable container) and lays out fine in a normal document flow without a fixed-size plugin window. With faust-ui removed, the plugin's `createGui()` resolves with no element — the WAM SDK's way of saying "no GUI" — and `openEffectGui` / `<WamEffectGui>` show the generic parameter panel.
- Parameter names/addresses derive from the DSP source (`declare name` + control labels), and the descriptor identifier becomes `fr.grame.faust.<name>` with vendor `Faust User`.

**No build step at all?** [`@dawcore/faust`](https://www.npmjs.com/package/@dawcore/faust) compiles Faust DSP source **in the browser** — paste code, get a live plugin. It wraps `@shren/faust2wam`'s browser API (the same `generate()` the CLI uses). `<daw-track>.addFaustEffect(dspCode)` uses it (optional peer dep, ~2.5 MB gzipped compiler loaded on first use only) and instantiates the result through this package's `createWamInstanceFromFactory`.

## Standalone Usage

### Host initialization

The WAM host is a one-time per-AudioContext setup that creates a plugin group for event routing between plugins on the same context.

```typescript
import { ensureWamHost } from '@dawcore/wam';

// Idempotent: concurrent and repeated calls for the same context share
// one initialization and resolve to the same host group.
const { hostGroupId } = await ensureWamHost(audioContext);
```

- Realtime contexts must be **running** (resume after a user gesture first) — host init loads an AudioWorklet module.
- `OfflineAudioContext` is accepted while `'suspended'`: offline rendering initializes the host _before_ `startRendering()`.

### Plugin discovery

Two standard ways to find plugins in the WAM ecosystem, both supported:

**URL paste** — a direct URL to a plugin's ES module (its `index.js`) loads as-is. The descriptor is validated at load time, so a pasted URL either becomes a live plugin or fails with a clear error. Loading the module (`import()` of its URL) has no time limit: the import is not timed and cannot be cancelled, and the call waits as long as it does.

```typescript
import { createWamInstance } from '@dawcore/wam';

const plugin = await createWamInstance(
  'https://www.webaudiomodules.com/community/plugins/burns-audio/distortion/index.js',
  audioContext,
  hostGroupId
);
```

**`library.json` manifests** — JSON files listing plugins with metadata, used by WAM plugin collections:

```typescript
import { fetchWamLibrary } from '@dawcore/wam';

const { entries, warnings } = await fetchWamLibrary(
  'https://www.webaudiomodules.com/community/plugins.json',
  { baseUrl: 'https://www.webaudiomodules.com/community/plugins/' }
);
// entries: [{ name, url, description?, vendor?, thumbnail?, keywords?, category? }, ...]
// warnings: per-entry messages for invalid entries that were skipped
```

The default fetch is `@waveform-playlist/core`'s `fetchArrayBuffer`: a manifest that receives no data for 30 seconds (no response yet, or no new bytes) rejects with an `Error` whose `name` is `'TimeoutError'`. Pass `stallTimeout` (milliseconds, `Infinity` for no limit) to change the time and `signal` to abort; an abort rejects with the signal's reason. Neither is wrapped in a message of the library, also when the abort lands while the response of a `fetchFn` reads its body. A `stallTimeout` that is not a number above 0 rejects, also with a `fetchFn`, and a signal passed where the options go (`fetchWamLibrary(url, signal)`) rejects with a `TypeError` that names the new shape. When a signal was given, a `fetchFn` of your own receives `{ signal }` as its second argument; it is not timed. The library's messages name the manifest without its query string, fragment, user name and password; a response that is not ok rejects with `[waveform-playlist] fetchWamLibrary: Failed to fetch <url>: <status>`, with the default fetch and with a `fetchFn`.

An entry's `url` feeds straight into `createWamInstance(url, ...)`. Descriptor validation still happens at load time — manifests can lie.

**Factories without URLs** — when you already hold a WebAudioModule class (e.g. one generated in-browser by [`@dawcore/faust`](https://www.npmjs.com/package/@dawcore/faust)), instantiate it through the same validate/wrap pipeline with `createWamInstanceFromFactory`:

```typescript
import { createWamInstanceFromFactory } from '@dawcore/wam';

const plugin = await createWamInstanceFromFactory(WamClass, audioContext, hostGroupId, {
  initialState: savedState, // optional
  label: 'My Lowpass', // names the plugin in validation errors
});
```

The resulting instance has no `url`, so it cannot be cloned via `cloneInstanceInto` — re-create it from its original source (for Faust entries, recompile the DSP) on the target context instead.

#### Supported manifest schema

`fetchWamLibrary` supports the common denominator of the public WAM collections (the [webaudiomodules.com community registry](https://www.webaudiomodules.com/community/plugins.json) with the burns-audio pack, and pedalboard2/wam-studio libraries listing wam-examples plugins). A manifest is either:

- a **top-level array** of entries, or
- an **object with a `plugins` array** of entries (extra fields like `name`, `id`, `version`, `presets`, `includes` are ignored).

Each entry is either:

- an **object** — `name` (required) plus a plugin URL in `url` or `path` (required). Optional fields are passed through when well-formed: `description` (string), `vendor` (string), `thumbnail` (string URL), `keywords` (string array), `category` (string or string array — normalized to a non-empty array of trimmed strings, e.g. `["Effect"]`). Unknown fields are ignored.
- a **bare URL string** — the plugin URL; a display name is derived from the URL path (generic segments like `index.js`, `dist`, `src` are skipped, so `…/quadrafuzz/dist/index.js` becomes `quadrafuzz`).

Relative plugin and thumbnail URLs are resolved against the manifest URL — or against `options.baseUrl` for registries (like webaudiomodules.com) that keep paths relative to a directory next to the manifest.

Invalid entries (missing name, missing/unresolvable URL) are skipped with a per-entry message collected into `warnings` — one bad entry never fails the manifest. An unreachable manifest, invalid JSON, an unrecognized shape, or zero valid entries rejects with a `[waveform-playlist]`-prefixed error; a stall rejects with its `TimeoutError` and an abort with the signal's reason, as they are.

`category` (e.g. `Effect`/`Modulation`/`Instrument`/`MIDI`/`Video`, as tagged by the webaudiomodules.com registry) is a cheap fallback for filtering non-effect entries out of a picker UI before ever loading them — see descriptor probing below for a more reliable, per-entry check.

#### Descriptor probing

`category` is manifest-supplied and can be wrong or absent. `fetchWamDescriptor` reads the static `descriptor.json` that WAM SDK builds ship next to the plugin module, for a more reliable audio-I/O and WAM-version check before committing to `createWamInstance`:

```typescript
import { fetchWamDescriptor } from '@dawcore/wam';

const info = await fetchWamDescriptor(
  'https://www.webaudiomodules.com/community/plugins/burns-audio/delay/index.js'
);
// info: { apiVersion?, hasAudioInput?, hasAudioOutput?, hasMidiInput?, hasMidiOutput?, isInstrument? } | null
```

Best-effort and read-only — returns `null` when the plugin ships no readable descriptor (unreachable, non-OK response, invalid JSON, wrong shape, or no data for `stallTimeout`, 30 seconds by default); an abort of `signal` rejects with its reason instead. Absence is expected for many registries, not an error. A descriptor with no boolean flags resolves to `{}` (distinct from `null`): the SDK defaults `hasAudioInput`/`hasAudioOutput` to `true` at runtime, so treat a **missing** flag as capable and gate only on an explicit `false` — never require `=== true`. `apiVersion` is asymmetric the same way: the SDK only stamps it reliably on the _runtime_ instance descriptor, so a static probe can positively identify WAM 1.0 (a declared value starting with `"1"`) but an absent field usually just means a WAM 2.0 build that omitted it. `createWamInstance` remains authoritative at load time regardless of what this probe reports.

### Plugin GUIs

WAM plugins ship their own GUIs. `createWamInstance` exposes them as optional passthroughs — `plugin.createGui()` returns an `HTMLElement` you mount anywhere; `plugin.destroyGui(el)` releases it. Both are `undefined` for headless plugins. The GUI lifecycle is independent of the audio lifecycle: hiding or destroying a GUI never stops audio processing.

```typescript
if (plugin.createGui) {
  const gui = await plugin.createGui();
  myPanel.appendChild(gui);
  // later: plugin.destroyGui?.(gui);
}
```

### Generic parameter panel

For plugins without a GUI (or when `createGui` throws), build a plain-DOM panel of labeled range sliders from the plugin's parameter metadata:

```typescript
import { createWamParameterPanel, createParameterPanel } from '@dawcore/wam';

// From a WamNode: getParameterInfo(), sliders at the values of getParameterValues()
// (the defaults for a node without it), edits wired to setParameterValues
const panel = await createWamParameterPanel(plugin.audioNode);
myPanel.appendChild(panel);

// Or from your own metadata (one code path for any "no custom GUI" effect)
const generic = createParameterPanel(
  [{ id: 'frequency', min: 20, max: 20000, step: 1, value: 1000, unit: 'Hz' }],
  (paramId, value) => console.log(paramId, value)
);
```

The panel is unstyled-but-themable: it reads the dawcore CSS custom properties (`--daw-controls-text`, `--daw-controls-background`, `--daw-wave-color`) with sensible fallbacks, and exposes stable class names (`daw-param-panel`, `daw-param-row`, `daw-param-name`, `daw-param-value`, `daw-param-slider`) for external styling.

### Transport sync

`createWamTransportBridge(transport, getPluginNodes)` broadcasts `wam-transport` events (`{ playing, tempo, timeSigNumerator, timeSigDenominator, currentBar, currentBarStarted }`) to all live plugin nodes so tempo-synced effects (delays, LFOs, arpeggiators) lock to the timeline. It rebroadcasts on play/pause/stop/seek, tempo/meter changes and clock discontinuities, and on every transport `tick` (`@dawcore/transport` ≥ 0.0.15; one per Worker-driven scheduler tick while playing, so it keeps working in a hidden tab) it rebroadcasts when the playhead crossed a tempo/meter-map boundary or moved against the audio clock (a loop wrap; the beginning of a play, whose position rests for the first 13 to 25 ms) — none of them emits a transport event. It never polls `requestAnimationFrame`.

```typescript
import { createWamTransportBridge } from '@dawcore/wam';

const bridge = createWamTransportBridge(adapter.transport, () => liveNodes);
bridge.notifyNodeAdded(node); // push current state to a plugin added mid-playback
bridge.dispose();
```

The `transport` argument is structural (`TransportQueryLike`) — `@dawcore/transport`'s `Transport` satisfies it. `@dawcore/components` creates the bridge automatically on the first `addWamPlugin()`.

### Offline rendering

WAM plugin nodes are AudioWorklets bound to one AudioContext — they cannot be moved to an `OfflineAudioContext`. `cloneInstanceInto(instance, offlineCtx, hostGroupId)` re-instantiates a plugin from its URL-cached factory on the offline context and transfers its `getState()` snapshot:

```typescript
import { ensureWamHost, cloneInstanceInto } from '@dawcore/wam';

const { hostGroupId } = await ensureWamHost(offlineCtx); // OK while 'suspended'
const offlinePlugin = await cloneInstanceInto(plugin, offlineCtx, hostGroupId);
// ...render...
offlinePlugin.destroy();
```

This is how `<daw-editor>.exportAudio()` renders WAM chains offline: each persisted entry is re-instantiated on the `OfflineAudioContext` with its saved state, and all offline instances are destroyed after rendering.

## Examples & Documentation

- [`examples/dawcore-wam/`](https://github.com/naomiaro/waveform-playlist/tree/main/examples/dawcore-wam) — end-to-end demo (`pnpm example:dawcore-wam`)
- Guides: [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/docs/web-components/getting-started)

## License

MIT
