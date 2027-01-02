# @waveform-playlist/playout

Tone.js-based `PlayoutAdapter` for [`@waveform-playlist/engine`](https://www.npmjs.com/package/@waveform-playlist/engine) — drives playback, recording, and effects on a shared global Tone.js audio context. Used by `@dawcore/react` (the React surface), whose `useToneAdapter` from `@dawcore/react/tone-adapter` makes the `createAdapter` of `WebAudioProvider` from it. For native Web Audio (no Tone.js), see `@dawcore/transport`.

## Installation

```bash
npm install @waveform-playlist/playout
```

Requires `tone` (`^15.0.0`) as a peer dependency — this package doesn't bundle Tone.js, so the version in your app is the one that runs. `@waveform-playlist/engine` is an optional peer; a React app installs this package and `tone` next to `@dawcore/react` (both are optional peers of it, loaded only when `useToneAdapter`'s adapter is built).

### Tone.js versions

Two Tone.js lines satisfy the `^15.0.0` peer range, and both are tested on every pull request (build, type-check and unit tests, including a contract test for the Tone.js internals this package depends on):

|                  | Install                          | Notes                                                          |
| ---------------- | -------------------------------- | -------------------------------------------------------------- |
| Stable (default) | `npm install tone` — 15.1.x      | What the examples and documentation site run.                  |
| Prerelease       | `npm install tone@next` — 15.5.x | Where upstream fixes land; Tone's stable line rarely releases. |

What you gain on `tone@next`: `configureGlobalContext({ sampleRate })` is honoured on the default audio context. On 15.1.x Tone.js ignores the option there, the context runs at the hardware rate, and a warning is logged (use `nativeAudioContext: true` to set the rate on 15.1.x). The function returns the rate actually in use on both.

`next` is a moving prerelease tag. Pin an exact version in your app if you adopt it.

## Usage

```typescript
import { createToneAdapter } from '@waveform-playlist/playout';
import { EditorEngine } from '@waveform-playlist/engine';

const adapter = createToneAdapter();
const engine = new EditorEngine({ adapter });

engine.setTracks(tracks); // ClipTrack[]
engine.play(0);
```

`createToneAdapter()` eagerly creates the shared global Tone.js context before building its audio graph, so `adapter.audioContext` is guaranteed to be the same context the playout's nodes are on.

`adapter.init()` starts that context. It rejects with an error named `NotAllowedError` when the browser does not let it start, mostly without a click. `resumeGlobalAudioContext()`, which resumes the same context for a recording or an effect of your own, rejects in the same way.

### Options

| Option             | Default       | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `effects`          | none          | The master effects chain                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `trackEffects`     | none          | `(trackId) => TrackEffectsFunction \| undefined`, asked each time the adapter builds a track's audio graph                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `soundFontCache`   | none          | MIDI clips play SoundFont samples instead of a PolySynth; swap it later with `adapter.setSoundFontCache()`                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ppqn`             | `192`         | Ticks per quarter note, a whole number from 1 to 2^53 - 1 (`null` is read as not given). Any other value throws an `Error` before anything is built, with the rule and the text of `@dawcore/transport`'s `Transport` (`[waveform-playlist] createToneAdapter: ppqn must be a whole number from 1 to 2^53 - 1, got 1.5`). It is the `PPQ` of `Tone.getTransport()`, which is set only when nothing is on it yet: for Tone.js parts of your own that count in ticks. The song is counted in beats and does not depend on it |
| `outputLatency`    | the browser's | Output latency in seconds, when you know it better than the browser: the playhead waits for it. Also a property of the adapter, to set at any time; `undefined` is not given                                                                                                                                                                                                                                                                                                                                               |
| `roundTripLatency` | none          | Output and input latency together, in seconds, as you measured it, without Tone's look-ahead: a recorded take skips it in the place of `outputLatency`. Also a property, for the takes whose playback begins after it is set                                                                                                                                                                                                                                                                                               |

### Your own Tone.js parts

While an engine plays the adapter, `Tone.getTransport()` runs at the tempos of its arrangement: a `Tone.Loop` every `'4n'`, or an event at `'2:0:0'`, is on the beats of the clips. Create the adapter first, change the tempo with `arrangement.setMusicalTime()` and give the adapter the `ppqn` you count ticks in. The rules and their limits: [Your own Tone.js parts beside the clips](https://naomiaro.github.io/waveform-playlist/docs/framework-agnostic/engine#your-own-tonejs-parts-beside-the-clips).

## Audio context is a standardized-audio-context ponyfill

`getGlobalContext()` / `getGlobalAudioContext()` return Tone.js's global context, whose `rawContext` is **always** a [`standardized-audio-context`](https://github.com/chrisguttandin/standardized-audio-context) ponyfill — **not** a native `BaseAudioContext` / `AudioContext`. This is deliberate: the ponyfill normalizes cross-browser differences (e.g. Firefox `AudioWorkletNode` / `AudioParam`).

Consequences for integration:

- `getGlobalAudioContext() instanceof window.AudioContext` is `false`.
- `getGlobalAudioContext().outputLatency` is `undefined`. The latency is on `engine.outputLatency` (or `adapter.contextOutputLatency`, the browser's figure alone).
- The **native** `AudioWorkletNode` constructor rejects it — `new AudioWorkletNode(getGlobalAudioContext(), 'my-processor')` throws `TypeError: parameter 1 is not of type 'BaseAudioContext'` (same in Chrome and Firefox).

Third-party worklet code should not hardcode the native constructor. Inject the `AudioWorkletNode` constructor and the module loader (the dependency-injection pattern from [`chrisguttandin/limiter-audio-worklet`](https://github.com/chrisguttandin/limiter-audio-worklet) — paired with [`limiter-audio-worklet-processor`](https://github.com/chrisguttandin/limiter-audio-worklet-processor)), or import `AudioWorkletNode` from `standardized-audio-context`, so the code works on a native **or** ponyfilled context. `@waveform-playlist/worklets` follows this exact pattern:

```ts
// caller supplies addModule for whichever context type is in use
await addRecordingWorkletModule((url) => ctx.audioWorklet.addModule(url));
```

If you genuinely need a native `AudioContext`, own it yourself via the web-components adapter surface (`@dawcore/*`), which uses native Web Audio rather than Tone.

## License

MIT
