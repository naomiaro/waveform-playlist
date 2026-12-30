# Waveform Playlist

A multi-track audio editor and player built with React, Tone.js, and the Web Audio API. Features canvas-based waveform visualization, drag-and-drop clip editing, and professional audio effects.

<p align="center">
  <img src="https://raw.githubusercontent.com/naomiaro/waveform-playlist/main/website/static/img/waveform-playlist.png" alt="Waveform Playlist Screenshot" width="800">
</p>

<p align="center">
  <a href="https://discord.gg/dsZZBpmD7k"><img src="https://img.shields.io/badge/Discord-join%20the%20community-5865F2?logo=discord&logoColor=white" alt="Join the dawcore Discord"></a>
</p>

## Features

- **Multi-track editing** - Multiple clips per track with drag-to-move and trim
- **Waveform visualization** - Canvas-based rendering with zoom controls
- **20+ audio effects** - Reverb, delay, filters, distortion, and more via Tone.js
- **Recording** - AudioWorklet-based recording with live waveform preview
- **Export** - WAV export with effects, individual tracks or full mix
- **Annotations** - Time-synced text annotations with keyboard navigation
- **Theming** - Full theme customization with dark/light mode support
- **MIDI playback** - MIDI file parsing with piano roll visualization and SoundFont sample playback
- **TypeScript** - Full type definitions included

## Stable and next

Waveform Playlist is published on two lines:

| Line       | npm tag             | Docs and examples                                                                               | Branch                                                            |
| ---------- | ------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **Stable** | `latest`            | [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/)           | [`main`](https://github.com/naomiaro/waveform-playlist/tree/main) |
| **Next**   | `next`: prereleases | [naomiaro.github.io/waveform-playlist/next](https://naomiaro.github.io/waveform-playlist/next/) | [`dev`](https://github.com/naomiaro/waveform-playlist/tree/dev)   |

**This README describes next**, the code on `dev`, and its links go to the next docs. The stable release's README is [on `main`](https://github.com/naomiaro/waveform-playlist/blob/main/README.md). On next the React packages are one package, `@dawcore/react`; the stable release (v19) has them as `@waveform-playlist/browser`, `ui-components`, `annotations`, `recording` and `spectrogram`. To move a project from stable to next, see the [upgrade guide of the next docs](https://naomiaro.github.io/waveform-playlist/next/docs/react/upgrading#from-v19-to-v20); from v16 to v17, from v17 to v18 or from v18 to v19, the [stable one](https://naomiaro.github.io/waveform-playlist/docs/react/upgrading).

## Install

Next (prereleases), which this README describes:

```bash
npm install @dawcore/react@next @waveform-playlist/playout@next @waveform-playlist/core@next tone @dnd-kit/react
```

Stable (v19), whose React package is `@waveform-playlist/browser`:

```bash
npm install @waveform-playlist/browser @waveform-playlist/playout @waveform-playlist/core tone @dnd-kit/react
```

`tone`, `@waveform-playlist/playout` (the Tone.js engine) and `@dnd-kit/react` are peer dependencies of `@dawcore/react`. So are `react`, `react-dom`, `styled-components`, `@dnd-kit/dom` and `@dnd-kit/abstract`, which npm 7 and later installs for you (Yarn does not). `@waveform-playlist/core` is listed because your own code imports from it.

**On next, add `@next` to every `@waveform-playlist/*` and `@dawcore/*` package you install,** not only the ones above. When next moves to a new major, a `latest` package beside `@next` ones can fail its own peer ranges (`@dawcore/react` peers on the majors of its engines). The commands in the next docs carry the tag already.

**React:** React 19 is required.

Without the Tone.js engine (npm then installs neither `@waveform-playlist/playout` nor `tone`):

- MediaElement playout: `npm install @dawcore/react@next @waveform-playlist/media-element-playout@next @dnd-kit/react`
- Your own adapter: `npm install @dawcore/react@next @waveform-playlist/engine@next @dnd-kit/react` (`engine` for the `PlayoutAdapter` type), and pass `createAdapter` to the provider

An engine is imported only by the entries that use it: `@dawcore/react/tone-adapter` (`useToneAdapter`), `/tone` and `/recording` import `@waveform-playlist/playout`, and `@dawcore/react/media-element` imports `@waveform-playlist/media-element-playout`. An entry you do not import never asks a bundler for its engine ([#892](https://github.com/naomiaro/waveform-playlist/issues/892)); `WebAudioProvider` itself loads no engine, so its `createAdapter` prop is required.

Annotations, recording and spectrograms are entries of `@dawcore/react`: nothing more to install, except that an app that records needs `@waveform-playlist/playout` and `tone`. The entries and the other packages are listed under [Packages](#packages); [Installation](https://naomiaro.github.io/waveform-playlist/next/docs/react/getting-started/installation) has the setup for each.

## Quick Start

```tsx
import { PlayPauseButton, StopButton } from '@dawcore/react';
import { WebAudioProvider, Waveform, useCreateArrangement } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function App() {
  const createAdapter = useToneAdapter();
  // The arrangement owns the tracks; it fetches and decodes the file once the provider has its audio context
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/song.mp3', name: 'My Track' }),
  ]);

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <div>
        <PlayPauseButton />
        <StopButton />
      </div>
      <Waveform />
    </WebAudioProvider>
  );
}
```

## Documentation

- [**Live Examples**](https://naomiaro.github.io/waveform-playlist/next/examples/stem-tracks) - Interactive demos
- [**Getting Started**](https://naomiaro.github.io/waveform-playlist/next/docs/react/getting-started/installation) - Installation and basic usage
- [**Guides**](https://naomiaro.github.io/waveform-playlist/next/docs/react/guides/loading-audio) - In-depth tutorials
- [**API Reference**](https://naomiaro.github.io/waveform-playlist/next/docs/react/api/components) - Component and hook documentation
- [**Upgrade guide**](https://naomiaro.github.io/waveform-playlist/next/docs/react/upgrading) - From stable to next (v19 to v20: one React package), and from v16 to v17, from v17 to v18 and from v18 to v19, one section per change

## Community

- [**Discord**](https://discord.gg/dsZZBpmD7k) - Chat, get help, and share what you're building on the dawcore server
- [**Issues**](https://github.com/naomiaro/waveform-playlist/issues) - Bug reports and feature requests
- [**Code of Conduct**](CODE_OF_CONDUCT.md) - The standards we hold this community to, on GitHub and Discord

## Examples

| Example                                                                                                           | Description                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Minimal](https://naomiaro.github.io/waveform-playlist/next/examples/minimal)                                     | One track and the transport buttons                                                                                                                                               |
| [New Tracks](https://naomiaro.github.io/waveform-playlist/next/examples/newtracks)                                | Drop audio files to add tracks; remove them again                                                                                                                                 |
| [Stem Tracks](https://naomiaro.github.io/waveform-playlist/next/examples/stem-tracks)                             | Multi-track playback with mute/solo/volume controls                                                                                                                               |
| [Effects](https://naomiaro.github.io/waveform-playlist/next/examples/effects)                                     | 20 Tone.js effects with real-time parameter control                                                                                                                               |
| [WAM! Kick It Up a Notch](https://naomiaro.github.io/waveform-playlist/next/examples/wam-effects)                 | Host WAM 2.0 plugins with community library, native GUIs, and mixed Tone+WAM chains                                                                                               |
| [Recording](https://naomiaro.github.io/waveform-playlist/next/examples/recording)                                 | Live recording with VU meter and waveform preview                                                                                                                                 |
| [Multi-Clip](https://naomiaro.github.io/waveform-playlist/next/examples/multi-clip)                               | Drag-and-drop clip editing with trim handles                                                                                                                                      |
| [Custom Drag Setup](https://naomiaro.github.io/waveform-playlist/next/examples/custom-drag-setup)                 | The same clip editing with your own `DragDropProvider` and `ClipInteractionOptions`                                                                                               |
| [Annotations](https://naomiaro.github.io/waveform-playlist/next/examples/annotations)                             | Time-synced text with keyboard navigation                                                                                                                                         |
| [Waveform Data](https://naomiaro.github.io/waveform-playlist/next/examples/waveform-data)                         | Pre-computed peaks for fast loading                                                                                                                                               |
| [MIDI](https://naomiaro.github.io/waveform-playlist/next/examples/midi)                                           | MIDI file playback with piano roll and SoundFont samples                                                                                                                          |
| [MIDI Clip Splitting](https://naomiaro.github.io/waveform-playlist/next/examples/midi-split)                      | Split MIDI clips at the playhead (S) and undo; clip headers show the halves                                                                                                       |
| [Beats & Bars](https://naomiaro.github.io/waveform-playlist/next/examples/beats-and-bars)                         | Beats and bars ruler at the tempos of the song, with a tempo change to try, a timeline grid toggle, and one Snap value for clip drags, selections and seek clicks in either scale |
| [Tone Transport](https://naomiaro.github.io/waveform-playlist/next/examples/tone-transport)                       | Your own Tone.js loops, sequences and events on Tone's Transport beside the editor's clips, with a readout of how far apart they are                                              |
| [Fades](https://naomiaro.github.io/waveform-playlist/next/examples/fades)                                         | Fade in/out with configurable curves                                                                                                                                              |
| [Stereo](https://naomiaro.github.io/waveform-playlist/next/examples/stereo)                                       | Stereo waveform rendering and pan controls                                                                                                                                        |
| [Spectrogram](https://naomiaro.github.io/waveform-playlist/next/examples/mir-spectrogram)                         | FFT-based spectrogram visualization                                                                                                                                               |
| [Multiple Views](https://naomiaro.github.io/waveform-playlist/next/examples/multiple-views)                       | Two views under one provider: both follow playback and draw the spectrogram; one built from `@dawcore/react/ui` parts                                                             |
| [Media Element](https://naomiaro.github.io/waveform-playlist/next/examples/media-element)                         | HTMLMediaElement playout with playback rate; `?t=8` puts the first player's cursor at 8 seconds                                                                                   |
| [Media Element Annotations](https://naomiaro.github.io/waveform-playlist/next/examples/media-element-annotations) | Time-synced annotations on streamed audio with pre-computed peaks                                                                                                                 |
| [Styling](https://naomiaro.github.io/waveform-playlist/next/examples/styling)                                     | Bar width, gaps, rounded bars, gradients, and theme colors                                                                                                                        |
| [Flexible API](https://naomiaro.github.io/waveform-playlist/next/examples/flexible-api)                           | Custom playheads, timestamps, and full UI customization                                                                                                                           |
| [Mobile Multi-Clip](https://naomiaro.github.io/waveform-playlist/next/examples/mobile-multi-clip)                 | Clip editing with touch: hold to drag                                                                                                                                             |
| [Mobile Annotations](https://naomiaro.github.io/waveform-playlist/next/examples/mobile-annotations)               | Annotations with touch: tap to play, hold to resize                                                                                                                               |
| [Web Components — Basic](https://naomiaro.github.io/waveform-playlist/next/examples/wc-basic)                     | Minimal `<daw-editor>` on the native Web Audio backend, no React in the audio path                                                                                                |
| [Web Components — Multiclip](https://naomiaro.github.io/waveform-playlist/next/examples/wc-multiclip)             | Multiple clips per track with drag, trim, split and pre-computed peaks via `<daw-audio-clip>`                                                                                     |
| [Web Components — Player](https://naomiaro.github.io/waveform-playlist/next/examples/wc-player)                   | Lightweight `<daw-player>` single-track player: HTMLMediaElement streaming, pre-computed peaks, no Tone.js                                                                        |

## Packages

| Package                             | Description                                                                      |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| `@dawcore/react`                    | The React components, hooks and contexts: one package, imported by entry (below) |
| `@waveform-playlist/core`           | Types, utilities, and clip/track creation                                        |
| `@waveform-playlist/engine`         | Framework-agnostic timeline engine with pure operations                          |
| `@waveform-playlist/playout`        | Tone.js audio engine                                                             |
| `@waveform-playlist/webaudio-peaks` | Peak extraction from AudioBuffer or sample arrays                                |

**The entries of `@dawcore/react`.** An entry is imported, never installed, and an app loads only the entries it imports:

| Entry                          | What it exports                                                                                                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@dawcore/react`               | What works under either provider: the context hooks, the buttons and controls, the view parts, the shortcut hooks                                                      |
| `@dawcore/react/web-audio`     | `WebAudioProvider`, `Waveform`, `WaveformRoot`, the arrangement hooks, the clip interaction parts                                                                      |
| `@dawcore/react/media-element` | `MediaElementProvider`, `MediaElementWaveform` and its root: HTMLMediaElement playout with pitch-preserving playback rate                                              |
| `@dawcore/react/tone-adapter`  | `useToneAdapter`: the Tone.js engine for `WebAudioProvider`                                                                                                            |
| `@dawcore/react/tone`          | The effects hooks, `useExportWav`, `useOutputMeter`, the WAM pieces                                                                                                    |
| `@dawcore/react/ui`            | Styled UI components driven by props (buttons, sliders, channels, `SegmentedVUMeter`) and the theme                                                                    |
| `@dawcore/react/annotations`   | Time-synced text annotations with drag editing                                                                                                                         |
| `@dawcore/react/recording`     | AudioWorklet recording with live waveform preview (requires [setup](https://naomiaro.github.io/waveform-playlist/next/docs/react/guides/recording#audioworklet-setup)) |
| `@dawcore/react/spectrogram`   | React `SpectrogramProvider` + UI (menu items, settings modal). Computation/worker/orchestrator are imported from `@dawcore/spectrogram`.                               |

**Optional packages:**

| Package                                    | Description                                                                                                                                                                                                                                                                       |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@dawcore/midi`                            | `loadMidiTracks` and `addMidiTracks`: a `.mid` file as MIDI tracks for the arrangement, with its tempos, drawn as piano rolls and played with SoundFont or PolySynth, and the MIDI parser. Framework-agnostic; the web components use it too. Replaces `@waveform-playlist/midi`. |
| `@waveform-playlist/worklets`              | Shared AudioWorklet processors for metering and recording, and the peaks worker (auto-installed with `@dawcore/react` and `@dawcore/components`)                                                                                                                                  |
| `@waveform-playlist/media-element-playout` | HTMLMediaElement-based playout with pitch-preserving playback rate                                                                                                                                                                                                                |

## Key Hooks

```tsx
// The arrangement owns the tracks and loads their audio: pass it to <WebAudioProvider arrangement>
const arrangement = useCreateArrangement(() => [
  audioTrack({ src: '/audio/vocals.mp3', name: 'Vocals' }),
  audioTrack({ src: '/audio/drums.mp3', name: 'Drums' }),
]);

// Where each file is (pending, loaded, failed), and arrangement.retry(src)
const { pendingCount, failedCount } = useArrangementSources(arrangement);

// Add a dropped file: the user's edit, so one undo step (an add is none unless
// asked; below the provider, useArrangement() returns the same arrangement)
arrangement.addTrack(audioTrack({ src: file }), { undoable: true });

// Playback controls
const { play, pause, stop, seekTo } = usePlaybackControls();

// Playback state, refs and per-frame callbacks for 60fps UI
const { isPlaying } = useIsPlaying();
// visualTimeRef: the position to show; currentTimeRef: the one to play or seek from
const { visualTimeRef, currentTimeRef } = usePlaybackRefs();

// Where the cursor rests (changes on seek, pause and stop)
const { currentTime } = useCurrentTime();

// Zoom controls, and the zoom level (re-renders on a zoom)
const { zoomIn, zoomOut } = useEditorControls();
const { samplesPerPixel } = useZoom();

// Master effects chain (from @dawcore/react/tone)
const { masterEffects, toggleBypass, updateParameter } = useDynamicEffects();

// WAV export (from @dawcore/react/tone)
const { exportWav, isExporting, progress } = useExportWav();

// Recording (from @dawcore/react/recording): the take is added to the arrangement's track (one undo step)
const { startRecording, stopRecording, isRecording } = useIntegratedRecording(
  arrangement,
  selectedTrackId
);
```

## Web Components (Experimental)

`@dawcore/components` provides framework-agnostic Web Components for multi-track audio editing — no React required. Built with Lit, adapter-pluggable: choose between `@dawcore/transport` (native Web Audio) or `@waveform-playlist/playout` (Tone.js).

On next, add `@next` to each `@waveform-playlist/*` and `@dawcore/*` package below (not to `tone`), as above.

```bash
npm install @dawcore/components @waveform-playlist/core @waveform-playlist/engine
```

Audio backend (choose one):

```bash
npm install @dawcore/transport          # Native Web Audio (multi-tempo, multi-meter, metronome)
# or
npm install @waveform-playlist/playout tone  # Tone.js (effects, MIDI synths)
```

```html
<script type="module">
  import '@dawcore/components';
  import { NativePlayoutAdapter } from '@dawcore/transport';

  const editor = document.querySelector('daw-editor');
  const adapter = new NativePlayoutAdapter(new AudioContext());
  editor.adapter = adapter;
</script>

<daw-editor id="editor" clip-headers interactive-clips timescale>
  <daw-track name="Vocals">
    <daw-audio-clip src="/audio/vocals.mp3" start="0" duration="10"></daw-audio-clip>
  </daw-track>
  <daw-keyboard-shortcuts playback splitting undo></daw-keyboard-shortcuts>
</daw-editor>

<daw-transport for="editor">
  <daw-play-pause-button></daw-play-pause-button>
  <daw-stop-button></daw-stop-button>
  <daw-record-button></daw-record-button>
</daw-transport>
```

**Features:**

- Declarative `<daw-track>` and clip elements with auto-loading
- Imperative API for programmatic mutation — `editor.addTrack/removeTrack/updateTrack/addClip/removeClip/updateClip` and `editor.ready()` for engine bootstrap before any track loads
- Adapter-pluggable — choose Native Web Audio or Tone.js backend
- Clip move, trim, and split with collision detection
- Undo/redo with transaction-based grouping
- Keyboard shortcuts (Space=play/pause, S=split, Cmd/Ctrl+Z=undo)
- File drop for adding tracks
- Frozen-panes layout — height-constrained editors scroll vertically with a pinned ruler and row-locked track controls; controls adapt to short rows
- Recording with overdub, punch-in replace (takes land at the playhead and replace overlapped content), automatic mute of the recorded-over track (its material is silenced during the take), named takes with live clip headers, and latency compensation
- Metronome with mixed meters and tempo changes
- Tempo automation — linear ramps and Möbius-Ease curves with exact integration
- Pre-computed peaks for fast initial render
- No end of the timeline: playback rolls DAW-style until an explicit stop, and the editor always fills its area, so the ruler (with `timescale`), the controls column and the playhead render before any track

**Packages:**

| Package                | Description                                                                                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@dawcore/components`  | Lit Web Components for multi-track editing                                                                                                                              |
| `@dawcore/transport`   | Native Web Audio transport — scheduling, looping, tempo automation, time signatures, metronome                                                                          |
| `@dawcore/spectrogram` | Framework-agnostic spectrogram orchestrator, FFT worker pool, and color maps — used by `render-mode="spectrogram"`                                                      |
| `@dawcore/midi`        | Framework-agnostic MIDI parser (`parseMidiFile`, `parseMidiUrl`), `loadMidiTracks`, `addMidiTracks` and `loadMidiSource` — used by the web components and by React apps |
| `@dawcore/wam`         | Web Audio Modules (WAM 2.0) plugin hosting and generic parameter GUIs — used by `editor.addWamPlugin()` and the effects chain (optional peer, loaded on demand)         |
| `@dawcore/faust`       | In-browser Faust DSP → WAM 2.0 compilation — used by `editor.addFaustEffect()` (optional peer, loaded on demand)                                                        |

Run the examples locally:

```bash
pnpm example:dawcore-native  # Native Web Audio — localhost:5173
pnpm example:dawcore-tone    # Tone.js backend — localhost:5174
pnpm example:dawcore-wam     # WAM 2.0 plugins + Faust — localhost:5175
pnpm example:media-element   # MediaElement-only React starter (no Tone) — localhost:5176
pnpm example:react-starter   # Full multitrack React starter (Tone engine) — localhost:5177
```

The **[react-starter](examples/react-starter/)** is the smallest correct setup for the full
multitrack editor — `WebAudioProvider` on the Tone.js engine (`useToneAdapter`) with mixer
controls, plus a README section explaining the "AudioContext was prevented from starting"
browser warning and how the provider's gesture-safe startup avoids it (see its
[README](examples/react-starter/README.md)).

The **[media-element-player](examples/media-element-player/)** starter is a minimal React
single-track player using only `@dawcore/react` + `@waveform-playlist/media-element-playout`
(no `@waveform-playlist/playout`, no `tone`) — see its [README](examples/media-element-player/README.md).

**dawcore-native** example pages:

- [`basic.html`](examples/dawcore-native/basic.html) — Basic playback with timescale and file drop
- [`multiclip.html`](examples/dawcore-native/multiclip.html) — Multi-clip editing with move, trim, and split, plus drag-to-reorder tracks with a live slot-snap drop preview
- [`mixer.html`](examples/dawcore-native/mixer.html) — `<daw-track-name>`, `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>` and `<daw-pan-slider>` placed anywhere on the page (linked by `for`), and the strip's words translated with `trackControlStrings`
- [`controls-slot.html`](examples/dawcore-native/controls-slot.html) — `slot="controls"` content inside a `<daw-track>` replaces that track's controls row (a row of its own with a popover menu, an app element with a shadow root, the strip plus a button); control elements nested in it link to the track
- [`programmatic.html`](examples/dawcore-native/programmatic.html) — Imperative `editor.addTrack` / `addClip` / `updateClip` / `removeClip` plus declarative DOM mutation, side-by-side
- [`beats-grid.html`](examples/dawcore-native/beats-grid.html) — Beats & bars or time scale with a grid toggle and every snap value, plus bar-aligned beat-based annotation regions (`start-beat`/`end-beat`)
- [`beat-map-grid.html`](examples/dawcore-native/beat-map-grid.html) — Variable tempo from beat maps with metronome
- [`record.html`](examples/dawcore-native/record.html) — Recording with overdub
- [`metronome.html`](examples/dawcore-native/metronome.html) — Metronome with mixed meters, tempo presets, and looping sequences
- [`automation.html`](examples/dawcore-native/automation.html) — Tempo automation with step, linear, and curve presets
- [`analyser.html`](examples/dawcore-native/analyser.html) — Spectrum analyser connected to master output
- [`spectrogram.html`](examples/dawcore-native/spectrogram.html) — Per-track FFT spectrograms via `render-mode="spectrogram"` with color-map and frequency-scale controls
- [`effects.html`](examples/dawcore-native/effects.html) — Per-track and master insert effects (`native-*` registry) with live parameter sliders, bypass, and `daw-effect-*` event log
- [`player.html`](examples/dawcore-native/player.html) — Lightweight `<daw-player>` single-track HTMLMediaElement player: waveform with `peaks-src` + timescale ruler, and a scrubber-only fallback (no `peaks-src`), with `daw-ready`/`daw-timeupdate`/`daw-play`/`daw-stop` event log
- [`annotations.html`](examples/dawcore-native/annotations.html) — `<daw-annotation-track>` lyric/section markers with dual-view sync between the timeline lane and `<daw-annotation-list>`, drag-to-resize boundaries, and keyboard navigation/playback
- [`sonnet.html`](examples/dawcore-native/sonnet.html) — Sonnet 1 parity demo: `box-label="id"` bars with the full text in `<daw-annotation-list>`

**dawcore-tone** example pages:

- [`basic.html`](examples/dawcore-tone/basic.html) — Basic playback with Tone.js adapter
- [`multiclip.html`](examples/dawcore-tone/multiclip.html) — Multi-clip editing with Tone.js, plus drag-to-reorder tracks with a live slot-snap drop preview
- [`programmatic.html`](examples/dawcore-tone/programmatic.html) — Imperative `editor.addTrack` / `addClip` / `updateClip` / `removeClip` plus declarative DOM mutation, with the Tone.js adapter
- [`beats-grid.html`](examples/dawcore-tone/beats-grid.html) — Beats & bars or time scale with a grid toggle and every snap value, on Tone.js
- [`tone-transport.html`](examples/dawcore-tone/tone-transport.html) — Your own `Tone.Loop`, `Tone.Sequence` and Transport events beside the editor's clips, with a readout of how far apart they are
- [`record.html`](examples/dawcore-tone/record.html) — Mic recording with overdub
- [`analyser.html`](examples/dawcore-tone/analyser.html) — Spectrum analyser connected to master output
- [`spectrogram.html`](examples/dawcore-tone/spectrogram.html) — Per-track FFT spectrograms with the Tone.js adapter
- [`faust-precompiled.html`](examples/dawcore-tone/faust-precompiled.html) — The same precompiled Faust effect on the Tone.js adapter (native AudioContext mode)
- [`midi.html`](examples/dawcore-tone/midi.html) — Programmatic MIDI track (piano roll) played through Tone.js PolySynth
- [`midi-load.html`](examples/dawcore-tone/midi-load.html) — Load `.mid` files (URL or file picker) via `editor.loadMidi()` and play them through Tone.js PolySynth
- [`soundfont.html`](examples/dawcore-tone/soundfont.html) — MIDI through SoundFont samples: `SoundFontCache.fromUrl()` + `createToneAdapter({ soundFontCache })`, with PolySynth fallback when the `.sf2` fails to load
- [`annotations.html`](examples/dawcore-tone/annotations.html) — `<daw-annotation-track>` lyric/section markers with dual-view sync between the timeline lane and `<daw-annotation-list>`, drag-to-resize boundaries, and keyboard navigation/playback with the Tone.js adapter

**dawcore-wam** example pages:

- [`index.html`](examples/dawcore-wam/index.html) — WAM 2.0 plugin hosting end to end: insert plugins on **any track or the master bus** (one rack per track + master), with the target chosen from a dropdown that tracks every track — including stems **dragged-and-dropped** onto the editor (`file-drop`). Load community plugins by URL or from the [webaudiomodules.com](https://www.webaudiomodules.com/) library, open plugin GUIs, reorder/bypass chains, save and restore chains (including state) via localStorage, export the mix to WAV through `exportAudio()`, and compile Faust DSP to a live effect in the browser (`@dawcore/faust`) — plus pre-compiled Faust effects served from this repo
- [`faust-precompiled.html`](examples/dawcore-wam/faust-precompiled.html) — A Faust effect compiled ahead of time (no compiler in the browser, no `@dawcore/faust`), on the native transport: loaded as an AudioWorklet effect via `registerEffect()` and as a static WAM plugin via `addWamPlugin(url)`, with parameter panels and offline export. Sources in [`examples/faust-precompiled/`](examples/faust-precompiled/); `pnpm example:faust:compile` recompiles the `.dsp`

**Spec & roadmap:** [`docs/specs/web-components-migration.md`](docs/specs/web-components-migration.md) — full element catalogue, attribute/property/event tables, programmatic API contracts, theming tokens, and migration phases.

## Browser Support

Requires Web Audio API support: Chrome, Firefox, Safari, Edge (modern versions).

See [Can I Use: Web Audio API](https://caniuse.com/audio-api)

## Development

```bash
# Install dependencies
pnpm install

# Start dev server
pnpm website

# Run tests
pnpm test

# Build all packages
pnpm build
```

Visit http://localhost:3000/waveform-playlist to see the examples.

## Books

Currently writing: [Mastering Tone.js](https://leanpub.com/masteringtonejs)

<p align="center">
  <a href="https://leanpub.com/masteringtonejs" target="_blank">
    <img src="https://masteringtonejs.com/title_page.png" title="Mastering Tone.js Cover" width="360" alt="Mastering Tone.js">
  </a>
</p>

## Credits

Originally created for the [Airtime](https://www.sourcefabric.org/software/airtime/) project at [Sourcefabric](https://www.sourcefabric.org/).

## License

[MIT License](http://doge.mit-license.org)
