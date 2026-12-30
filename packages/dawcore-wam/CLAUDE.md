# @dawcore/wam Package

**Purpose:** Framework-agnostic WAM 2.0 (Web Audio Modules) plugin hosting. Consumed by `@dawcore/components` as an optional peer dep via dynamic import (the `@dawcore/midi` pattern) — non-WAM users pay zero bundle cost.

**Build/test:** tsup (CJS+ESM+DTS); the build does not run `pnpm typecheck`. Tests: `cd packages/dawcore-wam && npx vitest run`. Scaffold mirrors `packages/dawcore-midi`.

## Conventions

- **SDK deps are exact-pinned** (`@webaudiomodules/api`, `@webaudiomodules/sdk` — alpha/zerover). A breaking SDK bump must touch only this package.
- **No DOM/Lit/React** — anything UI-flavored ships as plain-DOM factories so a React layer can reuse it.
- Test-only helpers (e.g. `_resetWamHostCacheForTests`) are exported from their module but **not** from `src/index.ts` — tests deep-import from `../src/<module>`.
- Mock the SDK boundary in tests with `vi.hoisted` + `vi.mock('@webaudiomodules/sdk', ...)` — a plain `const fn = vi.fn()` referenced in a mock factory hits the TDZ because the factory executes during import resolution.
- **No package-level vitest config (node env).** DOM-needing test files opt in per-file with a `// @vitest-environment happy-dom` docblock (see `__tests__/gui.test.ts`); `happy-dom` is a devDep.
- **happy-dom strips `var()` from known color properties** (`color`, `background`) on inline styles but passes it through for `accent-color`. Don't assert panel color/background vars in tests — assert class hooks + slider `accentColor` instead; the var() fallbacks are browser-verified.

## Host Initialization (`src/host.ts`)

`ensureWamHost(audioContext)` — idempotent per context (WeakMap of in-flight promises; concurrent callers share one init), failure-evicting (retry re-inits). State guards: `closed` rejects; realtime contexts must be `running` (worklet load needs a post-gesture resume); **`OfflineAudioContext` is accepted while `'suspended'`** (detected via `'startRendering' in ctx`) — offline rendering inits the host _before_ `startRendering()`, so a plain running-check would make offline WAM export impossible.

## Plugin Loader (`src/loader.ts`)

- `loadWamFactory(url, importFn?)` — dynamic `import(url)` → default export. Not timed: an `import()` cannot be cancelled, so a stall limit could only abandon it (documented in the WAM guide's Limitations). Cached per URL (in-flight promise shared, failures evicted for retry). `importFn` is injectable for tests — never `vi.mock` dynamic URL imports.
- `createWamInstance(url, ctx, hostGroupId, { initialState?, importFn? })` — load → `factory.createInstance(hostGroupId, ctx)` → **validate descriptor AFTER instantiation** (many plugins only expose it on the instance) → optional `setState(initialState)`. Validation or state failure destroys the instance before throwing.
- `createWamInstanceFromFactory(factory, ctx, hostGroupId, { initialState?, label? })` — same instantiate/validate/wrap pipeline (shared `instantiateAndWrap` internal) for an already-obtained WebAudioModule class, e.g. one generated in-browser by `@dawcore/faust`. The resulting `WamPluginInstance` has **no `url`** (`url?` is optional on the type), and `cloneInstanceInto` rejects url-less instances with a clear error — re-create from the original source (Faust: recompile) on the target context instead. `label` names the plugin in validation errors.
- **Effect-only validation**: `apiVersion` must be `2.x`; `hasAudioInput` AND `hasAudioOutput` required — instrument-only plugins are rejected with an explanatory error (MIDI/instrument hosting is out of scope).
- **The community registry mixes WAM 1.0 entries** — e.g. wimmics/BigMuff fails `createWamInstance` with the apiVersion error. Known-good WAM 2.0 effects for demos: `burns-audio/delay` ("Simple Delay"), `burns-audio/distortion`. Of the 58 community entries, 33 declare `apiVersion: "1.x"` in their static `descriptor.json` (all Wimmics/legacy) — a static probe can _positively_ identify these. The other 25 OMIT `apiVersion` entirely (WAM 2.0 SDK builds) — the SDK only stamps `apiVersion` on the RUNTIME instance descriptor, never reliably on the static file. **The picker rule everywhere** is therefore `apiVersion?.startsWith('1')` → legacy/not insertable, and **absent → insertable** (never require the field, never treat absence as 1.0). `createWamInstance` stays authoritative at load time regardless of what the static probe says.
- **burns-audio plugin quirks (measured):** simpleDistortion's defaults are near-transparent (−6 dB pad, no added harmonics — `overdrive` defaults to its declared MINIMUM of 1); crank `overdrive` toward 10 for audible demos. Their bundled GUIs can send values past declared param ranges (e.g. `level` 2.22 vs [0,2]) — the browser clamps with console warnings; cosmetic plugin-side bug, not a host issue.
- **`defaultImport` carries `/* webpackIgnore: true */ /* @vite-ignore */`** — both directives are load-bearing (see root CLAUDE.md pattern #14); don't strip either when touching the loader.
- Wrapper `WamPluginInstance` has idempotent `destroy()` (audio only) plus **optional `createGui`/`destroyGui` passthroughs** — present only when the underlying WebAudioModule exposes them (GUI lifecycle lives on the module, NOT the audioNode; absence = headless plugin = consumer falls back to the generic panel). `destroy()` never touches GUIs — the GUI/audio lifecycles are deliberately split (wam-studio `Models/Plugin.ts` pattern). Types are structural (`WamFactory`, `WamPluginAudioNode`) rather than the SDK's alpha typings — keeps the public surface stable across SDK bumps.

## GUI Helpers (`src/gui.ts`)

- **Plain-DOM factories** (see Conventions). `createParameterPanel(params, onChange)` is the sync generic builder (one labeled `<input type="range">` per `ParameterPanelParam`); `createWamParameterPanel(node, { onParamChange? })` awaits `node.getParameterInfo()`, maps `WamParameterInfoLike` ({id, label, minValue, maxValue, defaultValue, discreteStep, units}) onto panel params, and wires edits to `node.setParameterValues` unless `onParamChange` overrides the routing (dawcore overrides it to route through its setParams op so `daw-effect-change` fires).
- **Spec-aligned defaults**: absent `minValue`/`maxValue` → 0..1 (WAM spec default range); absent `discreteStep` → `step="any"`; initial value = `defaultValue` clamped, else `min`.
- **Boundary validation, never fail the panel**: malformed entries (no id, invalid range, non-object info) skip with `[waveform-playlist]` warnings; zero usable params renders a "No adjustable parameters." empty state; a non-object `getParameterInfo()` result throws.
- **Themable via `--daw-*` vars** with fallbacks (`--daw-controls-text`, `--daw-controls-background`, `--daw-wave-color` for slider accent) + stable class names (`daw-param-panel`, `daw-param-row`, `daw-param-name`, `daw-param-value`, `daw-param-slider`).
- **A scroll that starts on a slider changes nothing:** each `pointerdown` goes to core's `followSliderTouch` (#1293).

## Library Discovery (`src/library.ts`)

- `fetchWamLibrary(manifestUrl, { fetchFn?, baseUrl?, signal?, stallTimeout? })` → `{ entries, warnings }` — fetch + schema-validate `library.json` manifests at the boundary. The default fetch is core's `fetchArrayBuffer` plus a JSON decode (`defaultFetch(stallTimeout)`, internal); `fetchFn` is injectable (structural `WamManifestResponse`, no full `Response` needed), receives `{ signal }` when one was given and is not timed. In the catch around the fetch and the one around `json()`, `rethrowAbortOrTimeout` throws the signal's reason when it aborted and rethrows an error named `TimeoutError` or `AbortError` as it is (`isAbortOrTimeout`), never wrapped as "could not fetch" or "not valid JSON"; the signal is checked again after the parse for a `fetchFn` that ignored it. A signal passed where the options go is refused first (core's `refuseSignalAsOptions`, in `fetchWamDescriptor` too); then `stallTimeout` is checked (`assertStallTimeout`, core's `assertTimeLimit`), with a `fetchFn` too. Messages name the manifest by core's `sourceLabel`; a not-ok response reads `fetchWamLibrary: Failed to fetch <label>: <status>` whatever the fetch, and a failure of the default fetch is core's message with the `fetchWamLibrary: ` prefix (it already names the manifest). No caching by design.
- **Common-denominator schema** (surveyed from webaudiomodules.com community `plugins.json` and pedalboard2/wam-studio libraries): top-level array OR `{ plugins: [...] }`; entries are objects (`name` + `url`/`path` required; optional description/vendor/thumbnail/keywords/category passed through when well-formed; `category` normalized to a non-empty array of trimmed, non-empty strings (bare string wrapped, non-strings/blank strings dropped, empty-after-filter omitted) — the community registry categorizes every entry (Effect/Modulation/Instrument/MIDI/Video) and consumers use it as the insertability fallback when no descriptor is available) or bare URL strings (name derived from URL, skipping generic segments like `index.js`/`dist`/`src`).
- Relative plugin/thumbnail URLs resolve against the manifest URL; **`baseUrl` option exists because webaudiomodules.com keeps `path` relative to `community/plugins/`, not the manifest** — manifest-relative resolution alone 404s there.
- Invalid entries skip with `[waveform-playlist]`-prefixed messages collected into `warnings` (never fail the manifest); unreachable/invalid-JSON/unrecognized-shape/zero-valid-entries reject. Entry `url` feeds straight into `createWamInstance` — descriptor validation stays at load time.
- Real-world fixture manifests live as constants in `__tests__/library.test.ts` with source URLs in comments.
- webaudiomodules.com serves manifest/descriptor JSON only to browser-like user agents — scripted surveys need a curl/browser UA (python urllib's default UA gets HTTP 403 across the board).
- `fetchWamDescriptor(pluginUrl, { fetchFn?, signal?, stallTimeout? })` → `WamDescriptorInfo | null` — best-effort probe of the static `descriptor.json` SDK builds ship next to the module (`.../index.js` → `.../descriptor.json`); audio-I/O truth where registry `category` lies (e.g. "Audio Input" is tagged Effect but has `hasAudioInput=false`). Null on ANY failure by contract, a stall included (no throw, no warning); the rejections are an abort of `signal`, with its reason (checked after the fetch and in the `json()` catch), and a `stallTimeout` that is not a number above 0 (checked first) — absence is expected for non-SDK registries; callers fall back to `category`, and `createWamInstance` stays authoritative. **Absent flags ≠ false**: static descriptors may omit flags (2 of 58 community entries do) and the SDK runtime-defaults audio I/O to `true` — gate on `!== false`, never `=== true`. A flag-less descriptor returns `{}`, distinct from `null`. **`apiVersion`** is also passed through when the payload has it as a non-empty string; an absent field means "unknown", typically a 2.0 SDK build (the picker rule under "Plugin Loader").

## Offline Cloning (`cloneInstanceInto`)

`cloneInstanceInto(instance, targetContext, hostGroupId)` — WAM nodes are AudioWorklets bound to one context; offline rendering re-instantiates from the URL-cached factory on the OfflineAudioContext and transfers `getState()` (wam-studio `cloneInto` pattern).

## Transport Bridge (`src/transport-bridge.ts`)

`createWamTransportBridge(transport, getPluginNodes)` — broadcasts `wam-transport` events ({playing, tempo, timeSig, currentBar, currentBarStarted}) to all live plugin nodes on play/pause/stop/seek/discontinuity/tempochange/meterchange.

- **Variable-tempo boundary crossings and loop wraps emit no transport event** (the transport's `loop` event means the loop RANGE changed, not a wrap) — the bridge subscribes to the transport's `tick` event (one per Worker-driven scheduler tick while playing, `@dawcore/transport` ≥ 0.0.15), compares tempo/meter at the playhead and rebroadcasts on change or when the position reads LOWER than at the last tick/broadcast (the wrap). An older transport that emits no `tick` still gets the event-driven rebroadcasts, just not boundary detection.
- **Never poll on rAF here:** rAF stops in a hidden tab while the transport keeps playing, so plugins would go stale; the test file stubs `requestAnimationFrame` to throw.
- Subscribing to `discontinuity` means the transport's one-time console diagnostic for it is not printed on pages hosting a WAM plugin (it warns only with no listener).
- `__tests__/transport-bridge.integration.test.ts` runs the bridge against the REAL `Transport` (devDependency, fake timers, setTimeout fallback) — the structural `TransportQueryLike` is otherwise only mock-tested.
- `currentBarStarted` is AudioContext time: `ctx.currentTime - (transportSeconds - barStartSeconds)`.
- Structural `TransportQueryLike` keeps the transport package plugin-free; `WamTransportNode.scheduleEvents` is optional (the loader's structural node type can't require it) and guarded.
- dawcore's `EffectsManager` creates the bridge lazily on first `addWamPlugin`, feeds it the live-node Set (entries' dispose closures self-remove), and skips it with a one-time `[waveform-playlist]` console.warn when the adapter transport lacks the query surface (e.g. the Tone adapter, #537).

## Browser & Node Reality

**Firefox hosts WAM fine on a plain native AudioContext** (verified on Firefox 150: `ensureWamHost` + `createWamInstance` + offline render through burns-audio delay) — the repo's Firefox limitation is Tone's Listener (playout), never WAM/Gecko. Playwright probe recipe: `firefox.launch({ firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 } })`; prefer OfflineAudioContext probes (no gesture/autoplay dance at all).

**`plugin.audioNode` is often NOT an `AudioWorkletNode`** — SDK composite nodes extend GainNode (e.g. burns-audio `DelayPluginNode`). Assert `instanceof AudioNode` or measured signal, never `instanceof AudioWorkletNode`.

**No insertable registry effect consumes transport events.** The `wam-transport`/`tempo` strings in every SDK bundle are serializer plumbing (identical counts across delay/distortion/reverb/EQ); the syncing plugins (sequencers/modulators) lack effect audio I/O and are rejected at insert.

## Reference Implementation

wam-studio (local checkout at `~/Code/wam-studio`) — `public/src/Models/Plugin.ts` shows the full plugin lifecycle: `createInstance(hostGroupId, ctx)`, GUI/audio lifecycle split (`createGui`/`destroyGui` independent of `audioNode.destroy()`), and `cloneInto(offlineCtx, groupId)` for offline rendering via getState/setState transfer.
