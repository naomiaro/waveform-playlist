# @dawcore/transport

Native Web Audio transport for the dawcore family — multi-track scheduling, looping, tempo automation, time signatures, and metronome. No Tone.js, zero npm dependencies.

## Features

- **Native Web Audio** — No Tone.js, no `standardized-audio-context`. Direct `AudioContext` with full `sampleRate` and `latencyHint` control.
- **Sliding window scheduler** — Schedules audio 200ms ahead, driven by a Web Worker timer so playback keeps running in a hidden tab (rAF stops there; main-thread timers throttle).
- **Dual timeline** — Sample-absolute positions for audio clips, PPQN tick positions for metronome/MIDI.
- **Built-in metronome** — Beat-grid click scheduling with accent on beat 1. Default synthesized click sounds out of the box.
- **Count-in (pre-roll)** — Configurable bars of click sounds before playback begins. Beat-by-beat events for UI countdown.
- **Per-track signal chain** — clip sources → effects insert (pre-fader) → GainNode (volume) → pan stage (a gain matrix, not a `StereoPannerNode` — see [Panning](#panning)) → GainNode (mute) → master output.
- **Clip fades** — a clip's `fadeIn` / `fadeOut` (`{ duration, type? }`, seconds) play with their curve: `linear`, `logarithmic`, `sCurve` or `exponential` (none is `logarithmic`, core's `DEFAULT_FADE_TYPE`). Playback that starts inside a fade (play from a position inside the clip, a seek, a loop wrap) continues it, and a clip cut at the loop end keeps its fade-out at the clip's own end (it is not moved to the loop end).
- **Effects plugin hook** — `connectTrackEffects(trackId, input, output)` (pre-fader track insert) and `connectMasterOutput(node)` insert any `AudioNode` chain (Tone.js effects, WAM plugins, native nodes) per-track or on the master bus.
- **Type-safe coordinates** — Branded `Tick` and `Sample` types prevent accidentally passing seconds where ticks or samples are expected. Zero runtime cost.
- **PlayoutAdapter bridge** — `NativePlayoutAdapter` implements the `PlayoutAdapter` interface from `@waveform-playlist/engine`.

## Installation

```bash
npm install @dawcore/transport
```

One runtime dependency, installed automatically: `@waveform-playlist/core` (dependency-free itself; the transport uses its shared pan stage). When using `NativePlayoutAdapter` (bridge to `@waveform-playlist/engine`), install `@waveform-playlist/engine` alongside.

## Quick Start

### Standalone Transport

```typescript
import { Transport } from '@dawcore/transport';

const audioContext = new AudioContext({ sampleRate: 48000, latencyHint: 0 });
const transport = new Transport(audioContext, { tempo: 120 });

transport.setTracks([
  {
    id: 'drums',
    name: 'Drums',
    clips: [
      {
        id: 'clip-1',
        audioBuffer: drumBuffer,
        start: 0,
        duration: 1,
        offset: 0,
        sourceDuration: 1,
        gain: 1,
      },
    ],
    volume: 1,
    pan: 0,
    muted: false,
    soloed: false,
  },
]);

transport.play();
```

### With EditorEngine (dawcore)

```typescript
import { NativePlayoutAdapter } from '@dawcore/transport';

const audioContext = new AudioContext({ sampleRate: 48000 });
const adapter = new NativePlayoutAdapter(audioContext);

// Use as daw-editor's playout adapter
const editor = document.querySelector('daw-editor');
editor.adapter = adapter;

// Transport-specific APIs stay available on your adapter reference
adapter.transport.setMetronomeEnabled(true);
```

### Metronome

```typescript
const transport = new Transport(audioContext, {
  tempo: 120,
  numerator: 4,
  denominator: 4,
});

// Default click sounds are built in — just enable and play
transport.setMetronomeEnabled(true);
transport.play();

// Override with custom click sounds
transport.setMetronomeClickSounds(accentBuffer, normalBuffer);
```

### Count-In

```typescript
transport.setCountIn(true);
transport.setCountInBars(1); // 1–8 bars, default 1
transport.setCountInMode('always'); // 'always' | 'recording-only' (default: only while setRecording(true))

// Beat-by-beat events for UI countdown
transport.on('countIn', ({ beat, totalBeats }) => {
  console.log(beat + ' / ' + totalBeats); // "1 / 4", "2 / 4", ...
});

transport.on('countInEnd', () => {
  console.log('Playback starting');
});

transport.play(); // Plays count-in clicks, then starts playback
```

In the mode `'recording-only'` a `play()` counts in only after `setRecording(true)`. Both editors (`WebAudioProvider` and `<daw-editor>`) call it for each take through the adapter, so an app only turns the count-in on.

A count-in belongs to a `play()`. `seek()`, `setPlayEnd()`, a loop wrap and a change of the tracks during playback go on without one. A `seek()` during the count-in cancels it and stops the transport at the new position; `setPlayEnd()` during it lets it go on.

### Mixed Meter

```typescript
const transport = new Transport(audioContext, { tempo: 120, numerator: 4, denominator: 4 });

// Switch to 7/8 at bar 5
transport.setMeter(7, 8, transport.barToTick(5));

// Query active meter at any tick
const { numerator, denominator } = transport.getMeter(transport.barToTick(5));
// → { numerator: 7, denominator: 8 }

transport.setMetronomeEnabled(true);
transport.play();
```

### Tempo Automation

```typescript
const transport = new Transport(audioContext, { tempo: 100 });

// Linear ramp from 100 to 160 BPM over 8 bars
transport.setTempo(160, transport.barToTick(9), { interpolation: 'linear' });

// Query interpolated BPM at any position
transport.getTempo(transport.barToTick(5)); // 130 BPM (midway through ramp)

// Curved ramp: ease-in (slow start, fast end)
transport.clearTempos();
transport.setTempo(80);
transport.setTempo(160, transport.barToTick(9), {
  interpolation: { type: 'curve', slope: 0.2 }, // concave
});

// Curved ramp: ease-out (fast start, slow end)
transport.clearTempos();
transport.setTempo(80);
transport.setTempo(160, transport.barToTick(9), {
  interpolation: { type: 'curve', slope: 0.8 }, // convex
});

// Mix step and linear: jump to 80 BPM at bar 4, ramp to 140 at bar 8
transport.clearTempos();
transport.setTempo(120);
transport.setTempo(80, transport.barToTick(5)); // step (instant jump)
transport.setTempo(140, transport.barToTick(9), { interpolation: 'linear' }); // ramp
```

### Effects

```typescript
// Insert any AudioNode chain on a track, PRE-FADER:
//   clips → input … output → volume → pan → mute → master
// Pass the chain's first and last node; the transport wires both ends.
const highpass = audioContext.createBiquadFilter();
highpass.type = 'highpass';
const compressor = audioContext.createDynamicsCompressor();
highpass.connect(compressor);

transport.connectTrackEffects('vocals', highpass, compressor);
// A single-node effect is its own input and output:
// transport.connectTrackEffects('vocals', reverb, reverb);

// Remove effects — restores the track's direct routing. For a track that is being
// removed, call removeTrack() first, and then only dispose the nodes
transport.disconnectTrackEffects('vocals');

// Master bus effects — inserted between master gain and destination
const limiter = audioContext.createDynamicsCompressor();
limiter.connect(audioContext.destination);

transport.connectMasterOutput(limiter);

// Remove master effects — restores direct routing to destination.
// Parallel taps on transport.masterOutputNode (analyzers, recorders)
// are unaffected by connect/disconnect.
transport.disconnectMasterOutput();
```

**Track effects are pre-fader inserts.** The chain sees the clips at their own level and channel layout; the track's volume, pan and mute come after it. So:

- Moving the volume fader changes the track's level in the mix, not how hard a compressor, limiter or distortion works.
- A mono clip reaches the chain as mono, at full level (not as two channels at −3 dB from a centred panner).
- Do **not** connect the chain's output to `masterOutputNode` yourself — the transport returns it into the track. Routing it to the master would bypass the fader, pan, mute and solo.
- Mute and solo silence a track including its effect tails.
- Pan is unaffected by what the chain outputs: the pan law is the track's own, not the chain's. A stereo reverb on a mono track stays stereo and sits at the same centre level as the dry track (see [Panning](#panning)).

`setTracks()` of the transport or its adapter rebuilds every track node and drops these hookups — reconnect afterwards. With an engine, an `arrangement.setTracks()` keeps the hookup of a track that stays. (Before 0.0.16 the hook was `connectTrackOutput(trackId, node)`, post-fader, with the caller wiring the chain to the master.)

### Panning

A track is panned by a small gain matrix (`createPanStage` from `@waveform-playlist/core`), **not** by a Web Audio `StereoPannerNode`.

Why: a `StereoPannerNode` chooses its pan law from the signal it _receives_ — the equal-power law for mono input (−3 dB per side at centre), the stereo law for stereo input (unity at centre). With pre-fader effects the panner is fed by the effects chain, so the law would follow the chain's output instead of the track: a mono track with a stereo reverb or a typical WAM plugin would jump about 3 dB at centre and get a different pan curve the moment the effect was added.

The pan stage implements the same two laws — its output matches a `StereoPannerNode` fed the raw clip to within float rounding — but takes the law from the **track**: `trackPanLaw(track)` from `@waveform-playlist/core`, read on `setTracks`, `addTrack` and `updateTrack`, and changed with `setTrackPanLaw`.

- `'mono'`: equal-power pan. The stage never mixes the two channels, so a stereo effect stays stereo.
- `'stereo'`: centre passes both channels at unity; panning left folds the right channel into the left, and vice versa.

**Which law a track has.** `trackPanLaw(track)` is the track's own `panLaw` when that is `'mono'` or `'stereo'`. A track that carries none (or `'auto'`) gets the law of its clips: `'stereo'` if any clip's buffer has two or more channels, else `'mono'`.

- **Under an `EditorEngine`** (the React provider, `<daw-editor>`), the arrangement decides each track's law from the first decoded audio the track holds, keeps it, and sends it in `track.panLaw`. Adding or removing clips then never moves the level of the audio already on the track.
- **Used on its own**, the transport holds no such memory: a track you pass without `panLaw` follows its clips each time you pass it. Adding the first stereo clip to a track of mono clips, or removing the last one, then moves the mono clips by 3 dB at centre (on `updateTrack` the gains ramp over 10 ms, so the step does not click; `setTracks` rebuilds every track node at its law, with no ramp). Put `panLaw: 'mono'` or `'stereo'` on the tracks you pass in to keep the level where it is.

`setTrackPanLaw(trackId, panLaw)` switches a track's law without touching its clips: playing sources go on playing. `'auto'` there means "from the clips of the track the transport holds".

- A clip of the other kind plays under the track's law: a stereo clip on a `'mono'` track stays stereo, 3 dB lower at centre, and a hard pan mutes one side; a mono clip on a `'stereo'` track plays 3 dB louder at centre than on a `'mono'` track. (Before 0.0.16 the law depended on which clips happened to be sounding.)

The Tone.js adapter (`@waveform-playlist/playout`) and both offline renderers use the same stage, so pan positions and levels match across backends and between playback and export.

**Note:** tracks carry no effects. Use `connectTrackEffects`/`connectMasterOutput` for effects with the native transport. (The Tone.js adapter in `@waveform-playlist/playout` additionally accepts a `trackEffects` lookup of closure-style effects functions; `NativePlayoutAdapter` has no equivalent.)

## API

### Transport

```typescript
new Transport(audioContext: AudioContext, options?: TransportOptions)
```

**TransportOptions:**
| Option | Default | Description |
|--------|---------|-------------|
| `sampleRate` | `audioContext.sampleRate` | Sample rate for timeline conversions |
| `ppqn` | `960` | Ticks per quarter note |
| `tempo` | `120` | Initial tempo in BPM, from 1 to 1000, else the constructor throws |
| `numerator` | `4` | Beats per bar (time signature numerator) |
| `denominator` | `4` | Beat unit (time signature denominator) |
| `schedulerLookahead` | `0.2` | How far ahead to schedule (seconds) |
| `accentFrequency` | `1000` | Default accent click frequency (Hz); one that is not a finite number above 0 makes the default click, with a warning |
| `normalFrequency` | `800` | Default normal click frequency (Hz); one that is not a finite number above 0 makes the default click, with a warning |

**Playback:**

- `play(startTime?, endTime?)` — Start or resume playback. The sound begins a little after the call, everything that plays at one time: 10 ms and the context's `baseLatency` later (about 13 to 15 ms with the default `latencyHint` in our runs), and 25 ms where the context reports no `baseLatency` (Firefox). The position rests until then, and an `endTime`, a loop, the metronome and a count-in count from it
- `setPlayEnd(endTime?)` — Move the end of the play that runs, or take it away (no argument: it plays on). Nothing starts again: no gap, no count-in. What is scheduled past a nearer end does not sound, what a later end reaches does. An end at or before the position ends the play (`stop`, then `ended`). While a loop is on, an end inside it ends the play in this pass, and one past the loop's end is not reached. Does nothing while nothing plays; throws on an end that is not a finite number
- `pause()` — Pause, preserving position
- `stop()` — Stop and reset to beginning
- `seek(time)` — Jump to a position (works during playback: what plays stops, and the new place begins after the same short time as a `play()`)
- `getCurrentTime()` — Current transport position in seconds
- `getCurrentFrame(): ContextFrame` — the same position in whole AudioContext frames (elapsed time is counted in whole frames; context readings are snapped to the 128-frame render lattice). `ContextFrame` is branded separately from `Sample` because the SampleTimeline may run at a different `sampleRate` than the context
- `getCurrentSample(): Sample` — the same position in SampleTimeline samples (the `sampleRate` option's rate), rounded once
- `rebaseCount` (getter) — how many backward AudioContext clock readings were absorbed (see the `discontinuity` event)
- `isPlaying()` — Whether transport is playing

**Tracks:**

- `setTracks(tracks)` — Set all tracks (rebuilds audio graph). During a play the new tracks take over from the old ones at one time, 20 to 35 ms later, without a gap; a track that has or had an effects chain is silent until then, so with a call at each frame it is not heard: `updateTrack` leaves it sounding. (An `arrangement.setTracks()` comes here only when none of its tracks stays.)
- `addTrack(track)` — Add a single track
- `removeTrack(trackId)` — Remove a track. During a play it is heard for 20 to 35 ms more, so that another track can take over without a gap; one that has or had an effects chain is silent at once
- `updateTrack(trackId, track)` — Update a track's clips

**Track Controls:**

- `setTrackVolume(trackId, volume)`
- `setTrackPan(trackId, pan)`
- `setTrackPanLaw(trackId, panLaw)` — `'mono'`, `'stereo'`, or `'auto'` (from the track's clips); see [Panning](#panning)
- `setTrackMute(trackId, muted)`
- `setTrackSolo(trackId, soloed)`
- `setMasterVolume(volume)`

**Loop:**

- `setLoop(enabled, startTick: Tick, endTick: Tick)` — Set loop region in ticks (primary API). Throws when `enabled` and the range is non-finite, empty or inverted; the previous loop stays in force.
- `setLoopSeconds(enabled, start, end)` — Set loop region in seconds (convenience, same validation)
- `setLoopSamples(enabled, startSample: Sample, endSample: Sample)` — Set loop region in samples (convenience, same validation)

**Tempo & Meter:**

- `setTempo(bpm, atTick?, options?)` / `getTempo(atTick?: Tick)` — `bpm` is from 1 to 1000, else it throws; options: `{ interpolation: 'step' | 'linear' | { type: 'curve', slope } }`. Returns `boolean`: a defaulted `atTick` is the single-BPM convenience path and is refused (with a warning) when the tempo map has more than one entry — pass an explicit `atTick` to modify a tempo curve.
- `removeTempo(atTick: Tick)` — remove the tempo entry at a tick (the tick-0 entry cannot be removed)
- `clearTempos()` — remove all tempo entries
- While an engine plays the transport (`new EditorEngine({ adapter })`, `<daw-editor>`), `setTempo`, `removeTempo`, `clearTempos`, `setMeter`, `removeMeter` and `clearMeters` throw: its arrangement owns the tempos and time signatures, set them with `arrangement.setMusicalTime()`. What was set before is replaced, with a warning when it differs. After the engine is disposed with `keepAdapter`, the transport takes them again
- `tempoMap` (getter) — the current `TempoMap` (`@waveform-playlist/core`). It is an immutable value: every edit that changes the map swaps in a new one, so a reference you hold keeps converting with the tempo it had. `TempoMap` itself exposes `withTempo(bpm, atTick?, options?)`, `withoutTempo(atTick)`, `withoutTempos()` (each returns a new map) and `entries` (frozen, tick-ordered, with cumulative `secondsAtTick`).
- `setMeter(numerator, denominator, atTick?: Tick)` / `getMeter(atTick?: Tick)` — the numerator a whole number from 1 to 32, the denominator a power of 2 up to 32 whose beat is a whole number of ticks at the ppqn, and `atTick` on a bar line of the meter there (`barToTick(bar)` gives one); anything else throws and changes nothing. Later meter changes keep their bar numbers: their ticks follow
- `removeMeter(atTick: Tick)` / `clearMeters()` — after a removal the later changes keep their bar numbers too
- `barToTick(bar): Tick` / `tickToBar(tick: Tick)`
- `timeToTick(seconds): Tick` / `tickToTime(tick: number)` — `timeToTick` is the integer tick (`TempoMap.secondsToTicks` rounds the exact value once); `tickToTime` accepts an integer or fractional tick position
- `timeToTickExact(seconds): number` — fractional tick position, for sub-tick placement (e.g. a recorded note between ticks before quantising); `tickToTime` accepts it back. The same pairing exists one layer down: `TempoMap.secondsToTicks` / `secondsToTicksExact`, `SampleTimeline.samplesToTicks` / `samplesToTicksExact` (rounding happens once, in the integer variant), and `TempoMap.secondsToBeats` is continuous.
- `quantizeTick(tick, subdivision, { mode?, strength? }): Tick` — snap a (possibly fractional) tick to the meter grid. `subdivision`: `{ ticks: n }`, `{ note: 8, dotted?, triplet? }` (PPQN-independent), `'bar'` or `'beat'`; `mode`: `'nearest'` (default, ties go up) | `'next'` (ceiling) | `'previous'` (floor) — all idempotent, a tick already on a line stays (unlike Tone's strict `nextSubdivision`; pass `tick + 1` with `'next'` for the following line); `strength` 0–1. A fractional tick within 1e-6 of a line counts as on it. Grid lines restart at each bar line, so odd meters stay aligned. Also exported standalone as `quantizeTick(meterMap, …)`.

**Metronome:**

- `setMetronomeEnabled(enabled)`
- `setMetronomeClickSounds(accent, normal)` — overrides default synthesized sounds

**Count-In:**

- `setCountIn(enabled)` — enable/disable count-in
- `setCountInBars(bars)` — number of bars (1–8, default 1)
- `setCountInMode(mode)` — `'recording-only'` (default) or `'always'`
- `setRecording(recording)` — says that a take runs (for `'recording-only'` mode); the editors do it
- `isCountingIn()` — whether count-in is active

**Effects:**

- `connectTrackEffects(trackId, input, output)` — Insert a per-track effects chain, pre-fader (the transport wires `output` back into the track)
- `disconnectTrackEffects(trackId)` — Remove the per-track effects chain
- `connectMasterOutput(node)` — Insert master bus effects chain
- `disconnectMasterOutput()` — Remove master bus effects chain
- `masterOutputNode` (getter) — Master gain node, for parallel taps (analyzers, recorders) that should survive chain connect/disconnect

**Events:**

- `on(event, callback)` / `off(event, callback)`
- Events: `play`, `pause`, `stop`, `ended`, `seek`, `loop`, `tick`, `tempochange`, `meterchange`, `countIn`, `countInEnd`, `discontinuity`, `error`
- `tick` — `{ seconds }`: one scheduler tick advanced the timeline (every `timerIntervalMs`, default 25 ms, while playing; driven by the Worker timer so it keeps its cadence in a hidden tab). For consumers that must poll the playhead for state the transport does not announce (e.g. a tempo-map boundary crossed mid-playback); UI position updates should still use `requestAnimationFrame`
- `ended` — a play reached its end (the one given to `play(start, end)`, or moved by `setPlayEnd`) and the transport stopped itself; fires right after `stop` (so a handler may restart playback), never for a consumer `stop()`/`pause()`/`seek()`
- `discontinuity` — `{ seconds, shiftSeconds }`: the AudioContext clock went backwards while playing (defensive; the spec makes it monotonic). The position was held (`seconds` is what `getCurrentTime()` reports) and, outside a count-in, scheduled audio re-created from it; during a count-in the already-armed clicks are dropped. Diagnostics only — with no subscriber the first occurrence is warned to the console
- `seek` payload: `{ seconds: number }`
- `tempochange` payload: `{ bpm: number, atTick: Tick }`. While an engine plays the transport, `tempochange` and `meterchange` come in a microtask after `arrangement.setMusicalTime()`, and the arrangement and the engine read the new values by then
- `meterchange` payload: `{ numerator: number, denominator: number, atTick: Tick }`
- `countIn` payload: `{ beat: number, totalBeats: number }`
- `error` payload: `SchedulerListenerError`, discriminated on `phase` — `{ phase: 'generate', fromTick, toTick }`, `{ phase: 'consume', event }` or `{ phase: 'positionJump', tick }`, each with `listener` and `error`. A scheduler listener (clip player, metronome, count-in, or your own) threw; the scheduler skipped it and kept going. Delivered on a microtask after the scheduler window completes. With no `error` subscriber at delivery time the failure goes to `console.warn` instead (once per listener and failure kind).

**Cleanup:**

- `dispose()` — Stop playback, disconnect all nodes, remove listeners

### NativePlayoutAdapter

```typescript
new NativePlayoutAdapter(audioContext: AudioContext, options?: NativePlayoutAdapterOptions)
```

`NativePlayoutAdapterOptions` is `TransportOptions` with `outputLatency` and `roundTripLatency`. Implements `PlayoutAdapter` from `@waveform-playlist/engine`. All methods delegate to the internal `Transport` instance.

- `adapter.transport` — Direct access to the `Transport` for tempo, metronome, count-in, and effects APIs
- `adapter.outputLatency` — Output latency in seconds, when the app knows it better than the browser: the playhead waits for it. Also an option of the constructor; set it at any time, `undefined` for what the context reports
- `adapter.roundTripLatency` — Output and input latency together, in seconds, as the app measured it: a recorded take skips it in the place of the output latency. Also an option of the constructor; a change is for the takes whose playback begins after it
- `adapter.masterOutputNode` — Master gain node for parallel taps (analyzers, recorders)
- `adapter.init()` — Resumes an AudioContext that does not run (`suspended`, or `interrupted` in WebKit). Rejects with an error named `NotAllowedError` when the browser does not let it start, mostly without a click (core's `askToStart`). Then waits for the hardware pipeline to warm up (Safari needs this before clips scheduled at time 0 play on time)
- `adapter.setMusicalTime(time | null)` — How an engine tells the transport what to play: the tempos and time signatures of its arrangement (`MusicalTime` from `@waveform-playlist/core`), and `null` when it lets go. Your app sets them with `arrangement.setMusicalTime()`. Both lists are in beats (quarter notes from 0), and the transport works out its own ticks. Time signatures that its `ppqn` cannot count (`[4, 32]` at a `ppqn` of 4) make its metronome and count-in play in 4/4, with a warning; the clips play on. Give it a larger `ppqn` then: `new NativePlayoutAdapter(audioContext, { ppqn: 960 })`, the default

### Advanced (Low-Level Building Blocks)

For consumers assembling a custom scheduler or embedding transport internals elsewhere, the layers underneath `Transport` are also exported: `Clock`, `Scheduler`, `Timer`, `SampleTimeline`, `MeterMap`, `MasterNode`, `TrackNode`, `ClipPlayer`, `MetronomePlayer`. See [`src/index.ts`](https://github.com/naomiaro/waveform-playlist/blob/main/packages/transport/src/index.ts) for the full export list — most consumers only need `Transport` and `NativePlayoutAdapter`.

`Clock.start(ahead?)` runs the clock from now, or from `ahead` seconds later. Give it some milliseconds when several sources have to begin together: told to start "now", one can reach the audio thread a block later than the next. Until that time `getTime()` rests, and `toAudioTime()` already counts from it. Before it comes, `stop()` leaves the position as it was, `seekTo()` ends the wait (the clock runs from the new position at once), and a second `start()` does nothing. An `ahead` that is negative or not a finite number throws.

## Examples

[`examples/dawcore-native/`](https://github.com/naomiaro/waveform-playlist/tree/main/examples/dawcore-native) pairs this transport with the `@dawcore/components` editor: metronome, tempo automation, mixed meter, beat-map grids, effects, and recording pages (`pnpm example:dawcore-native`).

## Architecture

See [TRANSPORT.md](https://github.com/naomiaro/waveform-playlist/blob/main/packages/transport/TRANSPORT.md) for the full architecture guide.

## How It Works

See [EDUCATIONAL.md](https://github.com/naomiaro/waveform-playlist/blob/main/packages/transport/EDUCATIONAL.md) for an in-depth explanation of the math and timing models behind audio transport systems.

## Documentation

Full guides at [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/).

## License

MIT
