# The `recording` Entry (`@dawcore/react/recording`)

Folder: `packages/react/src/recording`. A path below that starts with `src/recording` is from `packages/react`.

## Architecture

Recording uses the global shared AudioContext from `@waveform-playlist/playout` (same as Tone.js).

**Critical:** Context must be resumed on user interaction via `resumeGlobalAudioContext()`

**A take the browser refuses (maintainer, 2027-01-02).** Without a click `resumeGlobalAudioContext()` rejects with a `NotAllowedError`, and the take is over: `startRecording()` is `false`, `error` is that error, and no later click starts it. `requestMicAccess()` and `changeDevice()` ask and resume nothing: the meter resumes the context for each stream they open. So they return at once where the microphone was denied or is stopped again, and in WebKit the question, which makes `navigator.mediaSession.playbackState` read `'playing'`, is not asked for a microphone that is only opened (run).

- **The question comes after the microphone is open, never before.** An open microphone lets audio start without a click, in Chromium, Firefox and WebKit (run with fake devices), a stream of the app's own does not, and a `resume()` called before `getUserMedia()` stays pending after it has opened one, until `resume()` is called again (run).
- **`useIntegratedRecording` resumes the context itself, and `useRecording` does it again** (nothing to do by then). As the hook's own error the refusal comes first in `error`, where one of the meter would hide it. It waits only for a context that has to be resumed: for one that runs, `useRecording` checks the microphone in the task of the press, and one the page stops right after it "changed or was disconnected while recording was starting" (`takeEndsWithoutStop.test.tsx`, `e2e/announcements.spec.ts`).
- **The meter does not ask.** Nobody waits for it, and its pending `resume()` lets it move once anything else has started the context.

## Utility Functions Live in Core

`generatePeaks`, `appendPeaks`, `concatenateAudioData`, `createAudioBuffer`, `appendToAudioBuffer` live in `@waveform-playlist/core`. Put new pure audio utilities there, not here.

## MediaStreamSource Per Hook (Firefox Compatibility)

**Pattern:** Each recording hook creates its own `MediaStreamSource` from the global shared context and connects it to an AudioWorklet node (not Tone.js `Meter`).

```typescript
const context = getGlobalContext(); // shared Tone.js context from playout
const source = context.createMediaStreamSource(stream);
source.connect(workletNode); // AudioWorklet-based metering/recording
```

**Why:** Firefox throws "Can't connect nodes from different AudioContexts" when source and destination nodes are created from different context instances. Both `useRecording` and `useMicrophoneLevel` create their own source from `getGlobalContext()` to ensure the source and connected worklet share the exact same context.

**Note:** Creating multiple `MediaStreamAudioSourceNode` instances from the same `MediaStream` is valid — they independently read from the same underlying stream.

## Debugging AudioWorklets

**Critical Note:** `console.log()` in AudioWorklet **DOES NOT** appear in browser console!

**Solutions:**

1. Send debug data via `postMessage()` to main thread
2. Update React state/UI to display values
3. Use live waveform visualization

## AudioWorklet Module Loading

**Rule:** Use `addRecordingWorkletModule((url) => rawCtx.audioWorklet.addModule(url))` from `@waveform-playlist/worklets`. The callback injection pattern (standardized-audio-context / SAC pattern) works with both native and standardized-audio-context. Never use Tone.js's `context.addAudioWorkletModule(url)`.

**Why:** Tone.js caches a single `_workletPromise` per context. Only the first URL is loaded; subsequent calls with different URLs silently return the cached promise. If `meter-processor` loads first, `recording-processor` is never registered.

```typescript
// CORRECT — both modules loaded via callback injection
const rawCtx = context.rawContext as AudioContext;
await addMeterWorkletModule((url) => rawCtx.audioWorklet.addModule(url));
await addRecordingWorkletModule((url) => rawCtx.audioWorklet.addModule(url));
```

`context.createAudioWorkletNode()` (Tone.js wrapper) is used for node creation — avoids `rawContext` identity issues in webpack-aliased environments (Docusaurus).

## Recording-Optimized Audio Constraints

**Defaults in `useMicrophoneAccess`:** `echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`, `latency: 0`

Users can override via `audioConstraints` parameter.

## VU Meter Level Monitoring

**Implementation:** `useMicrophoneLevel` uses the `meter-processor` AudioWorklet from `@waveform-playlist/worklets` for sample-accurate peak and RMS measurement. Every audio sample is measured — no transient is missed between animation frames.

**dB to 0-1 Conversion:**

```typescript
// Worklet posts raw gain values (0-1+)
// Hook converts via: gain → dB (20*log10) → normalized (dBToNormalized)
const normalized = gainToNormalized(rawPeak);
```

**Worklet location:** All AudioWorklet processors live in `@waveform-playlist/worklets`. The `recording` entry imports `recordingProcessorUrl` and `meterProcessorUrl` from there.

## AudioWorklet Buffer Boundary Handling

**Critical:** The AudioWorklet quantum is always 128 samples. Buffer sizes derived from `sampleRate * duration` (e.g., 705 at 44100Hz) may not be multiples of 128. The `process()` method must loop to handle frames that cross the buffer boundary — writing beyond a typed array's length silently drops samples.

## Multi-Channel Recording Pipeline

**Data flow:** Worklet sends `channels: Float32Array[]` → `useRecording` accumulates per-channel chunks in `recordedChunksRef[ch][]` → per-channel peaks in `(Int8Array | Int16Array)[]`, published in `progress` → `useIntegratedRecording` passes `progress` through → the visualization's `RecordingPreviewClip` subscribes and renders one `ChannelWithProgress` per channel.

**Stream channel auto-detection:** `useRecording.startRecording()` reads `stream.getAudioTracks()[0].getSettings().channelCount` to match the mic's actual capability. The `channelCount` option is a fallback, not the primary source. Logs a warning when falling back.

**State reset ordering:** In `startRecording`, reset `recordedChunksRef` and `totalSamplesRef` BEFORE calling `source.connect(workletNode)` and posting the `start` command. This prevents a race where a worklet message arrives before refs are cleared.

## Mic Channel Auto-Detection

**Rule:** `useMicrophoneLevel` auto-detects actual mic channel count from `stream.getAudioTracks()[0].getSettings().channelCount`. Do not hardcode `channelCount` when a stream is available — a mono mic with `channelCount: 2` creates a 2-channel Meter where only one channel receives signal.

## MediaStreamAudioSourceNode.channelCount Is Misleading

**Rule:** Never use `source.channelCount` to detect mic channels — it defaults to 2 per Web Audio spec, regardless of the mic's actual capability. Use `stream.getAudioTracks()[0].getSettings().channelCount` instead.

## Levels and Progress Are Sources, Not State

`useMicrophoneLevel` returns `{ meter, resetPeak, error }` and `useRecording` returns `progress` (which carries the duration and the peaks); `useIntegratedRecording` passes both through. `meter` (`MeterSource`) and `progress` (`RecordingProgressSource`) are core `ValueSource`s with a stable identity, and none of the three hooks re-renders its component as they change. As state, a component using `useIntegratedRecording` would re-render from three independent ~60 Hz sources (meter messages, the duration rAF, peak messages).

- **Meter:** each worklet message goes through core's `readMeterMessage` and is published at once. The held peak lives in the published snapshot (`resetPeak` publishes the same levels with the held peaks zeroed); the smoothed peak is a ref.
- **Progress is published once per animation frame.** The worklet handler only writes `peaksRef` (a new outer array per message); the duration loop writes `durationRef` and calls `publishProgress`, which publishes `{ duration, peaks }` when either changed. So duration and peaks always arrive together, and several flushes in one frame are one notification. `startRecording` publishes the reset (duration 0, one empty array per stream channel) before `isRecording` turns true, and the stop path publishes the buffer's duration.
- **Reading them:** `<SegmentedVUMeter meter={meter} />` and `<WaveformRecordingPreview recordingState={{ …, progress }} />` (`@dawcore/react/web-audio`, a child of `<WaveformTracks>`) subscribe themselves. For values in render, `useMeterLevels(meter)` (the `ui` entry) and `useRecordingProgress(progress)` (here) are throttled state, 10 updates a second by default. In tests, `await` an animation frame before reading `progress.getSnapshot()` after a worklet message.

## Shared Duration Loop (useRecording)

**Pattern:** `startDurationLoop` is a stable `useCallback` (its one dependency, `publishProgress`, is stable) that runs a rAF loop reading from refs (`isRecordingRef`, `isStoppingRef`, `startTimeRef`) and publishing the progress once per frame. `startRecording` sets `startTimeRef.current` before calling it.

## No UI Component Exports

**Decision:** The `recording` entry exports only hooks and types — no presentational components. `RecordButton`, `MicrophoneSelector` are example-specific UI in `website/src/components/examples/RecordingControls.tsx`. The meter component is `SegmentedVUMeter` from `@dawcore/react/ui`.

## Peak Value Clamping

**Rule:** Always clamp scaled peak values to the valid typed array range before assignment. `Math.floor(1.0 * 32768) = 32768` overflows Int16 (max 32767) and wraps to -32768. Use `Math.min(maxValue - 1, ...)` for max and `Math.max(-maxValue, ...)` for min.

## Overdub Recording & Latency Compensation

**Pattern:** the take's place is the playlist's position as the capture begins (engine's `takePosition(arrangement)`, read in `onTakeStarted` as a whole sample at the provider's rate, engine's `playbackSampleRate(arrangement)`, which is returned as `recordingStartSample` for the preview and is where the clip lands; the provider's adapter can be on another context than the one that records, whose rate counts only when no player gives one), not at the stop, and not a prop: the app's copy of the cursor (`useCurrentTime()`) does not advance during playback, so a take started with the overdub's playback already running would lie too early.

**The preview's peaks are the view's pixels:** a zoom counts samples at the provider's rate, the capture's can differ, and both can change during a take. `useRecording` asks its owner for `viewSampleRate` and `viewSamplesPerPixel` with each message (engine's `playbackSampleRate` and `playbackSamplesPerPixel`), cuts everything recorded so far again when the scale is another one (once per change: about 60 to 75 ms for ten minutes of stereo, in a throwaway Chromium run), cuts at core's `generatedPeaksScale` and publishes the peaks fitted by `fitTakePeaks`, or, from 2 samples per pixel on, one pair per sample with `lineSamplesPerPixel` (the preview is a line there); `useRecording` alone has no view and cuts at its own rate and its `samplesPerPixel` option.

**Punch-in replace:** The finalized clip lands exactly at the captured start position and REPLACES overlapped content (trim partial overlaps, remove fully-covered clips, split spanning clips). There is no clamp-to-last-clip-end. dawcore's `addRecordedClip` applies the same carve — keep both consumers in sync. Both use core's `carveTrackClipRange` (over `carveClipRange`), which also carves a clip still loading (one an Undo brought back during the take, since a take does not start on a track that holds one):

- one of known length is trimmed, removed or split in seconds; a tail whose length came from its peaks and is left with less than a grid unit of them after its offset is not kept but returned in the carve's `dropped`, and each consumer passes the ids to `arrangement.updateTrack(trackId, track, { removedClips })` so the change lists them in `removedClips` (#1067; the change lists them with `cause: 'requested'`; dawcore's `addRecordedClip` then reports each as `daw-clip-error` with a message of its own, and the React hook reports nothing: an app reads `change.removedClips`). Both build the new track from `getTracks()` and pass a track object, since the ids are known only after the carve;
- one of unknown length that starts before the take is kept (its arrival is cut where the next clip starts, at the latest the take);
- one that starts under the take is removed when the next clip (counted before and after the carve, so also one wholly under the take) starts at or before the take's end, and otherwise starts at the take's end with its offset advanced. Moved there blindly it would land on a clip starting at the take's end, and the take would be refused.

Both consumers add the take with core's `withTake(track, take, arrangement.getTracks())`, which carves and appends the take: the tail of a clip the take splits gets an id no clip of the arrangement holds (the carve's `takenIds`: every clip id of the arrangement and the take's), since the arrangement refuses a clip id held twice, on one track or two (#1119).

Clips on a track do not overlap, and the arrangement refuses a track whose clips do: dawcore reports a refused take as `daw-recording-error` with the audio, React in `error` and `lostTake`; both say engine's `takeNotSaved`.

**What a take skips:** what was captured before its playback began (the lead, a count-in included) and the latency. The lead is measured by the engine from the worklet's `startTime` (context time of the first captured sample, in every message; `RecordingTake.captureStart()`): the main thread is busy between the start of the capture and the start of the playback for 5 to 20 ms, up to 85 ms with a CPU four times slower (Chromium, headless), so no constant fits. A take whose playback never began to be heard is too short to save. What is skipped stays in the clip's audio before `offset` (maintainer, 2026-12-25), and the preview is empty until then.

**Latency compensation:** the playback that runs with a take is heard late, by the `lookAhead` of the adapter that plays (Tone 0.1 s, native 0) and the latency of the output; the performance comes back in later still, by the input's. Which values count is decided in the engine (`packages/engine/src/latency.ts`): the round trip the app gave the adapter (`roundTripLatency`), else the output latency (the app's `outputLatency`, else the browser's). Never the latency of the context that records (playout's global one), which the playlist's adapter need not use. Engine's `takeSkip(arrangement, take)` is the one value (the lead and this latency), for `saveTake`, the live preview and `<daw-editor>`:

- 0 while nothing plays, so a take without playback is kept whole;
- a context reports `outputLatency` 0 for its first 20 to 30 ms, and again after a resume (Chromium, headless), so the latest reading counts until one is above 0, and that one stands for the take. The app's two values are taken once, as the playback begins (`EditorEngine.play()` reads them, and not the browser's figure: Chromium can report 0.032, then 0, then 0.024 as a context starts), none included: one given or taken away during the take is for the next, also while the browser still says 0;
- it can only be read while playback runs, and playback stops before the take is saved: `onTakeAudio` reads it with each message, and the engine a last time before its playback stops, for a take whose audio all arrives after that;
- Tone's default context (standardized-audio-context) has no `outputLatency`: `adapter.audioContext.outputLatency` is `undefined` there, so nothing reads it but the engine, which asks the adapter's `contextOutputLatency` first (`packages/playout/CLAUDE.md`). `engine.outputLatency` is the value for a reader.

A loopback inside the audio graph proves the look-ahead only: it does not contain the hardware's output latency, and a MediaStream destination and source have a delay of their own (18 to 21 ms, Chromium headless), so a right clip can read a few ms early or late there.

The clip's `offset` skips this latency and its `duration` is shorter by the same amount: both are whole samples of the take's own buffer, stored in seconds (`start` likewise, on a whole sample of the buffer; `sourceDuration` is the buffer's length). This aligns the user's performance (timed to what they hear) with the timeline.

**A measured latency goes to the adapter, never to a take** (maintainer): `outputLatency` and `roundTripLatency` on both adapters (core's `GivenLatencies`). Neither editor has an option for it, so the preview, the clip and the playhead cannot disagree. The engine adds the look-ahead: a measurement does not contain it. dawcore's `RecordingController`, `saveTake` and `WaveformRecordingPreview` each do only `latencySamples(takeSkip(…), rate)` (core, engine); don't reimplement the sum.

**The take is on the arrangement (#1294).** `useIntegratedRecording` makes a `RecordingTake` (`src/recording/hooks/currentTake.ts`) as `startRecording()` begins, adds it with `arrangement.addTake()` and removes it once the take is saved or its start failed: until then the arrangement keeps the track (`takeTrackIds`; maintainer, 2026-12-24). An Undo, a Redo or an abort may take it away; a take whose track is not back at its end sets `error` and `lostTake` (its audio and place), which the next start clears. Whatever pauses or stops the provider ends the take that way, its track plays muted from the moment it captures, and the playhead is held. A take cannot be paused and starts only at rest (maintainer): `takeRefusal` refuses a start while the playlist plays. The take's `phase` is the one owner of "is it starting, is it stopping"; `isRecording` of the hook is React's view of it. `stop()` of an ended take returns its own promise and never reaches the next take. A take is saved into the arrangement it was started on, and ends when the hook is given another one.

**Overdub flow (in RecordingExample):** `await startRecording()` (**resolves a boolean**: `false` when it was refused or stopped while starting), then `play()`. There is nothing to announce and nothing to release: Stop, Escape and `stop()` end the take and playback, and the playlist's own buttons are used as they are. `stopRecording()` ends the take, and the provider then stops the playback that runs with it. Record button is start-only (not a toggle).

## A Take Belongs to the Track It Was Started On

`useIntegratedRecording` captures the selected track id in `startRecording()` (the running take's `trackId`, also returned as the `recordingTrackId` state for the live preview) and `stopRecording()` adds the take to THAT track, whatever is selected by then. The target cannot be switched mid-take: the maintainer's rule (2026-11-11), the same as dawcore, whose session is keyed by the track id. `startRecording()` refuses a MIDI track (returns `false`, sets `error`): a track holds one kind of clip and a take is audio, and the engine rejects an audio clip on a MIDI track.

## Errors Are Announced by the Editor That Plays the Arrangement

`useIntegratedRecording` can run above the provider, so it has no announcer: it hands each new error to the engine's `announceFailure(arrangement, …)`, and the provider that plays the arrangement says it: `'recording'` when a take was asked for or is lost, `'microphone'` for the microphone alone. The two refusals of a microphone change during a take are in `error` and are not announced: the take goes on, and "failed" would be wrong. Nor is an error of the level meter, since the microphone may still record. A microphone that goes away during a take is said once, as the microphone's (`MICROPHONE_LOST` of `useRecording` is left out), since the take is kept. `useRecording` and `useMicrophoneAccess` by themselves know no arrangement and announce nothing. A take that is lost is handed over with the failure, so that "Recording stopped" is not said too; one that `useRecording` finds empty or cannot finish tells the hook through `onTakeLost`, since `error` may keep an earlier cause (the microphone that went away). The end of a take is said by `announceArrangement` (engine), from the arrangement's takes, not from this hook.

## Worklet Modules on a Shared Context

`useRecording` skips `addModule()` after its first success (`workletLoadedRef`, per hook instance). `useMicrophoneLevel` has no such flag: it calls `addMeterWorkletModule()` each time its stream effect runs. Several instances on one context do not collide: adding the same module URL to one context a second time resolves without an error (a throwaway run in headless Chromium, Firefox and WebKit on a native `AudioContext`, one call after the other and two at once, not in the repository), and standardized-audio-context, which Tone's `rawContext` is, returns at once for a URL it has already added to that context (read in its `add-audio-worklet-module.js`).

## Peak Reset on Device Switch

**Pattern:** `useIntegratedRecording.changeDevice()` calls `resetPeak()` from `useMicrophoneLevel` before requesting the new device. This clears held peak indicators so the VU meter doesn't show stale peaks from the previous microphone.

## Device Hot-Plug Detection

**Pattern:** `useMicrophoneAccess` listens for `navigator.mediaDevices.devicechange` to re-enumerate devices on plug/unplug (no listener where `navigator.mediaDevices` is undefined: an insecure origin). It does not use core's `watchMicrophoneDevices()`: that only warns on a failed enumeration, and the hook reports one in `error`. `useIntegratedRecording` opens nothing when the selected device disappears from the list ("A Take That Ends Without `stopRecording()` Is Kept" below).

**Enumeration lives in core:** the actual device listing is `enumerateMicrophones()` from `@waveform-playlist/core` (framework-agnostic, permission-free, redaction-aware `hasLabels` flag, injectable `mediaDevices`). Non-React consumers (dawcore pages, vanilla JS) should use it — or `watchMicrophoneDevices()` for a hot-plug subscription — directly instead of this hook.

## Stop Must Await Done Acknowledgment

`stopRecording()` awaits the worklet's `done: true` message before building the AudioBuffer (`stopAckResolveRef` + `Promise.race` against a 1000ms safety timeout). Without the await, the partial buffer at stop time arrives after the synchronous chunk read and is silently dropped — last ~16ms of every recording lost.

## Unmount Detaches the Worklet Handler

The stop detaches `port.onmessage` once the last audio is in, also the stop that `useRecording`'s unmount cleanup starts, so no later message reaches the hook. A worklet of a start that failed half-way is detached by the cleanup at once.

## A Take That Ends Without `stopRecording()` Is Kept

Three things end a take: the app's `stopRecording()`, the microphone track's `ended` event, and `useRecording`'s effect cleanup (unmount, Fast Refresh, a hidden `<Activity>`). All three reach `finishTake(buffer)` in `useIntegratedRecording`, the one place a buffer becomes a clip. The last two arrive through `useRecordingWithTakeEnded(stream, options, onTakeEnded)`, which is `useRecording` plus that listener and is not exported from the package (dawcore's `RecordingController` keeps an unplugged take the same way).

- **A take is one object, `takeRef.current`, from `startRecording()` until it is saved or dropped,** and it carries its arrangement, track, name and start. `finishTake(take, buffer)` returns when that take is not the current one, so of two callers (a Stop pressed while the unplug's stop handshake is in flight gets the same buffer) the second adds nothing, and a late end never touches the take that followed. The take leaves `takeRef` before it is saved, also with a `null` buffer.
- **The cleanup ends the take as an ordinary stop** (`endByItselfRef`, which the `ended` event uses too): it waits for the worklet's `done` and drains the queue after the component is gone, since with a busy main thread much more than the last partial flush can be undelivered. The recording runs on the global audio context, which no unmount closes; a closed context or a worklet that does not answer ends the wait after 1 s with the audio that arrived. Until then a hidden component's `isRecording` stays `true` and a new start is refused. When a stop is already in flight (`isStoppingRef`) the cleanup shares that stop: whoever is first saves the take, the other finds it saved.
- **A `startRecording` parked on an await across a cleanup and a new setup returns `false`** (`mountEpochRef`). The epoch is moved on in the effect's CLEANUP, not in the setup: a start made on mount before the hook's effect runs (from a child's effect or a layout effect) belongs to that mount.
- **A parked start does not block a start made after that cleanup** (maintainer): the start in progress is held as the epoch it began in (`startingEpochRef`), a start is refused only while one of the CURRENT epoch is in progress, and the `finally` clears the claim only if it is still its own. Safe because nothing in `startRecording` awaits after the epoch check, so a parked old start can only end there. Otherwise StrictMode refuses every mount-time start in development: the simulated cleanup makes the first stale and the second finds it still starting. `isUnmountedRef` is reset by that setup, and the stream the parked start was given was stopped by its owner's cleanup.
- **`useIntegratedRecording` has the same rule one level up** (maintainer): the effect's cleanup drops a take that is still starting, a start is stale when `takeRef.current` is no longer its own take (`isStale()`, asked after every await), and a stale start that resolves `false` or throws touches neither `recordingTrackId` nor `error`. Otherwise a start parked in the resume across a hide records once the app has opened a microphone again, and the start made after the show is refused (`takeEndsWithoutStop.test.tsx`).
- **`useRecording.startRecording` refuses an ended stream (core's `microphoneRefusal`, which `<daw-editor>` also uses) twice:** at entry and right after the epoch check, the last step before anything is built. Between the two the start waits on the context and the worklet; a `requestMicAccess()` / `changeDevice()` meanwhile stops the stream it was given (a stopped track fires no `ended`), and an unplug fires `ended` before the take's own listener exists. Either way a take on it would record silence until Stop. The second check has its own message, "The microphone changed or was disconnected while recording was starting. Start recording again." (maintainer): the entry one tells the app to request access again, which is wrong after a switch the app itself made, and through `useIntegratedRecording` the error stays shown with the new microphone open until the next start. `useIntegratedRecording` asks it too, beside `takeRefusal` and before the take is made, and tells the announcer of a refused start in the call: an error that waits for a render is lost to what the app does next in the same task (another start, another arrangement), and `<daw-editor>` says each refused start. The test fake models a browser track: `stop()` sets `readyState` to `'ended'`, and `endedListener()` ends the track before firing.
- **`useIntegratedRecording.startRecording` calls `startRec` through a ref** for the same reason one level up: it can wait on `resumeGlobalAudioContext()` first, and the `startRec` it closed over holds the stream of that render.
- **`requestMicAccess()` opens the default device**, which `selectedDevice` then names. The hook keeps no memory of a device chosen with `changeDevice()` (maintainer): asking for it again needs a flag for "chosen by the app" and another for "its stream has arrived", and an `ideal` device id is weighed against the other constraints (`channelCount`, the recording defaults), so the browser may open another device. A specific microphone is `changeDevice(id)`, by exact id, from the current `devices`.
- **`useMicrophoneAccess`'s cleanup clears `stream` and `isLoading`** as `stopStream()` does (maintainer: no microphone is reopened by the hook; the app calls `requestAccess()` again). `stopStream()` and the cleanup clear `isLoading` themselves: the request they make stale leaves it to them. A request that began before the cleanup is stale after the next setup too (`mountEpochRef`): its grant is stopped and its refusal sets no `error`. The epoch is moved on in the CLEANUP (`mountEpochRef.current = epoch + 1`, a plain assignment from a value the setup read), not in the setup: a request made on mount before the hook's own effect runs (a child's effect, any layout effect) belongs to that mount, and a setup-counted epoch would throw its grant away (`useMicrophoneAccess.test.tsx`, "a request made on mount"). A request made while the component is hidden belongs to the hidden mount: stopped if granted while hidden, installed if granted after the show (without StrictMode: React 19 StrictMode runs the effects again on a show, and that cleanup makes it stale). Under StrictMode a mount request guarded to run once (a ref) opens nothing: the simulated cleanup makes the first request stale and the second pass asks for nothing.
- **No hook opens a microphone by itself (maintainer).** `useMicrophoneAccess` puts an `ended` listener (`once`) on the tracks of the stream it installs and, if that stream is still its own, clears `stream` and sets `error`; our own `track.stop()` fires no `ended`. The app asks again. In tests, fire EVERY `ended` listener of the track, in the order added (the stream's owner, then the take): `find(...)` returns the owner's and the take is never stopped.
- **`useMicrophoneAccess`: newer information wins among device-list reads.** A read at mount or on `devicechange` and the read after a grant can be in flight together and answer in any order; `enumerationRef` counts the reads. A list is applied unless a list read after it is shown already (`shownReadRef`), so an older success loses to a newer success, and a good list is not thrown away because a newer read failed. The enumeration `error` is set only by the newest read made (an older failure is only warned), and any good read made after the failed one clears it, also when a still newer read is in flight (a read that failed as the newest, then two more reads: the first of them to succeed clears the error): `enumerationErrorRef` holds `{ error, read }` for the failed read, and the clear is `setError((current) => (current === failed.error ? null : current))`, because `error` also holds a refused request and a microphone that went away (`requestAccess` and `onEnded` write those), which a device-list read must not clear.
- **When a track of the stream the hook holds ends, the hook stops every track of that stream before it clears it** (`onEnded`): an audio-only request has one track, but a stream with more would keep the microphone open with no owner.
- **Tests:** `takeEndsWithoutStop.test.tsx`; `src/recording/__tests__/helpers/activity.tsx` mounts a hook inside an `<Activity>` to hide and show it. Call a `devicechange` listener inside `act(() => { listener(); })`, not `act(() => listener())`: it returns a promise, which makes the call an async `act` left unawaited, and every later test in the file then fails at its mount.

## An Open Microphone Is `stream !== null`

`useMicrophoneAccess` and `useIntegratedRecording` return no `hasPermission` (maintainer). Do not add a boolean beside `stream`: state of its own, set by hand, goes out of step with it (`true` with no stream after a `stopStream()` during a device switch, or after a hide while a grant arrived), and it never said whether the browser holds the permission either. Anything about the open microphone is computed from `stream` (as `selectedDevice` is).

## The Selected Microphone Is Read from the Stream

`selectedDevice` is `stream.getAudioTracks()[0].getSettings().deviceId` (`null` with no stream or an empty id), computed in `useIntegratedRecording` from `useMicrophoneAccess`'s stream. It is not state of its own: a `changeDevice` that failed would leave it naming a device with no stream. Do not give "a browser may list the default microphone second" as a reason: no run showed one (WebKit listed the default first, Firefox had one fake device).

- **What the browsers report** (headless Chromium 158, Firefox 159, WebKit 27.2, fake devices, a scratch probe; not run on real hardware): a stream opened with no id reports `'default'` in Chromium, the id of its list's "Default" entry, and the device's own id in Firefox and WebKit; a stream opened by exact id reports that id (shown with distinct devices in Chromium and WebKit; Firefox had one fake device); every reported id is in `enumerateDevices()`. The docs say "in our runs" for each of these: Firefox ran with `media.navigator.permission.disabled`, so a remembered Firefox grant was never tried. What each browser lists before, during and after a stream is run again by the script of the skill `browser-audio-policy` (row `names and permission`).
- **`hasLabels`** (core's `enumerateMicrophones` field, kept by `useMicrophoneAccess`, passed through): before any stream Firefox and WebKit list one entry with an empty id (WebKit also with the permission granted to the context); Chromium with the permission already granted lists every device with ids and labels before any stream. So outside Chromium the first open is `requestMicAccess()`, the default microphone, and the example and the guide say so. An app then offers the list and opens only the one chosen (`changeDevice(id)`). It changes only on an enumeration (mount, `devicechange`, a grant), not when one fails, and stays `true` after `stopStream()`. Showing a hidden component runs the mount enumeration again with no stream open, so it can go back to `false`: the probe listed devices with no stream only before a first grant (redacted in Firefox and WebKit), and in the page that had a stream open and stopped it all three still named every device (run).
- **The test fake reports what it opened:** `createMockStream(id, deviceId)` and `env.defaultDeviceId` in `src/recording/__tests__/helpers/recordingEnv.ts`; `getUserMedia` answers with the exact id requested, else the default. `microphoneSelection.test.tsx` holds the cases.
- **`selectedDevice` is `null` while a request opens a microphone:** `requestAccess` stops and clears the stream first, so a picker shows its placeholder during a switch. Kept on purpose (maintainer), chosen over an `isLoading` field on `useIntegratedRecording` and over a field for the id being opened (a second value beside the stream).
- **A picker shows `selectedDevice` only when `devices` holds it:** React gives a `<select>` whose value matches no option its first ENABLED option (`updateOptions` in react-dom 19.2), so a disabled placeholder is skipped and the first device shows. That happens after a failed enumeration, and between `setStream` and the re-enumeration after a first grant.
- **The website example opens no microphone on load**: "Enable Mic" while nothing is named (`stream === null && !hasLabels`), else a picker with a "Choose a microphone" placeholder for an id the list does not hold. `e2e/recording.spec.ts` chooses the fake microphone in `openRecordingPage`, and its fake track reports `deviceId: 'fake'`.

## Hook Test Setup

- `packages/react/vitest.config.ts` runs the tests under `src/recording` in jsdom. Tests use `@testing-library/react` `renderHook` + `act`.
- Mock `getGlobalContext` (Tone playout) via getter form (`getGlobalContext: () => mockContext`) so `beforeEach` can mutate the underlying mock — `vi.mock` factories run at module-load time and capture _bindings_, not values.
- Mock `concatenateAudioData` with a real concatenation (not `Float32Array(0)`) so `createAudioBuffer.length` reflects pushed chunks. Without this, late-sample assertions can't distinguish "ack fired" from "ack fired AND samples reached the buffer."

## Drain Event-Loop Queue After Stop Ack

After `await Promise.race([stopAck, timeout])` resolves, drain the event-loop queue before reading chunks. Yield in 5ms ticks until `totalSamples` stops growing for 3 consecutive ticks. Without this, pending flush messages in the queue (built up during recording under main-thread load) get dropped when the session is deleted. The stopAck and the queue drain serve different purposes — neither alone guarantees chunk completeness.

## Freeze Duration rAF at Top of `stopRecording`

The live preview's _width_ is `progress.duration * sampleRate`, written by the duration rAF tick. If the tick keeps running through the stop handshake/drain, the preview container keeps growing while peaks are skipped → empty peaks rendered into an ever-widening container. At the top of `stopRecording`: `isStoppingRef.current = true` + `cancelAnimationFrame(animationFrameRef.current)`. The tick checks `isStoppingRef` and returns without rescheduling.
