# Playout Package (`@waveform-playlist/playout`)

## Tone.js Adapter (`createToneAdapter`)

**Purpose:** Bridges `PlayoutAdapter` interface to `TonePlayout`/`ToneTrack` classes.

**Location:** `src/TonePlayoutAdapter.ts`

**Pattern:** Factory/closure (not class). `setTracks()` does incremental track updates (no full rebuild after initial creation). `updateTrack()` replaces a single track's clips via `ToneTrack.replaceClips()`. `buildPlayout()` only runs on the first `setTracks()` call — the playout persists for the adapter's lifetime. Loop state (`_loopEnabled`, `_loopStart`, `_loopEnd`) and `_audioInitialized` persist.

**Track effects come from `options.trackEffects(trackId)`, not from the track.** `ClipTrack` has no `effects` field. The adapter calls the lookup each time it builds a track's graph (`addAudioTrackToPlayout`, `addMidiTrackToPlayout`), so it runs again on `setTracks`, `addTrack`, a SoundFont swap, and an `updateTrack` that builds instead of editing in place (a MIDI track, or the fallback when `replaceTrackClips` returns false: an empty audio placeholder getting its first clip, which is how a dropped file gets its chain). An `updateTrack` that only replaces the clips of an existing audio track keeps the graph and does not ask again. Keep it keyed by id: a function on the track object forces consumers to copy tracks, and the track object's identity is what the engine's adapter sync (`adapterSync.ts`, `_playsTheSame` and its memos) and the React provider's cached projections (`utils/loadedTracks.ts`) compare and key on.

**One playout track per track, built from `track.kind`.** `addTrackToPlayout` reads `trackKind(track)`: a MIDI track becomes a `MidiToneTrack` or `SoundFontToneTrack`, an audio track a `ToneTrack`, always under `track.id`. The engine throws on a track whose clips do not match its kind, so the adapter never sees a mixed one; the clip filters in the two builders only drop what cannot play yet (an undecoded clip, an empty note list). Do not add a second playout id per track: mute, solo, volume, pan, removal, the SoundFont swap and the effects lookup each address exactly `track.id`.

**Key mappings:** `ClipTrack.volume` → `Track.gain`, `ClipTrack.pan` → `Track.stereoPan`, a clip's `start`, `offset` and `duration` are already seconds and are passed on as they are.

**Testing:** `src/__tests__/TonePlayoutAdapter.test.ts` — mocks `TonePlayout` to avoid AudioContext. `packages/core/src/__tests__/clipTimeHelpers.test.ts`.

## Tempos and Time Signatures

The adapter plays every tempo and ramp of the arrangement and knows none of them: clips, notes and the loop reach it in seconds, and again when a tempo moves them, so it has no `setMusicalTime` and no conversions. Pinned with a real engine in `TonePlayoutAdapter.test.ts` (several tempos, and random edits against the arrangement) and on real Tone.js in `e2e/dawcore-tempos.spec.ts` (clips, notes, loop, bounded play, seek, export, beside the native transport). Tone's own `getTransport().bpm` is not set and does not follow: what an app schedules on it in beats plays at that value.

`ppqn` configurable via `ToneAdapterOptions` (default 192, Tone.js native; `null` reads as not given); a ppqn core's `ppqnProblem` refuses (not a whole number from 1 to 2^53 - 1) throws before anything is built, with the native `Transport`'s rule and error text (`[waveform-playlist] createToneAdapter: ppqn must be …`), so both shipped adapters refuse the same input the same way (maintainer, 2026-12-07). `audioContext` getter returns `getGlobalAudioContext()`.

## Correctness Invariants

- **TonePlayout owns solo-aware muting** — manual mute changes store `manualMuteState` and route through `updateSoloMuting()`; never call `track.setMute()` directly for a manual toggle, or a non-soloed track becomes audible during an active solo. A path that builds a track again takes it out with `takeOutTrack()` and then calls `applyInitialSoloState()`: `removeTrack()` would let the others sound in between. A soloed track with nothing to play has no track there, and its solo is held all the same (`setSolo()` takes any id, as the native transport does).
- **Tone.js catches NOTHING in the tick chain** — `ToneEvent._tick → Transport._processTick → Clock._loop` are all unguarded (verified in 15.1.22 source). Every `Part`/`Transport.schedule` callback must contain its own failures in try/catch, or one throw aborts every other same-tick event across ALL tracks.
- **MediaStream has no `ended`/`inactive` events** — `ended` is track-level and fires only on remote end/device removal; a local `track.stop()` fires NO event (per spec). `getMediaStreamSource` auto-cleanup covers remote ends only; local teardown requires `releaseMediaStreamSource()`.

## Bounded Playback Completion (`onPlaybackEnded`)

`TonePlayoutAdapter` implements the engine's optional `onPlaybackEnded(callback | null)` hook so the engine can observe a duration-limited `play(start, end)` (annotation/selection playback) ending on its own, without polling. Both `setOnPlaybackComplete` wirings — the eagerly-created initial playout (guarded by `_playoutGeneration === 1`) and the one set inside `buildPlayout` for a rebuilt playout (guarded by `generation === _playoutGeneration`) — call `_onPlaybackEnded?.()` right after clearing `_isPlaying`, inside their existing generation guard. A stale playout from a superseded rebuild can't fire completion into the current generation.

**`setPlayEnd(endTime?)` moves only the Transport's completion event:** the sources and Parts of a play run to the end of their clips and are stopped by the completion, so nothing has to be cut or started again. An end at or before the position completes the play at once. **The adapter's `seek()` while playing starts the sources again at the new position** (`TonePlayout.play()` over the running Transport) with no end: moving `transport.seconds` alone (`seekTo`) leaves the sources that sound where they were. `play()` stops that Transport at the new play's own `startTime`, never with a bare `transport.stop()`: Tone then reads the clock again, and when it has ticked since `startTime` was read, the start finds the Transport still started, is ignored, and the later stop leaves it silent at 0. The completion fires at the Transport's scheduling time, so a bounded play is heard to end one look-ahead (about 0.1 s) before its end.

`dispose()` clears `_onPlaybackEnded = null` — idempotent with the engine's own `onPlaybackEnded(null)` unsubscribe on its `dispose()` (either side may run first depending on teardown order; both leave the slot empty).

**`dispose()` → `setTracks()` is the only real `buildPlayout` rebuild path.** The initial playout is created eagerly at adapter construction (not via `buildPlayout`), so `playout` only becomes `null` — the condition `setTracks()` checks to call `buildPlayout` — after `dispose()`. Every rebuild re-registers the completion callback there, generation-guarded as above.

## Cross-Context Worklet Bridge

`TonePlayoutAdapter` implements `createAudioWorkletNode` and `createMediaStreamSource` for dawcore recording compatibility. These use `getGlobalContext()` (Tone.js Context wrapper) which works with standardized-audio-context. `addWorkletModule` is NOT needed — `rawContext.audioWorklet.addModule()` works identically for both native and standardized contexts.

## Master Output Tap

`TonePlayout` creates a Tone.js `Gain` tap node in the signal chain: `masterVolume → [effects] → tap → destination`. Exposed as `masterOutputNode` (native GainNode via `_masterTap.input`). Consumers connect analyzers/effects/recorders to the tap — parallel (`.connect()` without disconnecting) or serial (`.disconnect(destination)` then rewire).

**Eager playout creation:** `createToneAdapter()` calls `getGlobalContext()` BEFORE `new TonePlayout()` so the playout's nodes share the same standardized-audio-context as `adapter.audioContext`. Without this, `Volume` is created on Tone's default context (replaced later by `setContext`), causing cross-context connect errors.

**`adapter.lookAhead`** — `TonePlayoutAdapter` exposes the Tone Context's `lookAhead` (~0.1s default). Consumers visualizing playback position read `engine.getAudibleTime()`, which subtracts `adapter.lookAhead` and the output latency — `Transport.seconds` is the scheduling position, which runs `lookAhead` ahead of what the listener hears. Native adapter doesn't implement this getter (returns undefined → 0). The optional property lives on the engine `PlayoutAdapter` interface so consumers don't have to know about Tone Context vs raw AudioContext.

**`adapter.contextOutputLatency`** — the browser's output latency. Tone's default context (standardized-audio-context 25) has no `outputLatency`, so `browserOutputLatency()` (`src/audioContext.ts`) reads it from `_nativeAudioContext`, the browser's context inside: the same value a context of the app's own reports (run on both Tone lines in Chromium, Firefox and WebKit, headless). `adapter.audioContext.outputLatency` stays `undefined`: readers use `engine.outputLatency`. Without the private field the value is 0, silently, which is why `toneInternals.test.ts` guards it. `outputLatency` / `roundTripLatency` are what the app gave (core's `GivenLatencies`, as on the native adapter).

## Transport.schedule() Architecture

**Approach:** Uses `Transport.schedule()` + native `AudioBufferSourceNode` instead of `Player.sync()`. `Player.sync()` would need three workarounds on Tone.js private internals:

1. **A tick-0 guard** — patching `Player._scheduled` and `Player._start()` to prevent phantom replays from TickSource drift after stop-start cycles
2. **Orphaned `_activeSources`** — force-disposing Player's private `Set` because its cleanup is async
3. **`_param` on fade GainNodes** — native `GainNode.gain` is already an `AudioParam` (no Tone.js Signal wrapper)

**Audio graph (per clip):**

```
AudioBufferSourceNode (native, one-shot, created per play/loop)
  → GainNode (native, per-clip fade envelope)
  → inputGain (Tone.js, shared per-track, unity)
  → [effects — pre-fader insert]
  → Volume (Tone.js, shared per-track)
  → pan stage (core `createPanStage` gain matrix, native nodes — NOT a Tone Panner)
  → muteGain (Tone.js, shared per-track)
  → destination
```

**Pre-fader effects.** All three track classes (`ToneTrack`, `MidiToneTrack`, `SoundFontToneTrack`) sum their sources into `inputGain` and insert effects between it and `Volume` — the `TrackEffectsFunction` closure is called as `effects(inputGain, volumeNode, false)`, and `ToneTrack.connectEffects(input, output)` (behind `TonePlayout.connectTrackEffects` / `adapter.transport.connectTrackEffects`) wires `inputGain → input … output → Volume`'s native input. Mute is last, so mute/solo cut effect tails. A closure that ignores its second argument and connects to the master or `toDestination()` BYPASSES volume, pan, mute and solo — it must end at `faderInput`.

**Pan stage — no Tone `Panner` (core's `createPanStage`).** Don't reintroduce `Panner` in a track's signal path.

- **Why:** Tone's `Panner` pins `channelCountMode: 'explicit'` with a fixed, source-sized `channelCount`, and standardized-audio-context (Tone's default, the React default) throws `NotSupportedError` on any attempt to change it (its bug #105 — the Safari StereoPanner polyfill can't do `clamped-max`, so every browser is pinned). Once a chain feeds the panner, a mono track's stereo effect is summed to mono (a left-only effect comes out L = R).
- **What replaces it:** core's `createPanStage(getContext().rawContext, pan, panLaw)` in all three track classes and in the browser's offline render: an explicit-stereo input gain → splitter → a 2×2 gain matrix → merger, NATIVE nodes built on Tone's raw context (no context restricts them). It is the same implementation the native transport uses; playout neither owns nor exports a pan stage.
- **Edges:** `volumeNode.connect(stage.input)` (Tone → native works through `ToneAudioNode.connect`) and `connect(stage.output, muteGain)` with Tone's `connect()` helper (native → Tone).
- **Laws:** the stage holds the two Web Audio `StereoPannerNode` laws, chosen by the track's pan law (core's `trackPanLaw(track)`: the track's own `panLaw`, else the law of its clips). Mono = equal-power balance (L·cos θ, R·sin θ, θ = (pan+1)·π/4 — exactly the mono law for a dual-mono signal, and it never mixes channels, so a stereo effect stays stereo at the dry signal's centre level); stereo = the fold-over stereo law (centre unity).
- **Verified against the real `Tone.Panner` in Chromium** at five pan positions × mono/stereo × both context modes (standardized and native): max RMS difference 0.002 = measurement noise; a real `ToneTrack` with a left-only effect on a mono track stays left-only. The unit mocks cannot see any of this — they accept the `channelCountMode` assignment that throws on a real standardized context; only a real-Tone browser probe does.
- **The law must follow clip edits, not just track creation:** `adapter.updateTrack` passes `trackPanLaw(track)` as the 4th argument of `TonePlayout.replaceTrackClips`, which calls `ToneTrack.setPanLaw()`. Without it the Tone adapter keeps the law the track was built with while the native transport and both exports use the track's current one, and no test notices, because `replaceClips` keeps the track's graph.
- **`adapter.setTrackPanLaw(trackId, panLaw)`** switches the law alone, with no clip replaced; `'auto'` there is "from the clips of the track last sent". Under an engine the arrangement sends each track's decided law, so clips joining or leaving do not move it; a track given WITHOUT `panLaw` (the adapter used without an arrangement) follows its clips: a centred mono clip goes from 0.2501 to 0.3537 when a stereo clip joins and back to 0.2499 when it leaves (measured on a real adapter in both context modes — the native `TrackNode` values).
- **Test mocks:** `inputGain` is built as `new Gain({ gain: 1 })` and `muteGain` as `new Gain(0 | 1)` — `ToneTrack.test.ts`'s `Gain` mock tells them apart by argument shape; all three track test files stub core's `createPanStage` via `vi.mock('@waveform-playlist/core', importOriginal)` (the stage has its own `panStage.test.ts` in core) and give the `tone` mock a `connect(src, dst)` that calls `src.connect(dst)`. Only ONE `vi.mock` per module per file takes effect — a second mock block for the same module is silently ignored (the real stage then runs against the mock context); add to the existing factory (`ToneTrack.test.ts` already mocks core for the pan stage; the fade scheduler stays real there, and the fade tests read its calls on the mock gain param).

**Key design:**

- `Transport.schedule(callback, absTime)` creates permanent timeline events that re-fire on every loop iteration
- Each callback creates a fresh `AudioBufferSourceNode` (one-shot), connects to the clip's `GainNode`, and starts it
- `ActiveSources` (`src/activeSources.ts`) holds the live sources, one set per clip here and one per track in `SoundFontToneTrack`. A source with a stop time stays in it until it has ended, so a Stop before that time reaches it; of two stop times the earlier holds
- Native sources don't respond to `Transport.pause()`/`Transport.stop()` — `stopAllSources()` must be called explicitly

**Every clip, and every MIDI note, is started once: by its Transport event or by hand.** Tone fires events on whole ticks and rounds in two ways: `schedule()` keeps an event at the FLOOR of its tick, while a Transport that starts at a fraction of a tick visits the ROUNDED tick first and then every one after it. An event scheduled exactly where the Transport starts is therefore never visited when the fraction is above a half (plain Tone, 15.1.22 and 15.5.87 alike, in a browser), and one just behind a running position can still be to come. So the choice is made in ticks (`src/transportTicks.ts`), never by comparing seconds alone, in `isLeftToEvent()`: events from `firstEventTick(position)` on, the tick after the one the position is on, are left to the Transport, and `startMidClipSources()` starts everything below it that has not ended, a clip that begins a hair later included (at its own time). Something that began before the position is never left to its event, whatever its tick: an app that slowed Tone's tempo itself has the event still to come. The answer is stored once per clip or note for the pass (`leftToEvent`, `byHand`), and both the event and the hand start read it. Tests: `ToneTrackStartsOnce.test.ts` and `loopWrap.test.ts`, with a Transport that keeps Tone's roundings and a clock that moves between reads; `toneInternals.test.ts` reads the roundings from the installed Tone.

**Fades:** `ToneTrack.scheduleFades(scheduled, startTime, elapsed)` calls core's `scheduleLiveClipFades` on the clip's native fade `GainNode`: the envelope is the one the native adapter and the exports use, with no fade code here. `cancelFades()` puts a new gain node in the place of one with fades (`hasFades`), as media-element-playout does: Firefox has no way to take off a value curve that has begun, and the param throws at every other value until its end. `prepareFades(when, transportOffset)` and `replaceClips` only work out the start time and how far into the clip it is.

**Loop handling:** Transport `loop` event fires BEFORE schedule callbacks (event ordering: `loopEnd` → ticks reset → `loopStart` → `loop` → `forEachAtTime`). Loop handler: `stopAllSources(loopTime)` + `cancelFades()` + `setScheduleGuardOffset(loopStart)` + `startMidClipSources(loopStart, loopTime)` + `prepareFades(loopTime, loopStart)`. `loopTime`, which the event passes, is when the Transport is at `loopStart`, up to the lookahead after the handler runs; the pass that ends is heard until then, so its sources get a stop time and are not stopped at once. **Each pass has its own gain node for a clip** (`endPass()`): one gain cannot hold the fades of two passes, and `cancelFades()` acts at once, on the new node only. A clip or track added while a wrap is still to be heard is started for each pass (`runningStretches()`, from the wraps `TonePlayout` keeps): the rest of the old one, then the next.

**Schedule guard (`setScheduleGuardOffset(offset)`, each clip's `leftToEvent`):** the event of a clip that is not left to it does nothing. It is the other half of `startMidClipSources()`, and it stops ghost ticks: a stale `Clock._lastUpdate` can fire `Transport.schedule()` callbacks at past positions (second manifestation of Tone.js #1419; after a loop resets the ticks, near-0 values fire `Transport.schedule(cb, 0)` also when starting at 1.5 s). Set before `transport.start()`, in the loop handler and in `resumeTrackMidPlayback`. `replaceClips` decides it for each NEW clip from the running position; the clips it keeps keep theirs, since their event may be still to come. The MIDI tracks do the same per note (`ScheduledNotes`, `src/midiPart.ts`; a `Part` keeps a note at its ROUNDED tick). `scheduleCompletion` moves an end within a tick of the position to the next tick (`reachableTime`), for the same reason.

**Native→Tone.js connection:** `fadeGainNode.connect(inputGain.input)` — a plain Tone `Gain`'s `.input` IS the native GainNode. An external effects chain returns into `(volumeNode.input as unknown as Gain).input`, the native GainNode backing Tone.js Volume's input Gain (double cast needed, see Type Gotchas below).

**Nothing starts from a Transport that is paused or stopped (`mayStartFrom()`, `src/transportTicks.ts`):** Tone processes its ticks up to 50 ms late, so `pause()` and `stop()` are followed by the events of the ticks before them, after `stopAllSources()` has run. A clip's event, a note's and the loop handler each ask the state of the Transport they are on, captured when they are scheduled (while an offline render runs, `getTransport()` is the page's again). The Transport's own state is the one owner: there is no flag for the next play to clear, and a clip or track added while stopped needs nothing. A mock Transport needs a `state` that is `'started'` when a test fires an event.

**Loop property ordering:** `_processTick` checks `ticks >= _loopEnd` every tick. `_loopEnd` defaults to `0`, so `transport.loop = true` before updating `loopEnd` causes immediate wrap. **Always:** set `loopStart`/`loopEnd` BEFORE `transport.loop = enabled` (`_applyLoop()`, the one place that sets the three). **A loop that is off has `loopEnd = Infinity`:** `transport.loop = false` counts from `now()`, which is ahead of the ticks processed so far, so the ticks in between still loop. At the old end, or at a new one behind the position, they would wrap, with the loop handler already gone. Nothing reads the boundaries while the loop is off: the bounds asked for are in the cached state.

**Ghost tick loop wrap (root cause + fix):** After stop/start cycles, `Clock._lastUpdate` is stale (set by the previous context tick). `Clock._loop()` processes ticks from `[_lastUpdate, now()]`. In the gap `[_lastUpdate, startTime)`, the TickSource is still "started" from the PREVIOUS play cycle with its old tick offset — those accumulated ticks can exceed `_loopEnd`, causing `_processTick` to wrap immediately to loopStart. **Fix:** Advance `(transport as any)._clock._lastUpdate = startTime` after `transport.start()`. The next `Clock._loop()` only processes `[startTime, now()]` — ticks from the current play cycle with the correct offset, so no deferred loop enable via `setTimeout(0)` is needed. See [Tone.js #1419](https://github.com/Tonejs/Tone.js/issues/1419).

**Tone.js source location (pnpm):** `node_modules/.pnpm/tone@15.1.22/node_modules/tone/build/esm/core/clock/` — Clock.js, TickSource.js, Transport.js. Note: `Clock` pre-binds `_processTick` in its constructor (`this._processTick.bind(this)`), so monkey-patching Transport.\_processTick at runtime has no effect.

**Cached loop state:** `TonePlayout` caches loop state (`_loopEnabled`, `_loopStart`, `_loopEnd`) from `setLoop()`. In `play()`, `_applyLoop()` gives these cached values to the Transport before `transport.start()`. Engine calls `adapter.setLoop()` before `adapter.play()` so the cached state is up-to-date when `play()` applies it.

**Optimistic cached state in `setLoop()`:** `_loopEnabled`/`_loopStart`/`_loopEnd` are updated BEFORE the try block that sets Transport properties. If Transport throws, the cached state still reflects the caller's intent — `play()` will use the correct values on the next attempt. Moving the cache update after the try block risks divergence on error (early return skips the update).

**Loop handler cleanup in `stop()`:** `stop()` removes the loop handler (`transport.off('loop', ...)`) and nulls `_loopHandler` BEFORE calling `stopAllSources()`. This prevents a race condition where a loop event fires during `transport.stop()` processing, creating new sources via `startMidClipSources()` after cleanup. The handler is removed independently of `setLoop(false)` for defense-in-depth — `stop()` must be self-contained.

## MidiToneTrack (MIDI Playback)

**Location:** `src/MidiToneTrack.ts`

**Architecture:** Always creates both melodic (`PolySynth<Synth>`) and percussion synths. Per-note routing uses `MidiNoteData.channel` — channel 9 → percussion, others → melodic. This enables flattened tracks (mixed channels) to play correctly.

**Percussion synths:** `PolySynth<MembraneSynth>` (kick, tom), `PolySynth<MetalSynth>` (cymbals/hi-hats), `NoiseSynth` (snare, monophonic with try-catch). PolySynth wrappers are required because `MembraneSynth` and `MetalSynth` extend `Monophonic` — rapid notes (e.g., 953 hi-hat hits) throw "Start time must be strictly greater" and go silent without polyphony.

**PolySynth voice options:** `new PolySynth(MembraneSynth, { pitchDecay, octaves, envelope })` passes the voice's options directly — Tone's PolySynth maps its second argument to the options of the voice class given first. Nesting them as `{ voice, options }` leaves the voice on its defaults (#1306).

**PolySynth calling convention:** Wrapping a monophonic synth changes the API — `MetalSynth.triggerAttackRelease(duration, time, velocity)` becomes `PolySynth<MetalSynth>.triggerAttackRelease(note, duration, time, velocity)`. Missing the note arg passes duration as frequency (e.g., 0.06 Hz = inaudible).

**A MIDI clip is a window on its notes.** `MidiClipInfo.offset` / `duration` select the part of `notes` the clip plays; a split gives both halves the whole list. Both paths that start notes keep to the window: the `Part` events (filter + clamp in the constructor) and `startMidClipSources` (playback starting inside a clip, a loop wrap, `resumeTrackMidPlayback`) read the one list `scheduleClipNotes` makes (`src/midiPart.ts`, with `noteInWindow`). Same in `SoundFontToneTrack`.

**Test mocking:** `src/__tests__/MidiToneTrack.test.ts` uses a `polySynthCallCount` counter in the PolySynth mock to differentiate melodic (first call) from percussion synths (subsequent calls). Reset in `beforeEach`.

## Tone.js Type Gotchas

**Gain generic mismatch:** `Volume.input` is `Gain<"decibels">` but plain `Gain` import defaults to `Gain<"gain">`. Accessing native input requires double cast: `(this.volumeNode.input as unknown as Gain).input`.

**`Gain.input` is already `GainNode`** — Unlike `Volume.input`, plain `Gain.input` is typed as `GainNode` directly. No cast needed (e.g., `_masterTap.input` returns `GainNode`).

**`ContextOptions.latencyHint` is typed category-only** — Tone 15's runtime forwards numeric seconds to the native AudioContext constructor unchanged; cast `as AudioContextLatencyCategory` when passing a number.

## Global AudioContext Pattern

**Implementation:** Recording and playback use a global shared AudioContext (same as Tone.js).

**Location:** `getGlobalAudioContext()` from `src/audioContext.ts`

**Critical:** Context must be resumed on user interaction via `resumeGlobalAudioContext()`

**Rule:** Always use `getGlobalAudioContext()` — never `new AudioContext()`. Firefox blocks AudioContexts created before user gesture. The global context is shared with Tone.js and properly resumed via `Tone.start()` on first play. This applies to SoundFont loading, recording, monitoring, and any feature needing audio processing.

**SoundFontCache uses OfflineAudioContext by default:** The `context` constructor arg is optional. When omitted, `SoundFontCache` creates an `OfflineAudioContext(1, 1, 44100)` — sufficient for `createBuffer()` and doesn't trigger Firefox's autoplay block. Only pass a real AudioContext if you need the buffers connected to live audio output (which SoundFontCache doesn't). `SoundFontCache.fromUrl(url, { context?, signal?, stallTimeout? })` is the preferred construction path (it and `load(url, { signal, stallTimeout })` fetch with core's `fetchArrayBuffer`: a SoundFont that receives no data for 30 s rejects with a `TimeoutError`, and a failed `load` keeps the previous font) — it resolves only after fetch+parse, so an unloaded cache can't reach `createToneAdapter`/`setSoundFontCache`.

## Tone.js Initialization

**Critical:** Call `await Tone.start()` after user interaction and before `Tone.now()`.

Without `Tone.start()`, `Tone.now()` returns null → RangeError in scheduling.

**Safari Latency:** `TonePlayout.init()` already calls `await start()`. Do NOT call `await toneStart()` separately in play handlers — the redundant await adds ~2 seconds of latency on Safari.

**Master volume:** Uses Web Audio standard 0-1.0 range (not 0-100).

## Native AudioParam Behind a Tone `Gain` (no `_param`)

**Pattern:** to apply a value with `setValueAtTime` even while the AudioContext is suspended (the Tone.js Signal wrapper doesn't propagate until the context resumes — Tone.js #1418), write the native param through PUBLIC API: `gain.input.gain`. A Tone `Gain`'s `input` is its native `GainNode`, so `gain.input.gain` is the same object as the private `gain.gain._param` (verified in a browser on Tone 15.1.22 and 15.5.66, both context modes).

**Used in:** `setMute()` in `ToneTrack`, `MidiToneTrack` and `SoundFontToneTrack` (mute must take effect immediately, e.g. solo muting before the first play), and the clip fade gain in browser's `useExportWav`. Follow the native write with `gain.gain.value = v` so Tone's own Param state agrees.

**`getUnderlyingAudioParam(signal)` (`fades.ts`) reads the private `_param`.** Nothing calls it; it stays exported, marked `@deprecated`. Don't add new callers — a `Signal` that is not a `Gain`'s param is the only case with no public route.

## SoundFont Playback (SoundFontToneTrack)

**Location:** `src/SoundFontToneTrack.ts`, `src/SoundFontCache.ts`

**Architecture:** Opt-in replacement for `MidiToneTrack`. When `soundFontCache` is provided to `TonePlayoutAdapter`, MIDI clips route to `SoundFontToneTrack` instead of `MidiToneTrack`. Falls back to PolySynth when no SoundFont loaded.

**One conversion and one scheduler for MIDI:** `midiTrackParts` (clips with notes, SoundFont or synths, program, percussion) serves playback and the MIDI of an export. `scheduleClipNotes` (`src/midiPart.ts`) makes the `Part` of both track classes and drops a second firing of one note at one time: in an offline render Tone 15.1 emits a tick on the edge of a 128-frame block twice (in a throwaway probe 64 notes gave 67 at 48 kHz, and 64 at 44.1 kHz or on Tone 15.5.85; `e2e/midi-export.spec.ts` covers 48 kHz), so do not make a `Part` for notes elsewhere. `soundingNotes` says when each note is heard and `midiRingEnd` when the last one has faded out; the release times are those of the voices (`synthReleaseSeconds`, `soundFontRingSeconds`).

**The MIDI of an export (`adapter.prepareMidiRender`, `src/midiRender.ts`):** the voices the track was built with (`_midiTrackBuild`), at unity and with `preFaderDestination`, on an `ExportOfflineContext` of their own; both editors get the finished buffer. The voices are not built into a context the caller supplies: that fails in Firefox, where Tone runs on standardized-audio-context and does not take dawcore's native `OfflineAudioContext`. `buildVoices` holds Tone's global context without an `await`, so neither playback nor another export's build can land on it; the track classes keep the raw context they were made on, since the live one is global again when the notes fire. A render skips to the earliest note that still sounds in the window, and it sounds as in a render from 0 (`e2e/dawcore-midi-export.spec.ts`): the context starts on a 128-frame block, where the clock and the audio nodes compute, and the Transport on a whole tick, since a `Part` rounds its notes to ticks, and a little early, as the context's clock is: at 48 kHz every tick is a whole sample, and a rounding error in its time would start the note a sample later in one render and not in the other. The Transport is twice as early as the clock (`EARLY_SAMPLES`, a thousandth of a sample): as early as each other, a note on the edge of a block ties with the clock's tick there, and rounding decides whether it starts on that edge or the next. SoundFont notes then have the same samples. The synths' oscillators need not, between renders that start at another place: in Chromium some notes start a sample apart (none in a melody of one voice, about 6 percent of the notes in chords; the scheduled times are the same in both renders, so the difference arises in the browser), and in Firefox a hi-hat (`MetalSynth`) can have other phases. In every export a synth voice that starts between two block edges starts with the next one, up to 128 samples late: Tone starts no oscillator before the clock's time. A track whose synths run out of voices (32 notes at once) is rendered from 0: which note is left out depends on every note before it. The noise of the snare starts at a random place, so no two renders of it are equal. The buffer is mono unless a voice in it is stereo (the snare, a stereo sample).

**Late load / swap (`ToneAdapter.setSoundFontCache`):** `createToneAdapter` returns `ToneAdapter` (extends engine `PlayoutAdapter`) with `setSoundFontCache(cache | undefined)`. The adapter snapshots its tracks (`_currentTracks`, kept fresh by the volume/mute/solo/pan setters via immutable copies) and records what each MIDI track was built with (`_midiTrackBuild: Map<trackId, SoundFontCache | null>`). A swap rebuilds only MIDI tracks whose _effective_ routing (`cache?.isLoaded ? cache : null`) differs from their build record — the guard compares against what each track was built with, not against the previous `setSoundFontCache` argument, because the same cache object flips `isLoaded` after a late `load()`. Per-track try/catch isolates Tone.js graph failures (warn + continue); calling with an unloaded cache warns and leaves routing unchanged. Audio tracks are untouched; `resumeTrackMidPlayback` handles swap-during-playback. `isToneAdapter(adapter)` (exported from playout) is the capability guard for narrowing a generic `PlayoutAdapter` before calling `setSoundFontCache` — a structural check, exported for external callers. Browser's `useToneAdapter` calls `setSoundFontCache` on the `ToneAdapter` it made itself, so it needs no guard.

**Audio graph per note:**

```
AudioBufferSourceNode (native, one-shot, pitch-shifted via playbackRate)
  → GainNode (native, per-note ADSR volume envelope)
  → inputGain (Tone.js, shared per-track) → [effects, pre-fader]
  → Volume → pan stage (core `createPanStage`) → muteGain → destination
```

**SoundFontCache:** Fetches SF2 URL → parses with `soundfont2` library → caches `AudioBuffer` per sample index. `getAudioBuffer(midiNote, bank, preset)` returns `SoundFontSample` with `buffer`, `playbackRate`, loop points, and volume envelope. AudioBuffer is cached by sample index (shared across zones), but loop/envelope data is per-zone (extracted from generators on each lookup). Lazily converts `Int16Array` → `Float32Array` → `AudioBuffer` on first access.

**SF2 Pitch Resolution (critical gotcha):** Many SF2 files use the `OverridingRootKey` generator, NOT `sample.header.originalPitch`, for the actual root pitch. Using only `originalPitch` causes badly out-of-tune playback. Full generator chain:

1. `OverridingRootKey` generator (most specific, per-zone)
2. `sample.header.originalPitch` (sample header, skip if 255 = "unpitched")
3. Fallback to MIDI note 60 (middle C)
4. Tuning: `CoarseTune` (semitones) + `FineTune` (cents) + `pitchCorrection` (cents)
5. `playbackRate = 2^((midiNote - rootKey + coarseTune + (fineTune + pitchCorrection) / 100) / 12)`

**Per-note channel routing:** Same as MidiToneTrack — channel 9 → bank 128 (drums), others → bank 0 with `programNumber`. Works with flattened mixed-channel clips.

**SF2 Sample Looping:** `SampleModes` generator controls: 0=no loop, 1=continuous, 3=sustain loop. Loop points computed from `header.startLoop`/`endLoop` + coarse/fine generator offsets, converted to AudioBuffer-relative seconds. Web Audio's `source.loop`/`loopStart`/`loopEnd` handles both modes.

**soundfont2 library gotcha:** The `soundfont2` npm library already subtracts `header.start` from `startLoop`/`endLoop` during parsing — loop indices are already relative to `sample.data[0]`. Do NOT subtract `header.start` again when converting to seconds. Double-subtraction shifts the loop window to the wrong position, producing a buzzy saw-wave artifact. Local source available at `/Users/naomiaro/Code/soundfont2`.

**SF2 Volume ADSR Envelope:** Per-zone generators define attack/hold/decay (timecents → seconds via `2^(tc/1200)`), sustain (centibels attenuation → linear gain via `10^(-cb/200)`), and release (capped at 5s). Full envelope: silent → attack ramp → hold → decay to sustain → sustain until note-off → release ramp to 0.

**SF2 Non-Looping Sample Duration:** For `loopMode === 0` (percussion, piano, one-shots), use `buffer.duration / playbackRate` as effective note duration instead of MIDI note duration. MIDI percussion hits are often 0.06s but the sample needs to ring out fully. Looping samples (`loopMode === 1 or 3`) use MIDI note duration for note-off timing.

**Web Audio Automation Ordering:** `setValueAtTime` at note-off correctly cancels incomplete `linearRampToValueAtTime` ramps — do NOT use `Math.max(noteOff, envEnd)` to "fix" ordering. That extends every note to the full AHD phase length, breaking instruments with long decay (piano, strings).

**Envelopes are TRUNCATED at note-off.** Note duration is known at schedule time, so `triggerNote` emits only the envelope that actually plays: each phase clipped to note-off, ending with a partial ramp to `envelopeValueAt(noteOff)` (exported for tests; the partial ramp lies on the same decay line, so a note that outlives the decay schedules as the full envelope would). Do not schedule the full AHD and step to sustain at note-off: that holds the gain at PEAK for a whole staccato note (the decay ramp's endpoint sorts after note-off and never governs), then steps peak→sustain in one sample — an audible click (a step of 0.576 in a Chromium gain-curve capture; with truncation the largest sample step is 0.000026 across staccato/long/mid-attack/hold cases). Cross-browser — no `cancelAndHoldAtTime` needed.

**stopAllSources Pattern:** Only call `source.stop()`, never `source.disconnect()` before `stop()`. If `disconnect()` throws in a shared try-catch, `stop()` is skipped — leaving live sources running. The `onended` callback handles gainNode cleanup.

**Dependency:** `soundfont2` (MIT) in `package.json`. SF2 files have separate licenses — not bundled in npm package, users provide via URL.

## Incremental Track Updates

**`addTrackToPlayout()` helper:** Shared by `buildPlayout`, `adapter.addTrack()`, and `adapter.updateTrack()`. Handles audio clips, MIDI clips, and SoundFont routing.

**`adapter.addTrack(track)`:** Adds a single track to the existing playout. Playout is created eagerly, so `addTrack` works before `setTracks()`. Warns and returns if called after `dispose()`.

**`adapter.updateTrack(trackId, track)`:** For audio tracks, uses `ToneTrack.replaceClips()` which diffs clips and only reschedules changed ones. A MIDI track (`kind: 'midi'`) is always removed and re-added.

**`adapter.setTracks(tracks)`:** First call creates the playout via `buildPlayout`. Subsequent calls do incremental removal+re-add (no full dispose).

**`ToneTrack.replaceClips(newClips, newStartTime?, wraps?)`:** Diffs old vs new clips by buffer reference + timing + fades (`_clipsEqual`). Unchanged clips keep their active sources and Transport events — no audible interruption. Changed clips: fadeGainNode disconnected (silences source via broken audio path), new clip added. Updates `track.startTime` if the minimum clip position changed. `wraps` are the loop wraps `TonePlayout` keeps (`replaceTrackClips()` passes them). Without them, an edit while the end of a pass is still heard takes the Transport's position less the lookahead, a place in front of the loop, and the new clip starts there instead of at the end of the pass.

- **`replaceClips` force-reschedules on startTime change** — The diff uses relative `ClipInfo.startTime` values. When `track.startTime` shifts (e.g., moving the first clip), clips with unchanged relative positions would keep stale Transport events at old absolute times, so `newStartTime !== old startTime` skips the diff and reschedules all clips.
- **`skipAdapter` on `moveClip`/`trimClip`** — Engine's `moveClip(clipId, delta, skipAdapter=true)` updates internal state + emits statechange without touching the adapter. A custom drag that writes every pointer move uses it and calls `engine.updateTrack(trackId)` once on release; otherwise `replaceClips` runs every frame, creating ghost audio from stale Transport events. (dawcore and React drags preview instead and call `moveClip` / `trimClip` once on release.)
- **`engine.getClipBounds(clipId)`** — Returns `{ offset, duration, start, sourceDuration }` (seconds) or null. Used by dawcore's trim handler to snapshot clip bounds at drag start for peak re-extraction.

**`ToneTrack.addClip(clipInfo)` / `removeScheduledClip(index)`:** Granular clip-level methods. `addClip` creates fadeGainNode + Transport.schedule. During playback `replaceClips` starts a new clip by hand when the position is inside it or its event may be behind it already.

**lookAhead compensation:** New sources in `replaceClips` and `resumeTrackMidPlayback` start at the audible position, not the Transport's (which is lookAhead ahead of what the listener hears), once for each pass that is still to be heard (`runningStretches(wraps)`), and both positions come from ONE reading of the clock (`runningPosition()`, which it calls): `transport.seconds` and `context.currentTime` read one after the other can be a render block apart. This overlaps with the old source's remaining buffered audio for a seamless transition.

**Testing:** `src/__tests__/ToneTrack.test.ts` — tests replaceClips diff, mid-clip restart, lookAhead compensation, buffer reference equality.

## Firefox Compatibility (standardized-audio-context)

**Problem 1: AudioListener Error**
Firefox throws `"param must be an AudioParam"` when Tone.js initializes because Firefox's `AudioListener` implementation differs from Chrome/Safari.

**Problem 2: AudioWorkletNode Error**
Firefox throws `"parameter 1 is not of type 'BaseAudioContext'"` when creating `AudioWorkletNode` with a native `AudioContext`.

**Root Cause:** Both issues stem from using native `AudioContext` instead of `standardized-audio-context` which normalizes browser differences.

**Solution:** Use Tone.js's `Context` class directly. It wraps `standardized-audio-context` and provides cross-browser compatible methods:

```typescript
// src/audioContext.ts
import { Context, setContext } from 'tone';

export function getGlobalContext(): Context {
  if (!globalToneContext) {
    globalToneContext = new Context();
    setContext(globalToneContext);
  }
  return globalToneContext;
}
```

**Recording/Monitoring:** nodes come from the Tone.js Context; the worklet module is loaded on its raw context:

```typescript
// packages/recording/src/hooks/useRecording.ts
import { getGlobalContext } from '@waveform-playlist/playout';
import { addRecordingWorkletModule } from '@waveform-playlist/worklets';

const context = getGlobalContext();

// Not Tone's context.addAudioWorkletModule(): it caches one promise per
// context and skips every URL after the first.
const rawCtx = context.rawContext as AudioContext;
await addRecordingWorkletModule((url) => rawCtx.audioWorklet.addModule(url));

const source = context.createMediaStreamSource(stream);
const workletNode = context.createAudioWorkletNode('recording-processor', options);
```

**Key Files:**

- `src/audioContext.ts` - Context management (`getGlobalContext()`)
- `packages/recording/src/hooks/useRecording.ts` - Uses Tone.js Context methods
- `packages/recording/src/hooks/useMicrophoneLevel.ts` - Uses Tone.js Context methods

**References:**

- [Tone.js Issue #681](https://github.com/Tonejs/Tone.js/issues/681) - AudioListener Firefox error

## Tone.js Panner Stereo Downmix Gotcha

`new Panner(pan)` defaults to `channelCount: 1` + `channelCountMode: "explicit"` — a forced stereo→mono downmix at 1/√2 before panning. Track signal paths do not use `Panner` (see "Pan stage" above); the gotcha applies to any `Panner` you create yourself, e.g. as an effect.

`ToneTrackOptions.panLaw` (callers pass `trackPanLaw(track)` from core) is the pan LAW of core's `createPanStage`. MidiToneTrack/SoundFontToneTrack pass `'mono'` (mono voices). A law that is not `'mono'` or `'stereo'` throws from core's stage, and before anything is made or changed: `ToneTrack`'s constructor builds the stage before its Tone nodes, and `TonePlayout.replaceTrackClips` sets the law before it replaces the clips; a missing or `null` law is the mono law for a new track and "leave it" for `replaceTrackClips`.

## Native AudioContext for sampleRate Control

**`configureGlobalContext({ nativeAudioContext: true })`** creates the global context around a native `AudioContext` — required for WAM 2.0 plugin hosting (WAM worklets subclass the native `AudioWorkletNode` and cannot join a standardized-audio-context graph). In native mode, `sampleRate` IS honored (passed to the native constructor).

**Fallback on Firefox:** Firefox lacks the AudioListener AudioParams (`positionX`/`Y`/`Z` etc.) — Tone's `Listener` wraps them eagerly at `context.initialize()` and throws "param must be an AudioParam" when they're undefined (Tone.js #681). `supportsNativeContextMode()` feature-detects exactly this and falls back to the standardized-audio-context default with a `[playout]` warning; `isNativeGlobalContext()` reports the live mode.

**Default path (no option):** standardized-audio-context. `sampleRate` (and `latencyHint`) are passed to `new Context({...})`; Tone 15.1.22 drops `sampleRate` there (context runs at the hardware rate, mismatch warning), Tone 15.5.x honours it (measured: request 44100 on 48000 hardware → 48000 + warning on 15.1.22, 44100 and no warning on 15.5.66). 15.1.22's `ContextOptions` type has no `sampleRate`, so the options object is typed loosely — it must compile against both lines. With pre-computed peaks, a sample-rate mismatch warns; the React editor still draws the peaks, scaled to the context's rate (browser's `extractClipPeaks`).

## Context Singleton Warning

**`getGlobalContext()` replaces Tone's default context.** Any Tone.js node created via `getContext()` BEFORE `getGlobalContext()` first runs will be on a different (orphaned) audio graph. This affects hooks that run on mount (useEffect with `[]` deps) — they may capture the default context before audio init. Always import and use `getGlobalContext()` for nodes that must be in the playback signal path.

## Two Tone.js lines

npm `latest` is 15.1.22; `next` is the 15.5.x prerelease line (the internals below were checked on 15.5.66). Both satisfy the `tone ^15.0.0` peer range. Stable is the default (lockfile, website, examples); `next` is supported and tested — a deliberate exception to the "latest stable only" upgrade rule, because Tone's stable line is effectively frozen.

**CI:** the `tone-next` job in `.github/workflows/ci.yml` overrides `tone` to the `next` dist-tag (`pnpm.overrides`), then builds (type-checks every package against its types) and runs the unit tests. Almost every playout test mocks `tone`, so the job's real runtime signal is `src/__tests__/toneInternals.test.ts`: it reads the INSTALLED build's source and asserts the private fields below still exist. `next` is a moving tag — a red `tone-next` job on an unrelated PR means upstream changed something; read the diff before touching the test.

**To test a Tone line locally:** add `"tone": "next"` to `pnpm.overrides` in the root `package.json`, `pnpm install --no-frozen-lockfile`, `pnpm build`, then tests/e2e/probes; undo with `git checkout package.json pnpm-lock.yaml && pnpm install --frozen-lockfile`. Check `readlink packages/playout/node_modules/tone` to see which build is linked, and restart any Vite example server with `--force` (the dep cache keeps the old build).

**A change that relies on what a Tone class does in its constructor is run on both lines in a browser before the PR opens.** The lines differ in ways the mocked unit tests of the `tone-next` job cannot see: "has a `start()` method" means "needs `start()` called" for the 20 built-in effects on 15.1.22 but not on 15.5.73, where `Phaser` inherits `start()` from a new `LFOStereoEffect` and still starts itself, so a second start throws. For a browser run on `next` no build is needed: the override and `pnpm install --no-frozen-lockfile`, then a Vite example server with `--force` and a probe that imports package source through `/@fs/`. Then pin the assumption with a source-reading test (`toneInternals.test.ts` here, `toneLfoEffects.test.ts` in browser).

**Private internals, checked against the 15.5.66 source and in a browser:**

| Internal                                                      | Used for                                                                              | On 15.5.66                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `transport._clock._lastUpdate`                                | `TonePlayout.play()` advances it past the stop/start gap (ghost ticks, Tone.js #1419) | Still a plain number field and `_loop()` still starts from it — KEEP. Upstream added its own flush in `Clock.start()`, but only for a start time already in the past (`_lastUpdate < time <= now()`); a start scheduled ahead of `now()` does not take that path. In `debug/tonejs/transport-loop-wrap-1419.html` (one run per build, headless) 15.1.22 shows the stale ticks after a restart (26, 27, then back to 19) and 15.5.66 does not (19 upward) — so the workaround may be unnecessary on 15.5.x, but it must stay while 15.1.x is supported, and it is the ONE private field playout still writes. |
| `signal._param`                                               | nothing (Tone.js #1418 is worked around through public API)                           | Not used on either line: mute and export fades write `gain.input.gain` (see "Native AudioParam Behind a Tone `Gain`" above). `getUnderlyingAudioParam` stays exported but deprecated.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `Gain.input`, `Volume.input.input`                            | native → Tone connections (clip sources, effects return)                              | `Gain.js` and `Volume.js` are byte-identical to 15.1.22.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `Listener` wrapping `rawContext.listener.positionX…` eagerly  | why `supportsNativeContextMode()` falls back on Firefox (Tone.js #681)                | Still eager (class renamed `ListenerInstance`) — KEEP the feature detection.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `rawContext._nativeAudioContext` (standardized-audio-context) | `browserOutputLatency()`: the browser's output latency on the default context         | The same value as a native context's on 15.1.22 and 15.5.87 (Chromium, Firefox, WebKit, headless). Gone: the latency reads 0, silently. KEEP                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Measured on 15.5.66 in Chromium, both context modes: the pre-fader probes (fader ratio through a compressor 0.250 live and offline, mono pass-through level 1.000, left-only effect stays left-only), and the Playwright suite. Not checked: Firefox and Safari (only Chromium is installed for Playwright on the dev machine).

`standardized-audio-context` is the same dependency range on both lines, so the locked `StereoPannerNode` channel mode (why tracks use a gain-matrix pan stage) is the same on both.
