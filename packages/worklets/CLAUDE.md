# Worklets Package (`@waveform-playlist/worklets`)

## TypeScript Configuration

**Decision:** Worklet source files (`src/worklet/*.worklet.ts`) and tests (`src/__tests__/*`) are excluded from the main `tsconfig.json`. Worklet files are type-checked separately via `tsconfig.worklet.json` using `@types/audioworklet`.

**Why:** Worklet files run in the AudioWorklet scope which has different globals (`sampleRate`, `AudioWorkletProcessor`, `registerProcessor`) that conflict with `lib: ["DOM"]`. The separate tsconfig uses `"lib": ["ES2020"]` and `"types": ["audioworklet"]` to provide the correct types without DOM conflicts.

**Typecheck:** the `typecheck` script runs all three: `tsconfig.json`, `tsconfig.worklet.json` (the worklet files) and `tsconfig.test.json` (the tests).

**Tests:** Use `vi.stubGlobal()` to mock AudioWorklet globals. Typed via `MockProcessor` interface — avoid raw `any`.

## Exports

- `recordingProcessorUrl` — URL of the built recording-processor worklet file (`new URL('./worklet/…', import.meta.url)`)
- `meterProcessorUrl` — URL of the built meter-processor worklet file, the same way
- `addRecordingWorkletModule(addModuleFn)` — register recording-processor via callback injection (preferred)
- `addMeterWorkletModule(addModuleFn)` — register meter-processor via callback injection (preferred)
- `MeterMessage` — a `Float32Array` of length 2×N: the N channels' peaks, then their RMS (worklet → main thread)
- `createWaveformDataWorker()`, `WaveformDataWorker`, `WaveformDataRequest` (`src/peaks/waveformDataWorker.ts`) — the peaks worker of both editors (the BBC waveform-data generator, with the 16-bit trailing-bin fix), resolving the `.dat` binary. Started with core's `startSourceWorker` (core is a dependency of this package); it logs nothing but an answer to no request, and the caller warns once per failed request
- `MAX_PEAK_GENERATION_ATTEMPTS`, `peakGenerationFailureText` (`src/peaks/peakGenerationAttempts.ts`) — both editors stop asking for a buffer's peaks after 3 failed requests, and warn with this text

## The Peaks Worker Stays Out of the Worklet Loaders' Bundle

**Rule:** the peaks worker lives in `src/peaks/`, re-exported from `index.ts`, and nothing the worklet loaders use imports it. With `sideEffects: false` a bundle that imports only `addRecordingWorkletModule` / `addMeterWorkletModule` / the URLs leaves its script out. `packages/browser/src/__tests__/workersTreeShake.test.ts` bundles this entry with esbuild and checks it, with core's entry and a control that does carry the script. It is in this package, not core, so that a bundle of core (the transport's) carries no worker script either.

## Cross-Context Worklet Loading (limiter-audio-worklet Pattern)

`addRecordingWorkletModule(addModuleFn)` and `addMeterWorkletModule(addModuleFn)` accept a callback `(url: string) => Promise<void>` so the caller provides the appropriate `addModule` for their context type. This works with both native `AudioContext` and standardized-audio-context (Tone.js). Follows the SAC (standardized-audio-context) callback injection pattern. Prefer these over importing `recordingProcessorUrl`/`meterProcessorUrl` directly.

## Recording Processor Start Message

- **Do NOT send `sampleRate` in the `start` message** — The processor uses the AudioWorklet global `sampleRate` (always correct for the context). A rate in the message can differ from the AudioContext's actual rate.
- **Required fields:** `{ command: 'start', channelCount }` — channelCount configures per-channel buffers.

## Recording Processor `startTime`

- Every message carries `startTime`: when the first sample of this recording was captured, in seconds on the context's clock, or `null` before one was. It is counted back from the samples captured so far, so a late `start` command or a message that waits on a busy main thread does not change it. The editors give it to the engine as the take's `captureStart()`.

## Recording Processor Transferable Buffers

- `flushBuffers()` posts `Float32Array.subarray(0, samplesCollected)` views with their underlying `ArrayBuffer`s in the transfer list. After transfer, `this.buffers[i]` is detached → non-final flushes reallocate replacements. Saves slice() + structuredClone memcpy on both threads.
- `flushBuffers(final = true)` skips reallocation — recording is over.

## Recording Processor Stop Handshake

- `stop` command **always** sends a terminal `done: true` message (even with empty buffer). Main thread must `await` it before reading accumulated chunks — `port.postMessage` is async, so a synchronous read after sending `stop` misses the final partial buffer (~16ms loss per recording).
- Pattern: `await Promise.race([stopAck, setTimeout(1000)])` so a closed/crashed context can't hang the caller.
- After the final flush, drop `this.buffers = []` and zero `this.bufferSize = 0`. The flush detached those buffers, and writes into detached typed-array memory are silently ignored. The next `start` allocates new ones, so one node can record several takes.
- **`stop` is idempotent** — a stop before any `start`, or a second stop after stop, still posts the terminal `done: true` (with no channels) instead of throwing on the empty `buffers` array. Redundant stops from unmount cleanup or double-clicks must never break the always-ack contract.

## IDE-Friendly Worklet Types via Nested tsconfig

- `src/worklet/tsconfig.json` (extends `../../tsconfig.worklet.json`) gives VS Code the right compiler options for files in this directory. The IDE's TypeScript service uses a closest-tsconfig.json algorithm and doesn't auto-discover `tsconfig.worklet.json` (non-default name) — without the nested file, the IDE falls back to the package's main config (lib: DOM, no `audioworklet` types) and shows spurious "port does not exist" / "Cannot find name registerProcessor" errors. After tsconfig changes, `Cmd+Shift+P → "TypeScript: Restart TS Server"` to clear the IDE's cached project graph.

## Float32Array.buffer Cast for Transfer List

- TS 5.7+ types `Float32Array.buffer` as `ArrayBufferLike` (= `ArrayBuffer | SharedArrayBuffer`), so pushing it into `ArrayBuffer[]` for the postMessage transfer list fails strict checking. AudioWorklet inputs are always ArrayBuffer-backed (SharedArrayBuffer needs cross-origin-isolation that the standard `source.connect()` flow doesn't trigger), so cast at the source: `transfer.push(buf.buffer as ArrayBuffer)`. The cast asserts a real runtime invariant — don't "fix" it with an `instanceof SharedArrayBuffer` branch.
