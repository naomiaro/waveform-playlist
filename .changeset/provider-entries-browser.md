---
'@waveform-playlist/browser': major
---

One entry per provider, and `WebAudioProvider` loads no engine of its own (#892). An app now reaches only the engine it uses: with `MediaElementProvider` it builds without `@waveform-playlist/playout` or `tone` installed, under esbuild (which stopped with `Could not resolve "@waveform-playlist/playout"`), webpack (which warned `Module not found`) and `tsc` with `skipLibCheck: false` (TS2307).

- `@waveform-playlist/browser` keeps what works under both providers. `WebAudioProvider` and everything that works under it alone (its hooks, the arrangement hooks, `Waveform`, `WaveformEditor`, `WaveformRoot`, the track controls, `ClipInteractionProvider`, the loop and zoom buttons, `MasterVolumeControl`, `useRecordingSession`, the spectrogram integration context) move to `@waveform-playlist/browser/web-audio`. `MediaElementProvider`, `MediaElementWaveform`, `MediaElementWaveformRoot`, `usePlaybackRate`, `useMediaElementTrack` and `PlaybackRateSelect` move to `@waveform-playlist/browser/media-element`.
- `createAdapter` is required, and may return a promise. A new function builds a new engine, as a new `adapter` does on `<daw-editor>`, with a development warning when it is new on three renders in a row. The new entry `@waveform-playlist/browser/tone-adapter` has `useToneAdapter({ effects, trackEffects, soundFontCache, sampleRate })`, the Tone.js engine: it imports `@waveform-playlist/playout` and `tone` when the provider builds an engine, not when the app loads.
- Removed from `WebAudioProvider`: `effects`, `trackEffects` and `soundFontCache` (options of `useToneAdapter`). Its `sampleRate` is only the rate until the first engine exists; `useToneAdapter`'s asks Tone.js for a rate.
- The parts of `@waveform-playlist/browser/tone` work inside a `WebAudioProvider`: `<ExportWavButton />` threw `useTimeline must be used within WebAudioProvider`, because that entry held a second copy of the provider's contexts. The entries now share one.
- An optional engine or `@dawcore/wam` that is not installed fails at run time, with the install command, instead of failing an esbuild build.
