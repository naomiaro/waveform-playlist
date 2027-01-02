# Transport Package (`@dawcore/transport`)

**Purpose:** Native Web Audio transport — replaces Tone.js Transport/scheduling with zero dependencies. Tone.js remains available only for effects (optional, consumer-side).

**Architecture:** Layered: core (clock/scheduler/timer) → timeline (samples/ticks/tempo) → audio (track nodes/clip player/metronome) → transport (orchestrator) → adapter (PlayoutAdapter bridge).

**Build:** Uses tsup — `pnpm typecheck && tsup`. Outputs ESM + CJS + DTS.

**Testing:** vitest unit tests in `src/__tests__/`. Run with `cd packages/transport && npx vitest run`.

**One runtime dependency: `@waveform-playlist/core`** (regular `workspace:*` dep, for the shared pan stage; published as an exact pin, so every core release republishes transport, which changesets computes). `@waveform-playlist/engine` stays a devDependency (`import type` only). No peer deps.

## Core Layer

### Clock

**Elapsed time is counted in integer context frames:** `position = seekPosition + elapsedFrames`, where `elapsedFrames` is ONE integer accumulator (frames of earlier runs since the last seek + `contextFrame − contextFrameAtAnchor` while running) and `contextFrame` is `currentTime × sampleRate` snapped onto the 128-frame render-quantum lattice. `RENDER_QUANTUM_FRAMES` is the spec default — a context with a non-default `renderSizeHint`, or a mocked one, lands off the lattice and keeps its own integer frame via the snap tolerance instead of being moved up to 64 frames; every Transport unit test with `currentTime = 0.5` runs that branch.

- **The seek position is held in both units** — `_seekFrames` and `_seekSeconds` (the EXACT `seekTo(seconds)` target) — so a seek round-trips bit-exactly through `getTime()` (`(t × 44100) / 44100 !== t` for roughly one millisecond position in seven at 44.1 kHz, none at 48 kHz; callers compare seconds with `>=`/`===`), and the seconds and frame views add the same integer, so they cannot drift apart across pause/resume cycles (tested over 1000 cycles).
- **`getFrame()` and `Clock.secondsToFrame()` are the two places that round at the frame boundary;** everything below them stays fractional (`getFrameExact()`; `seekToFrame()` rounds its INPUT at the API boundary).
- **`ContextFrame` is a distinct brand from `Sample`** (SampleTimeline's option rate): with `{ sampleRate: 44100 }` on a 48 kHz context the two differ by ~8.8%, and the brand makes mixing them a type error. `Transport.getCurrentSample()` is the sanctioned exit to the timeline rate (round once via SampleTimeline); `getCurrentFrame()` mirrors `getCurrentTime()` (same loop-wrap clamp and count-in hold) in CONTEXT-rate frames.
- **The Transport validates `audioContext.sampleRate` FIRST and separately from `options.sampleRate`:** a `{ currentTime }`-only mock would make every position NaN, and the option cannot stand in for the context's rate. Seeks reject non-finite input, and `Transport.play()/seek()` do so before any mutation (a NaN seek must not leave a "playing" transport with no timer).
- **Reads are NOT pure:** a read that sees a backward context reading absorbs it (below) — but idempotently, so the outcome does not depend on which reader (timer tick, UI rAF) saw it first; safe to call from any frame at any frequency.

**What anchors / re-bases the position (document any new one here; the header comment of `src/core/clock.ts` carries the same list — keep the two in step):**

| Event                                                                                                                                                                                                                           | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start(ahead = 0)`                                                                                                                                                                                                              | anchors the current position to the current context frame, or to the first one `ahead` seconds later: the position holds until it. `stop()` before it leaves the position, `seekTo()` ends the wait, a second `start()` does nothing; negative or not finite throws                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `seekTo()` / `seekToFrame()` while running                                                                                                                                                                                      | set the position, re-anchor to the current context frame                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `stop()`                                                                                                                                                                                                                        | folds elapsed frames into the position, detaches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `reset()`                                                                                                                                                                                                                       | position 0, detached (the last context reading is kept — the context clock did not change)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| context reading goes BACKWARDS while running (defensive: the spec makes `currentTime` monotonic and what Chromium is described as doing on device changes is STALLING it, but a re-base would otherwise jump the position back) | the anchor moves with it so the position HOLDS; `rebaseCount++`, `lastRebaseFrames`. The Transport keeps its own cursor (`_rebasesHandled`, re-synced in `play()`/`seek()`/count-in start, where sources are re-created anyway — otherwise a pre-stop re-base replays as a false event on the next play) and on the next tick whose count differs: outside a count-in it silences + re-creates every scheduled source from the held position CLAMPED to loopStart (right after a wrap the clock sits behind loopStart; the old anchor's `toAudioTime()` gave sources ABSOLUTE context times that now fire late); during a count-in it drops the armed clicks (a regenerate would double-fire — CountInPlayer counts beats) and lets the clock-driven transition land. Then `discontinuity { seconds, shiftSeconds }` (`seconds` = what `getCurrentTime()` reports), or, with no subscriber, ONE `console.warn` per transport — the only path that produces an audible artifact must stay visible. `Transport.rebaseCount` exposes the counter |
| context reading STALLS (suspend, device change)                                                                                                                                                                                 | position freezes — no audio renders, no transport time elapses; nothing to re-anchor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| context reading jumps FORWARD                                                                                                                                                                                                   | taken at face value: the context rendered that audio                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

`toAudioTime()` is **anchor-based in both states** (`(anchorFrame + (positionFrames − positionAtAnchorFrames)) / rate`): running, the anchor is the captured frame — it never re-reads `currentTime`, so sub-quantum noise in a reading cannot shift scheduled `source.start(when)` times; stopped, the anchor is the same SNAPPED "now" `start()` is about to capture, so a `when` computed just before and just after a `start()` with nothing ahead are bit-identical (tested at a non-zero seek). Do not go back to a seconds-offset clock (`clockTimeAtStart + (currentTime − audioTimeAtStart)`): every read of one re-derives from a raw float reading.

### A Play Starts a Little Ahead

`play()`, a `seek()` while playing, a count-in and a play whose count-in ended late all anchor the clock `startLead(audioContext)` seconds after now (`core/start-lead.ts`): `baseLatency` and 10 ms, or 25 ms for a context that reports none (Firefox: 0). Every source, click, loop wrap and end is placed through `toAudioTime()`, so they count from that one frame, and `getTime()` holds the position until it: there is no second value to keep in step, and nothing reported runs ahead of the sound. A take needs nothing either: its skip (`takeSkip`) waits for the position to move.

**Why:** a source told to start "now" is late by what the audio thread renders before the call reaches it, and stays that late until it ends. Chromium and WebKit render one buffer (`baseLatency`) at once, so the tracks begun after that are 128 or 256 samples behind the ones before. In Firefox the starts reach the audio thread when the task has ended, so all tracks are late together, and ahead of them is the position.

**Measured with a throwaway script** (headless, one Mac, 48000 Hz, 8 to 31 tracks; plays and seeks whose sound was not where it was told to be, of all):

| Lead                          | none     | `baseLatency` | `baseLatency` + 5 ms | `baseLatency` + 10 ms |
| ----------------------------- | -------- | ------------- | -------------------- | --------------------- |
| Chromium, CPU 6 times slower  | 16 of 60 | 8 of 60       | 0 of 60              | 0 of 60               |
| Chromium, CPU 20 times slower | 37 of 40 |               | 13 of 40             | 0 of 40               |
| WebKit, main thread busy      | 9 of 80  | 0 of 80       | 0 of 80              | 0 of 40               |

| Firefox lead                           | none      | 15 ms    | 20 ms    | 25 ms    |
| -------------------------------------- | --------- | -------- | -------- | -------- |
| quiet                                  | 23 of 120 | 0 of 120 | 0 of 120 | 0 of 120 |
| main thread busy, tasks of up to 20 ms | 38 of 120 | 6 of 120 | 3 of 120 | 0 of 120 |
| tasks of up to 50 ms, on a busy Mac    | 15 of 40  | 7 of 40  | 9 of 40  | 5 of 40  |

Firefox needs 1024 samples now and then, 21.3 ms: four of the late plays at 20 ms were late by 64 samples. No lead covers a task that goes on for long after `play()`: in the last row the sound was up to 50 ms late at a lead of 25 ms, every track by the same. The audio clock could tell it, in Firefox only: read in the task after the play, it was past the planned start by as much as the sound was late (5 of 120 plays). Nothing uses that.

**An edit during a play needs the same in Firefox,** so core's `clipHandoverTime` counts 15 ms for a latency that is not reported too (maintainer, 2027-01-02; core's `UNREPORTED_BASE_LATENCY_SECONDS`, which `startLead` reads as well): 35 ms ahead, and a second edit takes the time over while 25 ms of it are left. Measured with the script, 8 tracks, a busy main thread (tasks of up to 20 ms); edits after which a track was late, mostly by 64 samples:

| Firefox: lead, and taken over while left | one edit, native | Tone.js  | two edits 9 ms apart, native | Tone.js   |
| ---------------------------------------- | ---------------- | -------- | ---------------------------- | --------- |
| 20 ms, 10 ms                             | 5 of 100         | 0 of 100 | 27 of 100                    | 21 of 100 |
| 25 ms, 10 ms                             | 1 of 100         | 1 of 100 | 19 of 100                    | 16 of 100 |
| 25 ms, 20 ms                             | 0 of 200         | 5 of 200 | 16 of 200                    | 10 of 200 |
| 30 ms, 20 ms                             | 1 of 200         | 3 of 200 | 17 of 200                    | 19 of 200 |
| 35 ms, 25 ms                             | 0 of 300         | 0 of 300 | 0 of 300                     | 0 of 300  |

**A change during a play that concerns every track** starts nothing "now" either, and leaves no gap in a track without effects:

- `setTracks()` hands all tracks over at one `clipHandoverTime`, as an edit does one (`ClipPlayer.replaceTracks`): what sounds plays into the old nodes up to there, and each of those goes when its last source has ended. A track that has or had effects is silenced at once, as in `removeTrack()`, and with it what was due at the handover of a call just before: with a call every 16 ms, and the app connecting its effects again each time, it was silent for the whole second of the run, in all three browsers. Neither an Undo nor an app's `arrangement.setTracks()` comes here while a track stays: the engine adds, updates and removes single tracks (`packages/engine/CLAUDE.md`, "`AdapterSync._sendDifferences`…").
- **A loop or an end that changes while a wrap is scheduled and not heard** takes the wrap back (`_undoWraps()`): the clock goes back to the pass that is heard, its sources and clicks play on, those of the passes after it are dropped, and the scheduler goes on from the old loop's end (`resumeAt`). Nothing that sounds is started again. A play that ends before the loop does is still being scheduled then: only what is scheduled to the loop's new end or past it moves the cursor there. An `_undoWraps()` needs the clock moved before the players are told: they work out the end of a play from it.
- **With the wrap, or the new loop end, nearer than a handover** all begin again together, `startLead()` ahead, as a seek does: a source whose stop is taken back that late could have stopped already, and one that an edit has just put in for the next pass alone would be missing in this one.

Only a tempo change on a transport used on its own (the engine refuses one during a play) and a context clock that went back still start "now" (`_rescheduleFromHere()`): a wait at each step of a tempo slider would be heard more.

Measured with the same script (24 tracks; runs in which tracks were apart, and runs with silent samples; "loop or end": its end later or sooner, its start, the loop off, an end set or taken away, about 0.15 s before a wrap; WebKit and Firefox with a busy main thread):

|                              | apart, before | now     | silence, before             | now     |
| ---------------------------- | ------------- | ------- | --------------------------- | ------- |
| Chromium (CPU 6x), setTracks | 4 of 14       | 0 of 14 | 14 of 14, up to 512 samples | 0 of 14 |
| Chromium, loop or end        | 35 of 79      | 0 of 79 | 79 of 79, up to 260         | 0 of 79 |
| WebKit, setTracks            | 0 of 13       | 0 of 13 | 7 of 13, up to 128          | 0 of 13 |
| WebKit, loop or end          | 6 of 73       | 0 of 73 | 35 of 73, up to 128         | 0 of 73 |
| Firefox, setTracks           | 0 of 12       | 0 of 12 | 4 of 12, up to 9            | 0 of 12 |
| Firefox, loop or end         | 22 of 70      | 0 of 69 | 17 of 70, up to 12          | 0 of 69 |

**The first click of a count-in** is scheduled in `play()` itself, since the first tick comes 25 ms later and more; its `countIn` event still waits for that tick (`_beatsBegun`), because a listener that plays again must not do so inside of `play()`.

**Tests:** `start-lead.test.ts` has the lead. The older files mock `startLead` to 0, so that their times count from the play.

### Scheduler

Sliding window event generation. `advance(currentTime)` expands the window to `currentTime + lookahead` and generates/consumes events only for the new portion (`rightEdge` tracking prevents re-generation).

**Loop handling:** When the window crosses `loopEnd`, generates up to the boundary, moves the clock (`onLoop`), calls `onPositionJump(loopStart)` on all listeners, then continues from `loopStart` to fill remaining lookahead. All in one tick — seamless audio. The clock moves BEFORE the jump: a listener that times anything with the old clock acts up to the lookahead early (#1326). A loop shorter than the lookahead wraps several times in one `advance()`; each wrap counts from where the one before put the clock.

**Listener contract:** `SchedulerListener<T>` has four methods: `generate()`, `consume()`, `onPositionJump()`, `silence()`. Both `ClipPlayer` and `MetronomePlayer` implement this.

**Tick-based internals:** Loop boundaries (`_loopStart`, `_loopEnd`) and the scheduling cursor (`_rightEdge`) are integer ticks. `advance()` converts Clock seconds → ticks via TempoMap at entry, then uses integer comparisons for loop wrap logic. This eliminates float precision drift at loop boundaries. All time windows use half-open intervals: `[fromTick, toTick)`.

**Clock seek offset at loop wrap:** The `onLoop` callback moves the clock to `loopStart - (loopEnd - clockTime)`, not just `loopStart`, with `Clock.shift()`: a `seekTo()` anchors to a fresh `currentTime`, which can have moved on since the tick read it, and the pass then starts 128 to 256 samples late (measured in Chromium). Since advance runs ahead by the lookahead (~200ms), post-wrap events need `toAudioTime()` to map them to the boundary's audio time, not to "now". The wraps not heard yet are kept in `Transport._wraps`, and every position (`getCurrentTime()`, `getCurrentFrame()`, the `tick` event, where `pause()` leaves the clock) reads the clock through them, so it is the position that is heard: the end of the pass until the wrap sounds, then the loop's start. Never read `_clock.getTime()` as the position while rolling. `advance()` wraps only a cursor before `loopEnd` (or one a tempo change moved past it, `_wrapDue`): playback at or past the end goes on without looping, as the engine's rule is.

**Changes while playing:** `_scheduleFromPosition()` is the one way playback is (re)scheduled (play, seek, the end of a count-in, a resync, a tempo change that what is scheduled does not fit, a loop change too near to a wrap): it resets the cursor, starts the clips under the position and runs one `advance()` at once, because a clip that starts at the position would otherwise wait for the first timer tick, 25 ms. `setTracks` exchanges all tracks at one time (`ClipPlayer.replaceTracks`), `updateTrack` only the clips that are heard differently, and `addTrack` starts only those of its track (`ClipPlayer.replaceTrack`). Each advances the scheduler before the clip player has the tracks, or their clips would start twice.

**The end of a play (`setPlayEnd`, `_setEndTime`):** the scheduler generates nothing at or past the end, and the clip player cuts what it starts there with `source.stop(at)`: a source is always started for the whole rest of its clip, so a later end moves its `stop()` and nothing has to start again. For a nearer end the clips and clicks already scheduled at or past it are dropped (`dropFrom`) and the scheduler's cursor goes back to it (`rewindTo`), so that a later end finds them again; for any end one `advance()` runs at once, because the old end may be nearer than the next timer tick. With a wrap scheduled and not heard yet, two passes are scheduled, and an end in the one that is heard takes the wrap back first (`_undoWraps()`). `ended` comes from `_endPlay()` alone (the timer tick at the end, an end set at or behind the position, or any `setPlayEnd()` after the old end has passed and before the timer noticed: its sources have stopped). `ClipPlayer.setTempoMap` gives a scheduled clip placed by its seconds its tick on the new map: `dropFrom` compares it with an end on that map.

**Loop APIs:** `setLoop(enabled, startTick, endTick)` is the primary tick-based API. `setLoopSeconds()` and `setLoopSamples()` are convenience methods that convert at the boundary. `NativePlayoutAdapter.setLoop()` calls `setLoopSeconds()` since the engine speaks seconds.

**Invalid loop points THROW:** `assertValidLoopRange()` (`core/loop-range.ts`) is shared by `Scheduler.setLoop/setLoopSeconds` and `Transport.setLoop/setLoopSeconds/setLoopSamples` — when `enabled`, a non-finite, empty or inverted range throws (same policy as `TempoMap._validateBpm`) and the previous loop stays in force; `enabled: false` is never validated. Transport validates before it calls the scheduler or the clip player, so the error names the Transport method.

**Sub-tick ranges and integer ticks:** `setLoopSeconds`/`setLoopSamples` (Transport AND Scheduler) also throw (`assertLoopRangeSpansATick`, in the caller's unit) when a non-empty seconds/sample range rounds to a single tick — before any state is touched; the tick path requires INTEGER ticks (a fractional pair like 960.6/961.4 would round into an empty loop one layer down).

**`NativePlayoutAdapter.setLoop` normalizes the engine path:** `EditorEngine` starts with `loopStart = loopEnd = 0` and forwards `setLoopEnabled(true)` before a region exists, and its `play()` already treats an un-loopable region as disabled — so the adapter sends `enabled && !degenerate` (finite `start >= end` → disabled) rather than throwing into a UI toggle. It decides degeneracy in ticks (the sub-tick rule above) and warns for every degenerate ENABLED region (inverted, empty, sub-tick) except the engine's initial `(0, 0)` — the UI would otherwise show a loop that never loops with no trace. Non-finite values still propagate.

**Listener errors surface, never swallowed:** `Scheduler` takes `onError?(SchedulerListenerError)` — a discriminated union on `phase` carrying the context of each: `generate` (`fromTick`/`toTick` of the window), `consume` (`event`), `positionJump` (`tick`). A `generate()` throw skips that listener for the window, a `consume()` throw skips that one event, an `onPositionJump()` throw skips that listener's jump (the loop wrap still completes — cursor reset and clock seek must not be aborted), the rest proceed. `CountInPlayer.consume` does not catch internally (its `_onBeat` runs in `finally`), so count-in click failures reach the same path. Transport wires both schedulers to `_emitError`, which **delivers on a microtask and decides THEN**: `error` subscribers present → `_emit('error')` (so a handler calling `stop()`/`setTracks()`/`off()` cannot re-enter the listener iteration still running); none (unsubscribed or disposed meanwhile) → `console.warn` via `ListenerErrorLog`, **once per listener and failure kind** (phase + error name/message, capped at 16 kinds per listener — a listener failing every window would log ~40 lines/s, but a NEW failure from the same listener is still reported). Standalone `Scheduler` without `onError` warns the same way. Nothing is retried — the host decides.

### Timer

Drives the scheduler from a **Web Worker `setTimeout` loop** (default 25 ms, `DEFAULT_TIMER_INTERVAL_MS`), never `requestAnimationFrame`. Browsers stop rAF and throttle main-thread timers in a hidden tab, but Worker timers and message delivery keep their cadence, so the 200 ms lookahead never runs dry in the background. rAF belongs to UI position updates only (consumers).

- **One Blob-URL Worker lives for the Timer's lifetime:** created lazily on first `start()` with core's `startSourceWorker` (which revokes the URL at the first tick, an error or `dispose()`), `start`/`stop` are messages, `dispose()` terminates it — `Transport.dispose()` calls it. `start()` after `dispose()` is a warned no-op (no leaked Worker from a late `play()` on a disposed transport).
- **Fallback: a main-thread `setTimeout` loop** when there is no `Worker`/`Blob`/`URL.createObjectURL` (Node, SSR — silent), or when the Worker constructor throws or the Worker fires `error`/`messageerror` later (CSP without `worker-src blob:` surfaces either way; a dead Worker must not leave the transport silent) — warned ONCE PER PAGE (module-level `workerRefusedOnThisPage`; `_resetTimerWorkerVerdictForTests()` for tests). It is correct while the tab is visible or audible, but a hidden silent tab may throttle it to ~1 Hz. The fallback reschedules only when the tick left nothing scheduled (`_timeoutId === null`) — a tick that calls `stop()`+`start()` (loop-on-end) would otherwise double the chain every restart.
- **Watchdog:** a Worker that never delivers its first tick within 4 intervals of `start` (killed without an `error` event) is abandoned for the fallback; the first tick clears it.
- **Tick faults:** anything the transport tick itself throws (not listener failures — the scheduler catches those) is warned once with its stack and the transport STOPS (`_onTickFailure`), so the engine sees `stop` instead of a "playing" transport rendering silence 40×/s.
- `Transport.play()`/`seek()` after `dispose()` are warned no-ops (`_disposed`).
- `TransportOptions.timerIntervalMs` (default `DEFAULT_TIMER_INTERVAL_MS`, exported) must be shorter than the lookahead.
- `NativePlayoutAdapter.init()`'s Safari warmup poll is `setTimeout`-based for the same reason, and REJECTS if the context closes mid-poll (same outcome as closed-at-entry).
- **The `tick` event is for anything else that must keep polling the playhead while the tab is hidden** (e.g. dawcore-wam's transport bridge): emitted once per scheduler tick (after `scheduler.advance`, with `{ seconds }`; not during a count-in, not on the tick that ends a bounded play).

**`loop` means the loop RANGE changed (`setLoop`/`setLoopSamples`), never a wrap** — the scheduler's `onLoop` callback shifts the clock silently and emits nothing. Detect a wrap as the `tick` event's `seconds` reading lower than on the previous tick (it is `getCurrentTime()`, so it goes back when the wrap is heard, not when it is scheduled). Before subscribing to any event by name, check the real `_emit('<name>'` sites — a hand-rolled mock will `emit('loop')` for a wrap the real Transport never announces.

## Branded Types

`Tick` and `Sample` are branded `number` types in `types.ts` — zero runtime cost, compile-time only. Conversion functions are the canonical producers: `Transport.timeToTick()` → `Tick`, `secondsToSamples()` → `Sample` (core's `TempoMap` counts in plain numbers). Internal fields stay `number`; casts (`as Tick`) only at API boundaries and in tests for literals. MeterMap public methods accept/return `Tick`. Internal arithmetic stays `number` with `as Tick` at return points.

## Whose Tempos: Its Own, or the Engine's

A transport without an engine has its own tempos and time signatures. While an engine plays it, the engine's arrangement owns them (maintainer, 2026-12-26): `NativePlayoutAdapter.setMusicalTime(time)` replaces both maps, and `setTempo`, `removeTempo`, `clearTempos`, `setMeter`, `removeMeter` and `clearMeters` throw an error that names `arrangement.setMusicalTime()` (`_assertOwnTime`, the first line of each; `_isOwnTime = true` once the map has changed: a new method that edits a map needs both). `setMusicalTime(null)`, the engine has let go, makes it the page's again, with what it last played. `musical-time.test.ts`, and with a real engine `musical-time-owner.test.ts`.

**`_playForEngine(time | null)`** is protected, and only `adapter.ts`'s small `AdapterTransport` calls it, so a page cannot. It takes both lists in beats and checks them with core's `musicalTimeProblem` before it changes anything. The tempos become `TempoMap.fromTempos(ppqn, tempos)`, whose ticks are not rounded. The time signatures get whole ticks (`_meterMapOf`; the `MeterMap` is replaced in place, since the metronome holds it); when the ppqn cannot count them, the whole list is left out, and the metronome and the count-in are in 4/4, with a warning: the song plays on. It warns once when it replaces something the page had set (`_isOwnTime`: an option or a call), not what an engine left, and sends `tempochange` / `meterchange` only for a list that changed, in a microtask: the arrangement has the new lists only once the adapter's `setMusicalTime` has returned, and a listener may read or set them. Not a registration in a static block: that would be a side effect of the module and stop tree-shaking.

## Tempo Automation

`TempoInterpolation` type (core's; not re-exported): `'step'` (instant, default), `'linear'` (exact logarithmic integral, exponential inverse), `{ type: 'curve', slope }` (Möbius-Ease, slope 0-1 exclusive, exact closed-form integral AND inverse — see below). `Transport.setTempo(bpm, atTick, { interpolation })` / `TempoMap.withTempo(...)` third param is optional. First entry is always `'step'` (no previous to ramp from). `_derive`/`_segmentSeconds` account for interpolation type per segment when building the successor map.

**Curve math is closed-form in both directions:** the Möbius-Ease curve is `A + B·e^(c·x)`, so `1/bpm` has an analytic antiderivative; `_ticksToSecondsCurve`/`_secondsToTicksCurve` are O(1) and accurate to ~1e-15 relative regardless of segment length. Coefficients are carried as `c·A`/`c·B` (finite as slope → 0.5) and each direction picks between two algebraically equal forms per call to dodge cancellation (log1p form unless `1 + y ≤ 0.5`; inverse uses a product form for `e^(−c·x)` when it is small and `|B| < |A|/2`). The linear fast path is only `|slope − 0.5| < 1e-12` (exactly 0.5 is 0/0). **Don't "simplify" to a single form or widen the linear window** — the adversarial grid in `tempo-map.test.ts` ("curve integration accuracy") encodes the regimes that break: slopes within 1e-6 of 0.5 on long ramps (0.38 ms with a 1e-6 window), `|A/B| ≈ 1e-8` (plain form cancels), slope 1e-6 near the end of a 1024-bar ramp (naive 1 + z inverse off by tens of ticks). Validate any change with an independent Simpson reference, not round-trips alone.

**Multi-entry guard:** `Transport.setTempo(bpm)` with a defaulted `atTick` warns and refuses when the TempoMap has more than one entry — a defaulted call is the single-BPM convenience path and must not clobber a consumer-installed tempo curve's tick-0 entry. Pass an explicit `atTick: 0 as Tick` to genuinely modify a multi-entry map. `TempoMap.entryCount` (always >= 1) backs the check. `setTempo` returns `boolean` (applied/refused).

## Timeline Layer

### Dual Coordinate System

- **SampleTimeline** — absolute positions in samples. `samplesToSeconds()` / `secondsToSamples()` (with `Math.round` for integer samples). Also `ticksToSamples()` / `samplesToTicks()` via TempoMap (requires `setTempoMap()` before use); `samplesToTicksExact()` is the fractional variant.
- **TempoMap** — converts between ticks and seconds. `secondsToTicksExact()` returns the fractional position; `secondsToTicks()` is `Math.round()` of it (a whole number, not branded). `ticksToSeconds()` stays float for audio scheduling. Supports multiple tempo entries with cached cumulative seconds for O(log n) lookups.

**Rounding happens once, at the unit boundary:** the math (`secondsToTicksExact`, `samplesToTicksExact`, `Transport.timeToTickExact`, `secondsToBeats`) is fractional; the integer-`Tick` producers round exactly once — `TempoMap.secondsToTicks` rounds the exact value, `SampleTimeline.samplesToTicks` mirrors that on the sample path, and `Transport.timeToTick` / the scheduler cursor just consume `secondsToTicks`. Rounding EXTERNAL tick input at an API boundary (`Scheduler.setLoop`'s `Math.round`) is fine — the rule is: never round inside the conversion math and again on its result. `ticksToSeconds`/`tickToTime` accept fractional positions, so an exact value converts back without a cast. `secondsToTicksExact` is NOT clamped (negative seconds convert at the constant initial tempo; past the last entry the last tempo is extrapolated). Pattern after SoundCraft's `samples_to_ticks_f` / `samples_to_ticks` pair. New conversions follow the same shape: an `*Exact` fractional method plus a rounding wrapper.

- **MeterMap** — time signature entries at tick positions. See MeterMap section below.

SampleTimeline converts between samples, seconds, and ticks (via TempoMap). The Scheduler works in integer ticks — seconds from the Clock are converted at the top of `advance()`. MetronomePlayer receives ticks directly; ClipPlayer converts them to seconds via TempoMap.

### TempoMap Is an Immutable Value

It is core's (`packages/core/src/tempoMap.ts`), with plain numbers as ticks and not re-exported here; the transport brands a tick where it hands one out (`timeToTick`).

`TempoMap` never mutates: `withTempo(bpm, atTick, options)`, `withoutTempo(atTick)` and `withoutTempos()` return a NEW map (there are no `setTempo`/`removeTempo`/`clearTempos` mutators on the map). `entries` is a frozen, tick-ordered snapshot with cumulative `secondsAtTick`; `_derive` recomputes the cache from the edit point into a fresh sealed array, reusing the untouched prefix entries by reference. Curve `interpolation` objects are COPIED and frozen (a caller mutating its own options object cannot change the map). `atTick` is validated (non-negative integer) like BPM. The entries constructor form needs a module-private token (`INTERNAL`) — `new TempoMap(ppqn, [])` from outside throws. `withoutTempo` of tick 0 or of an absent tick returns the same map. Pattern after SoundCraft's `TempoMap` (a plain `Clone` value the engine owns).

**Transport owns and swaps the map:** `Transport.setTempo/removeTempo/clearTempos` call `_replaceTempoMap(next)`, which installs it in every holder — `Scheduler.setTempoMap`, `SampleTimeline.setTempoMap`, `ClipPlayer.setTempoMap`, `MetronomePlayer.setTempoMap`. `Transport.tempoMap` exposes the current map (a reference you captured earlier keeps its old tempo). The count-in player is NOT on the swap list: `configure({ tempoMap })` gives it a dedicated single-BPM map at each count-in start. **When adding a new holder of a TempoMap reference, add it to `_replaceTempoMap`** — otherwise it silently keeps converting with a stale tempo after the next edit.

**One map per scheduler window:** `Scheduler.advance()` captures `this._tempoMap` into a local at the top and uses it for the whole call, so a swap from inside a listener's `generate()`/`consume()` (only a direct Scheduler user can do this — Transport's own `error` event is delivered on a microtask and `countIn` fires from the count-in scheduler, whose map is never swapped) cannot change the TEMPO conversions of the window already being generated — loop bounds (ticks) and the `MeterMap` are NOT snapshotted; the listeners' own `consume()` conversions read the swapped map immediately, which is intended.

**`Scheduler.setTempoMap` re-anchors `_rightEdge` through seconds** (old map ticks→seconds→new map ticks): the window already handed to listeners stays covered, so a tempo change during playback neither regenerates it (burst) nor stalls until the clock reaches the old edge's new tick value. Both edges round to whole ticks, so a clip within a tick of the edge could be found twice or never: `ClipPlayer.generate()` looks from the time its last window really reached (`_windowEnd`), and skips a clip that has its source for the pass (`_isScheduled`). Two cases it handles: (1) a FASTER tempo can put the re-anchored edge past `loopEnd` — it is clamped to `loopEnd`, and the loop branch wraps for a cursor at/after `loopEnd` instead of running past the loop forever; (2) a swap DURING `advance()` is recorded (`_advancingWith`) and the re-anchor runs when the window completes, because `advance()` writes the final edge in old-map ticks. `Transport._replaceTempoMap` recomputes the seconds-defined `setPlayEnd` bound the same way. Audio already scheduled in the lookahead (200 ms default) keeps its old-tempo timing. `MeterMap` still mutates in place (splice) — the same class of issue, not addressed.

### MeterMap

Parallel to TempoMap, stores time signature entries at tick positions. Each entry: `{ tick, numerator, denominator, barAtTick }`.

- **Beat unit from denominator:** `ticksPerBeat = ppqn * (4 / denominator)`. A denominator of 4 gives one quarter-note beat; 8 gives one eighth-note beat.
- **One rule, core's:** a meter is valid when core's `meterProblem(numerator, denominator, ppqn)` says so (a whole numerator 1-32, a power-of-2 denominator up to 32, a beat of whole ticks); the constructor and `setMeter` throw otherwise, and so does the `Transport` constructor for its `tempo`, `numerator` and `denominator` options (`_validateOptions`: core's `meterProblem` for the ppqn and the meter, with core's messages; `tempoProblem` for the tempo). The time signatures of a song are at beats, and core's `meterChangesProblem` judges them by the same rule on its beat grid (`arrangement.setMusicalTime()`, `<daw-editor>`'s `timeSignature` and `meterEntries`); `meterEntriesProblem` is for lists in ticks, as this transport's.
- **A meter change is on a bar line, or refused:** `setMeter(numerator, denominator, atTick?)` throws, changing nothing, when `atTick` is not on a bar line of the meter there. Nothing is moved onto a bar line.
- **Conversions:** `barToTick(bar)` walks the entry list accumulating bar counts; `tickToBar(tick)` is the inverse. Both return 1-indexed bar numbers.
- **`clearMeters()`** removes all entries and resets to the initial meter.
- **Later meter changes keep their bar** (maintainer) — after a `setMeter` at or before an existing entry (tick 0 included) or a `removeMeter`, each later entry keeps its bar number and moves to where that bar now starts (`_placeLaterEntriesByBar`): 4/4 → 3/4 at tick 0 leaves a 7/8 at bar 3 at bar 3 (7680 → 5760 at 960 PPQN), not at the next bar line in ticks. Bar numbers are whole, so every entry stays on a bar line of the meter before it, which `quantizeTick`'s single-lookup anchoring and the `barToTick`/`tickToBar` round-trip rely on.

`MetronomePlayer.generate()` queries the MeterMap per beat to determine accent placement (beat 1 of each bar) and beat unit duration.

### Grid snap (`quantizeTick`)

`quantizeTick(meterMap, tick, subdivision, { mode, strength })` in `timeline/quantize.ts` is a pure function over the MeterMap; `Transport.quantizeTick(tick, subdivision, options)` delegates.

- **`subdivision`** is `{ ticks: n }` (a positive integer tick COUNT — the object form keeps a duration visibly distinct from a `Tick` position), `{ note: 8, dotted?, triplet? }` (PPQN-independent, resolved against `meterMap.ppqn`; note ∈ 1|2|4|8|16|32|64), `'bar'` or `'beat'` (resolved from the meter at the tick's bar).
- **`mode`** is `'nearest'` (default, exact ties go UP) | `'next'` (ceil) | `'previous'` (floor) — all three IDEMPOTENT (a tick on a line stays; Tone's `nextSubdivision` is strict — callers wanting the following line pass `tick + 1`). **`strength`** 0–1 scales the move.
- **A fractional tick within `ON_LINE_EPSILON` (1e-6) of a line counts as on it** — `timeToTickExact()` yields e.g. `1920.0000000000002` for a note on the beat, and without the tolerance `'next'` jumps a whole step.
- **`tick` may be FRACTIONAL** (pair with `timeToTickExact()` for recorded notes); the result is always an integer `Tick`. Invalid input (negative/non-finite tick, non-positive or fractional tick-count subdivision, strength outside 0–1) throws.
- **Grid lines restart at each bar line** (the rule reference DAWs' grids follow, and the metronome's re-anchoring at meter entries), so in 7/8 a quarter-note grid is 0, 960, 1920, 2880, then the bar line at 3360 — never 3840; a subdivision longer than the bar leaves only bar lines.
- **The implementation does ONE `getEntryAt` lookup** and derives the bar start arithmetically (MeterMap keeps entries on bar boundaries), never `tickToBar`/`barToTick`.
- **Core's `snapTick` / `snapTickToGrid`** (dawcore's snap of musical values at clip, annotation and timeline drags, through `interactions/snap-position.ts`, with the units of core's beat grid as ticks) and the drawn ruler grid (`computeMusicalTicks`: a group that divides the bar restarts at each bar line, groups of whole bars count from the segment's first bar) follow the same restart-at-bar rule, so a UI drag, the drawn lines and a transport quantize land on the same lines in every meter (core still differs in the small print: unrounded result, rounded triplet steps, negative ticks accepted, entries off the bar grid tolerated — see core/CLAUDE.md).

## Audio Layer

**The players and the scheduler are exported, and what needs the transport's private values is marked `@internal` there** (`ClipPlayer.replaceTrack`, `replaceTracks` and `undoJump`, `MetronomePlayer.undoJump`, `Scheduler.resumeAt`, `TrackNode.hadEffects`): they stay in the `.d.ts`, and are no API. Root `CLAUDE.md`, "Which low-level parts are exported".

### TrackNode Signal Chain

```
clip source → GainNode (input, unity) → [effects insert] → GainNode (volume) → pan stage (core `createPanStage`) → GainNode (mute) → output
```

Mute uses a separate GainNode (0/1) so volume and mute are independent. The constructor builds the pan stage FIRST: a law core's stage refuses (not `'mono'` or `'stereo'`) throws before a gain node exists; a `null` or omitted law is `'mono'`.

**Effects are PRE-FADER inserts:** `connectEffects(input, output)` routes `input node → input … output → volume`. The TrackNode owns BOTH edges and releases the return edge (`output.disconnect(volume)`, targeted — taps on the chain output survive) on `disconnectEffects()`, on a `connectEffects()` of another chain, and on `dispose()` (otherwise a rebuilt track leaves the chain feeding a dead volume node). The same pair again only makes the two connections again (a no-op in Web Audio, also through Tone's `connect`) and takes no edge away: the audio thread can render a block between a disconnect and a connect, which is then missing, and in Chromium a source that nothing pulls stands still for it and stays 128 samples behind. `<daw-editor>` connects every chain again after each edit, and `ToneTrack.connectEffects` has the same rule. A chain the consumer already tore down only warns. Consequences worth knowing before touching the order: the fader does not drive level-dependent effects; a mono clip reaches the chain mono at full level; mute/solo cut effect tails.

**Pan is core's gain-matrix stage, NOT a `StereoPannerNode`** — a panner is `clamped-max`, so its law would follow the CHAIN's output layout (stereo effect on a mono track: +3.01 dB at centre, measured). `TrackNode(id, ctx, panLaw = 'mono')` builds the stage with the track's pan law; `Transport` passes core's `trackPanLaw(track)` at `setTracks`/`addTrack` and calls `node.setPanLaw()` in `updateTrack`. `trackPanLaw` is the track's own `panLaw` when decided (an engine's arrangement sends it: the first audio decides and the clips never change it), else the law of its clips — so a track passed WITHOUT `panLaw` (the transport used on its own) follows its clips, max channel count, and a stereo clip joining a mono track moves the mono clips 3 dB at centre (ramped over 10 ms). `Transport.setTrackPanLaw(trackId, panLaw)` switches the law without `_clipPlayer.updateTrack`, so nothing is compared or exchanged; it stores nothing on the held track (nothing reads the law there), and `'auto'` resolves against that track's clips. Verified in Chromium on `OfflineAudioContext`s: stage vs `StereoPannerNode` fed the raw source differs by 1e-8 at five pans × mono/stereo; live graph vs `exportAudioImpl` differs by exactly 0.

**Test mocks:** contexts need `createChannelSplitter`/`createChannelMerger`; `track-node.test.ts` stubs core's `createPanStage` as one opaque node so graph assertions stay about the track's wiring.

### ClipPlayer

Implements `SchedulerListener<ClipEvent>`. `generate(fromTick, toTick)` takes a clip's tick from `_tickOf`: that of `clip.startBeat` at this transport's ppqn, with its fraction, else `TempoMap.secondsToTicks(clip.start)`, the nearest tick. The event carries that tick, so a clip with a beat sounds at its exact place. Only schedules when the clip's START, as the NEAREST whole tick, falls within the window: the window, a loop's ends and a jump are whole ticks, and a clip compared with its fraction begins part-way in at the start of its loop. A source keeps the whole tick it was found at (`ActiveSource.startTick`), so `dropFrom` drops what `generate` finds again and no clip plays twice. What is left: a clip that begins up to half a tick before a loop's first tick begins that much before its last pass stops (0.46 ms at the most in our probe at 960 ppqn). A clip's times are seconds, so an event carries `start`, `offset` and `duration` in seconds and no rate is converted (a 48 kHz buffer on a 44.1 kHz timeline needs nothing). It knows nothing of the loop: a clip gets its whole length, and the jump at a wrap stops it at the loop's end, so a loop switched off or moved lets it play on. A bounded play's end (`setPlayEnd`, seconds) does cut a source. `consume()` converts `event.tick` → seconds → audio time and calls `source.start(when, offset, duration)`. A source whose time has passed (the timer was held up) starts as far in as it is late, so it keeps its place against the rest; `MetronomePlayer` drops a click whose time is over. `onPositionJump(newTick)` uses the clip's nearest whole tick for start comparison and core's `clipEndUnits(clip)` against the jump's time for end comparison (the clip-time grid, so a jump to a clip's end starts nothing), plays a clip whose tick is before the jump and whose `start` is a rounding after it from its beginning, tells all active sources to stop when the new position is heard (`toAudioTime`: now for a seek, the loop's end for a wrap), and creates mid-clip sources for clips spanning the new position. A source keeps the earliest stop it was given (`stopsAt`), since a later `stop()` replaces an earlier one, and stays in `_activeSources` until it ends, so `silence()` still stops it at once.

**Fades:** `consume()` schedules them with core's `scheduleLiveClipFades` (`scheduleClipFades`, the function every other player and export uses, wrapped for a live context), on the per-source gain node. A fade belongs to the clip, not to the source: the event carries the fade types, how far into the clip the source starts (`clipElapsed`, seconds) and the clip's whole length (`clipDuration`, seconds), so a start mid-clip continues a fade and a source cut at the loop end keeps its fade-out at the clip's own end. The four event fields (`fadeInType`, `fadeOutType`, `clipElapsed`, `clipDuration`) are optional (core's `DEFAULT_FADE_TYPE`, logarithmic; 0; and `duration` after the elapsed part). `now` is the context's `currentTime`: a `when` already past (a play or seek lands up to half a tick back) starts the envelope now, as the source does; without it the browser moves a late value curve into the event after it and throws. A schedule the browser still refuses is caught in `scheduleLiveClipFades` (in Chromium `currentTime` advances within one task: 0.24 to 0.32 across an 80 ms loop on a live context in a Chromium 158 run, though by the spec it holds still; so the read can be older than the time the browser clamps a late value curve to, which is read, not run): it is scheduled once more from a clean param with `currentTime` read again, and if that is refused too, a warning, and the clip plays at its gain without fades, so one clip cannot stop `play()` or the rest of a pass.

**Skips:** Clips whose `duration` is not above 0, missing `audioBuffer` (peaks-first rendering), or MIDI clips (`midiNotes != null`: a MIDI clip's source is its notes, and the transport plays no MIDI; the Tone adapter's filter is the same).

**Per-track updates:** while stopped, `updateTrack(trackId, track)` takes the track as it is. While playing, `Transport.updateTrack` calls `replaceTrack(trackId, track, passes)` (#841): a clip that is heard the same (core's `isSameClipSound`, and the same whole tick) keeps its sources, and the others are exchanged at one time a little ahead (core's `clipHandoverTime`, `clipJoinTime` and `playsToHandover`, as `ToneTrack.replaceClips` does), with a hard cut and no crossfade (#1384 has the question). **A source that plays on gets the clip of the edit in its `clip`:** the engine can give every clip as a new object, and the next edit has to find the sources of all passes under one object, or it takes one of them for a clip that is gone. `passes` (`_scheduledPasses()`) is what is scheduled and not over: the pass that is heard, and one after each wrap that is not heard yet. A source on its way out is marked `isLeaving` and stays in `_activeSources`, so `silence()` stops it at once and the next edit does not take it for the clip that is put back. Removing a track is the edit that takes all its clips (`replaceTrack` with none; not `updateTrack`, which would put back the volume, pan and mute the track was given with): what sounds plays to the handover, and `ClipPlayer.whenSilent` disposes the track's node then. Sources are told apart by their `trackNode`, not the id, because a track of the same id can be there by then. A track that has or had an effects chain (`TrackNode.hadEffects`, which stays true after `disconnectTrackEffects`) is silent and disposed at once instead: its owner can take the chain apart before or after the removal, and the rest would be heard without it. **Up to the handover the song is heard as it was, and from there on as it is now** (core's `playsToHandover` and `clipJoinTime`). A source that has begun plays to the handover, and so does one that is to begin inside its clip before then: an edit just before, the wrap of a loop or a play has put it there, on whatever track or nodes. An edit never takes such a source back, or a stream of edits closer than a handover would be silent for as long as it goes on. Taken back are a source that is to begin at the handover or later (two edits in one task share the time, and both would sound) and one that waits for its clip's own start. A new clip begins inside itself at the handover at the earliest, in the pass after a wrap too. **What follows from it:** a clip deleted less than a handover before a loop goes back into it is heard after the wrap until the handover, 35 ms at most; one deleted right after `play()`, before the sound begins, for the rest of the handover, about 10 ms, when the play begins inside it (both accepted by the maintainer, 2027-01-02). And a track that is added and removed again is heard from the one handover to the other, when they are two. `transport-quick-edits.test.ts` compares what sounds at each moment with the list of the last edit whose handover has come: all pairs of edits, with and without a wrap between them, after a play and a seek, and streams; `transport-random-edits.test.ts` has random ones. Restarting the whole track from the position rounded to a tick left a gap of 4 to 12 samples in 28 of 80 edits (Chromium, a throwaway probe).

### MetronomePlayer

Implements `SchedulerListener<MetronomeEvent>`. Receives integer ticks directly from the Scheduler, walks beat grid, generates accent clicks on beat 1 of each bar. `consume()` converts `event.tick` → seconds → audio time. `onPositionJump()` is a no-op — clicks are short one-shots (40-50ms) that finish naturally; silencing them on loop wrap kills the last beat before the boundary.

### CountInPlayer

`CountInPlayer` implements `SchedulerListener<CountInEvent>`. Temporary listener — added to a dedicated count-in scheduler only during the pre-play phase.

**Dedicated Tick Space and TempoMap:** The count-in scheduler operates in its **own tick space starting at tick 0** with a **dedicated TempoMap** locked to the BPM at the play position. This avoids using the main TempoMap, which may have a different tempo at tick 0 vs the play position (multi-tempo sessions).

**TempoMap Coupling:** `CountInPlayer.consume()` must use the **same TempoMap** as the count-in scheduler for `ticksToSeconds()` conversion. The dedicated TempoMap is passed via `configure({ tempoMap })`, replacing the main TempoMap from construction. If `consume()` uses a different TempoMap than the one generating ticks, clicks are timed wrong in multi-tempo sessions.

**MeterMap Isolation:** The count-in also uses a **dedicated single-entry MeterMap** locked to the meter at the play position (passed via `configure({ meterMap })`). The main MeterMap's entries would be misinterpreted in the count-in's tick space — `getEntryAt()` and `isBarBoundary()` would snap to main-timeline meter entries, producing wrong beat positions and accents. General rule: when creating a dedicated scheduler with its own tick space, isolate **all** coordinate-dependent maps (TempoMap and MeterMap), not just one.

**Timer-Driven Bar Boundary Transition:** Count-in completion is driven by the timer tick checking `_countInDuration` (full bar in seconds), NOT by `onComplete` from `CountInPlayer.consume()`. The `consume()` callback fires when the last beat is _scheduled_ (in the lookahead window), which is ~200ms before it actually _plays_. Transitioning on consume would start the metronome before the last count-in click is heard. `_finishCountIn()` runs at the first tick within two timer intervals of the bar's end (`_countInMargin`), with the clock set so that playback sounds exactly on the bar; until then the position is held at the start (`_hold`), and `_awaitingBar` keeps `isCountingIn()` true, so a pause, stop or seek there is one during the count-in. `countInEnd` and `play` are emitted at the first tick at or after the bar, not with the scheduling: a listener takes them for the bar (dawcore-wam's bridge tells each plugin when its bar began). A tick that comes after the bar starts playback as a `play()` does, a little ahead.

**One-Shot Completion (No Silence):** `_finishCountIn()` does NOT call `_countInPlayer.silence()`. Same pattern as MetronomePlayer's `onPositionJump()` no-op — clicks are short one-shots (~40ms) that finish naturally. Calling `silence()` kills clicks scheduled in the lookahead window that haven't played yet.

**Default Click Sounds:** `createDefaultClickSounds(audioContext, { accentFrequency?, normalFrequency? })` synthesizes sine wave AudioBuffers with exponential decay. A frequency that is not a finite number above 0 (core's `isPositiveFinite`) makes the default click (1000 / 800 Hz) with a warning (`clickFrequency`; the constructor names the option, `Transport: options.accentFrequency`), so a bad option never costs the Transport. Called in constructor — MetronomePlayer has default sounds without an explicit `setMetronomeClickSounds()`. `setMetronomeClickSounds()` overrides both metronome and count-in sounds.

**Edge Cases:**

| Case                          | Behavior                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| No click sounds loaded        | Count-in skipped, play proceeds normally. Console warn.                            |
| Stop during count-in          | Cancel entirely, silence clicks, no `countInEnd` emitted.                          |
| Pause during count-in         | The same, and the clock goes back to the position the count-in led to.             |
| Seek during count-in          | Cancel count-in, seek to new position, stop playback.                              |
| Seek after it, while playing  | No count-in: it belongs to `play()`.                                               |
| `setPlayEnd()` during it      | The count-in goes on; an end at or before the start ends the play at once.         |
| Loop wrap                     | Count-in only on initial `play()`, never on loop wrap.                             |
| `play()` during count-in      | No-op — `_playing` is `true` at count-in start.                                    |
| `setCountInBars` out of range | Clamped to `MIN_COUNT_IN_BARS`–`MAX_COUNT_IN_BARS` with warn. Non-integer rounded. |

## Transport (Top-Level API)

Orchestrates all layers. Key flows:

- **play()** — `clock.seekTo(startTime)` if provided, `clock.start(startLead(context))`, schedule from the position, `timer.start()`
- **pause()** — `timer.stop()`, `clock.stop()`, silence all listeners. Position preserved.
- **stop()** — `timer.stop()`, `clock.reset()`, silence all. Position returns to 0.
- **seek()** — stop timer and clock, silence, `clock.seekTo()`, and if it was playing `clock.start(startLead(context))`, schedule from the position, restart timer.

### Solo Logic

When any track is soloed, all non-soloed tracks are muted via `TrackNode.setMute()`. Explicit mute takes precedence — a track that is both soloed AND muted stays muted.

### Effects Hook

`connectTrackEffects(trackId, input, output)` accepts any AudioNode chain (Tone.js effects, WAM plugins, native nodes) as a pre-fader insert; `disconnectTrackEffects(trackId)` removes it. The transport has zero knowledge of Tone.js. There is no post-fader `connectTrackOutput(trackId, node)`, and it must not come back as an alias: a kept method would silently double-route (chain → master AND chain → fader). The transport's `setTracks()` rebuilds TrackNodes and drops hookups.

`seek(time)` emits a `seek` event (`{ seconds }`) — generic, no plugin types (the wam-transport bridge uses it).

`connectMasterOutput(node)` / `disconnectMasterOutput()` are the master-bus equivalents — the chain is inserted between the master gain and `audioContext.destination` via `MasterNode.connectEffects`. Master insertion uses a **targeted** `disconnect(destination)` (not blanket `disconnect()`) so parallel taps on `masterOutputNode` (analyzers, recorders) survive chain connect/disconnect. The caller routes the chain's output to `audioContext.destination`.

## NativePlayoutAdapter

Thin bridge to `EditorEngine`. Implements all `PlayoutAdapter` methods (required + optional: `addTrack`, `removeTrack`, `updateTrack`, `setPlayEnd`, `setRecording`, which the engine calls for each take). A seek during a count-in stops the transport; the engine sees it with `isPlaying()` and plays it from the new position, so a user's seek then counts in again. `init()` resumes a suspended AudioContext and waits for Safari warmup (see Patterns); right before the resume, in the task it was called in, it asks the browser with core's `askToStart` and rejects with its `NotAllowedError`, since a refused `resume()` stays pending (#783). `transport` getter exposes the Transport for direct access to tempo, metronome, and effects hooks.

**`onPlaybackEnded(callback)`:** the adapter subscribes to the transport's **`ended` event** — emitted only by the timer tick's endTime self-stop, right AFTER `stop` (so an `ended` handler sees a stopped transport and may restart it) — and forwards it to the engine's hook. A `stop()` the consumer issues, through the adapter OR directly on `adapter.transport` (examples do this), emits only `stop` and is never reported as completion. The hook is load-bearing: the transport's Worker tick and a consumer's rAF loop run in no fixed order, so a consumer that mirrors `isPlaying` must not rely solely on polling time before the transport's tick — the engine's `stop` event is the signal; dawcore's own time check is the documented fallback for adapters without the hook.

`setMusicalTime(time | null)` is all the engine tells it about tempo ("Whose Tempos" above). The adapter has no `ppqn` property: how many ticks it counts is its own affair (the option `ppqn`, `adapter.transport.ppqn`). The adapter converts nothing for the engine: that reads core's `tempoOf`.

## Patterns

- **AudioContext received from consumer** — sidesteps all Tone.js/Firefox context creation issues. `new AudioContext({ sampleRate, latencyHint })` works natively.
- **Convenience API variants must mirror primary** — `setLoopSeconds` delegates to `setLoop` (inherits all validation). `setLoopSamples` validates in samples, so that the error names the caller's unit, and then delegates too.
- **`silence()` on stop/seek** — listeners are responsible for stopping their active sources. `AudioBufferSourceNode.stop()` is instantaneous.
- **No Tone.js in the signal path** — all audio nodes are native Web Audio.
- **`_activeSources` cleanup** — ClipPlayer uses `ended` event listener for automatic cleanup. MetronomePlayer clicks are short one-shots.
- **Scheduler lookahead ≠ perceptible latency** — The 200ms lookahead is scheduling headroom only. `source.start(when)` uses precise `AudioContext.currentTime` values, so audio plays at the exact right time. Recording latency compensation only needs the device's latency (the adapter's `roundTripLatency` or `outputLatency` when the app gave one, else the context's), not that plus the lookahead.
- **Safari AudioContext Warmup** — `audioContext.resume()` resolves but Safari's audio thread may not be ready to output samples. `NativePlayoutAdapter.init()` waits for `currentTime` to advance past `outputLatency` (fallback 20ms) before returning, with a 2s timeout and `state === 'closed'` guard to prevent infinite hang. Without this, clips scheduled at time 0 have audible start delay on Safari.
- **onPositionJump Strict Less-Than** — `ClipPlayer.onPositionJump` uses strict `<` (not `<=`) for clip start boundary: the clip's nearest whole tick `< newTick`. Clips starting exactly AT the position are handled by `generate()`, not `onPositionJump`. Using `<=` causes double-scheduling (both produce the same clip).
- **Offline math repros via tsx** — `npx tsx` can import timeline classes straight from source (`import { TempoMap } from '.../packages/core/src/tempoMap.ts'`) for fast tempo/alignment math verification in Node, no browser or AudioContext needed (TempoMap/MeterMap are pure).

## Critical Gotchas

### Transport Time vs AudioContext Time

`AudioBufferSourceNode.start(when)` and `AudioParam` scheduling methods expect `when` in `AudioContext.currentTime` space (absolute hardware time, e.g., 100.5). The scheduler generates events in **transport time** (elapsed seconds from timeline start, e.g., 0.5). Without conversion, all clips in the lookahead window fire immediately (past timestamps).

**Fix:** `Clock.toAudioTime(transportTime)` converts through the clock's anchor (the formula is under "Clock"). `ClipPlayer`, `MetronomePlayer` and `CountInPlayer` receive it as a constructor parameter.

### Generate-Once Scheduling

`ClipPlayer.generate()` must only create events when a clip's start tick falls within the scheduling window. Clips that started in a previous window are already playing — their `AudioBufferSourceNode` runs for its full duration. Re-generating for overlapping clips creates duplicate stacking sources that ramp volume.

Mid-clip playback (seek, loop wrap, resume from pause) is handled by `onPositionJump()`, not `generate()`.

### Pause/Resume Requires Position Jump

After `pause()`, `silence()` kills all active sources. On `play()` (resume), the scheduler's `rightEdge` still thinks those clips are scheduled. `generate()` won't recreate them because their `startTime` is in the past.

**Fix:** `play()` always resets the scheduler to the current position and calls `clipPlayer.onPositionJump()` to create mid-clip sources. Effectively treats resume as "seek to current position."

The reference library (webaudio-transport) avoids this entirely by not implementing pause — only stop + start.

### Timer Test Pattern (fake timers)

Under vitest there is no `Worker`, so the Timer takes its `setTimeout` fallback: tests call `vi.useFakeTimers()` in `beforeEach` (`vi.useRealTimers()` in `afterEach`) and drive one scheduler tick with `vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS)` (imported from `core/timer`). The Worker path is unit-tested in `timer.test.ts` with a `FakeWorker` global that records the Blob script and the posted `{ type: 'start' | 'stop' }` messages and delivers ticks via `onmessage` (its `addEventListener` is a no-op, so the URL stays held until `dispose()`; core's own tests cover when the URL is revoked). Never stub `requestAnimationFrame` to drive the transport — nothing reads it. Always call `transport.stop()`/`dispose()` after driving the loop so no fallback timeout stays pending.

## What This Solves

| Problem               | Solution                                           |
| --------------------- | -------------------------------------------------- |
| Sample rate control   | Native `AudioContext({ sampleRate })` — no wrapper |
| Firefox AudioListener | No `standardized-audio-context` needed             |
| Ghost tick bugs       | Our own scheduler, no Tone.js Clock                |
| Metronome             | Built-in as MetronomePlayer                        |
| Latency hint          | Native `AudioContext({ latencyHint })`             |
| Effects lock-in       | Plugin hook accepts any AudioNode chain            |

## Integration

### dawcore (`<daw-editor>`)

Set `editor.adapter = new NativePlayoutAdapter(new AudioContext({ sampleRate: 48000 }))`. The editor creates no adapter and no `AudioContext` of its own; `editor.audioContext` is a getter that returns the adapter's.

### dawcore example pages (`examples/dawcore-native/`)

All example pages use the native transport. Each page with a `<daw-editor>` (`record.html` included) builds a `NativePlayoutAdapter` on its own `AudioContext` and sets `editor.adapter`; `automation.html` and `metronome.html` build a `Transport` without an editor.

**Gotcha:** Example pages call `Transport` methods directly (not via the adapter). When a Transport API changes behavior OR signature (e.g. `setLoop` taking ticks, the defaulted-`setTempo` guard), they break silently. Always grep `examples/dawcore-native/` for the changed method names (`metronome.html`'s tempo slider passes an explicit tick-0 arg because of the guard).

### React (WebAudioProvider)

Not yet integrated. Future work: pass `NativePlayoutAdapter` via the engine's `adapter` option.

## Edge Cases

### Clips Spanning Loop Boundary

When a clip starts before `loopEnd` and extends past it, its source is given the clip's whole length and `onPositionJump(loopStartTick)` tells it to stop at the boundary's audio time. If the clip also spans `loopStart`, a new mid-clip source starts at that same time. Do not clamp to the loop end when scheduling: the loop can change before it is reached, and a clamped source leaves silence.

### Empty Tracks and Missing AudioBuffers

- **Empty tracks** (`clips: []`): `generate()` returns `[]`. TrackNode still exists for volume/pan/solo state.
- **Zero-length clips** (`duration: 0`): skipped in `generate()`.
- **Missing `audioBuffer`** (peaks-first): skipped in `generate()`. Once backfilled via `updateTrack()`, subsequent windows include it.
- **A MIDI clip** (`midiNotes != null`) is skipped in `generate()` and `onPositionJump()`, also when it carries an `audioBuffer` (which the arrangement refuses; a transport used on its own gets no such check).

### Effects Compatibility

Closure-style track effects (`TrackEffectsFunction`, given to the Tone adapter as `createToneAdapter({ trackEffects })`; `ClipTrack` has no `effects` field) are a Tone.js-oriented API and are **not supported** by `NativePlayoutAdapter`. Use `transport.connectTrackEffects(trackId, input, output)` instead.

### Offline Rendering (WAV Export)

Consumers create an `OfflineAudioContext`, a separate `Transport` instance, and connect tracks to the offline destination. No Tone.js `isOffline` parameter needed.

## Not Yet Supported

- **Recording** — The transport handles playback only. Recording (mic capture, AudioWorklet, clip creation) is handled by `@dawcore/react/recording` and dawcore's `RecordingController`, which use the AudioContext directly and don't depend on Tone.js Transport. `examples/dawcore-native/record.html` records through `<daw-editor>` on the context of its `NativePlayoutAdapter`.
