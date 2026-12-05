# Playback, the engine's lifetime and loading

Notes of Browser Package (`@waveform-playlist/browser`). Read before changing how the provider builds, rebuilds or disposes the engine, how the arrangement's tracks reach it, play / pause / stop / seek, the animation loop, or the timeline's lack of an end.

## Shared Animation Frame Loop Hook

`useAnimationFrameLoop` (`src/hooks/useAnimationFrameLoop.ts`, exported from `src/hooks/index.ts`) holds the `requestAnimationFrame` / `cancelAnimationFrame` lifecycle for both providers (`src/WebAudioProvider.tsx`, `src/MediaElementProvider.tsx`). It keeps a single in-flight animation frame per provider and cleans up on unmount and on playback transitions. Do not write that logic into a provider.

## Playlist Loading Detection

Three ways to see that the playlist is ready (`WebAudioProvider`; under `MediaElementProvider` there is no event; the attribute is always `"ready"`, see "Two Roots Over One Frame and the Same Parts", and the hook is `useMediaElementTrack().isReady`):

1. **Data Attribute** — `[data-waveform-state="ready"]` for CSS and E2E tests (Playwright `waitForSelector`); set on `WaveformFrame`'s wrapper by `useWaveformFrame` for both roots (`WaveformRoot` passes `isReady ? 'ready' : 'loading'`)
2. **Custom Event** — `webaudio-provider:ready` (CustomEvent with `detail: { trackCount, duration }`: every track of the arrangement, and the end of the loaded audio) for external integrations
3. **React Hook** — `isReady` from `useTimeline()` for internal components

**Ready happens once per mount (`providerInternals/useReadyOnce.ts`).** The provider owns `isReady` and "ready has fired".

- `isReady` is `isEngineAttached && (hasBeenReady || pendingCount === 0)`, with `pendingCount` from `useArrangementSources(arrangement)`. Until the first ready it is false while no engine is attached or a source of the arrangement is pending; a file added during the first load extends the wait. After the first ready it is "an engine is attached": false while a later engine is being built, true when that engine is assigned, whatever is still loading then.
- `onReady` and the event fire once, at that first time (`firedRef`): not after a rebuild, a StrictMode remount or an `<Activity>` hide and reveal. `onReady` is read from a ref when it is called, so a new function identity builds nothing.
- A failed source counts as settled and is not reported through `onError`. An `onReady` that throws is written to the console and given to `onError`.
- `play()` and `playAnnotation` do nothing before the first ready and queue nothing (`refusePlayBeforeFirstReady()`, one console warning per mount in a development build). The "first ready has happened" ref is written in an insertion effect, so a descendant that calls `play()` from a layout effect of the commit that brings the first `isReady` is not refused (a layout effect in the provider would run after the descendants' and refuse theirs). Edits, the mixer, `seekTo` and the selection work before the first ready.

Tests: `readyOnce.test.tsx`, `playBeforeFirstReady.test.tsx`.

**Applied in:** `providerInternals/useReadyOnce.ts`, `WebAudioProvider.tsx`, `waveformFrame.tsx`, `WaveformRoot.tsx`, ui-components' `WaveformFrame.tsx`, all E2E tests

## Refs for Dynamic Audio Callbacks

**Problem:** useCallback with state dependencies creates stale closures when callbacks are stored and called later.

**Solution:** Store current state in a ref, read from ref inside callback:

```typescript
const tracksRef = useRef(tracks);
tracksRef.current = tracks; // Update on every render

const selectTrack = useCallback((index: number) => {
  const current = tracksRef.current; // Fresh state
}, []); // Stable function - no dependencies
```

**Applied in:** `WaveformRoot` (`selectTrack` reads `tracksRef`), `ClipInteractionProvider` (the track selection on drag start; its modifiers' `getTracks` reads `arrangement.getTracks()`, clips still loading included), and in the provider for `isPlayingRef`, `trackEffectsRef` and `soundFontCacheRef`. The provider has no `tracksRef`: code that changes tracks (`useClipDragHandlers`, `useClipSplitting`, `useArrangementEditing`) calls the arrangement, and reads `arrangement.getTracks()` when it runs. The effects hooks keep their state in an `EffectsRack` store read at call time (see "Audio Effects Architecture").

## Smooth Playback Animation Pattern

**Problem:** React state updates during playback cause flickering. Components need 60fps updates.

**Solution:** Single `requestAnimationFrame` loop in `WebAudioProvider` drives all visual updates via the **Animation Frame Registry**. Components register per-frame callbacks via `registerFrameCallback(id, cb)` / `unregisterFrameCallback(id)` from `usePlaybackRefs()`. Direct DOM manipulation via refs — no `setState` in the loop.

**FrameData:** The animation loop computes `FrameData { time, visualTime, sampleRate, samplesPerPixel }` once per frame and passes it to all registered callbacks. Callbacks must read `sampleRate`/`samplesPerPixel` from `FrameData`, not from closed-over render values — avoids stale closures during zoom changes.

**Consumers:** `AnimatedPlayhead`, `AudioPosition` and `ChannelWithProgress`'s `ClipProgress` (id: `useId()` — unique per instance; the registry is a `Map`, so two components under one id replace each other). Auto-scroll uses `visualTime` directly in the loop body. The MediaElement provider has the same registry, reached through `usePlaybackRefs()`, with `visualTime` equal to `time`.

**Per-frame annotation lookups** in both providers' loops go through core's `createAnnotationLookup()` (`packages/core/src/annotations/lookup.ts`, exported; dawcore's annotation controller and `<daw-annotation-list>` use it too, so "which annotation is the playhead in" has one rule: `start <= time < end`, the first in list order): `atTime` / `byId` return what a `find` over the list would, cached against the annotations array's identity (so annotations must be replaced, not mutated). `atTime` only uses the cached hit and binary search when the list is sorted and non-overlapping; otherwise it falls back to the linear scan, because with overlaps "first match" depends on index order.

**Do NOT add new rAF loops for visual playback updates.** Register a frame callback instead. Use `visualTime` for DOM positioning, `time` for state/logic.

**Loop handling:** Looping is handled natively by Tone.js Transport (`Transport.loop`/`loopStart`/`loopEnd`). The animation loop does NOT detect loop boundaries — `Transport.seconds` auto-wraps, so `getPlaybackTime()` returns the correct position. Selection/annotation playback disables Transport loop; `stop()` disables it before stopping.

**AudioContext Init Pattern:** `audioInitializedRef` guards `engine.init()` (AudioContext resume via `Tone.start()`). Only the first play call awaits init; subsequent plays skip it entirely — no microtask yield. Set to `false` at the start of every engine build (`buildEngine` in `providerInternals/useEngineLifetime.ts`). This keeps the stop→play path fully synchronous after first play, preventing audio layering race conditions.

**The engine is built on mount, not for a track change.** `useEngineLifetime` builds an `EditorEngine` and its adapter on the provider's arrangement when the provider mounts, also for an arrangement with no tracks, and builds another only when `effects` changes identity or `zoomLevels` changes content. Adding, removing or replacing tracks builds nothing: the engine follows the arrangement (`engineLifetime.test.tsx`, "`addTrack`, `removeTrack` and `setTracks([])` on the arrangement build nothing (#798)"). So a first take recorded into an empty timeline never waits for an engine build (an overdub `play()` that lost a race against a build would do nothing: a frozen recording playhead). Module loading is lazy (dynamic import): `resolvePlayoutAdapter` is awaited inside the build.

## The Engine Is Disposed on Unmount

One effect builds the engine and its cleanup disposes it: the build effect of `providerInternals/useEngineLifetime.ts`. Its cleanup marks the run cancelled, stops the animation loop and calls `disposeEngineKeepingPlayback()`, which disposes the engine and nulls `engineRef` and `adapterRef`. Nothing else in the provider builds or disposes an engine.

An effect that owns a resource returns its cleanup on every path. React replaces the previous run's cleanup with what the new run returns, so a path that returns nothing leaves the resource undisposed at unmount.

- **What runs the build effect:** the mount, a new `effects` function, and other zoom levels (`zoomLevels?.join(',')`: an inline array with the same content builds nothing). The arrangement is in the dependencies but does not change within a mount: a new `arrangement` object gives the provider's body a new key (`providerInternals/arrangementIdentity.ts`), so everything below mounts again, with one console warning in development. `createAdapter`, the `sampleRate` prop, `soundFontCache`, `trackEffects` and the current `samplesPerPixel` are read when a build runs; `onReady` and `onError` when they are called. None of them is a reason to build.
- **The cleanup also runs on a StrictMode remount, Fast Refresh and an `<Activity>` hide.** The effect then runs again and builds a new engine on the same arrangement. Tracks, mix and undo history are the arrangement's and are untouched by a rebuild (`engineLifetime.test.tsx`: after a new `effects` function they "are the same objects afterwards"; an edit made while hidden is played after the reveal, `engineDisposedOnUnmount.test.tsx`).
- **`isEngineAttached`** (what `useReadyOnce` reads) is the state `isEngineAttached` AND `engineRef.current !== null`. The state goes false only when a build starts, so after a cleanup that disposed without a new build yet (an `<Activity>` hide) it is still true; the ref is null from every dispose on, so a render never sees an engine that is gone. Do not clear the state in the cleanup instead: that leaves published tracks stale after a reveal (the comment at the return of `useEngineLifetime`).
- **An `<Activity>` hide during playback stops the audio; the reveal rebuilds and resumes from where it was hidden** (maintainer, 2026-11-13; `disposeEngineKeepingPlayback()` queues the resume and the resume effect starts it on the new engine's epoch). Keeping the engine alive while hidden cannot coexist with disposing on unmount: a cleanup cannot tell the two apart. An unmount during playback disposes the playing adapter; that this silences the Tone path is read from `TonePlayout.dispose()` (it stops the transport), not run in a browser.
- **`getAudioContextTime()` / `getOutputLatency()` read 0 while no engine exists** (they read `adapterRef`), from the dispose until the new adapter is assigned.
- **A build that was superseded or unmounted is silent.** An adapter that resolves after its run was cancelled is disposed and nothing else happens; a failure of a cancelled run is reported neither to the console nor to `onError`. A failure of the current build disposes what it made, clears a queued play, calls `onBuildFailure` (playback that showed as running shows stopped), writes one `console.error` and calls `onError`.
- **The decode context is attached by the provider, once per mount** (`useDecodeContext` in the same file: `attachDecodeContext(arrangement, getDecodeContext)` in an effect, detached in its cleanup, which aborts the loads in flight). The getter returns the current adapter's `audioContext`; while there is no adapter it waits for the next engine's. Each engine is constructed with `attachDecodeContext: false`. Nothing is fetched before the first adapter exists.
- Tests: `engineLifetime.test.tsx` (the hook: what builds and what does not, failed and superseded builds, the decode context, StrictMode, `<Activity>`, the sample rate) and `engineDisposedOnUnmount.test.tsx` (the provider: unmount after the initial build, after track edits, with a build in flight, after a failed build, StrictMode, an `<Activity>` reveal, playback across an unmount and a hide, no double dispose).

## Engine Rebuilds vs Playback

A rebuild (a new `effects` function, other zoom levels, a remount or an `<Activity>` reveal) disposes the engine, then creates the new adapter ASYNCHRONOUSLY (`await resolvePlayoutAdapter` — a dynamic import on the Tone path). Six rules keep playback correct across that window; breaking any of them brings back "Play is disabled, nothing plays, time frozen at 0". `pendingResumeRef`, `engineBuildInFlightRef`, `engineEpoch` and `disposeEngineKeepingPlayback()` live in `providerInternals/useEngineLifetime.ts`; the provider's `play`, `pause`, `stop`, `setSelection` and resume effect read and write them. A `play()` before the first ready of a mount is refused before any of this and queues nothing (see "Playlist Loading Detection").

1. **A disposed engine is never reachable.** Every dispose goes through `disposeEngineKeepingPlayback()`, which nulls `engineRef` and `adapterRef` (the soundfont sync, the clock and the decode context read `adapterRef`, and a failure to create the replacement must not dispose the old adapter a second time). With a dead engine reachable, a `play()` in the window runs against it (the Tone adapter only warns `adapter.play() called but no playout is available`), sets `isPlaying=true`, and nothing starts the new engine.
2. **"Was it playing?" comes from the engine, not `isPlayingRef`.** `isPlayingRef` is as fresh as the last render. React commits the new props and runs the build effect in a later task; a `play()` whose `await engine.init()` resolves in between starts the OLD engine and calls `setIsPlaying(true)`, and the effect then reads a stale `false`. `disposeEngineKeepingPlayback()` checks `engine.getState().isPlaying` at dispose time and queues the resume itself.
3. **Queued plays start from the build completing, not from the change that caused it.** `pendingResumeRef` (`{ position, endTime? }`) is consumed by the resume effect, which depends on `engineEpoch` — a counter bumped when a freshly built engine is assigned (`bumpEngineEpoch`, which `play()` also calls to hand a play to an engine that is already assigned). A run of the resume effect before the build finishes finds `engineRef` null. `play()` queues into the same slot when `engineBuildInFlightRef` is set, and re-checks `engineRef.current === engine` after its own `init()` await; `stop()`/`pause()` clear the slot; a failed build clears it.

4. **A request stays in the slot until it actually starts.** The resume effect does NOT clear `pendingResumeRef` before awaiting `engine.init()`; after the await it proceeds only if the engine and the slot are both unchanged. So `stop()`/`pause()`/a newer `play()` during init cancel it by replacing or clearing the slot, and if the engine is replaced meanwhile, the new engine's own epoch run finds the request still waiting. Clearing it first leaves a window where it is re-queued after the new engine's run and fires minutes later on an unrelated rebuild. A refusal (`init()` or `play()` throws) ends the request as a refused play (`endRefusedPlay`) and takes it off the slot, but only while it is still this engine's and still waiting (or just started): a request left in the slot after a refused `init()` would start on the next rebuild with no Play pressed, and a refusal from an engine already replaced, or after a Stop or a newer play took the slot, changes nothing.
5. **`play()` checks `playRequestIdRef` after its `init()` await.** `play()`, `stop()` and `pause()` each bump it. A play that was parked in `init()` returns if the id moved (it would otherwise start after the user's Stop, or over a newer play), and when its engine was replaced it queues only if a replacement exists or a build is in flight — never after a failed build.
6. **`stop()` and `pause()` always reset the UI state, engine or not.** With `engineRef` null during a rebuild they still call `setIsPlaying(false)` and stop the animation loop. Playback that was running when the rebuild began keeps `isPlaying` true until its resume; returning early on a null engine after cancelling that resume leaves it stuck true.

`isPlaying` stays false while a play is queued by `play()` — it only turns true when an engine has actually been started.

**Testing this (`playDuringEngineRebuild.test.tsx`):** the fake `createAdapter` returns a PROMISE of the adapter (awaited by `resolvePlayoutAdapter`, like the real dynamic import) so the test holds the rebuild window open; with a synchronous adapter the new engine is ready one microtask later and the race never opens. The commit-to-effect ordering (rule 2) cannot be produced inside `act()` — it flushes effects before microtasks — so that one test changes `effects` outside `act()` (`IS_REACT_ACT_ENVIRONMENT = false`) and releases `init()` from a layout effect.

## Playhead outputLatency Compensation

`getPlaybackTime()` returns **raw engine time** — no latency subtraction. **Storage refs (`currentTimeRef`, pause/seek targets) must stay raw** so `play(time)` resumes correctly — subtracting latency from storage compounds on every pause/resume cycle.

**Display uses `visualTimeRef`.** While playing, the animation loop sets it from `engine.getAudibleTime()` (raw − `outputLatency` − `engine.lookAhead`, held at play-start during the pre-roll window). When resting (seek/pause/stop/selection-end), `toVisualTime` is the identity — the cursor displays the raw commanded position exactly; compensation is a property of playing, not of position. Every site that assigns `currentTimeRef.current = X` also assigns `visualTimeRef.current = toVisualTime(X)` via `setCurrentTimeRefs`. Static-display consumers read `visualTimeRef`; frame callbacks receive `visualTime` via `FrameData`; auto-scroll uses `visualTime`. The dual-ref pattern is mandatory: one ref → either storage broken (compounding) or display broken (lag).

## Engine State Subscription Pattern

**Pattern:** the provider owns the state. A hook's setter writes its ref and its React state, engine or not, and then calls the engine there is; nothing is read back from an engine, and the provider does not subscribe to `statechange`. A setter called while no engine exists (from a dispose until the next adapter resolves, and before the first engine of a mount) is therefore not lost.

**The five hooks:**

- `useSelectionState` — selectionStart, selectionEnd (published through `SelectionContext`). Puts the two ends in order, as the engine does, and holds each at 0 or later, which the engine does not; a call with a NaN time changes nothing. The setter returns the pair it stored (`null` for a refused call), and the provider's `setSelection` takes the cursor and what plays from that pair, never from its arguments
- `useLoopState` — isLoopEnabled, loopStart, loopEnd
- `useSelectedTrack` — selectedTrackId. It subscribes to the arrangement and clears the id when its track is gone after a `remove`, a `restore` (undo, redo, abort) or an `update` (a track given a new id), and not after a `set`: the engine's rule for its own copy (`_clearSelectionIfGone()`), read from the change type `arrangement.subscribe` hands its listener. An arrangement made by an older copy of the engine package hands over nothing; the hook then looks at every change, `setTracks` included
- `useZoomControls` — samplesPerPixel. `zoomIn` / `zoomOut` step through the provider's zoom levels (`zoomLevels` or `DEFAULT_ZOOM_LEVELS`, the same array the engine is built with) and call `engine.setZoomLevel(next)`; the hook keeps its PLACE in the levels (an index, with the array it counts in), not only the level, because the array is the app's and may hold a level twice or in any order: a step moves one place, as the engine's own `zoomIn` / `zoomOut` do, so a level given twice is a step that changes no level, and every place of an unsorted array is reached. Do not find the place from the level on each step: with `indexOf` a repeated level stops `zoomOut`, and with `lastIndexOf` for a step out a level between two copies is unreachable. When the levels change, the place is the level's first in the new ones; `canZoomIn` / `canZoomOut` are computed during render from the place (its index in the levels, `indexIn(zoomLevels, place)`), so they are right before the first engine exists
- `useMasterVolume` — masterVolume

**A call on the engine itself is not followed.** `useEngineRefs().playoutRef.current.setSelection(…)`, `.zoomIn()`, `.selectTrack(…)`, `.setLoopRegion(…)` or `.setMasterVolume(…)` changes that engine's copy only: the provider's value and the view stay, and the next engine is built with the provider's value (upgrade guide, "Selection, loop, zoom, selected track and master volume are the provider's").

**Not mirrored from the engine:** the tracks, the mix and `canUndo` / `canRedo` are the arrangement's. `providerInternals/useArrangementView.ts` reads them with `useSyncExternalStore` over `arrangement.subscribe` and derives `tracks`, `peaksDataArray`, `duration` and `trackStates` during render; there is no `statechange` handler for them.

**React-only:** isPlaying (animation loop timing). `currentTime` is read from engine during playback via `getPlaybackTime()` (→ `engine.getCurrentTime()` → `Transport.seconds`).

**Engine-initiated stop mirror:** `isPlaying` is React-owned for provider-initiated play/pause/stop, but the provider also subscribes to the engine's `'stop'` event to catch engine-_initiated_ stops — e.g. `EditorEngine` self-stopping when a bounded `play(start, end)` completes on an adapter with `onPlaybackEnded` (the Tone path). Without this, that self-stop rewinds the engine's own current time to `playStartPosition` before the rAF loop's own `time >= playbackEndTimeRef` check can ever observe it, wedging React `isPlaying=true` with a frozen playhead. The `'stop'` handler sets `isPlaying=false`, stops the animation loop, and returns the cursor to `playStartPositionRef`, where the play began (the selection's start for the selection), seeking the engine there too (`mirrorEngineStop`): the engine rewound to where ITS play began, which for a play resumed part-way (the selection, an annotation paused and resumed) is the resume point. The loop's own end of a bounded play rests at the same place, so the two agree whichever notices the end first. It's suppressed via `suppressEngineStopMirrorRef` around every provider call site that calls `engine.stop()` as an implementation detail of an immediate restart (`play()`, `setSelection`, `reschedulePlayback`) — those call sites already establish the correct target state themselves, and an unguarded mirror would clobber it mid-transition (refs aren't batched like `setState`). Stop paths that terminate playback (`stop()`, the rAF loop's own end-of-playback branches) don't need suppression: they write the identical value the mirror would, or run their own ref-write synchronously right after it. The three windows go through `stopEngineForRestart`, which resets the flag in a `finally` (a stop that throws would otherwise leave the mirror off for every later stop) and lets the throw reach its caller; each caller ends the play through `endRefusedPlay`, as for a play the engine refuses.

**Subscription location:** `buildEngine` (`useEngineLifetime`) calls `seedEngine(engine)` and then `onEngine(engine)`, then assigns `engineRef.current`. The two reach the provider through `followersRef`, which a layout effect in `WebAudioProvider.tsx` fills after the hooks that own the state: `seed` (below) and `follow`, which subscribes `stop` (the mirror above) and nothing else.

**Seed on build:** each new engine is given the provider's values from the hooks' refs (`followersRef.current.seed`). **Checklist** (update when adding a value the engine must hold):

- `engine.setSelection(selectionStartRef.current, selectionEndRef.current)`
- `engine.setLoopRegion(loopStartRef.current, loopEndRef.current)`
- `if (isLoopEnabledRef.current) engine.setLoopEnabled(true)`
- `engine.setMasterVolume(masterVolumeRef.current)`
- `if (selectedTrackIdRef.current) engine.selectTrack(selectedTrackIdRef.current)`
- Zoom has no call in `seed`: `buildEngine` passes the provider's `zoomSamplesPerPixelRef` to the `EditorEngine` constructor (`samplesPerPixel`). `useZoomControls` is its only writer; the ref is made in the provider because `useEngineLifetime` is set up before the hook. It is not the committed view zoom (`samplesPerPixelRef` from `useZoomAnchor`, written in a layout effect on each commit with a new level), and the engine is not seeded from that one: a zoom made on an empty timeline must survive the next rebuild (`providerOnArrangement.test.tsx`, "preserves zoom on an empty timeline across rebuilds").
- The zoom anchor listens on the scroll container's own document and that document's window, not on the module's `window`. `useScrollFollow` keeps the container's `ownerDocument` as state (`containerDocument`: the page's document until a container in another one registers, and again while no container is registered, so the usual case renders nothing again and a closed pop-out's Document is not held by listeners), and `useZoomAnchor` attaches its pointer and scroll listeners there. "No container" is decided a microtask after a detach: an inline ref callback detaches and attaches on every render of its view, and setting the page's document in between would run the provider function once per view render for a playlist in an iframe (`zoomAnchor.test.tsx`, "a container registered through an inline ref callback"; listener counts across page, iframe, no container and unmount are in "the zoom anchor's listeners"). A hover is kept with the document it was heard in and counts only for a container in that document. This is for a playlist drawn into an iframe through a portal: its pointer and scroll events never reach the parent page, and a parent pointer's coordinates mean nothing against the container's rect. Run under jsdom with an iframe document (`zoomAnchor.test.tsx`, "useZoomAnchor with the playlist in an iframe"); not run in a browser.
- Tracks, mix and undo history need no seed: the new engine is constructed on the same arrangement, which holds them. The history survives a rebuild.

**Tests:** `callsWhileEngineIsBuilt.test.tsx` holds a build open (`factory.holdNext()`) and calls each setter in the window, and `setSelection`, `setSelectedTrackId`, `setLoopRegion` and `zoomOut` before the first engine.

## SoundFont Late-Load Wiring

The `soundFontCache` prop is deliberately NOT a dependency of the engine build effect (`useEngineLifetime` gets `soundFontCacheRef` and reads it when a build runs) — late cache changes are forwarded to the live adapter by a dedicated effect (`syncSoundFontCacheToAdapter(adapterRef.current, soundFontCache)`), which rebuilds only MIDI tracks. Making it a dependency would rebuild the engine on every cache arrival. `adapterRef` is nulled with `engineRef` in `disposeEngineKeepingPlayback()`, so the sync never reaches a disposed adapter.

A build gives its new adapter the cache in the ref, once, and reads the ref late: the default Tone.js adapter is created with the cache read after the engine package was imported (`resolvePlayoutAdapter` takes a function), and `buildEngine`, after the `await` and with the adapter already in `adapterRef`, calls `setSoundFontCache` when the ref's cache is not the one the adapter was created with: for an adapter from `createAdapter` that is whenever there is a cache, for the default adapter only when the cache changed in between. Read earlier, a cache that changed while the factory or the import was pending would be lost: the sync effect has run against no adapter, or the old one. Without a cache the custom adapter is not called: its factory may have given it one. A `setSoundFontCache` that throws fails the build like any later step: `onError` gets it and `reportBuildFailure` disposes the adapter, which is why the call comes after `adapterRef` is set. Tests: `soundFontCacheCustomAdapter.test.tsx`, `soundFontCacheDefaultAdapter.test.tsx` (the import held by a gated `vi.mock` factory).

## Error Handling in Playback Callbacks

- **`engine.play()` try-catch in play callback** — `engine.play()` is synchronous but can throw (adapter failures). Every play and restart is wrapped (`startPlay`, the restart in `setSelection`, the continuous-play reschedule, the resume on a rebuilt engine; and the engine stop before each restart, through `stopEngineForRestart`), and the `catch` calls `endRefusedPlay(err, position)`: a console warning, `isPlayingRef` and `isPlaying` false at once (a second call in the same tick sees it), the loop stopped, no end or selection flag of that play kept, the cursor state at the position the play started from, no playing annotation (`providerDefects827.test.tsx`).
- **Fire-and-forget async `.catch()` handlers** — `reschedulePlayback()` and `resumePlayback()` are async functions called without `await` in useEffect callbacks. Without `.catch()`, throws become unhandled promise rejections. Each `.catch()` resets UI state (`setIsPlaying(false)`, `stopAnimationLoop()`).

## The Timeline Has No End (setRecordingActive)

**Matched with dawcore's `<daw-editor>`:**

- **Playback rolls until Stop or Pause.** The animation loop has no stop at the end of the audio, on an empty timeline too: a DAW transport has no end, and a take or an overdub plays past the material there is. Only a play with an end of its own stops by itself (`playbackEndTimeRef`: selection playback, `play(start, duration)`, an annotation with continuous play off). There is no prop or setting for a stop at the end; an app that wants one plays with a length.
- **The view has no end.** `WaveformRoot` draws to the larger of what the timeline holds and the endless end of `useEndlessTimeline` (`components/endlessTimeline.tsx`): one to two container widths past the reach (the further of the visible right edge and the playhead), in steps of one container width (core's `endlessTimelineEnd`), and at least to the furthest annotation end. A small store holds the raw values and the root reads one number through `useSyncExternalStore`, so the root renders when a step is crossed, not on every scroll event or frame. The right edge is read from the scroll container's scroll events and after every change of zoom or width (a passive effect, so it runs after the provider's zoom anchor has set the new scroll position). The playhead and the annotations' end are written by `EndlessTimelineTracker`, a sibling of the frame that renders nothing, so a seek, a play and an annotation edit render it and not the root. The container width is state, measured in a layout effect (the first paint already fills) and kept current by a `ResizeObserver`; never read `clientWidth` in the render body. `MediaElementWaveformRoot` is as long as its audio (`endlessTimelineWidth.test.tsx`).
- **`seekTo`** keeps any finite time from 0 on, past the end of the audio included, and ignores a time that is not a finite number, as `<daw-editor>.seekTo` does. It reads no timeline end, so neither it nor the loop depends on `duration`. `FastForwardButton` goes to `useAudioEnd()` (internal: `useTimeline().duration`, or the MediaElement track's `duration`) and is never disabled.
- **Annotation edges have no end under the multitrack root**: the extent's `annotationEdgeEnd` is `Infinity` from `WaveformRoot` and the audio's length from `MediaElementWaveformRoot`; `<KeyboardShortcuts>` passes `duration: Infinity` to `useAnnotationKeyboardControls`.
- **Automatic scroll** centres the playhead on an empty timeline too: the view is drawn ahead of the playhead whatever the audio's length.

**`setRecordingActive(active, recordingTrackId?)` (`useEditorControls()`, `useRecordingActive` in `providerInternals/useArrangementEditing.ts`):** a `recordingTrackId` mutes that track for the session — punch-in replaces whatever the take overlaps, so the doomed material must not play under the overdub. The take's mute is the arrangement's (`arrangement.setTrackRecording(recordingTrackId, true)`, the set `arrangement.recordingTrackIds`): outside the history, it plays the track muted (the engine's projection has `muted: stored || recording`) and never touches the stored mute in `getMixer()`. It is not a record-arm (a later feature the user sets and clears). `trackStates` shows the track muted (`useArrangementView` derives `muted` from the mix and the recording set), `RecordingTrackContext` (internal) carries `recordingTrackId` (the first id of the set), `useTrack().isRecording` is true for that track and the built-in `<TrackMuteButton />` is disabled on it.

- **Nothing is remembered or written back.** The stored mute is not written by a take, so a mute set during the take stays after it, and an undo during the take moves the stored mute and not the take's mute. The take's mute is no undo step; undo, redo, an abort, `setTracks` and `clearHistory` do not change the set.
- **Owner:** the arrangement holds the set; the provider reads it with `useSyncExternalStore` over `arrangement.subscribe` and holds no copy. Nothing about stopping or seeking depends on a session: the timeline has no end either way.
- **Call it before `play()` in an overdub:** `useRecordingSession` calls it in an effect, a render after the take starts, and the material the take replaces would play until then.
- **One track at a time:** naming one clears every other recording id first; `setRecordingActive(false)` clears every id in the set, also one set by other code and one whose track has been removed (a removed track's id stays in the set until cleared, so every teardown path clears it).
- **Release:** `useRecordingSession` (`hooks/useRecordingSession.ts`) calls `setRecordingActive(true, trackId)` in an effect while `isRecording` and `setRecordingActive(false)` in its cleanup (recording end, a change of track, unmount, an `<Activity>` hide; it sets it again on the reveal). The provider also clears it in its own cleanup when a track is still recording, because the arrangement outlives the provider.
- A call that names the track already recording changes nothing (the arrangement's `setTrackRecording` ignores the same value).

Tests: `animationLoopEndOfAudio.test.tsx`, `endlessTimelineWidth.test.tsx`, `recordingTakeMute.test.tsx`.

## Per-Track Things That Are Not Plain Data Go Through a Provider Prop

The provider does not compare `tracks` arrays and has no incremental or full-rebuild path. A track added to the arrangement reaches the adapter through the engine's subscription to the arrangement, and no engine is built for it (see "The Engine Is Disposed on Unmount").

**The rule: anything per-track that is not plain data goes through a provider prop keyed by track id (`trackEffects`), never onto the track object.**

- How it is built: the adapter keeps ONE lookup for its whole life (`resolveTrackEffects`, a stable callback) and calls it when it builds a track; the lookup reads the latest `trackEffects` prop from a ref. A new function identity for the prop, an inline arrow included, builds nothing. `ClipTrack` has no `effects` field.
- Why: the tracks are the arrangement's data. It copies a track on the way in and hands out its own objects, frozen outside production builds (engine notes, "The arrangement owns the tracks"), so a function could only get onto a track by replacing the track in the arrangement (`updateTrack`), which is a track edit that the engine and the view then follow.
- `trackEffectsProp.test.tsx`: the lookup the adapter gets, no function on the tracks the engine is given, a new `trackEffects` function without a rebuild, one engine through clip edits and added tracks, no `effects` field on `ClipTrack`.

## Rewind / Seek Without Playback

**Rule:** Use `seekTo(time)` to move the cursor without starting audio. Never use `play(time, 0)` — `playDuration=0` is truthy (`!== undefined`), so the Transport starts but the animation loop immediately stops at `endTime=0`. This causes ghost audio playback with no visual indication. The built-in `RewindButton` calls `seekTo(0)`.

## Stop Before Clear

Call `stop()` before removing every track. Removing a track builds no engine and makes no stop call of its own: the adapter disposes the removed track (its sources are stopped) and the transport keeps running. `isPlaying` stays true and the transport rolls on in silence, also when every track is removed: the timeline has no end (`providerOnArrangement.test.tsx`, "removing a track during playback makes one `adapter.removeTrack`, builds no engine and keeps `isPlaying` (#798)", which removes one of two tracks). `<daw-editor>` does the same: removing its last track during playback sends no `daw-stop` and does not rewind; removing it while stopped or paused rewinds to 0. Use `ClearAllButton` (exported from `@waveform-playlist/browser`), which calls `usePlaybackControls().stop()` and then its `onClearAll` prop; the app's `onClearAll` empties the arrangement (for example `arrangement.setTracks([])`).

## `handleStop` During Recording: Use `pause()` Not `stop()`

`engine.stop()` rewinds Transport to the last play-start position. During a paused/resumed recording, every resume calls `play(currentTime)` — making the most recent resume the new play-start. So calling `stop()` after `stopRecording()` jumps the playhead back to the last resume position. Use `pause()` instead during recording so the playhead stays where the user clicked stop. Plain `stop()` (when not recording) retains the standard rewind behavior.
