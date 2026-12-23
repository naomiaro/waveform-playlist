# Shared play state Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native, in one session: every task after the first uses the first one's interfaces). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One play state in core that `WebAudioProvider`, `MediaElementProvider` and `<daw-editor>` all run on.

**Architecture:** `playTransition(state, event) => [state, effects]` is pure. `createPlayback(port)` holds the state, runs the effects through the player's port and publishes the state as a `ValueSource`. Each player keeps its audio, its frame loop and its events, and drops its own play flags.

**Tech Stack:** TypeScript, vitest, React 19, Lit. No new dependency.

**Spec:** `docs/specs/2026-12-23-play-state-design.md`, approved 2026-12-23 with its three recommended answers; the prototype beside it is the table, run.

## Global Constraints

- The table, the rulings and "Where the players differ" of the spec are the requirements. A behaviour change that is not a row there is a bug, or goes to the maintainer.
- Nothing is mutated; no framework, audio or dependency in core.
- `EditorEngine` and both adapters are not changed.
- `EditorControlsContextValue.setCurrentTime` is removed; no throwing guard for it.
- `isStarting: boolean` on `useIsPlaying()` and on `<daw-editor>`; the event `daw-starting`.
- One pull request to `dev`; the spec, the prototype and this plan are removed from the branch before it merges.
- Every check is its own command. Nothing edits source while the e2e suite runs.

## Review Focus

- `play()` called twice while the audio context waits: one play starts, from the second request. (With the button the second press is Pause: Task 6.) (Task 1, and per player)
- The app calls `play()` from `onPlayRefused`, `daw-stop` or a state subscriber: that play goes on. (Task 1, Tasks 3 and 4)
- StrictMode's second mount and an `<Activity>` hide during playback: playback goes on in the new engine. (Task 4)
- `<daw-editor>` taken out of the page while a play waits: the late answer starts nothing. (Task 3)
- An engine that throws on `stop()`: the button does not go on saying Pause. (Task 1, Tasks 3 and 4)

## Tasks

### Task 1: the function and the object (core)

**Files:** create `packages/core/src/playback/{types,transition,createPlayback,index}.ts`; export from `packages/core/src/index.ts`; tests `packages/core/src/__tests__/{playTransition,playTransitionRandom,createPlayback}.test.ts`.

**Produces:**

```ts
interface PlayFacts<A> {
  position: number;            // the player's own; the cursor only when there is no player
  isReady: boolean;            // a start may follow at once
  canPlay: boolean;
  isTakeRunning: boolean;
  isLooping: boolean;
  selection: StoredSelection;  // end not above start: none
  annotation(id: A): { start: number; end: number } | undefined;
  isContinuous(id: A): boolean;
}
playTransition<A>(state, event: PlayEvent<A>, now: PlayFacts<A>)
createPlayback<A>(port: PlaybackPort<A>, cursor?: number): Playback<A>
interface Playback<A> extends ValueSource<PlayState<A>> { send(event: PlayEvent<A>): void; reached(position: number): boolean }
shownPhase(state): 'stopped' | 'playing' | 'paused'; isPlayingOrStarting(state): boolean
```

- [x] One test per cell of the table, "–" included, and a check that every state (with the three `shows` of `starting`), event and take pair has one.
- [x] The random test of the prototype, seeded, with a player that throws.
- [x] The object: state before effects; echoes ignored; a late `prepare` ignored; a throw becomes `failed`; `tell` last; a play from `tell` and from a subscriber goes on; a throwing `tell` is warned; an engine that stopped itself is not stopped again (`stop()` calls counted).
- [x] Implement; break one rule per invariant and see it caught; commit.

### Task 2: what the players do today, recorded

**Files:** create `packages/core/src/testing/playSequences.ts` (a file with type imports only; the tests of browser and dawcore import it by its path, since the entry must not export it), `packages/dawcore/src/__tests__/playSequences.test.ts`, `packages/browser/src/__tests__/playSequences.test.tsx`.

- [ ] One seeded generator of public calls (play, play a range, play an annotation, pause, stop, seek, select, the audio context answers or refuses, the engine is played, paused or stopped by the app, a take and its overdub, annotations edited, continuous play, the loop, the engine replaced, an adapter that throws).
- [ ] Each player runs them on a fake adapter and is compared, after each step, with the function: kind, cursor, `isPlaying`, `isPaused`, the end given to the audio, the events and callbacks sent, whether a take ended.
- [ ] Run on the old code; sort every difference into the rows of the spec. One that is no row goes to the maintainer or is a mistake of the table.

### Task 3: `<daw-editor>`

**Files:** modify `packages/dawcore/src/elements/daw-editor.ts`, `interactions/pointer-handler.ts`, `controllers/transport-state-controller.ts`, `events.ts`; create `packages/dawcore/src/controllers/playback-port.ts` if the port does not fit the element.

- [ ] `isPlaying`, `isPaused`, `currentTime`, `isStarting` read the object; the fields the spec lists go.
- [ ] `daw-starting`; a refused play that waited sends `daw-stop` before `daw-error`.
- [ ] An adapter that throws on `play()` before its `init()`, as Tone's does: the first play, and one after a new engine, both start.
- [ ] The dawcore suite passes; a test changes only for a row of the spec or because it read a private field.

### Task 4: `WebAudioProvider`

**Files:** modify `WebAudioProvider.tsx`, `providerInternals/{useEngineLifetime,useAnnotationState,useRunningTake,useSelectionDragTarget}`, `contexts/providerContexts.ts`; create `providerInternals/usePlayback.ts`.

- [ ] `usePlayback` makes the object once per mount; components read it through selectors that return primitives, so nothing that reads `isPlaying` renders on a seek; no effect cleanup clears it.
- [ ] The same adapter test as Task 3; playback through a rebuild, a StrictMode remount and an `<Activity>` hide and reveal.
- [ ] `useIsPlaying().isStarting`; `setCurrentTime` goes; the refs the spec lists go.
- [ ] The browser and recording suites pass, under the same rule as Task 3.

### Task 5: `MediaElementProvider`

**Files:** modify `MediaElementProvider.tsx`; delete `providerInternals/usePlaybackPhase.ts`.

- [ ] The same over the media player, `usePlaybackPhase` removed; the sequences of Task 2 run on it without takes, loops and engine events.

### Task 6: the buttons

**Files:** browser's playback controls and Space, dawcore's play/pause, stop and record buttons.

- [ ] While a play waits: Play/Pause says Pause and cancels, Stop is available, Record is unavailable, in both editors: unit tests of each button and of Space, one e2e test per editor with a held audio context, and the axe spec.

### Task 7: documentation, changeset, checks, pull request

- [ ] Upgrade entries (React guide; "Upgrading" of dawcore's README), `llm-reference.md`, `llms.txt`, `hooks.md`, the provider pages, COMPONENTS.md, `docs/specs/web-components-migration.md`, `PROJECT_STRUCTURE.md`, package notes, the example pages that listen for `daw-pause` or `daw-stop`, core's README table; a grep for `setCurrentTime` in docs and `.changeset/`.
- [ ] Changeset: browser major, core minor, `@dawcore/components` patch; core floors in browser and dawcore.
- [ ] Typecheck, lint, all unit suites, the website build, the full e2e suite, Safari and Firefox probes for the first play and for Stop while it waits; the new warnings in `productionBundleDropsWarnings.test.ts` if they are for development only.
- [ ] Remove the spec, the prototype and this plan; open the PR; independent review of the final diff.
