# React Package (`@dawcore/react`)

## One package, nine entries

Everything React is this package. An app installs `@dawcore/react` and imports from the entry that exports the name; the decision and its rules are in root `CLAUDE.md`, "One React Package with Entries".

| Entry                                                         | Source                                                                                            | Notes                        |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------- |
| `.`, `/web-audio`, `/media-element`, `/tone-adapter`, `/tone` | `src/index.tsx`, `src/web-audio.ts`, `src/media-element.ts`, `src/tone-adapter.ts`, `src/tone.ts` | the topic files below        |
| `/ui`                                                         | `src/ui/`                                                                                         | `notes/ui-entry.md`          |
| `/annotations`                                                | `src/annotations/`                                                                                | `notes/annotations-entry.md` |
| `/recording`                                                  | `src/recording/`                                                                                  | `notes/recording-entry.md`   |
| `/spectrogram`                                                | `src/spectrogram/`                                                                                | `notes/spectrogram-entry.md` |

- **Build:** `pnpm --filter @dawcore/react build` (typecheck, tsup with `splitting: true` so the entries share chunks, and `import.meta.url` defined as `undefined` in the `cjs` files, where it is a syntax error, then `scripts/build/entry-engines-check.mjs` over `dist`).
- **Tests:** `npx vitest run` here runs every test of the package, in two projects (`vitest.config.ts`): `jsdom` for the tests under `src/ui`, `src/recording` and `src/spectrogram`, `node` for the rest (a test there that needs a DOM names its environment in its first line). `npx vitest run --project jsdom src/ui` runs one folder.
- **Which folder an entry may reach** is `src/__tests__/entryLayers.test.ts`. Before importing across folders, read its table: `ui` imports nothing outside `src/ui`, and no provider file imports from `annotations`, `recording` or `spectrogram`.
- **Storybook:** `pnpm storybook` from the repository root; the config is `.storybook/`, the stories are in `src/ui/stories/` (outside every typecheck).

## Notes by topic

The notes of this package are in `notes/`, one file per topic. Read the file for the part you are about to change, before changing it; a section that another document cites by its title is listed under the file that holds it. A new note goes into the topic file it belongs to (a new file for a new topic, with a row here), and into this file only when it applies to the whole package.

### Effects and WAV export: `notes/effects-and-export.md`

Read before touching `effects/`, `useDynamicEffects`, `useTrackDynamicEffects`, the effects rack or `useExportWav`.

- Audio Effects Architecture
- WAV Export (useExportWav)

### Peaks and sample rate: `notes/peaks.md`

Read before touching peak generation, the peak worker, `waveformDataLoader.ts`, pre-computed peaks or anything that reads the sample rate.

- Web Worker Peak Generation
- Given Peaks, Generated Peaks and `regeneratePeaks`
- AudioContext Is the Single Source of Truth for Sample Rate
- sampleRate From Context (Not Props)
- Aligned Peak Resampling (waveformDataLoader.ts)
- AudioBuffer Deduplication in Peak Generation
- Shared Clip Pixel Width

### Contexts and render boundaries: `notes/contexts.md`

Read before adding a field to a context, reading a context in a component, changing a hook in `contexts/providerContexts.ts`, or changing a memo boundary in the visualization.

- Memo Boundaries in the Visualization
- Selection Has Its Own Context
- Resting Cursor Position and Active Annotation Have Their Own Contexts
- Contexts Are Grouped by Change Rate

### Provider internals and the shared context objects: `notes/provider-internals.md`

Read before changing `WebAudioProvider.tsx`, `MediaElementProvider.tsx` or `providerInternals/` (the list of its files, with the hooks `WebAudioProvider` is made of, is in the first section), or moving a hook between the two providers.

- Provider Internals Exist Once
- One Set of Context Objects for Both Providers

### The MediaElement provider: `notes/media-element.md`

Read before changing playback, progress or time under `MediaElementProvider`.

- MediaElement Playback Follows the WebAudio Rules
- MediaElement Progress Overlay
- MediaElement currentTime vs currentTimeRef

### The view: roots, parts and view options: `notes/view-parts.md`

Read before changing `<Waveform />`, `<WaveformEditor />`, `<MediaElementWaveform />`, any `Waveform*` part, the playhead, progress overlay or selection highlight, or a view option.

- One Playhead, One Progress Overlay, One Selection Highlight
- The View Is a Root With Parts
- Two Roots Over One Frame and the Same Parts
- The Parts Are Public
- View Options Have One Home
- Progress Overlay Width Invariant
- Controls Offset Removed

### Track controls and track reordering: `notes/track-controls-and-reorder.md`

Read before changing the track control pieces, the controls column or the track-reorder drag.

- Track Controls Are Pieces Bound to a Track
- Track Reordering

### Annotations in the view: `notes/annotations.md`

Read before changing the annotation list, the annotation boxes, their edge drag, the annotation options or anything that writes the annotations.

- One Annotation List and One Row of Boxes for Both Players
- The Annotation Store Is the One Owner
- Annotation Edge Drag: Preview Source, One Write per Drag
- Annotation Parts Own Their Options; the Options Are Provider State

### Playback, the engine's lifetime and loading: `notes/playback-and-engine.md`

Read before changing how the provider builds, rebuilds or disposes the engine, how the arrangement's tracks reach it, ready, play / pause / stop / seek, the animation loop, or the timeline's lack of an end.

- Shared Animation Frame Loop Hook
- Playlist Loading Detection
- Refs for Dynamic Audio Callbacks
- Smooth Playback Animation Pattern
- The Engine Is Disposed on Unmount
- The Play State Is Core's
- Engine Rebuilds vs Playback
- Playhead outputLatency Compensation
- Engine State Subscription Pattern
- SoundFont Late-Load Wiring
- Error Handling in Playback Callbacks
- The Timeline Has No End
- A Running Take Is Part of Playback
- Per-Track Things That Are Not Plain Data Go Through a Lookup by Track Id
- Rewind / Seek Without Playback
- Stop Before Clear
- Stop Ends a Take

### Recording preview and meters: `notes/recording-and-meters.md`

Read before changing the recording preview, a meter or any value that changes every frame.

- Recording Preview Rendering Path
- 60 Hz Values Are Sources, Not State
- Output Metering (useOutputMeter)
- Output Meter Clearing (isPlaying Prop)

### Clip drag, trim and snapping: `notes/clip-drag-and-snap.md`

Read before changing `useClipDragHandlers`, `ClipInteractionProvider`, a dnd-kit handler or modifier, or snap-to-grid.

- Trim/Move Asymmetry in useClipDragHandlers
- Where a Dragged Clip Is: `dragOnTimeline`
- Stable Drag Handlers and Modifiers
- Clip Interaction Options Have One Source
- @dnd-kit/react v0.5.0 Event API Quirks: in the project skill `dnd-kit`
- SnapToGridModifier and the Snap Function
- Snap-to-Grid: Absolute Position, Not Delta
- A Drop Reads the Transform With `moveDeltaSeconds`, Never With a Floor
- The Clips Are One Keyboard List, Edited by One `ClipEditing`

### Selection drag and keyboard shortcuts: `notes/selection-and-shortcuts.md`

Read before changing the selection drag, `useSelectionDrag`, or a keyboard shortcut.

- Shortcuts Yield to the Focused Control
- The Keys Are Core's, Exact, and the App's Come First
- Selection Drag Is Followed on the Window
- The Selection Drag Commits on Release During Playback

### MIDI clip rendering: `notes/midi.md`

Read before changing how a MIDI clip is drawn.

- MIDI Clip Rendering Pipeline

### The `ui` entry: `notes/ui-entry.md`

Read before touching `src/ui`: the theme, the channels and their canvases, virtual scrolling, the track controls, the rulers and grid, the meters.

- Theming System
- Theme Provider Pattern
- Track Selection Styling
- SpectrogramChannel Hook Stability
- Canvas Drawing Timing (All Channel Components)
- Device Pixel Ratio and Canvas Sizes
- Canvas Draw Version Stamping
- Forced Colours
- Horizontal Virtual Scrolling
- Bar Width Peak Aggregation (Channel.tsx)
- Line Through the Samples (Channel.tsx)
- Rounded Bars (Channel.tsx)
- PianoRollChannel (MIDI Visualization)
- Controls Outside Scroll Container
- Deferred Viewport Store Notifications (React 19 Compatibility)
- will-change CSS Budget (Firefox)
- TrackMenu Portal Positioning
- FileDropZone Hidden Input Pattern
- Important Patterns (UI-Specific)
- Timescale and Grid (Time and Beats Rulers)
- Clip Draggable Data Shape
- SegmentedVUMeter Color Stops
- SegmentedVUMeter Live Source
- SegmentedVUMeter Theming
- PlayheadProps
- Error Boundary
- Clip-Gain Waveform Scaling
- Small Component Rules

### The `annotations` entry: `notes/annotations-entry.md`

Read before touching `src/annotations`, with `notes/annotations.md` for what the view does with it.

- Annotation Integration Context
- Annotation Provider Pattern

### The `recording` entry: `notes/recording-entry.md`

Read before touching `src/recording`: the hooks, the worklets they load, microphones and takes.

- Architecture
- Utility Functions Live in Core
- MediaStreamSource Per Hook (Firefox Compatibility)
- Debugging AudioWorklets
- AudioWorklet Module Loading
- Recording-Optimized Audio Constraints
- VU Meter Level Monitoring
- AudioWorklet Buffer Boundary Handling
- Multi-Channel Recording Pipeline
- Mic Channel Auto-Detection
- MediaStreamAudioSourceNode.channelCount Is Misleading
- Levels and Progress Are Sources, Not State
- Shared Duration Loop (useRecording)
- No UI Component Exports
- Peak Value Clamping
- Overdub Recording & Latency Compensation
- A Take Belongs to the Track It Was Started On
- Errors Are Announced by the Editor That Plays the Arrangement
- Worklet Modules on a Shared Context
- Peak Reset on Device Switch
- Device Hot-Plug Detection
- Stop Must Await Done Acknowledgment
- Unmount Detaches the Worklet Handler
- A Take That Ends Without `stopRecording()` Is Kept
- An Open Microphone Is `stream !== null`
- The Selected Microphone Is Read from the Stream
- Hook Test Setup
- Drain Event-Loop Queue After Stop Ack
- Freeze Duration rAF at Top of `stopRecording`

### The `spectrogram` entry: `notes/spectrogram-entry.md`

Read before touching `src/spectrogram` or `ui`'s `SpectrogramChannel`.

- Spectrogram Integration Context
- Single-Call Canvas Registration
- SpectrogramChannel Index vs ChannelIndex
- Provider Owns the Worker Pool
- Worker Pool Architecture (in `@dawcore/spectrogram`)
- Overscan Buffer (1.5x Viewport)
- Three-Tier Rendering Pipeline (React Provider)
- What Is Drawn Stays Drawn
- The Device Pixel Ratio Comes From the App Provider
- Spectrogram Menu Items Outside the Scroll Container
- Settings Modal Form Is a Draft

### Unit tests of this package: `notes/testing.md`

Read before writing or changing a test in `src/__tests__` (after the skill `unit-testing`).

- Unit Tests
- jsdom Keyboard Event Testing Quirks
- A Rule About a Playback Call Is Tested Through the Built-In Controls Too

In the project skill `react-patterns` (they are not specific to this package): "Derived State Sync: setState During Render, Not useEffect"; "Hook Isolation for Render Props"; "Debugging State Changes with console.trace"; "React Hook Patterns (cross-cutting)".

## The Provider Plays an Arrangement

`WebAudioProvider` takes a required `arrangement` prop (an `Arrangement` from `@waveform-playlist/engine`, made with `useCreateArrangement`) and has no `tracks`, `onTracksChange` or `deferEngineRebuild` prop. It is a wrapper that keys its body on the arrangement object, so one mount has one arrangement. Each piece of state has one owner, as built:

| State                                                                 | Owner                                                                                 | Where it is kept                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | How it is changed and read                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tracks and clips, clips still loading included                        | the arrangement                                                                       | the arrangement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Its methods, reached below the provider with `useArrangement()`; `useClipDragHandlers` and `useClipSplitting` call `moveClip`, `trimClip`, `splitClip`. Read with `useArrangementTracks(arrangement)`, or as the provider's derived `useTimeline()`                                                                                                                                                                                                                               |
| Mix by track id, and the mix of every undo and redo state             | the arrangement                                                                       | its mixer map; each saved state holds its own                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `setTrackMute` / `Solo` / `Volume` / `Pan` of `useEditorControls()` (and `useTrack()`'s bound actions) call the arrangement's setters with the caller's `MixerChangeOptions` (`useArrangementEditing`): each call an undo step, a `gesture` id makes one drag one step (`<TrackVolumeSlider />` and `<TrackPanSlider />` hold one `createMixerGesture()` (core) each, `useSliderGesture` in `TrackControlPieces.tsx`). Undo and redo bring the mix back. `trackStates` is derived |
| Undo and redo history                                                 | the arrangement                                                                       | the arrangement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `undo`, `redo` of `useEditorControls()` call it; `canUndo` / `canRedo` are read from it. An engine rebuild does not touch it                                                                                                                                                                                                                                                                                                                                                      |
| Loading state: which sources are pending, loaded or failed            | the arrangement (`arrangement.sources`)                                               | the arrangement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `arrangement.retry(src)`. Read with `useArrangementSources(arrangement)`; the provider reads only `pendingCount`, for ready                                                                                                                                                                                                                                                                                                                                                       |
| The audio context sources are decoded with                            | the provider attaches it; the arrangement holds the getter while it is attached       | `useDecodeContext` in `useEngineLifetime.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Nobody else. The getter gives the current adapter's context and waits while there is none                                                                                                                                                                                                                                                                                                                                                                                         |
| The trim preview (a trim drag in progress)                            | the provider                                                                          | one value source made by `useTrimPreview`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | The drag handlers publish and clear it, also for the move of a MIDI clip and for a clip moved or trimmed with keys. The clip's view and the root subscribe                                                                                                                                                                                                                                                                                                                        |
| Drags in progress (undo and redo do nothing meanwhile)                | the provider                                                                          | one `createDragGuard()` counter (`providerInternals/dragGuard.ts`), not React state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `useClipDragHandlers` (clip move, trim) begins it at dragstart and ends it when the drag is over (`onDragOver`, also with no `onDragEnd`) and on unmount; `useTrackReorderDrag` (a held reorder handle) from its drag's start to its end; `useArrangementEditing`'s `undo` / `redo` read it. Nothing re-renders on it                                                                                                                                                             |
| The engine's lifetime (`engineRef`, `adapterRef`)                     | the provider                                                                          | the build effect of `useEngineLifetime`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Nobody else builds or disposes. Built on mount, for a new `createAdapter` function and for other zoom levels; never for a track change                                                                                                                                                                                                                                                                                                                                            |
| `isReady` and "ready has fired"                                       | the provider                                                                          | `useReadyOnce` over `isEngineAttached` of `useEngineLifetime`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Nobody. Read as `useTimeline().isReady`                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| The running takes, and which track a take records onto                | the arrangement (`takes`; `recordingTrackIds` derived from them; outside the history) | the arrangement; the capture owns each take's `phase`; the provider keeps no copy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `useIntegratedRecording` adds and removes its take (`addTake`). The provider reads `takes` in `useRunningTake`, tells the arrangement whether it plays and where (`attachPlayback`), and ends the takes with engine's `endTakes`. `RecordingTrackContext` reads the id set with `useSyncExternalStore`; `trackStates` derives `muted: stored \|\| recording`                                                                                                                      |
| Selection, loop, zoom, master volume, selected track and clip         | the provider                                                                          | State and refs in the hooks `useSelectionState`, `useLoopState`, `useZoomControls`, `useMasterVolume`, `useSelectedTrack`. The engine there is holds what it was given, as the adapter does: a new engine is given the values when it is built (zoom in its constructor, from the ref `useZoomControls` writes; the rest in `seed`), and nothing is read back from an engine. `useLoopState` keeps the beats of the region as well and derives its seconds from them when the arrangement says the tempo has changed. `useSelectedTrack` clears the id when its track leaves the arrangement | The hooks' setters, engine or not. A call on the engine itself (`useEngineRefs().playoutRef.current.setSelection(…)`) does not reach the provider                                                                                                                                                                                                                                                                                                                                 |
| What plays, waits or is paused, where it ends and returns, the cursor | core's `createPlayback()`, one per provider mount (#1341)                             | made by `createProviderPlayback` in `usePlayback`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `playback.send(event)`: `play`, `pause`, `stop`, `seekTo`, `setSelection`, and what the engine, the takes and the annotation store report. `useIsPlaying()`, `useCurrentTime()` and `StopButton` read fields of it; the time refs and the frame loop follow it (`notes/playback-and-engine.md`, "The Play State Is Core's")                                                                                                                                                       |
| The tempo                                                             | the arrangement                                                                       | `arrangement.setMusicalTime()` and `engine.setTempo()`, by the app; the provider has no tempo prop. A component reads it with `useMusicalTime(arrangement)`. The engine tells its adapter                                                                                                                                                                                                                                                                                                                                                                                                    | `useLoopState` reads it when a loop is set, to find its beats, and on the arrangement's `'recompute'` change and when the provider mounts or is shown again, to derive the seconds from them; `useAnnotationSeconds` reads it for the seconds of beat-based annotations. Both through the engine package's `songTempoOf(arrangement)`, with or without an engine                                                                                                                  |

Derived during render and never written back (`providerInternals/useArrangementView.ts`): `useTimeline().tracks` (the arrangement's tracks without their loading clips), `peaksDataArray` (with a placeholder record, `isPlaceholder: true`, for a clip still loading), `duration` (loaded audio only), `trackStates`, `canUndo` / `canRedo`. The refs in that hook and the adapter's audio graph are one-way caches.

- The provider's own writes to the arrangement are the ones a caller asked for through `useEditorControls()` (mixer setters, `reorderTrack`, `undo`, `redo`). Nothing in the library edits tracks from inside `arrangement.subscribe` or a `statechange` listener.
- The arrangement outlives every engine and the provider itself: an engine rebuild, a StrictMode remount and an `<Activity>` hide keep tracks, mix and history.
- A track the arrangement refuses throws at the call that offered it (`addTrack`, the `useCreateArrangement` initializer); `onError` is for an engine or adapter that cannot be built, and for an `onReady` that throws. A failed source is in `useArrangementSources`, not in `onError`.
- An arrangement's methods are class methods: wrap them before handing one to React (`(listener) => arrangement.subscribe(listener)`), as the three hooks do.
- Where each piece is described: `notes/provider-internals.md` (the hooks), `notes/playback-and-engine.md` ("Playlist Loading Detection", "The Engine Is Disposed on Unmount", "Engine State Subscription Pattern", "The Timeline Has No End"), `notes/clip-drag-and-snap.md` (the trim preview), `notes/track-controls-and-reorder.md` (the mix), `notes/peaks.md` (placeholder records), and `packages/engine/CLAUDE.md`, "The arrangement owns the tracks".

## Optional Playout Engines

`@waveform-playlist/playout`, `@waveform-playlist/media-element-playout`, and `tone` are
**optional `peerDependencies`**, and each entry of the package names only its own engine
(#892), so a bundler asks an app for no engine it does not use. `/tone` and `/recording`
import an engine statically; the build's check has a rule for every other entry:

| Entry (`src/…`)                          | Holds                                                | Engine it may name                                             |
| ---------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------- |
| `.` (`index.tsx`)                        | what works under both providers                      | none                                                           |
| `./web-audio` (`web-audio.ts`)           | `WebAudioProvider` and what works under it alone     | none                                                           |
| `./media-element` (`media-element.ts`)   | `MediaElementProvider` and what works under it alone | `media-element-playout`, by `import()` and in types            |
| `./tone-adapter` (`tone-adapter.ts`)     | `useToneAdapter` (`src/playout/useToneAdapter.ts`)   | `playout`, by `import()` and in types; never `tone` statically |
| `./tone` (`tone.ts`)                     | the Tone-coupled surface (below)                     | `tone`, `playout`, `@dawcore/wam`                              |
| `./ui` (`ui/index.tsx`)                  | the UI kit                                           | none                                                           |
| `./annotations` (`annotations/index.ts`) | the annotation provider, parts and controls          | none                                                           |
| `./spectrogram` (`spectrogram/index.ts`) | the spectrogram provider and its menu and settings   | none                                                           |
| `./recording` (`recording/index.ts`)     | the recording hooks                                  | `playout`, statically (they record on its audio context)       |

- **Where a new export goes:** under one provider only (its context reads throw under the
  other) → that provider's entry; under both → the root. A type that names an engine stays out
  of the root's declarations: the MediaElement-only context types are in
  `contexts/mediaElementContexts.ts`, not `providerContexts.ts`, because the root's d.ts chunk
  would otherwise import `media-element-playout`.
- **`WebAudioProvider` loads no engine.** `createAdapter` is required and may return a promise;
  a new function builds a new engine (`<daw-editor>` keeps the one it has when `adapter` is set again), with a
  development warning when it is new on three renders of the app in a row (`useAdapterChurnWarning`
  in `useEngineLifetime.ts`; it counts a render only when the props object is new, since each
  build commits the provider again with the same function). The factory is called inside an async function, so one that throws
  at once rejects a tick later, after StrictMode or a quick prop change has cancelled the run.
- **`useToneAdapter` is the Tone.js engine.** Its function imports `@waveform-playlist/playout`
  when the provider builds an engine, never at module load (Tone's index makes its context at
  import). It owns the Tone adapter's options: `effects` (a new one makes a new function),
  `trackEffects` (one stable lookup through a ref, as `createToneAdapter` keeps one lookup for
  its life), `soundFontCache` (read after the import, told to the adapter made last when it
  changes, and once more when it changed while `createToneAdapter` ran) and `sampleRate`
  (`configureGlobalContext`). The provider's own `sampleRate` is only the rate until the first
  adapter exists.
- `MediaElementProvider` accepts `createPlayout?: () => MediaElementPlayout`; without it,
  `resolveMediaElementPlayout.ts` imports its default player.
- **Every optional-peer `import()` has a `.catch()`** (`useToneAdapter`,
  `resolveMediaElementPlayout`, `effects/loadWam.ts`): esbuild then leaves a specifier it cannot
  resolve to fail at run time, into the install hint, instead of failing the app's build. The
  hint's command comes from `installCommand()` (`src/utils/installCommand.ts`; root
  `CLAUDE.md`, "Install Hints Name a Range Inside the Peer Range, or a Caret for a Name
  That Is Not a Peer").
- **`splitting: true` in `tsup.config.ts`:** each module is in one chunk shared by every entry,
  so each context object exists once (with `false`, `/tone`'s parts read their own copies and
  threw under `WebAudioProvider`). tsup's CJS splitting is marked experimental; it shares
  `require('./chunk-….js')` the same way.
- **Three guards:**
  - `src/__tests__/staticEngineImports.test.ts`: a static engine import in a listed file.
  - `coreBarrelEngineFree.test.ts`: esbuild over each entry but `/tone`.
  - `scripts/build/entry-engines-check.mjs`, run by `pnpm build` over `dist`: what each entry
    reaches, in code and declarations, against its row above; an allowed `import()` without
    `.catch()`; and the shared-contexts marker in exactly one chunk per format.

  Use `import type` for engine types and `await import()` for engine values.

- **There is no `Tone` re-export.** Import `tone` directly.
- **Async effect cancel-race:** making a provider's init effect async opens a
  dispose-before-resolve window. Both providers guard with a cancelled flag:
  - **WebAudioProvider**, in `providerInternals/useEngineLifetime.ts`: the build effect's
    cleanup sets `run.cancelled = true`, and an adapter that resolves after that is disposed
    inside `buildEngine`'s `if (run.cancelled) { adapter.dispose(); return; }`. The cleanup
    also disposes the live engine (see "The Engine Is Disposed on Unmount").
  - **MediaElementProvider**: the cleanup itself disposes the `createdPlayout` capture.
- **Test the dynamic-import seam in small modules:** `useToneAdapter.test.tsx` mocks `playout`
  with a gate (`vi.mock` with a held promise); `useToneAdapter.no-peer.test.ts` makes the
  import throw (`vi.doMock`, a file of its own) for the install hint.

### `/tone` subpath (Tone batteries-included surface)

All Tone-coupled exports live at `@dawcore/react/tone` (`src/tone.ts`):

- the effects hooks (`useDynamicEffects`, `useTrackDynamicEffects`, `useActiveEffects`) and the factory/definitions;
- the WAM pieces (`WamEffectGui`, `loadWamModule`, `createWamEffectInstance`);
- `useExportWav` and `ExportWavButton`;
- `useOutputMeter` and `useMasterAnalyser`.

No hook of this package loads audio: a track names its audio in a clip, and the arrangement loads it, decoding with the current adapter's `AudioContext`.

## Build (tsup)

Uses tsup (same as all other packages). tsup auto-externalizes `dependencies` and `peerDependencies` — no manual `external` list (root `CLAUDE.md`, "No Manual `external` in tsup Configs").

## Custom Hooks Architecture

**Pattern:** Extract complex logic into reusable custom hooks.

**Key Hooks:**

- `useSnapFunction` - The snap function of a snap value (core's `SnapTo`, or a function returned as is), as `ClipInteractionProvider` builds it; reads the zoom, the rate and `useBeatsAndBars()` (the ruler drawn and the song's tempos), under either provider (`notes/clip-drag-and-snap.md`)
- `useClipDragHandlers` - Drag-to-move and boundary trimming on the provider's arrangement (`{ snapSamplePosition? }`, the axis read from `useTimelineAxis()`; no `tracks`, `engineRef` or `samplesPerPixel` option): a move is one `arrangement.moveClip()` on drop, a trim a view-only preview and then one `arrangement.trimClip()` on release; clips found by id
- `useClipSplitting` - Split clips at playhead (no options), at the exact time; `splitClipAt(clipId, splitTime)` finds the clip by its id and makes one `arrangement.splitClip()`
- `useKeyboardShortcuts` - Flexible keyboard shortcut system
- `usePlaybackShortcuts` - Default playback shortcuts (0 = rewind to start), under either provider
- `useAnnotationKeyboardControls` - The keys of an annotation widget (the lane and the list call it): installs no listener, returns `onKeyDown`, `onFocus` and `tabStopId`; navigation, editing with `editable`, scrolling to the annotation a navigation key selects (nothing else scrolls), and `onPlay(annotation)` (`{ store, activeAnnotationId, … }`: the boundary keys update the store's current list, the selected annotation found by id; `notes/selection-and-shortcuts.md`)
- `useCreateAnnotationStore` / `useStoredAnnotations` - The annotation store that owns the annotations (either provider's `annotationStore` prop), and a read of it that re-renders on a change
- `useDynamicEffects` - Master effects chain with runtime parameter updates
- `useTrackDynamicEffects` - Per-track effects management
- `useSelectionState` - Owns the selection (start/end) and hands it to the engine there is
- `useLoopState` - Owns the loop (enabled, start, end), likewise; a tempo change moves it
- `useSelectedTrack` - Owns the selected track ID and the selected clip ID, likewise; clears each when it leaves the arrangement, and the clip when another track is selected
- `useZoomControls` - Owns the zoom (samplesPerPixel; steps through the zoom levels itself; canZoomIn/Out computed from its place in the levels) (internal, like the three above: consumers read `useZoom()`)
- `useMasterVolume` - Owns the master volume and hands it to the engine there is (internal: consumers use `useMixer().masterVolume`, `useEditorControls().setMasterVolume`)
- `useCreateArrangement`, `useArrangementTracks`, `useArrangementSources` - Over an engine `Arrangement` (`src/hooks/useCreate*.ts`, `useArrangement*.ts`; the `/web-audio` entry). `useCreateArrangement` reads `init` and `options` once and an initializer that throws goes to the render's error boundary; the other two are `useSyncExternalStore` over `arrangement.subscribe` and `arrangement.sources` (`arrangementHooks.test.tsx`). `WebAudioProvider` takes the arrangement as its `arrangement` prop, and `useArrangement()` returns it below the provider: see "The Provider Plays an Arrangement".
- `ClipPeaks.isPlaceholder` (required) marks the record of a clip that is still loading, built by the internal `placeholderPeaks` (`src/utils/placeholderPeaks.ts`, not exported from the entry); the `ui` entry's `Clip` draws it without drag and trim handles. `WebAudioProvider` puts such a record in a track's row of `peaksDataArray` for each clip still loading that has usable `waveformData` or a `duration` (`deriveRows` in `providerInternals/useArrangementView.ts`); records of loaded clips (`derivePeaks.ts`) and every record of `MediaElementProvider` have it `false`, and `sameClipPeaks` compares it.
- `useTimeFormat`, etc.

**Location:** `src/hooks/`

## Important Patterns (Provider-Specific)

- **Context Value Memoization** - All context value objects in providers must be wrapped with `useMemo`. Extract inline callbacks into `useCallback` first to avoid dependency churn. A `useMemo` holds only while EVERY dependency keeps its identity, and one unstable entry among ~40 fails silently (a non-memoized `formatTime` from a helper hook rebuilds `controlsValue` on every provider render). Three rules: (1) object props that consumers write inline (`controls`, `theme`) go through `useShallowStable` before being used as a dependency, and defaults are module constants, never inline literals in the destructuring; (2) callbacks in a context value must not depend on state they only read or update — use functional `setState((prev) => …)` and refs, which also avoids dropped updates when two setters run in one batch; (3) any new field in a context value needs a case in `__tests__/contextValueStability.test.tsx`, which asserts the identities directly. Nothing derived from state belongs in the controls value, only actions, refs and sources: not `duration`, and not a `formatTime` rebuilt per time format (the tests pin it per trigger, not as a whole).
- **Fetch Cleanup with AbortController** - No hook of this package fetches audio: the arrangement loads the sources its clips name through core's `createSourceLoader`, which makes one `AbortController` per load and hands the load its signal, and the provider's part is the cleanup of its decode-context effect, which detaches the context and so aborts the loads in flight. For any other fetch in a `useEffect`, abort in the cleanup; for per-item abort use `Map<id, AbortController>` instead of `Set<AbortController>`.
- **Guard Before State Update in Callbacks** - In callbacks that update both React state and audio engine, validate inputs (e.g., trackId lookup) BEFORE calling `setState`. If the guard is after `setState`, invalid inputs cause UI/audio desync (UI updates but audio doesn't).
- **RefObject Nullability** - In `@types/react` 19, `React.RefObject<T>` has `current: T`, and `useRef<T>(initial)` returns `RefObject<T>`. A ref that can be empty says so in its type (`RefObject<HTMLDivElement | null>`, from `useRef<HTMLDivElement>(null)`); a ref typed `RefObject<number>` or `RefObject<boolean>` needs no `?? 0` / `?? false` at the call site. One read keeps a `??`: `arrivalRef.current ??= …` in `useEngineLifetime.ts` and `useNextPlayer.ts`, created on first use. Do not add new ones.
- **Provider-Level Concerns Stay in Provider** - Callbacks with cross-cutting side-effects (e.g., `setSelection` moves the cursor and what plays, `setLoopRegionFromSelection` reads from selection hook and writes to loop hook) belong in the provider, not in individual state hooks. Hooks own their value and hand it to the engine only.

## Tone.js Usage Outside the Playout Package

- **Dynamic Import Tone.js** — `import * as Tone from 'tone'` eagerly creates a default context with AudioWorklet nodes, which fails before user gesture. Use `import type` for types and `await import('tone')` inside effects after AudioContext is running. Call `Tone.setContext(new Tone.Context(audioContext))` to share the native AudioContext.
- **`Tone.js Effect.input` Is Not a Native AudioNode** — `Effect` subclasses (BitCrusher, etc.) set `this.input = new Tone.Gain(...)` (a Tone wrapper). Native `AudioNode.connect(effect.input)` fails with "Overload resolution failed". Use `Tone.Gain` as a bridge: `outputNode.connect(bridge.input)` works because `Tone.Gain.input` IS a native `GainNode`. Then `bridge.chain(effect, destination)` for the Tone chain.
