---
sidebar_position: 1
description: 'Quick-start guide for @dawcore/components — install, set up, render your first multitrack editor.'
---

# Getting Started with Web Components

`@dawcore/components` ships framework-agnostic Web Components for multi-track audio editing. Drop `<daw-editor>` into any HTML page — no React, no build step required.

## Installation

```bash
npm install @dawcore/components
```

Peer dependencies:

```bash
npm install @waveform-playlist/core @waveform-playlist/engine
```

Audio backend — choose one:

```bash
npm install @dawcore/transport          # Native Web Audio (recommended)
# or
npm install @waveform-playlist/playout tone  # Tone.js (required for MIDI playback today)
```

Recording needs no other package: `@waveform-playlist/worklets` comes with `@dawcore/components`.

## Minimal setup

```html
<script type="module">
  import '@dawcore/components';
  import { NativePlayoutAdapter } from '@dawcore/transport';

  const editor = document.querySelector('daw-editor');
  editor.adapter = new NativePlayoutAdapter(new AudioContext());
</script>

<daw-editor id="editor" samples-per-pixel="1024" wave-height="100" timescale>
  <daw-track src="/audio/drums.opus" name="Drums"></daw-track>
  <daw-track src="/audio/bass.opus" name="Bass"></daw-track>
  <daw-track src="/audio/synth.opus" name="Synth"></daw-track>
</daw-editor>

<daw-transport for="editor">
  <daw-play-pause-button></daw-play-pause-button>
  <daw-stop-button></daw-stop-button>
</daw-transport>
```

The editor loads audio, generates waveforms, and handles playback.

## Important: AudioContext + adapter are required

`<daw-editor>` does **not** create an `AudioContext` for you. You must:

1. Create an `AudioContext` (`new AudioContext()` or `new AudioContext({ sampleRate: 48000 })`)
2. Instantiate a `PlayoutAdapter` (e.g., `NativePlayoutAdapter` from `@dawcore/transport`)
3. Assign it to `editor.adapter`

This is intentional — it lets consumers choose their audio backend (native Web Audio or Tone.js) and keeps `AudioContext` lifecycle in your hands.

The `<daw-track>` elements wait for the adapter: once it is set, they enter the editor in document order and their audio loads. A track whose audio cannot be loaded stays in the editor and fires `daw-track-error` (its clip is drawn failed when its length is known: a `duration` on the clip element, or `peaks-src`); `editor.retryTrack(trackId)` loads it again. A download that stops arriving (no response, or no new bytes, for 30 seconds) fails the same way (each `daw-clip-error` carries an `Error` whose `name` is `'TimeoutError'`); one that keeps arriving is never cut off. The 30 seconds belong to the editor's own arrangement and cannot be changed for tracks declared in markup: an arrangement you build and hand in (`editor.arrangement = createArrangement({ tracks, sourceStallTimeout, sourceTimeout })`) sets its own limits, see [A load that takes too long](/docs/framework-agnostic/engine#a-load-that-takes-too-long). A `peaks-src` file that stops arriving fails after 30 seconds too: the editor warns and draws the clip from its audio.

## Memory use of decoded audio

`<daw-editor>` decodes each clip's source whole into an `AudioBuffer` before it plays: 4 bytes per sample per channel at the `AudioContext`'s rate, about **1.38 GB for one hour of stereo audio at 48 kHz**, whatever the file's format or size (a 39 MB Opus file and a 635 MB WAV of the same hour decode to the same 1.38 GB). While a file decodes the page needs two to three times that, more for an uncompressed file in Chrome and Safari; the runs in three browsers are in the table under [Memory Use of Decoded Audio](/docs/react/guides/loading-audio#memory-use-of-decoded-audio) (the same loader serves both editors). The library sets no limit and gives no warning.

For long material to be played rather than edited (a podcast, an audiobook, hours of recording), use [`<daw-player>`](/examples/wc-player): it plays one file through an audio element, which streams it, and decodes nothing up front; its waveform comes from pre-computed peaks (`peaks-src`), or it shows a scrubber without them, also when the peaks file cannot be loaded or receives no data for 30 seconds; `daw-ready` fires either way.

## Prevent unstyled annotation labels while loading

A page can declare annotations in its HTML: a `<daw-annotation-track>` with `<daw-annotation>` children, whose text is each label ([`COMPONENTS.md`](https://github.com/naomiaro/waveform-playlist/blob/main/packages/dawcore/COMPONENTS.md#daw-annotation-track)). Until `@dawcore/components` has loaded, a `<daw-annotation>` is not yet defined and its text is ordinary page text, so a page with `<daw-annotation>` elements in its HTML shows every label until the module's import has finished. This CSS hides those labels, and only them, until then:

```css
daw-annotation:not(:defined) {
  visibility: hidden;
  animation: reveal-unregistered-annotation 2s step-end forwards;
}

@keyframes reveal-unregistered-annotation {
  to {
    visibility: visible;
  }
}
```

Once defined, the element hides its own text, and the views of its track draw the label: the editor's annotation lane (with `box-label="text"`, the default) and `<daw-annotation-list>`. If the script never loads, or takes longer than two seconds, the animation shows the labels after two seconds, so they stay readable; a label that is defined later is hidden again. The hidden labels keep their space on the page until the element is defined. `<daw-track>` and the clip elements carry no text, so they need no rule.

## Screen readers

`<daw-editor>` tells a screen reader what happened that is not where the focus is: an edit, an undo, a stop, a finished export, audio that could not be loaded. Translate, change or silence a message with `editor.announcementText`, and say something of your own with `editor.announce('Mix saved')`: [Screen Reader Announcements](/docs/react/guides/screen-readers#in-daw-editor). `<daw-player>` has both too, and announces its audio, Pause, Stop and the end of playback.

## Try it on this site

Runnable examples — rendered with `@dawcore/components` directly, no React in the audio path:

- [**Basic**](/examples/wc-basic) — Minimal `<daw-editor>` with the native Web Audio adapter
- [**Multiclip**](/examples/wc-multiclip) — Multiple `<daw-audio-clip>` per track, drag/trim/split, pre-computed peaks via `<daw-keyboard-shortcuts>`
- [**Player**](/examples/wc-player) — Lightweight single-track `<daw-player>`: HTMLMediaElement streaming, pre-computed peaks or scrubber fallback, playback rate

## Run it locally

For the full set (programmatic, record, spectrogram, beats-grid, metronome, automation, analyser, plus Tone.js variants including MIDI), clone the repo:

```bash
git clone https://github.com/naomiaro/waveform-playlist.git
cd waveform-playlist
pnpm install
pnpm example:dawcore-native    # Native Web Audio backend
pnpm example:dawcore-tone      # Tone.js backend (includes MIDI)
```

## Next steps

For the complete element catalog, audio-backend comparison, MIDI loading, recording reference, and CSS theming, see the [`@dawcore/components` README](https://github.com/naomiaro/waveform-playlist/blob/main/packages/dawcore/README.md).

Using React instead? → [React Getting Started](/docs/react/getting-started/installation)
