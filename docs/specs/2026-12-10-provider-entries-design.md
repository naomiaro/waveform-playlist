# One entry per provider, and an explicit engine (#892)

## Problem

`@waveform-playlist/browser` builds to one `dist/index.mjs` that names both engines
(`import("@waveform-playlist/playout")` in `WebAudioProvider`'s default engine,
`import("@waveform-playlist/media-element-playout")` in `MediaElementProvider`), and one
`dist/index.d.ts` that imports types from both. A bundler reads every file an entry reaches,
so an app that uses one provider is asked for the other engine:

| Run (2026-12-10, packed `dev`, `playout` not installed) | Result                                                            |
| ------------------------------------------------------- | ----------------------------------------------------------------- |
| esbuild 0.28.2, app imports `MediaElementProvider` only | `✘ [ERROR] Could not resolve "@waveform-playlist/playout"`        |
| same, with `.catch()` on the two `import()` calls       | builds, no message; the unused engine is tree-shaken              |
| webpack 5.113, with or without `.catch()`               | builds, `WARNING Module not found … '@waveform-playlist/playout'` |
| esbuild over `/tone` without `@dawcore/wam`             | `✘ [ERROR] Could not resolve "@dawcore/wam"`                      |

Read, not run: `tsc` with `skipLibCheck: false` fails with TS2307 on the engine types in
`index.d.ts` for an app without the engine.

Found on the way (run, packed `dev`; the same source is on `main`, 17.0.0): `<ExportWavButton />`
from `/tone` throws `useTimeline must be used within WebAudioProvider` inside a
`WebAudioProvider`. tsup builds each entry with `splitting: false`, so `dist/tone.mjs` holds its
own copy of every context object, and the provider fills the root's.

## Decisions (maintainer, 2026-12-10)

1. One entry per provider (option b), not only `.catch()`.
2. The Tone engine is explicit: `WebAudioProvider` loads no engine of its own.
3. Each provider's own names move to its entry; the root keeps what works under both.
4. Tone is not loaded unless the app uses the Tone engine, and then when the engine is built.

## Entries

| Entry                                      | Holds                                                                                                                                                                                                                                                                                                                                                      | Engine it may name                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `@waveform-playlist/browser`               | what works under both providers: the shared context hooks (`useIsPlaying` … `useZoom`), the arrangement and annotation-store hooks, the shared controls and view parts, `TrackState`, `ClipPeaks`, `TrackClipPeaks`                                                                                                                                        | none, runtime or type                                             |
| `@waveform-playlist/browser/web-audio`     | `WebAudioProvider`, `WebAudioProviderProps`, the WebAudioProvider-only hooks (`useArrangement`, `useEditorControls`, `useEngineRefs`, `useTimeline`, `useMixer`, `useTrackReorderPreview`, `useLoop`, `useSelectedTrackId`, `useUndoRedo`) and their value types, and the parts that only work under it (list in the plan, from each part's context reads) | none                                                              |
| `@waveform-playlist/browser/media-element` | `MediaElementProvider`, its props and `MediaElementTrackConfig`, `MediaElementWaveform`, `MediaElementWaveformRoot`, `usePlaybackRate`, `useMediaElementTrack`, `PlaybackRateSelect`, their value types                                                                                                                                                    | `media-element-playout` (its default player, as today)            |
| `@waveform-playlist/browser/tone-adapter`  | `useToneAdapter` (below)                                                                                                                                                                                                                                                                                                                                   | `playout`, through `import()` only: no static `tone` or `playout` |
| `@waveform-playlist/browser/tone`          | unchanged: effects, export, meters, WAM                                                                                                                                                                                                                                                                                                                    | `tone`, `playout` (static, as today)                              |

The build gets `splitting: true` for both formats, so every context object exists once across
the entries (this fixes the `ExportWavButton` bug). tsup's CJS splitting is experimental; the
plan checks it by running `require()` of two entries under one provider.

Every optional-peer `import()` gets a `.catch()` (both engines, `@dawcore/wam`), so esbuild
leaves an unresolved one to fail at run time into the existing install hint.

## The engine prop

```tsx
import { WebAudioProvider } from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

const createAdapter = useToneAdapter({ effects, trackEffects, soundFontCache, sampleRate });
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
```

- `createAdapter: () => PlayoutAdapter | Promise<PlayoutAdapter>` becomes **required**.
- Removed from `WebAudioProvider`: `effects`, `trackEffects`, `soundFontCache`. They are the Tone
  adapter's options (`createToneAdapter`'s, as in dawcore, where the page makes the adapter).
- `sampleRate` stays on the provider with one meaning: the provisional rate before the first
  adapter exists (pre-computed peaks). Asking Tone for a rate (`configureGlobalContext`) is
  `useToneAdapter`'s `sampleRate`.
- `useToneAdapter(options)` returns a `createAdapter` that runs
  `await import('@waveform-playlist/playout')`, `configureGlobalContext`, `createToneAdapter`,
  with today's install hint when the import fails. It holds the latest `trackEffects` in a ref
  (no rebuild, as today), tells the adapter it made last of a new `soundFontCache`
  (`setSoundFontCache`, as the provider does today), and returns a new function when `effects`
  changes (today's rebuild trigger).

Rebuild trigger (maintainer, 2026-12-10, option a): a new `createAdapter` identity builds a new
engine, as a new `adapter` on `<daw-editor>` does. `useToneAdapter` returns a new function only
when `effects` changes. An inline arrow rebuilds on every render: the upgrade entry says to
wrap it in `useCallback`, and a development warning names the case when the engine is rebuilt
for a new `createAdapter` on several renders in a row.

## Upgrade entries (all on `main`: 17.0.0 exports every moved name from the root)

1. Imports: the moved names, a Find over each.
2. `WebAudioProvider` without `createAdapter` → `useToneAdapter`.
3. `effects` / `trackEffects` / `soundFontCache` props → `useToneAdapter` options.
4. `sampleRate` on the provider no longer configures Tone.
5. `createAdapter`: a new function builds a new engine (wrap an inline arrow in `useCallback`).
