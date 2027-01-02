---
'@waveform-playlist/playout': patch
'@dawcore/react': patch
'@dawcore/components': patch
---

A take the browser refuses is over at once, in both editors. Without a click or a key press a browser can leave the audio context's `resume()` pending (in our runs, with fake devices, Chromium, Firefox and WebKit do so for a stream of the app's own; an open microphone lets audio start in all three), and the start of a take waited for it with nothing said: a later press of Record did nothing until Stop. Now `startRecording()` of `useIntegratedRecording` and `useRecording` resolves `false` with an `error` named `NotAllowedError`, `<daw-editor>` sends `daw-recording-error` with one, a screen reader hears "Recording failed: …", and the next press records. A take that waited no longer starts by itself when something else lets the audio run: start it in that click. `requestMicAccess()` and `changeDevice()` did not return when the browser denied the microphone and there was no click; they return, with `error` saying why. `resumeGlobalAudioContext()` of `@waveform-playlist/playout` rejects with that error where its promise stayed pending.

Refused although it could start, in WebKit, and in Chromium started with `--autoplay-policy=user-gesture-required`: a take of a stream of the app's own, without a click, more than about 5 seconds after the app resumed the context in a click and suspended it before any audio had run.

`@dawcore/react` needs `@waveform-playlist/playout` 15.0.2-next.9 or later, and `@dawcore/components` needs `@waveform-playlist/core` 15.1.0-next.7 or later.
