---
name: react-patterns
description: Use when writing or reviewing React code in packages/ - an effect and its cleanup, a ref written from an effect, a context read, a store or useSyncExternalStore selector, a provider value, hook-owned state, StrictMode, Fast Refresh or Activity behaviour, render counts of a view, or a dnd-kit handler.
---

# React patterns learned in this codebase

The conventions (React 19, `use()`, one source per option, boolean props) are in root `CLAUDE.md`; state that has more than one place is the skill `state-ownership`. What the dnd-kit library does (events, Feedback, sortables) is the skill `dnd-kit`.

## Effects and refs

- **An effect with several return paths has a cleanup only on the paths that return one.** When a run leaves through an early `return;`, the previous run's cleanup has already run and nothing replaces it, so a resource released only in the cleanup of one path is not released on unmount (an engine disposed only on the effect's full-build path). The fix is a second effect, `useEffect(() => release, [stableRelease])`, whose cleanup runs only on an unmount, a StrictMode remount, Fast Refresh or an `<Activity>` hide; after the last three every early-return path of the first effect must notice the resource is gone and rebuild it. To see it: a fake adapter through `createAdapter` whose `dispose()` counts, a full build, one track appended, unmount (it must count 1). When an effect gains an early return, ask what the path that returns a cleanup releases.
- **A store owned by a hook must not be cleared in an effect cleanup.** React runs the same cleanup for an unmount, a StrictMode remount, Fast Refresh and a hidden `<Activity>`. Release real resources when the store is garbage-collected (`FinalizationRegistry`; the held value must not reference the store) and through an explicit clear method. To check the collection path for real: Chromium with `--js-flags=--expose-gc`, navigate in-app so the component unmounts, call `gc()` and watch for the dispose (probe `probes/gc679.cjs`).
- **A cleanup that gives up something it cannot get back must still give it up, and the next setup must replace it.** A canvas handed to a worker with `transferControlToOffscreen()` cannot be handed over again: after a cleanup that unregisters every canvas (StrictMode, a hidden `<Activity>` shown again), the setup runs once more and finds the canvases already transferred. Releasing only what is `!el.isConnected` leaks instead: a component deleted while its `<Activity>` is hidden runs no cleanup after the hide's. What works (`SpectrogramChannel`): release everything in the cleanup, set a ref, and when the setup runs again with the ref set, change a `key` (a counter in state) so fresh elements mount. Other effects that acquire the resource skip their run while the ref is set, and are declared BEFORE the effect whose setup clears the ref and changes the key: React runs the effects of a component in declaration order, so on an `<Activity>` reveal they see the ref still set; declared after it, they would find it cleared and acquire for an element about to be replaced. To see it in jsdom: `render(<StrictMode>…)`, and `rerender` with `<Activity mode="hidden">` then `"visible"`, and `"hidden"` then a tree without the component, logging register and unregister in one array (`SpectrogramChannelUnregister.test.tsx`).
- **An effect written for "when the prop changes" also runs when nothing changed.** `useLayoutEffect(() => { ref.current = prop }, [prop])` runs again with the same prop on a StrictMode remount and when a hidden `<Activity>` is revealed, and it runs after a child's layout effect of the same commit; each of those puts the prop's value back over one the user has chosen. Keep the last value applied in a second ref and return when it is unchanged. Compare a prop during render with `Object.is`: with `!==` a `NaN` prop sets state on every render ("Too many re-renders").
- **An `<Activity>` reveal runs each effect's LATEST `create`, also when its dependencies did not change** (React keeps the newest closure without marking it to run). The early-return path a reveal takes is the one of the last render before the hide. In a test, make the triggering update and the hide in one `act()`, or that path is never reached and its mutant survives.
- **A child's layout effect runs before React attaches its parent's ref.** `useTrackReorderHandle` hands the slot's element (owned by the controls part) to dnd-kit; in a layout effect the element is still null and no drag starts. Register a parent-owned element from a child in a passive effect.
- **A guard read from React state does not cover the async start of the thing it guards.** A mirror of state such as `isRecordingRef.current` turns true one render AFTER the startup awaits finish, so a second `startRecording()` during the startup would still overwrite what the first captured. An async operation that must not overlap itself needs a ref set synchronously on entry and cleared in a `finally`, as well as the state mirror.
- **An "unmounted" flag that the effect's setup resets does not stop an async continuation parked across a cleanup AND a new setup** (Fast Refresh, an `<Activity>` hidden and shown): it reads `false` again. Count the CLEANUPS in a ref (setup: `const epoch = ref.current`; cleanup: `ref.current = epoch + 1`, a plain assignment the exhaustive-deps rule accepts), capture the count at the function's entry and compare after each await (`mountEpochRef` in `useRecording`, `useMicrophoneAccess`, `useIntegratedRecording`). Do not count in the setup: that makes stale every call made on mount before the hook's own effect runs (a child's effect, any layout effect). A wrapper that awaits before calling the inner function must call the latest render's function through a ref, or the inner entry captures the new count and passes.
- **A "starting" boolean beside such an epoch refuses StrictMode's second run forever:** the first run's call is parked when the simulated cleanup makes it stale, and the second finds the flag still set. Hold the epoch of the operation in progress (`startingEpochRef`), refuse only one of the current epoch, and clear it in `finally` only if it is still your own. Safe only when nothing awaits after the epoch check. A stale call that resolves `false` or throws touches no state a newer call owns.
- **Direct DOM writes and React's diff:** a component that writes styles or attributes itself (a subscription, as `SegmentedVUMeter` does for a live meter) must not assume React will correct them on the next render. React writes only what differs from ITS previous render, not from the DOM, so a prop change that renders the same values as last time leaves whatever was written in between. Remount (a `key`) when the writer goes away, and redraw after each commit while it is attached; test by rendering once at the current value, changing the DOM by hand, and rendering again.
- **A check made when a gesture starts does not hold for the gesture's later writes.** The app can change the data during a drag (turn the list tick-based, move the dragged item), so a refusal decided at `onDragStart` lets later moves, the release and Escape write what it meant to refuse. Guard each write with the same rule (core's `changedTickBasedAnnotation` in `writeDrag`), keep the start check for what only it decides (no preview), and have a refused write not count as landed, or the drag's own bookkeeping records values that were never stored.
- **A reaction to one user action goes in that action, not in an effect on the state it writes.** That state has other writers: an effect on `activeAnnotationId` meant to scroll on keyboard navigation also runs on a click, on a `setActiveAnnotationId` from the app, with `enabled: false`, and on every change of its callback dependencies (a store change, a zoom). Before keying an effect on a value, list every writer of the value and everything that changes each dependency.
- **An effect (in code or in a docs example) creates everything its cleanup disposes.** `EditorEngine.dispose()` also disposes its adapter, so `useEffect(() => { const engine = new EditorEngine({ adapter, arrangement }); return () => engine.dispose(); }, [adapter])` with an adapter from a prop hands the second StrictMode run a disposed adapter. Create the adapter inside the effect. The arrangement is the part that outlives the engine.
- **Never reset an input with a `key` derived from its value.** Two siblings keyed `{startText}` / `{endText}` share a key whenever the values are equal (a collapsed selection), and React leaves a stale input with old closures behind (two Start fields after one click on the waveform); a distinct-prefix key still remounts the field Tab just focused. Keep the in-progress text as state, `{ text, format } | null`, as `TimeInput` does.
- **A "latest value" ref that an event listener reads is written in a layout effect, not a passive one.** For an update that does not come from a discrete event (a timer, the animation loop, an engine event) React runs passive effects after paint, so a key or pointer event can arrive between the commit and that flush and see the render before: Space pressed as the loop stops a selection play runs a handler that still sees `isPlaying` true, and pauses. The same holds for a listener attached and removed by `enabled` in a passive effect: a shortcut just turned off fires once. It is rare (`spaceMatchesPlayButton.test.tsx` failed 3 of 100 sequential local runs without the fix, and in none of 48 run 8 at a time, so parallel runs can hide it). To see it every time, send the event from the `useLayoutEffect` of a sibling rendered AFTER the hook's component (layout effects run in tree order; placed before it, the press comes before the hook's own layout effect and the test fails with the fix in place), in the commit that changes the value (`keyboardShortcutsLatestHandlers.test.tsx`); an update made inside `act()` flushes the passive effects too, so a test that only uses `act` cannot see it.
- **An effect (layout or passive) reads a clamped `scrollLeft` when the same commit shrank the content.** The browser clamps on the read, so the old position is gone. Record the position from `scroll` events (a capturing listener on the document) and your own writes. Use the recorded value only when the live one sits at the new maximum: a write made just before has fired no event yet.
- **A parent's effect that judges whether a request was taken compares the request it judges, not a ref that says "something was asked".** A child's passive effect runs before its parent's in the same flush, so a parent effect that runs after a child's `setX(id)` sees the commit from before that call. Keep a sequence number with the request in state and judge only the commit whose request carries the latest number asked; a render that refuses the request keeps the number and records the refusal (`SelectionRequest` in browser's `useAnnotationState`).
- **Subscribe to a store a prop names in a layout effect when children's effects may act on it.** Layout effects of the whole tree run before any passive effect, so a child's `useEffect` that changes a newly given store is seen; a passive subscription misses a change a child makes in the same flush as the swap.
- **A stored `event.target` goes stale under virtual scrolling.** A ruler canvas chunk under a resting mouse is replaced by a zoom or a wheel scroll, and `contains(target)` turns false. Hit-test the stored point when it's needed (`elementFromPoint`), and keep only the coordinates. Inside a shadow root the document's `elementFromPoint` returns the host: hit-test on `getRootNode()`, as `zoomAnchorX` does.

## Contexts, stores and renders

- **Selectors over a store keep a parent quiet:** `useSyncExternalStore(subscribe, () => store.getSnapshot().someNumber)` re-renders only when the number changes, however often the store publishes. That is how the visualization shell follows a recording (channel count, a timeline end that moves in 10-second steps) without rendering per frame. The selector must return a primitive or a cached object.
- **A context read for one field subscribes to every field.** A part that calls `useTimeline()` for `tracks` also renders when `isReady` changes. Before a component reads a provider value, list everything that changes it. To find which context changed in a test: temporary children that each call one hook and count their renders (`const M = () => { useMixer(); n.mixer++; return null; }`).
- **A value needed only inside an event handler is not a reason to subscribe the view.** `useSelectionDrag` needs the automatic-scroll setting at the release; calling `useDisplaySettings()` in the view would render it on every toggle. A memoized child that renders nothing follows the setting and writes a ref in a layout effect (`AutomaticScrollFlag`); the handler reads the ref. Cost: that one component per toggle.
- **A composition that hands its root module-level elements costs nothing on a parent render.** `const TRACKS = <WaveformTracks />` outside the component: a render of `<Waveform />` gives the root the same element objects, and React skips even the unmemoized tracks part. Elements written inline in the composition are new each time.
- **Count the component layers a design adds before promising render counts.** A part that is a wrapper around the component that draws adds a component to every whole-view render; fold the wrapper into that component. Say "+N on whole-view renders" in the design.
- **A render of a view root alone is about 15 components, not 1** (the root, `WaveformFrame` and its styled elements). Count the frame under the root before quoting a cost such as "the root renders once more on a selection".
- **Module state that two copies of a package must share goes on `globalThis` under a versioned `Symbol.for` key** (core's effect registry). `browser` pins core exactly, so an app whose own core version differs installs two copies; a module-level `Map` in each is two registries. Test it with `vi.resetModules()` and a second `import()`.

## Odds

- **A function handed to `Array.prototype.map` gets the index as its second argument.** `states.map(apply)` with `apply(tracks, isCurrent = false)` reads index 1 as `true`. Give such a function one parameter, or return two named functions (`{ current, stored }` in `arrangement/sources.ts`).

## From the browser package

### Derived State Sync: setState During Render, Not useEffect

**Problem:** Syncing `useMemo` output to `useState` via `useEffect` causes a 1-render lag. If another prop changes in a separate React batch, downstream consumers see stale state and re-run effects (double engine rebuild).

**Fix:** Use synchronous setState-during-render (React's "getDerivedStateFromProps" pattern):

```typescript
const derived = useMemo(() => compute(input), [input]);
const [state, setState] = useState(derived);
const prevRef = useRef(derived);
if (derived !== prevRef.current) {
  prevRef.current = derived;
  setState(derived);
}
```

**When:** Any time derived state feeds into `WebAudioProvider` props alongside other props that may change in separate batches.

### Hook Isolation for Render Props

**Problem:** Calling a render prop function (e.g., `renderPlayhead({...})`) directly in a conditional branch merges its hooks into the parent's hook count. If the prop toggles, React throws "Rendered more hooks than during the previous render."

**Fix:** Wrap in a dedicated component that always calls the render prop, isolating its hooks in its own component boundary. Applied in `VisualizationOverlays.tsx` (`CustomPlayhead`, inside `WaveformPlayhead`), which both views render.

**No stub refs:** `PlayheadProps` holds only what both providers have; neither view passes placeholder refs for the other's engine.

### Debugging State Changes with console.trace

**Technique:** Wrap `useState` setter with a traced version to pinpoint which code path modifies state. Useful for app state that several code paths write.

```typescript
const [state, setStateRaw] = useState(initial);
const setState = useCallback((v) => {
  console.log('[Component] setState: ' + summarize(v));
  console.trace('[Component] setState trace');
  setStateRaw(v);
}, []);
```

### React Hook Patterns (cross-cutting)

- **Derive Render Guards from Props, Not Effect State** — Don't use effect-set state (e.g., `isReady`, `trackStates`) in render guards. Effect state lags props by one+ renders, causing content to flash/disappear. Compute values synchronously from props instead.
- **Copy Refs in useEffect Body** — When accessing a ref in `useEffect` cleanup, copy `.current` to a local variable inside the effect body. ESLint's `react-hooks/exhaustive-deps` rule flags refs that may change between render and cleanup. **Exception:** for `[]` deps effects (mount/unmount only), refs are null at mount — copying captures null forever; read refs directly inside the cleanup function instead.
- **Refs from Custom Hooks in Dep Arrays** — When a `useRef` is returned from a custom hook, ESLint's `exhaustive-deps` can't trace its stability. Include it in the dep array (harmless, never triggers) rather than `eslint-disable-next-line` which would mask real missing dependencies.
- **Render-Phase Guards ≠ Effect Dependencies** — Derived booleans computed during render (e.g., an identity comparison of a prop with a ref) that are read inside effect bodies as guards should NOT be in the effect's dep array. They flip between renders, causing spurious re-runs. Read them inside the effect body; depend only on the source data (`tracks`). When the same guard also needs to be visible to the _previous_ effect's cleanup, store it in a ref during render.
- **Gate Provider Behind Async Readiness** — When multiple async resources must load before rendering (e.g., MIDI tracks + SoundFont), gate the `WebAudioProvider` mount behind all resources being ready. Prevents double engine rebuilds. Check both the loading flag AND `tracks.length > 0` since hooks can briefly report `loading: false` with empty data.
- **Provider Child Effects and playoutRef Timing** — React runs child effects before parent effects. A child component's `useEffect` accessing `playoutRef.current` will find `null` on first run. Under the MediaElement provider add `isReady` (from `useMediaElementTrack()`) as a dependency: it turns true when the player exists and its media has loaded. `duration` is not that signal: it does not change when the player becomes ready.
