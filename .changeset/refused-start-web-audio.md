---
'@waveform-playlist/playout': patch
'@dawcore/transport': patch
'@waveform-playlist/engine': patch
'@waveform-playlist/media-element-playout': patch
---

A play the browser refuses is reported under `WebAudioProvider` and `<daw-editor>` too. Without a user gesture the browser leaves the audio context's `resume()` pending, so the play waited with nothing heard: the button said Pause, `onPlayRefused` was not called, no `daw-error` was sent, and the first press of the button only ended the wait. `init()` of `NativePlayoutAdapter` and of `createToneAdapter()` now asks the browser right before it resumes (core's `askToStart`) and rejects with an error named `NotAllowedError`. The play ends at once, and the first press plays. A play that waited no longer starts by itself when something else lets the audio run. An adapter of your own needs the same line.

Refused although it could start, in WebKit, and in Chromium started with `--autoplay-policy=user-gesture-required`: a play without a click, more than about 5 seconds after the app resumed the context in a click and suspended it before any audio had run. Let the context run for a moment first. Not found, in WebKit, where the play still waits: a play in a frame from another site, started just after a click in the outer page; one by the Escape key; and one without a click more than about 5 seconds after the last, while the page plays something else or has the microphone open with its track disabled. WebKit's `navigator.mediaSession.playbackState` reads `'playing'` after the first play and stays so: an app that shows it sets it itself.

`@waveform-playlist/engine`: the documentation of `PlayoutAdapter.init()` shows the line. `@waveform-playlist/media-element-playout`: a muted player whose `AudioContext` may start without a click is no longer refused: one whose context has run before, or, in WebKit, any while the page has the microphone open. It uses core's `isNewElementAllowed` and `askToStart`.
