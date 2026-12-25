---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': minor
'@waveform-playlist/browser': minor
'@waveform-playlist/recording': minor
'@dawcore/components': patch
---

Both editors tell a screen reader what happened that is not where the focus is (#1114, #482): an edit that is an undo step, an undo and a redo, audio that has loaded or could not be loaded, Pause, Stop, the end of a play that had an end, a finished or failed export, a recorded take and a recording that failed. Before, nothing said any of it.

One table for both, in core: `AnnouncementText`, with the English `DEFAULT_ANNOUNCEMENT_TEXT`. An app replaces a message with the new `announcementText` prop of `WebAudioProvider` and `MediaElementProvider`, or `editor.announcementText`; `''` silences it. `useAnnounce()` and `editor.announce(message, { assertive? })` say a message of the app's own. `<daw-player>` does not announce anything yet.

A plain Play of a multitrack editor has no end, so "Playback ended" is said only after a play that was given one: a selection, an annotation with continuous play off, an app's `play()` with an end. Under `MediaElementProvider` the end of the audio is one too.

A microphone error with no take asked for says "Microphone not available: …"; "Recording failed: …" is for a take that did not start or was lost. A level meter that fails to start is not announced; it stays in the hook's `error`. Another arrangement, or another `source` of `MediaElementProvider`, handed in during playback says nothing of the playback it ends.

`<daw-editor>`: `startRecording()` without a stream now sends `daw-recording-error`, like the other refused starts, where it only warned. The error of a take too short to save is now "Recording was too short to save. Try recording for longer.", as in React.

`<daw-editor>` refuses a take on a microphone that has ended, before the start and while it is starting, with the words of the React editor and a `daw-recording-error`; before, it recorded silence and saved it. The rule is one function in core, `microphoneRefusal(stream, isStarting?)`.

While a take records, nothing is said but a failure of the recording. Its start is silent, because the open microphone would record the words; an app can give `recordingStarted` a text.

**A live region of your own for one of these is now read besides the announcement:** remove its `role="alert"` or `aria-live` and keep the text (upgrade guide).

Core: also `createAnnouncer` with its types, `ArrangementEditKind`, and an optional `atEnd` on the `'engineStopped'` event and on the `'stopped'` news of `createPlayback`.

Engine: a `subscribe` listener is told the undo step a change made, took back or made again (`ArrangementChangeInfo.edit`, an `ArrangementEdit`). The listener of the engine's `stop` event gets `{ atEnd: true }` when the play came to the end it was given. New for the two editors: `announceArrangement` and `announceFailure`.

Recording: `useIntegratedRecording` has its `error` announced by the provider that plays the arrangement. A take that captured nothing now sets `error` ("No audio data captured") in `useIntegratedRecording` and `useRecording`, where it only warned. The errors of a microphone that went away no longer end in "Request microphone access again.": they are read out, in the words `<daw-editor>` uses.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.29 <16.0.0-0` in `@waveform-playlist/engine` and `@dawcore/components`, and on `@waveform-playlist/engine` `>=16.0.0-next.13 <17.0.0-0` in `@dawcore/components`.
