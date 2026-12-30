# How the Transport Works

This document explains the architecture and scheduling model of `@dawcore/transport` — a native Web Audio transport that replaces Tone.js for multi-track audio playback.

## Why Replace Tone.js?

Tone.js is excellent for synthesizers and musical applications, but its Transport layer causes issues for multi-track audio editors:

| Problem                   | Root Cause                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------ |
| Can't set sample rate     | Tone.js 15.1.22 doesn't pass `sampleRate` to `standardized-audio-context`            |
| Firefox AudioParam errors | `standardized-audio-context` wrapping breaks native `AudioParam` identity            |
| Ghost tick bugs           | Stale `Clock._lastUpdate` fires callbacks at wrong positions after stop/start cycles |
| No metronome              | Must be built from scratch outside Tone.js                                           |
| No latency hint control   | Can't pass `latencyHint: 0` through Tone.js Context                                  |

This transport uses native Web Audio exclusively, receiving the `AudioContext` from the consumer. No wrapping, no intermediary libraries.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                        Transport                             │
│                    (top-level orchestrator)                   │
│                                                              │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Core Layer                                           │   │
│  │  ┌─────────┐  ┌───────────┐  ┌─────────┐            │   │
│  │  │  Clock   │  │ Scheduler │  │  Timer  │            │   │
│  │  │ elapsed  │  │  sliding  │  │ Worker  │            │   │
│  │  │  time    │  │  window   │  │  loop   │            │   │
│  │  └─────────┘  └───────────┘  └─────────┘            │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Timeline Layer                                       │   │
│  │  ┌──────────────┐  ┌──────────┐  ┌──────────┐       │   │
│  │  │ SampleTimeline│  │ TempoMap │  │ MeterMap │       │   │
│  │  │ samples↔secs  │  │ tick↔sec │  │ time sig │       │   │
│  │  └──────────────┘  └──────────┘  └──────────┘       │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Audio Layer                                          │   │
│  │  ┌────────────┐  ┌────────────────┐  ┌──────────────┐│   │
│  │  │ ClipPlayer │  │MetronomePlayer │  │CountInPlayer ││   │
│  │  │ source mgmt│  │beat-grid clicks│  │pre-roll      ││   │
│  │  └────────────┘  └────────────────┘  └──────────────┘│   │
│  │  ┌──────────┐  ┌──────────────┐                      │   │
│  │  │TrackNodes│  │ ClickSounds  │                      │   │
│  │  │signal    │  │ synthesized  │                      │   │
│  │  │chains    │  │ defaults     │                      │   │
│  │  └──────────┘  └──────────────┘                      │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  MasterNode  →  AudioContext.destination              │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

Each layer is independently testable. The core layer knows nothing about audio. The timeline layer knows nothing about scheduling. The audio layer implements the scheduler's listener contract.

## The Scheduling Model

### The Core Loop

Every timer tick (25 ms, from a Web Worker):

```
Timer (Worker setTimeout, 25 ms) → reads Clock.getTime() (seconds derived from the clock's frame position; context readings are snapped to the 128-frame render lattice) → Scheduler.advance(currentTime)
```

The scheduler maintains a **sliding window** that expands forward as time advances. It only generates events for the _new_ portion of the window (tracked by `rightEdge`), preventing duplicate work.

### Lookahead Window

The scheduler runs 200ms ahead of real-time audio. This means:

1. At clock time `T`, the scheduler generates events up to `T + 200ms`
2. Events are scheduled on the audio hardware with precise `AudioContext.currentTime` timestamps
3. The 200ms buffer absorbs tick jitter from the Worker timer (25 ms cadence; rAF is never used — it stops in hidden tabs, Worker timers do not)

### Listener Contract

`ClipPlayer`, `MetronomePlayer`, and `CountInPlayer` all implement the same interface:

```typescript
type Tick = number & { readonly [__tick]: never }; // branded — zero runtime cost
type Sample = number & { readonly [__sample]: never };

interface SchedulerEvent {
  tick: Tick; // integer tick position on the timeline
}

interface SchedulerListener<T extends SchedulerEvent> {
  generate(fromTick: Tick, toTick: Tick): T[];
  consume(event: T): void;
  onPositionJump(newTick: Tick): void;
  silence(): void;
}
```

`Tick` and `Sample` are branded types that prevent accidentally passing seconds where ticks or samples are expected. They are plain `number` at runtime — the brand exists only at compile time. Conversion functions are the canonical producers: `Transport.timeToTick()` returns `Tick`, `secondsToSamples()` returns `Sample`; core's `TempoMap` counts in plain numbers. Tests use `as Tick` / `as Sample` casts for literal values.

- **`generate()`** — Produce events for a tick window `[fromTick, toTick)`. Called by the scheduler when the window expands. Each listener converts ticks to its native unit internally (MetronomePlayer stays in ticks, ClipPlayer converts to seconds).
- **`consume()`** — Realize an event — create `AudioBufferSourceNode`, connect to audio graph, call `source.start()`. Each listener converts `event.tick` → seconds → audio time internally.
- **`onPositionJump()`** — Position discontinuity (seek, loop wrap, resume from pause). ClipPlayer stops active sources at the context time the new position is heard (now for a seek, the loop's end for a wrap) and creates mid-clip sources for clips spanning the new position. MetronomePlayer is a no-op (clicks are short one-shots that finish naturally).
- **`silence()`** — Emergency stop. Kill all active audio immediately.

### Generate-Once Scheduling

A clip is only scheduled when its start tick falls within the scheduling window `[fromTick, toTick)`. Once an `AudioBufferSourceNode` is created, it plays for its full duration — the scheduler doesn't re-generate for it.

Clips that started in a previous window are already playing. Mid-clip playback (seek, loop, resume) is handled by `onPositionJump()`, which creates new sources at the correct buffer offset.

This prevents the stacking bug where duplicate sources accumulate and volume ramps uncontrollably.

## Two Clock Spaces

The transport operates in two time coordinate systems:

| Space                 | Example          | Used For                                   |
| --------------------- | ---------------- | ------------------------------------------ |
| **Transport time**    | 0.0, 0.5, 1.0... | Timeline position (seconds from start)     |
| **AudioContext time** | 100.5, 101.0...  | Hardware scheduling (`source.start(when)`) |

`Clock.toAudioTime(transportTime)` converts between them. It is anchor-based: the clock captured the snapped context frame when the current run started, and never re-reads `currentTime` while running (see the Clock section of CLAUDE.md):

```
running: audioContextTime = (contextFrameAtAnchor + (transportTime × rate − positionAtAnchorFrames)) / rate
stopped: the same formula with the current snapped context frame as the anchor — what start() is about to capture
```

This conversion happens inside `consume()` — events carry transport time, and the player converts to AudioContext time right before scheduling the `AudioBufferSourceNode`.

## Dual Timeline

Audio clips and music events live in different coordinate spaces:

- **SampleTimeline** — The loop region and the playhead can be given in samples at the timeline's rate, typed as `Sample`. An audio clip holds seconds (`start`, `duration`, `offset`), which do NOT change when tempo changes. Also converts between ticks and samples via TempoMap (`ticksToSamples()` / `samplesToTicks()`).
- **TempoMap** — Converts between ticks and seconds. It is core's, and its ticks are plain numbers. Supports tempo changes at arbitrary tick positions with cached cumulative seconds for O(log n) lookups.
- **MeterMap** — Time signature entries at tick positions. Determines beat unit (from denominator) and bar length (from numerator). See Meter Map section below.

The scheduler works in integer ticks — `advance()` converts Clock seconds → ticks via TempoMap at entry. MetronomePlayer receives ticks directly; ClipPlayer converts ticks to seconds via TempoMap.

## Tempo Automation

TempoMap entries carry an `interpolation` field describing how to arrive at this entry from the previous:

- **`'step'`** (default) — Instant jump. Constant BPM within the segment. Simple formula: `seconds = ticks * 60 / (bpm * ppqn)`.
- **`'linear'`** — Linear ramp from previous BPM to this BPM. Uses exact logarithmic integral: `seconds = (T * 60 / (ppqn * deltaBpm)) * ln(bpmAtTick / bpm0)`. Inverse uses exponential — both closed-form, zero approximation error.
- **`{ type: 'curve', slope }`** — Möbius-Ease curve. `slope` controls shape (0–1 exclusive): below 0.5 = concave (slow start, fast end), 0.5 = linear, above 0.5 = convex (fast start, slow end). Both tick→seconds and seconds→ticks are exact closed forms (the curve is `A + B·e^(c·x)`, whose reciprocal has an analytic antiderivative that also inverts algebraically); the only error is floating-point rounding, independent of segment length.

`getTempo(atTick)` returns the interpolated BPM at any position within a ramp. The `secondsAtTick` cache on each entry accounts for the interpolation type of that segment, so O(log n) lookup still works.

The first entry is always `'step'` — there is no previous entry to ramp from.

## Meter Map

The transport maintains two independent musical maps:

- **TempoMap** — maps ticks to seconds. Answers "how many seconds is beat N?"
- **MeterMap** — maps ticks to bar/beat structure. Answers "what bar is tick N in, and how many beats per bar?"

These are intentionally separate. A tempo change does not affect bar numbering; a meter change does not affect the tick→second conversion. Each concern owns its own sorted entry list with O(log n) lookup.

### MeterMap Entry

```typescript
{
  tick: number;
  numerator: number;
  denominator: number;
  barAtTick: number;
}
```

`barAtTick` is cached at insertion time by accumulating bar counts from all preceding entries. This makes `barToTick(n)` and `tickToBar(t)` both O(entries) with no per-query accumulation.

### Beat Unit

The denominator controls how many ticks constitute one beat:

```
ticksPerBeat = ppqn * (4 / denominator)
```

A denominator of `4` gives a quarter-note beat (standard). A denominator of `8` gives an eighth-note beat — useful for compound meters where the pulse is felt in eighth notes.

### Bar Boundary Constraint

`setMeter(numerator, denominator, atTick)` throws, changing nothing, when `atTick` is not on a bar line of the meter there: a meter change never starts mid-bar, so bar numbers stay whole. A change at or before an existing entry, and `removeMeter`, keep every later entry at its bar number: its tick is recomputed from the bars before it (a 7/8 at bar 3 stays at bar 3 when the opening 4/4 becomes 3/4). The meter itself follows core's rule (`meterProblem`).

### MetronomePlayer Integration

`MetronomePlayer.generate(fromTick, toTick)` receives ticks directly from the Scheduler and walks the beat grid. For each beat tick, it queries `MeterMap.getMeter(tick)` to determine:

1. The beat unit duration (ticks per beat → seconds via TempoMap)
2. Whether this beat is beat 1 of a bar (→ accent click) or an inner beat (→ normal click)

This means the metronome correctly accents bar 1 regardless of meter changes mid-session.

## Audio Signal Chain

Each track has an independent signal chain:

```
clip AudioBufferSourceNode
          ↓
    GainNode (per-clip gain + fades)
          ↓
    GainNode (track input, unity)
          ↓
    [effects insert] ← connectTrackEffects(trackId, input, output)
          ↓
    GainNode (track volume)
          ↓
    pan stage (2×2 gain matrix, createPanStage from core)
          ↓
    GainNode (mute: 0 or 1)
          ↓
    MasterNode (master volume)
          ↓
    AudioContext.destination
```

Key design choices:

- **Separate mute GainNode** — Volume and mute are independent. Unmuting restores the original volume.
- **Gain-matrix pan stage, not a `StereoPannerNode`** — A `StereoPannerNode` picks its pan law from the layout it receives, which behind a pre-fader insert is the effects chain's output: a stereo effect on a mono track would be ~3 dB louder at centre. The stage (explicit-stereo input gain → splitter → four gains → merger) implements the same two laws but takes the law from the track (`trackPanLaw(track)` from core: the track's own `panLaw`, else the law of its clips), and always passes stereo through. `setTrackPanLaw` switches it without touching the clips (#684).
- **Pre-fader effects insert** — `connectEffects(input, output)` routes the track input through any `AudioNode` chain and returns it ahead of the volume stage, without the transport knowing what's in it. The fader, pan and mute act on the processed signal, so the fader never changes how hard a level-dependent effect works.

## Playback Lifecycle

### Play

1. Seek clock to `startTime` (if provided)
2. Start clock (captures the snapped context frame as the anchor)
3. Reset scheduler to current position
4. Call `clipPlayer.onPositionJump()` to create mid-clip sources, and advance the scheduler once for what starts right here
5. Start the Worker timer loop

### Pause

1. Stop timer
2. Stop clock (accumulates elapsed time)
3. Silence all listeners (stop active sources)
4. Position is preserved — next `play()` resumes from here

### Stop

1. Stop timer
2. Reset clock (elapsed time → 0)
3. Reset scheduler
4. Silence all listeners

### Seek During Playback

1. Stop timer
2. Silence all listeners
3. Seek clock to new position
4. Start clock
5. Reset scheduler to new position
6. Call `clipPlayer.onPositionJump()` for mid-clip sources, and advance the scheduler once
7. Restart timer

No count-in: it belongs to `play()`. During a count-in, `seek()` cancels it and leaves the transport stopped at the new position.

### Moved End (`setPlayEnd`)

Nothing starts again; the clock and the timer go on.

1. An end at or before the position: `stop()`, then `ended`
2. The scheduler and the clip player take the new end: sources already started stop there (`source.stop(at)`), or at the end of their clip when there is no end
3. A nearer end: clips and clicks already scheduled at or past it are dropped, and the scheduler's cursor goes back to it
4. Advance the scheduler once, since the old end may be nearer than the next timer tick

During a count-in only the end is taken over, and the count-in goes on. With a loop wrap scheduled and not heard yet, everything is scheduled again from the position. While stopped or paused it does nothing.

### Loop

The scheduler detects when the lookahead window (in ticks) crosses `loopEnd`:

1. Generate events up to `loopEnd` (a clip that runs past it keeps its whole length: the jump in step 3 stops it at the boundary, and it plays on if the loop is switched off or moved first)
2. Move the clock (`Clock.shift()`, which keeps the anchor) to `loopStart - timeToBoundary` where `timeToBoundary = loopEnd - clockTime` in seconds. This offset ensures post-wrap events schedule at the boundary's audio time, not at "now" (the advance runs ahead of real time by the lookahead)
3. Call `onPositionJump(loopStart)` on all listeners, after the clock has moved, so that what they do is timed for the boundary — ClipPlayer tells its sources to stop there and creates mid-clip sources that start there; MetronomePlayer is a no-op (clicks finish naturally)
4. Continue generating from `loopStart` to fill remaining lookahead — events use the adjusted clock so `toAudioTime()` maps correctly
5. Handles multiple wraps per advance for loop regions shorter than the lookahead
6. `getCurrentTime()` stays in the pass that is heard until the wrap is: it reads the clock through the wraps not heard yet

Playback that is at or past `loopEnd` goes on without looping.

## Count-In (Pre-Roll)

When count-in is enabled, pressing play triggers audible metronome clicks for a configurable number of bars before audio playback begins. The timeline holds at the play position during count-in.

### Count-In Architecture

CountInPlayer implements `SchedulerListener<CountInEvent>` — same contract as ClipPlayer and MetronomePlayer. It is a **temporary** listener, added to a **dedicated count-in scheduler** only during the pre-play phase.

**Dedicated tick space:** The count-in scheduler operates in its own coordinate system starting at tick 0, with a dedicated `TempoMap` locked to the BPM at the play position and a dedicated `MeterMap` locked to the meter at the play position. Both prevent multi-tempo/multi-meter sessions from misinterpreting count-in ticks as main-timeline positions.

**Default click sounds:** `createDefaultClickSounds()` synthesizes sine wave AudioBuffers with exponential decay (accent: 1000 Hz/40ms, normal: 800 Hz/30ms); an `accentFrequency` or `normalFrequency` option that is not a finite number above 0 makes the default click, with a warning. Loaded in the constructor — both MetronomePlayer and CountInPlayer use them out of the box. `setMetronomeClickSounds()` overrides both.

### Count-In Lifecycle

1. `play()` checks if count-in should activate (`_countInEnabled`, mode, click sounds)
2. If yes:
   - Set `_countingIn = true`, `_playing = true`, store `_countInStartPosition`
   - Calculate `_countInDuration` (full bar duration in seconds)
   - Create dedicated TempoMap + MeterMap + Scheduler for the count-in
   - Configure `CountInPlayer` with beat count, click sounds, `onBeat` callback
   - Seek clock to 0, start timer — count-in scheduler generates beat events
3. Timer tick: advance count-in scheduler, check whether the bar ends within two timer intervals
4. Then (`_finishCountIn()`):
   - Remove CountInPlayer from scheduler (don't silence — clicks finish naturally)
   - Move the clock to `_countInStartPosition` less the time left until the bar ends, so that playback sounds on the bar; the position is held until then
   - Set `_countingIn = false` and `_awaitingBar = true`, reset the main scheduler, create mid-clip sources
5. First tick at or after the bar: emit `countInEnd` (a listener that pauses, stops or restarts ends it here), then `play`

A tick that comes only after the bar does both at once, and playback begins there.

**Cancel:** `stop()`, `pause()`, and `seek()` during count-in call `_cancelCountIn()` which silences clicks, drops the beats still to come, removes the listener, and resets state. No `countInEnd` event. `pause()` then puts the clock back at `_countInStartPosition`; `stop()` and `seek()` set it themselves.

**Events:**

- `countIn` — fires per beat with `{ beat: number, totalBeats: number }` for UI countdown
- `countInEnd` — fires at the first timer tick at or after the bar that ends the count-in; playback has begun on the bar, unless that tick came too late to schedule it there
- `ended` — a play reached its end, as given to `play(start, end)` or as moved by `setPlayEnd()`; the transport stops itself (`stop` then `ended`, so an `ended` handler may restart playback). Consumer stops emit only `stop`. `NativePlayoutAdapter` forwards `ended` to the engine's `onPlaybackEnded` hook.
- `discontinuity` — `{ seconds, shiftSeconds }`: the AudioContext's `currentTime` was read lower than before while playing. The clock held the position (`seconds` is what `getCurrentTime()` reports); outside a count-in the transport re-created every scheduled source from it (sources armed through the old anchor hold absolute context times and would have fired late by `shiftSeconds`), during a count-in it dropped the already-armed clicks. Defensive path; nothing for a consumer to do. With no subscriber the first occurrence is warned to the console, and `transport.rebaseCount` keeps the tally.

**Error surfacing (#636):** both schedulers are constructed with an `onError` handler that forwards `SchedulerListenerError` (a union on `phase`: `generate` with `fromTick`/`toTick`, `consume` with `event`, `positionJump` with `tick`; all with `listener` and `error`) to the transport `error` event, delivered on a microtask after the window completes (the subscriber check happens at delivery, so an unsubscribe or dispose in between falls back to the console). A failing `generate()` skips that listener for the window; a failing `consume()` skips that one event; a failing `onPositionJump()` skips that listener's jump without aborting the loop wrap. Nothing is retried. With no `error` subscriber the transport falls back to `console.warn`, once per listener and phase, so the failure is never silent. Invalid loop points (`setLoop`/`setLoopSeconds`/`setLoopSamples` with `enabled` and a non-finite, empty or inverted range) throw instead of warning — `NativePlayoutAdapter.setLoop` translates the engine's empty default region (`loopStart = loopEnd = 0`) to a disabled loop before it gets there.

**Why timer-driven, not callback-driven:** `onComplete` from `consume()` fires when the last beat is _scheduled_ in the lookahead window (~200ms before it plays). Transitioning then would start the metronome before the last count-in click is heard. The timer tick checks elapsed time against the full bar duration, placing the transition exactly at the bar boundary.

## Solo Logic

When any track is soloed, all non-soloed tracks are muted via `TrackNode.setMute(true)`. A track that is both explicitly muted AND soloed stays muted — explicit mute takes precedence.

## NativePlayoutAdapter

A thin bridge that implements the `PlayoutAdapter` interface from `@waveform-playlist/engine`. All methods delegate to the internal `Transport` instance.

```typescript
const adapter = new NativePlayoutAdapter(audioContext);

// All PlayoutAdapter methods work
adapter.setTracks(tracks);
adapter.play(0);
adapter.seek(5);

// Access Transport for features beyond PlayoutAdapter
adapter.transport.setMetronomeEnabled(true);
adapter.transport.connectTrackEffects('vocals', reverbNode, reverbNode);
```

The `transport` getter exposes the full Transport API for the metronome, count-in, and effects — features that don't exist in the `PlayoutAdapter` interface. Tempos and time signatures come from the arrangement of the engine that plays the adapter (`arrangement.setMusicalTime()`, which reaches it as `setMusicalTime()`). They are in beats, quarter notes from 0, and the transport works out its own ticks from them. When its `ppqn` cannot count the time signatures, the metronome and the count-in are in 4/4, with a warning. `transport.setTempo()` and `setMeter()` throw while it does.

## Testing

All layers are tested with mocked `AudioContext` — no real audio hardware needed:

- **Core** — Mock `audioContext.currentTime`, verify clock/scheduler/timer behavior
- **Timeline** — Pure math, no mocks needed
- **Audio** — Mock `createBufferSource()`, verify `start()` call arguments
- **Transport** — Integration tests combining all layers
- **Adapter** — Verify `PlayoutAdapter` contract compliance

```bash
cd packages/transport && npx vitest run
```
