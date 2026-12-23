# One shared play state for the three players (#1341)

Status: approved by the maintainer on 2026-12-23, with the three recommended answers. Corrected after a review of the design and the plan. Read on `dev` at ae8e1b42b.

"The three players" are `WebAudioProvider`, `MediaElementProvider` and `<daw-editor>`. "Run" marks what was run; everything else about today's code was read.

## Why

Whether something plays, what it plays, where it ends and where Stop returns are kept three times, in about ten refs or fields per player. #1294, #1295, #1297 and #1270 to #1272 were each a case where two of those copies disagreed. The rules for one question at a time are already shared in core (`selectionPlay.ts`, `annotations/resume.ts`, `annotations/playEnd.ts`). The state, and the order in which things happen to it, are not.

## Goals

- One value says what playback does. Each state holds only its own data.
- One pure function decides every change. One object holds the value and runs what the function asks for.
- The three players answer the same call in the same way.
- An app can see that a play is waiting to start.

## Not goals

- Audio timing: the schedulers, the count-in, latency and loop wrapping stay as they are.
- `<daw-player>`. It is a fourth player with a simpler state. It can move to the same object later.
- Ownership of the selection, the loop, the tracks, the takes or the annotations. Their owners stay.
- A record-arm or any new recording feature.

## Who owns what, after the change

| State                                                    | Owner                                     | Everyone else                                                                                                                                                                         |
| -------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stopped, starting, playing or paused                     | the playback object (core)                | React and `<daw-editor>` subscribe; the buttons read those                                                                                                                            |
| A play that waits, and its request number                | the playback object, in `starting`        | nobody                                                                                                                                                                                |
| What plays, its end, where Stop returns                  | the playback object, in `play`            | the engine is given the end, and keeps it to stop the audio                                                                                                                           |
| The cursor                                               | the playback object, in `cursor`          | React's `currentTime` is this value, or a drag's preview while there is one. `<daw-editor>`'s `currentTime` is this value at rest and the engine's position during playback, as today |
| The position during playback                             | the engine or the media element           | `currentTimeRef` and `visualTimeRef` are one-way caches, written per frame                                                                                                            |
| A cursor drawn by a press or a drag that is not released | the drag, as a preview                    | the release sends it; Play or Stop during the drag sends it first                                                                                                                     |
| The running takes                                        | the arrangement                           | the function is told whether one runs                                                                                                                                                 |
| The engine's `_isPlaying` and `_playStartPosition`       | the engine, for an app that uses it alone | its events are sent to the playback object; the players no longer read these two for a decision                                                                                       |

**"Recording" is not a state.** The issue lists it as one. The arrangement already owns the takes, so a `recording` state would be a second copy of `arrangement.takes`. A take can also run without playback, or before it. The function gets "a take runs" as a fact instead, and the column "During a take" below is what it does with it.

## Approaches

- **a. A shared function only.** Each player stores the state and carries out the actions. Smallest change, but waiting, late answers and refused plays stay written three times.
- **b. A shared function and a shared object that holds the state and runs it.** Largest change: the playback code of all three players is rewired. The order of events is written once.
- **c. `EditorEngine` owns it.** `MediaElementProvider` has no engine, and React replaces its engine during a rebuild, so the state would have to be carried across.

**The maintainer asked for something like XState**, which is b: a machine and what runs it. Then, on the library or our own: **our own** (2026-12-23).

- `xstate` (5.33.5) adds 13 kB gzipped, measured, against 29 kB for all of core.
- `xstate/fsm` is under 1 kB, but it is only in the 6.0 beta, and its transitions return no actions.
- Our function has the shape `xstate/fsm` has, `(state, event) => [nextState, effects]`. When v6 is stable, moving the table to it, and using `@statelyai/test` for the comparison below, can be looked at again. The players would not change.

## The shape

A new folder in core, `packages/core/src/playback/`. No framework, no audio, no dependency.

```ts
/** What is played. `A` is how a player names an annotation. */
interface Play<A> {
  readonly origin: number; // where Stop, and the play's own end, return the cursor
  readonly end: number | undefined; // undefined: no end
  readonly annotation: A | null; // a play OF this annotation
  readonly isSelection: boolean;
}

type PlayState<A> = {
  readonly request: number;
  // stopped, paused: where it rests. starting: where it starts.
  // playing: where it last started or was moved to.
  readonly cursor: number;
} & (
  | { readonly kind: 'stopped' }
  | {
      readonly kind: 'starting';
      readonly play: Play<A>;
      readonly shows: 'stopped' | 'playing' | 'paused'; // what `isPlaying` and `isPaused` read meanwhile
    }
  | { readonly kind: 'playing'; readonly play: Play<A> }
  | { readonly kind: 'paused'; readonly play: Play<A> }
);

function playTransition<A>(
  state: PlayState<A>,
  event: PlayEvent<A>
): readonly [PlayState<A>, readonly PlayEffect[]];
```

- **An event carries the facts it was sent with** (`event.now`): the position, whether the player is ready to start at once, `canPlay`, whether a take runs, the selection, continuous play, and a lookup of an annotation's current start and end. The function reads nothing else, so it stays pure.
- **Effects are data:** `prepare`, `start`, `move`, `setEnd`, `pause`, `silence` (stop, and rest at a position), `place` (move a player that is already silent), `endTakes`, and `tell`.
- **`A`** is an annotation id in React, and the track with the id in `<daw-editor>`. The function only compares it and looks it up.

```ts
interface PlaybackPort<A> {
  now(): PlayFacts<A>;
  prepare(): Promise<void>; // see "What `prepare` promises"
  start(from: number, end: number | undefined): void;
  move(to: number, end: number | undefined): void;
  setEnd(end: number | undefined): void;
  pause(): void;
  silence(at: number): void;
  place(at: number): void;
  endTakes(): void;
  tell(news: PlayNews): void; // daw-play, onPlayRefused, the frame loop, …
}

function createPlayback<A>(port: PlaybackPort<A>, cursor?: number): Playback<A>;
```

**What `prepare` promises.** It resolves when a player that will still be there can start: at once for the engine in place, after its `init()`; else for the next engine or player assigned after the call. An engine that is being disposed never settles it. It stays pending while none is coming (an `<Activity>` hide), and rejects at once only when the last build failed. A build that fails while a play waits or runs is an event of its own ("The player failed").

`Playback` has `getSnapshot` and `subscribe` (core's `ValueSource`), `send(event)`, and `reached(position)`, which a player calls on each frame and on each `timeupdate`, and which sends `ended` only when the play's end is reached.

**How the object runs an event**

1. The function gives the next state. It is stored before any effect runs, so whoever is told reads the new state.
2. The audio effects run. While they do, events from the engine are the echo of our own call and are ignored. An event an app sends in that time (from its own listener on the engine) waits until the current one is finished.
3. If an audio effect throws, the object sends `failed` in place of the remaining effects, with the error, the facts of the event that failed (the engine has moved since), where a start or a move was to go, and whether anything was active before the event. The function answers it from every state: stopped, silent, the takes ended, the news told. An effect that throws while `failed` is handled is warned about and the rest go on, so a take is always saved and a `starting` is always closed.
4. `tell` runs last, then the subscribers. An app that calls `play()` from there is handled at once.

`endTakes` ends the takes that ran when the event was sent, so one the app starts from `tell` goes on. A subscriber or a `tell` that throws is warned about and does not stop the rest.

The one "ignore the echo" flag replaces five: `suppressEngineStopMirrorRef`, `isOwnEnginePlayRef`, `_inSeekTransition`, `_inConsumerStop` and `_inOwnEnginePlay`. It holds because the engine sends its events inside the call. The one stop the engine makes later, at a play's own end, comes in a microtask and is heard. A known limit, as today: an app's listener on the engine that itself calls `engine.play()` or `engine.pause()` inside our call is taken for the echo.

## The table

A cell that says "–" changes nothing and tells nobody. "Stops at x" means: state `stopped`, the player silent, the cursor at x, `stopped` told, and a running take ended and saved.

| Event                                                        | stopped                             | starting                                                             | playing                                                        | paused                                              | During a take                                                                     |
| ------------------------------------------------------------ | ----------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Play** (from, end)                                         | playing if ready, else starting     | the new request replaces the waiting one                             | starts again there; if not ready, silent and starting          | as stopped; may carry the paused play on            | from the cursor and at rest only, as a plain play; anything else –                |
| **Play an annotation**                                       | as Play, with its end               | as Play                                                              | as Play                                                        | as Play; never carries a paused one on              | –                                                                                 |
| **Prepared** (request)                                       | –                                   | playing, when the request is this one; else –                        | –                                                              | –                                                   | the same                                                                          |
| **Refused** (request, or the element's `playrejected`)       | –                                   | stops where it was to start, then `refused` told; an older request – | stops where it was, then `refused` told                        | –                                                   | stops where the take began, then `refused` told                                   |
| **Failed** (an audio effect threw)                           | stays at its cursor; `refused` told | stops where it was to start, then `refused` told                     | stops where it was, or where it was to go, then `refused` told | stops at its cursor, then `refused` told            | stops where the take began, then `refused` told                                   |
| **The player failed** (a build, the media element's `error`) | –                                   | stops where it was to start                                          | stops where it was                                             | –                                                   | stops where the take began. `onError` reports it, as today; `refused` is not told |
| **Pause**                                                    | –                                   | from `stopped`: stops where it was to start; else paused there       | paused at the position                                         | –                                                   | as Stop                                                                           |
| **Stop**                                                     | –                                   | stops at the origin                                                  | stops at the origin                                            | stops at the origin                                 | the same; with nothing playing, the take ends                                     |
| **Ended** (the play's end, or the audio's)                   | –                                   | –                                                                    | stops at the origin                                            | –                                                   | the same                                                                          |
| **Seek** (to)                                                | cursor there                        | starts there instead, with no end                                    | goes on from there, with no end                                | stays paused; Stop returns there                    | –                                                                                 |
| **New selection** (start, end)                               | cursor at its start                 | starts there instead, to its end                                     | goes on from there, to its end                                 | stays paused at its start                           | –                                                                                 |
| **The engine was paused by the app**                         | –                                   | –                                                                    | paused at the position                                         | –                                                   | as Stop                                                                           |
| **The engine stopped itself, or the app stopped it**         | –                                   | –                                                                    | rests at the origin; the engine is moved, not stopped again    | the same                                            | the same                                                                          |
| **The engine was played by the app**                         | playing from there                  | the waiting play is replaced                                         | plays from there                                               | playing; may carry the paused play on               | a plain play                                                                      |
| **Annotations changed**                                      | –                                   | a rename is followed; the end is read at the start                   | the end moves; at or behind the position it stops              | a rename is followed                                | the same                                                                          |
| **Continuous play switched on**                              | –                                   | the annotation's end goes                                            | the annotation's end goes                                      | –; read again when it is carried on                 | the same                                                                          |
| **The engine is being replaced** (React)                     | –                                   | waits for the new one                                                | starting, `shows: 'playing'`, from the position                | stays paused                                        | the same                                                                          |
| **The player is gone**                                       | –                                   | stops at the origin                                                  | stops at the origin                                            | stops at the origin                                 | the same; while paused the take goes on                                           |
| **A new player for the same audio** (MediaElement)           | –                                   | waits for it                                                         | stops at the position                                          | stays paused                                        | no takes there                                                                    |
| **New audio** (MediaElement)                                 | cursor at 0                         | stops at 0                                                           | stops at 0                                                     | stops at 0                                          | no takes there                                                                    |
| **A take begins**                                            | –                                   | cannot happen: refused by `takeRefusal`                              | cannot happen                                                  | the paused play becomes a plain one from the cursor | –                                                                                 |
| **The last take ends**                                       | –                                   | stops at the origin                                                  | stops at the origin                                            | –                                                   | –                                                                                 |

Refused in every state, with a warning: a time that is not finite (an end may be `Infinity`). Refused before the first ready: Play and Play an annotation (`canPlay`).

**Three rules inside "Play"**

- **What it is.** Carrying a paused play of an annotation on is `resumesAnnotationPlay`; playing the selection is `isSelectionPlay`. The origin is the selection's start, or the start of the play carried on, or else where this play starts.
- **When it starts, not when it was asked for,** its annotation's end is read again, and dropped when continuous play is on (not for a play of the selection).
- **An end at or before the start** plays nothing: it stops at the origin, and tells nobody when nothing was playing, paused or waiting.
- **An annotation's click is never a resume,** also with continuous play on, where it is a play without an end.

**Play/Pause and Space** are not events. `togglePlay()` on the object chooses: during a take, Stop; while playing, Pause; else Play with `selectionOrCursorPlay`. What it does while a play waits is decision 1.

## Where the rulings are in the table

| Ruling (maintainer)                                                                                    | Where                                                                      |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| #1294: a take cannot be paused; pause, stop, an end and a failure end and save it                      | the column "During a take"; "stops" always ends the takes                  |
| #1294: the playhead cannot move during a take                                                          | Seek and New selection, last column                                        |
| #1294: a take starts at rest; not while a play waits                                                   | "A take begins"; `isPlaying` or `starting` is what the arrangement is told |
| #1294: after a take the cursor is where it began, also when playback fails; an overdub is a plain play | Play, Refused and Failed, last column: its origin is the cursor            |
| #1295: a play of an annotation ends at its end as it is now                                            | Annotations changed; "when it starts"                                      |
| #1295: the count-in runs only when Play starts                                                         | Seek and New selection are `move`, never `start`                           |
| #1264: a press of 3 px or less is a click                                                              | not here: the drag decides which event to send                             |
| #1080, #1082: only a play of an annotation ends at its end, and Pause then Play keeps it               | `play.annotation`; Play while paused                                       |
| #1271: continuous play switched on drops the end; switched off changes nothing                         | Continuous play switched on; there is no event for off                     |
| #1203: nothing plays and nothing is queued before the first ready                                      | Refused before the first ready                                             |
| #726: Stop works while paused; a seek while paused stays paused and moves where Stop returns           | Stop and Seek, column paused                                               |
| #726, #675: a pause outlives a new engine; a running play goes on in the new one                       | The engine is being replaced                                               |
| #851: a play that ends by itself returns to where it began                                             | Ended                                                                      |
| #1086: a pause while stopped does not move the cursor                                                  | Pause, column stopped                                                      |
| #827, #870: a refused play ends cleanly                                                                | Refused                                                                    |
| After a failed build nothing starts later by itself                                                    | `prepare` rejects, so it is Refused; no request is left                    |
| #1297: an app that drives the engine itself is followed                                                | the three "by the app" rows                                                |
| #1298: new audio clears the selection                                                                  | New audio; the provider clears the selection, which it owns                |
| #1084: while paused, the playing mark follows the cursor                                               | not here: the mark is derived from the cursor and the state                |

## Where the players differ today, and what all get

"Today" was read unless marked "run".

| Case                                                                             | Today                                                                                                                                    | After, and why                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `play(3)` while the audio context starts                                         | `<daw-editor>` shows the cursor at 3, React shows 0 (run)                                                                                | 3. The cursor has one owner                                                                                                                                                                                      |
| `pause()` while nothing plays                                                    | `<daw-editor>` sends `daw-pause` (run); React says nothing                                                                               | nothing is sent: a media element sends no `pause` then                                                                                                                                                           |
| React's `currentTime` after `play(8)` from a cursor at 2                         | the docs list a seek, a pause, a stop and a selection as what changes it, and not a play                                                 | 8 while it plays: where this play last started or was moved to. `<daw-editor>`'s goes on following the playback                                                                                                  |
| `stop()` while stopped                                                           | `<daw-editor>` sends `daw-stop`; React says nothing                                                                                      | nothing is sent, for the same reason                                                                                                                                                                             |
| A Stop, a Pause, a seek or a selection whose engine throws, with no take running | the error goes to the caller, and after a Stop or a Pause React still says it plays; during a take it is reported and playback has ended | always as during a take: stopped, and reported through `onPlayRefused` or `daw-error`                                                                                                                            |
| A new Play during a play, when the audio context must wait                       | `<daw-editor>` plays the old one on until the new one starts; React silences it at once                                                  | silenced at once: what was asked for is what is heard                                                                                                                                                            |
| Play when everything is ready                                                    | `<daw-editor>` starts after an await; React at once after its first play, also with an audio context that was suspended since            | at once, when `init()` has finished for this engine and its context runs; else it waits for `init()`. `daw-play` is then sent inside `play()`                                                                    |
| Pause while a paused play of an annotation is being resumed                      | the next Play is plain, in all three                                                                                                     | the next Play still ends with the annotation, as #1080 says of a pause                                                                                                                                           |
| `seekTo()` before there is an engine                                             | `<daw-editor>` ignores it with a warning; React moves the cursor                                                                         | the cursor moves, as `currentTime` on a media element without data, and as `setSelection()` on `<daw-editor>` does                                                                                               |
| A time that is not finite                                                        | `<daw-editor>` warns; React is silent                                                                                                    | both warn. `MediaElementProvider` still takes an infinite `seekTo` as the end of the audio, which it clamps before it sends it                                                                                   |
| Play after a later engine or media player could not be built                     | React does nothing                                                                                                                       | `onPlayRefused` is called. It does not build again: that needs another `createAdapter` or audio. After a first build of `WebAudioProvider` that failed, `canPlay` is still false and Play does nothing, as today |
| `play(3, 3)`, an end at the start, while stopped                                 | read: `<daw-editor>` sends `daw-play` and `daw-stop`                                                                                     | the cursor goes to 3 and nothing is sent                                                                                                                                                                         |
| Continuous play switched on and off while a play waits                           | read only when it starts                                                                                                                 | the end goes when it is switched on, as during playback                                                                                                                                                          |
| A play waits, and another is asked for                                           | two waits, one after the other                                                                                                           | `daw-starting` is sent once, for the first                                                                                                                                                                       |
| Play before the first ready                                                      | `MediaElementProvider` waits; the others do nothing                                                                                      | unchanged. Its `canPlay` is always true, and the wait is `starting`                                                                                                                                              |
| A second argument to `play`                                                      | React: a length. `<daw-editor>`: an end                                                                                                  | unchanged; each player converts before it sends                                                                                                                                                                  |

Each changed row gets a line in the upgrade guide (`website/docs/react/upgrading.md`, or "Upgrading" in `packages/dawcore/README.md`) and in the changeset.

## Decisions for the maintainer

The design is written with the recommended answer to each.

**1. What the buttons do while a play waits.** Today, in both editors, Play/Pause still says Play, and Stop is unavailable (run), so nothing on screen can cancel the wait.

- a. Play/Pause says Pause and cancels; Stop is available. A media element is also "not paused" from the moment `play()` is called. **(recommended)**
- b. As today.

**2. The public name for "a play waits".**

- React: `useIsPlaying()` gets `isStarting: boolean`. A play from rest or from a pause keeps `isPlaying` false until there is sound. One that replaces a running play keeps it true, so the button does not flicker.
- `<daw-editor>`: a read-only `isStarting`, and an event `daw-starting`. Each `daw-starting` is followed by exactly one of `daw-play`, `daw-pause` or `daw-stop`, so a page's own Record button can follow it. For that, a refused play that had been waiting now sends `daw-stop` before its `daw-error`, also when nothing had played.
- An engine rebuild during playback is the same case: `isPlaying` stays true, as today, and `isStarting` is true with it.

**3. Remove `setCurrentTime` from `useEditorControls()`.** It moves the cursor and not the engine: after `play(2)`, a pause, `setCurrentTime(8)` and Stop, the cursor jumps to 2, while after `seekTo(8)` it stays at 8 (run). Nothing in the packages, the website or the examples calls it. `seekTo` replaces it. It is in the stable release, so this is a removal with an upgrade entry. The other choice is to keep the name as a second one for `seekTo`.

## What goes, what stays

**Goes**

- Every second store of the cursor: `<daw-editor>`'s `_currentTime` and `_cursorBeforeDrag`, and the `currentTime` state of both providers. A drag keeps only its preview: a cancel drops it, a release sends the move, and Play or Stop during the drag sends the move first. `currentTimeRef` and `visualTimeRef` stay as caches written from the state and from each frame.
- `WebAudioProvider`: `playStartPositionRef`, `playbackEndTimeRef`, `isSelectionPlayRef`, `playRequestIdRef`, `startingPlayRef`, `pendingResumeRef`, `suppressEngineStopMirrorRef`, `isOwnEnginePlayRef`, and the functions that only wrote them (`restAtPosition`, `endRefusedPlay`, `replaceBoundedPlay`, `redirectWaitingPlay`, `movePlay`, the three engine mirrors).
- `MediaElementProvider`: `playStartPositionRef`, `playbackEndTimeRef`, `isSelectionPlayRef`, `pendingPlayRef`, `restAt`.
- Shared by both: `usePlaybackPhase`, and in `useAnnotationState` `playEndsWithAnnotationRef` and `annotationPlayPausedRef`.
- `<daw-editor>`: `_isPlaying`, `_paused`, `_activePlayEndTime`, `_annotationPlay`, `_annotationPlayPaused`, `_stopReturnPosition`, `_playRequest`, `_startingPlay`, `_playWaiting`, `_inOwnEnginePlay`, `_inSeekTransition`, `_inConsumerStop`.
- The internal `playWaiting` of `TransportStateController`: it reads `isStarting` and `daw-starting`.

**Stays**

- `engineBuildInFlightRef` and `playoutInFlightRef`, inside each player's `prepare`: whether an engine or player is on its way is a fact about it, not about playback.
- `audioInitializedRef`, as a fact the port keeps for each engine: `init()` has finished for it. A running audio context does not say so: `TonePlayout.play()` throws until its own `init()` has run, and the native adapter's `init()` also waits for Safari's output. `<daw-editor>` gets the same fact, cleared with its engine.
- `<daw-editor>`'s error for a play with no adapter at all. The element reports it before it sends anything to the object.
- `playbackStartTimeRef` and `audioStartPositionRef` of `useEngineRefs()`. They are public and documented; they are written when a play starts or moves, one the app started on the engine included.
- `isPlaying`, `isPaused`, `canPlay`, `onPlayRefused` and every existing `daw-*` event name.
- `EditorEngine` and both adapters are not changed.

## How each player is connected

| Part of the port | `WebAudioProvider`                                                       | `MediaElementProvider`                                        | `<daw-editor>`                          |
| ---------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------- | --------------------------------------- |
| ready at once    | `init()` has finished for this engine, and its audio context runs        | a player is there                                             | as `WebAudioProvider`                   |
| `prepare`        | the assigned engine's `init()`; the next one's when it is being replaced | the player, or the next one assigned                          | `_ensureEngine()`, then `engine.init()` |
| `start`          | `engine.play(from, end)`                                                 | `playout.play(undefined, from)`                               | `engine.play(from, end)`                |
| `move`           | `engine.seek(to)`, `engine.setPlayEnd(end)`                              | `playout.play(undefined, to)`, which schedules the fades      | as `WebAudioProvider`                   |
| `setEnd`         | `engine.setPlayEnd(end)`                                                 | nothing: `reached()` watches the end                          | as `WebAudioProvider`                   |
| `silence`        | `engine.stop()`, `engine.seek(at)`                                       | `playout.pause()`, `playout.seekTo(at)`                       | as `WebAudioProvider`                   |
| refused later    | –                                                                        | `playrejected` sends Refused, `error` sends The player failed | –                                       |

- **A `prepare` that never answers** (an audio context waiting for a user gesture) leaves the state `starting`, and Stop or a new Play ends it. #783, where `MediaElementProvider` says "playing" with a suspended audio context, stays its own issue: its `prepare` could wait for the context, but that needs a check in a real browser first.
- **Without an engine** `place` and `silence` do nothing. A new engine is moved to the cursor when it is assigned, as today.
- **React** makes the object once per mount, reads it with `useSyncExternalStore`, and never clears it in an effect cleanup (skill `react-patterns`, "A store owned by a hook"). An unmount or an `<Activity>` hide sends "The engine is being replaced", which is what keeps playback through a StrictMode remount today.
- **A swapped arrangement** on `<daw-editor>` stops playback, as today, and the object is kept.
- **`attachPlayback`** tells the arrangement "plays" for `playing` and for `starting`.

## How to check that nothing else changed

1. **The table, cell by cell,** in core: one test per cell, "–" included. A cell without a test fails a completeness check over all states and events.
2. **Random sequences on the function,** in core: seeded, no new dependency. The prototype beside this document does it (`2026-12-23-play-state-prototype/`): 873,466 events, 16,365 of them with a player that throws, no failure. It checks that:
   - the audio plays exactly while the state is `playing`;
   - the player is at the cursor whenever it is stopped;
   - every `starting` ends in exactly one of playing, paused or stopped;
   - a late answer changes nothing;
   - no play is past its end, and no take is paused;
   - a player that throws leaves nothing playing and no take running;
   - after a take the cursor is where it began;
   - a wait that replaces a running play keeps `isPlaying` true.

   Each of the last three was broken on purpose and caught. It cannot see what "ready" means for a real adapter: that needs a test in browser and one in dawcore, with an adapter that throws on `play()` before its `init()`, as Tone's does.

   It found two wrong rows while this was written: new audio while stopped did not move the player, and a play with its end at its start counted as playing.

3. **The three players against each other.** The same seeded sequences through the public calls of each player, on fake adapters. After each step the kind, the cursor, `isPlaying`, `isPaused`, the end given to the audio, the events and callbacks sent and whether a take ended must be the function's. The sequences include the engine driven by the app, takes and overdubs, edits of the annotations, continuous play, the loop, a replaced engine and an adapter that throws. It lives in browser's tests for the two providers and in dawcore's for `<daw-editor>`, over one generator in `scripts/testing/play-sequences.mjs`, which tests import by its path. `MediaElementProvider` runs without takes, loops and engine events.
4. **Before against after.** Before a player is changed, the sequences are recorded from `dev`. After, every difference must be a row of "Where the players differ". Any other one is a bug, or a new row that goes to the maintainer.
5. **The tests there are.** The playback tests of both packages stay. One is changed only for a row of that table. Tests that read a removed private field are rewritten to read public state.
6. The full Playwright suite, and Safari and Firefox by hand for the first play and for Stop while it waits.

## Building it

One pull request. Moving one player at a time would publish an `@next` in which the players disagree in new ways. The commits go: the function and the object with their tests in core; the recorded sequences; `<daw-editor>`; `WebAudioProvider`; `MediaElementProvider`; the buttons and `isStarting`; the docs.

It is a major for browser, because of decision 3 and the changed behaviours, a patch for `@dawcore/components` (0.x), and a minor for core. Browser's and dawcore's hand-written floors on core rise with it.

Left to the builder: file names inside `playback/`, the names of effects and events, whether the facts are one object or getters, and how the sequence generator is shared between the test suites.
