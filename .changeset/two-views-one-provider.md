---
'@waveform-playlist/browser': major
'@waveform-playlist/core': minor
'@waveform-playlist/ui-components': minor
'@waveform-playlist/spectrogram': patch
---

Two views under one provider: every view follows playback, keeps its own zoom anchor and draws its spectrogram (#803).

- **browser (breaking):** `scrollContainerRef` and `setScrollContainer` (of `usePlaylistControls()` and `useMediaElementControls()` in the last release) are replaced. `usePlaybackControls()` has `getScrollContainers()`, the scrolling element of every view in registration order (one view: `getScrollContainers()[0]`); `registerScrollContainer(element)`, a React 19 ref callback that adds a view and returns its removal (the library's views register themselves; a hand-built view passes a callback that returns its result); and `getViewNumber(element)`, the number the provider gave a view when it first registered. Automatic scroll centres the playhead in every view, each in its own width, and a zoom keeps each view anchored (the pointer anchors the view under it). Removing one view leaves the others following.
- **browser:** the views give every spectrogram canvas their view's number, also on a page with one view, so canvas ids end `@N` (`clip-1-ch0-chunk3@1`). A `SpectrogramIntegration` of your own that parses canvas ids by hand reads them with core's `parseSpectrogramCanvasId`, or takes the parts from the registration.
- **browser (breaking):** `useAnnotationKeyboardControls`' `scrollContainerRef` option is replaced by `getScrollContainers`; a navigation key scrolls the annotation into view in each view it is not fully in. `<KeyboardShortcuts>` passes the provider's.
- **core:** `SpectrogramCanvasRegistration` has optional `viewNumber` and `getScrollContainer`. `buildSpectrogramCanvasId` appends `@${viewNumber}` when given one (a TypeError for one that is not a safe integer of 1 or more), and `parseSpectrogramCanvasId` reads it back. An id built without a view number is unchanged.
- **ui-components:** `SpectrogramChannel` takes `getViewNumber` and `getScrollContainer` (read when a canvas registers; `SmartChannel` passes `spectrogramGetViewNumber` and `spectrogramGetScrollContainer`). `WaveformFrame`'s `scrollContainerRef` may return a cleanup, which the frame passes to React.
- **ui-components:** when `SpectrogramChannel` mounts new canvases for a new range or row height, it calls `onCanvasUnregister` with each old canvas's id before `onCanvasRegister` with the new canvas under the same id, where it used to register over the live id. Every registration now has its own removal, so a log of the two callbacks pairs up.
- **spectrogram:** the provider keeps its canvases per view, so a spectrogram track draws in every view, each at its own row height, its on-screen chunks first. In development it warns once when one canvas id is registered by a second canvas while the first is registered (two views that give a clip's canvases the same ids, one of which stays blank).
