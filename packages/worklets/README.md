# @waveform-playlist/worklets

AudioWorklet processors for waveform-playlist — metering (VU) and recording capture — and the peaks worker both editors use.

Used by `@waveform-playlist/recording`, `@waveform-playlist/browser` (output metering, peaks) and `@dawcore/components` (recording, peaks).

## Features

- **Recording processor** — captures microphone/input audio in the audio rendering thread, with transferable-buffer flushes for low-overhead delivery to the main thread
- **Metering processor** — computes peak/RMS levels per channel for VU meters
- **Context-agnostic loading** — a callback-injection loader works with a native `AudioContext` or a Tone.js (standardized-audio-context) context, so you decide how `addModule` is called

## Installation

```bash
npm install @waveform-playlist/worklets
```

## Usage

Register the worklet module on your `AudioContext` before creating the corresponding `AudioWorkletNode`. Pass in your own `addModule` call — this works whether the context is a native `AudioContext` or a Tone.js context:

```typescript
import { addRecordingWorkletModule } from '@waveform-playlist/worklets';

// Native AudioContext
const ctx = new AudioContext();
await addRecordingWorkletModule((url) => ctx.audioWorklet.addModule(url));

// Tone.js context (standardized-audio-context)
const rawCtx = context.rawContext;
await addRecordingWorkletModule((url) => rawCtx.audioWorklet.addModule(url));

const recorderNode = new AudioWorkletNode(ctx, 'recording-processor');
```

Metering follows the same pattern:

```typescript
import { addMeterWorkletModule, type MeterMessage } from '@waveform-playlist/worklets';

await addMeterWorkletModule((url) => ctx.audioWorklet.addModule(url));

const meterNode = new AudioWorkletNode(ctx, 'meter-processor');
meterNode.port.onmessage = (event: MessageEvent<MeterMessage>) => {
  // A single Float32Array of length 2*N (N = channel count):
  // indices [0..N-1] are per-channel peak, [N..2N-1] are per-channel RMS.
  // The worklet reuses one buffer (zero allocation on the audio thread);
  // each message is a structured-clone copy.
  const data = event.data;
  const channels = data.length / 2;
  for (let ch = 0; ch < channels; ch++) {
    updateVuMeter(ch, data[ch], data[channels + ch]); // peak, rms
  }
};
```

## API

- `addRecordingWorkletModule(addModule: (url: string) => Promise<void>): Promise<void>` — registers the `recording-processor` worklet module via your context's `addModule` callback
- `addMeterWorkletModule(addModule: (url: string) => Promise<void>): Promise<void>` — registers the `meter-processor` worklet module via your context's `addModule` callback
- `recordingProcessorUrl` / `meterProcessorUrl` — the underlying module URLs, for consumers who want to call `audioWorklet.addModule()` directly instead of using the loaders
- `MeterMessage` — a `Float32Array` of length `2*N` (`N` = channel count) posted by the `meter-processor`: `[0..N-1]` per-channel peak, `[N..2N-1]` per-channel RMS. Derive the channel count as `data.length / 2`

## Examples & Documentation

- [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/)

## License

MIT

## The peaks worker

`createWaveformDataWorker()` turns audio channels into the binary format of [waveform-data](https://github.com/bbc/waveform-data.js) (the `.dat` layout) at one scale, in a Web Worker. Both editors use it; `WaveformData.create(buffer)` reads the result.

```typescript
import { createWaveformDataWorker } from '@waveform-playlist/worklets';
import WaveformData from 'waveform-data';

const worker = createWaveformDataWorker();
const channels = [0, 1].map((c) => audioBuffer.getChannelData(c).slice().buffer);
const binary = await worker.generate({
  channels,
  length: audioBuffer.length,
  sampleRate: audioBuffer.sampleRate,
  scale: 128,
  bits: 16,
  splitChannels: true,
});
const waveform = WaveformData.create(binary);
worker.terminate();
```

The worker runs from a `blob:` URL (started with `startSourceWorker` from `@waveform-playlist/core`, which keeps the URL until the worker's first answer). A page whose Content Security Policy has no `blob:` in `worker-src` refuses it: every request then rejects with a hint saying so. A worker that fails rejects what runs, and `isTerminated()` is `true`. `MAX_PEAK_GENERATION_ATTEMPTS` (3) is how often the editors ask for one buffer's peaks, and `peakGenerationFailureText(attempts, err)` their warning for a failed request.

The worker is in its own module: a bundle that imports only the worklet loaders does not carry its script.
