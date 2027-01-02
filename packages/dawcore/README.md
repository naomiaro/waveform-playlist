# @dawcore/components

Framework-agnostic Web Components for multi-track audio editing. Drop `<daw-editor>` into any HTML page — no React, no build step required.

## Features

- **Pure Web Components** — Works with vanilla HTML, React, Vue, Svelte, or any framework
- **Declarative tracks** — `<daw-track>`, `<daw-audio-clip>`, `<daw-midi-clip>` and `<daw-midi-file>` elements define your timeline in HTML
- **Canvas waveforms** — Chunked rendering with virtual scrolling for large timelines
- **Drag interactions** — Move clips, trim boundaries, split at playhead
- **Keyboard shortcuts** — Play/pause, split, undo/redo via `<daw-keyboard-shortcuts>`
- **Undo/redo** — Full transaction-based undo with Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z; mixer moves are undo steps too (one per slider drag, click, attribute update or `updateTrack` call). What the page adds (`<daw-track>`, `<daw-audio-clip>`, `<daw-midi-clip>`, `addTrack()`, `addClip()`) is not an undo step unless asked (`{ undoable: true }`); a file drop, `loadFiles()` and `loadMidi()` are one step per call (none with `{ undoable: false }`; a `loadMidi()` that gives the song the file's tempos makes one more, before it)
- **File drop** — Drag audio files onto the editor to add tracks (enable with the `file-drop` attribute; not while the editor is inside another `<daw-editor>`)
- **Recording** — Live mic recording with waveform preview (full clip chrome incl. header while capturing), cancelable clip creation; takes start at rest, land at the playhead and replace overlapped clip content (punch-in), the recorded-over track plays muted during the take, and takes run past existing audio (the timeline has no end)
- **Pre-computed peaks** — Instant waveform rendering from `.dat` files before audio decodes
- **MIDI tracks** — Declarative or programmatic MIDI clips render as piano-roll. Playback via the Tone.js adapter. See [MIDI Tracks](#midi-tracks).
- **MIDI files** — `<daw-midi-file src>` adds every track of a `.mid` file, `<daw-midi-clip src midi-track>` plays one of them, and `editor.loadMidi(urlOrFile)` loads a file from a script, via the optional `@dawcore/midi` peer
- **Spectrogram rendering** — `<daw-track render-mode="spectrogram">` renders FFT spectrograms via `@dawcore/spectrogram`
- **Track controls** — Volume, pan, mute, solo per track in the editor's strip, and `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>`, `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button>`, `<daw-track-grip>` anywhere on the page (linked by `for`), or in a track's own controls row (`slot="controls"` inside the `<daw-track>`, linked by nesting), each control named by control and track; every word can be translated with `editor.trackControlStrings`
- **Effects chains** — Per-track and master effect chains with built-in `native-*` effects, WAM 2.0 plugins via `@dawcore/wam`, and in-browser-compiled Faust DSP via `@dawcore/faust`. See [Effects](#effects).
- **Effect GUIs and persistence** — Mount plugin GUIs into your own panels; snapshot and restore whole chains. See [Effect GUIs](#effect-guis) and [Effects Persistence](#effects-persistence).
- **Offline export** — `editor.exportAudio()` renders the session (clips, mix, all effect chains) to an `AudioBuffer`. See [Offline Export](#offline-export).
- **Transport access** — Tempo, metronome, count-in, meter, effects via `@dawcore/transport`
- **Lightweight single-track player** — `<daw-player>` wraps `@waveform-playlist/media-element-playout` (`HTMLMediaElement`, no adapter/AudioContext/EditorEngine) for podcast/audiobook-style playback with pitch-preserving rate control (0.25×–4×). See [Single-Track Player](#single-track-player).
- **Time display & format** — `<daw-time-display>` / `<daw-time-format>` show and switch the playback clock (`hh:mm:ss.sss`, `hh:mm:ss`, `seconds`) for any transport target.
- **CSS theming** — Dark mode by default, fully customizable via CSS custom properties
- **Audio backend of your choice** — the page sets a `PlayoutAdapter`: native Web Audio (`@dawcore/transport`) or Tone.js (`@waveform-playlist/playout`). The package itself has no Tone.js dependency. See [Choosing an Audio Backend](#choosing-an-audio-backend).

## Installation

```bash
npm install @dawcore/components
```

Required peer dependencies:

```bash
npm install @waveform-playlist/core @waveform-playlist/engine
```

Audio backend (choose one — see [Choosing an Audio Backend](#choosing-an-audio-backend)):

```bash
npm install @dawcore/transport          # Native Web Audio (recommended)
# or
npm install @waveform-playlist/playout tone  # Tone.js
```

Optional peer dependencies — each is dynamic-imported on first use, so you only install (and ship) what you use. Recording needs nothing more: `@waveform-playlist/worklets` (the recording processor and the peaks worker) is a dependency of `@dawcore/components` and comes with it.

```bash
npm install @dawcore/midi                # MIDI files: <daw-midi-file>, <daw-midi-clip src>, editor.loadMidi()
npm install @dawcore/wam                 # WAM 2.0 plugins (addWamPlugin) + generic effect GUIs
npm install @dawcore/faust @dawcore/wam  # in-browser Faust compilation (addFaustEffect)
```

## Quick Start

```html
<script type="module">
  import '@dawcore/components';
  import { NativePlayoutAdapter } from '@dawcore/transport';

  const editor = document.querySelector('daw-editor');
  const adapter = new NativePlayoutAdapter(new AudioContext());
  editor.adapter = adapter;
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

## Choosing an Audio Backend

### Native Web Audio (recommended for most use cases)

No Tone.js dependency. Supports multi-tempo, multi-meter, metronome, count-in, and effects hooks.

```bash
npm install @dawcore/transport
```

```javascript
import { NativePlayoutAdapter } from '@dawcore/transport';

const ctx = new AudioContext({ sampleRate: 48000 });
const adapter = new NativePlayoutAdapter(ctx);
editor.adapter = adapter;

// Transport-specific features via adapter reference
adapter.transport.setMetronomeEnabled(true);
adapter.transport.setCountIn(true);
```

### Tone.js (effects, MIDI synths)

Uses Tone.js for audio processing. Plays several tempos and ramps, as the native adapter, and Tone's own Transport runs at them: [your own Tone.js parts beside the clips](https://naomiaro.github.io/waveform-playlist/docs/framework-agnostic/engine#your-own-tonejs-parts-beside-the-clips). **Required for MIDI playback** — the native adapter has no MIDI synth, so MIDI clips render as piano-roll but play silently on it.

```bash
npm install @waveform-playlist/playout tone
```

```javascript
import { createToneAdapter } from '@waveform-playlist/playout';

const adapter = createToneAdapter();
editor.adapter = adapter;
```

## Multi-Clip Timeline

For multiple clips per track with independent positioning:

```html
<daw-editor
  id="editor"
  samples-per-pixel="1024"
  wave-height="80"
  timescale
  clip-headers
  interactive-clips
  fades
>
  <daw-keyboard-shortcuts playback splitting undo></daw-keyboard-shortcuts>

  <daw-track name="Drums">
    <daw-audio-clip src="/audio/drums.opus" start="0" duration="8"></daw-audio-clip>
    <daw-audio-clip
      src="/audio/drums.opus"
      start="12"
      duration="8"
      offset="8"
      fade-out="2"
    ></daw-audio-clip>
  </daw-track>

  <daw-track name="Bass">
    <daw-audio-clip src="/audio/bass.opus" start="0" duration="20"></daw-audio-clip>
  </daw-track>
</daw-editor>
```

## MIDI Tracks

Programmatic MIDI clips render as piano-roll. Playback requires the Tone.js adapter (the native adapter has no MIDI synth). Use the `editor.addTrack({ midi })` sugar for the simplest path:

```javascript
import { createToneAdapter } from '@waveform-playlist/playout';

const editor = document.querySelector('daw-editor');
editor.adapter = createToneAdapter();

await editor.addTrack({
  name: 'Lead',
  midi: {
    notes: [
      { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 },
      { midi: 64, name: 'E4', startBeat: 1, durationBeats: 1, velocity: 0.7 },
      { midi: 67, name: 'G4', startBeat: 2, durationBeats: 1, velocity: 0.8 },
    ],
    channel: 0, // optional — 9 = GM percussion
    program: 24, // optional — GM instrument 0-127 (used by SoundFontToneTrack)
  },
});
```

`startBeat` and `durationBeats` are in quarter notes, counted from where the notes of the clip begin (a quarter note is 1 in every time signature). How long a note sounds follows from the tempos of the song, so notes stay on their beats when the tempo changes, and the clip then has another length in seconds.

This adds a MIDI track with one clip that holds the notes, and creates no element. It is the same track that a `<daw-track kind="midi">` declares with a `<daw-midi-clip>` whose `midiNotes` JS property is set to the notes array. A MIDI track holds MIDI clips only and is drawn as a piano roll; an audio track (the default, `kind="audio"`) holds audio clips only. A clip of the other kind is not added and is reported with `daw-clip-error`. Equivalent declarative form:

```html
<daw-track kind="midi" name="Lead">
  <daw-midi-clip midi-channel="0" midi-program="24"></daw-midi-clip>
</daw-track>
<script>
  document.querySelector('daw-midi-clip').midiNotes = [
    { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 },
    // ...
  ];
</script>
```

### MIDI files in the page

With `@dawcore/midi` installed, a page declares a MIDI file as it declares an audio file. `<daw-midi-file>` adds all of it, one track for each part, whatever is in the file:

```html
<daw-editor>
  <daw-midi-file src="/song.mid"></daw-midi-file>
</daw-editor>
```

A `<daw-midi-clip>` plays one part. `midi-track` counts from 0 the tracks that have notes; without it the clip plays the first, and, when there are several, a warning lists them all by number and name:

```html
<daw-track kind="midi" name="Bass">
  <daw-midi-clip src="/song.mid" midi-track="1" start="2"></daw-midi-clip>
</daw-track>
```

`<daw-midi-file>` gives a song with no other track the tempos of the file, unless the song has its own (`bpm` on the editor). Beside a `<daw-track>` the song keeps its own, 120 bpm when none is set: write `musical-time="replace"` for those of the file, or `"region"` for those only where the file plays. With no `musical-time` written, a console warning says so when the file sets another tempo. A clip never sets the tempo.

### MIDI clips from a script

To add a MIDI clip to a track that is there, call `editor.addClip(trackId, { midiNotes, start, duration })`, or `{ src, midiTrack, start }` for a MIDI file: the track decides which kind of clip the call takes (`MidiClipConfig`, or `AudioClipConfig` with a `src`). `start`, `duration` and `offset` are seconds, which the arrangement turns into beats at the song's tempos; without a `duration` the clip ends with its last note, and is at least one quarter note long. A MIDI clip has no gain and no fades: its loudness is the track's volume and the velocity of each note. In `editor.tracks`, a clip with `midiNotes` is a MIDI clip. Nothing is fetched for one with notes. Move drag and split-at-playhead work on MIDI clips (a split keeps the clip's notes, channel and program on both halves, each half playing and drawing the notes inside its own range); a trim keeps the notes too, and draws and plays those inside the clip; a right edge can go on past the last note.

**Theming:** the piano-roll honors `--daw-piano-roll-note-color` (default `#ffc47a`), `--daw-piano-roll-background` (default `#1a1a2e`), and `--daw-piano-roll-selected-background` (default `#202832`), the background on the selected track; the notes keep their colour.

See `examples/dawcore-tone/midi.html` for a runnable demo (C major scale, PolySynth playback). For SoundFont sample playback, pass `createToneAdapter({ soundFontCache })` and see `examples/dawcore-tone/soundfont.html`.

## Pre-Computed Peaks

For instant waveform rendering before audio finishes decoding:

```html
<daw-track name="Drums">
  <daw-audio-clip
    src="/audio/drums.opus"
    peaks-src="/audio/drums.dat"
    start="0"
    duration="8"
  ></daw-audio-clip>
</daw-track>
```

The `.dat` file renders the waveform immediately. Audio decodes in the background for playback.

## Effects Persistence

`getEffectsState()` / `setEffectsState(entries)` on `<daw-editor>` (master chain) and `<daw-track>` snapshot and restore effect chains. Persist the returned array however you like (localStorage, server, project file):

```js
const saved = await editor.getEffectsState();
// [
//   { kind: 'native', type: 'native-delay', params: {...}, bypassed: false },
//   { kind: 'wam', url: 'https://…/index.js', bypassed: false, state: {…} },
// ]
localStorage.setItem('master-fx', JSON.stringify(saved));

// later / next session
await editor.setEffectsState(JSON.parse(localStorage.getItem('master-fx')));
```

WAM entries carry the plugin's own `getState()` snapshot, reapplied on restore. Faust entries (added with `addFaustEffect`) persist their DSP source instead of a URL — `{ kind: 'wam', faustDsp, faustName, bypassed, state }` — and are recompiled in the browser on restore. If a saved plugin URL is unreachable (or a saved Faust source no longer compiles), the restore **continues**: the entry becomes a bypassed passthrough placeholder at its saved position (a `daw-effect-error` event fires with `{effectId, url?, source?, type?, message}`), and its saved state is retained so re-serializing round-trips it for a later retry. Failed **native** entries get the same treatment — a saved `registerEffect()` type that isn't re-registered on this page becomes a placeholder carrying its saved params instead of rejecting the whole restore. Placeholder entries re-serialize with `placeholder: true`; `exportAudio()` skips them (parity with live playback, which passes audio through them silently), and `setEffectsState` ignores the flag and retries normally.

## Transport Access

Transport-specific APIs are on the `NativePlayoutAdapter` reference:

```javascript
// Transport-specific APIs are on the NativePlayoutAdapter
adapter.transport.setMetronomeEnabled(true);
adapter.transport.setCountIn(true);
adapter.transport.setCountInBars(1);
// For takes recorded with playback; setCountInMode('always') counts in for every Play (never for a seek)
adapter.transport.on('countIn', ({ beat, totalBeats }) => {
  console.log('Count-in: ' + beat + '/' + totalBeats);
});
adapter.transport.connectTrackEffects('track-id', reverbNode, reverbNode);
```

Tempos and time signatures are not among them. The arrangement owns them: set `editor.bpm`, `editor.timeSignature` and `editor.meterEntries`, or every tempo and time signature in one call with `editor.arrangement.setMusicalTime({ tempos, meters })`. The tempos change only while nothing plays or records. While the editor has its engine, `adapter.transport.setTempo()`, `setMeter()` and the methods that remove one throw an error that says so.

## Effects

Per-track and master effect chains (the native adapter needs the pre-fader effects hook, in `@dawcore/transport` from 0.0.16; the peer range asks for 0.0.20). Track chains are **pre-fader inserts** — clips → effects → volume → pan → mute — so a track's volume fader sets its level in the mix without changing how hard a compressor or limiter works, and a mono clip reaches the chain as mono at full level. `exportAudio()` renders the same order. `<daw-track>` owns its track chain; `<daw-editor>` owns the master chain — same API on both:

```javascript
const track = document.querySelector('daw-track');

// Built-in native-* effects: native-gain, native-compressor,
// native-stereo-panner, native-delay, and one type per biquad filter shape:
// native-filter (lowpass), native-highpass, native-bandpass, native-notch
// (frequency + q — for lowpass/highpass q is resonance in dB, -3 = flat;
// for the others it is the linear quality factor), native-peaking (frequency + q + gain in dB),
// native-lowshelf, native-highshelf (frequency + gain in dB)
const filterId = track.addEffect('native-filter', { frequency: 800 });
const compressorId = editor.addEffect('native-compressor'); // master chain

track.setEffectParams(filterId, { frequency: 2000 }); // live, during playback
track.setEffectBypassed(filterId, true);
track.moveEffect(filterId, 1);
track.removeEffect(filterId);
console.log(track.effects); // [{ id, kind, type, params, bypassed }, ...]
```

Effect events dispatch from the owning element and bubble to the editor:

```javascript
editor.addEventListener('daw-effect-add', (e) => console.log(e.detail));
// also: daw-effect-remove, daw-effect-change, daw-effect-bypass, daw-effect-reorder
```

Register custom effects with `registerEffect(type, definition)`; inspect built-ins with `getEffectDefinitions()`. Both are exports of `@waveform-playlist/core` (add it as a direct dependency), not of `@dawcore/components`. The registry is shared with the React effects hooks in `@dawcore/react/tone`, so one registration serves both. The definition types are `NativeEffectDefinition`, `NativeEffectInstance` and `EffectParamDef`, also from core.

An effect backed by an `AudioWorkletNode` needs its module added to every context it is created on — including the `OfflineAudioContext` that `exportAudio()` builds internally. Give the definition an async `prepare` hook; it runs once per context:

```javascript
import { registerEffect } from '@waveform-playlist/core';

registerEffect('my-limiter', {
  label: 'Limiter',
  category: 'dynamics',
  defaults: { ceiling: -1 },
  params: { ceiling: { min: -24, max: 0, unit: 'dB' } },
  prepare: (ctx) => ctx.audioWorklet.addModule('/limiter.worklet.js'),
  create: (ctx) => {
    const node = new AudioWorkletNode(ctx, 'my-limiter');
    return {
      input: node,
      output: node,
      applyParams: (p) => {
        /* ... */
      },
    };
  },
});

await editor.prepareEffect('my-limiter'); // live context — addEffect is synchronous
track.addEffect('my-limiter');
await editor.exportAudio(); // prepares the offline context itself
```

`setEffectsState()` also awaits `prepare`, so a restored chain needs no extra call.

### WAM Plugins

[Web Audio Modules 2.0](https://www.webaudiomodules.com/) plugins load into the same chains via the optional `@dawcore/wam` peer (`npm install @dawcore/wam`):

```javascript
const wamId = await track.addWamPlugin(
  'https://www.webaudiomodules.com/community/plugins/burns-audio/delay/index.js'
);
// WAM entries are ordinary chain entries — bypass/move/remove/events all work
```

See `examples/dawcore-native/effects.html` for a native-effects demo and `examples/dawcore-wam/` (`pnpm example:dawcore-wam`) for the end-to-end WAM demo: URL paste, community-library picker (`fetchWamLibrary`), GUIs, persistence with reload, and WAV export.

### Faust Effects (compiled in the browser)

> `addFaustEffect` is for **live compilation** only — DSP source written or supplied at runtime. If your effects are fixed when you build your app, compile them in advance and load them as ordinary effects: see the [Precompiled Faust Effects guide](https://naomiaro.github.io/waveform-playlist/docs/faust-effects). Live compilation downloads the Faust compiler and ships LGPL and GPL-3.0-or-later code to the browser.

Write custom DSP in [Faust](https://faust.grame.fr/) and hear it instantly — `addFaustEffect(dspCode, options?)` compiles the source **in the browser** via the optional `@dawcore/faust` peer (`npm install @dawcore/faust @dawcore/wam`) and adds the result to the chain as an ordinary WAM entry:

```javascript
// Track chains are stereo — duplicate mono filters across both channels.
const effectId = await track.addFaustEffect(
  `import("stdfaust.lib");
   cutoff = hslider("cutoff", 1000, 20, 20000, 1);
   process = fi.lowpass(2, cutoff), fi.lowpass(2, cutoff);`,
  { name: 'My Lowpass' }
);
// Every hslider/vslider/checkbox becomes a WAM parameter + a GUI control.
```

The Faust compiler (~2.5 MB gzipped WASM) loads lazily on the first call — consumers who never compile Faust load zero compiler bytes. Compile errors keep Faust's line/column diagnostics and leave the chain untouched. Faust entries persist as their DSP source (`{ kind: 'wam', faustDsp, faustName, state }` — no URL) and are **recompiled** on `setEffectsState` restore and offline export. See the "Faust (compile in browser)" section of `examples/dawcore-wam/`.

### Effect GUIs

`openEffectGui(effectId, container)` / `closeEffectGui(effectId)` on both elements mount an effect's GUI into a container **you** provide (your own panel, drawer, floating window — dawcore ships no plugin-window UI):

```javascript
const panel = document.querySelector('#fx-panel');

const guiEl = await track.openEffectGui(wamId, panel); // WAM plugins mount their own GUI
track.closeEffectGui(wamId); // hides — audio keeps processing, element stays cached
await track.openEffectGui(wamId, panel); // instant reopen, same element
```

The GUI is created lazily on first open and only destroyed (`destroyGui`) when the effect — or its track — is removed from the chain. Plugins without a GUI, and `native-*` effects, get a generic parameter panel (labeled sliders from the plugin's `getParameterInfo()` or the registry's params metadata) rendered by `@dawcore/wam`; slider edits apply live and dispatch `daw-effect-change` like any other parameter edit. Generic panels are rebuilt on reopen so they always show the current parameter values (plugin-provided GUIs stay cached across close/reopen).

### Offline Export

`editor.exportAudio(options?)` renders the whole session — clips with their gain and fades, volume/pan, mute/solo, master volume, per-track and master effect chains — on an `OfflineAudioContext` and resolves to an `AudioBuffer` (encode it to WAV/FLAC however you like). The fades are those of the arrangement's clips: a `<daw-audio-clip>`'s `fade-in` / `fade-out` and `fade-in-type` / `fade-out-type` attributes (and `fadeIn` / `fadeOut` / `fadeInType` / `fadeOutType` in configs or `updateClip()`) are carried into the arrangement as each clip's `fadeIn` / `fadeOut` `Fade` objects.

```javascript
const buffer = await editor.exportAudio();
// options: { sampleRate?, startTime?, duration?, channels? }
const intro = await editor.exportAudio({ startTime: 0, duration: 8, channels: 1 });
```

The buffer has two channels, also when every track is mono. `channels: 1` gives the mix of both sides, (left + right) / 2; a `channels` that is not 1 or 2 rejects with a `TypeError`. MIDI tracks are rendered by the adapter, with the voices that play them when `exportAudio()` is called (`createToneAdapter({ soundFontCache })`: the SoundFont, else the built-in synths), and without a `duration` the buffer runs on until the last note has faded out. An adapter without the engine's optional `prepareMidiRender()`, such as `NativePlayoutAdapter`, which plays no MIDI, leaves them out: a warning is logged for each audible MIDI track with a clip of notes that overlaps the exported range.

**Length.** Without a `duration` the buffer ends at the end of the last clip, and with effects it runs on until their tail (a reverb, a delay) is quiet, about -90 dBFS, at most 60 s; an effect that still sounds then is cut there, with a 10 ms fade. Bypassed effects, those of a track that is not heard and those with nothing to play into them (no clips in the range) add nothing. A given `duration` is exact: a tail or a clip past it is cut off, without a fade. A `duration` that is not a finite number above 0 rejects with a `TypeError`; `null` is not given.

Chains rebuild from their persisted form: `native-*` effects via the registry, WAM plugins re-instantiated on the offline context with their saved state (worklets are bound to one context), and Faust entries recompiled from their persisted DSP source. Bypass behavior matches live playback; all offline plugin instances are destroyed after rendering.

## Programmatic File Loading

```javascript
const editor = document.getElementById('editor');
const result = await editor.loadFiles(fileList);
// result: { loaded: TrackId[], failed: Array<{ file, error }> }
```

## Recording

```html
<daw-editor id="editor" samples-per-pixel="1024" wave-height="100">
  <daw-track name="Recording"></daw-track>
</daw-editor>

<daw-transport for="editor">
  <daw-play-pause-button></daw-play-pause-button>
  <daw-stop-button></daw-stop-button>
  <daw-record-button></daw-record-button>
</daw-transport>

<script type="module">
  const editor = document.getElementById('editor');
  // Consumer provides the mic stream
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: { ideal: 2 } }, // request stereo when available
  });
  editor.recordingStream = stream;

  // Cancelable — prevent default to handle the AudioBuffer yourself
  editor.addEventListener('daw-recording-complete', (e) => {
    // e.preventDefault(); // skip automatic clip creation
    console.log('recorded:', e.detail.audioBuffer);
  });

  // Fires once the take's clip exists — address it by id
  editor.addEventListener('daw-recording-clip-add', (e) => {
    const { clipId } = e.detail;
    editor.updateClip(clipId, { gain: 2, name: 'Take 1' });
    // editor.removeClip(clipId) to discard the take
  });
</script>
```

A recorded take has no clip element; its engine clip id is the `clipId` in `daw-recording-clip-add`, and it is also on the take's entry in `editor.tracks[n].clips` (`kind: 'drop'`, `clipId`). `editor.tracks` reads the arrangement, so the entry is where the clip is after `updateClip()`, a drag or a trim, and it is gone when the clip goes away (`removeClip()`, undo, a later punch-in over it). Splitting a take keeps its id on the left half (#848); the right half is a new clip, listed with its own id.

`daw-recording-clip-add` is not guaranteed after every `daw-recording-complete`: it is skipped when you cancel the complete event, when the take cannot be saved on its track (`daw-recording-error`, with the audio: an Undo took the track away while the peaks were made, or the arrangement refused the take), and while the editor is out of the page (a disconnected editor sends no `daw-recording-clip-add`, also none for that take once it is back). A take whose peaks cannot be made is kept, with no waveform and a console warning, as any clip whose peaks fail.

During a take the editor shows the live preview with full clip chrome (header label from `RecordingOptions.clipName`, trimmed, default "Recording…"; the clip is saved with the same name, default "Recording"), mutes the recorded track for the take (punch-in replaces whatever the take overlaps, so the doomed material never plays under the overdub: the track plays muted, its controls and `editor.tracks` show it muted, and an `exportAudio()` during the take leaves it out; the take's mute is not an undo step and does not change the track's own mute, so a mute changed during the take stays after it). Playback does not stop at the end of the audio, so a take runs past existing audio.

A take starts at rest, at the playhead: to record elsewhere, call `editor.seekTo()` first. With no track selected and no `trackId` option it is refused with a `daw-recording-error` whose `trackId` is `null`; with no stream, or one whose microphone has ended, also while the take is starting, with one that says so. Start it in a click or a key press: where the browser lets no audio start without one, the take is refused with a `daw-recording-error` whose `error.name` is `NotAllowedError`, and the next press records. While the editor plays, or a play still waits for the audio context, `startRecording()` is refused, with and without `overdub`: playback goes on, nothing is recorded, and the call resolves with a console warning and a `daw-recording-error` (`Cannot start recording: the playlist is playing. …`). `<daw-record-button>` is unavailable (`aria-disabled="true"`) meanwhile, and during a take, when it is drawn as recording and not dimmed. Paused playback is not playing. To hear the other tracks, start the take with `overdub: true`, or call `play()` after `startRecording()`; `play()` before it is refused.

A take cannot be paused. The Play/Pause button is unavailable meanwhile. `pause()`, Space, `stop()`, the Stop button, Escape and `stopRecording()` all end and save the take and stop the playback that runs with it, and the playhead returns to where the take began. So does a play that reaches its end, a page that pauses or stops `editor.engine` itself, and a playback that fails (reported with `daw-error`). The playhead cannot be moved during a take: clicks, drags, `seekTo()`, `setSelection()`, `0` and `play(time)` elsewhere do nothing, and a loop that is on does not wrap until the take is over.

### Recording latency

A take skips at its start what was captured before the playback began (a few milliseconds, or a count-in) and what the playback is heard late, so that the performance lies where it was played: the adapter's look-ahead (0.1 s with Tone.js, none with `NativePlayoutAdapter`) and the output latency the browser reports. What is skipped stays in the clip's audio, before its `offset`: its left edge brings it back (move a clip that starts at 0 to the right first).

With `adapter.setCountIn(true)` the native transport counts in for each take recorded with playback: the editor tells the adapter that a take runs. The playhead rests and the preview is empty until the bar, where the clip starts. A take stopped before the bar saves nothing and sends `daw-recording-error`.

A page that measured better values gives them to the adapter, in seconds, as options when it makes it or as properties at any time:

```js
const adapter = new NativePlayoutAdapter(ctx, { outputLatency: 0.18 }); // or createToneAdapter({ … })
editor.adapter = adapter;

adapter.roundTripLatency = 0.195; // after a measurement
adapter.outputLatency = undefined; // back to what the browser reports
```

- `outputLatency`: from the audio context to the ear. The playhead waits for it, and a take skips it when there is no round trip.
- `roundTripLatency`: out and back into the recording, output and input together, without the look-ahead. For takes and their preview only, in the place of `outputLatency`.

A change needs no new adapter and does not interrupt playback. A take keeps the values the adapter had when its playback began, also when it had none; a change after that is for the next take. `0` is a value, `undefined` is not given, and a value that is not a finite number of 0 or more counts as not given, with a warning. `editor.engine.outputLatency` is the output latency in use.

## Single-Track Player

`<daw-player>` is a standalone element for single-track playback (podcasts, audiobooks, previewing one file) — it wraps `@waveform-playlist/media-element-playout` and needs no `adapter`, `AudioContext`, or `EditorEngine`. `@waveform-playlist/media-element-playout` ships as a direct dependency of `@dawcore/components`, so there's nothing extra to install:

```html
<daw-player
  id="player"
  src="/audio/episode.mp3"
  peaks-src="/audio/episode.dat"
  wave-height="96"
  timescale
></daw-player>

<script type="module">
  import '@dawcore/components';

  const player = document.getElementById('player');
  player.addEventListener('daw-ready', () => console.log('duration:', player.duration));
  player.addEventListener('daw-timeupdate', (e) => console.log(e.detail.time));

  player.play();
  player.setPlaybackRate(1.5); // pitch-preserving; the audio element decides which rates play
</script>
```

Click the waveform to seek. Stop, and the end of the audio, return the cursor to where the play began, or to where a seek moved it since; `seekTo(0)` after `stop()` goes to the start. A pause or a play made on the audio element, by a media key or by the page through `audioElement`, counts as one of the player: `isPlaying`, `isPaused`, the events and the playhead follow it. A `load()` or a new `src` that the page gives `audioElement` itself ends what played or was paused, as a new `src` of the player does. Omit `peaks-src` for a scrubber-only fallback (no waveform, still playable). See `examples/dawcore-native/player.html` for a runnable demo with both modes.

The player tells a screen reader that its audio loaded or could not be loaded, and of Pause, Stop and the end of playback. The messages about the audio use the player's `name` (`<daw-player name="Episode 12">`), or `Untitled` without one; `player.announcementText` translates or silences each message ([Screen Reader Announcements](https://naomiaro.github.io/waveform-playlist/docs/react/guides/screen-readers)).

## Keyboard Shortcuts

Add `<daw-keyboard-shortcuts>` as a child of `<daw-editor>`:

```html
<daw-editor id="editor">
  <daw-keyboard-shortcuts playback splitting undo></daw-keyboard-shortcuts>
  <!-- ... tracks ... -->
</daw-editor>
```

| Attribute   | Shortcuts                                                                                                                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `playback`  | Space (play/pause; plays the highlighted selection, else from the cursor), Escape (stop, and end and save a take; with focus in an annotation lane or list, while neither playing nor recording it first deselects a selected annotation), 0 (rewind to start) |
| `splitting` | S (split at playhead)                                                                                                                                                                                                                                          |
| `undo`      | Cmd/Ctrl+Z (undo), Cmd/Ctrl+Shift+Z (redo)                                                                                                                                                                                                                     |

During a clip move or trim, or a track-reorder drag, undo and redo do nothing (the keys and `editor.undo()` / `redo()`), and Escape only cancels the drag: it does not also stop playback.

Space, Escape, `0` and S do not run with Ctrl, Cmd or Alt held: Cmd+S, Ctrl+0 or Alt+Space stay the browser's. Space and S also do nothing with Shift; Escape still stops with Shift held. Undo and redo are exactly Ctrl+Z / Cmd+Z (redo with Shift). They are the same bindings React's `<KeyboardShortcuts>` uses (`DEFAULT_PLAYBACK_SHORTCUTS`, `DEFAULT_SPLITTING_SHORTCUTS`, `DEFAULT_UNDO_SHORTCUTS` in `@waveform-playlist/core`).

Custom shortcuts via JS properties: `playbackShortcuts`, `splittingShortcuts`, `undoShortcuts` (another key for a preset's action) and `customShortcuts` (your own actions). A binding runs only on its exact Ctrl, Cmd (`metaKey`) and Alt state: `{ key: 'k' }` is K alone (in `undoShortcuts`, a binding that names neither Ctrl nor Cmd runs with either of them). Shift left unset matches either state. `customShortcuts` are matched before the presets and before the annotation keys of the editor around the element (its lane and the lists of its tracks), so one on a built-in combination runs in its place.

The annotation keys (arrows, Home, End, Enter, Escape, `[ ] { }`) act only while focus is in an annotation track's lane (a `listbox`) or in a `<daw-annotation-list>` (a `grid`); see `COMPONENTS.md`, `<daw-annotation-track>`, "Keys".

## CSS Theming

Style with CSS custom properties. No element declares them itself: each is only read, with its default as the fallback, so it may be set on `<daw-editor>` or on any ancestor (`:root`, a wrapper, a theme class on `<body>`), and a value on the editor wins over an ancestor's. They also reach the track-control elements you place on the page (`<daw-mute-button>`, `<daw-volume-slider>`, …), which take the same defaults outside an editor:

```css
daw-editor {
  --daw-wave-color: #ffc47a;
  --daw-playhead-color: #d08070;
  /* the 1 px edge on each side of the playhead; default black or white,
     whichever contrasts more with --daw-playhead-color; transparent for none */
  --daw-playhead-edge-color: #000;
  --daw-background: #1a1a2e;
  --daw-track-background: #16213e;
  --daw-ruler-color: #c49a6c;
  --daw-ruler-background: #0f0f1a;
  --daw-ruler-minor-tick-color: rgba(196, 154, 108, 0.6); /* default: --daw-ruler-color at 60 % */
  --daw-ruler-minor-label-color: rgba(196, 154, 108, 0.75); /* default: --daw-ruler-color at 75 % */
  --daw-grid-highlight: rgba(
    255,
    255,
    255,
    0.02
  ); /* with grid and scale-mode="beats": every other beat */
  --daw-grid-major-line: rgba(255, 255, 255, 0.1); /* with grid */
  --daw-grid-minor-line: rgba(255, 255, 255, 0.06); /* with grid */
  /* with grid: a selected track's row; transparent for none */
  --daw-grid-selected-row-background: rgba(99, 199, 95, 0.08);
  --daw-selection-color: rgba(99, 199, 95, 0.3);
  --daw-controls-background: #1a1a2e;
  --daw-controls-text: #e0d4c8;
  /* a slider's word and readout, the remove and grip glyphs at rest:
     default 70 % of --daw-controls-text over --daw-controls-background */
  --daw-controls-text-muted: color-mix(in srgb, #e0d4c8 70%, #1a1a2e);
  --daw-controls-button-background: rgba(255, 255, 255, 0.06); /* Mute, Solo, move */
  --daw-controls-button-hover-background: rgba(255, 255, 255, 0.12);
  --daw-controls-button-border: rgba(255, 255, 255, 0.1);
  --daw-controls-mute-color: #d08070; /* a pressed Mute's fill and border */
  --daw-controls-solo-color: #63c75f; /* a pressed Solo's fill and border */
  /* Record's fill and border during a take: default --daw-controls-mute-color */
  --daw-controls-record-color: #d08070;
  --daw-controls-pressed-text: #1a1a2e; /* the word on a pressed fill */
  --daw-controls-remove-color: #d08070; /* the remove glyph under the pointer */
  --daw-controls-slider-track: rgba(255, 255, 255, 0.36);
  --daw-controls-slider-thumb: #e0d4c8; /* default: --daw-controls-text */
  --daw-track-border: rgba(255, 255, 255, 0.05); /* the line under each track's row */
  /* the selected track: the tint of its row, and the mark, a bar on its
     controls and a line above and below the track (default:
     --daw-clip-boundary-color); transparent for no mark */
  --daw-selected-track-background: rgba(99, 199, 95, 0.08);
  --daw-selected-track-indicator-color: #ad6020;
  --daw-selected-clip-indicator-color: #ad6020; /* the line around the selected clip, with interactive-clips; by default the selected track's colour. transparent for none */
  --daw-clip-header-background: rgba(0, 0, 0, 0.4);
  --daw-clip-header-text: #e0d4c8;
  --daw-placeholder-clip-opacity: 0.5; /* the body of a clip whose audio, or awaited peaks file, is still loading; its header is not dimmed */
  --daw-clip-failed-color: #e06c75; /* the outline and tint of a clip whose audio failed */
  /* a trim handle's line on the clip's edge: 2 px under the pointer, 4 px
     dragged; 3:1 against the clip's default colours on its inner side (the
     outer side borders the row, the grid or the next clip) */
  --daw-clip-boundary-color: #ad6020;
  /* a clip's fades, with fades: a see-through fill above the curve and a 1 px
     line along it (default: --daw-clip-boundary-color, 3:1 against what the
     clip draws below the curve) */
  --daw-fade-overlay-color: rgba(200, 100, 80, 0.5);
  --daw-fade-curve-color: #ad6020;
  --daw-controls-width: 180px;
  --daw-min-height: 200px;
  --daw-piano-roll-note-color: #ffc47a;
  --daw-piano-roll-background: #1a1a2e;
  --daw-piano-roll-selected-background: #202832; /* on the selected track */
}
```

In forced colours (a high-contrast theme, `forced-colors: active`) the browser replaces the colours of elements but not what a canvas draws, so the editor uses system colours of its own there and does not read the matching properties: the waveform bars, the piano-roll notes (solid) and the ruler's ticks in `CanvasText`; the grid's line elements in `GrayText`, in both scale modes (major solid, the others dashed, no stripes); the playhead a solid `Highlight` line; the selection a see-through `Highlight` fill with 2 px solid `Highlight` edges; a pressed Mute or Solo a `Highlight` fill with its word in `HighlightText`, and with a keyboard focus a 2 px `Highlight` ring 1 px outside it (an unpressed one keeps the browser's button colours, with a 3 px `Highlight` ring); an unavailable button's text and border in `GrayText`, and a pressed Mute or Solo that is unavailable a `GrayText` fill and border under its word in `Canvas`; a clip's trim handle under the pointer or dragged a `Highlight` line (`--daw-clip-boundary-color` is not read); the mark of the selected track `Highlight`, its bar 6 px wide; a clip's fades (`fades`) a see-through `GrayText` fill and a 1 px `GrayText` line along the curve (`--daw-fade-overlay-color` and `--daw-fade-curve-color` are not read). `@waveform-playlist/core` exports the query and the colours (`FORCED_COLORS_QUERY`, `FORCED_SYSTEM_COLORS`).

## Elements

### `<daw-editor>`

Core orchestrator. Attributes:

| Attribute               | Type    | Default          | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------- | ------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `samples-per-pixel`     | number  | `1024`           | Zoom level. No clip's peaks limit it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `wave-height`           | number  | `100`            | Height of each channel's waveform in pixels: a track's row is this times the channels of its clip drawn with the most (one with `mono`, or for a clip whose audio or peaks file has one), or of the take being recorded into it when that has more (one with `mono`), plus `clip-header-height` with `clip-headers`. The default controls need a row of 98 px for all of them, 74 px without the pan slider. For a lower row, or with a control of your own, size or design the controls for that height, in a row of your own (`slot="controls"`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `timescale`             | boolean | `false`          | Show time ruler                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `grid`                  | boolean | `false`          | Draw the timeline grid behind the tracks, with both rulers: a line at every ruler tick, and with `scale-mode="beats"` a stripe on every other beat (see [`<daw-grid>`](#daw-grid)). While it is drawn the rows are transparent, the clips solid, and a selected row tinted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `clip-headers`          | boolean | `false`          | Show clip name headers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `clip-header-height`    | number  | `24`             | Clip header height in pixels, its 1px line included                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `fades`                 | boolean | `false`          | Draw each clip's fades: a see-through fill above the fade curve and a 1 px line along it, below the clip header (see Theming). Fades are heard either way                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `interactive-clips`     | boolean | `false`          | Enable drag/trim/split                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `touch-optimized`       | boolean | `false`          | For touch screens: a finger must hold a clip header, a trim handle, an annotation's edge or a track grip for 250 ms (within 5 px) before it picks it up, so a swipe that starts there scrolls the timeline or the page, and the trim handles are 24 px wide instead of 8. Once held, it moves when the finger has moved more than 3 px, as with a mouse. A mouse and a pen do not wait. The React editor's `touchOptimized`. Not reflected                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `timeline-label`        | string  | `'Timeline'`     | The spoken name of the scroll area, a region that is a Tab stop while it has something to scroll; give each editor on a page its own                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `clip-label`            | string  | `'Clips'`        | The spoken name of the list of clips, which is there with `interactive-clips`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `file-drop`             | boolean | `false`          | Accept audio files dropped onto the editor (not while the editor is inside another `<daw-editor>`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `mono`                  | boolean | `false`          | Merge stereo to mono display. Its bars average the channels' lowest and highest values, while the line at 2 samples per pixel and closer is their true mix, so channels that cancel each other show bars, and a flat line there.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `regenerate-peaks`      | boolean | `false`          | Whether peaks are generated from the audio of a clip that has pre-computed ones (`peaks-src`, or its own `waveformData`). Off, the clip is drawn only from those: scaled to the clip when they are at another sample rate than the adapter's `AudioContext`, and blank at a zoom finer than they reach (one console warning names the clip). On, generated ones replace peaks at another rate once they are ready, and serve the zooms that peaks at the context's rate do not reach. Until an `adapter` is set the context's rate is not known, and nothing is generated for the rate. Property: `regeneratePeaks`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `bar-width` / `bar-gap` | number  | `1` / `0`        | Waveform bar rendering style. At 2 samples per pixel and closer the waveform is a line, not bars                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `rounded-bars`          | boolean | `false`          | Pill-shaped bar caps (radius `bar-width / 2`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `gain-scaled-waveforms` | boolean | `false`          | Draw each clip's waveform scaled by its `gain` (clamped to the channel height) instead of at source level                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `track-reordering`      | boolean | `false`          | Show the reorder grip and move buttons in each track's strip, and enable every `<daw-track-grip>` / `<daw-move-track-button>` linked to the editor; turning it off cancels a reorder drag in progress                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `scale-mode`            | string  | `'temporal'`     | What the ruler and, with `grid`, the grid show: `'temporal'` (minutes and seconds) or `'beats'` (bars and beats). What is evenly spaced is `timeline-axis`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `timeline-axis`         | string  | `'time'`         | What the timeline spaces evenly. `'time'`: a second is as wide everywhere, and bars are narrower at a faster tempo. `'beats'`: a beat is as wide everywhere; it needs `import '@dawcore/components/beats-axis'` ([Even Time or Even Bars](#even-time-or-even-bars)). Audio tracks without a `timebase` go by it at a tempo change: with even time they stay where they are, with even bars on their beats. Changing it moves nothing. Any other value is `'time'`, with a warning. Property: `timelineAxis`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `snap-to`               | string  | `'off'`          | The snap of clip moves and trims, selections, seek clicks and annotation edges (seconds-based and beat-based), with both rulers: a value of `@waveform-playlist/core`'s `SnapTo`. `'off'` does not snap. `'smart'` snaps to the smallest step the ruler on screen draws at the zoom (no snap where it draws none). Musical values `'bar'`, `'beat'`, `'1/2'` … `'1/128'` and triplets `'1/2T'` … `'1/64T'` snap to the beats grid, through every tempo and time signature of the song (120 and 4/4 when none was set), to the line that is nearest on screen. Time values `'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'` snap to that step, and `'sample'` to the nearest whole sample, whatever the ruler shows. Musical grid lines restart at each bar line, so in odd meters (7/8) and for subdivisions that don't divide the bar (a half note in 3/4) the last line before a bar line is the bar line itself — the same grid the ruler draws and `Transport.quantizeTick` uses. A removed attribute (`null`, `undefined`) is `'off'`; a value that is not a `SnapTo` is kept as given, snaps nothing, and warns once per value: `[dawcore] daw-editor: snap-to "<value>" is not a snap value; snapping is off.` |
| `eager-resume`          | string  | —                | Resume AudioContext on first gesture (a click, a tap, a key other than Escape); bare attribute targets the editor, or pass `"document"` / a CSS selector. A play asked for before the gesture is not started by it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `time-format`           | string  | `'hh:mm:ss.sss'` | The starting clock format of `<daw-time-display>` / `<daw-time-format>`: `'hh:mm:ss.sss'`, `'hh:mm:ss'`, or `'seconds'`. The live `timeFormat` property never writes it (a pick in `<daw-time-format>` neither), as `input.value` never writes `value`; an invalid value warns and keeps the attribute's text. A later attribute change still sets the format, also after a pick (no dirty flag, unlike `<input>`); removing it goes back to `'hh:mm:ss.sss'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

An invalid number attribute draws its default or is ignored, with a warning; the attribute keeps the page's text ([Number Attributes](./COMPONENTS.md#number-attributes)).

The editor is a `role="group"` named `Audio editor`: `<daw-editor aria-label="Podcast">` names it yourself (each editor on a page its own), and a `role` you write wins too. Neither appears on the element while you set none.

JS properties: `adapter` (required `PlayoutAdapter`), `arrangement` (the arrangement the editor plays: its own, whose content the `<daw-track>` elements in it declare, or one the app hands in with `editor.arrangement = createArrangement({ tracks })`, played alone until `null`; the adapter is kept across the swap, and a running take ends and is saved into the arrangement it was started on), `recordingStream`, `bpm`, `timeSignature` (a meter of core's rule, `meterProblem`; anything else is ignored with a warning, `null` sets 4/4; it reads the first one of the timeline, and is ignored with a warning while there are several: clear `meterEntries` first), `meterEntries` (`{ beat, numerator, denominator }` each; it reads the ones in use when there are several, whoever set them; the first at beat 0, each later one on a bar line of the one before, core's `meterChangesProblem`; anything else is ignored with a warning, `null` or `[]` leaves the first one as the only one; an adapter whose own ticks cannot count one plays a 4/4 metronome, with a warning), `spectrogramConfig`, `spectrogramColorMap`, `selectedTrackId` (writable: an id `editor.tracks` lists selects it and fires `daw-track-select`; `null` clears it; the editor keeps it across a new adapter or a reparent), `selectedClipId` (writable too: it selects the clip's track and fires `daw-clip-select`), `clipShortcuts` and `clipControlsText` (the keys of a focused clip and the words of `<daw-clip-controls>`), `trackControlStrings` (every word the track controls draw or speak; see [Track control elements](#track-control-elements)), `announcementText` (`Partial<AnnouncementText>` of `@waveform-playlist/core`: the words announced to a screen reader, English for each message left out, `''` for silence; [every message](https://naomiaro.github.io/waveform-playlist/docs/react/guides/screen-readers)). Read-only: `engine`, `audioContext` (from the adapter), `tracks`, `selection`, `currentTime`, `canUndo` / `canRedo`, `canPlay` (a `play()` would play: the arrangement's `canPlay`, `false` until the first ready of the arrangement played, when `daw-ready` fires), `isPlaying`, `isStarting` (a play was asked for and waits for the audio context; `daw-starting` was sent, and `pause()` and `stop()` cancel it), `isPaused` (a play was paused and not stopped since), `isRecording` (a take is starting or recording).

Methods:

- Playback: `play(startTime?, endTime?)`, `pause()`, `stop()`, `togglePlayPause()` (the Play button and Space: plays the highlighted selection, else from the cursor), `seekTo(time)`. `play()` does nothing before the first ready (`canPlay`, `daw-ready`). During a take `pause()`, `stop()` and `togglePlayPause()` end and save it, and the playhead cannot be moved ([Recording](#recording))
- Loading: `loadFiles(files, options?)`, `loadMidi(urlOrFile, options?)`, `ready()`. Each call (and each file drop) is one undo step for all the tracks it adds, or none with `options.undoable: false` (content the page loads itself); `loadMidi` gives an editor with no tracks the tempos and time signatures of the file that it has not set, which is an undo step of its own before the tracks (`options.musicalTime`: `'replace'` takes both in any song, `'region'` only where the file plays, up to the end of the bar its last note ends in, `'keep'` neither, `'ifUnset'` is the default; left out, a console warning says so when the file sets a tempo where a song with tracks has another; the notes follow the song's tempo), and resolves to `{ trackIds, musicalTime, durationBeats, name }`; the files of one call load side by side. `options.signal` cancels the call (an `AbortError`; what it added is taken out, with no undo step). `loadMidi`'s `options.stallTimeout` is how long the fetch of a URL may go without receiving data, in milliseconds (30000 by default; `Infinity` for no limit): a fetch that stalls rejects with an `Error` named `'TimeoutError'` and adds no tracks. The editor's first ready waits for a `loadMidi()` in progress, so with `stallTimeout: Infinity` a fetch that never ends keeps it not ready until `options.signal` aborts it, the arrangement is swapped out or the editor leaves the page (it holds again if it comes back while the fetch still runs)
- Display: `setTimeFormat(format)` — sugar over the `timeFormat` property, fires `daw-time-format-change`
- Tracks & clips: `addTrack(config, options?)`, `removeTrack(id)`, `updateTrack(id, partial, options?)` (`options.gesture`: the mix changes of every call that shares it are one undo step, as a slider drag is), `reorderTrack(id, toIndex)`, `addClip(trackId, config, options?)`, `removeClip(clipId)`, `updateClip(clipId, partial)`. They are calls on `editor.arrangement`: `addTrack` and `addClip` create no element and are no undo step (what the page adds stays through every Undo) unless `options.undoable` is `true` (a user's own "Add track" button; an `addClip` on a track still waiting to enter arrives with the track, with no step of its own), `updateTrack` / `updateClip` / `reorderTrack` write and move no element, and `removeTrack` / `removeClip` remove the element when there is one, as one undo step
- Screen readers: `announce(message, options?)` says a message of your own (`{ assertive: true }` interrupts: for failures only); the editor announces its edits, loads, stops, exports and takes itself
- Editing: `splitAtPlayhead()`, `undo()`, `redo()`, `setSelection(start, end)` (the cursor moves to its start, and a running play goes on over it)
- Recording (refused before the first ready, `canPlay`, with a `daw-recording-error`, as are a start with no track selected (`trackId: null`), one with no stream or with one that has ended (core's `microphoneRefusal`), one while the editor plays, one without a click where the browser lets no audio start (`error.name` is `NotAllowedError`), a track the arrangement does not hold, a MIDI track and a track holding a clip whose audio is not loaded: engine's `takeRefusal`): `startRecording(stream?, options?)`, `stopRecording()` (stops the playback that runs with the take too, and resolves once its clip is on the track). The track of a take cannot be removed until then: `removeTrack()` throws and its remove button is unavailable. Options include `overdub` (start playback with the take) and `clipName` (live-preview header + finalized clip name, trimmed, default `"Recording…"` in the header and `"Recording"` for the clip; a blank name is no name). One take records at a time: `startRecording` on another track while a take is running (or starting) warns and starts nothing (check `editor.isRecording` first); start the next take after `await editor.stopRecording()`
- Effects & export: the master-chain effects API (see [Effects](#effects)), `getEffectsState()` / `setEffectsState(entries)`, `openEffectGui()` / `closeEffectGui()`, `exportAudio(options?)`

#### Even time or even bars

A timeline spaces time evenly, or bars. With one tempo they look the same. With several, a bar at a faster tempo is narrower on a timeline of even time, and on a timeline of even bars a second is wider there.

|                                                      | `timeline-axis="time"` (the default) | `timeline-axis="beats"`                                                                                      |
| ---------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| As wide everywhere                                   | a second                             | a beat (a quarter note)                                                                                      |
| `samples-per-pixel`                                  | the samples of a pixel               | the samples of a pixel at 120 bpm: a beat is `sampleRate / (2 * samplesPerPixel)` pixels wide at every tempo |
| Audio tracks without a `timebase`, at a tempo change | stay where they are                  | stay on their beats                                                                                          |

Even bars are a part of their own, so that a page that does not use them does not load their code. Import it once, before or after the main entry:

```js
import '@dawcore/components';
import '@dawcore/components/beats-axis';
```

```html
<daw-editor
  timeline-axis="beats"
  scale-mode="beats"
  grid
  timescale
  samples-per-pixel="600"
></daw-editor>
```

Until the import has run the editor spaces time evenly, and it is drawn again when it has. When none has run after 5 seconds, one warning says so.

`scale-mode` is another choice: it says whether the ruler and the grid show bars or minutes, on either timeline.

### `<daw-track>`

Declarative track data. Attributes: `src`, `name`, `volume`, `pan`, `pan-law` (`'mono'` or `'stereo'`: the pan law the track enters with; without it the track's first decoded audio decides, and the track keeps that law whatever clips follow; the live `panLaw` property reads it), `muted`, `soloed`, `timebase` (`'seconds'` or `'beats'`: whether its clips stay where they are or on their beats when the tempo changes; without it beats for a MIDI track, and for an audio track beats with `timeline-axis="beats"`, else seconds), `kind` (`'audio' | 'midi'`, default `'audio'`: what the track holds; set it before the track is added), `render-mode` (`'waveform' | 'spectrogram'`, default `'waveform'`: how an audio track is drawn; a MIDI track is always a piano roll; `'both'` reads back as set and is drawn as `'spectrogram'` until #491 (waveform and spectrogram together), with one warning when an audio track enters with it or is set to it, or an arrangement with it is handed in). JS properties: `spectrogramConfig` (the track's own spectrogram settings; a field it does not give comes from the editor's) and `spectrogramColorMap` (its own colour map; `null`: the editor's). Also exposes the per-track effects API (see [Effects](#effects)). The attributes are the declaration and are never written by the editor; the properties `name`, `volume`, `pan`, `panLaw`, `muted`, `soloed`, `timebase`, `renderMode`, `spectrogramConfig` and `spectrogramColorMap` read the arrangement live (after an Undo they show the restored values), and setting one, or changing its attribute, is one undo step (`panLaw = 'auto'` on a track that has entered changes nothing: a decided law does not go back). `index` is the track's position in the arrangement. An element whose track left the arrangement (a removal made on the arrangement) or that waits while a handed-in arrangement is set is detached: `:state(detached)` in CSS, its properties read the declaration, and a change warns and does nothing. Moving a `<daw-track>` in the DOM reorders the track (one undo step); an Undo moves no element. Adding a `<daw-track>`, at load or later, is not an undo step, and removing one takes its track out for good, with no undo step. Fires `daw-track-update` `{ trackId, changed }` after a property changes. Loading does not clear the undo history. Its children stay light-DOM children; its shadow root draws only its `slot="controls"` content, which replaces the track's strip in the editor (see [Custom controls rows](#custom-controls-rows-slotcontrols)); any other content of a `<daw-track>` is not drawn.

### `<daw-audio-clip>` and `<daw-midi-clip>`

The clip elements: declarative clip data, one element per kind of clip. Both have the attributes `start`, `duration`, `offset`, `name` and `color`.

- `<daw-audio-clip>`, in an audio track: also `src` (required), `peaks-src`, `gain`, `fade-in`, `fade-out`, `fade-in-type` and `fade-out-type`.
- `<daw-midi-clip>`, in a `<daw-track kind="midi">`: also `midi-channel` and `midi-program`, and the JS-only property `midiNotes: readonly MidiNoteData[] | null` (note arrays are too large for attributes). With `src`, a MIDI file, and `midi-track` (from 0, the tracks that have notes) it loads its notes from the file.
- `<daw-midi-file>`, beside the `<daw-track>` elements: every track of the MIDI file `src`, with `start` (seconds) and `musical-time` (`ifUnset`, `replace`, `region` or `keep`). JS: `trackIds`, `retry()`. Events: `daw-midi-file-ready`, `daw-midi-file-error`. See [COMPONENTS.md](./COMPONENTS.md#daw-midi-file).

The properties of these attributes and `midiNotes`, except `src`, `peaksSrc` and `color`, read the arrangement live (after a drag, `clipEl.start` is where the clip is; the attribute keeps what the page wrote), and setting one is one undo step. Appending a clip element is not an undo step, and removing one takes its clip out for good, with no undo step. A split keeps the clip's id on its left half, so the element follows it.

### `<daw-piano-roll>`

Visual element for MIDI note rendering. Mounted automatically for the clips of a MIDI track (`<daw-track kind="midi">`) — you don't usually instantiate it directly. One of your own needs `pixelAtBeat`, which says at which pixel each beat is ([COMPONENTS.md](./COMPONENTS.md#daw-piano-roll)). See [MIDI Tracks](#midi-tracks).

### `<daw-grid>`

The timeline grid. `<daw-editor grid>` draws it for you, under the track rows; a page uses the element itself only for a timeline of its own. It is decorative (no role, no text): the ruler carries the same positions as text. Properties (no attributes): `scaleMode` (`'temporal'`, the default, or `'beats'`), `axis` (where times and beats are drawn: core's `timeAxis` or `beatsAxis`), `musicalTime` (the song's `{ tempos, meters }`), `visibleStart` and `visibleEnd` (the range to draw), `length` (width in pixels) and `height`. With `'temporal'` it draws a line at every tick of the time ruler; with `'beats'` a line at every tick of the beats ruler and a stripe on every other beat. The lines (1 CSS px) and stripes are elements in its shadow root, for the visible range only. Colours: `--daw-grid-major-line`, `--daw-grid-minor-line`, `--daw-grid-highlight` (see [CSS Theming](#css-theming)). See `COMPONENTS.md` for the details.

```js
import '@dawcore/components';
import { timeAxis } from '@waveform-playlist/core';

// The tempos and time signatures of the song: 98 bpm, 3/4.
const musicalTime = {
  tempos: [{ beat: 0, bpm: 98 }],
  meters: [{ beat: 0, numerator: 3, denominator: 4 }],
};

// The grid is absolutely positioned at the top left of its container.
const timeline = document.querySelector('.my-timeline'); // position: relative
const grid = document.createElement('daw-grid');
grid.scaleMode = 'beats';
grid.musicalTime = musicalTime;
grid.axis = timeAxis.create({
  tempos: musicalTime.tempos,
  sampleRate: 48000,
  samplesPerPixel: 1024,
});
grid.length = 4000;
grid.height = 160;
grid.visibleStart = 0;
grid.visibleEnd = 1600;
timeline.append(grid);
```

### `<daw-transport for="editor-id">`

Container that resolves target editor. Children: `<daw-play-pause-button>`, `<daw-stop-button>`, `<daw-record-button>`, `<daw-time-display>`, `<daw-time-format>`.

### `<daw-track-controls>`

The strip of one track in the editor, made of the eight track elements below linked to the track: `<daw-track-name>`, `<daw-remove-track-button>`, the four mix controls, and with `track-reordering` a `<daw-track-grip>` and two `<daw-move-track-button>`s. The editor makes one per track whose row is not custom (see [Custom controls rows](#custom-controls-rows-slotcontrols) for when a row is custom). Its words come from `editor.trackControlStrings`. A click, a focus or a slider's change anywhere in it selects its track. Its parts are forwarded by the editor as `track-controls-<part>` (`daw-editor::part(track-controls-volume-label)`, `track-controls-name`, `track-controls-remove-control`). It dispatches no events: its elements call the editor (`removeTrack`, `reorderTrack`, `updateTrack`), and an app follows the arrangement with `editor.arrangement.subscribe`. The `daw-track-control` event is gone: change the mix with `editor.updateTrack`, and follow it with `editor.arrangement.subscribe` (see [Upgrading](#upgrading) for the events and properties the strip no longer has).

### Track control elements

`<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>`: one track's control, anywhere on the page.

```html
<daw-mute-button for="vox"></daw-mute-button>
<daw-volume-slider for="vox"></daw-volume-slider>
<!-- the editor may come later in the HTML -->
<daw-editor><daw-track id="vox" name="Vocals" src="/vox.opus"></daw-track></daw-editor>
```

`for` names a `<daw-track>` by DOM id; for a track with no element set `trackId` and `editor` from JavaScript; with neither, an element inside a `<daw-track>` links to that track (through shadow roots). A change is a call of `editor.updateTrack` (one slider drag or key press is one undo step, each click is one); the element draws what the editor reports, so it follows Undo and Redo, and is unavailable (`aria-disabled="true"`, `:state(unavailable)`) with `:state(unlinked)` while it has no track. Mute is unavailable during a take on its track. Words, in order: the element's text content (the visible word), `label` (the spoken name), `formatValue` / `formatValueText` (a slider's readout and spoken value); then the editor's `trackControlStrings`; then English (`M`, `S`, `Volume`, `Pan`; spoken `Mute, Vocals`, `Volume, Vocals`; `L30` read out, `Left 30` spoken). Parts: `control`, and `label` and `value` on the sliders; `:state(pressed)` on a pressed button. `element.focus()` and a click on a slider's word focus the inner control. On a light page set the colour properties ([CSS Theming](#css-theming)). Full reference: [COMPONENTS.md](./COMPONENTS.md#track-control-elements).

```javascript
editor.trackControlStrings = {
  mute: 'Stumm',
  pan: 'Panorama',
  muteLabel: (track) => `${track} stummschalten`,
  formatPanText: (v) =>
    v === 0 ? 'Mitte' : `${v < 0 ? 'Links' : 'Rechts'} ${Math.round(Math.abs(v) * 100)}`,
  removeTrack: (track) => `Spur ${track} entfernen`,
  untitledTrack: 'Ohne Titel', // shown and spoken for a track with an empty name
};
```

`<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button direction="up|down">` and `<daw-track-grip>` link the same way: the track's name (`untitledTrack` for an empty one), a button that calls `editor.removeTrack`, one that calls `editor.reorderTrack` one place up or down, and a grip that starts the editor's reorder drag once its press has moved past 3 px up or down, for a finger with `touch-optimized` after it has held 250 ms (the row in the controls column follows the pointer's movement, wherever the grip is). The buttons draw their content (an `<svg>`, a word), else `×`, `▲` / `▼`, `⠿`; their spoken name and title come from `label`, else `trackControlStrings` (`removeTrack`, `moveTrackUp`, `moveTrackDown`, `dragToReorder`), not from the content. The grip and move buttons are unavailable while `track-reordering` is off, for a track waiting to enter, (the move buttons) at the ends, and (the grip) while the editor is out of the page; the remove button while a take is on the track. Parts: `name` on `<daw-track-name>`, `control` on the buttons. Full reference: [COMPONENTS.md](./COMPONENTS.md#name-remove-and-move).

### Custom controls rows (`slot="controls"`)

Content marked `slot="controls"` inside a `<daw-track>` replaces that track's strip in the controls column; the track elements in it link to the track they are in:

```html
<daw-editor track-reordering>
  <daw-track name="Synth 1">
    <div slot="controls" class="row">
      <daw-track-grip></daw-track-grip>
      <daw-track-name></daw-track-name>
      <daw-mute-button></daw-mute-button>
      <button popovertarget="fx">FX</button>
      <div popover id="fx">…</div>
    </div>
    <daw-audio-clip src="/synth1.opus"></daw-audio-clip>
  </daw-track>
</daw-editor>
```

The row is custom while the track is in the arrangement played and its `<daw-track>` is a direct child of the editor (inside a page element it keeps the strip, the content is drawn below the rows, and the editor warns once); a waiting or detached track's content is not drawn (the editor assigns its `<daw-track>` to a hidden slot), and every page track is detached while an arrangement handed in is played (one that holds a page track's id is refused). The row has the track's height and `part="controls-row"`; the `<daw-track>` in it is the size container, so `@container` rules on the content resolve against it. A click, a focus or a slider's change in the row selects the track, and the reorder drag moves the row; the focus stays on its control when the row moves. The column takes the wheel and clips its rows: put a menu in the top layer (`popover`, `<dialog>`). A `<daw-track-controls>` in the content links by nesting too: give it `height: 100%` and set `reorderable` from script. Inside a `<daw-track>`, `trackId` without `editor` leaves an element unlinked (one warning), and `editor` without `trackId` links only when it is that track's editor (else one warning). Example: `examples/dawcore-native/controls-slot.html`. Full reference: [COMPONENTS.md](./COMPONENTS.md#its-own-controls-row-slotcontrols).

### `<daw-clip-controls>`

The panel of the selected clip, for users who cannot drag and for exact times: the clip's name, a field for its start and one for its length, a button for each step, and Remove clip. Place it outside the editor with `for`, or inside it without:

```html
<daw-editor id="editor" interactive-clips clip-headers snap-to="smart">…</daw-editor>
<daw-clip-controls for="editor"></daw-clip-controls>
```

It sends the editor's `daw-clip-move` and `daw-clip-trim`, and each press is one undo step. Its words are `editor.clipControlsText`; its parts are `name`, `field`, `button`, `unavailable` and `problem`. `focus()` gives the focus to the first field. See [Move and trim clips without a drag](./COMPONENTS.md#move-and-trim-clips-without-a-drag).

### `<daw-keyboard-shortcuts>`

Render-less child of `<daw-editor>`. Boolean attributes: `playback`, `splitting`, `undo`.

### `<daw-time-display>`

Formatted playback-time readout. Must be inside a `<daw-transport for="editor-id">` (resolves its target the same way the transport buttons do). Shows the target's `currentTime` in the target's `timeFormat`, and follows its bubbled `daw-timeupdate` / `daw-time-format-change` events. With no target it shows `--:--:--`. `role="timer"`, which is not live: the time is read when asked for, not every frame.

### `<daw-time-format>`

`<select>` that sets the time format on the transport target (`target.setTimeFormat(...)`) — the target owns the format, and every display and select reads its `timeFormat`, again at each `daw-time-format-change`. A format the target does not take goes back in the select. Renders disabled when the target doesn't implement `setTimeFormat`.

### `<daw-player>`

Standalone single-track player — see [Single-Track Player](#single-track-player). No `adapter`/`AudioContext`/`EditorEngine`; wraps `@waveform-playlist/media-element-playout`.

Attributes: `src`, `name` (what a screen reader hears the audio called), `peaks-src`, `wave-height` (default `100`), `timescale`, `mono`, `bar-width` (default `1`), `bar-gap` (default `0`), `rounded-bars`, `playback-rate` (default `1`; any finite number goes to the audio element, which decides which rates play, and the property reads the rate that plays; text that is no number plays at `1`). An invalid number draws the default, with a warning ([Number Attributes](./COMPONENTS.md#number-attributes)).

Properties: `isPlaying`, `isPaused` (a play was paused and not stopped since), `duration`, `currentTime` (get/set), `volume` (get/set), `audioElement` (underlying `HTMLAudioElement | null`), `announcementText` (the words a screen reader is told, core's `Partial<AnnouncementText>`).

Methods: `play()`, `pause()`, `stop()`, `seekTo(time)`, `setPlaybackRate(rate)`, `setVolume(volume)`, `announce(message, options?)` (says a message of your own to a screen reader; `{ assertive: true }` interrupts: for failures only).

Events: `daw-ready`, `daw-play`, `daw-pause`, `daw-stop`, `daw-timeupdate` (`{ time }`), `daw-ended`, `daw-error` (`{ operation, error }`). A player given a new `src`, removed or moved while playing or paused sends `daw-stop` and is stopped after it; so does one whose `audioElement` the page loads itself (`load()`, another `src`).

An emptied `src` (`player.src = ''`, or `setAttribute('src', '')`) after a `src` was set is a new `src` with no audio, as `<audio src="">` is: a play running or paused ends (one `daw-stop`, the playhead at 0), and the audio element fails to load it, reported as any `src` that fails to load: a warning `[dawcore] <daw-player> failed to load src: …` and `daw-error` with `{ operation: 'load', error }` (a `MediaError` of code 4); `daw-ready` does not fire, `duration` is 0 (a click on the waveform seeks nothing, and the ruler no longer shows the old audio's length: it draws as before any audio's metadata), and the waveform stays while `peaks-src` does. An empty `src` set again loads again and fails again, as on `<audio>`. Removing the `src` attribute (and `src = null` or `undefined` from script, which look the same to the element) changes nothing, as on `<audio>`: the audio plays on, or stays paused, and nothing is sent or loaded until a new `src` is set; a move of the player (which stops it, as any move) loads the same audio again, as an `<audio>` keeps its source. A `src` that failed to load is not loaded or reported again after a move, as on `<audio>`; a `play()` then sends `daw-error` with `{ operation: 'play', error }` (a `NotSupportedError`), as the audio element refuses a play of a failed source. Setting `src` again, to the same value too (`setAttribute('src', url)` or `player.src = url`), starts a new load, as on `<audio>`: a play running or paused ends (one `daw-stop`), and the source loads again (`daw-ready`, or `daw-error` with `operation: 'load'` if it fails again). A player whose first `src` is empty (`<daw-player src="">`, or `src = ''` on a player that never loaded) reports it the same way (`daw-error` with `operation: 'load'`), as `<audio src="">` fires `error`; a `play()` then sends `daw-error` with `operation: 'play'` (the audio element refuses it with a `NotSupportedError`). An empty `src` that was reported is not loaded again by a move; one moved before its error arrived is loaded once on the moved player and reported then, as an `<audio>` still fires its `error`. A player given no `src` at all loads nothing and reports nothing. A `src` set while the player is out of the page, an empty one too, is loaded when it is put back (and an empty one reported then), also when the attribute is removed in a later task before then, as an `<audio>` keeps its current source. A `src` set and removed in the same task is seen as the removal alone: the player keeps its source (and plays on), where an `<audio>` would stop and empty.

A play the browser refuses (autoplay blocked) is reported as `daw-error` with `{ operation: 'play', error }`, the browser's error, as React's `MediaElementProvider` calls `onPlayRefused`; the `daw-play` of that play is followed by one `daw-stop` first, and the cursor stays where it was to start. A `src` that failed to load sends `daw-error` alone. A play cancelled by a pause or a stop before it started is not reported. `stop()` sends `daw-stop` only: the audio element's late `pause` event sends no `daw-pause`.

## Events

```javascript
const editor = document.getElementById('editor');

// Playback
editor.addEventListener('daw-starting', () => {}); // a play waits for the audio context: daw-play, daw-stop or daw-pause follows
editor.addEventListener('daw-play', () => {});
editor.addEventListener('daw-pause', () => {});
editor.addEventListener('daw-stop', () => {}); // also when a playing, paused or waiting editor is removed, moved or handed a new arrangement
editor.addEventListener('daw-seek', (e) => console.log(e.detail.time));

// Selection & tracks
editor.addEventListener('daw-selection', (e) => console.log(e.detail));
editor.addEventListener('daw-track-select', (e) => console.log(e.detail.trackId));

// Clip interactions
editor.addEventListener('daw-clip-select', (e) => console.log(e.detail.trackId, e.detail.clipId));
editor.addEventListener('daw-clip-move', (e) => console.log(e.detail));
editor.addEventListener('daw-clip-trim', (e) => console.log(e.detail));
editor.addEventListener('daw-clip-split', (e) => console.log(e.detail));

// Recording
editor.addEventListener('daw-recording-start', (e) => console.log(e.detail));
editor.addEventListener('daw-recording-complete', (e) => {
  // e.preventDefault() to skip automatic clip creation
  console.log(e.detail.audioBuffer);
});
// The take's clip now exists: detail is { trackId, clipId }
editor.addEventListener('daw-recording-clip-add', (e) => console.log(e.detail));

// Effects (track events bubble up to the editor)
editor.addEventListener('daw-effect-add', (e) => console.log(e.detail));
editor.addEventListener('daw-effect-change', (e) => console.log(e.detail));
// also: daw-effect-remove, daw-effect-bypass, daw-effect-reorder

// Errors
editor.addEventListener('daw-track-error', (e) => console.error(e.detail));
editor.addEventListener('daw-error', (e) => console.error(e.detail));
editor.addEventListener('daw-files-load-error', (e) => console.error(e.detail));
editor.addEventListener('daw-effect-error', (e) => console.error(e.detail));
```

All events and their `detail` payloads are typed in the exported `DawEventMap`.

## Custom AudioContext

Pass a custom `AudioContext` via the adapter:

```javascript
const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 0 });
const adapter = new NativePlayoutAdapter(ctx);
editor.adapter = adapter;
```

Set the adapter before tracks load. The provided context is used for decoding, playback, and recording.

## Upgrading

Changes to `@dawcore/components` a page can observe, each with what to search for and what to write instead, in five parts: [from 0.0.42 to 0.0.43](#from-0042-to-0043), [from 0.0.41 to 0.0.42](#from-0041-to-0042), [from 0.0.40 to 0.0.41](#from-0040-to-0041), [from 0.0.39 to 0.0.40](#from-0039-to-0040) and [from 0.0.38 to 0.0.39](#from-0038-to-0039). Coming from an older version, apply its part first. `@dawcore/components` is versioned `0.0.x`, so these come in patch releases.

### From 0.0.42 to 0.0.43

The changes since 0.0.42.

### Install `@waveform-playlist/core` 15.1

`@dawcore/components` imports names that core 15.0 does not have (`usableWaveformData`, `warnClipsWithNothingToDraw`, `assumedSampleRate`, `askToStart`, `createEdgeScroll`, `drawnScaleX`, and `trackDropIndex` and the other functions of a track reorder), so the editor does not load with core 15.0.

**Find** the version in `package.json`: `"@waveform-playlist/core"`.

**Replace with:**

```bash
npm install @dawcore/components @waveform-playlist/core@^15.1.0
```

### Install `@dawcore/transport` 0.0.20 or `@waveform-playlist/playout` 15.0.2

`@dawcore/components` now needs `@dawcore/transport` 0.0.20 (its peer range is `>=0.0.20 <0.0.21-0`; it admitted 0.0.18 and 0.0.19), when the page uses `NativePlayoutAdapter`. An adapter pins the core it was built with, and that core asks the browser whether the audio may start: with an older one a play that the browser does not let start waits for ever. A page on the Tone.js adapter (`createToneAdapter()` from `@waveform-playlist/playout`) needs playout 15.0.2 for the same reason.

**Find** the version in `package.json`: `"@dawcore/transport"` or `"@waveform-playlist/playout"`.

**Replace with:** the line of the adapter the page uses:

```bash
npm install @dawcore/components @dawcore/transport@^0.0.20
npm install @dawcore/components @waveform-playlist/playout@^15.0.2
```

### A dragged track follows a scroll

When the page or the editor scrolls while a track is dragged by its grip, the dragged row stays under the pointer, and the place it would be dropped at follows the rows that moved under it, also while the pointer is held still. In 0.0.42 the row left the pointer by the distance scrolled and the place stayed where it was. The track also takes the place of a row when the pointer reaches that row's middle; in 0.0.42 it had to be past it. Under a `zoom` or a `transform: scale` around the editor the dragged row is at the pointer too, and the preview shows the rows where the drop puts them.

**Find:** tests that scroll during such a drag and read the order of the tracks after the drop.

**Replace with:** nothing to change in a page.

### A track dragged to the edge scrolls

A track that is dragged by the grip in its row into the upper or lower fifth of what is shown scrolls it, faster towards the edge: the editor first, when it scrolls by itself, and then the page. In 0.0.42 neither moved, and a place outside the window was reached with the wheel or the move buttons. The scroll starts once the pointer has moved towards that edge. A `<daw-track-grip>` above or below its track's row moves the track by how far the pointer goes, and scrolls nothing.

**Find:** `track-reordering` on a page that scrolls the page or the editor itself during such a drag.

**Replace with:** nothing; remove the page's own scroll, or both apply.

### A clip dragged to the edge scrolls

A clip that is moved into the outer fifth of what is shown scrolls it, faster towards the edge: the timeline at its left and right edge, and the editor or the page at the top and bottom. The clip stays at the pointer and is dropped where it is drawn, also when the timeline is scrolled with the wheel during the move; in 0.0.42 nothing scrolled by itself, and a timeline scrolled during the move took the clip away from the pointer. The scroll starts once the pointer has moved towards that edge. A trim scrolls nothing.

In an editor that is drawn larger or smaller (`zoom`, `transform: scale`) a clip that is moved or trimmed goes as far as the pointer. In 0.0.42 it went too far or not far enough, by the scale.

**Find:** `interactive-clips` on a page that scrolls the timeline or the page itself during such a drag, or that corrects the distance for its own scale; and tests that drop a clip near an edge.

**Replace with:** nothing; remove the page's own scroll and its correction, or both apply. In a test, drop away from the edges.

### `daw-spectrogram-ready` comes when the part on screen is drawn

The parts of the spectrograms on screen, of every track, are drawn before any part off screen. `daw-spectrogram-ready` comes for a track when what is on screen of it is drawn and visible. In 0.0.42 it came when everything up to one and a half screens beside the view was drawn too, one track after the other. A track with nothing on screen still waits for that wider part.

The event comes again after a zoom, a change of the settings, or a scroll of 100 px or more. As in 0.0.42, a shorter scroll brings none.

**Find** listeners that take the event as "the wider part is drawn", for a screenshot after a scroll, for example:

```bash
grep -rn --exclude-dir=node_modules "daw-spectrogram-ready" .
```

**Replace with:** scroll first, then wait for the event that follows the scroll, with a time limit: when the view moves by less than 100 px, also because it was there already or its end was reached, no event follows.

### The warning about a clip with nothing to draw has another text, and is written once

A loaded clip with no audio and no usable `waveformData` is drawn blank, and the console says so. The text now comes from `@waveform-playlist/core`, the same in both editors. It is written once for as long as the clip has nothing, and only in development; in 0.0.42 it was written again on each change of the tracks, in production too.

| In 0.0.42                                                                                                   | Now                                                                                     |
| ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `[dawcore] syncPeaksForChangedClips: no audio data or waveform data for clip <id> — waveform will be blank` | `[waveform-playlist] Clip "<id>" has no audio data or waveform data: it is drawn blank` |

**Find**, in tests and log filters that quote the message:

```bash
grep -rnF --exclude-dir=node_modules "syncPeaksForChangedClips: no audio data" .
```

**Replace with** `has no audio data or waveform data`. Nothing to change in a page.

### A loading clip with an unusable time is drawn with no box

This is about clips an app builds itself, in the tracks it gives to an arrangement or changes with `updateTrack()`.

A clip that is still loading has no box when its `start` or `offset` is not a finite number of 0 or more. In 0.0.42 such a clip had a box when it had a `duration` and no usable `waveformData` of its own. One with a peaks file (`peaks-src`) and no `duration` had a box too, for a wrong `start` or a negative `offset`. The audio of such a clip was refused when it arrived, and still is.

A `duration` of `Infinity` gives no box either, where it gave one without an end. On a clip with a peaks file, a `duration` of 0, below 0 or `NaN` gives none, where it took the length of the file.

**Find** times that are written as such values, or as the negative of something (a time your code works out has to be checked where it is worked out):

```bash
grep -rnE --exclude-dir=node_modules "(start|offset|duration)['\"]?: *(-|NaN|Infinity|Number\.(NaN|NEGATIVE_INFINITY|POSITIVE_INFINITY))|duration['\"]?: *0(\.0*)?([^.0-9]|$)" .
```

**Replace with:** a `start` and an `offset` of 0 or more, and no `duration` until it is known. The clip's peaks then give the length.

### Peaks with no valid `scale` give a loading clip no length

A loading clip whose `waveformData` has a `scale` that is not a finite number above 0 holds its whole `duration` on its track: no other clip can overlap that place. In 0.0.42 it held no more than the length of the data. With no `duration` it holds only its start, where it held the length of the data. `<daw-editor>` never drew such data, and the box of a clip with a `duration` is as long as it was.

**Find:** `waveformData` that your code makes itself, rather than with `waveform-data`.

```bash
grep -rnE --exclude-dir=node_modules "sample_rate['\"]?:" .
```

**Replace with:** data made with `WaveformData.create()` from `waveform-data`, or a clip with a `duration` and no `waveformData`. An object with the numbers alone cannot be drawn, whatever its `scale`.

### With `regenerate-peaks` and no adapter, peaks at another rate wait for the adapter

With `regenerate-peaks` on, peaks generated from the audio replace a clip's pre-computed ones when those are at another sample rate than the adapter's `AudioContext`. Before an `adapter` was set, `<daw-editor>` compared them with the rate of the audio instead, or with 48000. It read the whole audio at once, also when the adapter that came then had the rate of the peaks and they were drawn after all. Now it waits for the adapter, as the React editor does.

| `regenerate-peaks` on, peaks at another rate than the audio, no `adapter` yet | 0.0.42                               | Now                                                                                             |
| ----------------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------- |
| At a zoom the peaks reach                                                     | generated peaks, once they are ready | the pre-computed ones, scaled                                                                   |
| At a zoom they reach at their own rate, and not at the assumed one            | generated peaks, once they are ready | blank until the adapter is set (44100 Hz peaks of 256 samples, 48000 assumed: zooms 256 to 278) |
| At a finer zoom                                                               | generated peaks, once they are ready | the same                                                                                        |

A clip without pre-computed peaks is drawn from its audio with or without an adapter, as before. Once peaks are generated for it, the other clips of the same audio are drawn from them too, without waiting for the adapter.

**Find:** an editor with `regenerate-peaks` that gets its `adapter` after its clips, or never, also one moved in the page (the move lets go of its adapter):

```bash
grep -rnE "regenerate-peaks|regeneratePeaks" src
```

**Replace with:** set `editor.adapter` before the clips, and in the same step as a move. For an editor that gets no adapter, leave the pre-computed peaks out of its clips to have them drawn from the audio.

### A track removed during a play is heard about 20 ms longer

What sounds of it plays on to one time about 20 ms ahead, so that a track that takes its place follows without a gap. In 0.0.42 it stopped at once. A track that has effects, or had some, still does, and so does every track at a pause, a stop and a seek.

The effects of a removed track are disposed after the track has left the adapter, and the editor does not call `disconnectTrackEffects` for it any more. An adapter of your own drops the chain with the track.

**Find:** tests that expect silence in the same step as the removal, and an adapter of your own with `connectTrackEffects`.

```bash
grep -rnE --exclude-dir=node_modules "removeTrack|(connect|disconnect)TrackEffects" .
```

**Replace with:** nothing in a page with one of the two adapters.

### `<daw-editor>` reports a play the browser refuses

A play without a click or a key press (`editor.play()` from a timer, or once the page has loaded) waited for the audio context, which the browser leaves pending then: `isStarting` stayed `true`, the button said Pause, nothing was heard, and the first press of it only ended the wait. Now the play ends at once: `daw-stop`, then `daw-error` with `{ operation: 'play', error }`, whose `error.name` is `NotAllowedError`, and the first press plays. It is the adapter that asks the browser: use `@dawcore/transport` or `@waveform-playlist/playout` from the same release.

A play that waited also started by itself once something else let the audio run: `eager-resume`, or a play in another editor on the same audio context. It is over now. A page that relied on the first click to start it calls `editor.play()` in that click.

In WebKit, and in Chromium started with `--autoplay-policy=user-gesture-required`, one play is refused that started in 0.0.42: the page resumed the context in a click and suspended it before any audio had run, and plays more than about 5 seconds later without a click. Let the context run for a moment before you suspend it, until its `currentTime` is above 0.

In WebKit `navigator.mediaSession.playbackState` reads `'playing'` after a play that had to start the audio (the first press of Play), and stays so when the sound has stopped; in 0.0.42 it stayed `'none'`. A page that shows the state there sets it itself, at `daw-play`, `daw-pause` and `daw-stop`. WebKit puts its own value there some milliseconds after the press and replaces one set in the press itself.

**Find:** a `play()` that is not called from a click or a key press, `eager-resume` beside one, and an adapter of your own that resumes its context:

```bash
grep -rnE --exclude-dir=node_modules "\.play\(|eager-resume|\.resume\(\)" .
```

**Replace with:** for a play without a click, tell the user that a press of Play is needed:

```js
editor.addEventListener('daw-error', ({ detail }) => {
  if (detail.operation === 'play' && detail.error.name === 'NotAllowedError') showPressPlayHint();
});
```

In an adapter of your own, call core's `askToStart(audioContext)` right before `resume()` in its `init()`, with nothing awaited before it.

### `startRecording()` reports a take the browser refuses

A take without a click or a key press (`editor.startRecording()` from a timer or a MIDI pedal) waited for the audio context where the browser lets no audio start, with no event: `isRecording` was `true`, nothing was recorded, and the record button did nothing until Stop was pressed. In our runs, with fake devices, that was a stream of the page's own, in Chromium, Firefox and WebKit: an open microphone lets audio start without a click. Now the take ends at once: `daw-recording-error` with an `error` whose `name` is `NotAllowedError`, a screen reader hears "Recording failed: …", and the next press records.

A take that waited also started by itself once something else let the audio run: `eager-resume`, or a play. It is over now. A page that relied on the first click to start it calls `editor.startRecording()` in that click.

In WebKit, and in Chromium started with `--autoplay-policy=user-gesture-required`, one take of a stream of the page's own is refused that started in 0.0.42: the page resumed the context in a click and suspended it before any audio had run, and starts the take more than about 5 seconds later without a click. Let the context run for a moment before you suspend it, until its `currentTime` is above 0.

In WebKit `navigator.mediaSession.playbackState` reads `'playing'` after a take that had to start the audio, the first one of a page for example, and stays so when it has ended; in 0.0.42 it stayed `'none'`. A page that shows the state there sets it itself.

**Find:** a `startRecording()` that is not called from a click or a key press, and `eager-resume` beside one:

```bash
grep -rnE --exclude-dir=node_modules "startRecording\(|eager-resume" .
```

**Replace with:** for a take without a click, tell the user that a press of Record is needed:

```js
editor.addEventListener('daw-recording-error', ({ detail }) => {
  if (detail.error.name === 'NotAllowedError') showPressRecordHint();
});
```

### `eager-resume` works with a finger

`<daw-editor eager-resume>` (and `AudioResumeController`) listened once to `pointerdown`. With a finger Chromium and Firefox let no audio start by that event, so the first tap did nothing and the audio stayed off until a play was pressed. It now takes the events that count as a user's gesture: a mouse button or a key that goes down, and a finger or a pen that is lifted. Escape does not count. It listens until the audio runs or the element leaves the page.

**Find:** a listener of your own that resumes the context at a tap, beside `eager-resume`:

```bash
grep -rnE --exclude-dir=node_modules "eager-resume|AudioResumeController|touchend" .
```

**Replace with:** nothing. A listener added only for that can go.

### `<daw-time-format>` and `<daw-time-display>` read the format from `target.timeFormat`

They took it from the `detail.format` of `daw-time-format-change`. The event now only tells them to read the target again. `<daw-editor>` has `timeFormat`, so a page with an editor changes nothing. An element of your own that a `<daw-transport for>` names needs the property as well as the event: without it both show `hh:mm:ss.sss`.

**Find:** a class or object of your own that sends the event.

```bash
grep -rn --exclude-dir=node_modules "daw-time-format-change" .
```

**Replace with:** the property, set before the event is sent.

```javascript
// Before
setTimeFormat(format) {
  this.dispatchEvent(
    new CustomEvent('daw-time-format-change', { bubbles: true, detail: { format } })
  );
}

// After
timeFormat = 'hh:mm:ss.sss';

setTimeFormat(format) {
  this.timeFormat = format;
  this.dispatchEvent(
    new CustomEvent('daw-time-format-change', { bubbles: true, detail: { format } })
  );
}
```

### From 0.0.41 to 0.0.42

The changes since 0.0.41.

### The error for an annotation time that is not a number names `@dawcore/react/annotations`

The message comes from `@waveform-playlist/core`, and from core 15.0.1 on its last sentence names the entry of the React package that has the parsers, where it named `@waveform-playlist/annotations`. A page gets it as a `TypeError` from `moveStartBoundary()` or `moveEndBoundary()` of a `<daw-annotation-track>` called with an amount that does not convert to a number (no argument, text that is not numeric, `NaN`).

| With core 15.0.0                                                                    | With core 15.0.1                                                                |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `Parse text formats first, e.g. parseAeneas() from @waveform-playlist/annotations.` | `Parse text formats first, e.g. parseAeneas() from @dawcore/react/annotations.` |

**Find**, in tests that quote the message:

```bash
grep -rnF --exclude-dir=node_modules "parseAeneas() from @waveform-playlist/annotations" .
```

**Replace with** `parseAeneas() from @dawcore/react/annotations`.

### A take that splits a clip leaves the clip's fades on its outer edges

A take recorded over the middle of a clip splits the clip in two. With core 15.0.0 each piece carried both of the clip's fades, so the two edges beside the take faded too. From core 15.0.1 on the first piece keeps the fade-in and the second the fade-out, as a split in the editor leaves them. A clip that a take only shortens keeps both fades, as it did.

| A clip with a fade-in and a fade-out, a take over its middle | With core 15.0.0    | With core 15.0.1 |
| ------------------------------------------------------------ | ------------------- | ---------------- |
| The piece before the take                                    | `fadeIn`, `fadeOut` | `fadeIn`         |
| The piece after the take                                     | `fadeIn`, `fadeOut` | `fadeOut`        |

**Find:** tests that record over a clip with fades and read the pieces' `fadeIn` and `fadeOut` from `editor.tracks` or the arrangement.

**Replace with:** nothing to change in a page; a test that expected a fade on an edge beside the take expects none.

### From 0.0.40 to 0.0.41

The changes since 0.0.40. Do the changes of the first three entries before the others (the rest of this part uses the new names).

### Rename first: `<daw-clip>` is `<daw-audio-clip>` or `<daw-midi-clip>`

| In 0.0.40                                                     | Now                                                                   |
| ------------------------------------------------------------- | --------------------------------------------------------------------- |
| `<daw-clip src>`, in an audio track                           | `<daw-audio-clip>`                                                    |
| `<daw-clip>` with `midiNotes`, in a `<daw-track kind="midi">` | `<daw-midi-clip>`                                                     |
| `DawClipElement`                                              | `DawAudioClipElement`, `DawMidiClipElement`                           |
| `ClipConfig`, one type with every field                       | `AudioClipConfig` or `MidiClipConfig`; `ClipConfig` is either of them |

There is no `<daw-clip>` any more. One left in a page is a plain element: its clip is not in the editor, and the editor warns once, in production builds too. Names that begin with `daw-clip-` (events such as `daw-clip-ready`, `<daw-clip-controls>`) and the `--daw-clip-…` custom properties stay.

Each element has the fields of its kind only:

| Field                                                                                     | `<daw-audio-clip>`, `AudioClipConfig` | `<daw-midi-clip>`, `MidiClipConfig` |
| ----------------------------------------------------------------------------------------- | ------------------------------------- | ----------------------------------- |
| `start`, `duration`, `offset`, `name`                                                     | yes                                   | yes                                 |
| `src` and its attribute                                                                   | yes (required)                        | yes: a MIDI file                    |
| `peaksSrc`, `gain`, `fadeIn`, `fadeOut`, `fadeInType`, `fadeOutType` and their attributes | yes                                   | no                                  |
| `midiNotes`, `midiTrack`, `midiChannel`, `midiProgram` and their attributes               | no                                    | yes                                 |

- **A MIDI clip has no gain and no fades.** In 0.0.40 a gain below 1 or a fade on one was kept and changed nothing you could hear. Set the track's `volume`, or the `velocity` of the notes.
- **A field of the other kind is refused**, with a message that names it (`null` counts as not given). `addClip()` rejects. `addTrack()` adds the track without that clip and sends `daw-clip-error`. `updateClip()` changes nothing, not even the other fields of the call, and warns. In 0.0.40 `addTrack()` took a config with both `src` and `midiNotes` as an audio clip.
- **`addClip()` takes MIDI clips.** On a MIDI track, give it `midiNotes`; the promise resolves once the clip is in the arrangement, with no `daw-clip-ready` (nothing is loaded). Or give it a MIDI file in `src`: an audio file there is no longer refused at once, the call rejects when the file turns out not to be MIDI.
- **A `<daw-audio-clip>` with no `src` is refused** with `daw-clip-error`. A `<daw-midi-clip>` with no notes is an empty MIDI clip. With a `src` it loads its notes from a MIDI file ([MIDI files in the page](#midi-files-in-the-page)).
- **`editor.tracks` lists clips in two shapes.** A MIDI clip has `midiNotes` (an empty array when it has none, no longer `null`), `midiChannel` and `midiProgram`; an audio clip has `src`, `peaksSrc`, `gain` and the fades. The fields of the other kind are absent. A MIDI clip that is still loading its file has empty `midiNotes`, and the `src` and `midiTrack` it was given. `clip.midiNotes != null` tells them apart. `DomClipDescriptor` and `DropClipDescriptor` are type aliases now, so an interface of yours can no longer `extend` them.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "daw-clip([^-a-zA-Z]|$)|DawClipElement|(DomClip|DropClip|Clip)(Config|Descriptor)" .
grep -rnE --exclude-dir=node_modules "midiNotes|addClip\(|updateClip\(" .
```

The first finds the tag in markup, in CSS and in `createElement`, `querySelector` and `whenDefined` calls. The second finds the code to check for a field of the other kind.

**Replace with:**

```html
<!-- Before -->
<daw-track name="Drums">
  <daw-clip src="/drums.opus" gain="0.8"></daw-clip>
</daw-track>
<daw-track name="Keys" kind="midi">
  <daw-clip midi-program="4" gain="0.8"></daw-clip>
</daw-track>

<!-- After -->
<daw-track name="Drums">
  <daw-audio-clip src="/drums.opus" gain="0.8"></daw-audio-clip>
</daw-track>
<daw-track name="Keys" kind="midi">
  <daw-midi-clip midi-program="4"></daw-midi-clip>
</daw-track>
```

The `gain` on the MIDI clip was never heard, so it goes. To make the track quieter now, set its `volume`.

```js
// Before
const clip = document.createElement('daw-clip');
clip.midiNotes = notes;
midiTrackEl.append(clip);

// After
const clip = document.createElement('daw-midi-clip');
clip.midiNotes = notes;
midiTrackEl.append(clip);
```

### Rename second: `fade-type` is `fade-in-type` and `fade-out-type`, one per fade

| In 0.0.40                                                                                       | Now                                                                                                    |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `<daw-audio-clip fade-type>`, `clipEl.fadeType`: one curve type for both fades                  | `<daw-audio-clip fade-in-type fade-out-type>`, `clipEl.fadeInType`, `clipEl.fadeOutType`: one per fade |
| `fadeType` in `ClipConfig` (`addTrack`, `addClip`, `updateClip`) and in `editor.tracks`'s clips | `fadeInType`, `fadeOutType` (`'logarithmic'` when that fade has no type, or there is no fade)          |

Give each fade the type it had, and give a type only to a fade that has a length: a type attribute where that fade has none waits for one, with a warning, and a type set from code is ignored with a warning. In 0.0.40 these values were a declaration only and played nothing ("Clip fades play and export" below says what they do now).

**Find:**

```bash
grep -rnwE --exclude-dir=node_modules "fade-type|fadeType" .
```

**Replace with:**

```html
<!-- Before -->
<daw-audio-clip src="/a.mp3" fade-in="0.5" fade-out="1" fade-type="sCurve"></daw-audio-clip>
<daw-audio-clip src="/b.mp3" fade-in="0.5" fade-type="exponential"></daw-audio-clip>

<!-- After -->
<daw-audio-clip
  src="/a.mp3"
  fade-in="0.5"
  fade-out="1"
  fade-in-type="sCurve"
  fade-out-type="sCurve"
></daw-audio-clip>
<daw-audio-clip src="/b.mp3" fade-in="0.5" fade-in-type="exponential"></daw-audio-clip>
```

```js
// Before
editor.updateClip(clipId, { fadeIn: 0.5, fadeOut: 1, fadeType: 'sCurve' });
clipEl.fadeType = 'linear';

// After
editor.updateClip(clipId, { fadeIn: 0.5, fadeOut: 1, fadeInType: 'sCurve', fadeOutType: 'sCurve' });
clipEl.fadeInType = 'linear';
clipEl.fadeOutType = 'linear';
```

### The song is counted in beats

A place in the song is a number of beats: quarter notes from 0, in every time signature. A fraction is allowed. In 0.0.40 it was a number of ticks, and how many ticks a beat has came from the adapter: 960 with `NativePlayoutAdapter`, 192 with `createToneAdapter()`, unless the page gave another `ppqn`. A beat is the same with every adapter, and before there is one.

| In 0.0.40                                                                    | Now                                                                                |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `<daw-annotation start-tick end-tick>`                                       | `<daw-annotation start-beat end-beat>`                                             |
| `startTick`, `endTick` of the element and of an annotation's data            | `startBeat`, `endBeat`                                                             |
| `annotationEl.isTickBased`                                                   | `annotationEl.isBeatBased`                                                         |
| `startTick` of a clip in `editor.arrangement`                                | `startBeat`                                                                        |
| `{ tick, numerator, denominator }` in `meterEntries`                         | `{ beat, numerator, denominator }`                                                 |
| `editor.engine.setTempo(bpm, atTick)`                                        | `editor.engine.setTempo(bpm, atBeat)`                                              |
| `editor.secondsToTicks`, `editor.ticksToSeconds`                             | removed: give the song its tempos with `editor.arrangement.setMusicalTime()`       |
| `<daw-editor ppqn>`, `editor.ppqn`, `ppqn` of `<daw-ruler>` and `<daw-grid>` | removed                                                                            |
| `adapter.ppqn`, `adapter.setPpqn()`                                          | removed; the option `ppqn` of `NativePlayoutAdapter` and `createToneAdapter` stays |

**Convert each saved number:** `beat = tick / ppqn`. The `ppqn` is that of the adapter the page played with: 960 for `NativePlayoutAdapter` and 192 for `createToneAdapter()`, unless you gave it another one. It holds for clips, annotations and `meterEntries` alike, because the editor of 0.0.40 took the adapter's `ppqn`. To read it there: `await editor.ready()`, then `editor.ppqn`.

**Ticks that are left are not read.** A clip or an annotation that still has them is placed by its seconds, with one warning for all clips and one for all annotations. An annotation that has only `start-tick` and `end-tick` has no seconds of its own: it is at 0 s, with no length. `meterEntries` with `tick` is ignored on the editor, with a warning. A `ppqn`, `secondsToTicks` or `ticksToSeconds` left on the editor does nothing, with no warning.

An adapter of your own needs no `ppqn` and no `setPpqn`. One that counts ticks chooses how many, and works them out from the beats it is given (`startBeat` of a clip, `setMusicalTime()`).

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "(start|end)-tick|(start|end)Tick|isTickBased|[pP]pqn|secondsToTicks|ticksToSeconds|meterEntries|setTempo\(" .
```

**Replace with:** the same places in beats. In this example the ticks were counted at 960:

```html
<!-- Before -->
<daw-editor scale-mode="beats" ppqn="960">
  <daw-annotation-track>
    <daw-annotation id="verse" start-tick="3840" end-tick="5760">Verse</daw-annotation>
  </daw-annotation-track>
</daw-editor>

<!-- After -->
<daw-editor scale-mode="beats">
  <daw-annotation-track>
    <daw-annotation id="verse" start-beat="4" end-beat="6">Verse</daw-annotation>
  </daw-annotation-track>
</daw-editor>
```

```js
// Before
annotationEl.startTick = 1920;
editor.meterEntries = [
  { tick: 0, numerator: 4, denominator: 4 },
  { tick: 15360, numerator: 3, denominator: 4 },
];

// After
annotationEl.startBeat = 2;
editor.meterEntries = [
  { beat: 0, numerator: 4, denominator: 4 },
  { beat: 16, numerator: 3, denominator: 4 },
];
```

A page that converted times with `secondsToTicks` and `ticksToSeconds` hands over its tempos instead. The editor draws, snaps and plays by them, and `bpm` and `timeSignature` read the first ones. For a MIDI file, `editor.loadMidi()` does it for you.

```js
// Before
editor.secondsToTicks = mySecondsToTicks;
editor.ticksToSeconds = myTicksToSeconds;

// After
editor.arrangement.setMusicalTime({
  tempos: [
    { beat: 0, bpm: 120 },
    { beat: 8, bpm: 60 },
  ],
  meters: [{ beat: 0, numerator: 4, denominator: 4 }],
});
```

To convert a time yourself: `tempoOf(editor.arrangement.musicalTime)` from `@waveform-playlist/core` has `secondsToBeat(seconds)` and `beatToSeconds(beat)`.

### Time is spaced evenly, unless you ask for even bars

In 0.0.40 `scale-mode="beats"` did two things: the ruler showed bars, and every beat was as wide. It shows bars now, and time is spaced evenly, as in the React editor. Even bars have an attribute of their own, `timeline-axis="beats"`, and an import of their own ([Even time or even bars](#even-time-or-even-bars)). With one tempo the two look the same, apart from the zoom.

`ticks-per-pixel` and `ticksPerPixel` are removed. `samples-per-pixel` is the zoom of both timelines. A `ticks-per-pixel` that is left does nothing, with no warning.

| In 0.0.40                                                                                                               | Now                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `scale-mode="beats"`                                                                                                    | `scale-mode="beats" timeline-axis="beats"`, and `import '@dawcore/components/beats-axis'` |
| `ticks-per-pixel`, `ticksPerPixel`                                                                                      | `samples-per-pixel`, `samplesPerPixel`: `ticksPerPixel * sampleRate / (2 * ppqn)`         |
| `samplesPerPixel`, `sampleRate`, `ticksPerPixel`, `meterEntries`, `ppqn` of a `<daw-ruler>` or `<daw-grid>` of your own | `axis` and `musicalTime`                                                                  |

`ppqn` is the one of the adapter the page played with: 960 for `NativePlayoutAdapter`, 192 for `createToneAdapter()`, unless you gave it another. `sampleRate` is the `AudioContext`'s. At 48000 Hz the default `ticks-per-pixel="24"` was `samples-per-pixel="600"` with the native adapter, and `"3000"` with the Tone.js adapter. In 0.0.40 the zoom of the ruler with bars was `ticks-per-pixel`, and its default took the place of `samples-per-pixel`: a page that set neither is drawn at 1024 samples per pixel now.

A beats ruler no longer keeps 32 bars at least: the timeline runs on past what is on screen, as with minutes.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "scale-mode|scaleMode|ticks-per-pixel|ticksPerPixel|daw-ruler|daw-grid" .
```

**Replace with:** for the page as it was:

```html
<!-- Before -->
<daw-editor scale-mode="beats" ticks-per-pixel="24"></daw-editor>

<!-- After, at 48000 Hz, with import '@dawcore/components/beats-axis' -->
<daw-editor scale-mode="beats" timeline-axis="beats" samples-per-pixel="600"></daw-editor>
```

```js
// Before
grid.scaleMode = 'beats';
grid.ticksPerPixel = 24;
grid.meterEntries = [{ tick: 0, numerator: 3, denominator: 4 }];

// After
import { beatsAxis } from '@waveform-playlist/core';

const musicalTime = {
  tempos: [{ beat: 0, bpm: 120 }],
  meters: [{ beat: 0, numerator: 3, denominator: 4 }],
};
grid.scaleMode = 'beats';
grid.musicalTime = musicalTime;
grid.axis = beatsAxis.create({
  tempos: musicalTime.tempos,
  sampleRate: 48000,
  samplesPerPixel: 600,
});
```

### A musical `snap-to` goes to the line that is nearest on the timeline drawn

In 0.0.40 `snap-to="bar"` and the other musical values went to the line that is nearest in beats. On a timeline of even time, the default, it is now the one nearest in time, which is the nearest on screen. The two differ only where the tempo changes between two lines. With 120 bpm, and 60 bpm from beat 2 on, the bar lines are at 0 and 3 s: a clip dropped at 1.1 s went to 3 s, and goes to 0. With `timeline-axis="beats"` it is the nearest in beats, as before, also for a time value such as `"second"`, which goes to the second that is nearest on screen. There is nothing to replace.

### `bpm` is from 1 to 1000

In 0.0.40 `<daw-editor bpm>` took any number above 0. One outside 1 to 1000 is now refused as `bpm="0"` was: a warning, and the tempo stays as it is. `editor.arrangement.setMusicalTime()` throws a `RangeError` for it. A tempo out of range in a MIDI file is left out, with a warning, and the rest of the file loads. Find: `grep -rnE "bpm|setTempo\(" .`

### Clip fades play and export, and change through the arrangement

In 0.0.40 a clip's fades were a declaration only: a `<daw-audio-clip>`'s `fade-in` / `fade-out`, the same fields of an `addTrack` / `addClip` clip config, and `fadeIn` / `fadeOut` in `updateClip()` reached no clip, so nothing played or exported them (only fades set through `editor.arrangement` did). Now:

- The declared and configured fades become the clip's `fadeIn` / `fadeOut` in the arrangement (on its loading clip, then its loaded clip): playback and `exportAudio()` apply them. 0 is no fade. A MIDI clip has no fades (the first entry).
- `editor.updateClip(clipId, { fadeIn, fadeOut, fadeInType, fadeOutType })` changes them as one undo step, and so does a set of a live `<daw-audio-clip>`'s `fadeIn`, `fadeOut`, `fadeInType` or `fadeOutType` (property or attribute). Only the fades named change: a type keeps its fade's length, a length keeps its fade's type, and an edit of anything else (gain, start, name, a drag, a trim) leaves both fades as they are; a split gives the left half the fade-in and the right half the fade-out. `null` or removing the type attribute takes a fade's type off (it plays the default curve, logarithmic: the next entry); any other type is stored as asked, `'linear'` on an untyped fade included (`type: 'linear'`).
- `clipEl.fadeIn`, `fadeOut`, `fadeInType` and `fadeOutType` of a live clip, and the same fields of `editor.tracks`, read the arrangement (a fade changed through `editor.arrangement`, an Undo or a split shows there); the attributes keep what the page wrote. A type reads `'logarithmic'` (core's `DEFAULT_FADE_TYPE`) when the fade has none or there is no such fade, as a missing enumerated attribute reads its default, and setting from code the type a property already reads changes nothing and warns nothing, while a type attribute is stored as written (`fade-in-type="logarithmic"` on an untyped fade writes `type: 'logarithmic'`, one undo step).
- A type needs its fade. A `fade-in-type` / `fade-out-type` attribute other than `logarithmic` (what such a clip reads) on a clip with no such fade waits, with a warning: when the fade gets a length from a request that names no type (a length above 0 from the `fade-in` attribute or `fadeIn` property, `updateClip({ fadeIn })`, or the clip entering again; a length of 0 hands nothing over), the attribute's type applies. A type other than `'logarithmic'` set from code (a property, `updateClip`, a config) where that fade has no length, with none given in the same call, is ignored with a warning and kept nowhere (a type property set before the clip enters, on a clip whose fade is declared, is kept and applies at entry): give the length and the type together.
- A type that is not one of `linear`, `logarithmic`, `sCurve` and `exponential` (core's `FADE_TYPES`; `'Linear'` and `''` too) is ignored with a warning and the previous value is kept, as a number the rules refuse is; `addTrack`, `addClip` and `updateClip` leave such a field out and apply the rest. These warnings print in production builds too, as the number refusals do. The arrangement refuses a `Fade` whose `type` is another value, also one given through `editor.arrangement` (engine 16).

A page that declared fades it did not hear now hears them: remove the ones it does not want.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "fade-(in|out)|fade(In|Out)" .
```

**Replace with:** keep the fades the page should play; read a fade back from `clipEl.fadeIn` / `fadeInType` (or `editor.tracks`) rather than from the attribute.

### A fade with no type plays logarithmic, as the React editor draws it

A fade whose type is not given (no `fade-in-type`, `null`, or a `Fade` with no `type` given through `editor.arrangement`) now plays and exports with a logarithmic curve, core's new `DEFAULT_FADE_TYPE`, which every player, the export and the React view's fade drawing read. In 0.0.40 a fade set through `editor.arrangement` with no type played and exported linear (the declared fades played nothing: the entry above). `clipEl.fadeInType` / `fadeOutType` and `editor.tracks` read `'logarithmic'` for such a fade (the second entry of this part).

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "fade-(in|out)|fade(In|Out)" .
```

**Replace with:** nothing, to take the new sound; or `linear` to keep the old one.

```js
// Before
editor.arrangement.updateTrack(trackId, (t) => ({
  ...t,
  clips: [{ ...clip, fadeIn: { duration: 0.5 } }],
}));

// After
editor.arrangement.updateTrack(trackId, (t) => ({
  ...t,
  clips: [{ ...clip, fadeIn: { duration: 0.5, type: 'linear' } }],
}));
```

### Install `@waveform-playlist/core` 15

`@dawcore/components` now needs `@waveform-playlist/core` 15 (its peer range is `>=15.0.0 <16.0.0-0`; it admitted core 14.0). Its modules import names that core 14 does not have, so the editor does not load with core 14.

**Find:**

```bash
grep -n '"@waveform-playlist/core"' package.json
```

**Replace with:**

```bash
npm install @dawcore/components @waveform-playlist/core@^15.0.0
```

### Generated ids are `track_…`, `clip_…` and `annotation_…`, and work on a page served over plain HTTP

The id of a `<daw-track>` or a clip element, of a track or clip added with `addTrack()`, `addClip()`, `loadFiles()`, `loadMidi()` or a dropped file, of a recorded take, of the right half of a split, and of a `<daw-annotation>` without an `id` now comes from core: a prefix and a UUIDv7, `track_01a2a920-…`. Before, the ids of a take and of a split's right half were the time and a random part, the other track and clip ids a bare `crypto.randomUUID()`, and annotation ids `annotation-` and one. That function exists only on HTTPS and `localhost`: on a page opened over plain HTTP from another machine, `<daw-track>` threw `crypto.randomUUID is not a function` and none of the page's tracks loaded.

Ids you saved keep working, and so do ids of your own, which can be any string. `box-label="id"` still treats a saved `annotation-<uuid>` as generated and shows the position in its place.

In TypeScript the ids are core's `TrackId` and `ClipId`: a clip's id passed where a track's belongs no longer compiles. A plain `string` is accepted for both.

**Find:** code that reads the shape of a generated id: a test for a UUID, a cut such as `id.slice(0, 8)` (now `track_01` for every track), and `annotation-` as a prefix.

```bash
grep -rnE "(\b[iI]|I)[dD]\)?\??\.(slice|substring|substr|startsWith|match|split|replace|at|length)\b|\^(track|clip)-|annotation-|[uU][uU][iI][dD]|0-9a-f" src
```

**Replace with:** treat an id as opaque. For a short form to show, take its end: the start holds the kind and the time.

```js
// Before
label.textContent = trackId.slice(0, 8);

// After
label.textContent = trackId.slice(-8);
```

### Install `@dawcore/transport` 0.0.18, or `@waveform-playlist/playout` 15 for the Tone.js adapter

`@dawcore/components` now needs `@dawcore/transport` 0.0.18 (its peer range is `>=0.0.18 <0.0.19-0`; it admitted 0.0.16 and 0.0.17). A transport pins the core it was built with, and the native adapter plays a clip's fades with that core: 0.0.17 and earlier pin core 14 or earlier and play a fade with no type linear, while the editor's `exportAudio()` (core 15) renders it logarithmic (the entry above). A page on the Tone.js adapter (`createToneAdapter()` from `@waveform-playlist/playout`) needs playout 15 for the same reason: playout 14 pins core 14. Transport 0.0.18 and playout 15 are also the first that are told their tempos, time signatures and clips in beats, and the first with the `outputLatency` and `roundTripLatency` options ([Recording latency](#recording-latency)); an earlier one ignores them.

**Find:**

```bash
grep -nE '"@dawcore/transport"|"@waveform-playlist/playout"' package.json
```

**Replace with:**

```bash
npm install @dawcore/transport@^0.0.18
# or, on the Tone.js adapter
npm install @waveform-playlist/playout@^15.0.0
```

A page that builds on the transport's own `ClipPlayer`: its constructor takes no `SampleTimeline`, and `setLoop()` and `setLoopSamples()` are gone: `onPositionJump()`, which the scheduler calls at a wrap, stops the clips. It stops them at the time the new position is heard; call `silence()` to stop them at once.

### Focus moves to the next track when the track that has it is removed

Removing a track while one of its controls had the keyboard focus left the focus on `<body>`. It now goes to the same control of the next track, else of the previous one, else to the timeline ([Focus after a removal](./COMPONENTS.md#focus-after-a-removal)); an Undo that takes the track out does the same. One press of Enter on `<daw-remove-track-button>` is one click, however long the key is held.

**Find:** a page that moves the focus itself after a removal:

```bash
grep -rnE --exclude-dir=node_modules "removeTrack\(|daw-track-remove|\.focus\(" .
```

**Replace with:** nothing, or drop the page's own `focus()`. A page that calls `focus()` before the removal keeps its choice; one that calls it later, after the editor has drawn, still has the last word.

### Install `@waveform-playlist/engine` 16

`@dawcore/components` calls the engine's clip methods by clip id (`removeClip(clipId, options)`, `moveClip(clipId, delta)`, `trimClip`, `splitClip`, `getClipBounds`, `constrainTrimDelta`), which engine 15 does not have: its peer range is `>=16.0.0 <17.0.0-0`, and engine 15 is outside it. The editor also imports names that engine 15 does not have, so it does not load with engine 15. A page that calls these methods on `editor.arrangement` or `editor.engine` drops the track id too (the engine's upgrade entry is in the [React upgrade guide](https://naomiaro.github.io/waveform-playlist/docs/react/upgrading#the-clip-methods-take-a-clip-id-and-no-track-id)).

**Find:**

```bash
grep -n '"@waveform-playlist/engine"' package.json
```

**Replace with:** `npm install @waveform-playlist/engine@16`.

### `@waveform-playlist/worklets` is installed with the editor, and a take whose peaks fail is kept (#683)

`@waveform-playlist/worklets` is a dependency of `@dawcore/components` (it holds the peaks worker as well as the recording processor), no longer an optional peer. A page that installed it for recording needs to do nothing; it may remove it from its own dependencies.

A recorded take whose peaks cannot be made is kept on its track with no waveform and one console warning, as any clip whose peaks fail. `daw-recording-clip-add` follows it when the editor is in the page, and `daw-error` with `operation: 'recording-peaks'` is no longer sent.

**Find:**

```bash
grep -rn "recording-peaks" --exclude-dir=node_modules .
```

**Replace with:** a `daw-error` handler for `'recording-peaks'` can go; a take that was reported there is now on its track.

### A take cannot be paused, starts only at rest, and ends with playback

- **`pauseRecording()`, `resumeRecording()`, `togglePauseRecording()`, `isRecordingPaused` and the `daw-recording-pause` / `daw-recording-resume` events are removed.** End the take and record a second one: two takes are two clips and two undo steps.
- **Space, `pause()`, `stop()`, Escape and `stopRecording()` end and save the take and stop playback.** Before, Space and the Play/Pause button paused the take, and `editor.pause()`, `editor.stop()` and Escape stopped playback alone while the take recorded on. Escape goes before the annotation keys during a take: it ends the take, and a selected annotation stays selected. A play that reaches its end, and a page that pauses or stops `editor.engine` itself, end the take too. An overdub sends one `daw-stop` (the Stop button sent two), before `daw-recording-complete`.
- **`<daw-play-pause-button>` is unavailable during a take** and reads "Pause". A page that records needs a `<daw-stop-button>`, or a button of its own that calls `editor.stopRecording()`.
- **A playback that fails ends the take, which is saved:** the adapter or the audio context refuses the overdub, or the adapter throws on a stop. The playhead returns to where the take began, and `daw-error` (`operation: 'play'`) reports the error. Before, a refused overdub left the take recording alone. A take recorded without playback has none to fail.
- **`startRecording()` while the editor plays is refused,** with and without `overdub`: a warning and a `daw-recording-error`, and playback goes on. Before, the take started, and an overdub restarted playback at the cursor. `<daw-record-button>` is unavailable while the editor plays or a play waits for the audio context, and during a take (before, a press then did nothing); during a take it is drawn as recording and not dimmed. `play()` followed by `startRecording()` in one handler is refused too; the other order works.
- **The playhead cannot be moved during a take.** A click or a drag on the timeline, `seekTo()`, `setSelection()`, a play of an annotation, `0` and `play(time)` elsewhere do nothing, and a loop does not wrap; it stays switched on. Before, playback moved and the rest of the take landed at the wrong time.
- **After a take the playhead is where the take began.** Before, it went to the last resume.
- **Setting `editor.arrangement` during a take ends the take,** and saves it into the arrangement it was started on, which the editor then no longer plays. Before, the swap was refused with a warning. A page that must not lose sight of the take calls `await editor.stopRecording()` first.
- **Taking the editor off the page during a take, or moving it in the page, ends the take and saves it** into `editor.arrangement`, about 20 ms later: the editor waits for the audio that is still on its way, as `stopRecording()` does (at most about a second, when the audio context was closed). `daw-recording-complete` fires on the editor element. An element out of the page does not bubble to the document, so listen on the element, or subscribe to the arrangement; `daw-recording-clip-add` is not sent then. A new take, on any track, is refused until this one is saved. Before, the audio was discarded with a `daw-recording-error`. A take that is still starting is cancelled.
- **`stopRecording()` resolves once the take's clip is on its track.** Before, it resolved as the capture ended.
- **A stop while a take is starting cancels it at once:** `daw-recording-error` fires and `stopRecording()` resolves without waiting for the microphone's audio context, and the next `startRecording()` may follow.
- **`engine.setTrackRecording()` and `arrangement.setTrackRecording()` are removed.** Code that captures audio itself adds a take: `const remove = editor.arrangement.addTake(take)` (engine's `RecordingTake`), which mutes the track and lets the editor's controls reach the take. It throws while the editor plays.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "setTrackRecording|(start|stop|pause|resume|togglePause)Recording|isRecordingPaused|daw-recording-(start|pause|resume)" .
# In a page that records, also what it calls during a take
grep -rnE --exclude-dir=node_modules "\.(pause|stop|togglePlayPause|seekTo|setSelection)\b|\.arrangement *= *" .
```

**Replace with:**

```js
// Before: a pause in the middle of a take, and a start under running playback
editor.togglePauseRecording();
// …
editor.play();
await editor.startRecording(stream, { overdub: true });

// After: two takes, and playback that starts with the take
await editor.stopRecording();
editor.seekTo(whereTheNextTakeStarts);
await editor.startRecording(stream, { overdub: true });
```

A page that records under running playback pauses first (`editor.pause()`): the take then begins where the playhead rests. A page that seeks during a take stops the take first.

### A press that began while a button was unavailable does nothing

It holds for the transport buttons, the track buttons, and the remove and move buttons, for a mouse, a finger, Space and Enter.

- **The press does nothing, also when the button is available before the release.** Before, such a press acted at its release when the button had become available meanwhile.
- **Its click stops at the element,** before a listener the page added to it, one of the capture phase included. Before, the click stopped at the inner button: a bubbling listener on the element did not hear it either, but one of the capture phase did, on `<daw-record-button>` too. A script's `button.click()`, or a screen reader's click, counts as it comes: it does nothing on an unavailable button.
- **The `keydown` of Space and Enter on an unavailable button has its default prevented** (`event.defaultPrevented`), and so have the repeats of a key held from before the button could act. Before, only a shortcut that took the key prevented it. The event still bubbles, and `<daw-keyboard-shortcuts>` still acts on it.

**Find:** key listeners that leave a prevented event alone, and tests that hold a key or a pointer on one of these buttons:

```bash
grep -rnE --exclude-dir=node_modules "defaultPrevented" src
```

**Replace with:** in a listener of the page that acts on Space or Enter also over an unavailable button, a test of the button beside `defaultPrevented` (a page with `<daw-keyboard-shortcuts>` leaves the keys that element takes to it):

```js
// Before
window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.key !== ' ') return;
  togglePlayback();
});
// After
window.addEventListener('keydown', (event) => {
  if (event.key !== ' ' || event.repeat) return;
  const control = event.composedPath()[0];
  const isUnavailable = control.getAttribute?.('aria-disabled') === 'true';
  if (event.defaultPrevented && !isUnavailable) return;
  togglePlayback();
});
```

### The track of a take cannot be removed, and a lost take carries its audio

Before, removing the track of a running take left the take recording. At its end `daw-recording-complete` fired as always, and the audio was on no track. Now the track stays from the take's start until its clip is in:

- **`editor.removeTrack()`, `arrangement.removeTrack()`, an `arrangement.setTracks()` without the track, and an `arrangement.updateTrack()` that gives it another id throw,** and change nothing. `<daw-remove-track-button>` is unavailable (`aria-disabled`, `:state(unavailable)`).
- **A `<daw-track>` the page takes out during the take leaves its track,** with its clips and without the element, and the take is saved on it. A warning and `daw-error` (`operation: 'remove-track'`) say so. Before, the track went. The same element put back is the track's element again; a copy of it is another track. A moved element does nothing, as before.
- **An Undo, a Redo and an `abortTransaction()` can still take the track away.** The take goes on, and is saved when the track is back at its end. When it is not, `daw-recording-error` fires **in place of** `daw-recording-complete`, with the audio in `audioBuffer`, `start`, `duration` and `offset`. An arrangement that refuses the finished take sends the same fields, after `daw-recording-complete`.
- **The message of such an error** is `The recording on "Vocals" could not be saved: the track is gone.`, or `… the track does not take it.` with the arrangement's error as `cause`. It was `Recording completed but the take could not be saved on track "<id>": …`.

`arrangement.takeTrackIds` lists the tracks that stay. A `daw-recording-complete` listener that prevents the default, to keep the audio itself, removes the track in a microtask after the event (`queueMicrotask(() => editor.removeTrack(trackId))`): during the event the track is still the take's. `stopRecording()` also waits for a take that was stopped before and is still being saved. A take is saved once its peaks are made, with no time limit.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "removeTrack|setTracks|updateTrack|\.remove\(\)|daw-recording-error|DawRecordingErrorDetail|Recording completed but" .
```

**Replace with:**

```js
// A page that removes the track of a take ends the take first
await editor.stopRecording();
editor.removeTrack(trackId);

// Keep the audio of a take that is on no track
editor.addEventListener('daw-recording-error', (e) => {
  const { error, audioBuffer, start, duration, offset } = e.detail;
  showMessage(error.message);
  if (audioBuffer) offerDownload(audioBuffer, { start, duration, offset });
});
```

### `startRecording()` has no `start` option: move the playhead first

`RecordingOptions.start` is removed: a take is always placed at the playhead, as in the React editor. With `start: 8` and the playhead at 2 s, the playback of an overdub began at 2 s while the take was saved at 8 s. In TypeScript the option no longer compiles; a page in plain JavaScript that still passes it records at the playhead, with no warning.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules -A 8 "startRecording\(" . | grep -E "\bstart\b"
```

**Replace with:**

```js
// Before
await editor.startRecording(stream, { start: 8 });

// After
editor.seekTo(8);
await editor.startRecording(stream);
```

`seekTo()` does nothing during a take: call it before the start.

### A recording with no track selected sends `daw-recording-error`, with `trackId: null`

`startRecording()` with no track selected and no `trackId` option wrote a console warning only. It now also sends `daw-recording-error`, at rest and during playback, as the React hook sets `error`; the message is `Cannot start recording: no track selected. Select or create a track first.` The event names no track then, so `DawRecordingErrorDetail.trackId` is `string | null`: TypeScript code that uses it as a string stops compiling.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "daw-recording-error|DawRecordingErrorDetail" .
```

**Replace with:**

```ts
// Before
editor.addEventListener('daw-recording-error', (e) => {
  markFailed(e.detail.trackId, e.detail.error);
});

// After
editor.addEventListener('daw-recording-error', (e) => {
  const { trackId, error } = e.detail;
  if (trackId === null) showMessage(String(error));
  else markFailed(trackId, error);
});
```

### `latencyOffset` of `startRecording()` is removed: give the adapter the latency you measured

`latencyOffset` replaced everything a take skips at its start. The device's latency is now a value of the adapter, `roundTripLatency` (seconds, output and input together), and the adapter's look-ahead (0.1 s on the Tone.js adapter, none on `NativePlayoutAdapter`) is added to it. A second value, `outputLatency`, is the output alone, and the playhead waits for it ([Recording latency](#recording-latency)).

**Find:**

```bash
grep -rnw --exclude-dir=node_modules latencyOffset .
```

**Replace with:**

```js
// Before
await editor.startRecording(stream, { overdub: true, latencyOffset: 0.023 });

// After: once, before the take; set it again when the device changes
adapter.roundTripLatency = 0.023;
await editor.startRecording(stream, { overdub: true });
```

- Given as an option when the adapter is made, it needs `@dawcore/transport` 0.0.18 or `@waveform-playlist/playout` 15, or later: an earlier adapter ignores the option.
- On the Tone.js adapter, subtract 0.1 from a value that had its look-ahead counted in: a `latencyOffset` of 0.15 is a `roundTripLatency` of 0.05.
- `latencyOffset: 0` (compensation off) is `roundTripLatency = 0` on a `NativePlayoutAdapter`. On the Tone.js adapter a take still skips the look-ahead. The skipped start stays in the clip's audio, before its `offset`, and in the `audioBuffer` of `daw-recording-complete`.
- A take without playback skips nothing. A `latencyOffset` was cut from it too.

### A take skips the adapter's look-ahead too, and nothing without playback

A take skips at its start what the playback that runs with it is heard late: the round trip you gave the adapter, else its output latency, plus the adapter's `lookAhead`, as in the React editor.

- With the Tone.js adapter, whose look-ahead is 0.1 s, a performance recorded with playback landed 0.1 s too late. It lands 0.1 s earlier now, and earlier still by the output latency (the next entry). With a `NativePlayoutAdapter`, which has no look-ahead, it lands where it did.
- A take recorded without playback is kept whole. The context's `outputLatency` was cut from its start.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "startRecording\(|daw-recording-clip-add" .
```

**Replace with:** nothing, unless you made up for the 0.1 s yourself, by moving the clip: remove that.

### A take starts where the playback did, also after a count-in, and keeps what it skips

- **A count-in is no longer in the visible part of a take.** The clip landed late by the whole count-in: its first beat is now where the take began. The few milliseconds the capture is ahead without a count-in are skipped too, in the preview and in the clip.
- **What a take skips stays in the clip's audio, before its `offset`.** Before, it was cut off, and the clip had `offset` 0. The left edge of the clip can be dragged out over it; move a clip that starts at 0 to the right first. `clip.offset` and `sourceDuration` of a recorded clip are larger by it.
- **The count-in mode `'recording-only'`, the default, works by itself:** with `setCountIn(true)` the native transport counts in for a take recorded with playback, and for no other play. Before, it never did unless the page called `setRecording(true)`.
- During a count-in the preview is empty. A take stopped before the bar sends `daw-recording-error` and saves nothing.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "setCountIn|setRecording\(|daw-recording-(clip-add|complete)" .
```

**Replace with:** remove your own `setRecording()` calls around a take, and code that moves a recorded clip back. A page that cancels `daw-recording-complete` and makes its own clip of the `audioBuffer` gives it the event's `offset`: a count-in is in it. A page that turned the count-in on and wants none for a take calls `setCountIn(false)`.

### On the Tone.js adapter, the playhead and the takes allow for the latency of the audio output

Tone.js's default audio context does not report how late the output is heard, so the playhead ran ahead of the sound by that much. The adapter reads the browser's value from `@waveform-playlist/playout` 15 on, as `NativePlayoutAdapter` always could.

**Find:** corrections of your own, which are counted twice now:

```bash
grep -rn --exclude-dir=node_modules outputLatency .
```

**Replace with:** nothing: remove them. `editor.engine.outputLatency` is the value in use; `editor.audioContext.outputLatency` is still `undefined` with Tone.js.

### The editor's scroll area is a region named `Timeline` and a Tab stop while it has something to scroll

The scroll area in `<daw-editor>`'s shadow root (`.scroll-area`) is now `role="region"`, named by the new `timeline-label` attribute (`timelineLabel` property; `Timeline` when it is empty, blank or not set). It has `tabindex="0"` while its content is wider or taller than it (the timeline always runs past the visible width, so in practice always), and `tabindex="-1"` while everything fits. Tab reaches it in every browser; the arrow keys scroll it, checked in Chromium and Firefox. In Chromium (on an editor whose timeline holds focusable content, such as annotation boxes) and in WebKit (in our runs) it is one more Tab stop, before that content; Firefox already stopped on an overflowing area. A focused area has a ring in `--daw-controls-text`. A `timelineLabel` set from JavaScript to a value that is not a string is replaced by `Timeline`, with a warning in development.

A region is a landmark: a page with two editors gives each its own `timeline-label`, or a screen reader's list of landmarks shows two `Timeline` regions (axe's `landmark-unique`).

**Find:** a page with more than one editor, and tests that count Tab stops or read the tree of landmarks:

```bash
grep -rnE "<daw-editor|getByRole\(['\"]region|keyboard\.press\(['\"](Shift\+)?Tab|\.tab\(\)" --include='*.html' --include='*.ts' --include='*.tsx' --include='*.js' --exclude-dir=node_modules .
```

**Replace with:** `<daw-editor timeline-label="Takes">` on each editor of such a page, and, in tests that run in Chromium (on an editor whose timeline holds focusable content) or in WebKit, one more Tab stop in the counts.

### The editor announces what happened to a screen reader; remove live regions of your own for it

`<daw-editor>` now says what happened that is not where the focus is: an edit that is an undo step, an undo and a redo, audio that has loaded or could not be loaded, Pause, Stop, the end of a play that had an end, a finished or failed `exportAudio()`, a recorded take and a recording that failed. A live region your page fills from the editor's events for one of these is read besides it.

**Find:**

```bash
grep -rnE "aria-live|role" --include='*.html' --include='*.js' --include='*.mjs' --include='*.jsx' --include='*.ts' --include='*.tsx' --exclude-dir=node_modules . | grep -E "aria-live|alert|status"
```

**Replace with:** the text without the live region, where the editor announces the same. For another language, other words or silence set `editor.announcementText`; for a message of your own call `editor.announce()`:

```js
editor.announcementText = {
  paused: ({ position }) => `Pause bei ${position.toFixed(1)} Sekunden`,
  exportFinished: () => '',
};
editor.announce('Mix saved');
```

Every message, and what is left silent: [Screen Reader Announcements](https://naomiaro.github.io/waveform-playlist/docs/react/guides/screen-readers).

### `<daw-player>`: Stop and the end go back to where the play began

`<daw-player>` now plays by the rules of `<daw-editor>` and of React's `MediaElementProvider`:

- **Stop, and the end of the audio, put the cursor back where the play began,** or where a seek since moved it. Before, `stop()` went to 0, and the end left the cursor at the end of the audio.
- **`stop()` while nothing plays or is paused does nothing:** no `daw-stop`, and the cursor stays. Before, it sent `daw-stop` and went to 0.
- **The end of the audio sends `daw-ended` alone.** Before, a `daw-pause` came first.
- **`daw-play` and `daw-pause` come during the call of `play()` and `pause()`,** where they followed a moment later, and one `daw-timeupdate` with the time the player rests at comes before `daw-pause`, `daw-stop` and `daw-ended`. So a `play()` and a `stop()` in one task send `daw-play`, `daw-stop`, and `isPaused` is `false` after them (it was `true`).
- **A play the browser refuses sends `daw-play`, `daw-stop`, then `daw-error`** (`operation: 'play'`), and rests where it was to start. Before, nothing was sent, and a refused resume left the player paused. A play of a `src` that failed to load, an emptied one included, sends `daw-error` alone.
- **A `src` that fails while it plays ends the play:** `daw-stop`, then `daw-error` (`operation: 'load'`), with the cursor where it was. Before, `isPlaying` stayed `true`.
- **`play()` in the same task as a new `src` plays that `src`,** as on `<audio>`. Before, it played the old audio, which the new `src` then stopped, or, with none, only warned.
- **`play()` during playback is a new play from there:** it sends another `daw-play`, and a Stop returns to that place. Before, it sent nothing, and the audio played on.
- **A pause or a play made on the audio element** (a media key, or `player.audioElement.pause()`) is the player's: `daw-pause` or `daw-play`, with `isPlaying` and `isPaused` right. Before, such a pause sent `daw-pause` and left `isPlaying` `true`.
- **A `load()` or a new `src` the page gives the audio element itself** while playing or paused ends the play, as a new `src` of the player does: one `daw-stop`, no `daw-pause`, `isPlaying` and `isPaused` `false`, the cursor at 0, and a screen reader is not told. Before, no event came and `isPlaying` stayed `true`. A `currentTime` set on the element at rest moves the playhead and sends a `daw-timeupdate`, and `playbackRate` reads the speed the element plays at (a `load()` puts it back to 1).
- **`seekTo()` before the audio has loaded is kept,** where it went to 0; before the player is in the page too, for its first `src`. One with a time that is no number is ignored with a console warning. Before, it threw a `TypeError`.

**Find:** `stop()` called or handed over, `isPaused`, and listeners of the player's events:

```bash
grep -rnE --exclude-dir=node_modules "\.stop([^[:alnum:]]|$)|isPaused|daw-(play|pause|stop|ended|error)([^-[:alnum:]]|$)" .
```

**Replace with:** to go to the start, call `seekTo(0)` after `stop()`. After the end of audio that was played from a later point, a "play again" button does the same before `play()`. A `daw-pause` listener that also ran at the end moves that work to `daw-ended`.

```js
player.stop();
player.seekTo(0);
```

### `<daw-player>` announces its audio, Pause, Stop and the end to a screen reader

`<daw-player>` now says through live regions of its own that its audio loaded or could not be loaded, and of Pause, Stop and the end of playback. A live region your page fills from the player's events for one of these is read besides it.

**Find:** the live regions, and of them those in a page with a `<daw-player>`:

```bash
grep -rnE --exclude-dir=node_modules "aria-?[lL]ive|role.{1,6}(alert|status)" .
```

**Replace with:** the text without the live region. Give the player a `name` (`<daw-player name="Episode 12">` says `Episode 12 loaded`; without one it says `Untitled loaded`). `announcementText` changes, translates or silences (`''`) any message, and `announce()` says one of your own:

```js
player.announcementText = { stopped: () => '' };
player.announce('Bookmark saved');
```

### `startRecording()` without a stream sends `daw-recording-error`

With no stream passed and no `editor.recordingStream`, `editor.startRecording()` used to warn in the console and return. Now it also sends `daw-recording-error` with the error "No microphone stream available", as the other starts that are refused do, and says it to a screen reader. With no track selected either, the error is about the track.

The error of a take that is shorter than the latency it skips now says "Recording was too short to save. Try recording for longer." (before, "Recording too short to save"), the words of the React editor.

**Find:** `grep -rnE "daw-recording-error|too short to save" --include='*.html' --include='*.js' --include='*.mjs' --include='*.jsx' --include='*.ts' --include='*.tsx' --exclude-dir=node_modules .`

**Replace with:** nothing, unless the listener shows a message of its own for a missing stream: then one of the two goes.

### `startRecording()` with a microphone that has ended is refused

A stream whose track has ended (the device was unplugged, its permission was revoked, or the page stopped the track) used to start a take that recorded silence until Stop. `editor.startRecording()` now refuses it, as the React editor does: nothing is recorded, and `daw-recording-error` says "The microphone stream has ended (the device was disconnected or its permission revoked)." When the track ends while the start still waits for the audio context or the recording worklet, the error is "The microphone changed or was disconnected while recording was starting. Start recording again."

**Find:** `grep -rnE "startRecording|recordingStream" --include='*.html' --include='*.js' --include='*.mjs' --include='*.jsx' --include='*.ts' --include='*.tsx' --exclude-dir=node_modules .`

**Replace with:** nothing where the page gives the editor a new stream after the old one ended. A page that keeps one stream opens the microphone again (`getUserMedia()`) and sets `editor.recordingStream` before the next take.

### The editor is a group named `Audio editor`, and Record is a pressed toggle during a take

- `<daw-editor>` has `role="group"` and the name `Audio editor`, around its track controls and the timeline's region. They are default semantics (`ElementInternals`): no attribute appears on the element, and a `role`, `aria-label` or `aria-labelledby` of the page wins.
- `<daw-record-button>`'s inner button has `aria-pressed`, `true` during a take, and its name stays the slotted text. A take is drawn as a solid fill in the new `--daw-controls-record-color` (default: `--daw-controls-mute-color`) with the word in `--daw-controls-pressed-text`, in forced colours as a pressed Mute; it was a 15 % tint with the word and the border recoloured, and in forced colours nothing told it. The inner button's `data-recording`, which held the same state, is gone.
- The canvases of `<daw-waveform>`, `<daw-piano-roll>` and `<daw-spectrogram>` are hidden from assistive technology, which announced each as an unnamed canvas.

**Find:** a page with more than one editor, CSS for Record during a take, tests that look for it by role, and code that reads `data-recording`:

```bash
grep -rnE "<daw-editor|daw-record-button|data-recording|--daw-controls-mute-color|ByRole\(['\"]group" --exclude-dir=node_modules .
```

**Replace with:** `<daw-editor aria-label="Podcast">`, a name of its own for each editor of such a page. A page that sets `--daw-controls-mute-color` and wants Record in another colour sets `--daw-controls-record-color`. Read `aria-pressed` where you read `data-recording`.

### In forced colours your own colours no longer hide the state of a control

In forced colours (a high-contrast theme, `forced-colors: active`) some controls now draw their state in system colours: a pressed Mute or Solo and Record during a take are a `Highlight` fill, an unavailable button has `GrayText` text, and the sliders draw themselves. In 0.0.40 only the sliders did, and a `::part()` rule of the page's won over their colours. The library's forced colours for these states are now `!important`, the focus ring included, and a rule outside a shadow root does not win over such a one inside it, `!important` or not. What tells no state stays the page's: a border on a slider, a `background-image` on a button that is not pressed, content slotted into an unavailable button. Outside forced colours nothing changes: the page's rule wins as before.

**Find:** CSS that colours the controls through their parts:

```bash
grep -rnE "forced-colors|::part\((button|control|track-controls-[a-z-]+-control)\)" --exclude-dir=node_modules .
```

**Replace with:** nothing. A rule of the page's own for these parts inside `@media (forced-colors: active)` has no effect on those colours: remove it.

### An annotation's edge handles are 24 px wide, and a click on one selects the annotation

The pointer target at each end of an annotation's box is 24 px wide (WCAG 2.5.8) and as high as the box; it was 6 px and 2 px lower. In a box under 72 px wide the handles shrink so that 24 px stay between them, to 8 px at 40 px; under 40 px the part between them shrinks too, and under 16 px each handle is half the box. They draw nothing, as before. Since they lie over more of the box, a click on one that drags nothing selects and plays the annotation, as a click on the rest of the box does; it did nothing. The box is as wide as its annotation: its border made it 2 px wider, over the start of the next one.

**Find:** a page that measures the boxes or the handles, or that relies on a click on an edge doing nothing:

```bash
grep -rnE "annotation-(boundary|box)" --include='*.html' --include='*.ts' --include='*.tsx' --include='*.js' --exclude-dir=node_modules .
```

**Replace with:** nothing. In a test, press a handle inside its box's end, not by its old 6 px.

### Clips are a list with a selected clip, and a press on a clip's header focuses the clip

With `interactive-clips`, the clips of the editor are one list for the keyboard and for a screen reader: `role="listbox"` named `Clips` (`clip-label`), a `group` for each track and an `option` for each clip, named after the clip and its times. It is one Tab stop; the arrow keys go from clip to clip, `Shift` with an arrow moves the clip, `[` `]` `{` `}` trim it and Delete removes it ([the keys](./COMPONENTS.md#move-and-trim-clips-without-a-drag)). What a page can observe:

- **A click on a clip selects the clip**, with its track: `daw-track-select` when the track was another, then the new `daw-clip-select` with `{ trackId, clipId }`. The selected clip has a line around it (`--daw-selected-clip-indicator-color`; `transparent` for none). A click beside the clips selects no clip. `editor.selectedClipId` reads it and sets it.
- **A press on a clip header or a trim handle focuses the clip.** Before, the focus stayed where it was.
- **`daw-clip-move` and `daw-clip-trim` are sent for a key and a button of `<daw-clip-controls>` too**, once for a held key, at its release. What ends the key without a release (a zoom, a tempo change that moves the clip or changes its width, another change that moves, trims or removes it, `interactive-clips` switched off, the editor removed or hidden) puts the clip back, as Escape does, and sends nothing.
- **A MIDI clip can be trimmed**, as in the React editor. Before, its trim handles did nothing. Its notes are kept; those outside the clip are not drawn and do not play. Its right edge can go on past the last note.
- **The text in a clip header starts 10 px from the clip's edge** (it was 6 px), past the line and the focus ring.

A page with `interactive-clips` gives its users the panel too: a drag needs another way that is not a drag (WCAG 2.5.7), and a page without a keyboard has no other.

**Find:** tests that count Tab stops or read the tree of the editor, code that listens to a clip move or trim, and listeners for the keys above:

```bash
grep -rnE --exclude-dir=node_modules "interactive-clips|interactiveClips|daw-clip-move|daw-clip-trim|\.clip-(header|boundary)|\.tab\(|\.keyboard\(|keyboard\.press\(|[kK]ey[dD]own" .
```

**Replace with:** `<daw-clip-controls for="editor-id"></daw-clip-controls>` beside each editor with `interactive-clips`, and one more Tab stop in a test. A key of your own that is one of the clip keys still goes first when the editor's `<daw-keyboard-shortcuts>` has it. Else a key the clip uses does not reach a listener on your page. A listener in the capture phase gets it first, before `defaultPrevented` is set: let it leave alone a key whose target is a clip (`event.composedPath()[0].matches?.('[role="option"]')`).

### A press on the timeline shows the cursor at once, and a drag selects its track

A press and the start of a drag do the same in `<daw-editor>` and in the React editor.

- **A press of a mouse or a pen while nothing plays** moves the drawn cursor there and takes the old range away at once (`editor.currentTime` and `editor.selection` read so). Before, both changed at the release. `daw-track-select`, `daw-seek` and `daw-selection` still come with the release; `daw-timeupdate` comes with the press, as the cursor moves then, and once more when the press is cancelled, which puts the cursor and the range back. A finger's press shows nothing before its release, since it may be the start of a scroll.
- **The release of a selection drag selects the track whose row was pressed**, as a click does: `daw-track-select`, then `daw-selection`. Before, a drag selected no track. A click selects the row that was pressed, not the one under the release.
- **A press on a clip's header or trim handle selects the clip and its track**, with one `daw-track-select`, unless the track is selected already. A finger with `touch-optimized` selects them once it has held, or at the release of a tap. Before, neither a press nor the drag selected the track.
- **An annotation's edge starts to move past 3 px**, as a clip does. Before, at 3 px.
- **A track's grip starts to move its track past 3 px** too, and selects it then. Before, both came with the first pixel.
- **A pointer near the end of the timeline does not snap past it**: a click or a drag there is held to the end of the timeline drawn.
- **With a second mouse button** the left one still decides: a right press during a drag no longer cancels it, and the left release under a held right button ends the drag there. Before, that release did nothing and the next move cancelled the drag.
- **A pointer dragged out and back to where it was pressed changes nothing**: a clip, a trim handle or an annotation's edge off the snap grid is where it was, and so is a linked neighbour. Before, it went to the grid.
- **A second finger** while the first presses the timeline cancels the press: nothing is sought.
- **A finger moves a clip by its header and drags an annotation's edge**: both have `touch-action: none`. Before, the browser scrolled the page and cancelled the drag. On a page that must scroll from there, set `touch-optimized`: a finger then holds 250 ms, and the item moves once the finger has moved more than 3 px from there.

**Find:** code that acts on `daw-track-select` or on the selected track, and that reads the selection during a press:

```bash
grep -rnE --exclude-dir=node_modules "daw-track-select|daw-timeupdate|selectedTrackId|pointerdown" .
```

**Replace with:** nothing, unless a page relied on a drag leaving the selected track alone: Split and a take act on the selected track, which is now the one last dragged on. A `daw-timeupdate` listener that takes the event as a sign of playback checks `editor.isPlaying`.

### A cancelled edge drag leaves a neighbour where the page moved it

With `link-endpoints`, an edge drag that is cancelled (Escape, or a page change that cancels it) puts back the edges it moved. An edge of a neighbour that the page set during the drag now stays as the page set it, also when the drag had carried that neighbour. The same holds when the pointer comes back to where it was pressed. Before, the neighbour went back to its place at the start of the drag, over the page's change. The dragged annotation goes back to its start as before; when the page set its times, see the next entry. The React editor does the same.

**Find:** a page that sets the times of annotations while the user may drag one (a live feed, a script):

```bash
grep -rnE "link-endpoints|linkEndpoints" src
```

**Replace with:** nothing to change. A page that set the neighbour again after a cancel no longer needs to.

### An edge drag goes on when the page renames, removes or moves away another annotation

When the page changes the `id` of an annotation, removes it or moves it into another track, an edge drag of another annotation of the track goes on, also when it carries the one that changed (`link-endpoints`). It follows a new id. An annotation that left is out of it: it holds no edge back any more, a cancel does not bring it back, and in another track it has the times from before the drag. Before, any of the three cancelled the drag. The same changes to the dragged annotation itself still cancel it. The React editor follows a new id the same way.

**Find:** a page that relies on such a change to stop a drag:

```bash
grep -rnE --exclude-dir=node_modules "daw-annotation" .
```

**Replace with:** nothing to change.

### An edge drag ends when the page changes the times of the dragged annotation

When the page sets `start`, `end`, `startBeat` or `endBeat` of the annotation whose edge is being dragged (the property or the attribute), or a boundary key moves one of its edges, the drag ends there. The page's times stay, and the other edges the drag had moved go back (a neighbour under `link-endpoints`; one whose old place the page's times now cover stays where the drag had it). Before, the drag went on: the next move wrote over the page's edge, and a cancel put back the times from the start of the drag. A page's change to another annotation, or to a text, does not end a drag. The React editor does the same.

A page that writes the times of `daw-annotation-update` back into the elements ends the drag too when it does so late, after the next move: the time of the move before is a new time. Linked edges can then be left apart, the dragged one at the page's time and its neighbour at its old place, or where the drag had it when that place is covered.

**Find:** a page that sets the times of annotations while the user may drag one, for example in answer to `daw-annotation-update`, which also fires during a drag:

```bash
grep -rnE --exclude-dir=node_modules "daw-annotation" .
```

**Replace with:** nothing to change when the page's times should win. A page that adjusts what a drag does (rounds each time, say) does it after the release, or uses `snap-to`.

### A boundary key moves a beat-based edge by exactly its time

`[`, `]`, `{` and `}` move an edge by 10 ms, and so do `moveStartBoundary` and `moveEndBoundary` by the milliseconds they are given. A beat-based edge moves by that time. In 0.0.40 the edge of a tick-based annotation went to the nearest tick: where the time was less than half a tick (at 24 ticks to a beat and 120 bpm a tick is about 21 ms), the key did nothing. An edge that is dragged lands where the pointer puts it, or on the line it snaps to, and not on a tick either.

**Find:** a page that calls the methods with a larger step to get past the rounding:

```bash
grep -rnE --exclude-dir=node_modules "moveStartBoundary|moveEndBoundary" .
```

**Replace with:** nothing to change. Such a page can use its own step again.

### A new `start` of a loaded clip moves its place in the music too

`editor.updateClip(id, { start })` and a `start` set on a live clip element (the property or the attribute) now move the clip's beat with its start, as `editor.arrangement.moveClip()` does. Before, a loaded clip kept its old place in the music: `NativePlayoutAdapter` played it at its old place, `scale-mode="beats"` drew it there, and the next `bpm` change put its `start` back there.

**Find:** code that moved a clip another way because of it (a `moveClip()` after the set, a set repeated after a tempo change):

```bash
grep -rnE --exclude-dir=node_modules "\.updateClip\(|\.moveClip\(|\.bpm\s*=([^=]|$)" .
```

**Replace with:** the one set:

```js
editor.updateClip(clipId, { start: 2 });
```

### A playout adapter that throws after the arrangement made a change is reported with `daw-error`

When the adapter's `addTrack` or `updateTrack` threw as a track entered the arrangement, the arrangement had already made the change, but the editor reported the entry as failed: it warned `Failed to add track` and sent `daw-track-error`; for a track whose audio loaded after it entered, the track's `daw-clip-ready` and `daw-track-ready` followed, and for one whose audio was loaded already, nothing more; `editor.addTrack()` rejected; `loadFiles()` listed the file in `failed` and left its track in; `loadMidi()` rejected after taking out the call's other tracks, and left in the one the adapter threw on. A clip element the page had moved into the entering track stayed on its old track, or, when `updateTrack` threw, ended on neither track. A clip element the page moved between tracks that had entered logged the adapter's error and sent nothing. A split by `editor.splitAtPlayhead()` (or the S shortcut of `<daw-keyboard-shortcuts splitting>`) was made, but the editor warned `splitAtPlayhead failed`, sent no `daw-clip-split` and returned `false`. A clip move or trim the user dropped was made, but its `daw-clip-move` or `daw-clip-trim` was not sent and the error left the pointer listener. `editor.updateTrack()` (and a `<daw-track>` mix property set, and the track controls) threw at the first field the adapter threw on, so the fields after it were not applied. `editor.addClip()` of a clip whose audio was loaded already sent `daw-clip-error` and rejected, while the clip stayed in the arrangement. `editor.updateClip()` and a clip element property set sent `daw-clip-error` for a change that stood. `editor.removeTrack()`, `editor.removeClip()` and the page removing a `<daw-track>` or a clip element made the removal, but the adapter's error was thrown, with nothing sent (no `daw-track-removed`): for a track or clip with an element, from the editor's observer of its children, uncaught; for one with no element, from the `removeTrack()` or `removeClip()` call. `editor.undo()` and `editor.redo()` threw with nothing sent; the Undo and Redo keys of `<daw-keyboard-shortcuts undo>` did the Undo or Redo and sent `daw-error` with `operation: 'keyboard-shortcut'`. A take the adapter threw on was saved, but the editor sent `daw-recording-error` and dropped its peaks; an adapter that threw on a take's mute ended the take with `daw-recording-error` as it started, and lost the take, with `daw-recording-error`, as it stopped.

Now every such failure sends `daw-error` with `operation: 'adapter'` (and logs it), and none sends `daw-track-error`, `daw-clip-error` or `daw-recording-error`: the track entered or left, the clip moved, was split, trimmed, changed, added or removed, the mix changed, the Undo or Redo ran, the take was saved and its track muted and unmuted. A split sends `daw-error`, then `daw-clip-split`, playback goes on if it was playing, and `splitAtPlayhead()` returns `true`; a split the arrangement refuses still warns, sends nothing and returns `false`. A dropped move or trim sends `daw-error`, then `daw-clip-move` or `daw-clip-trim`. A track's removal sends `daw-error`, then `daw-track-removed` (not when a listener of that `daw-error` brought the track back with an Undo, or swapped out the arrangement the track was taken from). Every editor method that is not a load returns normally after `daw-error` (`updateTrack()` applies every field given first, then sends one for each field the adapter threw on), as `splitAtPlayhead()` does, so a keyboard Undo sends one `daw-error` (`operation: 'adapter'`). A take goes on past its mute and is saved, with `daw-recording-clip-add`. A change the arrangement refuses is still thrown, or sent as `daw-clip-error` for a clip, with no `daw-error`. There is one `daw-error` for each change the adapter threw on, in the order it threw, and an editor method sends its own before it returns (called from inside a listener of the arrangement, its change reaches the adapter later, and so does the report). The adapter throwing when audio arrives after a load, on a call your page makes on the arrangement itself (which still throws), or on a change made from inside a listener sends `daw-error` too, in a microtask (it was only logged, only thrown, or, after an earlier failure of the same delivery, lost). A tempo change (`editor.bpm = x`) stands and sends `daw-error` when the adapter throws on a track it is sent again (one it throws on in `setMusicalTime()` is ignored, with a warning); the editor went back to its old tempo, with a warning, while the engine and the clips were at the new one. Of two editors on one arrangement, only the one whose adapter threw sends `daw-error`, and its loads alone reject. `editor.addClip()` rejects with the adapter's error and the clip stays, as `editor.addTrack()` does; the clip is announced with `daw-clip-ready`, as any clip whose audio is loaded, before `daw-error`. In the same way a track `editor.addTrack()` adds with its audio loaded already is announced with `daw-track-ready` (and its clips with `daw-clip-ready`) before `daw-error`, and the call still rejects. The editor draws the change that stands: its track rows, the clips, the timeline's length and the waveforms follow the arrangement, as the React editor's do. Before, a change the adapter threw on was not drawn until the engine's next `statechange` (any change that worked, a track selection included): a moved clip stayed where it was, an added track had no row and a removed track kept its row, a clip moved past the end left the timeline at its old length, and a track added with its audio drew no waveform. `editor.addTrack()` still rejects with the adapter's error and the track stays; `loadFiles()` lists the file in `failed` and takes its track out, as for a file that cannot be loaded; `loadMidi()` takes out every track of the call and rejects with the adapter's error. The moved clip arrives on the new track.

The adapter may not hold a track it threw on. To start again, remove the editor from the document (which disposes the engine and its adapter), insert it again and set a fresh `editor.adapter`: the new engine is sent every track.

**Find:** a page that read `daw-track-error`, `daw-clip-error` or `daw-recording-error`, or a `loadFiles()`, `loadMidi()` or `addClip()` failure, as a failure of the adapter, or that caught an error of an editor method or of a `<daw-track>` property set (`.volume =`, `.muted =`, `.name =` and the others):

```bash
grep -rnE "daw-(track|clip|recording)-error|daw-error|load(Files|Midi)\s*\(|\.(addClip|updateTrack|updateClip|removeTrack|removeClip|undo|redo)\s*\(|\.(volume|pan|panLaw|muted|soloed|name)\s*=[^=]" src
```

**Replace with:** listen for `daw-error` with `operation: 'adapter'`; an editor method or a property set no longer throws the adapter's error. `daw-track-error` and `daw-clip-error` are sent for audio that failed or a change that was refused, as before.

### The track controls are 24 px targets, and a row under 98 px hides the pan slider

Each control of a track is now a pointer target of at least 24 × 24 CSS px (WCAG 2.5.8; core's `MIN_TARGET_SIZE`), in the strip and wherever a page puts the element:

| Element                                   | Before           | Now                          |
| ----------------------------------------- | ---------------- | ---------------------------- |
| `<daw-mute-button>`, `<daw-solo-button>`  | 18 px high       | 24 px high                   |
| `<daw-move-track-button>`                 | 28 × 18 px       | 28 × 24 px                   |
| `<daw-remove-track-button>`               | 12 × 14 px       | 24 × 24 px                   |
| `<daw-track-grip>`                        | 12 × 12 px       | 24 × 24 px                   |
| `<daw-volume-slider>`, `<daw-pan-slider>` | range 20 px high | element and range 24 px high |

The drawn glyphs, the slider's line and its thumb keep their size. `<daw-track-controls>` draws four rows of 24 px (name, buttons, volume, pan) with no padding above or below them, so it hides a slider that does not fit sooner: the pan slider in an editor row under 98 px (it was 89 px or less), the volume slider in one under 74 px (as before); React's default panel has the same limits. A `<daw-track-controls>` you place in your own controls row keeps a 1 px border and needs 99 and 75 px, unless you give it `border-bottom: 0`. The name, Mute, Solo and the move buttons are whole in a row of 49 px or more (42 px before). A row is `wave-height` times the track's channels, plus `clip-header-height` with `clip-headers`. A slider that has the focus, or is being dragged, stays until that ends; before, hiding it dropped the focus to the page's `<body>`. With `track-reordering` the buttons need a `--daw-controls-width` of 129 px or more (it was 125; the strip has 4 px more padding at its start). The keyboard focus ring of the sliders, the grip and the remove button is drawn inside the control, where the edge of the row does not cut it; in forced colours the grip's and the remove button's is `CanvasText`, since the mark of the selected track beside it is `Highlight`.

**Find:** an editor whose rows are under 49 px or 90 to 97 px high, a custom controls row with a fixed height, and CSS that sizes the controls:

```bash
grep -rnE "wave-height|waveHeight|daw-controls-width|part\((track-controls-)?[a-z-]*control\)|slot=\"controls\"|daw-(mute-button|solo-button|volume-slider|pan-slider|remove-track-button|move-track-button|track-grip|track-controls)" --include='*.html' --include='*.css' --include='*.ts' --include='*.tsx' --include='*.js' --exclude-dir=node_modules .
```

**Replace with:** `wave-height="98"` or more (one channel, no clip headers) to keep the pan slider; a custom row needs 24 px for each line of controls.

### `wave-height` is 100 by default

`<daw-editor>` and `<daw-player>` draw a channel 100 px high when `wave-height` is not given or is not valid (core's `DEFAULT_WAVE_HEIGHT`), and so do `<daw-waveform>`, `<daw-piano-roll>` and `<daw-spectrogram>` used on their own. It was 80. At 100 px the track controls of a mono track show the name, the buttons and both sliders; at 80 px there is no room for the pan slider (the entry above). The controls are as high as their row: for a lower one, or with a control of your own, size or design the controls for that height, in a [row of your own](#custom-controls-rows-slotcontrols).

**Find:** every editor and player, and look for the ones with no `wave-height`:

```bash
grep -rnE "<daw-(editor|player|waveform|piano-roll|spectrogram)\b" --exclude-dir=node_modules .
```

**Replace with:** nothing to take the new height, or the old one:

```html
<daw-editor wave-height="80"></daw-editor>
```

### A clip header is 24 px high, and `clip-header-height` sizes the header itself

`clip-header-height` is 24 by default (core's `DEFAULT_CLIP_HEADER_HEIGHT`, WCAG 2.5.8: the header moves the clip); it was 20. The waveform keeps its height, so each row of an editor with `clip-headers` is 4 px higher, its controls with it.

In 0.0.40 the attribute moved the waveform down and made the row higher, but the header was drawn 21 px high whatever it said. The header now has the height you give, its 1 px line included. A value under 24 px is below the target size.

**Find:** an editor with headers, and CSS, tests or layouts that count 20 px:

```bash
grep -rnE "clip-headers?\b|clip-header-height|clipHeader" --exclude-dir=node_modules .
```

**Replace with:** nothing to take the new height, or the old one:

```html
<daw-editor clip-headers clip-header-height="20"></daw-editor>
```

### The focus ring is in the text colour, and an unavailable control is dimmed through its colours

A control, a clip, an annotation box and the timeline with keyboard focus have a solid ring 3 px wide. On a control it was the browser's own, which can be under 3:1 against the editor's colours (in WebKit, 1.8:1 on the move buttons in our runs). An annotation box had one 2 px wide in `--daw-annotation-text-color`, outside the box, and a cell of the list the same inside it. The ring is `--daw-controls-text` on the track controls, the clips and the timeline, and `--daw-annotation-text-color` on the annotation boxes and the list. The transport buttons, `<daw-time-format>` and `<daw-clip-controls>` draw it inside the control in the colour of their word, so it shows on a page of any colour. On the timeline it has a black or white edge 1 px wide on each side. In forced colours it is `Highlight`, or `CanvasText` on the buttons at the edge of the strip.

A button or slider with `aria-disabled="true"` keeps focus, and the `opacity` that dimmed it (0.3 on the track buttons, the remove and move buttons, the grip and the sliders, 0.4 on the transport buttons) faded its focus ring too. The inner button is now at full opacity and dimmed through its colours at the same shares (a slider through its track and thumb); in forced colours its text and border are `GrayText`. The remove button and the grip, which were faded with `opacity` at rest, take the muted text colour at rest (the entry on the track controls' colours below) and the full one on hover and on keyboard focus. Content the page slots into one of these buttons (an `<img>`, an SVG) is dimmed by an opacity of its own at the same share while the button is unavailable, in the button's full text colour (content in `currentColor` is not dimmed twice); a rule of the page's own for it wins. At rest the remove button and the grip no longer fade slotted content: only content drawn in `currentColor` takes the muted colour, and a slotted element with colours of its own keeps them. In forced colours `GrayText` is the dimming, and slotted content keeps an opacity of 1; a pressed Mute or Solo that is unavailable is a `GrayText` fill and border under its word in `Canvas` (in 0.0.40 there was no forced-colours rule for it: the browser's button colours at opacity 0.3). A keyboard focus on Mute or Solo, pressed or not, draws the ring 2 px outside the button.

**Find:** tests or screenshots that read these opacities, or a page that restyles the ring:

```bash
grep -rnE "state\(unavailable\)|aria-disabled|annotation-text-color" --exclude-dir=node_modules src
```

**Replace with:** read the inner button's `color`, not its `opacity` (slotted content keeps an `opacity`). A ring of the page's own goes in a `:focus-visible` rule through `::part`.

### `removeClip()` and `updateClip()` take a clip id only

`editor.removeClip(trackId, clipId)` is now `editor.removeClip(clipId)`, and `editor.updateClip(trackId, clipId, partial)` is `editor.updateClip(clipId, partial)`: a clip id is unique across the tracks, so the id finds the clip. `removeClip` removes the clip's element when the page has one, wherever it sits (also in another `<daw-track>` than the track that holds the clip, after an Undo of a move), else the clip from the track that holds it. An id no track holds changes nothing, with a warning that names the clip id (before, the warning named the track id). Called with the old arguments, both methods read the track id as the clip id and change nothing. `isMidiClip()` is internal now (it was public by mistake, and undocumented).

A clip element the page removes after it was moved to another `<daw-track>` is gone for good: before, an Undo brought its clip back on the track it came from, or a Redo on the track it went to. An `editor.removeClip()` of such a clip after an Undo of the move is one undo step also on an editor that is not in the document; before, such a call with the track of the clip element removed only the element, and the editor's return to the document then removed the clip for good, with no undo step. `editor.removeClip()` of a clip that a clip element declared, after the page has taken that element out of the editor (on an editor that is not in the document, or before the editor saw the element go), is the page's removal: the clip is gone for good, with no undo step, as when the editor sees the element go first. Before, it was an undo step, and an Undo brought the clip back with no element. While an arrangement handed in through `editor.arrangement` is played, the call acts on that arrangement alone, as one undo step, and the page's removal from the editor's own arrangement is made when the editor sees the element go, as before.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "\.(removeClip|updateClip|isMidiClip)\(" .
```

**Replace with:** drop the track id.

```js
// Before
editor.updateClip(trackId, clipId, { gain: 2 });
editor.removeClip(trackId, clipId);

// After
editor.updateClip(clipId, { gain: 2 });
editor.removeClip(clipId);
```

### The track controls' colours are custom properties, with new defaults for the pressed buttons and the quieter text

The track-control elements (`<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>`, `<daw-move-track-button>`, `<daw-remove-track-button>`, `<daw-track-grip>`, and the strip `<daw-track-controls>` that holds them) drew fixed colours. Each is now a custom property ([CSS Theming](#css-theming)), and four things look different:

- **A slider's word and readout** were the inherited text colour at 60 % opacity, so on a page whose own text colour reached them (a slider in a page's panel, or in a custom row of `slot="controls"`) they fell under 4.5:1 (3.2 to 3.4:1 on the examples). They are now `--daw-controls-text-muted`, a solid colour (default 70 % of `--daw-controls-text` over `--daw-controls-background`, 6.4:1 on the strip), and no longer take the page's text colour.
- **The remove and grip glyphs at rest** were `--daw-controls-text` at 40 % opacity (under 3:1); they are `--daw-controls-text-muted`, and `--daw-controls-text` under the pointer. Only content in `currentColor` takes the muted colour: a slotted element with colours of its own is no longer faded at rest. The remove glyph under the pointer is `--daw-controls-remove-color`.
- **A pressed Mute or Solo** was a 25 % tint with the word in the mute or solo colour (3.9:1 for Mute's word, the tint 1.5:1 against the strip). It is now a solid fill of `--daw-controls-mute-color` / `--daw-controls-solo-color` with the word in `--daw-controls-pressed-text`, and it keeps the fill under the pointer. In forced colours a pressed button is a `Highlight` fill with `HighlightText`, and a keyboard focus rings it in `Highlight` 1 px outside the fill; before, it looked like an unpressed one.
- **Controls outside an editor** fell back to `#c49a6c` for their text and thumb and to `#0f0f1a` for the strip's background, where the editor's own defaults are `#e0d4c8` and `#1a1a2e`. Every element now falls back to the editor's defaults.

`--daw-progress-color`, which the editor declared and nothing read, is gone.

**Find:** a page that restyled these parts with `::part` (which keeps working), or relied on a slider's word taking the page's text colour:

```bash
grep -rnE "daw-(mute|solo)-button|daw-(volume|pan)-slider|daw-(move|remove)-track-button|daw-track-grip|daw-track-controls|track-controls-|--daw-progress-color" src
```

**Replace with:** the custom properties, for example a light page's palette set once on an ancestor of the controls:

```css
.mixer {
  --daw-controls-text: #222;
  --daw-controls-background: #fff;
  --daw-controls-button-border: #888;
  --daw-controls-slider-track: #888;
  --daw-controls-mute-color: #b03a2e;
  --daw-controls-solo-color: #2e7d32;
  --daw-controls-pressed-text: #fff;
  --daw-controls-remove-color: #b03a2e;
  --daw-controls-button-hover-background: rgba(0, 0, 0, 0.06);
}
```

The defaults are a dark palette: a control placed on a light page with none of these set now shows the editor's dark-palette colours (its slider word in a light grey) where it used to take 60 % of the page's text colour. A light page whose `--daw-controls-text` is under about 11:1 against its background checks `--daw-controls-text-muted` and sets it if needed, since the 70 % mix of a lower-contrast text can fall under 4.5:1.

### The editor's base colours can be set on an ancestor

`<daw-editor>` declared, on its own host and each with its default, the eleven custom properties it still reads (`--daw-wave-color`, `--daw-playhead-color`, `--daw-background`, `--daw-track-background`, `--daw-ruler-color`, `--daw-ruler-background`, `--daw-controls-background`, `--daw-controls-text`, `--daw-selection-color`, `--daw-clip-header-background`, `--daw-clip-header-text`). A value the element declares for itself wins over an inherited one, so a value a page set on an ancestor of the editor (`:root`, a wrapper, a theme class on `<body>`) changed nothing inside the editor. The editor now only reads them, with the same defaults as fallbacks, as it reads every other `--daw-*` property: a value on an ancestor reaches the editor, its waveforms, ruler and track controls. A value set on `<daw-editor>` itself applies as before and wins over an ancestor's, and with none set the editor looks the same.

Read from script, `getComputedStyle(editor).getPropertyValue('--daw-wave-color')` (or any of the eleven) returned the default when the page set nothing; it now returns an empty string, as for every other `--daw-*` property.

Read from the page's CSS, the same holds for content placed inside the editor (a custom controls row of `slot="controls"`, or another light-DOM child): it inherited the editor's defaults, so a rule there that reads one of the eleven with a fallback of its own, `var(--daw-controls-text, #e6e6e6)`, or with none, `var(--daw-controls-text)`, got the editor's default. With nothing set it now gets its own fallback; with no fallback the declaration is invalid at computed-value time, so an inherited property such as `color` inherits from its parent (for content slotted directly into the editor, the element around the slot in the editor's shadow tree) and one that is not inherited, such as `background`, takes its initial value (transparent). `@dawcore/wam`'s parameter panel (`createParameterPanel`, `createWamParameterPanel`) is one such reader: placed inside an editor on a page that sets nothing, its text was `#e0d4c8` on `#1a1a2e`, and is now its own `#e6e6e6` on a transparent background.

**Find:** a page that sets one of the eleven on an element above the editor (it now applies), reads one from script, reads one in CSS for content inside the editor, or places a WAM parameter panel inside it:

```bash
grep -rnE --exclude-dir=node_modules -e "--daw-(wave-color|playhead-color|background|track-background|ruler-color|ruler-background|controls-background|controls-text|selection-color|clip-header-background|clip-header-text)([^a-z0-9-]|$)" -e "getPropertyValue\(['\"]--daw-" -e "create(Wam)?ParameterPanel" .
```

**Replace with:** nothing to change for a page that sets the colours on `<daw-editor>`. A page that set them there only because a wrapper's value did not reach the editor can set them once on the wrapper. A page that sets one of the eleven above the editor for something else, and wants the editor to keep its default, sets the default on `<daw-editor>`. Content inside the editor that reads one of them gets the editor's colours again when the page sets the property, on `<daw-editor>` or an ancestor (for the WAM panel, `--daw-controls-text` and `--daw-controls-background`; its slider accent, `--daw-wave-color`, already falls back to the editor's default), or when its own `var()` falls back to the editor's default (`var(--daw-controls-text, #e0d4c8)`). A script that reads a value falls back to the default itself:

```js
// Before
const wave = getComputedStyle(editor).getPropertyValue('--daw-wave-color');

// After
const wave = getComputedStyle(editor).getPropertyValue('--daw-wave-color').trim() || '#ffc47a';
```

### The trim handles, the waveform, the piano-roll notes and the slider tracks have new default colours

A clip's trim handle drew see-through white under the pointer (1.65:1 against the default bars, 2.17:1 while dragged). It now draws a solid line of the new `--daw-clip-boundary-color` (default `#ad6020`, a burnt orange) on the clip's edge, 2 px wide under the pointer and 4 px while dragged (core's `CLIP_BOUNDARY_LINE_WIDTH` and `CLIP_BOUNDARY_DRAG_LINE_WIDTH`), and nothing beside it, the same as the React editor's handle. In forced colours it is a `Highlight` line. So that one line is 3:1 against everything a clip draws under it, the bars and notes are a brighter incandescent amber: `--daw-wave-color` is `#ffc47a` (was `#c49a6c`; the bars are 10.2:1 against the track background, were 6.2:1), and `--daw-piano-roll-note-color` is `#ffc47a` (was `#2a7070`; 10.9:1 against the piano-roll background, was 3.0:1). `--daw-piano-roll-selected-note-color` is removed ([a selected MIDI clip changes its background](#the-selected-track-has-a-mark-its-controls-are-a-named-group-and-a-selected-midi-clip-changes-its-background)). `--daw-ruler-color` keeps `#c49a6c`. A track slider's track, `--daw-controls-slider-track`, is `rgba(255, 255, 255, 0.36)` (was `0.12`): 3.3:1 against the controls background, was 1.4:1, and 3.5:1 against the thumb.

**Find:** a page that relies on the default wave, note or slider-track colours, or styles `.clip-boundary` (it is in the editor's shadow root, which a page stylesheet does not reach):

```bash
grep -rnE "daw-wave-color|daw-piano-roll-note-color|daw-controls-slider-track|clip-boundary" src
```

**Replace with:** nothing, for a page that takes the new defaults. A page that keeps the old colours sets them on the editor or an ancestor, and its trim handle is then under 3:1 against one side of it: no single colour is 3:1 against both the old bars (`#c49a6c`) and the track background (`#16213e`), the closest being white at 2.57:1 against the bars, and the new default line is 1.83:1 against them. To keep a handle that can be seen, choose bars that leave room for a line 3:1 against them and against the track background, as the new defaults do.

```css
daw-editor {
  --daw-wave-color: #c49a6c;
  --daw-piano-roll-note-color: #2a7070;
  --daw-controls-slider-track: rgba(255, 255, 255, 0.12);
}
```

### The playhead has a black or white edge, and is drawn on whole screen pixels

The playhead of `<daw-editor>` and `<daw-player>` was hard to see on parts of the default theme (1.92:1 against the waveform), and WCAG 1.4.11 asks for 3:1. The line keeps its colour and its 1 px, and has a 1 px edge on each side, black or white, whichever contrasts more with `--daw-playhead-color`; the default colour gets black. The line with its edges covers 3 px of the waveform. `--daw-playhead-edge-color` sets another edge. A transparent `--daw-playhead-color` draws neither, a gradient gets no edge by itself (set `--daw-playhead-edge-color` with it), and in forced colours the line is as before, with no edge. The browser computes the edge with relative colour syntax (`color(from …)`); one that does not have it draws the line without an edge.

The line is also drawn on the nearest whole screen pixel, at most half of one from its exact place: between two pixels it was spread over both, at about half its contrast. Its width is a whole number of screen pixels too. `currentTime`, `daw-timeupdate` and everything else that gives a position are as before.

Some places stay under 3:1 with the default colours: the track background under the selection (2.65:1 to 2.93:1), and some shades of a spectrogram. A line colour at least 9:1 from its edge is 3:1 or more on every background: at least as bright as `#e59a8a` for a black edge, or as dark as `#960000` for a white one.

**Find:** a page that sets the playhead's colour, and a test that reads the line's `transform` or compares screenshots:

```bash
grep -rnE "daw-playhead" src
```

**Replace with:** nothing, to take the edge. To draw the line alone, as before:

```css
daw-editor {
  --daw-playhead-edge-color: transparent;
}
```

### The selected track has a mark, its controls are a named group, and a selected MIDI clip changes its background

The selected track was shown by a faint green tint only, which disappears in forced colours. It now also has a bar at the start of its row in the controls column and a line above and below the whole track, in the new `--daw-selected-track-indicator-color` (default: `--daw-clip-boundary-color`), drawn over the content with no pointer events, the same as the React editor's. The tint of its row is the new `--daw-selected-track-background` (default `rgba(99, 199, 95, 0.08)`, as before; with `grid` it is still `--daw-grid-selected-row-background`).

For a screen reader each track's row in the controls column, a custom `slot="controls"` row included, is a `role="group"` named with the track's shown name, and the selected track's has `aria-current="true"`.

In forced colours the mark is `Highlight` with a 6 px bar. The strip has 12 px of padding at its start (8 px before), so a focus ring does not run into the bar; leave as much in a custom row.

A MIDI clip on the selected track keeps its note colour, and its background changes to the new `--daw-piano-roll-selected-background` (default `#202832`). `--daw-piano-roll-selected-note-color` is removed: it is not read any more.

**Find:**

```bash
grep -rnE "daw-piano-roll-(selected-)?(note-color|background)|daw-(wave-color|background|track-background|controls-background|clip-boundary-color)|controls-row|aria-current" src
```

**Replace with:** remove `--daw-piano-roll-selected-note-color`. A page with a piano-roll background of its own sets the selected one beside it, and keeps the notes 3:1 against both. A page with track colours of its own picks a mark 3:1 against them; `transparent` draws none, except in forced colours. A test that looks for `[aria-current]` in the editor's shadow root now also finds the selected track's controls.

```css
/* Before */
daw-editor {
  --daw-piano-roll-background: #101820;
  --daw-piano-roll-selected-note-color: #ffffff;
}

/* After */
daw-editor {
  --daw-piano-roll-background: #101820;
  --daw-piano-roll-selected-background: #1c2a36;
}
```

### A press in a track's controls selects at its release

A press in a strip or a custom controls row selected its track on `pointerdown`. It now selects on a click and at the first new value of a slider, and still on focus, as the React editor does, so `daw-track-select` comes later, and a press that is given up (released elsewhere) selects nothing unless it gave the control focus. A browser that focuses a pressed button (Chromium does) selects when it does, before the release; one that does not (Safari) selects at the release. A reorder drag by the grip selects its track when it starts to move. There is still one event per press. A scroll that starts on a slider and changes no value no longer selects. A press in the timeline selects at its release too ("A press on the timeline shows the cursor at once, and a drag selects its track", above).

A control of your own in a custom row can no longer keep its press from selecting the track: not with `stopPropagation()` on `pointerdown`, which did it where a press gives the control no focus (a button in Safari), and not on `click` or `input`, which the row hears first. There is no way to opt a control out: one that must leave the selection alone goes outside the row. One of the track control elements is linked to the track there with `trackId` and `editor`; a control of your own calls the editor with the track's id.

**Find:** code and tests that expect the selection after a `pointerdown` in the controls, and controls in `slot="controls"` that stop their events.

```bash
grep -rnE "daw-track-select|selectedTrackId|pointerdown|stopPropagation" src
```

**Replace with:** a click in a test; in a page, `daw-track-select` as before. Remove a `stopPropagation()` that was there for the selection only, and move a control that must leave the selection alone out of the row.

```js
// Before
row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));

// After
row.click();
```

### `trackEl.renderMode` reads back `'both'`

`<daw-track render-mode="both">`, or `trackEl.renderMode = 'both'`, now reads back `'both'` (a MIDI track that has entered keeps the mode it entered with); in 0.0.40 the property read `'spectrogram'`. What is drawn is unchanged: an audio track draws the spectrogram until #491 (waveform and spectrogram together), and a MIDI track its piano roll. The warning moved from the set to the editor: one warning when an audio track enters with `'both'` or is set to it, or an arrangement with one is handed in, and none on a MIDI track (it used to warn that it fell back to the spectrogram). What is drawn is `editor.tracks[i].renderMode`.

**Find:** every use of `renderMode`. Check each read of a `<daw-track>` element's `renderMode`; reads of `editor.tracks[i].renderMode` need no change.

```bash
grep -rnw renderMode src
```

**Replace with:** read what is drawn from the editor, not from the element.

```js
// Before
const drawsSpectrogram = trackEl.renderMode === 'spectrogram';
// After
const drawsSpectrogram =
  editor.tracks.find((t) => t.trackId === trackEl.trackId)?.renderMode === 'spectrogram';
```

### `undo()`, `redo()`, `canUndo` and `canRedo` work without an engine

The undo history is the arrangement's, and the arrangement outlives its engine. Before the first `adapter` is set, and from the editor's removal from the document until it is back in the document with a new one, `editor.undo()` and `editor.redo()` warned `engine not ready, call ignored` and did nothing, and `editor.canUndo` / `canRedo` were `false` while `editor.arrangement.canUndo` could be `true`. Now `undo()` and `redo()` undo and redo the arrangement with or without an engine, and `canUndo` / `canRedo` are the arrangement's, as under React's `WebAudioProvider`. The next engine is sent every track.

**Find:** a page that enables its Undo and Redo buttons from `editor.canUndo` / `canRedo`, or that calls `undo()` / `redo()` before an adapter is set:

```bash
grep -rnE "\.(canUndo|canRedo|undo|redo)\b|\b(canUndo|canRedo)\b *([,:}]|$)|\{[^}]*\b(canUndo|canRedo)\b[^}]*\}" src
```

**Replace with:** nothing to change for a page that reads `canUndo` / `canRedo` when it draws its buttons: they are now enabled whenever the arrangement has a step, also before the adapter is set. A page that read `editor.arrangement.canUndo` to work around the difference can read `editor.canUndo`.

### A selected track that goes while the editor is out of the page is not selected at its return (#1039)

When the selected track was removed, taken away by an Undo, given a new id or dropped by `setTracks()` through the arrangement while the `<daw-editor>` was out of the document, `editor.selectedTrackId` kept its id after the editor was back, until a new adapter built an engine. Now it is `null` as soon as the editor is connected again (no event, as for every clear), unless the track is back by then. In the document `setTracks()` keeps the id, as before.

An id whose track `setTracks()` dropped while the editor was in the document now stays through a disconnect, a move within the page and a new adapter, and its row is drawn selected when the track comes back. It was cleared by each of them. The React editor does the same in a hidden `<Activity>`.

When such a track comes back through the arrangement's `addTrack()`, as another track that is given its id or by a Redo, `editor.engine` holds it as its selected track again, as in the React editor. Its `selectedTrackId` stayed `null` until the next selection.

While the editor is in the document, an id whose track `setTracks()` dropped also stays when another track is changed or removed, through the arrangement or with `editor.removeTrack()`, and through an undo or a redo of such an edit. Each of them cleared it. It is cleared when a track of that id is back and is then removed, or when a page sets `editor.selectedTrackId = null`.

A new value of a page's own input, or the click of a checkbox or a radio button, in a custom controls row selects the row's track once the event is over. It now does so also when its handler took the editor out of the document, as in the React editor; before, nothing was selected.

A selected track whose entry ends before it has entered is not selected any more: refused by the arrangement, its `addTrack()` signal aborted, or the engine build failed.

**Find:** a page that changes an arrangement of its own while the editor is out of the document, or that selects a track again after a new adapter:

```bash
grep -rnE --exclude-dir=node_modules "selectedTrackId|setTracks\(" .
```

**Replace with:** nothing to change, unless the page relied on the old id: after the editor is connected again, set `editor.selectedTrackId` to a track that `editor.tracks` lists.

### `loadFiles()` settles when an Undo takes a track out while it loads (#997)

`editor.loadFiles()` (and a file drop) did not settle while a file's track was out of the arrangement before its audio had loaded: an Undo, the app's `abortTransaction()`, `editor.removeTrack()`. Now the file is listed in `failed`, and `daw-files-load-error` fires for it when its track leaves. After an Undo a Redo brings the track back, after a removal an Undo does: its audio loads and `daw-track-ready` fires. After an `abortTransaction()` it is gone. A file whose track a Redo brought back was listed in `loaded` before; it is now in `failed`, also when the Undo and the Redo are in one task. A track that came back and whose audio then fails to load stays in the editor, drawn failed, like a `<daw-track>`'s (`editor.retryTrack()` loads it again).

With several files, `daw-files-load-error` now fires for each failed file as soon as its own result is known, no longer after the files before it. `loaded` and `failed` are in the order the files were given. An abort of the call's `signal` from a listener of that event, the last file's included, rejects the call with the signal's `reason` and removes every track it added; from the last file's event it changed nothing before. From the event of a file refused by its type it also ends the call at once: the files after it are not added and send no event; a later file refused by its type still sent one.

A listener of `daw-files-load-error` that sets another `editor.arrangement` while audio files of the call are still to be added: those files fail with an `AbortError`, as files still waiting to enter do at a swap. They entered the new arrangement before.

`editor.addClip()` on a track still waiting to enter never settled when that track did not enter after all: the `signal` of its `addTrack()` was aborted, the editor was removed from the document or moved in it, the engine could not be built, or the arrangement refused the track. It now rejects, with the same reason as the `addTrack()`.

**Find:** a page that tells the user about every entry of `failed`, or about every `daw-files-load-error`:

```bash
grep -rnE --exclude-dir=node_modules "loadFiles\(|daw-files-load-error" .
```

**Replace with:** nothing to change when an undone drop may be reported as a file that did not load. A list of tracks built from `loaded` misses one that a Redo brings back: read `editor.tracks`.

### A `<daw-track>` moved while the editor is out of the page is reordered (#992)

A `<daw-track>` the page moved to another place among its siblings while the `<daw-editor>` was out of the document, or in the same task just before the editor was moved or removed, kept its old place in the arrangement. It is now a reorder as in the page, one undo step: made while the editor is out of the document, or, for a move in the same task just before the editor is moved, when it is connected again.

While an arrangement of the app is set (`editor.arrangement`), a page move of a `<daw-track>`, in the page or out of it, reorders the editor's own arrangement and never the app's. Before, a move in the page reordered the app's arrangement when it held a track with the same id; any other move did nothing.

A clip element that `editor.removeClip()` took out and the page put back, just before the editor is moved or while it is out of the document, is the page's again: removing it later is no undo step.

**Find:** a page that moves `<daw-track>` elements, and one that corrects the order afterwards with `editor.reorderTrack()`:

```bash
grep -rnE --exclude-dir=node_modules "insertBefore\(|moveBefore\(|reorderTrack\(" .
```

**Replace with:** with the editor's own arrangement, remove the correction. With an arrangement of yours set, a move of an element no longer reorders it: call `editor.reorderTrack(trackId, toIndex)`, which acts on the arrangement played.

### Audio at another sample rate than the context fills its clip's box (#1263, #1279)

A clip whose `AudioBuffer` is at another sample rate than the adapter's `AudioContext` (a buffer the page decoded itself and put in an arrangement; a file the editor loads is decoded at the context's rate) plays at the right times, but its waveform and spectrogram were drawn too short or too long for the clip's box: at 44.1 kHz in a 48 kHz context, about 8% short, so a sound 20 s into the clip was drawn under 18.4 s of the ruler. Now both are drawn at the buffer's own rate, under the time they play at, as in the React editor. Both editors fit a cut at the nearest finer whole scale to the exact width of the clip, so rounding no longer accumulates along a long waveform. When a new adapter brings a context at another rate, the waveforms are cut again for it.

**Find:** a page that builds tracks from its own buffers and corrects for the difference, for example by resampling them to the context's rate first:

```bash
grep -rnE "OfflineAudioContext|createBuffer\(|new AudioBuffer\(" src
```

**Replace with:** nothing to change; a correction made only for the drawing can go.

### Peaks generated from the audio no longer limit the zoom (#1262)

With a clip drawn from its audio, `samplesPerPixel` stopped at 128: a finer value was clamped with a warning, and read back as 128 (with a beats ruler `ticksPerPixel` could go on, and the bars, cut at 128, ended before the clip's box). Now any zoom stays as it is set, as in the React editor. The peaks it generated stay as they are, and a closer zoom is drawn from the audio's own samples.

**Find:** pages that offer a zoom below 128, or read `samplesPerPixel` back to learn where the zoom stops:

```bash
grep -rnE "samples-per-pixel|samplesPerPixel|ticks-per-pixel|ticksPerPixel" src
```

**Replace with:** a limit of the page's own, where it relied on the editor's:

```js
// Before: the editor stopped at 128
editor.samplesPerPixel = editor.samplesPerPixel / 2;

// After
editor.samplesPerPixel = Math.max(128, editor.samplesPerPixel / 2);
```

### From 2 samples per pixel on, the waveform is a line through the samples

At 2 samples per pixel and closer `<daw-editor>` draws a line from sample to sample, as the React editor does; silence is a flat line in the middle. `bar-width`, `bar-gap` and `rounded-bars` do nothing there. Peaks from a file that are coarser than one sample each are bars as before, and so is everything farther out. `<daw-player>` draws a line where its file has a peak for each sample.

**Find:** a page that offers such a zoom and gives the bars a width or a gap:

```bash
grep -rnE "bar-width|bar-gap|rounded-bars|barWidth|barGap|roundedBars" src
```

**Replace with:** nothing. A page that wants bars at every zoom it offers stops the zoom above 2:

```js
editor.samplesPerPixel = Math.max(3, editor.samplesPerPixel / 2);
```

### Bars are exact at every zoom

Each bar of a clip drawn from its audio goes from the lowest to the highest sample under its pixel (under `mono`, to the average of the channels' lowest and highest). In 0.0.40, at a zoom that is no multiple of 128 (300, or most zooms with a beats ruler), bars took in samples of their neighbours and were too tall. A page needs no change; a screenshot at such a zoom differs. Bars of a peaks file at such a zoom are as before.

### `<daw-player>`: the waveform fills the width

The bars of a short file, or of one whose peaks are coarser than a pixel, ended before the player's width; they fill it now, and the labels of its ruler are at the exact zoom. A page needs no change.

### On even bars the waveform fills the clip's box

With `scale-mode="beats"`, 0.0.40 laid the clip's box out in beats, and cut its bars at the zoom rounded up to whole samples per pixel, and for audio never finer than 128, so they ended before the box and each sound was drawn early: with `ticks-per-pixel="4"` at 133 bpm (90.2 samples per pixel) they filled 70% of it. They fill the box now, a running take's too. The notes of a MIDI clip and a spectrogram were off too, and are at their place as well.

Under a changing tempo a clip whose tempo rises ended before its box too. Its waveform fills the box now, and a running take and a trim drag are drawn at that tempo. So are the notes of a MIDI clip and a spectrogram (the next entry). A clip dragged across a tempo change has the width there during the drag too.

Bars drawn from a peaks file there stand on one grid now, `bar-width` and `bar-gap` apart. They began anew every 80 ticks, so some were wider than `bar-width`.

**Find:** pages with even bars that correct for it, or read `length` of a `<daw-waveform>`:

```bash
grep -rnE "scale-mode|scaleMode|ticks-per-pixel|ticksPerPixel" src
```

**Replace with:** nothing to change; a correction made only for the drawing can go.

### Notes and spectrograms follow a tempo that changes inside their clip

With even bars under a changing tempo, `<daw-editor>` drew the notes of a MIDI clip, and a spectrogram, at one tempo, `editor.bpm`, for the whole clip. After a change of tempo inside it they were away from the playhead that plays them (at 10 ticks a pixel and half the tempo of 120 bpm, by 96 px for each second after the change), and where the tempo falls the last ones were outside the clip's box. Each is drawn at the time it plays now, as the waveform is. The notes stay at their beats while the clip is moved or trimmed too. A page needs no change; one that sets `editor.bpm` to the tempo at a clip to line its notes up can leave that out.

### A zoom, `editable` switched off, or a hidden lane cancels an annotation edge drag

When the zoom (`samplesPerPixel`, `timelineAxis`) changes or the `editable` of its `<daw-annotation-track>` is switched off while the edge of an annotation is dragged, or the edge is let go while the page hides its box (`display: none`), the drag is cancelled, as with Escape and as for a held clip: every edge it moved goes back, a neighbour's under `link-endpoints` too, and the release changes nothing. Before, the edge jumped away from the pointer at the next move after a zoom, and what the drag had done stayed; with `editable` off the drag went on. The same zoom set again lets the drag go on.

**Find:** code that zooms or switches editing off while the pointer may be down (a shortcut, a timer, a resize):

```bash
grep -rnE "samplesPerPixel|samples-per-pixel|ticksPerPixel|ticks-per-pixel|scaleMode|scale-mode|editable" src
```

**Replace with:** nothing has to change. Where the drag must go on, wait for its release first.

### A drag ends where the pointer is let go

The release of a drag is one last move: a clip, a clip's edge, an annotation's edge, a track and a selection end at its position. Before, they stayed at the last `pointermove`, so a release elsewhere, with no move before it, was not counted; one with no move at all, more than 3 px from the press, moved nothing and is a drag now. Up to 3 px it is a click, as before. Escape and a `pointercancel` take no position.

**Find:** tests that dispatch a `pointerup` themselves: `grep -rnE "pointerup|pointerUp" src test e2e`

**Replace with:** the position of the release, which is 0, 0 when it is left out:

```ts
// Before
timeline.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));

// After
timeline.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 160, clientY: 40 }));
```

### Each spectrogram track is drawn with its own settings

- Every track is drawn with its own `spectrogramConfig`, and the editor's for the fields it does not give. Before, one track's config was used for all of them.
- A track's `spectrogramConfig` counts whenever it is given, but for one set on a `<daw-track>` while a handed-in arrangement is played (refused, with a warning): on a `<daw-track>` before it enters, in `addTrack()`, before the track's first spectrogram is drawn, and after the editor was removed from the page and put back. Before, only one given by `updateTrack()` or on a `<daw-track>` while a spectrogram was drawn was used.
- The hop size, when neither the track nor the editor gives one, is a quarter of the FFT size, as documented. Before, it was 512 with every FFT size, so with 256 half of the sound was left out. A track that gives an `fftSize` and no `hopSize` does not take the editor's `hopSize` either.
- New: `spectrogramColorMap` on `<daw-track>`, in `addTrack()` and in `updateTrack()`, a colour map for that track.

**Find:** `grep -rnE "spectrogramConfig|hopSize|fftSize" src`

**Replace with:** nothing has to change. For the picture an FFT size other than 2048 had before, give the hop size too:

```js
// Before
editor.spectrogramConfig = { fftSize: 4096 };

// After: only to keep the old hop size
editor.spectrogramConfig = { fftSize: 4096, hopSize: 512 };
```

### How a track is drawn is on the arrangement's track, and a change is an undo step

- `renderMode`, `spectrogramConfig` and `spectrogramColorMap` are fields of the arrangement's track. Changing them on a track that has entered, with `editor.updateTrack()` or on its `<daw-track>`, is an undo step, as a change of the volume or the name is. The three in one `updateTrack()` are one step, and a value the track already has is none (no render mode counts as `'waveform'`, a config is compared by its fields).
- **The editor cannot tell the page's code from its user.** A script that sets them once a track has entered makes a step too: `canUndo` is `true` before the user did anything, and the first Undo turns the spectrogram back into a waveform. Give them up front: in the markup, on the `<daw-track>` before it is added, or in `editor.addTrack()`. These are no steps. `editor.spectrogramConfig` and `editor.spectrogramColorMap`, which count for every track, are never steps.
- An arrangement handed in is drawn with the settings of its tracks. Before, they were ignored and every track was drawn as a waveform. A copy made with `{ ...track }` carries them.
- An Undo of `editor.removeTrack()` brings them back for a track without a `<daw-track>` too, and a new track that reuses an id starts without those of the old one.
- `renderMode`, `spectrogramConfig` and `spectrogramColorMap` of a `<daw-track>` read what the track has now, also after an `updateTrack()` or an Undo. The `render-mode` attribute stays what the page wrote. A set while the arrangement played does not hold the track (a handed-in one is played, or the track was removed) changes nothing, with a warning.

**Find:** settings given after the track was added:

```bash
grep -rnE "renderMode|render-mode|spectrogramConfig|spectrogramColorMap" src
```

**Replace with:** the settings in the call that adds the track:

```js
// Before
const id = await editor.addTrack({ name: 'Vocals', clips });
editor.updateTrack(id, { renderMode: 'spectrogram' });

// After: nothing to undo yet
await editor.addTrack({ name: 'Vocals', clips, renderMode: 'spectrogram' });
```

Where the page can only do it later, and before its user can edit, forget the steps when it is done: `editor.arrangement.clearHistory()`. It forgets the user's steps too.

### A held spectrogram clip shows what its edge uncovers; a tempo or zoom change cancels a held clip

- While the edge of a spectrogram clip is held, its picture stays in its place on the timeline, and the part that comes free is drawn. Before, the picture slid along with a left edge, and the free part stayed empty until the release.
- The tempo under a clip, or the zoom (`samplesPerPixel`, `timelineAxis`), changes while the clip is moved or trimmed by the pointer: the drag is cancelled, as with Escape. The clip is drawn where the arrangement has it, and the release sends no `daw-clip-move` or `daw-clip-trim`. Before, its box was drawn at the wrong place or width. A change that draws the clip where it was (a tempo past its end, a meter, the same zoom again) lets the drag go on. An app that sets the zoom by itself, for example to fit the timeline to the page on a resize, cancels a drag in this way too.
- `interactiveClips` is switched off while a clip is pressed or held by the pointer: the drag is cancelled in the same way. A release while the page hides the clip (`display: none`) cancels it too. Before, the release moved or trimmed the clip.

**Find:** code that zooms or sets the tempo while the pointer may be down (a shortcut, a timer):

```bash
grep -rnE "samplesPerPixel|samples-per-pixel|ticksPerPixel|ticks-per-pixel|scaleMode|scale-mode|\.bpm" src
```

**Replace with:** nothing has to change. Where the drag must go on, wait for its release before zooming.

### `<daw-waveform>.segments` takes core's `ClipSegment`, and `WaveformSegment` is gone

One type says which stretch of a clip fills which pixels, for `<daw-waveform>` and `<daw-spectrogram>`, and it is `@waveform-playlist/core`'s. For `<daw-waveform>` the positions are still counted in the peaks, in min/max pairs; for `<daw-spectrogram>` they are seconds from the clip's start.

| In 0.0.40                                    | Now                                          |
| -------------------------------------------- | -------------------------------------------- |
| `WaveformSegment` from `@dawcore/components` | `ClipSegment` from `@waveform-playlist/core` |
| `peakStart`, `peakEnd`                       | `start`, `end`                               |
| `pixelStart`, `pixelEnd`                     | the same                                     |

A segment with the old names draws nothing. `segments` is a `readonly` array now: code that reads it and changes it in place no longer compiles.

**Find:**

```bash
grep -rnwE "WaveformSegment|peakStart|peakEnd" src
```

**Replace with:**

```ts
// Before
import type { WaveformSegment } from '@dawcore/components';
const segments: WaveformSegment[] = [{ peakStart: 0, peakEnd: 100, pixelStart: 0, pixelEnd: 50 }];

// After
import type { ClipSegment } from '@waveform-playlist/core';
const segments: ClipSegment[] = [{ start: 0, end: 100, pixelStart: 0, pixelEnd: 50 }];
```

### A peaks file no longer limits the zoom (#1280, #1262)

A `peaks-src` file at 512 samples per pixel kept `samplesPerPixel` at 512 or above, while the clip loaded and after: a finer zoom was clamped, and a page that started at one was moved out. Now the zoom is the page's. A clip with a peaks file is drawn from that file alone, so at a zoom finer than the file reaches the clip keeps its box and its rows and is blank, and the console names the clip once.

**Find:** pages that name a peaks file, and the zooms they offer:

```bash
grep -rnE "peaks-src|peaksSrc|samples-per-pixel|samplesPerPixel|ticks-per-pixel|ticksPerPixel" src
```

**Replace with:** zoom levels the file reaches, a file made as fine as the finest of them (`audiowaveform -z 256`), or the new option, which draws closer zooms from the clip's audio:

```html
<!-- Before: the editor stopped at 512 -->
<daw-editor samples-per-pixel="256">
  <daw-track><daw-audio-clip src="/a.opus" peaks-src="/a-512.dat"></daw-audio-clip></daw-track>
</daw-editor>

<!-- After: 256 is drawn, from the audio -->
<daw-editor samples-per-pixel="256" regenerate-peaks>
  <daw-track><daw-audio-clip src="/a.opus" peaks-src="/a-512.dat"></daw-audio-clip></daw-track>
</daw-editor>
```

### A clip is drawn with as many rows as in the React editor (#1281)

How many channels a clip is drawn with is now core's `drawnChannelCount`, as in the React editor: one when the editor is `mono`, or when the clip's audio or its own peaks file (`peaks-src`, at any sample rate) has one channel; else as many as its audio has. That count, not the peaks the editor holds at the moment, gives the rows of its waveform and of its spectrogram. What a page sees:

- Mono audio with a stereo peaks file draws one row, the mix of the file's two channels (at any sample rate). It drew two when the file was at the context's rate.
- Stereo audio with a mono peaks file at another sample rate than the context draws one row. It drew two, from the audio.
- A stereo clip draws two rows while its peaks are being made. It drew one until they arrived.
- A track is as tall as its clip drawn with the most channels. It was as tall as the first of its clips whose peaks had arrived, so a track whose first clip is mono and a later one stereo is now two rows tall.
- A track that a stereo take is recorded into is two rows tall while it records, also when its clips are mono; under `mono` it is one row, and the take's preview draws the mix of its channels, as the finished take does under `mono`, and as the React editor's preview does. It was as tall as the first of its clips whose peaks had arrived, and with no clips two rows, also under `mono`, with the preview drawing both channels.
- The spectrogram of a clip drawn with one channel is the mix of its channels: a stereo clip in a `mono` editor, or one with a mono peaks file. It was the first (left) channel alone.
- The `.dat` preview of a clip still loading is cut again when the zoom or `mono` changes. It kept the zoom and the channels it was first cut with.

**Find:** page CSS or scripts that depend on the height of a track's row, or on the number of `daw-waveform` or `daw-spectrogram` elements a clip draws:

```bash
grep -rnE 'track-row|clip-container|placeholder-body|controls-row|slot=.controls.|@container|daw-waveform|daw-spectrogram|waveHeight|wave-height' src
```

**Replace with:** nothing to change; a correction made for the old row count can go.

### Peaks at another sample rate than the context are drawn, and so is a clip's own `waveformData` (#1262)

As in the React editor, a clip is drawn from the peaks it is given, whatever their sample rate:

- A loaded clip with its own `waveformData` and no `audioBuffer` (from an arrangement the page hands over, for example) is drawn from it, through zoom, trim, split, move and undo. Its box was empty, with a warning. The warning is now only for a clip with neither audio nor `waveformData`.
- A clip with an `audioBuffer` and its own `waveformData` is drawn from its `waveformData`, and no peaks are generated from the audio. It was drawn from the audio. With stereo audio and `waveformData` of one channel it has one row, where it had two.
- A `peaks-src` file at another rate than the adapter's `AudioContext` is drawn scaled to its clips, while the audio loads and after. It was ignored with a warning, and nothing was drawn until the audio had loaded. The warning now says that the file is drawn scaled.
- A `peaks-src` file that arrives after its clip's audio is drawn from too. The peaks of the audio were kept. The audio now waits for its file, and nothing is generated from it meanwhile. The clip can be played and edited, and keeps the dimmed box it had while its audio loaded until the file is drawn, or, when the file fails, the peaks of the audio.
- Peaks shorter than their clip fill only their own part of it.
- At a zoom finer than its peaks reach, a clip is blank, also one with audio (the entry about the zoom above). A clip that has both `waveformData` and an `audioBuffer` was drawn from the audio there.

**Find:** pages that name a peaks file, or give clips a `waveformData`:

```bash
grep -rnE 'peaks-src|peaksSrc|waveformData' src
```

**Replace with:** nothing, when scaled peaks are good enough and the peaks reach the zooms the page offers. To have peaks at another rate replaced by peaks generated from the audio once these are ready, and closer zooms drawn from the audio, turn on the new option:

```html
<daw-editor regenerate-peaks></daw-editor>
```

### `editor.arrangement` refuses an arrangement that shares a track id or a clip id with the editor's own

Setting `editor.arrangement` to an arrangement that holds a track id or a clip id the editor's own arrangement holds, or one of its `<daw-track>` and clip elements declares (a `<daw-track>` still waiting for an adapter, or one the own arrangement let go of while it is still in the page, included) throws an `Error` that names the id: `[dawcore] editor.arrangement was not changed: the arrangement holds track id "…", which the editor's own arrangement or its <daw-track> and clip elements hold too. Hand in a copy with new ids (COMPONENTS.md, "The Arrangement").`, or `clip id "…" (in track "…")` in place of `track id "…"`. Nothing changes: the editor keeps playing the arrangement it had, and no `daw-arrangement-change` fires. A copy made straight from the editor's tracks, `createArrangement({ tracks: editor.arrangement.getTracks() })`, is such an arrangement. Before, it was accepted (the docs advised against it), and a page removal, `removeTrack()` and `removeClip()` each had rules for which of the two arrangements they acted on.

**Find:** a page that hands in an arrangement built from the editor's tracks:

```bash
grep -rnE "\.arrangement *=|createArrangement\(|getTracks\(\)" src
```

**Replace with:** a copy with a new id for every track and clip, and the mix, the tempos and the time signatures carried over (COMPONENTS.md, "The Arrangement"):

```js
// Before
editor.arrangement = createArrangement({ tracks: editor.arrangement.getTracks() });

// After
import { createClipId, createTrackId } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';

const own = editor.arrangement;
const mix = own.getMixer();
editor.arrangement = createArrangement({
  tracks: own.getTracks().map((track) => ({
    ...track,
    ...mix.get(track.id),
    id: createTrackId(),
    clips: track.clips.map((clip) => ({ ...clip, id: createClipId() })),
  })),
  musicalTime: own.musicalTime,
});
```

What the editor keeps by a track's id (its effects chain) does not carry over to the copy's new ids: COMPONENTS.md, "What a copy with new ids does not carry", says how to keep the effects.

### A clip removed after its arrangement let it go leaves no loading preview

A clip removed while the arrangement no longer held it (a `<daw-track>` removed from the page after `removeTrack` on the editor's arrangement, or a clip element removed after `removeClip`) no longer leaves its loading preview behind. Before, a clip of the same id that came back was drawn from that stale preview (cut at the old zoom, with one row) until its peaks file arrived again, and when that fetch was cut off by a disconnect, a reconnect did not ask for the file again.

**Find:** nothing to search for; the preview is drawn by the editor.

**Replace with:** nothing to change.

### A `<daw-track>` removed while the editor is out of the page takes the clips of its clip elements with it (#1314)

A `<daw-track>` removed while the `<daw-editor>` is out of the document, by the page or by `editor.removeTrack()`, now ends as the same removal in the page: the clips its clip children declared go with it, also a clip that sits in another track (an Undo of a page move of the clip element put it back there, or the app moved it with `updateTrack` on the arrangement) while its element stayed in the removed `<daw-track>`. The page's removal is for good, with no undo step: the clip is taken out of the undo and redo states, and no earlier step brings it back. `editor.removeTrack()` is one undo step for the track and those clips, and an Undo brings them back with no element.

Before, such a clip stayed in the arrangement: after a removal by the page, in the document or out of it, and after `editor.removeTrack()` on an editor out of the document.

No page code changes.

### `exportAudio()` refuses a `channels` that is not 1 or 2 (#942)

`editor.exportAudio({ channels })` rejects with a `TypeError` for anything but `1` and `2`, as the React export does. Before, `3` rendered a buffer with a third, silent channel, the strings `'1'` and `'2'` (the `value` of a `<select>`, say) were read as 1 and 2, and `0` was refused by the browser with a `NotSupportedError`. Left out, `undefined` or `null`, it is two channels, as before.

**Find:**

```bash
grep -rnE "exportAudio\(|channels:" src
```

**Replace with:** `channels: 1` or `channels: 2`, as a number (`Number(select.value)` for the value of a form control).

### A Play after a Pause carries on a play of an annotation to its end

A play of an annotation (`playActive()`, or a click or Enter on a box or a list row, with the track's `continuous-play` off) ends at the annotation's end. Before, a Pause and a Play from the cursor (the Play button, Space, `editor.play()`, `editor.play(editor.currentTime)`) played on past that end until Stop. Now that Play carries the same play on: it stops at the annotation's end (the end as the annotation is now, when it was moved while paused), and then, as after a Stop, the cursor returns to where the play of the annotation began, not to where it was resumed. This is what the React editor does. While a range is highlighted and looping is off, the Play button and Space play that range instead ("The Play button and Space play the highlighted selection", below).

It holds only while the cursor is still inside the annotation, the track's `continuous-play` is off and the track is in the editor (a move inside the editor keeps it). A Stop, a `seekTo()`, a click on the timeline, a new selection (a drag or `setSelection()`) or the removal of the last track (the cursor goes to 0) while paused end it, and so does a play from another position or with an end of its own, a play of another annotation, and a play while a take records (the start of a recording's overdub): those plays are plain. A pause while paused changes nothing. Other bounded plays are unchanged: a `play(start, end)` that is paused and resumed with `play()` plays on past its end, as before.

**Find:** a page that pauses a play of an annotation and resumes it, and relies on playback going on past the annotation:

```bash
grep -rnE "daw-annotation-track|playActive|togglePlayPause|\.pause\(\)|daw-play-pause-button|daw-keyboard-shortcuts" src
```

It concerns a page with a `<daw-annotation-track>` without `continuous-play`: a click or Enter on a box or a list row plays an annotation with no `playActive` in the page's code, and Space (`<daw-keyboard-shortcuts playback>`), `togglePlayPause()` and the Play button pause and resume it.

**Replace with:** to play past annotations, set `continuous-play` on the `<daw-annotation-track>`. To resume past one paused play only, end the play of the annotation first: `editor.seekTo(editor.currentTime)` (a seek to where the cursor is ends it too), then `editor.play()`.

### While paused, the playing annotation's mark follows the cursor

While the editor is paused, the class `playing` and `aria-current="true"` of an annotation's box and list row are on the annotation the cursor is in, and in a gap no annotation has them. A `seekTo()` or a click on the timeline moved them already; now a new selection does, whose start is the cursor, and so does an edit of the annotations. An edge that is being dragged counts from its release, while paused and while playing; before, the mark followed the pointer. The list scrolls to the marked row, as during playback. Stopped, there is no mark (before, a seek while stopped set one). The React editor does the same.

**Find:**

```bash
grep -rnE "aria-current|\.playing" src
```

**Replace with:** nothing to change for a page that shows where the cursor is.

### An annotation's end edited while it plays moves the end of the play

A play of an annotation (`playActive()`, or a click or Enter on a box or a list row, with the track's `continuous-play` off) ends where the annotation ends now: moved during the play (an attribute or property of its `<daw-annotation>`, an edge drag at its release, a boundary key, a linked neighbour), playback goes on and ends there: nothing starts again, no count-in is played, and there is no `daw-stop` or `daw-play`. An end at the playhead or behind it stops playback at once, with one `daw-stop`, and the cursor returns to the annotation's start. An annotation removed during its play leaves the play the last end it had. A play that is still starting reads the end when it starts, and does not start when that end is at or before its start. Before, the play stopped at the end the annotation had when it started. The React editor does the same.

**Find:** a page that edits annotations during playback:

```bash
grep -rnE "daw-annotation|playActive" src
```

**Replace with:** nothing to change. To play a range whatever happens to the annotation: `editor.play(annotation.start, annotation.end)`.

### The tempos and time signatures belong to the arrangement

`editor.arrangement.musicalTime` is every tempo and time signature, with or without an adapter, and `editor.arrangement.setMusicalTime({ tempos, meters })` replaces them. Every place in the lists is a `beat`. `bpm`, `timeSignature` and `meterEntries` of the editor read and set those of the arrangement it plays. The adapter is told what to play and is asked for nothing.

- **`adapter.transport.setTempo()`, `removeTempo()`, `clearTempos()`, `setMeter()`, `removeMeter()` and `clearMeters()` throw** while the editor plays the adapter. Before, the transport played the clips at their new places while the editor drew them at the old ones.
- **What the page set on an adapter before the editor took it is replaced,** with a warning when it differs: `new NativePlayoutAdapter(audioContext, { tempo: 100 })` plays at the arrangement's tempo, 120 when it has none. Before, an editor without a `bpm` set 120 on the adapter, and one with it the `bpm`.
- **The Tone.js adapter plays several tempos and ramps.** Before, a tempo at a tick threw.
- **On the Tone.js adapter, `Tone.getTransport()` runs at the arrangement's tempos and first time signature,** so what the page schedules on it in beats is on the beats of the clips. Before, it stayed at 120 bpm. A `bpm` the page writes there is put back, with a warning, and so is a place it moves the Transport to, or a loop it turns on there, during a play; `createToneAdapter({ ppqn: 960 })` sets its `PPQ` too, when nothing is on it yet ([Your own Tone.js parts beside the clips](https://naomiaro.github.io/waveform-playlist/docs/framework-agnostic/engine#your-own-tonejs-parts-beside-the-clips)).
- **On the Tone.js adapter, a play with an end is heard to its end.** It stopped up to 0.1 s early.
- **An editor that is inserted again, also with a new adapter, has every tempo and time signature it had.** Before, the new adapter had only the editor's `bpm`, and 4/4.
- **`bpm` is the tempo of the arrangement the editor plays,** and the editor keeps none of its own. Setting it, with or without an adapter, sets the tempo of the arrangement there is, and moves the clips placed by beats to their beats at it, those whose audio is still loading too. An arrangement you hand in (`editor.arrangement = …`) keeps its own tempo, or plays at 120 when it has none, also with a `bpm` attribute on the editor: one made at 140 bpm in `<daw-editor bpm="100">` plays and is drawn at 140. Before, it was drawn at 140 and the native adapter played it at 100. To play it at another tempo, set `editor.bpm` after handing it in. Of values set before `<daw-editor>` is defined, the arrangement keeps its own whatever the order: set `editor.bpm` once the element is defined.
- **`editor.bpm` reads the tempo in use** (the first, when there are several), whoever set it; the attribute keeps the page's text. Several tempos refuse a `bpm`, with a warning. Before, it was the number asked for, and did not follow `editor.engine.setTempo()`, and each new engine went back to it. Removing the attribute sets 120.
- **`timeSignature` and `meterEntries` reach the adapter,** and are the arrangement's in the same way: an arrangement you hand in is drawn and counted in its own time signatures, or in 4/4. The metronome and the count-in of the native transport count in the meter the ruler shows. Before, they were drawn only, and the page set the meter on the transport as well.
- `timeSignature` reads the first time signature of the timeline, and `meterEntries` the list when there are several, else `undefined`. While there are several, setting `timeSignature` is ignored with a warning, as `bpm` is with several tempos. `meterEntries = null` leaves the first one as the only one. To go from several to 6/4, clear the list first (`editor.meterEntries = null; editor.timeSignature = [6, 4]`), or set a list of one. Before, a `timeSignature` set beside a list was kept, and applied when the list was cleared.
- **An adapter that throws on a tempo while the editor starts** is an error: one `daw-error` with `operation: 'engine'`, and no engine. `ready()` rejects and nothing plays. The tracks and their tempos stay. Set another `adapter`, or call `editor.ready()` to try the same one again.
- An annotation edge that is held while the time signature changes goes back, as it does when the tempo changes.

An adapter of your own needs none of `setTempo`, `setMeter`, `ticksToSeconds`, `secondsToTicks`, `secondsToTicksExact` and `previewTempo` any more, and no `ppqn` ("The song is counted in beats" above); one that uses the tempo itself has the optional `setMusicalTime(time)` ([React's upgrade guide](https://naomiaro.github.io/waveform-playlist/docs/react/upgrading) has the replacement of each).

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "daw-editor|\.arrangement *=|setTempo|clearTempos|setMeter|clearMeters|timeSignature|meterEntries|NativePlayoutAdapter\(|\.bpm *=([^=]|$)|setAttribute\(['\"]bpm" .
```

**Replace with:** set each once, on the editor or its arrangement. A page that hands in an arrangement and wants it at a `bpm` of its own sets `editor.bpm` (and `editor.timeSignature`) after `editor.arrangement = …`. Several tempos go into one call:

```javascript
// Before
adapter.transport.clearTempos();
adapter.transport.setTempo(100, 0);
adapter.transport.setTempo(80, 7680);
adapter.transport.setMeter(3, 4);
editor.timeSignature = [3, 4];

// After
editor.arrangement.setMusicalTime({
  tempos: [
    { beat: 0, bpm: 100 },
    { beat: 8, bpm: 80 }, // tick 7680 of the native transport, which counts 960 to a beat
  ],
  meters: [{ beat: 0, numerator: 3, denominator: 4 }],
});
```

### The tempo changes only while nothing plays

While the editor plays, waits to play (`isStarting`, a count-in) or records, until the take is saved, another `bpm` is ignored with a warning and `editor.bpm` still reads the tempo in use; `editor.arrangement.setMusicalTime()` and `editor.engine.setTempo()` throw an `Error`. Nothing has changed then. After a take the first event in which it can change is `daw-recording-clip-add`, not `daw-recording-complete`; `await editor.stopRecording()` waits for it too. `timeSignature` and `meterEntries` are accepted at any time. Before, the tempo changed at once: on the Tone.js adapter every clip that sounded jumped to its new place, which skipped or repeated beats and could click; on the native one it fell silent until the next clip began. It may come back once audio can be stretched ([#1384](https://github.com/naomiaro/waveform-playlist/issues/1384)). Tempos and ramps set before Play are played through.

At rest the paused or stopped cursor, the place a Stop returns to and the selection now keep their beats, as the loop and the clips placed by beats do. Before, they kept their seconds, so Play after a pause went on from another beat. The React editor does the same.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "\.bpm *=([^=]|$)|setAttribute\(['\"]bpm|setTempo\(|setMusicalTime\(" .
```

**Replace with:** pause, set the tempo and play again, or make the tempo control unavailable between `daw-starting` or `daw-play` and `daw-pause` or `daw-stop`:

```javascript
// Before
editor.bpm = 140;

// After
editor.pause();
editor.bpm = 140;
await editor.play(); // from the same beat
```

Code that seeks after a tempo change to put the cursor back on its beat goes. A page that loads a MIDI file into an editor with no tracks stops first, `editor.stop()`: while the editor plays it cannot take another tempo, and `loadMidi()` rejects then.

### Audio clips stay where they are when the tempo changes in `scale-mode="temporal"`

A new `bpm` moved every clip, so that it stayed on its beat. With `timeline-axis="time"`, the default, audio clips now keep their place in seconds; with `timeline-axis="beats"` they stay on their beats as before, and MIDI clips do on both. The new `timebase` attribute of `<daw-track>` (`'seconds'` or `'beats'`; also in `addTrack()` and `updateTrack()`, and the `timebase` property) decides for one track, whatever the `timeline-axis`. Changing either moves nothing: the next tempo change goes by it. The entries of `editor.tracks` have a `timebase` field, `null` when the track does not say; it is required in the types `TrackDescriptor` and `TrackWithId`.

On a track placed by beats (every MIDI track) only the beats count: a clip given to `editor.arrangement.updateTrack()` or `setTracks()` with another `start` and the `startBeat` it had stays where it was, with a warning in development. Leave its `startBeat` out, or call `editor.arrangement.moveClip(clipId, delta)`. `editor.updateClip(id, { start })` and a clip element's `start` move it.

**Find:** pages that change the tempo, their tracks, and tracks given back with changed clips:

```bash
grep -rnE --exclude-dir=node_modules "\.bpm\s*=([^=]|$)|setAttribute\(['\"]bpm|\.setTempo\(|setMusicalTime\(|arrangement\.(updateTrack|setTracks)\(|<daw-track" .
```

**Replace with:** nothing, when the audio is to stay. For audio that is to follow the tempo:

```html
<!-- Before -->
<daw-track src="/audio/loop.wav"></daw-track>

<!-- After -->
<daw-track src="/audio/loop.wav" timebase="beats"></daw-track>
```

### Beat-based annotations are where the clips are when the timeline has several tempos

An annotation with `start-beat` and `end-beat` takes its `start` and `end` from the tempos of the arrangement, as the clips do. After `editor.engine.setTempo(60, 1)` at 120 bpm, one on beats 4 to 6 is at 3.5 to 5.5 s, where a clip on beat 4 is. Before, the editor counted every tick at `editor.bpm`, the first tempo: the annotation stayed at 2 to 3 s, in its lane, in the list and when it was played. An edge drag and the boundary keys use the same tempos, so the edge stays under the pointer. The React editor does the same.

With one tempo nothing changes. What else the editor draws and snaps follows the same tempos (the next entry). It needs no engine: before the first `adapter`, and while the editor is moved in the page, the annotations follow the tempos of the arrangement and can be edited too.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "start-beat|startBeat|setTempo\(" .
```

**Replace with:** code of yours that corrects the annotations' times after a tempo set at a tick goes.

### `scale-mode="beats"` follows every tempo of the song

The bars-and-beats view, and a musical `snap-to` in both views, now use the tempos of the arrangement: those of `editor.arrangement.setMusicalTime()`, of `editor.engine.setTempo()` and of a MIDI file. Clips, notes, waveforms, spectrograms, annotations, the selection and the playhead are on their beats after a tempo change, and a clip dragged over one is drawn at the width it will have at the drop. Before, all of them were placed by the first tempo alone, unless the page set `secondsToTicks` and `ticksToSeconds`, which are removed ("The song is counted in beats" above has the replacement).

**Find:** code that lines something up with a clip after a tempo change:

```bash
grep -rnE --exclude-dir=node_modules "scale-mode|scaleMode|setTempo\(" .
```

**Replace with:** nothing to change; a correction of the drawing goes.

### MIDI notes are in quarter notes: `startBeat` and `durationBeats`

A note said when it sounds in seconds, `time` and `duration`. It now says it in quarter notes, counted from where the notes of its clip begin. This holds for `midiNotes` of `<daw-midi-clip>`, `addClip()` and `updateClip()`, and for `addTrack({ midi: { notes } })`. How long a note sounds follows from the tempos of the song, so notes stay on their beats when the tempo changes. In 0.0.40 they kept their seconds.

A MIDI clip keeps its beats too: after a tempo change, or moved to a stretch with another tempo, it has another length in seconds. Without a `duration` it ends with its last note, and is at least one quarter note long; it was at least 1 s.

**Find:** the notes your page makes, saves or reads. Notes with `time` and no `startBeat` are left out, with one warning for all of them.

```bash
grep -rnE --exclude-dir=node_modules "midiNotes|MidiNoteData|notes:|durationBeats|velocity:" .
```

**Replace with:** at one tempo, beats are `seconds * bpm / 60`, with the tempo the notes were timed at:

```js
// Before
clipEl.midiNotes = [{ midi: 60, name: 'C4', time: 1, duration: 0.5, velocity: 0.8 }];

// After, at 120 bpm
clipEl.midiNotes = [{ midi: 60, name: 'C4', startBeat: 2, durationBeats: 1, velocity: 0.8 }];
```

### `loadMidi()` gives the song the tempos of the file itself

An editor with no tracks takes the tempos and the time signatures of the file, each only if it has set none. `bpm`, `timeSignature` and `meterEntries` set them, also to 120 and 4/4: with `bpm="90"` the song stays at 90 and takes a 7/8. Removing a `bpm` that was another tempo sets 120 too. A file with no notes adds no track, and its tempos are taken by the same rule; tracks still waiting to enter count as tracks. A song with tracks keeps its own. The notes follow the song: a file made at 90 bpm plays at 120 in a song at 120.

- The result is `{ trackIds, musicalTime, durationBeats, name }`. `musicalTime` holds every tempo and time signature of the file, in beats from its beginning, in place of `bpm` and `timeSignature`, and an empty list means the file has none. `durationBeats` is in quarter notes, in place of `duration`.
- The call is one undo step for the tracks and, when the song takes the tempos, one before it for those. The first Undo takes the tracks out, also while the editor plays; the next one waits until it does not (the next entry). `{ undoable: false }` makes none.
- `options.musicalTime` changes what the song takes: `'replace'` takes both in any song (120 bpm or 4/4 where the file has none), `'region'` only where the file plays, up to the end of the bar its last note ends in, `'keep'` neither, and `'ifUnset'` is the default. Left out, a console warning says so when the file sets a tempo where a song with tracks has another; `'ifUnset'` or `'keep'` leaves the warning out.
- When the song would take another tempo than it has (120 when none is set) while the editor plays or records, the call rejects and adds nothing. A load that fails or is aborted puts the tempos back.
- It needs `@dawcore/midi` 0.0.8.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "loadMidi\(" .
```

**Replace with:** the call alone. Code that sets the tempo of the result goes; it would also give a song with tempos of its own those of the file:

```js
// Before
const result = await editor.loadMidi(file);
editor.stop();
editor.bpm = result.bpm;
editor.timeSignature = result.timeSignature;

// After
await editor.loadMidi(file);
```

For the first tempo of a file: `result.musicalTime.tempos[0]?.bpm ?? 120`. To load a file into an empty editor at a tempo of your own, set `editor.bpm` first.

### An undo can wait until playback stops

`editor.arrangement.setMusicalTime(time, { undoable: true })` is an undo step, and `loadMidi()` can make one; a `bpm` set on the editor is none, as before. The tempo changes only while nothing plays, so `editor.canUndo` is `false` during playback and a take while the next undo would bring back another tempo, and `true` again after. The same holds for `canRedo`. `undo()` and the undo key do nothing then. A tempo set without a step takes the tempo steps out of the history, or only the last one when it is the tempo that step replaced.

**Find:** a page that reads `canUndo` only when something was edited:

```bash
grep -rnwE --exclude-dir=node_modules "canUndo|canRedo" .
```

**Replace with:** a read after each change the arrangement tells of: `editor.arrangement.subscribe(updateButtons)`. It also calls when playback starts or stops while the next undo or redo is one of the tempo.

### `<daw-piano-roll>` takes `pixelAtBeat`

For a page that makes the element itself. A note's place depends on the tempos under its clip, so the element is told where the beats are: `pixelAtBeat`, a function from a beat of `midiNotes` to a pixel counted from the clip's left edge, replaces `samplesPerPixel`, `sampleRate` (and their attributes `samples-per-pixel` and `sample-rate`) and `clipOffsetSeconds`. Without it no notes are drawn.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "daw-piano-roll|clipOffsetSeconds" .
```

**Replace with:** at one tempo, a beat is always as wide:

```js
// Before
roll.samplesPerPixel = 1024;
roll.sampleRate = 48000;
roll.clipOffsetSeconds = 0;

// After
const pixelsPerBeat = ((60 / bpm) * 48000) / 1024;
roll.pixelAtBeat = (beat) => beat * pixelsPerBeat;
```

For a clip of an arrangement, core's `beatPixels(clip, axis, songTempoOf(arrangement), clipLeft)` makes one (`axis` is core's `timeAxis.create(…)` or `beatsAxis.create(…)` for the arrangement's tempos, `songTempoOf` is from `@waveform-playlist/engine`, and `clipLeft` is the pixel of the timeline the clip is drawn from). `<daw-spectrogram>` keeps its `clipOffsetSeconds`.

### `TempoInterpolation` is imported from `@waveform-playlist/core`

`@dawcore/transport` does not export the type any more.

**Find:**

```bash
grep -rnw TempoInterpolation src
```

**Replace with:** `import type { TempoInterpolation } from '@waveform-playlist/core';`

### An undo after a `bpm` change brings clips back to their beats

An undo, a redo or an aborted transaction puts each clip that is placed by beats (`timebase`, above) on the beat it had, at the `bpm` there is: such a clip moved away from 2 s at 120 bpm and undone at 140 bpm is at about 1.71 s. Before, it was drawn at 2 s, and the native adapter played it at 1.71 s. The React editor does the same.

**Find:**

```bash
grep -rnwE "undo|redo|abortTransaction" src
```

**Replace with:** code of yours that corrects the clips after such an undo goes.

### A loop stays on its beats when `bpm` changes

A loop set on the engine (`editor.engine.setLoopRegion(2, 2.6)`) moves with its beats when `editor.bpm` or the `bpm` attribute changes: from 2 to 2.6 s at 120 bpm to about 1.71 to 2.23 s at 140 bpm. `editor.engine.getState()` reports the new times, and both adapters play them. Before, the engine kept 2 to 2.6 s; the Tone.js adapter played those, and the native one played the new times until the next Play, which went back to the old ones. The React editor does the same. A tempo cannot be set on the adapter's own `transport` while the editor plays it: `transport.setTempo()` throws.

A loop that is set or switched on while a play with an end runs (a selection, an annotation) no longer loops that play. The next play that has no end and starts before the loop's end loops.

**Find:**

```bash
grep -rnE "setLoopRegion|setLoopEnabled|loopStart|loopEnd" src
```

**Replace with:** code of yours that moves the loop after a tempo change goes. To keep a loop on its seconds, set it again after the change:

```javascript
editor.bpm = 140;
editor.engine.setLoopRegion(2, 2.6);
```

For a loop that is set during a selection or an annotation there is nothing to replace.

### A split at the playhead during playback is where the playhead is drawn

`editor.splitAtPlayhead()` and the S shortcut split where the playhead is drawn and heard, as the React editor does. Before, they split at `editor.currentTime`, which runs ahead of it during playback: by about 0.1 s with the Tone.js adapter. At rest nothing changes.

**Find:** code that moves the split back by that time:

```bash
grep -rnE "splitAtPlayhead|splitClip|lookAhead" src
```

**Replace with:** `editor.splitAtPlayhead()` alone. To split at a time of your own, call `editor.engine.splitClip(clipId, time)`.

### A count-in plays only when Play starts

With `transport.setCountInMode('always')`, a `seekTo()`, a click on the timeline, a new selection, `splitAtPlayhead()`, `continuous-play` switched on and an annotation's end moved during playback go on with no count-in: they change the running play. Before, the editor stopped the engine and played it again for a `seekTo()`, a click on the timeline and `splitAtPlayhead()`, so each of these played the count-in in the middle of playback (a new selection, `continuous-play` and a moved end did not change the running play: see their entries). A `play()`, and a click or Enter on another annotation, are plays, and count in. A seek or a selection during the count-in starts the count-in again and then plays from the new place. The end of an annotation moved during the count-in lets it go on. The React editor does the same.

`splitAtPlayhead()` leaves playback alone: the split track goes on with its two clips, and the end of a bounded play stays. Before, a split took that end away.

With the Tone.js adapter, install `@waveform-playlist/playout` 15 or later: an earlier one is stopped and started again, with a gap. **An adapter of your own** gets the optional `setPlayEnd(endTime?)`, which moves the end of the running play or takes it away. Without it the engine stops the adapter and plays it again from the position that is heard, after a seek, a new selection and a moved end: a gap, and for an adapter with a count-in, the count-in.

**Find:** a page that uses the count-in, or an adapter of its own:

```bash
grep -rnE "setCountIn|onPlaybackEnded|PlayoutAdapter" src
```

**Replace with:** nothing to change with the two adapters above. To count in after a seek, stop first: `editor.stop()`, `editor.seekTo(time)`, `editor.play()`. In an adapter of your own, add `setPlayEnd` (`packages/engine/README.md`, "PlayoutAdapter").

### Switching `continuous-play` on during a play of an annotation drops its end

Switching `continuous-play` on on a `<daw-annotation-track>` while `<daw-editor>` is playing an annotation from that track now drops the annotation's end, and playback goes on past it, matching the React editor. It also ends the annotation play: pausing, switching `continuous-play` off and pressing Play afterwards runs as a plain play with no end, and Stop returns the cursor to where the play began. A play that is still starting when it is switched on (the first play waits for the audio context) starts with no end. Switching `continuous-play` off during playback leaves audio and any running play untouched, and switching it on during any other play (plain, selection, or another track's annotation) changes nothing. An annotation whose range is the highlighted selection (it starts in the selection and ends at its end) is a play of the selection, and keeps its end. Before, an annotation that was playing kept its end while it played on.

**Find:** a page that sets `continuous-play` on a `<daw-annotation-track>` during an active annotation play and relies on the running play still stopping at that annotation's end:

```bash
grep -rnE "continuousPlay|continuous-play" src
```

**Replace with:** set `continuous-play` after playback stops (for example in a `daw-stop` listener) if you want the current annotation play to finish at its end before continuous play takes effect.

### `exportAudio()` runs on until its effects are quiet

With an effect that is heard (on the master chain or on an audible track, and not bypassed) and no `duration`, the buffer now runs on after the last clip until the output is quiet, about -90 dBFS, at most 60 s. Before, it ended with the last clip and cut off a reverb or delay that was still ringing. Without effects, or with a `duration`, the length is as before. A `duration` that is refused now says `duration must be a finite number of seconds above 0, got …` (it said `nothing to render`), in a `TypeError`; a length of less than half a sample is refused with `nothing to render` (it was the browser's `NotSupportedError`).

**Find:** `grep -rnE "\.exportAudio\(" src`

**Replace with:** nothing, to have the tail; read the length from the buffer (`buffer.duration`). To end with the session as before, pass its length (with a `startTime`, `editor.duration - startTime`):

```js
// Before: ended with the last clip
const buffer = await editor.exportAudio();

// After: the same length, the tail cut off
const buffer = await editor.exportAudio({ duration: editor.duration });
```

### MIDI drums sound shorter on the Tone.js adapter

The kick, tom and cymbal voices play with their own settings, in playback and in the file of `exportAudio()`. In 0.0.40 they played with Tone's defaults. A cymbal's decay is 0.3 s (it was 1.4 s) and its release 0.1 s (it was 0.2 s). The release of a kick or a tom is 0.1 s (it was 1.4 s), and its pitch sweep starts at 6 times the note for a kick and 4 times for a tom (it was 10 times for both). A tom's decay is 0.3 s (it was 0.4 s), and its sweep lasts 0.08 s (it was 0.05 s). Tracks played with a SoundFont are unchanged.

**Replace with:** nothing. For other drum sounds, use a SoundFont.

### A soloed track with nothing to play silences the others on the Tone.js adapter

When the last clip of a soloed track is removed, the other tracks stay silent until its Solo is off, as on the native adapter. In 0.0.40 they sounded, while the Solo button was still on.

**Replace with:** nothing. A page that counts on the old behaviour turns the solo off when it removes the clip.

### `exportAudio()` renders MIDI tracks

On an adapter that renders MIDI (`createToneAdapter()` of `@waveform-playlist/playout`), the buffer now holds the MIDI tracks too, with the SoundFont or the synths that play them, and without a `duration` it runs on until the last note has faded out. Before, they were left out. `NativePlayoutAdapter` plays no MIDI: there they are still left out, and a warning is logged for each.

**Find:** `grep -rnE "\.exportAudio\(" src`

**Replace with:** nothing. For a buffer without the MIDI, mute those tracks for the time of the export; for one that ends with the session, pass its length (`duration: editor.duration`).

### A new selection moves the cursor, and a running play goes on over it

`setSelection()` and the release of a selection drag on the timeline now do what they do in the React editor:

- The cursor (`currentTime`) moves to the selection's start. Before, it stayed where it was.
- **During playback** the play goes on from there: a range plays to its end (with no end while the engine loops), and two equal times go on with no end. Whatever end the running play had (a `play(start, end)`, an annotation's) is gone, and a Stop, or the end of the range, returns the cursor to the selection's start. The page gets `daw-selection` and no `daw-stop`, `daw-play` or `daw-seek`, unless the adapter refuses to play there (`daw-stop` and `daw-error` with `operation: 'play'` come first). Before, playback went on untouched.
- **A play that is still starting** (the audio context) starts over the new selection.
- **While nothing plays**, nothing starts, and a paused editor stays paused (`isPaused`): the next Play starts at the selection's start.

During playback a drag only draws its range: `editor.selection` is the old selection until the release. While nothing plays it is the range drawn so far, as before, and the cursor and `daw-timeupdate` follow its start. `pause()` meanwhile leaves the cursor where it is drawn. A drag that is cancelled (`pointercancel`, and now also the window losing the focus, after which the release does nothing) changes nothing: both go back, and a paused play goes on as before it. A selection the page sets during the drag stays; before, the cancel took it back to the one from before the press. Past the start of the timeline the range is drawn from 0; before, `editor.selection.start` was negative, also after the release. A drag whose range is shorter than 0.1 s is a click where it was pressed, as in the React editor: during playback its range is not drawn, and the release seeks there, with `daw-seek` and no `daw-selection`. Before, every drag past 3 px set a selection.

`setSelection()` also holds its times at 0 or later, and a call is ignored with a warning unless both times are finite numbers. Before, it stored them. A number given as text (an input's `value`) was converted; now it is ignored: pass `Number(value)`.

**Find:** a page that sets the selection and relies on the cursor or the playback staying as they are:

```bash
grep -rnE "\.setSelection\(|daw-selection" src
```

**Replace with:**

```js
// Before: marked a range while playback went on
editor.setSelection(2, 6);

// After: the cursor and a running play go to 2. To keep the cursor while nothing plays:
const cursor = editor.currentTime;
editor.setSelection(2, 6);
editor.seekTo(cursor);
```

This holds for `editor.setSelection(0, 0)`, which clears the selection, too: the cursor goes to 0, and a running play goes on from there. To take the highlight away and stay where you are:

```js
// Before
editor.setSelection(0, 0);

// After, while nothing plays: clear, then put the cursor back
const cursor = editor.currentTime;
editor.setSelection(0, 0);
editor.seekTo(cursor);

// After, while playing: a selection of no length, where the playhead is
editor.setSelection(editor.currentTime, editor.currentTime);
```

After the last one `editor.selection` is an object with two equal times, not `null`.

### The Play button and Space play the highlighted selection

With a range highlighted and looping off, `<daw-play-pause-button>`, Space (`<daw-keyboard-shortcuts playback>`) and `editor.togglePlayPause()` now play that range and stop at its end, as in the React editor. They start at the cursor when it is inside the range (after a Pause there, for example), else at the range's start; a Stop, or the end, returns the cursor to the range's start. This comes before carrying on a paused play of an annotation. Before, they played from the cursor with no end.

With no range highlighted, or with looping on, they play from the cursor as before. `editor.play()` with no arguments still plays from the cursor with no end, also while a range is highlighted. During a take they end it ([entry above](#a-take-cannot-be-paused-starts-only-at-rest-and-ends-with-playback)).

`<daw-play-pause-button>` does this by calling its target's `togglePlayPause()`; a target without that method gets `play()`, as before.

**Find:** a page that sets a selection, or lets the user drag one, and has a Play button or Space:

```bash
grep -rnE "\.setSelection\(|togglePlayPause|daw-play-pause-button|daw-keyboard-shortcuts" src
```

**Replace with:** to play from the cursor while a range is highlighted, call `editor.play()` from a button of your own. To clear the highlight, collapse it: `editor.setSelection(time, time)`.

### A click on an annotation plays it

A click on an annotation's box, or on its row in `<daw-annotation-list>`, selects and plays it, as Enter does and as in the React editor: to the annotation's end, or past it with the track's `continuous-play`. It sends `daw-play`. Before, it selected the annotation and sought to its start (`daw-seek`), and playback started only if it was running already. The browser decides what a click is: a press and a release of the main button on the same box. A right or middle press, a second finger, and a release outside the box play nothing, and neither does Ctrl+click on a Mac, which opens the context menu. A press on an edge handle of an `editable` track does not play. Before the editor can play (`canPlay`), a click or Enter on an annotation does nothing, the selection included.

In the list of an `editable` track, a click in a row's text only places the caret: it neither selects nor plays. Before, the first one selected the row and sought.

**Find:** a page with annotations, or one that listens for `daw-seek` to learn of a click on one:

```bash
grep -rnE "daw-annotation-track|daw-annotation-list|daw-seek" src
```

**Replace with:** `daw-annotation-select` (on the track) says which annotation became the selected one. It fires on a change only, for the keys and `activeAnnotationId` too. A click on the annotation already selected sends `daw-play` alone: read `track.activeAnnotationId` there. To select one without playing it, set `track.activeAnnotationId = id`, and call `editor.seekTo(time)` to move the cursor. A test that dispatches `pointerdown` and `pointerup` on a box itself must now dispatch a `click` too (`box.click()`); a real browser and Playwright's `click()` send it.

### Where Stop returns the cursor: the start of the selection

A play of the highlighted selection (`play(start, end)` or a play of an annotation that starts in the selection and ends at its end) now follows the React editor: a Stop, or its end, returns the cursor to the selection's start. Before, it returned to where that play started, also when that was part-way into the selection.

**Find:** a page that reads `currentTime` after `daw-stop`, or that plays part of the selection and relies on where the cursor rests:

```bash
grep -rnE "daw-stop|\.play\([^)]+," src
```

**Replace with:** to rest the cursor elsewhere, call `editor.seekTo(time)` after the stop.

### `play()`, `pause()` and `stop()` of `editor.engine` play, pause and stop the editor (#1297)

A page that called them on the engine changed the audio and `isPlaying` only: `pause()` and `play()` sent no event, the playhead went on after a pause and stood still after a play, and `isPaused` stayed `true` after a `stop()`. They now do what the editor's own methods do from there, with one `daw-play`, `daw-pause` or `daw-stop`. Remove code that made up for it, or call the editor's methods.

**Find:** `grep -rnE "engine[!?]?\.(play|pause|stop)\("`

**Replace with:**

```javascript
// Before
editor.engine.pause();
updateMyButton(editor.isPlaying); // no daw-pause came

// After
editor.addEventListener('daw-pause', () => updateMyButton(false));
editor.pause();
```

### A play that waits is shown: `isStarting` and `daw-starting`

Before the first play of a page can sound, the browser's audio context has to start. `<daw-editor>` now says so (#1341): it sends `daw-starting`, and the read-only `isStarting` is `true` until the event that follows: `daw-play` when it sounds; `daw-stop` when it is stopped or refused, or paused from rest; `daw-pause` when it is paused and took the place of a running or paused play. `isPlaying` stays `false` meanwhile, unless the waiting play took the place of one that ran. `<daw-play-pause-button>` says Pause and cancels the play, `<daw-stop-button>` is available, `<daw-record-button>` is not, and Space and Escape cancel it. Before, the button went on saying Play. A play that has nothing to wait for sends `daw-play` alone, now inside `play()`.

**Find:** controls of your own that follow the editor:

```bash
grep -rnE 'daw-(play|pause|stop)([^-[:alnum:]]|$)|\bisPlaying\b' --include='*.html' --include='*.ts' --include='*.tsx' --include='*.js' --exclude-dir=node_modules .
```

**Replace with:** `editor.isPlaying || editor.isStarting` where a control must treat a waiting play as playback, read again at `daw-starting`:

```js
const button = document.querySelector('#my-play');
const show = () => {
  button.textContent = editor.isPlaying || editor.isStarting ? 'Pause' : 'Play';
};
for (const name of ['daw-starting', 'daw-play', 'daw-pause', 'daw-stop']) {
  editor.addEventListener(name, show);
}
```

### `pause()` and `stop()` send nothing when nothing plays, and other calls that now do what the React editor does

`<daw-editor>` and the two React providers run on one play state (#1341). What a page can notice:

- **`pause()` while nothing plays sends no `daw-pause`, and `stop()` while stopped sends no `daw-stop`,** as an audio element sends no `pause` then. Before, both sent their event. A `stop()` during a take that records without playback still ends the take.
- **A `stop()`, a `pause()`, a `seekTo()` or a `setSelection()` the engine throws on** ends the playback: `daw-stop` when something played, was paused or waited, then `daw-error`, whose `operation` is `'play'` for all but a `seekTo()`. Before, `stop()` and `pause()` threw to the caller.
- **A play that waited and is refused** sends `daw-stop` before its `daw-error`, as one that played does.
- **A new Play during a play, when the audio context has to start again,** silences the old play at once. Before, the old one went on until the new one began.
- **`seekTo()` before there is an engine** moves the playhead. Before, it was ignored with a warning.
- **`play(3, 3)` while stopped,** an end at the start, moves the playhead to 3 and sends nothing. Before, it sent `daw-play` and `daw-stop`.
- **The promise of `play()`** resolves when no play waits any more. A play that takes its place is waited for too.
- **What a listener of the page asks for is told after what it was told of.** A `stop()` in a `daw-timeupdate` listener sends its `daw-stop` after the event of the change the listener heard of, so the last event says where the editor is.
- **A pause of a paused annotation play that was being resumed** keeps the annotation's end: the next Play still stops there.

**Find:**

```bash
grep -rnE 'daw-(pause|stop)([^-[:alnum:]]|$)|\.(pause|stop|seekTo)\(' --include='*.html' --include='*.ts' --include='*.tsx' --include='*.js' --exclude-dir=node_modules .
```

**Replace with:** code that must run whether or not something played goes after the call, not in the listener:

```js
// Before: relied on daw-stop also when nothing played
editor.addEventListener('daw-stop', resetMyDisplay);
editor.stop();

// After
editor.addEventListener('daw-stop', resetMyDisplay);
editor.stop();
resetMyDisplay();
```

### A Stop or a Pause cancels a play that is still starting

`play()` and `playActive()` start the audio after the audio context has resumed. A `stop()` or a `pause()` before that now cancels the play, and a newer `play()` replaces it, as in the React editor: the cancelled play starts nothing, sends no `daw-play`, and its promise resolves. A `seekTo()`, a click on the timeline or a new selection moves the play that is starting: it starts at the new place (with no end after a seek or a click). Before, it started all the same, after the Stop and at the old place. The cursor (`currentTime`) is at the play's start as soon as the play is asked for, not only once the audio starts: a Pause leaves it there, a Stop returns it to where a Stop during the play would, and a newer `play()` with no start of its own goes on from there. A play that is refused leaves it there too, also one asked for during another play, which ends. `play()` with a start that is not a finite number, or an end that is `NaN`, warns and does nothing; before, it reached the adapter.

`play()` with no arguments while the editor plays goes on from the playhead, with no end, as in the React editor. Before, it started again where the running play had begun.

The playing annotation's `aria-current` (and its row's) is there only while the editor plays or is paused: a Stop or a refused play removes it. Before, a seek while playback was stopped set it too.

When the adapter refuses to go on after a seek or a new selection, playback ends like any refused play: `daw-stop`, then `daw-error` (`operation: 'seek'` after a seek, else `'play'`), with the cursor where the play was to go on; a new selection then sends its `daw-selection`. A paused play whose resume is refused sends `daw-stop` too, and `isPaused` is then `false`. Before, a refused click on the timeline sent neither, a refused `seekTo()` sent no `daw-stop`, and `splitAtPlayhead()`, which stopped and started playback, threw. A split no longer does.

**Find:** a page that calls `stop()`, `pause()` or a second `play()` right after `play()` without waiting for it:

```bash
grep -rnE "\.(play|playActive|pause|stop)\(" src
```

**Replace with:** `await editor.play()` before a `pause()` that is meant to pause a play that has begun.

### A scroll that starts on a slider leaves its value; a tap sets it at the release

On a touch screen, a vertical scroll that starts on `<daw-volume-slider>` or `<daw-pan-slider>`, in the strip or on its own, scrolls the page and leaves the value as it was: no `input` event reaches a listener on the slider or on anything that holds it, no undo step is made and the track is not selected. The value used to jump to where the finger landed. A tap sets the value at the release, and a horizontal drag from its first 10 px on; both set it as soon as the finger landed. The mouse, a pen and the keyboard are as before. The sliders of a parameter panel of `@dawcore/wam` and the React editor's do the same.

**Find:** tests that touch a slider, and range inputs of your own, in a custom controls row for example:

```bash
grep -rnE "type['\"]? *[=:,] *\{?[\"']?range|touchscreen|touchStart" --include='*.html' --include='*.ts' --include='*.tsx' --include='*.js' --exclude-dir=node_modules .
```

**Replace with:** nothing to change for the library's sliders. A range input of your own gets the same with core's `followSliderTouch`:

```js
import { SLIDER_TOUCH_ACTION, followSliderTouch } from '@waveform-playlist/core';

range.style.touchAction = SLIDER_TOUCH_ACTION;
range.addEventListener('pointerdown', (event) => followSliderTouch(range, event));
```

### A `<daw-editor>` inside another `<daw-editor>` is ignored

A `<daw-editor>` placed inside another one (a descendant of it, or in a shadow root inside it, such as the render output of a component placed in the editor) is ignored, with a warning: `[dawcore] daw-editor: a <daw-editor> inside another <daw-editor> is ignored: it loads and plays nothing there; place it outside the other editor.` It draws its empty shell: no track rows and no annotation lanes. It keeps its arrangement, which `editor.tracks` lists, as an editor out of the page does. It builds no engine, also when an `adapter` is set, and its `ready()` rejects. Its `<daw-track>` and `<daw-annotation-track>` children enter neither editor. The controls linked to its tracks are unlinked (`:state(unlinked)`, drawn unavailable), the presets of a `<daw-keyboard-shortcuts>` inside it do nothing (its `customShortcuts` still run), `eager-resume` listens for no gesture, `loadFiles()` fails at once (`<daw-editor> is inside another <daw-editor>`), a click on its shell does nothing (no seek, no event), a file dragged onto it with `file-drop` set is refused: it cancels the drag with `dropEffect` `none`, so the browser does not take the file, and nothing loads and no event is sent, and `removeTrack()` and `removeClip()` act at once, with no `daw-track-removed`. Moved out of the other editor, it works again. An editor that had built an engine (an `adapter` set while it was in the page) let go of that adapter when it left its place, as at any removal from the page: set a new `adapter` after moving it out.

Before: an editor nested in another editor's light DOM had its `<daw-track>` and `<daw-annotation-track>` children taken by both editors, which listed and played the same tracks, and a `<daw-track>` or clip element the page moved from the outer editor into the nested one stayed in the outer editor's arrangement. An editor in a shadow root inside another editor worked, and the outer editor refused each of its tracks with the warning of the entry "A `<daw-track>` or `<daw-annotation-track>` outside the editor's light DOM is ignored".

**Find:** run the page and look for the warning above in the console. In the markup, a `<daw-editor>` written inside another:

```bash
grep -roE "<daw-editor([[:space:]>]|$)" --include='*.html' --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.vue' --include='*.svelte' --exclude-dir=node_modules . | cut -d: -f1 | sort | uniq -c | awk '$1 > 1'
```

This lists each file that writes an opening `<daw-editor` tag more than once, with the count (a tag at the end of a line counts; `</daw-editor>` and other tag names do not); check whether one is inside another. It does not find an editor rendered into a shadow root by a component: the warning does.

**Replace with:** place each `<daw-editor>` outside every other editor, side by side in a common parent.

### An emptied `src` stops `<daw-player>` and is reported with `daw-error`

Setting `<daw-player>`'s `src` to `''` (from script, or `setAttribute('src', '')`) after a `src` was set now ends what played: while playing or paused the player sends one `daw-stop`, `isPlaying` and `isPaused` become `false` and the playhead goes to 0, as for a new `src`. The empty source goes to the audio element, which fails to load it: the player warns `[dawcore] <daw-player> failed to load src: …` and sends `daw-error` with `{ operation: 'load', error }`, as for any `src` that fails to load; `daw-ready` does not fire, `duration` is 0, and the ruler no longer shows the old audio's length (it draws as before any audio's metadata). React's `MediaElementProvider` does the same for a track whose `source` is `''` (stops, warns, calls `onError`), and so does `<audio src="">`. An empty `src` set again loads again and fails again, as on `<audio>`. Removing the `src` attribute (or `src = null` / `undefined`) still changes nothing, as on `<audio>`: the audio plays on, and the player keeps its audio across a move.

Before: a playing player went on playing and a paused one stayed paused where it was; nothing was sent, and the transport controls kept their state.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "\.src *= *(''|\"\")|setAttribute\(['\"]src['\"], *(''|\"\")\)" .
```

Check each match that is a `<daw-player>`.

**Replace with:** a page that empties `src` to stop the player changes nothing. A page that empties it and wants the audio to play on keeps its `src` until `daw-ended`. A page that empties it after `stop()` gets the `daw-error` of the empty source: keep the `src`, or expect that `daw-error`.

### `<daw-player>` reports a refused play with `daw-error`, `operation: 'play'`

When the browser refuses a play (autoplay blocked, with no user gesture), `<daw-player>` sends `daw-error` with `{ operation: 'play', error }`, `error` being the browser's error (`NotSupportedError`, `NotAllowedError`). It comes after the `daw-play` of that play and one `daw-stop`; `isPlaying` and `isPaused` are `false` then, and the playhead stays where the play was to start. A play of a `src` that failed to load sends `daw-error` alone. The console warning `[waveform-playlist] MediaElementTrack: play() failed: …` stays. A play cancelled by a pause or a stop before it started (`AbortError`) is not reported. React's `MediaElementProvider` ends the play the same way and calls `onPlayRefused`.

Before: nothing was sent; only the console warning said the play had failed, and a refused resume left the player paused.

**Find:** listeners of `daw-error` on a `<daw-player>` that take every error for a failed load:

```bash
grep -rnE --exclude-dir=node_modules "daw-error" .
```

**Replace with:** read `event.detail.operation`: `'load'` for a `src` that failed to load, `'play'` for a refused play.

```js
// showPressPlayHint and showLoadError are the page's own functions.
player.addEventListener('daw-error', (event) => {
  if (event.detail.operation === 'play') showPressPlayHint();
  else showLoadError(event.detail.error);
});
```

### A `<daw-player>` whose `src` failed to load sends no second `daw-error` when it is moved

A `<daw-player>` whose `src` failed to load (a 404, a file that is not audio, an emptied `src`) no longer loads it again when it is moved in the page (or taken out and put back), and sends no second `daw-error` with `operation: 'load'`, as an `<audio>` sends no new `error` after a move. A `play()` after the move sends `daw-error` with `{ operation: 'play', error }`, a `NotSupportedError`, as the audio element refuses a play of a failed source. Setting `src` again, to the same value too (`setAttribute('src', url)` or `player.src = url`), starts a new load, as on `<audio>`: a play running or paused ends (one `daw-stop`), and the source loads again (`daw-ready`, or `daw-error` with `operation: 'load'` if it fails again).

Before: every move loaded the `src` again and sent a new `daw-error` for it.

**Find:** `daw-error` listeners on a `<daw-player>` that count failed loads, or that expect one after a move:

```bash
grep -rnE --exclude-dir=node_modules "daw-error" .
```

**Replace with:** nothing for most pages. A page that retried a failed `src` by moving the player sets the `src` again instead (`player.setAttribute('src', url)`, the same URL).

### Setting `<daw-player>`'s `src` to the value it has loads it again

Setting `src` to the value it already has (`setAttribute('src', url)` or `player.src = url`, the same URL) now starts a new load, as on `<audio>`, whose `src` attribute starts the load algorithm on every set. A play running or paused ends (one `daw-stop`, the playhead at 0), and the source loads again: `daw-ready` when it loads, `daw-error` with `operation: 'load'` when it fails again. Removing the attribute (`null` / `undefined`) still changes nothing.

Before: setting the value `src` already had did nothing.

**Find:** code that sets a `<daw-player>`'s `src` (or the attribute) on every update, also when the URL has not changed:

```bash
grep -rnE --exclude-dir=node_modules "\.src *=|setAttribute\(['\"]src['\"]" .
```

**Replace with:** set `src` only when the URL changes (`if (player.src !== url) player.src = url;`). To retry a failed `src`, set it again.

### A `<daw-player>` whose first `src` is empty sends `daw-error`

A `<daw-player src="">` in the markup, or `src = ''` set on a player that never loaded, now hands the empty source to the audio element, which fails to load it: the player warns `[dawcore] <daw-player> failed to load src: …` and sends `daw-error` with `{ operation: 'load', error }` (a `MediaError` of code 4), as `<audio src="">` fires `error`. A `play()` then sends `daw-error` with `{ operation: 'play', error }`, a `NotSupportedError`. A move after it was reported does not load it or report it again; a move before its error arrived loads it once on the moved player, which reports it then. A player with no `src` attribute sends nothing, as before.

Before: a first `src` of `''` loaded nothing and sent nothing.

**Find:** players written with an empty `src` (`src=""`, or a bare `src`), or given one from script (a tag written over several lines is not found):

```bash
grep -rnE --exclude-dir=node_modules "<daw-player[^>]*[[:space:]]src(=(\"\"|'')|[[:space:]/>]|$)|\.src *= *(''|\"\")|setAttribute\(['\"]src['\"], *(''|\"\")\)" .
```

**Replace with:** leave the `src` attribute out until there is a URL (`<daw-player></daw-player>`), or set the URL itself.

### `<daw-player>`'s `stop()` sends `daw-stop` only, with no `daw-pause` after it

`stop()` while playing, and a new or emptied `src` while playing, send `daw-stop` and no `daw-pause`. Before, the audio element's `pause` event of a `stop()` arrived after the stop, as a task, and the player sent `daw-pause` after its `daw-stop`: a page's own `daw-pause` listener heard a pause of a player that was stopped (the built-in transport buttons ignored it). A pause while playing (`pause()`, a pause button) still sends `daw-pause`. `<daw-editor>` already sent no `daw-pause` on a stop.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "daw-pause" .
```

**Replace with:** a `daw-pause` listener that also ran on a stop of a `<daw-player>` moves that work to a `daw-stop` listener.

### An editor's shortcuts go before the annotation keys of that editor only

The `customShortcuts` of a `<daw-keyboard-shortcuts>`, and its Stop while the editor plays, go before the keys of a focused annotation. Before, that held for every annotation on the page; now it holds for the annotation tracks of the `<daw-editor>` around the element and for the `<daw-annotation-list>`s of those tracks, wherever the lists are (#1170). A page with one editor and the element inside it changes nothing. Otherwise:

- One editor plays and focus is on a selected annotation of another: Escape deselects the annotation and the first editor goes on playing; the next Escape stops it. Before, the first Escape stopped the playing editor and the annotation stayed selected.
- A custom shortcut of one editor on a key that a focused annotation of another uses (an arrow, Enter) does not run. Before, it ran in place of the annotation key.
- A `<daw-keyboard-shortcuts>` outside any `<daw-editor>` goes before no annotation keys. Its `customShortcuts` still run on a key that no focused annotation uses. Likewise, no shortcuts go before the keys of a list whose track is outside any editor.

The shortcuts still listen on the whole page. The React editor does the same.

**Find:** a page with more than one editor, or with the element outside its editor:

```bash
grep -rnE "<daw-keyboard-shortcuts|customShortcuts" src
```

**Replace with:** put the `<daw-keyboard-shortcuts>` inside the `<daw-editor>` whose annotations its shortcuts should go before. A shortcut that should go before the annotation keys of several editors stays in one element (every element listens on the whole page, so the same shortcut in two elements runs twice), and the page reserves its key in each other editor with core's `registerShortcutsFirst`:

```js
import { matchesKeyBinding, registerShortcutsFirst } from '@waveform-playlist/core';

const shortcut = { key: 'ArrowRight', action: nextScene };
editorA.querySelector('daw-keyboard-shortcuts').customShortcuts = [shortcut];
// Editor B's annotations leave the key alone, and the shortcut in A runs once.
// The returned function ends it.
const release = registerShortcutsFirst(editorB, (event) => matchesKeyBinding(event, shortcut));
```

### Escape in a list row's text field has its default prevented

Escape in the text field of a `<daw-annotation-list>` row cancels the edit, and its `keydown` event now has its default prevented (`event.defaultPrevented`), as Enter's there and as in the React list. Before, only its propagation was stopped. So a list inside an open modal `<dialog>` no longer closes the dialog with the Escape that leaves the field, also when nothing was edited: the next Escape closes it. A capturing listener of the page that reads `defaultPrevented` after the key now finds it `true`.

### Enter and Escape of an input method do not end an annotation edit (#1292)

While an input method (Japanese, Chinese, Korean and others) is composing text in a row of `<daw-annotation-list>`, Enter confirms the composed text and Escape cancels it, and the edit goes on. Before, Enter also committed the edit and Escape also cancelled it. Nothing to change in a page.

### While nothing plays, `editor.engine.getCurrentTime()` is the editor's position (#1296)

After `editor.arrangement = other`, `editor.currentTime` was 0 and `editor.engine.getCurrentTime()` still gave the position in the last arrangement. With the Tone.js adapter, which has one transport for the page, an editor at rest gave the position of another editor that played. Both now give the cursor, and `editor.engine.pause()` while nothing plays leaves it where it is. During playback nothing changes.

While a page plays the adapter's own transport (`adapter.transport.play()` of the native adapter, `getTransport().start()` of Tone.js), nothing plays for the editor: `editor.engine.getCurrentTime()` gives the cursor, not where that transport is.

**Find:** reads of the engine's position, and a page that moves, plays or pauses the adapter's transport itself:

```bash
grep -rnE "engine[^ ]?\.getCurrentTime|[tT]ransport(\(\))?[^ ]?\.(seek|play|pause|start|seconds|position)" src
```

**Replace with:** `editor.seekTo(time)`, which moves the cursor, the engine and the adapter, and `editor.play()` and `editor.pause()`. A page that goes on playing the transport itself reads its position there: `adapter.transport.getCurrentTime()` of the native adapter, `getTransport().seconds` of Tone.js.

### A held Enter presses Play/Pause, Record, Mute and Solo once

An Enter held on `<daw-play-pause-button>`, `<daw-mute-button>` or `<daw-solo-button>` pressed it again at every repeat of the key: playback started and paused, and the track was muted and unmuted, for as long as the key was down. An Enter held on `<daw-record-button>` with no track selected wrote a console warning per repeat. One press is one click now, however long the key is held. The buttons whose repeat is a step (`<daw-move-track-button>`) still repeat.

Nothing to change in a page. For a button of your own whose repeat does harm, `@waveform-playlist/core` has the rule: `button.addEventListener('keydown', ignoreHeldEnter)`.

### `<daw-annotation-list>` scrolls itself and not the page

When an annotation is selected, or playback moves on to the next one, the list scrolls to its row. Before, the page scrolled as well, which put the list in the middle of the window and could move the timeline out of it. Now the page stays where it is, as with the React list. Only a newly selected row that has the focus and is partly or wholly out of the window brings the page along, as after an arrow key in the list. With `overflow-y: visible` set on it the list is no scroll box: the nearest one around it is scrolled, or the page.

**Find:** a page that counts on the list coming into view:

```bash
grep -rn "<daw-annotation-list" src
```

**Replace with:** nothing for most pages. To bring the list into view on a selection, scroll to it yourself:

```js
const track = document.querySelector('daw-annotation-track');
const list = document.querySelector('daw-annotation-list');
track.addEventListener('daw-annotation-select', (event) => {
  if (event.detail.annotation) list.scrollIntoView({ block: 'nearest' });
});
```

### From 0.0.39 to 0.0.40

The changes since 0.0.39.

### Install `@waveform-playlist/engine` 15

`@dawcore/components` now imports `takeRefusal` from `@waveform-playlist/engine` and reads `arrangement.canPlay`, which engine 14 does not have: its peer range is `>=15.0.0 <16.0.0-0`, and engine 14 is outside it.

**Find:**

```bash
grep -n '"@waveform-playlist/engine"' package.json
```

**Replace with:** `npm install @waveform-playlist/engine@15`.

### `play()` does nothing before the first ready: `canPlay` and `daw-ready` on `<daw-editor>`

`<daw-editor>` has a first ready, as the React `WebAudioProvider` has. It is the arrangement's own (engine's `arrangement.canPlay`, which the React provider reads too): the first time an engine is built, no source is pending and no track is on its way. The editor waits for `<daw-track>` elements in it that have not registered yet, tracks `addTrack()`, `loadFiles()` or a drop queued, and the tracks of a `loadMidi()` in progress. A `<daw-track>` whose element is not defined is not counted (`@dawcore/components` defines `<daw-track>` before `<daw-editor>`, so the order of the import and the markup does not matter); a `<daw-clip>` added to a track that has already entered is an edit: the editor does not hold for it before it registers (its audio is then a source, waited for like any other while the first ready has not come). It fires `daw-ready` then, and the new read-only `canPlay` becomes `true`. Each editor fires it once for each arrangement it plays, as the React provider calls `onReady` once per mount for each: also, once its engine is built, for an arrangement another editor made ready. A swap of `editor.arrangement` fires the new `daw-arrangement-change` once it is done. An arrangement swapped in has its own first ready: `canPlay` is `false` while it loads, until its `daw-ready` (already `true` when it has nothing to load, with `daw-ready` right after); one swapped back in after this editor fired `daw-ready` for it is ready at once, with no second `daw-ready`. Before the first ready, `play()` does nothing and queues nothing, also from Space, `togglePlayPause()` and an annotation's play: before, it played whatever had loaded. A development build warns once per arrangement (`[dawcore] play() was called before the editor was ready and did nothing`). With neither an adapter nor an engine, `play()` still fires `daw-error` with the missing-adapter error. `<daw-play-pause-button>` is unavailable (`aria-disabled="true"`, `:state(unavailable)`) until it, except during a take (a press pauses or resumes the take), becomes available at `daw-ready`, and follows a swap through `daw-arrangement-change`.

**Find:** a `play()` made while tracks load (at page load, or right after adding tracks to a new editor), and tests that click Play before the audio has loaded:

```bash
grep -rnE "\.play\(|togglePlayPause\(|daw-play-pause-button" --exclude-dir=node_modules .
```

**Replace with:** wait for the ready before playing:

```js
// Before
editor.play();

// After
if (editor.canPlay) editor.play();
else editor.addEventListener('daw-ready', () => editor.play(), { once: true });
```

A Playwright test that clicks the inner button (`daw-play-pause-button button`, or `getByRole('button', { name: 'Play' })`) waits for it to be available; a click on the host element does not. The snippet is for the first load: after a move that let the adapter go, set the new adapter before playing (no `daw-ready` follows it).

### `startRecording()` waits for the first ready, and refuses what the React hook refuses

`startRecording()` before the first ready is refused with a `daw-recording-error` (`Cannot start recording: the playlist is not ready yet. …`); before, the take started, and an overdub played the tracks that had loaded. `<daw-record-button>` is unavailable (`aria-disabled="true"`, `:state(unavailable)`) until then, except during a take. The editor now refuses a start with engine's `takeRefusal`, the rule of React's `useIntegratedRecording`, so it also refuses a track the arrangement does not hold and a track holding a clip whose audio is still loading or failed (before, the take started), each with a `daw-recording-error`. The message for a MIDI track is now `Cannot start recording: "<name>" is a MIDI track. Select or create an audio track first.` (before, `Cannot record onto MIDI track "<name>": a recording is audio. Select or create an audio track first.`).

**Find:** a `startRecording()` made at page load, and code that matches the old MIDI message:

```bash
grep -rnE "startRecording\(|Cannot record onto MIDI track|daw-record-button" --exclude-dir=node_modules .
```

**Replace with:** start the take once the editor is ready, and match the new message:

```js
// Before
editor.startRecording(stream);

// After
if (editor.canPlay) editor.startRecording(stream);
else editor.addEventListener('daw-ready', () => editor.startRecording(stream), { once: true });
```

### A track that a removal ends before it entered says "before the track entered"

A track queued by `addTrack()`, `loadFiles()` or a drop, which the editor's removal from the page ends before it entered, now reports `<daw-editor> was disconnected before the track entered` (it said `before the file entered`): the `addTrack()` rejection, the `error` of the file's `failed` entry in `loadFiles()`' result, and the console warning.

**Find:**

```bash
grep -rn "before the file entered" --exclude-dir=node_modules .
```

**Replace with:** match `before the track entered`.

### Install `@waveform-playlist/core` 14

`@dawcore/components` now needs `@waveform-playlist/core` 14 (its peer range is `>=14.0.0 <15.0.0-0`; it admitted core 13): the ruler, the grid and the visual elements, the snap, the meter and `ppqn` checks, the forced-colours drawing, the loaders' fetches, the waveform bars and piano-roll notes, the drawn sizes, the track controls' texts, the annotation widgets' keys, the warnings' value names, the number readers and the timeline grid import functions core 13 does not have (among them `computeTimeTicks`, `snapSample`, `meterProblem`, `isValidPpqn`, `FORCED_SYSTEM_COLORS`, `fetchPeaksFile`, `barStep`, `drawnPixels`, `DEFAULT_TRACK_CONTROL_TEXT`, `annotationWidgetAction`, `annotationIdAfterChange`, `shownValue`, `numberUnder`, `isGridDrawn` and `recordedClipName`). With core 13 installed the editor's modules cannot import them.

**Find:**

```bash
grep -n '"@waveform-playlist/core"' package.json
```

**Replace with:**

```bash
npm install @dawcore/components @waveform-playlist/core@14
```

### A loading clip dims its body only

A clip whose audio is still loading dims its body (the box and its `.dat` peaks, `.placeholder-body` in the editor's shadow root) by `--daw-placeholder-clip-opacity` (0.5 by default). Its header keeps full opacity: before, the whole clip was dimmed, header included, and its name fell under the 4.5:1 that WCAG 1.4.3 asks for text. The property's value means the same; only the part it applies to changed. The box's `--daw-wave-color` tint starts below the header too: the header of a loading clip sits on the track background, as a loaded clip's does. A clip whose audio failed is drawn as before.

**Find:** tests or screenshots that read the opacity of a loading clip:

```bash
grep -rnE "clip-container\.placeholder|placeholder-clip-opacity" --exclude-dir=node_modules .
```

**Replace with:** read the opacity on `.clip-container.placeholder > .placeholder-body`, not on the container.

### The "is invalid" warnings name a refused string as a string

A warning for a number attribute or property the editor refuses, the warnings of `seekTo`, `timeFormat`, `addTrack`'s `kind`, the adapter's `ppqn` and `<daw-track pan-law>`, and the errors of `loadMidi` and `exportAudio`, name the value with `@waveform-playlist/core`'s `shownValue`, as the engine's and React's messages do: a string as a string, an array by its parts, anything else that is not a number, a string, `null` or `undefined` by its type. Which values are refused is unchanged.

| Value                                            | Before                                                        | After                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `bar-gap="abc"`                                  | `[dawcore] <daw-editor> bar-gap "abc" is invalid — 0 is used` | `[dawcore] <daw-editor> bar-gap the string "abc" is invalid — 0 is used` |
| `editor.updateTrack(id, { volume: {} })`         | `… volume [object Object] is invalid — ignored`               | `… volume a value of type object is invalid — ignored`                   |
| `<daw-spectrogram>`'s `samplesPerPixel = 'wide'` | `… samplesPerPixel wide is invalid — ignored`                 | `… samplesPerPixel the string "wide" is invalid — ignored`               |
| `editor.loadMidi(url, { startTime: '2' })`       | `… startTime must be a non-negative finite number (got 2)`    | `… (got the string "2")`                                                 |
| `editor.seekTo('2')`                             | `[dawcore] seekTo: ignoring non-finite time 2`                | `[dawcore] seekTo: ignoring non-finite time the string "2"`              |
| `track.panLaw = 'Stereo'`                        | `… must be "mono", "stereo" or "auto", got "Stereo"`          | `… got the string "Stereo"`                                              |

**Find:** tests or log filters that match these warnings:

```bash
grep -rnE 'is invalid|(^|[^a-z])got |invalid (sampleRate|format)|non-finite time|is not a (whole|track) |nothing to render' src
```

**Replace with:** the new text, or a match on the subject and `is invalid`, which are unchanged.

### A click frequency that cannot be played makes the default click

This is `@dawcore/transport`'s `Transport`, reached through `new NativePlayoutAdapter(audioContext, options)`. An `accentFrequency` or `normalFrequency` that is not a finite number above 0 makes the default click (1000 Hz accent, 800 Hz normal), with a warning that names the option: `[waveform-playlist] Transport: options.accentFrequency must be a finite number above 0 (Hz), got 0 — 1000 Hz is used`. The adapter is built as before.

| Value                                                  | Before                                            | After                                     |
| ------------------------------------------------------ | ------------------------------------------------- | ----------------------------------------- |
| `0` or a negative number (`-Infinity` too)             | a warning, and the value used (0: a silent click) | the default click, with the warning above |
| `NaN`, `Infinity`, text that is not a number (`'abc'`) | no warning; a click of `NaN` samples              | the default click, with the warning       |
| a numeric string (`'440'`)                             | used as its number, no warning                    | the default click, with the warning       |

**Find:**

```bash
grep -rnE --exclude-dir=node_modules '(accent|normal)Frequency' .
```

**Replace with:** a number of Hz above 0 (`accentFrequency: 440`), or leave the option out for the default.

### `<daw-player>` clamps no playback rate: the audio element decides

`playback-rate` and `playbackRate` (the attribute, the property and `setPlaybackRate()`, text read by HTML's float rules) hand any finite number to the audio element, which decides which rates it plays (`HTMLMediaElement.playbackRate`). In our runs (Playwright's headless Chromium, Firefox and WebKit) Chromium took 0 and 0.0625 to 16, Firefox 0 and every number above 0, and WebKit negative rates too. A rate the element refuses keeps the rate that plays, with a warning, `[waveform-playlist] The audio element refuses playbackRate 20 (…) — it stays at 1.5`, and `playbackRate` reads the rate that plays. Before the audio is set, the rate is kept for it, and reads back as 1 if the element refuses it then.

| Value                                                                     | Before                          | After                                                          |
| ------------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------- |
| below 0.25 or above 4 (`8`, `0.1`)                                        | clamped to 4 or 0.25, a warning | played, when the element takes it                              |
| a rate the element refuses (`20`, `-1` in Chromium)                       | clamped to 4 or 0.25, a warning | the rate that plays is kept, with the warning above            |
| `0`                                                                       | 0.25, a warning                 | 0: the media stays where it is while playing                   |
| text that is no number, `NaN`, infinite, as the attribute or the property | 1, a warning                    | unchanged                                                      |
| the same given to `setPlaybackRate()`                                     | 1, a warning                    | the speed stays, with a warning (as React's `setPlaybackRate`) |
| `setPlaybackRate(null)` or `setPlaybackRate(undefined)`                   | 1, no warning                   | the speed stays, with a warning                                |

**Find:**

```bash
grep -rnE --exclude-dir=node_modules 'playback-rate|playbackRate|setPlaybackRate' .
```

**Replace with:** the rate you mean. To keep the old range, clamp before setting it: `player.playbackRate = Math.min(4, Math.max(0.25, rate))`.

### `timeSignature`, `meterEntries` and `ppqn` refuse a meter that does not work, and the adapter's `ppqn` drops one

The editor checks its meter with `@waveform-playlist/core`'s rule (`meterProblem`, `meterEntriesProblem`), the same rule `@dawcore/transport` and React's `BeatsAndBarsProvider` use. Before, any value was taken and passed on to the ruler, the grid and the snap.

- `editor.timeSignature` takes a whole numerator from 1 to 32 over a power of 2 up to 32, whose beat is a whole number of ticks at `ppqn`. Anything else (`[4, 0]`, `[1.5, 4]`, `[4, 6]`, a value that is not a pair) is ignored with a warning, `[dawcore] daw-editor: timeSignature … ignored: …`, and the meter stays as it was. `null` and `undefined` set 4/4.
- `editor.meterEntries` takes a list whose first entry is at tick 0, whose ticks increase, whose every entry is a meter `timeSignature` would take, and whose every later entry is on a bar line of the meter before it. A list that breaks any of these is ignored with a warning, `[dawcore] daw-editor: meterEntries ignored: …`, and the old list is kept: nothing is sorted or moved. `null`, `undefined` and an empty list clear it, as an empty list did: its first time signature is then the only one.
- Both take a copy: changing the array you set afterwards changes nothing, and reading the property gives the copy, which is not to be changed. They are typed `readonly [number, number]` and `readonly MeterEntry[] | undefined`.
- `ppqn` (the attribute or the property) is also ignored with a warning when the meter cannot use it: a time signature whose beat would not be a whole number of ticks (`[4, 32]` at a ppqn of 4), or a `meterEntries` list with an entry no longer on a bar line.
- The adapter's `ppqn`, which the editor takes when its engine is built (when it is valid), wins over the meter: time signatures that do not fit it are left out, and 4/4 is played, with a warning (`… cannot be counted at the adapter's ppqn … and are left out: …`). A list taken at a `ppqn` of 480 (the attribute) under the Tone adapter's 192, or a list written for 960 under an adapter built with a `ppqn` of 1000, is one way to meet it. Before the first engine the ticks of a list are taken as the adapter's, not converted: a list written for 960 under an adapter at 480 is kept when its ticks are bar lines there too, and a change meant for bar 2 then comes at bar 3, with a warning (`meterEntries were set at ppqn 960 and are counted at ppqn 480, the engine's, …`; before, without one). Write the list in the adapter's ticks, and set `ppqn` to the adapter's before it.
- A meter is checked at the `ppqn` the editor has when it is set: 960, or the `ppqn` attribute, until the editor builds its engine, which it does when it has an adapter and is in the document. Set a `ppqn` equal to the adapter's, or set the adapter on an editor already in the document, before a `meterEntries` list written for it: a list written for the Tone adapter's 192 (a change at tick 768, bar 2) set first is checked at 960, where tick 768 is mid-bar, and is refused. Values set before the element is defined are applied in the order the properties are declared, `ppqn` first and `adapter` after the meter, so set `ppqn` there.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules '\.(timeSignature|meterEntries) *=|ppqn' .
```

**Replace with:** a meter the rule takes. A list from `detectMeterChanges` passes when its `firstBeatTick` puts the first downbeat on a bar line (the beat-map example does). Watch the console for the warnings above.

### `transport.setMeter()` throws off a bar line, and later meter changes keep their bar

This is `@dawcore/transport`'s `Transport` (`adapter.transport` of `NativePlayoutAdapter`), when no engine plays it. While an editor or an engine does, `setMeter()` and `removeMeter()` always throw: set `editor.meterEntries`, or call `arrangement.setMusicalTime()`. `setMeter(numerator, denominator, atTick)` with an `atTick` that is not on a bar line of the meter there now throws and changes nothing; before, it moved the change forward to the next bar line, with a warning. A meter change at or before an existing one (at tick 0 included) and `removeMeter()` keep every later change at its bar number, and its tick follows; before, every later change kept its tick, so its bar number could change (4/4 → 2/4 at tick 0 put a 7/8 at bar 3 at bar 5, with no warning), and one no longer on a bar line moved forward to the next bar line, with a warning (4/4 → 3/4 moved it from bar 3 to bar 4); it now stays at bar 3 in both cases.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules '\.(setMeter|removeMeter)\(' .
```

**Replace with:** an `atTick` from `transport.barToTick(bar)`, and the bar numbers you meant for the later changes, which they now keep:

```js
transport.setMeter(7, 8, transport.barToTick(3)); // the 7/8 starts bar 3
transport.setMeter(3, 4); // the opening meter becomes 3/4; the 7/8 still starts bar 3
```

### A `ppqn` set once the editor has built its engine is ignored, one the adapter's replaces is named, and `createToneAdapter` throws for a `ppqn` that is not a whole number from 1 to 2^53 − 1

The editor builds its engine when it has an adapter and is in the document, and the engine takes the adapter's `ppqn` then, when it is a whole number from 1 to 2^53 − 1; it cannot change it afterwards. In 0.0.39 a `ppqn` set after that (the attribute or the property) changed the editor's own value only, with no warning: the editor converted the tick-based annotations to seconds and drew the ruler, the grid and the beats-mode scale at the new ppqn while the engine and the adapter counted in the old one. Now such a value is ignored with a warning, `[dawcore] daw-editor: ppqn 960 ignored: the engine was built with ppqn 192 and keeps it`: `editor.ppqn` reads the engine's ppqn, and the attribute keeps your text. Removing the attribute asks for 960 and is ignored the same way unless the engine's is 960. A value equal to the engine's is taken without a warning, and before the engine is built (or after the editor has left the document, which disposes it) a `ppqn` is taken as before.

A `ppqn` the page set (the attribute or the property) that a build replaces with the adapter's is now named at that build: `[dawcore] daw-editor: ppqn 480 replaced by the adapter's ppqn 192, which the engine is built with`. In 0.0.39 the replacement was silent. The adapter still decides. A build that keeps the page's value (an adapter with the same `ppqn`, one whose `setPpqn` takes the page's value, one whose `ppqn` is invalid) warns nothing and leaves it the page's, so a later build on an adapter with another `ppqn` names it. After a replacement the editor holds the adapter's `ppqn`, so the next build names nothing. A page that set no `ppqn`, or whose removal of the attribute (which asks for the default) was taken, gets no warning. A refused set or removal (a value that is not a ppqn, or one the engine's ppqn or the meter refuses) changes nothing: the editor keeps its ppqn, and whether that is the page's value. Neither the Tone adapter nor `NativePlayoutAdapter` has `setPpqn`, so under them a page `ppqn` other than the adapter's is named.

An adapter's `ppqn` is checked with core's `isValidPpqn`, so a custom adapter whose `ppqn` is a string of digits (`"960"`) is now ignored with the warning `[dawcore] the adapter's ppqn 960 is not a whole number from 1 to 2^53 - 1; <daw-editor> keeps …` (and one from the engine), and the editor and the engine use the editor's `ppqn`. In 0.0.39 the editor read the string as the number and took it, and the engine, which takes only a number from an adapter, ignored the string with a warning and used the editor's: the same number. Give the adapter a number.

`createToneAdapter({ ppqn })` from `@waveform-playlist/playout` now throws for a `ppqn` that is not a whole number from 1 to 2^53 − 1 (`0`, `1.5`, `NaN`, `2 ** 53`, the string `"960"`), with the rule and the text of `@dawcore/transport`'s `Transport`: `[waveform-playlist] createToneAdapter: ppqn must be a whole number from 1 to 2^53 - 1, got 1.5`. `null` and leaving it out give 192, as before. With 0.0.39 and `@waveform-playlist/playout` 13 the adapter kept any value, and what followed depended on it:

- A string of digits for a whole number from 1 to 2^53 − 1 (`"480"`): the editor read it as the number, the engine ignored the string with a warning and used the editor's, the same number, and the adapter's arithmetic read the string as the number. All three counted at 480, with one warning. It now throws: pass the number.
- A whole number above 2^53 − 1 (`2 ** 53`): the engine took it, while the editor kept its own `ppqn` (the page's, else 960) with a warning, so the editor converted the annotations and drew the ruler and the grid at another ppqn than the engine and the adapter counted in.
- `0`, a negative or fractional number, `NaN`, an infinity, or any other string: the editor and the engine ignored it with a warning each and used the editor's `ppqn` (the page's, else 960), while the adapter converted ticks at the value it kept.

**Find:**

```bash
grep -rn --exclude-dir=node_modules ppqn .
```

**Replace with:** the ticks per quarter note you want, given to the adapter: `createToneAdapter({ ppqn: 960 })`, or `new NativePlayoutAdapter(audioContext, { ppqn: 960 })` (it passes the option to the `Transport`, whose default is 960). A `ppqn` set on the editor is for an editor with no engine yet; to change it later, give the editor a new adapter with that `ppqn` on an editor that is out of the document (removing it from the document disposes the engine and the adapter), then put it back.

### `<daw-grid>` and `<daw-ruler>` draw nothing for a `ppqn` property that is not a whole number from 1 to 2^53 − 1

A page that sets `ppqn` on a `<daw-grid>` or a `<daw-ruler>` itself, outside a `<daw-editor>`, gets no lines, stripes or ticks for a value core's `isValidPpqn` refuses (`0`, a negative or fractional number, `NaN`, an infinity, a whole number above 2^53 − 1). In 0.0.39 both drew at a fractional `ppqn` (`1.5`) and at a whole one above 2^53 − 1. Inside the editor nothing changes: the editor gives them only a `ppqn` it has accepted.

**Find:**

```bash
grep -rnE '(^|[^-])daw-(grid|ruler)([^a-z-]|$)' --exclude-dir=node_modules .
```

**Replace with:** a whole number of ticks per quarter note, the `ppqn` of the editor or adapter the element is drawn for.

### The grid is drawn only with `grid`, in both scale modes; a `<daw-grid>` of your own draws time mode by default

In 0.0.39 `<daw-editor scale-mode="beats">` always drew a grid behind the tracks. Now the editor draws one only with the `grid` attribute (or `editor.grid = true`), in either scale mode: in time mode a line at every tick of the time ruler and no stripes, in beats mode a line at every tick of the beats ruler and a stripe on every other beat (the stripes and their custom property changed too: see the next entry). A page in beats mode without `grid` shows no grid.

While the grid is drawn the track rows are transparent, each clip keeps its `--daw-track-background`, and a selected track's row (and a row being dragged to a new place) is tinted with a new custom property, `--daw-grid-selected-row-background` (default `rgba(99, 199, 95, 0.08)`, the green the rows use without the grid). In 0.0.39 a selected row in beats mode was transparent and only its clips were tinted; `transparent` gives that look. Without the grid the rows have their own background in both modes, as in time mode before. The rows now follow the scale mode the editor draws: in 0.0.39 they followed the `scale-mode` attribute, so with `editor.scaleMode` set from code they stayed transparent in time mode, or opaque over the grid.

A `<daw-grid>` the page creates itself has a `scaleMode` property, `'temporal'` by default (as `<daw-ruler>`'s), and draws the time ruler's lines from `samplesPerPixel` and `sampleRate`. In 0.0.39 it drew beats only; set `scaleMode = 'beats'` to keep that.

**Find:**

```bash
grep -rnE "scale-mode|scaleMode|daw-grid" --exclude-dir=node_modules .
```

**Replace with:** `grid` on each editor that should draw a grid, and `scaleMode` on a `<daw-grid>` of your own:

```html
<!-- Before -->
<daw-editor scale-mode="beats" timescale></daw-editor>

<!-- After -->
<daw-editor scale-mode="beats" timescale grid></daw-editor>
```

```js
// Before
const grid = document.createElement('daw-grid');
grid.ticksPerPixel = 24;

// After
const grid = document.createElement('daw-grid');
grid.scaleMode = 'beats';
grid.ticksPerPixel = 24;
```

To keep a selected row untinted over the grid, as in 0.0.39:

```css
daw-editor {
  --daw-grid-selected-row-background: transparent;
}
```

### `--daw-grid-bar-highlight` is renamed `--daw-grid-highlight`; the grid stripes beats and draws a line at every ruler tick

In beats mode `<daw-grid>` now stripes every other beat, counted from each meter segment's first beat, where it alternated bars; it draws stripes only where a beat is 12 px or more and under 512 px. The stripe colour's custom property is renamed to match: `--daw-grid-highlight` (default `rgba(255,255,255,0.02)`). The old name is no longer read, so a page that set it gets the default stripe colour. The grid also draws a full-height line at every tick of the ruler, the subdivisions included (it drew bar and beat lines only): major ticks (bar lines, or every few bars when zoomed out) in `--daw-grid-major-line`, the others in `--daw-grid-minor-line`.

**Find:**

```bash
grep -rn -- '--daw-grid-bar-highlight' .
```

**Replace with:**

```css
/* Before */
daw-editor {
  --daw-grid-bar-highlight: rgba(255, 255, 255, 0.04);
}

/* After */
daw-editor {
  --daw-grid-highlight: rgba(255, 255, 255, 0.04);
}
```

With subdivision lines now drawn, a `--daw-grid-minor-line` chosen for beat lines alone may look busy when zoomed in; lower its alpha if so.

### The ruler draws new ticks and labels, and only the visible range

`<daw-ruler>` draws `@waveform-playlist/core`'s rulers, the ones the React editor draws, and computes and draws only the chunks in its visible range (the editor passes it `visibleStart` and `visibleEnd`, as it does to the grid). Nothing to replace in a page that only shows the editor; what changes is on screen and in tests that read the ruler:

- **Time ruler.** The steps come from a table keyed by pixels per second, from the finest step of one sample or more at the sample rate (50 µs at 44.1 and 48 kHz, 10 µs at 192 kHz; zoomed in further that step is kept) to days. Labels are `m:ss` below an hour and `h:mm:ss` from an hour, with decimals when the minor step has a fraction of a second (`0:02.5`), on major ticks and, where they fit, on minor ones. Before, `m:ss` on the major ticks only, with minutes counting on past an hour (`75:00`). A tick is drawn at the pixel of its sample, the pixel a clip starting at that time is drawn at: at 1 sample per pixel or more within 1 px of its exact position (0 or 1 px right at a whole number of samples per pixel) where a step is not a whole number of samples (1/200 s at 44100 Hz is 220.5 samples), and zoomed in further within half a sample of it (up to about a thousandth of a sample more at rates that do not divide the clip-time grid).
- **Beats ruler.** Subdivisions down to 1/32 of a beat when zoomed in, a tick every few bars when zoomed out. Bar labels are thinned so they never overlap (they overlapped when zoomed out); `bar.beat` labels appear from 48 px a beat (60 px before), where they fit. Ticks, and the grid's lines, sit at `Math.round(tick / ticksPerPixel)`, the pixel clips and annotations are drawn at; they were drawn at the fraction `tick / ticksPerPixel`.
- **Drawing.** Major ticks are as high as the ruler, minor ticks half, the finest a quarter, and a one-pixel line in `--daw-ruler-color` runs along the bottom edge, inside the ruler's height (before: no line; the time ruler's ticks full, half and a fifth; the beats ruler's 60 %, 35 % and 15 % of the height, the minor and finest ones at 50 % opacity). Labels sit 2 px right of their tick, at the top, a major label bold (beats labels were centred on their tick, time labels 4 px right). Label spacing follows the label font (0.7rem at the page's root font size), so with larger text fewer labels are drawn.
- **Colours.** Two new custom properties: `--daw-ruler-minor-tick-color` for the minor and finest ticks (default: `--daw-ruler-color` at 60 % opacity) and `--daw-ruler-minor-label-color` for the minor labels (default: `--daw-ruler-color` at 75 %). They are not set in the editor's own styles, so they can be set on `<daw-editor>` or any ancestor.
- **Accessibility.** The ruler's drawing and labels are `aria-hidden`: a screen reader's virtual cursor no longer reads the labels.

**Find:** tests and screenshots that read the ruler's labels (by text, count or colour), and styles that expect every tick in `--daw-ruler-color`:

```bash
grep -rn "daw-ruler" .
```

**Replace with:** the new label text in tests, and, for solid colours instead of the faded defaults:

```css
daw-editor {
  --daw-ruler-minor-tick-color: #8a6c4c;
  --daw-ruler-minor-label-color: #a8865f;
}
```

### Visual elements used on their own draw the first 2.5 window widths until given a visible range

This affects you only if a page uses `<daw-waveform>`, `<daw-piano-roll>`, `<daw-grid>` or `<daw-ruler>` outside a `<daw-editor>` (the editor gives each its visible range). Their `visibleStart` and `visibleEnd` now default to the first 2.5 window widths from pixel 0 (`@waveform-playlist/core`'s `initialVisibleRange()`): past that nothing is drawn until the page sets a range. `<daw-waveform>`, `<daw-piano-roll>` and `<daw-grid>` defaulted to `-Infinity` and `Infinity` and drew every chunk; `<daw-ruler>` had no visible range and drew every chunk. A `visibleStart` or `visibleEnd` that is not a finite number (`NaN`, `-Infinity`, `Infinity`) now draws nothing. And a `<daw-ruler>` or `<daw-grid>` given an empty `meterEntries` draws 4/4 from tick 0 (it drew nothing; the editor never passes an empty list).

**Find:**

```bash
grep -rnE "<daw-(waveform|piano-roll|grid|ruler)|['\"]daw-(waveform|piano-roll|grid|ruler)['\"]|visibleStart|visibleEnd" .
```

(and keep the elements created outside a `<daw-editor>`.)

**Replace with:** the range the page scrolls, in the element's pixels, updated on scroll:

```js
// Before: everything drawn by default, or explicitly
waveform.visibleStart = -Infinity;
waveform.visibleEnd = Infinity;

// After: what the scroll container shows, with some overscan
const update = () => {
  const width = scroller.clientWidth;
  waveform.visibleStart = Math.max(0, scroller.scrollLeft - 1.5 * width);
  waveform.visibleEnd = scroller.scrollLeft + 2.5 * width;
};
scroller.addEventListener('scroll', update, { passive: true });
update();
```

For an element short enough to draw whole, `visibleStart = 0` and `visibleEnd` its width in pixels.

### `<daw-spectrogram>` has no `visibleStart` or `visibleEnd`

The two properties are removed from `<daw-spectrogram>`. It never read them: its viewport goes through the spectrogram controller. A page that set them set nothing.

**Find:**

```bash
grep -rnE "visibleStart|visibleEnd" .
```

(and keep the hits on a `<daw-spectrogram>`.)

**Replace with:** remove the assignments.

```js
// Before
spectrogram.visibleStart = start;
spectrogram.visibleEnd = end;

// After
// (nothing)
```

### `snap-to` with a musical value snaps in time mode too

A musical `snap-to` (`'bar'`, `'beat'`, `'1/16'` …) snapped in beats mode only; in time mode (`scale-mode` left out or `'temporal'`) it did not snap. It now snaps there too, at every snap site (clip moves and trims, selections, seek clicks, annotation edges), to the beats grid of `bpm` and `timeSignature` / `meterEntries` (120 and 4/4 when none was set), or of the `secondsToTicks` / `ticksToSeconds` callbacks when the page set them. The value decides, not the ruler: a time value (`'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'`, `'sample'`) and `'smart'` (the smallest step the ruler on screen draws) are new, and work in both modes.

**Find:**

```bash
grep -rnwE "snap-to|snapTo" .
```

(and keep the editors in time mode with a musical value.)

**Replace with:** `'smart'` or a time value for a time grid, or `'off'` for no snap in time mode, as before:

```html
<!-- Before: a musical value that did nothing in time mode -->
<daw-editor snap-to="beat"></daw-editor>

<!-- After: no snap, as before -->
<daw-editor snap-to="off"></daw-editor>

<!-- or the ruler's smallest step -->
<daw-editor snap-to="smart"></daw-editor>
```

A value that is not a `SnapTo` (a typo, or a value of another library) gave `NaN` positions in beats mode and did nothing in time mode; it now snaps nothing and warns once per value. A removed `snap-to`, which also gave `NaN` positions in beats mode, is now `'off'`.

### A seek click snaps

A click on the timeline seeks to the snapped time, with every `snap-to` value, in both modes. In time mode it was never snapped (in beats mode it snapped with a musical value, as the selection does). The selection and the seek click share one snap.

**Find:** tests or code that expect a click in time mode to land on its exact pixel's time while `snap-to` is set:

```bash
grep -rnwE "snap-to|snapTo" .
```

**Replace with:** `snap-to="off"` (or remove the attribute) where the seek must follow the pointer exactly, or expect the snapped time:

```js
// Before: editor.snapTo = 'beat' in time mode; a click at 1.3 s seeks to 1.3 s
// After: with 'beat' at 120 bpm the click seeks to 1.5 s, the nearest beat
editor.snapTo = 'off'; // to keep seeking to the exact time
```

### Edges of seconds-based annotations snap

An edge drag of a `<daw-annotation>` with `start` / `end` (seconds) now snaps with every `snap-to` value, in both modes; it never snapped. Tick-based annotations snapped before, in beats mode only (next entry). A linked neighbour (`link-endpoints`) follows the snapped edge, and the edge still stops at a neighbour.

**Find:**

```bash
grep -rnwE "daw-annotation-track|snap-to|snapTo" .
```

(and keep the editors that have both.)

**Replace with:** nothing to change for a page that wants the snap. There is no setting per site: `snap-to` applies to clips, selections, seek clicks and annotation edges alike, so free edges need `snap-to` off.

```js
// Before: annotation edges ignored snap-to
// After: they snap with it; for free edges
editor.snapTo = 'off';
```

### Edges of tick-based annotations snap in time mode

An edge drag of a `<daw-annotation>` with `start-tick` / `end-tick` snapped in beats mode only, with a musical value. It now snaps in time mode too, and with every `snap-to` value. A time value snaps the edge's time and converts it back to ticks; the edge is stored as a whole tick, as before, so it lands on the whole tick nearest that time.

**Find:**

```bash
grep -rnE "start-tick|end-tick|startTick|endTick" .
```

(and keep the editors in time mode with `snap-to` set.)

**Replace with:** nothing to change for a page that wants the snap; `editor.snapTo = 'off'` for free edges, as in the previous entry.

### A `peaks-src` that stops arriving fails after 30 seconds, and `<daw-player>` fires `daw-ready` (#1074)

A pre-computed peaks file whose request receives no data for 30 seconds (no response yet, or no new bytes) now fails. A download that keeps arriving is never cut off. There is no attribute for the time.

- `<daw-clip peaks-src>`: the editor warns `[dawcore] Failed to load peaks from <file>: TimeoutError: No data arrived from <file> for 30 s — falling back to AudioBuffer generation`, where `<file>` is the URL without its query string, fragment, user name and password (the sample-rate warning names the file the same way now), and draws the clip from its audio. The next clip that names the file fetches it again. Before, the request stayed pending for ever, and every clip with the same `peaks-src` waited on it.
- `<daw-player peaks-src>`: the player warns `[dawcore] <daw-player> failed to load peaks-src: …`, draws its scrubber without a waveform and fires `daw-ready`. Before, a request that stalled kept `daw-ready` from firing (one that failed already fired it).

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "peaks-src|peaksSrc|daw-ready" .
```

**Replace with:** nothing has to change. A page that waits for `daw-ready` before it enables its controls now enables them when the peaks stall too, as it already did when their fetch failed; a page that needs the waveform watches the console warning above.

### `editor.loadMidi()` fails a file that stops arriving; install `@dawcore/midi` 0.0.7 (#1074)

`editor.loadMidi(url)` rejects with an `Error` whose `name` is `'TimeoutError'` when the MIDI file receives no data for 30 seconds, and adds no tracks. `editor.loadMidi(url, { stallTimeout })` sets the time in milliseconds (`Infinity` for no limit); a `File` is not timed, and a `stallTimeout` that is not a number above 0 rejects for a `File` as for a URL. Before, the call waited for ever.

The editor passes the signal and the limit to `@dawcore/midi`'s `parseMidiUrl` in its options, `parseMidiUrl(url, { signal, stallTimeout })`, which `@dawcore/midi` takes from 0.0.7 (it took the signal as a third argument). With an older `@dawcore/midi` installed, an abort of `loadMidi`'s `signal` no longer cancels the fetch. The other way round, `@dawcore/components` 0.0.39, which calls `parseMidiUrl(url, undefined, signal)`, loads MIDI URLs with this `@dawcore/midi` under the default 30-second stall limit. Its abort of `loadMidi(url)` still rejects with the abort and adds no tracks once the fetch ends, but it no longer cancels the fetch, so a fetch that hangs rejects at 30 seconds with the `TimeoutError`. Upgrade `@dawcore/components` to cancel the fetch on an abort, and to set a `stallTimeout` other than 30 seconds. A page that calls `parseMidiUrl` itself moves its signal into the options too: a third argument is now ignored, and a signal passed where the options go, `parseMidiUrl(url, signal)`, rejects with a `TypeError` that names the new shape (as `editor.loadMidi(url, signal)` does). A response that is not ok now rejects with `Failed to fetch <url>: <status>`, the URL without its query string or credentials (it was `Failed to fetch MIDI file <url>: …`), and a network failure with an `Error` whose message is `Failed to fetch <url>`, not `fetch`'s bare `TypeError` (`error instanceof TypeError` no longer matches it).

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "loadMidi|parseMidiUrl|@dawcore/midi" .
```

**Replace with:**

```bash
npm install @dawcore/midi
```

```js
// Before
const midi = await parseMidiUrl('/song.mid', { flatten: true }, controller.signal);

// After
const midi = await parseMidiUrl('/song.mid', { flatten: true, signal: controller.signal });
```

### `addTrack`, `addClip` and `loadFiles` refuse a signal where their options go (#1074)

`editor.addTrack(config, signal)`, `editor.addClip(trackId, config, signal)` and `editor.loadFiles(files, signal)`, a signal passed where the options go, now reject with a `TypeError` that names the new shape and add nothing: `[waveform-playlist] addTrack takes the signal in its options: addTrack(config, { signal }), not addTrack(config, signal)`. The three methods take the signal in their options, `{ signal }`, since 0.0.39; before this release a bare signal was read as options without one, so the call added and loaded as if it had no signal, and aborting it cancelled nothing.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "\.(addTrack|addClip|loadFiles)\(" .
```

**Replace with:** the signal in the options:

```js
// Before
await editor.addTrack({ name: 'Vocals' }, controller.signal);

// After
await editor.addTrack({ name: 'Vocals' }, { signal: controller.signal });
```

### `fetchWamLibrary` and `fetchWamDescriptor` fail a manifest that stops arriving (#1074)

`@dawcore/wam`'s `fetchWamLibrary` rejects with an `Error` whose `name` is `'TimeoutError'` when the manifest receives no data for 30 seconds; `fetchWamDescriptor` gives `null` for a descriptor that stalls, as for any descriptor it cannot read. Both take `signal` (an abort rejects with its reason) and `stallTimeout` (milliseconds, `Infinity` for no limit; a value that is not a number above 0 rejects, also with a `fetchFn`). `fetchWamLibrary` passes a `TimeoutError` or an abort on as it is, also one that lands while the response of a `fetchFn` reads its body (`fetchWamDescriptor` passes on only the abort, and gives `null` for a `TimeoutError`): before, `fetchWamLibrary` wrapped every failure of the fetch in `fetchWamLibrary: could not fetch manifest at …`. When a signal was given, a `fetchFn` of your own receives `{ signal }` as its second argument; it is not timed. Loading a plugin's module (the `import()` of its URL) still has no time limit: the import is not timed and cannot be cancelled.

`fetchWamLibrary`'s messages name the manifest without its query string, fragment, user name and password, and a response that is not ok reads as core's fetch does, with any `fetchFn`:

- Before: `[waveform-playlist] fetchWamLibrary: manifest request for "<url>" failed with HTTP 404 Not Found`
- After: `[waveform-playlist] fetchWamLibrary: Failed to fetch <url>: 404 Not Found` (the status alone when the status text is empty, as on HTTP/2)

A network failure of the default fetch reads `[waveform-playlist] fetchWamLibrary: Failed to fetch <url>`.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "fetchWamLibrary|fetchWamDescriptor|could not fetch manifest|manifest request for" .
```

**Replace with:** nothing has to change. To cancel the fetch when the page leaves the picker, pass a signal, and pass it on to the `fetch` of a `fetchFn` of your own:

```js
const { entries } = await fetchWamLibrary(url, {
  signal: controller.signal,
  fetchFn: (u, init) => fetch(u, { signal: init?.signal, headers }),
});
```

### `editor.reorderTrack` throws for an index that is not a whole number (#1027)

`editor.reorderTrack(trackId, toIndex)` hands `toIndex` to the arrangement as given, so it throws the `TypeError` that `editor.arrangement.reorderTrack` throws, `[waveform-playlist] reorderTrack: toIndex must be an integer, got 1.5`, and moves nothing. The index is checked first, also for an id the arrangement does not hold, as `editor.arrangement.reorderTrack` checks it. Before, a fraction was cut to a whole number (`1.9` moved the track to 1), and `NaN`, an infinity, a numeric string (`'0'`), `null` or `undefined` warned and moved nothing. A whole number past either end still moves the track to that end, and a whole number with an id the arrangement does not hold (a track still waiting to enter included) still warns and moves nothing. The move buttons and the reorder drag pass whole numbers and are not affected.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "\.reorderTrack\(" .
```

It also finds `editor.arrangement.reorderTrack(` and `engine.reorderTrack(`, which already threw for such an index: only the calls on the editor change.

**Replace with:** a whole number, for an index your code computes:

```js
// Before
editor.reorderTrack(trackId, rowY / rowHeight);

// After
editor.reorderTrack(trackId, Math.floor(rowY / rowHeight));
```

### An annotation time at 2^22 seconds or past it is refused (#1141)

An annotation's `start` and `end` must be less than 2^22 seconds (4,194,304 s, about 48 days; `@waveform-playlist/core`'s `CLIP_TIME_LIMIT_SECONDS`), the limit of a clip's times, judged on the clip-time grid. A declared `<daw-annotation>` with a time there or past it does not enter, with one warning, as one that overlaps another; a page set of such a time is refused at the end of the task with a warning, as one that makes an overlap is:

```text
[dawcore] daw-annotation "c": annotation "c" has an end of 4194304; an annotation's times must be from 0 to less than 4194304 seconds (2^22, about 48 days). The change is refused.
```

Before, the track took such a time. A negative `start` or `end` was refused already, by the attribute (`<daw-annotation> start the string "-1" is invalid — ignored`). Core's annotation store (`createAnnotationStore`, which a React editor takes) refuses both now, so a list given to it with a negative time throws. A drag of a seconds-based end, the boundary keys and `moveEndBoundary` now stop it at the last time below the limit; a tick-based end whose seconds would reach the limit is refused, as its seconds depend on the tempo, with the warning `[dawcore] annotation "<id>" has an end of <seconds>; an annotation's times must be from 0 to less than 4194304 seconds (2^22, about 48 days). The change is refused.` Before, such an edit took the time and the track held it. In an editor, a tick-based annotation whose ticks give a time at the limit or past it at the editor's tempo keeps the seconds it had, with the warning `[dawcore] daw-annotation "<id>": tick-to-seconds gave <value> — seconds left as they are`, as a result that is not a finite number or is negative did before; the other annotations of the track still get theirs. Before, such a time was written to the list.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "<daw-annotation|\.(start|end) ?=|setAttribute\(.(start|end)" .
```

It finds markup and page sets of annotation times (it also finds other elements' `start` and `end`); look for a time computed from data that can reach 48 days.

**Replace with:** a time below the limit, checked where it comes from with core's `isAnnotationTime`:

```js
// Before
annEl.end = loaded.end;

// After
import { isAnnotationTime } from '@waveform-playlist/core';
if (isAnnotationTime(loaded.end)) annEl.end = loaded.end;
```

### `<daw-annotation-list>` prints `h:mm:ss.mmm` from an hour (#1141)

The list's times are `@waveform-playlist/core`'s `formatAnnotationTime`, the React annotation list's formatter too: `m:ss.mmm` below an hour, as before, and `h:mm:ss.mmm` from an hour, with hours that keep counting: `3725.25` is `1:02:05.250` (it was `62:05.250`). The milliseconds are rounded from the time in seconds, so a time written with exactly half a millisecond in decimal can round the other way: `1.0085` is `0:01.009` (it was `0:01.008`). `time-display="bars"` is unchanged.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "annotation-row-times|daw-annotation-list" .
```

It finds styles and tests that read the list's times; check each for a time of an hour or more.

**Replace with:** the new text, where a test expects the old one:

```js
// Before
expect(row.textContent).toContain('62:05.250');

// After
expect(row.textContent).toContain('1:02:05.250');
```

### A fractional `bar-width` plus `bar-gap` steps by whole pixels, and a bar whose peaks share a sign stays on its side (#819)

`<daw-waveform>` draws its bars with `@waveform-playlist/core`'s bar helpers, which the React editor uses too.

- **The distance from one bar to the next, `bar-width` plus `bar-gap`, is rounded up to whole pixels, and is at least 1, in every draw.** `<daw-editor bar-width="1.5">` (or `<daw-player>`) now draws a 1.5 px bar every 2 px, and `bar-width="1.25"` a 1.25 px bar every 2 px: the step is never below the bar, so bars never overlap. In 0.0.39 only a waveform with `segments` used a whole step, rounded to the nearest pixel (1.25 stepped by 1, so its bars overlapped). The full draw and the redraw of changed peaks (during a recording) stepped by the fraction, and a bar at a fractional position read its peaks from the middle of a min/max pair: it took a max as its min, or got no peak and was not drawn. The bar keeps its width.
- **A bar covers its peaks' real range.** When you zoom in on low-frequency audio, a bar's min and max can both be positive (or both negative). That bar was drawn mirrored across the centre line, from −|min| to +|max|. It now stays on its side of the line. Bars that cross the centre line are drawn exactly as before.
- **`<daw-piano-roll>` draws its notes with square corners on a canvas without `roundRect`** (Safari before 16, Firefox before 112). In 0.0.39 it threw there.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules 'bar-width|bar-gap|barWidth|barGap' .
```

**Replace with:** a whole `bar-width` plus `bar-gap` keeps the bars where they were. Tests or screenshots that check bar positions or heights take the new ones.

### `keyboard-controls` is removed: the annotation keys act only while focus is in the lane or the list (#723)

`<daw-annotation-track>` has no `keyboard-controls` attribute or `keyboardControls` property, and no longer listens for keys on `document`. Its annotation keys always work, but only while focus is in one of its two widgets: its lane in the editor, now a `listbox` whose boxes are `option`s, and a `<daw-annotation-list>`, now a `grid` with one `gridcell` per row. Each is one Tab stop (the selected annotation, else the one last selected, else the first), the arrow keys, Home and End move the selection and focus with it (with nothing selected, an arrow selects the focused annotation), Enter plays the focused annotation (selecting it first; while another annotation plays, the play starts again at this one), Escape deselects, and `[ ] { }` move a boundary of the selected annotation on an `editable` track. With focus anywhere else (`<body>`, a button), these keys do nothing: Escape on the page is only Stop (`<daw-keyboard-shortcuts playback>`), and no longer deselects. The page's own `customShortcuts`, and Stop while playing, still come before the annotation keys, and `annotationShortcuts` remaps both widgets. In the list, the text of an `editable` row leaves the Tab order: F2 on the row edits it, Enter or Escape returns to the row.

A box takes focus when pressed and shows an outline ring; a row's ring is inset. The edge handles are not focusable. When the annotation that has focus in a widget is removed, focus moves in that widget to the next annotation that is still there (else the nearest one before it), and is remembered as the Tab stop, which it is while nothing is selected (a selection keeps the Tab stop); the selection does not move to it (a removed selected annotation leaves nothing selected). A renamed annotation whose old id is gone keeps focus under its new id; an id the track still holds after the change keeps focus, the selection and the Tab stop (two annotations trading ids, a chain of renames, a framework reusing elements by index). With none left, focus is not moved.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "keyboard-controls|keyboardControls" .
```

Also find tests and scripts that dispatch annotation keys on `document`, `document.body` or `window`, and styles that select `.annotation-row` as a flex container (the row's content is now in a `.annotation-cell` inside it).

**Replace with:** drop the attribute, and send keys to a box or a row's cell:

```html
<!-- Before -->
<daw-annotation-track id="lyrics" editable keyboard-controls>…</daw-annotation-track>

<!-- After -->
<daw-annotation-track id="lyrics" editable>…</daw-annotation-track>
```

```js
// Before
document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

// After: focus a cell of the list (or a box of the lane) and press there
const cell = list.shadowRoot.querySelector('[role="gridcell"]');
cell.focus();
cell.dispatchEvent(
  new KeyboardEvent('keydown', {
    key: 'ArrowDown',
    bubbles: true,
    composed: true,
    cancelable: true,
  })
);
```

### `wave-height` defaults to 80, as in the React editor (#1161)

`<daw-editor>` and `<daw-player>` draw each channel 80 px high when `wave-height` is not set, or is invalid (it was 128), the default of the React editor's `<WaveformViewOptions waveHeight>`. Both editors take the default and the valid range (whole pixels from 1 to 2147483647) from `@waveform-playlist/core` (`DEFAULT_WAVE_HEIGHT`, `MAX_PIXELS`). The `waveHeight` property of `<daw-waveform>`, `<daw-piano-roll>` and `<daw-spectrogram>` defaults to 80 too. `bar-width`, `bar-gap` and `<daw-annotation-track height>` are unchanged: the React editor now takes their rules.

**Find:** editors and players without `wave-height`, and tests or screenshots that measure track rows:

```bash
grep -rnE --exclude-dir=node_modules '<daw-(editor|player)|waveHeight|wave-height' .
```

**Replace with:** to keep the old rows, set the attribute:

```html
<!-- Before -->
<daw-editor id="editor"></daw-editor>

<!-- After -->
<daw-editor id="editor" wave-height="128"></daw-editor>
```

### `<daw-time-display>` is a `timer`; an empty or blank text from the app, and a track or clip name of only whitespace, give the default (#1109)

The readout's `<span>` has `role="timer"` (it was `role="status"` with `aria-live="off"`), as the React editor's `AudioPosition`: a timer is not live, so the time is still read when asked for and not at every frame. Its name is still `Playback time`.

A text function that returns an empty string or one of only whitespace now gives its English default, with no warning, as the React editor's pieces do: every function of `trackControlStrings` (`removeTrack`, `moveTrackUp`, `moveTrackDown`, `dragToReorder` and the four formatters; a label function such as `muteLabel` goes on to the next step of the spoken-name order) and a slider's own `formatValue` and `formatValueText`; so does a `label` attribute that is empty or only whitespace. Before, the text was used as given: a button with an empty name, an empty readout, an empty `aria-valuetext`. Every text the app gives (the words and `untitledTrack` of `trackControlStrings`, what a function returns, a `label`), and a track's name, is now trimmed, as in the React editor. A track whose name is only whitespace is shown and spoken as `untitledTrack` (it was drawn blank: `Mute,    `), in the strip, the linked elements and the clip header, and a clip whose name is only whitespace has its track's name in its header (it was blank). The English texts of the track controls are `@waveform-playlist/core`'s `DEFAULT_TRACK_CONTROL_TEXT`, which the React editor speaks too.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "getByRole\\(['\"]status|role=\"?status|trackControlStrings|formatValue" .
```

A blank name or `label` that comes from data (a project file, a form) has nothing to grep for: it now shows the default, with nothing to change.

**Replace with:** a test that found the readout by its role finds the timer:

```js
// Before
page.getByRole('status', { name: 'Playback time' });

// After
page.getByRole('timer', { name: 'Playback time' });
```

### The volume and pan sliders are drawn in forced colours (#1149)

In forced colours (a high-contrast theme) the track and the thumb of `<daw-volume-slider>` and `<daw-pan-slider>` were painted in the page colour, so the sliders could not be seen. They now draw the track in `GrayText` and the thumb in `CanvasText` with a `Canvas` ring (`@waveform-playlist/core`'s `FORCED_SYSTEM_COLORS.sliderTrack` and `sliderThumb`), and the focused thumb's ring in `Highlight`, as the React editor's sliders do. Nothing to change in a page.

### `editor.loadMidi()` names each clip after its track; `null` in `trackControlStrings` is not given (#1168)

`editor.loadMidi()` gives each track's clip the track's name, as `@dawcore/midi`'s `loadMidiTracks` does in the React editor (the clip had no name: `editor.tracks` lists the clip's `name` as the track's name, where it read `''`). The header reads the same when it loads. A split names the halves after the clip, so the halves of a clip on the track `Piano` now read `Piano (1)` and `Piano (2)` (both read `Piano`), and a track renamed afterwards keeps its clip's name in the header (it followed the track).

A `null` word, function or `untitledTrack` in `trackControlStrings` now counts as not given: the default, with no warning (it warned that the value is not a string or not a function), as in the React editor.

The name in a clip header has the whole name as its tooltip (`title`), as in the React editor.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "loadMidi|clip-header" .
```

**Replace with:** a test that expected both halves of a split MIDI clip to read the track's name expects the halves' names:

```js
// Before
await expect(editor.locator('.clip-header span', { hasText: /^Piano$/ })).toHaveCount(2);

// After
await expect(editor.locator('.clip-header span', { hasText: /^Piano \((1|2)\)$/ })).toHaveCount(2);
```

### Notes, spectrogram settings and the arrangement's tracks are read-only types

For a page written in TypeScript only: nothing changes at run time. The notes the editor hands out are `readonly MidiNoteData[]`, with read-only fields: `<daw-clip>`'s and `<daw-piano-roll>`'s `midiNotes` and the `midiNotes` of a clip in `editor.tracks`. The fields of a `SpectrogramConfig` (`editor.spectrogramConfig`, `<daw-track>`'s `spectrogramConfig`) and the entries of a custom colour map are `readonly` too, and so is every field of the tracks and clips `editor.arrangement.getTracks()` returns (`@waveform-playlist/core`'s `ClipTrack`, `AudioClip`, `LoadingClip`). What the editor takes accepts read-only arrays: `addTrack({ midi: { notes } })`, `updateClip(trackId, clipId, { midiNotes })` and a `midiNotes` set.

**Find:** TypeScript reports each write (`TS2540` `Cannot assign to '…' because it is a read-only property`, `TS2339` `Property 'push' does not exist on type 'readonly MidiNoteData[]'`) and each read-only array passed to a mutable type (`TS2345` for an argument, `TS4104` for an assignment, also as a property of an object literal, and `TS2322` or `TS2345` for an object holding it, such as a whole track, given where a mutable array is expected).

**Replace with:** a new value, set whole:

```ts
// Before
clipEl.midiNotes?.push(note);
if (editor.spectrogramConfig) editor.spectrogramConfig.fftSize = 4096;

// After
clipEl.midiNotes = [...(clipEl.midiNotes ?? []), note];
editor.spectrogramConfig = { ...editor.spectrogramConfig, fftSize: 4096 };
```

### `editor.tracks` lists a waiting track's clips as copies

A track that has not entered the arrangement yet is listed in `editor.tracks` with copies of its clips, as a track of the arrangement already was. Before, for a track added through the editor (`addTrack()`, `loadFiles()`, a dropped file), the listed `clips` array and its clip objects were the ones the editor kept for the track, so `editor.tracks[i].clips[0].start = 5` or `editor.tracks[i].clips.push(…)` changed what that track entered with; for a waiting `<daw-track>`, a clip given to it with `editor.addClip()` was listed as the editor's own object, and a write to its fields changed what the clip entered with.

**Find:** writes to a listed track's clips. The search below finds them when they are written through `editor.tracks`; also look at every variable that holds a track read from `editor.tracks` (`const [t] = editor.tracks`, `editor.tracks.find(…)`, a loop over it):

```bash
grep -rnE --exclude-dir=node_modules "\.tracks(\[[^]]*\]|\.at\([^)]*\))?\.clips" .
```

**Replace with:** declare the clip with the value it should have, or change it through the editor once the track has entered (`updateClip` warns and changes nothing for a track that has not):

```js
// Before
editor.addTrack({ name: 'Bass', clips: [{ src: '/bass.mp3' }] });
editor.tracks.at(-1).clips[0].start = 5;

// After
const trackId = await editor.addTrack({ name: 'Bass', clips: [{ src: '/bass.mp3', start: 5 }] });
// or, once it has entered:
const track = editor.tracks.find((t) => t.trackId === trackId);
editor.updateClip(trackId, track.clips[0].clipId, { start: 5 });
```

### A `<daw-track>` or `<daw-annotation-track>` outside the editor's light DOM is ignored

A `<daw-track>` or `<daw-annotation-track>` declares a track only in the light DOM of `<daw-editor>` (a direct child, or inside a page element in the editor). One inside a shadow root of an element in the editor, such as the render output of a Lit component placed in the editor, or one slotted into the editor, is ignored, with a warning (`[dawcore] daw-editor: a <daw-track> outside the light DOM of <daw-editor> (in a shadow root, or slotted into it) is ignored; …`, and the same with `<daw-annotation-track>`). Before, a `<daw-track>` in a shadow root entered the arrangement, but removing its element did not take the track out, and the editor dropped it when the editor itself was removed from the page and put back; a `<daw-annotation-track>` there had its lane drawn and kept it after its element was removed.

**Find:** run the page and look for the warning above in the console. To list the files that may render such a track, the files that write `<daw-track` or `<daw-annotation-track` and also make a shadow root or a component:

```bash
grep -rlE --null "<daw-(annotation-)?track" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.html' --include='*.vue' --include='*.svelte' --exclude-dir=node_modules . | xargs -0 grep -lE "attachShadow|shadowRoot|LitElement|customElement"
```

Check whether each renders these elements inside a component that sits in `<daw-editor>`.

**Replace with:** render the `<daw-track>` and `<daw-annotation-track>` elements as children of `<daw-editor>` (or inside a plain element in it), not in a shadow root and not through a slot.

### A blank `clipName` names the take `Recording`

`editor.startRecording(stream, { clipName })` trims the name. An empty or blank one is no name: the clip is saved as `Recording` and the preview's header reads `Recording…`, as with no `clipName` (core's `recordedClipName` and `recordingPreviewName`, which the React editor uses too: `useIntegratedRecording`'s `startRecording({ clipName })` and `<WaveformRecordingPreview>`'s `recordingState.clipName`; #1179). Before, the name was kept as given: a blank name left the preview's header blank, and the clip was saved with it.

**Find:**

```bash
grep -rn "clipName" --exclude-dir=node_modules .
```

**Replace with:** nothing to change unless a blank name was meant to hide the preview's header; give the take the name to show instead.

### From 0.0.38 to 0.0.39

The changes between 0.0.38 and 0.0.39. Do the renames of the first entry before the others (the rest of this part uses the new names), then install the new peers.

### Rename first: event fields, recording options, effect types and the engine class

| In 0.0.38                                                                                                                                                                   | Now                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `daw-clip-move` and `daw-clip-trim`: `detail.deltaSamples` (samples at the editor's sample rate)                                                                            | `detail.delta`, in seconds                                                                                                                                                       |
| `daw-recording-complete`: `detail.startSample` (samples at the editor's sample rate), `detail.durationSamples` and `detail.offsetSamples` (samples of `detail.audioBuffer`) | `detail.start`, `detail.duration`, `detail.offset`, in seconds                                                                                                                   |
| `editor.startRecording(stream, { startSample })` (samples at the editor's sample rate)                                                                                      | `editor.startRecording(stream, { start })`, in seconds                                                                                                                           |
| `EffectDefinition`, `EffectInstance` (types of `@dawcore/components`)                                                                                                       | `NativeEffectDefinition`, `NativeEffectInstance` of `@waveform-playlist/core` (see [the effect registry entry](#the-effect-registry-is-imported-from-waveform-playlistcore-679)) |
| `PlaylistEngine`, `PlaylistEngineOptions` of `@waveform-playlist/engine` (the type of `editor.engine` and of what `editor.ready()` resolves to)                             | `EditorEngine`, `EditorEngineOptions`                                                                                                                                            |

The first three are not only renamed: the old fields held sample counts, the new ones hold seconds. Where your code divided by a sample rate, drop the division; where it multiplied seconds into samples to pass `startSample`, pass the seconds.

**Find:**

```bash
grep -rnwE "deltaSamples|startSample|durationSamples|offsetSamples|EffectDefinition|EffectInstance|PlaylistEngine|PlaylistEngineOptions" src
```

(and keep the hits on these events, on the options of `startRecording`, and in imports from `@dawcore/components` or `@waveform-playlist/engine`.)

**Replace with:**

```javascript
// Before
editor.addEventListener('daw-clip-move', (e) => {
  const seconds = e.detail.deltaSamples / editor.sampleRate;
  log(e.detail.clipId, seconds);
});
await editor.startRecording(stream, { startSample: Math.round(2.5 * editor.sampleRate) });

// After
editor.addEventListener('daw-clip-move', (e) => {
  log(e.detail.clipId, e.detail.delta);
});
await editor.startRecording(stream, { start: 2.5 });
```

### Install the new peers: `@waveform-playlist/core` 13, `@waveform-playlist/engine` 14, `@dawcore/transport` 0.0.16

`@dawcore/components` peered on `@waveform-playlist/core` 12, `@waveform-playlist/engine` 13.5 and `@dawcore/transport` 0.0.13. It now needs core 13, engine 14 and, for the native adapter, transport 0.0.16: it imports what only these have (the arrangement of engine 14, the clip-time grid, the shared effect registry and key bindings of core 13, the pre-fader effects hook of transport 0.0.16). The Tone.js adapter (`createToneAdapter`) needs `@waveform-playlist/playout` 13 or later to play at all: playout 12 places clips by their `startSample` and `sampleRate`, which clips no longer have (they hold seconds), and it has no pre-fader effects hook (see [the pre-fader entry](#track-effects-are-pre-fader-inserts-and-a-track-keeps-the-pan-law-of-its-first-audio-668-684)). Two optional peers have new floors too: recording needs `@waveform-playlist/worklets` 13 (it was `>=12.0.0`; 13 is the first whose recording worklet answers every stop, a second one and one before any start included, with its final message), and `loadMidi()` needs `@dawcore/midi` 0.0.6 (its `MidiLoadOptions` type gained `undoable`).

Engine 14 has breaking changes of its own, which a page that calls `editor.engine` directly meets: they are listed in the React upgrade guide, ["`EditorEngine`: the arrangement owns the tracks, the mix and the undo history"](https://naomiaro.github.io/waveform-playlist/docs/react/upgrading#editorengine-the-arrangement-owns-the-tracks-the-mix-and-the-undo-history). The editor's own methods (`editor.updateTrack()`, `editor.undo()`) and its `editor.arrangement` property are the way to change what it plays.

**Find:**

```bash
grep -nE '"@waveform-playlist/(core|engine|playout|worklets)"|"@dawcore/(transport|midi)"' package.json
grep -rnE "\.engine([^A-Za-z]|$)|\.ready\(\)|\{([^}]*[^A-Za-z}])?engine([^A-Za-z][^}]*)?\}[[:space:]]*=" src
```

**Replace with:** those versions in `package.json`:

```bash
npm install @dawcore/components @waveform-playlist/core@13 @waveform-playlist/engine@14
# with the native adapter (NativePlayoutAdapter):
npm install @dawcore/transport
# with the Tone.js adapter (createToneAdapter):
npm install @waveform-playlist/playout@13
# with recording:
npm install @waveform-playlist/worklets@13
# with loadMidi():
npm install @dawcore/midi@0.0.6
```

### Play and Pause are one button, `<daw-play-pause-button>`; unavailable controls use `aria-disabled` (#726)

- **`<daw-play-button>` and `<daw-pause-button>` are removed.** `<daw-play-pause-button>` is one button whose label names what a press does: "Play" while stopped or paused, "Pause" while playing (no `aria-pressed`). Supply your own words in the named slots `play` and `pause`. During a recording a press pauses or resumes the take, and a paused take shows "Play". The class exports `DawPlayButtonElement` and `DawPauseButtonElement` are replaced by `DawPlayPauseButtonElement`.
- **Focus stays on it:** after a click, Space or Enter presses it again and toggles playback. In 0.0.38 `<daw-play-button>` kept focus too: without `<daw-keyboard-shortcuts>` Space pressed Play again, and with it the shortcut took Space and paused.
- **`<daw-stop-button>` is available while paused** (and during a recording); it is unavailable only while stopped. Before, it was never unavailable.
- **A cursor move while paused moves where `<daw-editor>`'s Stop returns the cursor:** after a click on the timeline, the rewind shortcut or `seekTo()` while paused, `editor.stop()` leaves the cursor where it was moved. Before, it went back to where the play began. `<daw-player>`'s Stop still goes to the start.
- **Removing or moving a playing or paused editor stops it:** `<daw-editor>` sends one `daw-stop`, and `isPlaying` and `isPaused` become `false`, when it is removed from the page or moved while playing or paused. Before, the audio stopped with no event.
- **`<daw-player>` ends its play on a new `src`, a removal or a move:** while playing or paused it sends one `daw-stop`, and `isPlaying` and `isPaused` become `false`. The first `src` sends nothing. Before, a new `src` and a removal sent no event. Every new `src` also puts the playhead at 0, where the new audio starts; before, it stayed where it was until the next play.
- **Controls that are unavailable use `aria-disabled="true"` on their inner control instead of `disabled`:** `<daw-stop-button>` while stopped, `<daw-record-button>` against a target that cannot record, the track buttons, sliders, grip and move/remove buttons with no track, a track the editor cannot change, or a state that blocks them. They keep focus and ignore a press. A button's click stops at its inner control; an unavailable slider refuses keys, pointer and input, and its click still bubbles. Space and Enter on one go to `<daw-keyboard-shortcuts>`, so after clicking Stop, Space plays. Their inner control's `disabled` property is now always `false`; `<daw-time-format>`'s select still uses `disabled`.
- **Styling:** the host has `:state(unavailable)` while the control is unavailable. `::part(button):disabled` no longer matches, and an attribute selector after `::part()` is not valid CSS.
- **New read-only `isPaused`** on `<daw-editor>` and `<daw-player>`: `true` after a pause of a running play, until the next play or stop.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "daw-play-button|daw-pause-button|DawPlayButtonElement|DawPauseButtonElement|::part\((button|control)\):disabled|button:disabled|\.disabled" .
```

**Replace with:**

```html
<!-- Before -->
<daw-transport for="editor">
  <daw-play-button></daw-play-button>
  <daw-pause-button></daw-pause-button>
  <daw-stop-button></daw-stop-button>
</daw-transport>
<!-- After -->
<daw-transport for="editor">
  <daw-play-pause-button></daw-play-pause-button>
  <daw-stop-button></daw-stop-button>
</daw-transport>
```

```css
/* Before */
daw-record-button::part(button):disabled {
  opacity: 0.4;
}
/* After */
daw-record-button:state(unavailable)::part(button) {
  opacity: 0.4;
}
```

A script that read an inner control's `disabled` reads `getAttribute('aria-disabled') === 'true'`, or the host's `matches(':state(unavailable)')`.

### `editor.reextractClipPeaks` and `editor.resolveAudioContextSampleRate` are removed (#1064, #848)

`<daw-editor>` no longer has a `reextractClipPeaks` or a `resolveAudioContextSampleRate` method. No documentation ever named them: they served the editor's own trim drag and its recording, which work as before. Nothing replaces them.

**Find:**

```bash
grep -rnE "reextractClipPeaks|resolveAudioContextSampleRate" src
```

**Replace with:** remove the call.

### The timeline has no end: `indefinite-playback` and `fill-viewport` are removed (#851)

`<daw-editor>` has no `indefinite-playback` and no `fill-viewport` attribute, and no `indefinitePlayback` or `fillViewport` property. What they switched on is how every editor behaves now:

- Playback rolls until `stop()` or `pause()`, past the end of the audio and in an editor with no tracks too. It used to stop at the end of the audio, with `daw-stop`, unless `indefinite-playback` was set or a take was recording. A play with an end, `play(start, end)` (a selection, a played annotation with continuous play off), still stops there. `daw-stop` no longer fires at the end of the audio.
- Removing the last track during playback no longer stops playback: no `daw-stop`, no rewind, playback goes on until `stop()` or `pause()`. Removing it while stopped or paused still moves the cursor to 0.
- The editor always fills its area: the controls column, the ruler (with `timescale`), the selection and the playhead are drawn with no tracks. Before, an editor with no tracks drew none of them unless one of the two attributes was set (in beats mode it drew the ruler, the selection and the playhead).
- The timeline is drawn past the audio: one to two visible widths past the further of the visible right edge and the playhead, in steps of one visible width, and in temporal mode at least to the end of the furthest annotation. It grows only beyond the visible right edge, so scrolling right always finds more timeline. Before, it ended with the audio and the annotations, or filled the visible width with `fill-viewport`.
- Annotation boundary edits (a drag, the boundary keys, `moveStartBoundary` and `moveEndBoundary`) have no end. Before, they stopped at the end of the audio unless `indefinite-playback` was set.

**Find:** the attributes and properties, `daw-stop` listeners that wait for the end of the audio, and plays that rely on stopping there:

```bash
grep -rnE --exclude-dir=node_modules "indefinite-playback|fill-viewport|indefinitePlayback|fillViewport|daw-stop|\.play\(" .
```

**Replace with:** remove the attributes. A page that wants playback to end with its audio plays a range, which stops at its end and returns the cursor to `start`, as the removed stop did:

```javascript
// Before: <daw-editor> stopped at the end of the audio by itself
editor.play(start);
// After
editor.play(start, editor.duration);
```

### An annotation track's list is one kind, with no overlap; a refused edit warns, and a drag stops at what the page added (#960)

The annotations of a `<daw-annotation-track>` follow three rules: all tick-based (both `start-tick` and `end-tick`) or all seconds-based, none ending before it starts (equal is allowed), and no two overlapping (touching is fine). A tick-based track is judged on its ticks, a seconds-based one on the clip-time grid. Before, nothing checked them, and a tempo change could make a mixed track overlap (the tempo moves only tick-based annotations).

- A declared `<daw-annotation>` that would break a rule does not enter: it is detached (`:state(detached)`), with one warning that names the rule, as an element with a duplicate `id` is. The children are judged in DOM order.
- A page set of `start`, `end`, `startTick` or `endTick` on a live annotation no longer lands at once: the sets of a task are judged together, and only the end of the task refuses. A read of the track or of one of its elements (and the microtask after the page's script) lands the sets that fit and leaves the rest waiting: until the end of the task the element reads what the page set while the track's list keeps the old value, and a later set in the same task can still make room. At the end of the task the sets that still break a rule change nothing and warn (`… The change is refused.`). When the list the sets give follows the rules, they all land at once; otherwise each element's sets are judged in document order against the list as it stands, again after a pass that let one land, so of two elements whose sets conflict directly the earlier one's land (a set that waits for a later element's move can lose its room to one judged meanwhile). So a framework that reuses nodes and rewrites them one property at a time lands what it holds at the end of the task; a move past a neighbour is both times set in one task, in either order; a track changes kind when every annotation gets its ticks in one task. In an editor the seconds of a tick-based annotation are refused with a warning as before, judged at the end of the task with the element's tick sets, so `startTick = null` and a `start` set land in either order. A user's edit (a drag, a boundary key or `moveStartBoundary` / `moveEndBoundary`, a text edit in `<daw-annotation-list>`) judges the waiting sets for good before it writes. A set made before or after a move into another track goes along as a set and is judged there: it is refused alone when it breaks a rule there, and when the annotation's times do not fit there but the set makes them fit at the end of the task, the annotation enters with it. A set on a removed element goes with it and is judged when it enters again. Before, each set landed at once, also when it broke a rule.
- An edge drag works out each move over the track's current list, as the React editor does: an annotation the page adds in the edge's path during the drag stops the edge (before, the drag ran over its start-time snapshot and could overlap it), and with `link-endpoints` an edge that reaches a separated neighbour carries it. An Escape or a cancel whose put-back edges would overlap an annotation that entered during the drag (one the page added, or a waiting child that the drag made room for) writes nothing and warns.

**Find:** markup or data with overlapping annotations (overlapping speakers in a transcription), tracks that mix annotations with and without ticks, code that moves an annotation over two tasks (an `await` of a fetch, or of a timer that fires after the track's own end-of-task timer, between its `start` and `end` sets), and listeners that expect a drag to pass through an annotation added during it.

**Replace with:** one kind per track (split overlapping or mixed annotations into separate `<daw-annotation-track>`s), and both times of a move in one task:

```javascript
// Before: moving b (2–3) to 4–5 over two tasks; at the end of the first,
// start = 4 alone ends before it starts and is refused
annEl.start = 4;
await fetch(url);
annEl.end = 5;
// After: both in one task, in either order
annEl.start = 4;
annEl.end = 5;
```

### A change that would run an audio `<daw-clip>` past its audio is refused (#1093)

A change to a loaded audio `<daw-clip>` whose `offset + duration` would run past the end of its audio (its `offset` or `duration` set, from code or by the attribute) used to be taken, and the clip played silence past its audio. Now it changes nothing and is reported with `daw-clip-error` (a `RangeError` whose message names the source's length and both numbers), as a change at the clip-time limit is. A MIDI clip is not affected: its source now spans its window (`offset + duration`) as well as its notes and at least 1 s, so such a change is taken as before. An audio clip declared with a `duration` past its audio is cut to the audio when it loads, with a console warning (in 0.0.38 it was drawn and played to the declared length, silent past the audio).

**Find:** code that sets `offset` or `duration` on an audio `<daw-clip>` (a property, the attribute, a template binding) or passes them to `editor.updateClip()`:

```bash
grep -rnE --exclude-dir=node_modules "\.(offset|duration)\s*[-+*/]?=([^=]|$)|setAttribute\(['\"](offset|duration)|(offset|duration)=\\$\{|\.updateClip\(" .
```

**Replace with:** keep `offset + duration` within the audio, and listen for `daw-clip-error` to hear of a refused change.

### Clip times end at 2^22 seconds, and a tempo that would move a clip there is ignored (#1066)

A clip's start, its offset, its end (start + duration) and its end in the source (offset + duration) must be less than 2^22 seconds (4,194,304 s, about 48 days; `CLIP_TIME_LIMIT_SECONDS` from `@waveform-playlist/core`). A MIDI `<daw-clip>` with one at or past it is refused with `daw-clip-error` (a `RangeError` whose message names the time), as an overlap is, and its track enters with its other clips. An audio clip's times are checked when its audio arrives: one at or past the limit then fails to load, with `daw-clip-error` (an `Error` whose message names the clip and the time, `clip "…": start must be less than …`) and `daw-track-error` when no clip of its track has loaded. A change to a loaded `<daw-clip>` that would put a time there (its `start` set to the limit) changes nothing and is reported with `daw-clip-error` (a `RangeError`). A move or a trim stops a grid unit before the limit. A `bpm` at which a clip would start or end at the limit or later is ignored with a console warning, and `editor.bpm` keeps its value.

**Find:** times you compute (positions from a timecode, offsets into long recordings) and `bpm` values you set from input. A real project does not reach the limit; a unit mix-up does (milliseconds passed as seconds reach it after about 1.2 hours).

```bash
grep -rnE "daw-clip-error|\.bpm\s*=([^=]|$)|setAttribute\(['\"]bpm" src
```

**Replace with:** nothing has to change. The message of the error on `daw-clip-error` names the time and the limit (`… must be less than 4194304 seconds (2^22, about 48 days), got …`).

### A MIDI `<daw-clip>` without a `duration` plays the rest of its notes after its `offset` (#1065)

A MIDI clip with no `duration` attribute used to last the whole span of its notes (at least 1 s), whatever its `offset`, so with an `offset` above 0 it ran that far past its last note. Now it lasts the rest of the span after the `offset`. A MIDI clip with no `duration` and an `offset` at or past the end of the span has no length left: it is refused with `daw-clip-error` (a `RangeError`). An audio `<daw-clip>` without a `duration` already played the rest of its audio after the `offset`.

**Find:** MIDI clips with an `offset` and no `duration`: `grep -rnE --exclude-dir=node_modules "<daw-clip[^>]*offset=" .`, and clips you create from script with `offset` set and no `duration`.

**Replace with:** nothing, if the clip should end with its notes. For the old length, set `duration` to the span of the notes.

### The playing annotation's box and row carry `aria-current="true"` (#1080)

While the editor plays, the box in the lane (`.annotation-box.playing`) and the row of `<daw-annotation-list>` (`.annotation-row.playing`) of the annotation the playhead is in now also have `aria-current="true"`. This adds an attribute and removes nothing. The attribute is kept on pause and removed on stop, as the `playing` class is. Nothing else changes for a page: which annotation is the playing one (`start <= time < end`), the `playing` class, `--daw-annotation-playing-background` and `activeAnnotationId` are as before.

**Find:** a stylesheet or a test of yours that selects `[aria-current]` inside the editor's or the list's shadow root: `grep -rnE --exclude-dir=node_modules "aria-current" .`

**Replace with:** nothing, unless such a selector was meant for another element; then name that element in it.

### A key binding without a modifier is its key alone, and `customShortcuts` are matched first (#823)

A modifier a binding left unset used to match any state. The presets of `<daw-keyboard-shortcuts>` named `ctrlKey: false` and `metaKey: false` themselves, but a binding of yours did not: `customShortcuts = [{ key: 'k', action }]`, `playbackShortcuts = { playPause: { key: 'p' } }` and `<daw-annotation-track>`'s `annotationShortcuts = { playActive: { key: 'p' } }` also ran on Cmd+K / Cmd+P and prevented the browser's own shortcut. Now Ctrl, Cmd (`metaKey`) and Alt are exact: `true` must be held, unset or `false` must not be. Shift is exact only when named (unset matches either state, as before). The presets changed with it: Space, Escape and `0` no longer run with Alt held, Space and S no longer with Shift, the annotation keys no longer with Alt, and undo and redo no longer with Alt or with both Ctrl and Cmd held. A modifier set to `null` reads as not given (such a binding used to match nothing).

`customShortcuts` used to come after the presets, where the first match wins, so one on a preset's key never ran. Now they are matched first: yours runs and the preset on the same combination does not. The same goes for the keys of `<daw-annotation-track keyboard-controls>`. It used to take a key before your shortcut saw it (the arrows, Home and End always; Escape and Enter with an annotation selected; the bracket keys with one selected on an `editable` track), and now leaves a combination that a connected `<daw-keyboard-shortcuts>` has in `customShortcuts`. `shortcuts` (the read-only list) has yours first.

**Find:** bindings that name no modifier and were meant to run with one held; custom shortcuts on a preset's key or on an annotation key.

```bash
grep -rnE "customShortcuts|playbackShortcuts|splittingShortcuts|undoShortcuts|annotationShortcuts|ShortcutMap|KeyBinding|DEFAULT_ANNOTATION_SHORTCUTS" src
```

**Replace with:** one binding per combination. A remap takes one binding per action, so a second combination for a preset's action goes in `customShortcuts`. An `undoShortcuts` remap that names neither Ctrl nor Cmd still runs with either, and now with nothing else held (not with Alt, not with both).

While the editor is playing, the Stop key of `<daw-keyboard-shortcuts playback>` is matched before the annotation keys: Escape with an annotation selected now stops playback and keeps the selection, where it deselected and left playback running. Not playing (stopped or paused), Escape deselects as before, and with nothing selected it is Stop's. Find: `grep -rnE --exclude-dir=node_modules "keyboard-controls|keyboardControls" .`, on pages that also have `<daw-keyboard-shortcuts playback>`. React's `<KeyboardShortcuts playback annotations>` does the same: the Escape that stops keeps the selected annotation, and the next one deselects it.

A remap that puts two actions on one key runs one, the first in this order (custom shortcuts, Stop while playing, an annotation key, playback, splitting, undo); React's `<KeyboardShortcuts>` now uses the same order. When the first annotation action on a key does not apply (a boundary key on a track that is not `editable`), the track leaves the key to the presets and tries no second annotation action.

The types `KeyBinding`, `PlaybackShortcutMap`, `SplittingShortcutMap` and `UndoShortcutMap` are exported from `@waveform-playlist/core` and no longer from `@dawcore/components` (`KeyBinding` was the same type declared twice, #807; React's `<KeyboardShortcuts>` takes the same maps): change the import. `DEFAULT_ANNOTATION_SHORTCUTS` (`@waveform-playlist/core`) is frozen and typed read-only: code that changed it in place no longer changes it: an assignment throws in strict code (every module) and is silently ignored in a classic script; `push` and the like throw in both. Pass `annotationShortcuts` instead.

A character your layout types with Option or AltGr: where such a key press reports Alt as held (Option on a Mac; AltGr is reported by Windows browsers as Ctrl and Alt), a binding that names no Alt does not match it; where it reports neither, the key matches as before. On a German layout those characters include `[`, `]`, `{` and `}`: remap those four with `annotationShortcuts`. Layout-independent bindings are [issue #730](https://github.com/naomiaro/waveform-playlist/issues/730). (The matcher was run with such events; no real layout or platform was.)

```js
// Before: ran on K, Ctrl+K, Cmd+K and Alt+K
shortcuts.customShortcuts = [{ key: 'k', action: openPalette }];

// After: K alone. For Ctrl+K and Cmd+K:
shortcuts.customShortcuts = [
  { key: 'k', ctrlKey: true, action: openPalette },
  { key: 'k', metaKey: true, action: openPalette },
];
```

### A download that stops arriving fails after 30 seconds (#1072)

Until now `<daw-editor>` waited for ever on a request for a clip's audio that hung. Now the clip's source fails after 30 seconds without data (no response yet, or no new bytes): `daw-clip-error` with an `Error` whose `name` is `'TimeoutError'` (and `daw-track-error` when every clip of the track failed), and `editor.retryTrack(trackId)` loads it again. A download that keeps arriving is never cut off. There is no attribute for the time: tracks declared in markup always load with 30 seconds, and an arrangement you hand in sets its own, `createArrangement({ tracks, sourceStallTimeout })` in milliseconds (`Infinity` for the old wait).

**Find:** `daw-clip-error` and `daw-track-error` handlers that treat every error as final.

```bash
grep -rnE "daw-(clip|track)-error" src
```

**Replace with:** nothing has to change. A handler can tell a stalled download apart with `event.detail.error instanceof Error && event.detail.error.name === 'TimeoutError'` on `daw-clip-error` and offer `editor.retryTrack(event.detail.trackId)`.

### One take records at a time (#1050)

Until now `editor.startRecording(stream, { trackId })` on a second track, while a take was running on another, started a second take. `stopRecording()`, `pauseRecording()` and `resumeRecording()` take no track id and acted on the first take only, so the second could not be stopped or paused on its own. Now the second call warns (`A take is running on track "…"; recording on track "…" was not started. …`) and starts nothing; the running take is not touched. The refusal is a console warning only: the promise resolves and no event fires, so check `editor.isRecording` before the call when the page needs to know. A call made while the first take is still starting is refused the same way.

**Find:** calls of `startRecording` that can run while a take is in progress.

```bash
grep -rnE "startRecording\(" src
```

**Replace with:** start the next take after `await editor.stopRecording()` (a start made before the stop has finished is refused too).

```javascript
// Before: two takes at once
await editor.startRecording(stream, { trackId: 'vocals' });
await editor.startRecording(stream, { trackId: 'guitar' });

// After: one after the other
await editor.startRecording(stream, { trackId: 'vocals' });
// ...
await editor.stopRecording();
await editor.startRecording(stream, { trackId: 'guitar' });
```

Recording onto several tracks at once is planned ([#471](https://github.com/naomiaro/waveform-playlist/issues/471)).

### A `<daw-annotation>`'s attributes and text are the declaration; read edits from the properties (#983)

Until now the `<daw-annotation>` elements were the data, and every edit wrote them: a drag, a boundary key and the tempo sweep wrote `start`, `end`, `start-tick` and `end-tick`, a set of `start` or `end` from code reflected to the attribute, the tick setters wrote theirs, and an edit in `<daw-annotation-list>` changed the element's text. Now each `<daw-annotation-track>` owns its annotations in a store, and the attributes and text stay as the page wrote them, as `<input value>` stays while `input.value` changes. A page that reads an edit from the markup (the attribute, `textContent`, `outerHTML`, `cloneNode`) reads what it declared, not what the user did.

**Find:**

```bash
grep -rnE "getAttribute\(.(start|end|start-tick|end-tick).\)" src
grep -rlE "daw-annotation" src | xargs -r grep -HnE "textContent|outerHTML|innerHTML|cloneNode"
```

Also look for code that serialises a `<daw-annotation-track>` (`outerHTML`, `innerHTML`, `cloneNode(true)`) to save the annotations, or that renders the attributes again from its own copy of them.

**Replace with:**

| You read                                                                      | Now                                                                                                                                               |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `annEl.getAttribute('start')`, `'end'`, `'start-tick'`, `'end-tick'`          | `annEl.start`, `annEl.end`, `annEl.startTick`, `annEl.endTick`                                                                                    |
| `annEl.textContent`, or the text of the list                                  | `annEl.toAnnotationData().lines`, or `track.annotations`                                                                                          |
| the id an element ended up with                                               | `annEl.annotationId`                                                                                                                              |
| all the annotations                                                           | `track.annotations` (a fresh copy in time order), or `track.annotationStore.getAnnotations()` (a frozen array that stays the same until a change) |
| a change (a `MutationObserver` on the attributes, or `daw-annotation-update`) | `track.annotationStore.subscribe(listener)`; `daw-annotation-update` still fires, now also for a text change                                      |

To save, read `track.annotations`; to restore, render `<daw-annotation>` elements from the saved list. The store has no write side for a page: a page changes annotations through the elements (an attribute or property set, a text change, an `id` change, adding, removing or moving an element). Render the attributes once: an app that copies the store into its own state and renders it back into `start` and `end` sends the previous value back as a request while the user drags.

```javascript
// Before: the edits were in the markup
const saved = [...track.querySelectorAll('daw-annotation')].map((el) => ({
  id: el.id,
  start: Number(el.getAttribute('start')),
  end: Number(el.getAttribute('end')),
  text: el.textContent.trim(),
}));

// After
const saved = track.annotations; // { id, start, end, lines, startTick?, endTick? }
const stop = track.annotationStore.subscribe(() => save(track.annotationStore.getAnnotations()));
```

Other changes in the same release: setting `start` or `end` of a live tick-based annotation in an editor is refused with a warning (set `startTick` / `endTick`); an element whose `id` another element of the track holds is detached (`:state(detached)`, one warning) and does not enter; removing an element and putting it back in a later task enters it from its declaration; it needs `@waveform-playlist/core` 13 (see [the peers entry](#install-the-new-peers-waveform-playlistcore-13-waveform-playlistengine-14-dawcoretransport-0016)). The whole list is in [COMPONENTS.md](./COMPONENTS.md#daw-annotation).

### An invalid number attribute draws its default or is ignored (#980)

Until now most number attributes handed on whatever `Number()` made of the text: `<daw-editor wave-height="abc">` reported `NaN`, `""` was `0`, removing the attribute read `null`, and on a track in the arrangement `<daw-track volume="abc">` put `NaN` into the mix. Now a number that only changes how something is drawn falls back to its default, as `<canvas height>` does, and a number that places, mixes or shapes something is refused, so a typo moves nothing. The attribute always keeps the page's text. The whole table is [Number Attributes](./COMPONENTS.md#number-attributes).

| Attributes                                                                                                    | Before                                                                                                                        | Now                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wave-height`, `bar-width`, `bar-gap` (`<daw-editor>`, `<daw-player>`), `clip-header-height` (`<daw-editor>`) | the property reported `NaN`, a negative number, or `0` for `""` and `"0"`; `null` after the attribute was removed             | the default, with a warning (0 too for the heights and `bar-width`); the default after removal; the leading number is read (`"64px"` is 64)                   |
| `samples-per-pixel`, `ticks-per-pixel`                                                                        | ignored without a warning: the previous zoom stayed, also after the attribute was removed                                     | the default (`1024`, `24`), with a warning; the default after removal                                                                                         |
| `playback-rate`                                                                                               | `""` played at 0.25                                                                                                           | `""` plays at 1, with a warning                                                                                                                               |
| `<daw-track>` `volume`, `pan`; `<daw-clip>` `start`, `duration`, `offset`, `gain`, `fade-in`, `fade-out`      | taken as given: `NaN`, a negative number, a pan of 5, `""` as 0; `null` after removal                                         | ignored with a warning (the value stays); pan from -1 to 1; the default after removal (a clip in the arrangement keeps its length when `duration` is removed) |
| `<daw-annotation>` `start`, `end`, `start-tick`, `end-tick`; `<daw-clip>` `midi-channel`, `midi-program`      | refused with a warning, but `""` was taken as 0, and for the ticks and MIDI values `"+5"`, `" 5"` and `"1e1"` (10) were taken | refused too                                                                                                                                                   |
| `<daw-editor>` `bpm`, `ppqn`                                                                                  | ignored without a warning; the value stayed after removal too                                                                 | ignored with a warning; `ppqn` takes a whole number only; removal sets `120` / `960`                                                                          |

The refused attributes (the last three rows) take only text that is all a number, as `<input type=range>` does: `" 96"`, `"96bpm"`, `"0x60"`, `"1.5s"` and `"2,5"` are refused (`Number()` read `" 96"` and `"0x60"` as 96 before), and `"480.5"` or `"1e2"` for a tick, a MIDI value or `ppqn`. A property set follows the same rules (`trackEl.volume = NaN` is refused; `editor.waveHeight = NaN` draws the default); `undefined` set from code is refused for these values (`clipEl.start = undefined` gave a loaded clip a `NaN` start), and `null` asks for the default, as removing the attribute does.

`editor.addTrack`, `updateTrack`, `addClip` and `updateClip` check the same numbers: a field that is invalid is left out with a warning, and the other fields apply (an added track or clip takes the default for it). Before, they passed any value on (read: `updateTrack(id, { volume: 'abc' })` wrote it into the mix).

**Find:** every use of these attributes (in markup and `setAttribute`), to check its value against the table, and code that tests one of these properties for `NaN`, `null` or finiteness, sets one (a value that may be `undefined` is now refused), or calls these methods:

```bash
grep -rnE "(^|[[:space:]<])(wave-height|bar-width|bar-gap|clip-header-height|samples-per-pixel|ticks-per-pixel|playback-rate|fade-in|fade-out|volume|pan|start|end|duration|offset|gain|bpm|ppqn|start-tick|end-tick|midi-channel|midi-program)=|(set|remove)Attribute\\(['\"\`](wave-height|bar-width|bar-gap|clip-header-height|samples-per-pixel|ticks-per-pixel|playback-rate|fade-in|fade-out|volume|pan|start|end|duration|offset|gain|bpm|ppqn|start-tick|end-tick|midi-channel|midi-program)['\"\`]" src
grep -rnE '(isNaN|isFinite)\([^)]*\.(waveHeight|barWidth|barGap|clipHeaderHeight|fadeIn|fadeOut|volume|pan|start|duration|offset|gain)[^A-Za-z]|\.(waveHeight|barWidth|barGap|clipHeaderHeight|fadeIn|fadeOut|volume|pan|start|duration|offset|gain) *[!=]==? *(null|undefined)|(null|undefined) *[!=]==? *[A-Za-z_$.]*\.(waveHeight|barWidth|barGap|clipHeaderHeight|fadeIn|fadeOut|volume|pan|start|duration|offset|gain)[^A-Za-z]|\.(waveHeight|barWidth|barGap|clipHeaderHeight|fadeIn|fadeOut|volume|pan|start|duration|offset|gain|bpm|ppqn|startTick|endTick|midiChannel|midiProgram) *= *([^=]|$)|Object\.assign\(|\.(addTrack|updateTrack|addClip|updateClip)\(' src
```

**Replace with:** a plain number in the attribute, and the default where the code expected `NaN` or `null`:

```html
<!-- Before: trackEl.volume read NaN, and NaN went into the mix -->
<daw-track volume="0.8x"></daw-track>
<!-- After -->
<daw-track volume="0.8"></daw-track>
```

```javascript
// Before: a <daw-clip> outside an editor
clipEl.removeAttribute('gain');
clipEl.gain; // null
// After
clipEl.gain; // 1, the default (on a clip in the arrangement, a request for gain 1)
```

### The elements no longer write their default attributes; `time-format` is the starting format (#976)

In 0.0.38 some elements wrote attributes onto the page's markup when they connected or changed. Now the markup stays as the page wrote it, as for the native form controls:

- `<daw-annotation-track>` no longer writes `box-label="text"` or `name=""`, `<daw-annotation>` no longer writes `start="0"` or `end="0"`, and `<daw-annotation-list>` no longer writes `time-display="time"` when the page gave none. Removing one of these attributes goes back to its default (it set the property to `null`; on `<daw-annotation>` that was refused with a warning).
- A value an element refuses keeps the page's text: `<daw-annotation start="abc">` keeps `start="abc"` and `start` reads 0 (the attribute was rewritten to `start="0"`).
- `<daw-annotation-track>` and `<daw-annotation>` no longer write `style="display: none;"`: each has a shadow root with no slot and `:host { display: none }`, so their text is still not drawn. A page stylesheet that sets their `display` now takes effect, and draws an empty box.
- `<daw-editor time-format>` is the starting format, as `<input value>` is. `editor.timeFormat`, `setTimeFormat()` and a pick in `<daw-time-format>` no longer write the attribute. A later change of the attribute still sets the format, and removing it goes back to `'hh:mm:ss.sss'` (it warned and kept the format).

**Find:** selectors and reads of these attributes, and stylesheets that set `display` on `daw-annotation` or `daw-annotation-track`:

```bash
grep -rnE "box-label|time-display|(^|[^-])time-format|(get|has|remove)Attribute\(['\"](name|start|end)['\"]\)" src
grep -rnE -A5 "(^|[^<A-Za-z-])daw-annotation(-track)?([[:space:]:,[][^'\"<>;]*)?(\{|,[[:space:]]*$)" src
```

(the second prints each stylesheet selector that names these elements, on the `{` line or as a line of a selector list ending in a comma, with the five lines after it, where a `display` declaration would be.)

**Replace with:** the property, or the `daw-time-format-change` event for the live format:

```javascript
// Before: the attribute followed every pick in <daw-time-format>
const format = editor.getAttribute('time-format');
// After
const format = editor.timeFormat;
editor.addEventListener('daw-time-format-change', (e) => show(e.detail.format));
```

A stylesheet that selected on the written attribute (`daw-editor[time-format="seconds"]`) no longer matches after a pick: set a class from the event instead.

### What the page adds or removes is not an undo step, and loading no longer clears the history (#994, #848)

In 0.0.38 every track that finished loading cleared the undo history, so a track added later (`addTrack()`, an appended `<daw-track>`, a file drop, `loadMidi()`) wiped the steps made before it. A `<daw-clip>` appended (or `addClip()`) was an undo step, and so was a `<daw-track>` or `<daw-clip>` removed from the page, which an Undo brought back as a track or clip with no element. Now:

- Loading never clears the history.
- A `<daw-track>` or `<daw-clip>` the page adds, at load or later, and a track or clip from `editor.addTrack()` / `editor.addClip()` are no undo step: no Undo takes them out. Pass `{ undoable: true }` to `addTrack(config, options)` or `addClip(trackId, config, options)` for a user's own "Add track" button.
- A `<daw-track>` or `<daw-clip>` the page removes is gone for good, with no undo step. `editor.removeTrack()`, `editor.removeClip()` and `<daw-remove-track-button>` are one undo step each.
- A file drop, a `loadFiles()` call and a `loadMidi()` call are one undo step for all the tracks they add. `loadFiles(files, { undoable: false })` and `loadMidi(src, { undoable: false })` add with no step, for content the page loads itself.

**Find:** code that clears the history after loading, adds content for the user, or removes elements as the user's edit:

```bash
grep -rnE "clearHistory|addTrack\(|addClip\(|loadFiles\(|loadMidi\(|\.remove\(\)" src
```

**Replace with:** no `clearHistory()` after the page's own content; `{ undoable: true }` on a call made for the user; `editor.removeTrack()` where the user's removal should be undoable:

```javascript
// Before
await editor.addTrack({ name: 'Vocals', clips: [{ src: '/vox.opus' }] });
editor.engine.clearHistory();
deleteButton.onclick = () => trackEl.remove();

// After
await editor.addTrack({ name: 'Vocals', clips: [{ src: '/vox.opus' }] });
deleteButton.onclick = () => editor.removeTrack(trackEl.trackId);
```

### Mixer changes and renames are undo steps (#843, #848)

In 0.0.38 a volume, pan, mute or solo change was never an undo step, and Undo after a fader move undid the edit before it. Now each is one step: one per slider drag or key press, per Mute or Solo click, per `<daw-track>` property set or attribute change (mix changes made in one synchronous run are one step), and per `editor.updateTrack()` call (calls that share `{ gesture }` are one step). Undo moves the fader back, and `editor.tracks` and the track controls show the mix of the state it returns to. A rename (`name` attribute or property, `updateTrack({ name })`) is an undo step too.

A take mutes the track it records onto without changing its mute: the track's controls show it muted during the take, its Mute button is unavailable then, and a mute changed during the take stays after it (in 0.0.38 the end of the take wrote the mute from before it back).

**Find:** code that drives the mix continuously (automation), and code that expects Undo to skip mix changes:

```bash
grep -rnE "updateTrack\(|\.(volume|pan|muted|soloed) *= *[^=]|\.undo\(" src
```

**Replace with:** for automation, the arrangement's setters with `{ undoable: false }`, which write the value with no undo step:

```javascript
// Before: no undo step either way
trackEl.volume = level;
// After: trackEl.volume = level would be one undo step per call
editor.arrangement.setTrackVolume(trackEl.trackId, level, { undoable: false });
```

### `daw-track-control` is removed: call `editor.updateTrack` (#966)

The `daw-track-control` event and its `DawTrackControlDetail` type are gone. The strip dispatched it (bubbling and composed) with `{ trackId, prop, value }` when its Mute, Solo or a slider changed, and the editor acted on it: for a `prop` of `volume`, `pan`, `muted` or `soloed` it selected the track (firing `daw-track-select` when it was not selected already) and changed the mix. The strip's controls now call `editor.updateTrack`, and no code dispatches the event. An event you dispatch with this name is ignored.

**Find:**

```bash
grep -rnw -e daw-track-control -e DawTrackControlDetail src
```

**Replace with:**

| You used it to                                                            | Now                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| change the mix (dispatching `daw-track-control`)                          | `editor.updateTrack(trackId, { [prop]: value })`; pass `{ gesture: g.id }` (`g` from `createMixerGesture()` in `@waveform-playlist/core`) to make the calls of one slider drag one undo step; set `editor.selectedTrackId = trackId` where you wanted the track selected too |
| learn that the strip changed the mix (a listener for `daw-track-control`) | `editor.arrangement.subscribe(…)`, and read the mix from `editor.tracks` (the listener is called for every change, an Undo included)                                                                                                                                         |

```javascript
// Before
editor.dispatchEvent(
  new CustomEvent('daw-track-control', { detail: { trackId, prop: 'volume', value: 0.5 } })
);
editor.addEventListener('daw-track-control', (e) => {
  const { trackId, prop, value } = e.detail;
  showMix(trackId, prop, value);
});

// After
editor.updateTrack(trackId, { volume: 0.5 });
editor.arrangement.subscribe(() => {
  for (const t of editor.tracks) showMix(t.trackId, 'volume', t.volume);
});
```

### `<daw-track-controls>` no longer has `volume`, `pan`, `muted` or `soloed` (#966)

The strip reads the mix from its editor, and its controls draw what the editor reports (they follow Undo and Redo). These properties were set by the editor on its own strips from its track's mix (again whenever that value changed); a page that made a strip itself set them by hand. Setting one only redrew the strip: it changed no mix.

**Find:**

```bash
grep -rnwE 'volume|pan|muted|soloed' src
```

(and keep the hits on a `<daw-track-controls>`.)

**Replace with:** `trackId` and `editor` (see the `trackName` entry below):

```javascript
// Before: drew these values on the strip, and changed no mix
strip.volume = 0.5;
strip.muted = true;

// After: the strip draws the editor's mix
strip.trackId = id;
strip.editor = editor;
```

To change the mix itself (which the old properties never did), call `editor.updateTrack(id, { volume: 0.5, muted: true })`: an undo step, drawn by the strip.

### `editor.selectedTrackId` no longer follows `editor.engine.selectTrack()` (#966)

`editor.selectedTrackId` was read-only and copied the engine's selection, so `editor.engine.selectTrack(trackId)` selected a track (the property and the highlighted row followed). The editor now owns the selection and hands it to the engine; a call of `editor.engine.selectTrack()` changes neither `editor.selectedTrackId`, the highlighted row nor the track `editor.splitAtPlayhead()` splits (#971).

**Find:**

```bash
grep -rnE 'engine\??\.selectTrack' src
```

**Replace with:** set `editor.selectedTrackId` (writable since #966). An id that `editor.tracks` lists selects that track and fires `daw-track-select`; `null` clears the selection (no event); another id is refused with a warning.

```javascript
// Before
editor.engine.selectTrack(trackId);

// After
editor.selectedTrackId = trackId;
```

### The strip's words and spoken names changed, and a press in a strip selects its track (#966, #484)

`<daw-track-controls>` (the strip in the editor's controls column) is made of the track control elements, with every word from `editor.trackControlStrings`:

|                               | In 0.0.38                                                                                 | Now                                                                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Slider words                  | `VOL`, `PAN` (`Vol` and `Pan` in capitals)                                                | `Volume`, `Pan`, not in capitals                                                                                                |
| Mute and Solo                 | drawn `M` / `S`, named by their text, tooltip `Mute` / `Solo`, state by a class           | drawn `M` / `S`, named and titled `Mute, <track name>` / `Solo, <track name>`, state in `aria-pressed`                          |
| Sliders                       | no name                                                                                   | `Volume, <track name>`, `Pan, <track name>`; the value spoken in words (`Left 30`)                                              |
| Remove, move and grip buttons | `×` (tooltip `Remove track`), `Move track up`, `Move track down`, `Drag to reorder track` | `Remove track <track name>`, `Move track up <track name>`, `Move track down <track name>`, `Drag to reorder track <track name>` |

The label column is wider and the sliders narrower. A pointerdown or a focus anywhere in a strip selects its track (`daw-track-select`), also on its remove, grip and move buttons and with Tab; in 0.0.38 only a change of the mix selected it. A click on a slider's word or readout focuses the slider.

**Find:** tests and scripts that find the strip's controls by their old names or words:

```bash
grep -rnE --exclude-dir=node_modules "['\"](Vol|VOL|M|S|Mute|Solo|Remove track|Move track (up|down)|Drag to reorder track)['\"]" .
```

**Replace with:** the new names, or your own words through `editor.trackControlStrings` (English for each key left out):

```javascript
// Before
page.getByRole('button', { name: 'M' });
// After
page.getByRole('button', { name: 'Mute, Vocals' });
// Or your own words
editor.trackControlStrings = { volume: 'Vol', muteLabel: (name) => `Mute ${name}` };
```

For capitals, style the forwarded parts: `daw-editor::part(track-controls-volume-label) { text-transform: uppercase; }`.

### The editor's internal handlers and controllers are no longer exported (#971)

The package exported parts of `<daw-editor>`'s own wiring: the handlers and controllers it builds, and the host and engine types they are built with. Using one meant rebuilding what the editor passes them (its selected track, its private fields, stop and play closures that keep `daw-timeupdate` from jumping back). The base class and helpers of dawcore's transport buttons, the time-display helpers, `isDomClip` and `ANNOTATION_LANE_HEIGHT` were exported too, never documented for use outside dawcore. All of them are internal now, and the elements behave as before:

| No longer exported                                                                                  | Use instead                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `splitAtPlayhead`, `SplitHost`, `SplitEngineContract`                                               | `editor.splitAtPlayhead()` on the track `editor.selectedTrackId` names; without an editor, `engine.splitClip(trackId, clipId, at)` (a time in seconds) (it splits one given clip: finding the clip under the playhead, stopping and resuming playback and firing `daw-clip-split` are yours) |
| `ClipPointerHandler`, `ClipPointerHost`, `ClipEngineContract`, `PointerEngineContract`              | the editor's `interactive-clips`; `daw-clip-move` and `daw-clip-trim` to follow a drag                                                                                                                                                                                                       |
| `PlaybackAnimationController`, `PlayheadLike`, `PlaybackAnimationOptions`                           | `daw-timeupdate` on the editor                                                                                                                                                                                                                                                               |
| `RecordingController`, `RecordingSession`                                                           | `editor.startRecording()` / `stopRecording()` and the `daw-recording-*` events                                                                                                                                                                                                               |
| `SpectrogramController`                                                                             | `render-mode="spectrogram"` on a `<daw-track>`, and the editor's spectrogram properties                                                                                                                                                                                                      |
| `ExportAudioHost`                                                                                   | `editor.exportAudio(options)`                                                                                                                                                                                                                                                                |
| `DawTransportButton`, `resolveTransportTarget`, `targetSupports`, `warnOnce`, `warnUnsupportedOnce` | `<daw-play-pause-button>`, `<daw-stop-button>` and `<daw-record-button>` inside `<daw-transport for>`; for a button of your own, call the editor's `togglePlayPause()`, `play()`, `pause()`, `stop()`                                                                                        |
| `TIME_DISPLAY_FORMATS`, `isTimeDisplayFormat`, `formatDisplayTime`                                  | `<daw-time-display>` and `<daw-time-format>`, or `editor.timeFormat` (the type `TimeDisplayFormat` stays exported)                                                                                                                                                                           |
| `parseDisplayTime`                                                                                  | nothing in dawcore (it is removed); `parseTime` from `@dawcore/react/ui` reads text by the same rule, with `'hh:mm:ss.uuu'` for dawcore's `'hh:mm:ss.sss'` (`@dawcore/react` needs `react`, `react-dom`, `styled-components` and `@dnd-kit/*` as peers)                                      |
| `isDomClip`                                                                                         | `clip.kind === 'dom'` on an entry of `editor.tracks[i].clips`                                                                                                                                                                                                                                |
| `ANNOTATION_LANE_HEIGHT`                                                                            | the `height` attribute of `<daw-annotation-track>`: each lane is drawn at its own height, 32 px when none is set                                                                                                                                                                             |

`RecordingOptions` and `ExportOptions` (the arguments of `startRecording` and `exportAudio`) and `AudioResumeController` (made for use on your own Lit elements) stay exported.

**Find:**

```bash
grep -rnwE 'splitAtPlayhead|SplitHost|SplitEngineContract|ClipPointerHandler|ClipPointerHost|ClipEngineContract|PointerEngineContract|PlaybackAnimationController|PlayheadLike|PlaybackAnimationOptions|RecordingController|RecordingSession|SpectrogramController|ExportAudioHost|DawTransportButton|resolveTransportTarget|targetSupports|warnOnce|warnUnsupportedOnce|TIME_DISPLAY_FORMATS|isTimeDisplayFormat|formatDisplayTime|parseDisplayTime|isDomClip|ANNOTATION_LANE_HEIGHT' src
```

These matches stay: `editor.splitAtPlayhead()` (the editor's method), the `splitAtPlayhead` key of `<daw-keyboard-shortcuts>`' `splittingShortcuts`, and a `warnOnce` of your own.

**Replace with:** the editor's method, attribute or event in the table.

```javascript
// Before
import { splitAtPlayhead } from '@dawcore/components';
splitAtPlayhead({ engine, effectiveSampleRate, currentTime, isPlaying, dispatchEvent, stop, play });

// After
editor.selectedTrackId = trackId;
editor.splitAtPlayhead();
```

### Clips on a track cannot overlap (#859)

In 0.0.38 two clips of one track could overlap, and they played on top of each other. Now clips may touch but not overlap, and a clip that would overlap another clip of its track is refused with `daw-clip-error` (`{ trackId, clipId, error }`):

- a declared `<daw-clip>` that overlaps an earlier clip of its track when the track enters (the track enters with its other clips);
- a `<daw-clip>` appended to a track, or moved into one, where it would overlap; `editor.addClip()` of such a clip rejects;
- a change of a clip's `start`, `duration` or `offset` (the attribute, the property, `editor.updateClip()`) that would make it overlap: it changes nothing.

**Find:** markup and data with clips of one track that overlap (two takes layered on one track, a crossfade made by overlapping clips), and the calls that place clips:

```bash
grep -rnE "<daw-clip|addClip\(|updateClip\(" src
```

**Replace with:** each overlapping clip on a track of its own, and a `daw-clip-error` listener to hear of a refused clip:

```html
<!-- Before: two clips of one track overlap from 4 s to 5 s -->
<daw-track name="Vocals">
  <daw-clip src="/take1.opus" start="0" duration="5"></daw-clip>
  <daw-clip src="/take2.opus" start="4" duration="5"></daw-clip>
</daw-track>
<!-- After -->
<daw-track name="Vocals take 1">
  <daw-clip src="/take1.opus" start="0" duration="5"></daw-clip>
</daw-track>
<daw-track name="Vocals take 2">
  <daw-clip src="/take2.opus" start="4" duration="5"></daw-clip>
</daw-track>
```

### The strip's request events are removed: call the editor (#484)

`daw-track-remove`, `daw-track-reorder` and `daw-track-reorder-grab` are gone, and so is the `DawTrackRemoveDetail` type. The strip dispatched them (bubbling and composed) for the editor to act on; its buttons now call the editor, and no code dispatches them. An event you dispatch with one of these names is ignored.

**Find** (`-w` keeps out `daw-track-removed`, which stays):

```bash
grep -rnw -e daw-track-remove -e daw-track-reorder -e daw-track-reorder-grab -e DawTrackRemoveDetail src
```

**Replace with:**

| You used it to                                                                                 | Now                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| learn that a track was removed (a listener for `daw-track-remove`)                             | listen for `daw-track-removed` (`{ trackId }`), fired after a track the editor held is removed (its `<daw-track>` taken out of the editor, or `removeTrack()`, a remove button included), and not while the editor is out of the page |
| remove a track (dispatching `daw-track-remove`)                                                | `editor.removeTrack(trackId)`, or a `<daw-remove-track-button>`                                                                                                                                                                       |
| move a track one place (dispatching `daw-track-reorder`)                                       | `editor.reorderTrack(trackId, toIndex)`, or a `<daw-move-track-button direction="up\|down">`                                                                                                                                          |
| learn that a track was moved (a listener for `daw-track-reorder`)                              | `editor.arrangement.subscribe(…)`, and read the order from `editor.tracks`                                                                                                                                                            |
| start the editor's reorder drag from a grip of your own (dispatching `daw-track-reorder-grab`) | put that grip's markup inside a `<daw-track-grip>`: its content is what it draws                                                                                                                                                      |

```javascript
// Before
editor.dispatchEvent(new CustomEvent('daw-track-remove', { detail: { trackId } }));
editor.dispatchEvent(
  new CustomEvent('daw-track-reorder', { detail: { trackId, fromIndex: 2, toIndex: 1 } })
);

// After
editor.removeTrack(trackId);
editor.reorderTrack(trackId, 1);
```

```html
<!-- Or an element linked to the track, anywhere on the page -->
<daw-remove-track-button for="vox">Delete</daw-remove-track-button>
<daw-editor><daw-track id="vox" name="Vocals" src="/vox.opus"></daw-track></daw-editor>
```

`<daw-remove-track-button>` draws its content but is named by `trackControlStrings.removeTrack` (`Remove track Vocals`): set `label` to name it yourself.

### `<daw-track-controls>` no longer has `trackName`, `trackIndex` or `trackCount` (#484)

The strip reads the track's name and position from its editor. These properties were set by the editor; only a page that made a strip itself set them.

**Find:**

```bash
grep -rnwE 'trackName|trackIndex|trackCount' src
```

(and keep the hits on a `<daw-track-controls>`.)

**Replace with:** `trackId` and `editor`, which link every element of the strip to the track:

```javascript
// Before
strip.trackId = id;
strip.trackName = 'Vocals';
strip.trackIndex = 0;
strip.trackCount = 3;

// After: the name and the position come from the editor
strip.trackId = id;
strip.editor = editor;
```

A strip with no `trackId` + `editor` and no `<daw-track>` around it draws no name and its controls unavailable (`aria-disabled="true"`). To lay a track's controls out yourself, use the elements (`<daw-track-name>`, `<daw-mute-button>`, …) with `for` or `trackId` + `editor` instead of a strip, or put them (or a strip) in the track's `slot="controls"` content, where they link by nesting (see [Custom controls rows](#custom-controls-rows-slotcontrols)).

### A track with no name stores an empty name (#484)

A track declared with no `name`, added with none (`addTrack()`) or renamed to `''` (`trackEl.name`, `updateTrack`) is stored with the name `''`. `editor.tracks[i].name` reads `''` for it, as `trackEl.name` does (it read `'Untitled'`). A name that is not a string (`0`, `false`) is stored as `''` too. The strip, the track elements and the clip header still show `Untitled` for it, from `editor.trackControlStrings.untitledTrack`, which an app can translate.

**Find:** the places you show or compare a track's name read from `editor.tracks`, and the word `Untitled` in your code:

```bash
grep -rn -e 'tracks\[.*\]\.name' -e '\.name ===' -e Untitled src
```

**Replace with:** a fallback where you show the name, and a check for `''` where you compared with `'Untitled'`:

```javascript
// Before
label.textContent = editor.tracks[i].name;
const unnamed = editor.tracks[i].name === 'Untitled';

// After
label.textContent = editor.tracks[i].name || 'Untitled';
const unnamed = editor.tracks[i].name === '';
```

Or show the name with a `<daw-track-name>`, which draws `untitledTrack` for an empty name.

### Content inside a `<daw-track>` is no longer drawn (#484)

A `<daw-track>` now has a shadow root that draws only its `slot="controls"` content (the track's own controls row). Any other content of a `<daw-track>` (text, an element without `slot="controls"`) is not drawn. Before, a `<daw-track>` drew its whole content: below the editor's rows, or where it sat when it was in no editor. `<daw-clip>` children are unchanged (they draw nothing themselves), and every child stays a light-DOM child (`trackEl.querySelectorAll('daw-clip')`, `el.closest('daw-track')`).

**Find:** children of a `<daw-track>` other than `<daw-clip>`, in your markup and in the code that adds to a track element:

```bash
grep -rnE -A5 '<daw-track([[:space:]>]|$)' src
grep -rnE "(append|appendChild|prepend|insertBefore|innerHTML|replaceChildren|insertAdjacent)" src
```

(and keep the hits that put something other than a `<daw-clip>` into a `<daw-track>`.)

**Replace with:** put the content outside the editor, or, when it belongs to the track's row in the controls column, mark it `slot="controls"`:

```html
<!-- Before: drawn below the editor's rows -->
<daw-track name="Vocals" src="/vox.opus">
  <span class="note">Lead take</span>
</daw-track>

<!-- After: the track's row in the controls column -->
<daw-track name="Vocals" src="/vox.opus">
  <div slot="controls"><daw-track-name></daw-track-name> <span class="note">Lead take</span></div>
</daw-track>
```

Content in `slot="controls"` replaces the track's strip; put `<daw-mute-button>`, `<daw-volume-slider>` and the other track elements (or a `<daw-track-controls>`) in it to keep them.

### A `slot` attribute on a child of `<daw-editor>` is ignored (#484)

`<daw-editor>` assigns its children to its slots itself. A direct child with a `slot` attribute (any name) is drawn below the editor's rows like any other child; before, it matched no slot of the editor and was not drawn.

**Find:**

```bash
grep -rn 'slot=' src
```

(and keep the hits on a direct child of a `<daw-editor>`.)

**Replace with:** take the element out of the editor, or hide it with the `hidden` attribute:

```html
<!-- Before: not drawn -->
<daw-editor>
  <div slot="data" class="session-data">…</div>
</daw-editor>

<!-- After -->
<daw-editor>
  <div class="session-data" hidden>…</div>
</daw-editor>
```

### `editor.addTrack()` resolves with the track's id and creates no element; `addClip()` creates no element (#848)

In 0.0.38 `editor.addTrack(config)` built a `<daw-track>` (with a `<daw-clip>` per clip), appended it to the editor, and resolved with that element once its audio had loaded; it rejected when the track failed to load. `editor.addClip(trackId, config)` appended a `<daw-clip>` and worked only on a track with an element. Now:

- `addTrack()` adds the track to the arrangement and resolves with its id (a string) once it has entered, before its audio has loaded. It creates no element and does not reject when the audio fails (`daw-track-error` still fires). It rejects when the track is refused or removed before it enters.
- `addClip()` adds the clip to the arrangement, creates no `<daw-clip>`, and works on every track (one with no element too). It still resolves with the clip id once the audio has loaded and rejects when it fails.
- `editor.loadMidi()` adds its tracks the same way: it creates no `<daw-track>` elements (in 0.0.38 it appended one per MIDI track), and the `trackIds` it resolves with name tracks with no element.
- Change such a track or clip through the id-keyed methods: `updateTrack`, `removeTrack`, `addTrackEffect`, `updateClip`, `removeClip`, or `editor.arrangement`.

**Find:**

```bash
grep -rnE "addTrack\(|addClip\(|loadMidi\(" src
grep -rnE "querySelector(All)?\(['\"]daw-(track|clip)" src
```

**Replace with:**

```javascript
// Before: the element, once the audio had loaded
const trackEl = await editor.addTrack({ name: 'Vocals', clips: [{ src: '/vox.opus' }] });
trackEl.volume = 0.5;
editor.removeTrack(trackEl.trackId);

// After: the id, once the track has entered
const trackId = await editor.addTrack({ name: 'Vocals', clips: [{ src: '/vox.opus' }] });
editor.updateTrack(trackId, { volume: 0.5 });
editor.removeTrack(trackId);
```

To wait for the audio, listen for `daw-track-ready` / `daw-track-error` before the call and compare `detail.trackId` with the id once it resolves: for a track with nothing to fetch, or whose audio is already loaded, they fire before the promise resolves.

### The editor writes no `<daw-track>` or `<daw-clip>` attribute and moves no element; their properties are live (#848)

In 0.0.38 the editor wrote the page's elements: `updateTrack()` set the `name`, `muted`, `soloed` and `render-mode` attributes and the `volume` and `pan` properties of the track's `<daw-track>`, `updateClip()` set the `<daw-clip>`'s properties and its `name` and `fade-type` attributes, and `reorderTrack()` (with the strip's move buttons and reorder drag) moved the `<daw-track>` element, counting its index among the `<daw-track>` elements. Now the attributes are the page's declaration, like `<input value>`:

- The editor writes no attribute of a `<daw-track>` or `<daw-clip>`. Their properties read the arrangement while it holds the element's id: `trackEl.name`, `volume`, `pan`, `muted`, `soloed`, and `clipEl.start`, `duration`, `offset`, `gain`, `name` and the MIDI fields. Setting one, or changing its attribute, is a request to the arrangement (one undo step). `render-mode` and `spectrogramConfig` are declaration only: read what is drawn from `editor.tracks[i].renderMode` / `.spectrogramConfig`.
- `reorderTrack(trackId, toIndex)` takes an index in the arrangement's order, every track counted (those with no element too), and moves no element; neither does a reorder drag or an Undo of one. `editor.tracks` lists the tracks in that order, and the new `trackEl.index` is a track's position (`-1` when it is not in the arrangement).
- A `<daw-clip>` moved into another `<daw-track>` moves its clip there, one undo step (in 0.0.38 the new track took the clip and the old one kept it too). A track where it would overlap, or of the other kind, refuses it with `daw-clip-error`.
- A split keeps the clip's id on its left half: in `daw-clip-split`, `leftClipId` is `originalClipId`, and the `<daw-clip>` follows the left half (both halves had new ids).
- `fadeIn`, `fadeOut` and `fadeType` passed to `updateClip()` change nothing (they were written to the `<daw-clip>`, which did not apply them either).
- `<daw-editor>`, `<daw-track-controls>`, `<daw-player>` and `<daw-annotation-list>` honour the `hidden` attribute (their `display` used to override it).

**Find:**

```bash
grep -rnE "(get|has)Attribute\(['\"](name|volume|pan|muted|soloed|render-mode|start|duration|offset|gain|fade-in|fade-out|fade-type)['\"]\)" src
grep -rnE "reorderTrack\(|querySelectorAll\(['\"]daw-track['\"]\)|leftClipId|rightClipId|originalClipId" src
```

**Replace with:** the property, `editor.tracks`, or `trackEl.index`:

```javascript
// Before
editor.updateTrack(id, { muted: true });
trackEl.hasAttribute('muted'); // true
const index = [...editor.querySelectorAll('daw-track')].indexOf(trackEl);

// After
trackEl.muted; // true
const index = trackEl.index; // or editor.tracks.findIndex((t) => t.trackId === id)
```

### Loading: `daw-track-ready` can fire more than once, a failed track stays, `DawTrackErrorDetail.reason` is removed (#848)

- `daw-track-ready` fires when the track's audio has loaded (its peaks are drawn a moment later; it used to wait for them), and again each time the track has loaded again after loading or failing: a clip added later, `editor.retryTrack(trackId)`. `daw-clip-ready` fires for every clip whose audio has loaded (it fired for an appended clip only).
- A track whose audio failed stays in the editor, like a broken `<img>`: its clip is drawn failed where its length is known (`--daw-clip-failed-color`), `daw-clip-error` and `daw-track-error` fire, and `editor.retryTrack(trackId)` loads it again. In 0.0.38 it was left out of the editor.
- A track removed, or an editor disconnected, while its audio loads no longer fires `daw-track-error`. The `reason` field (`'removed'` or `'disconnected'`) that marked those events is removed from `DawTrackErrorDetail`.
- After `<daw-editor>` is removed from the document, `editor.adapter` is `null` once an engine had been built (the engine disposed the adapter; in 0.0.38 the getter still returned it). Set a fresh adapter when the editor is inserted again. Its tracks, their mix and the undo history are kept (in 0.0.38 they were dropped and the declared tracks loaded again).

**Find:**

```bash
grep -rnE "daw-track-ready|daw-clip-ready|daw-track-error|\.(reason|adapter)([^A-Za-z]|$)" src
```

**Replace with:**

```javascript
// Before: once per track; a cancelled load came as an error with a reason
editor.addEventListener('daw-track-ready', (e) => onLoaded(e.detail.trackId));
editor.addEventListener('daw-track-error', (e) => {
  if (e.detail.reason) return;
  showError(e.detail.trackId, e.detail.error);
});

// After
const loaded = new Set();
editor.addEventListener('daw-track-ready', (e) => {
  if (loaded.has(e.detail.trackId)) return;
  loaded.add(e.detail.trackId);
  onLoaded(e.detail.trackId);
});
editor.addEventListener('daw-track-error', (e) => {
  // The track stays: offer editor.retryTrack(id), or editor.removeTrack(id) to drop it.
  showError(e.detail.trackId, e.detail.error);
});
```

### Escape cancels a drag, and Undo does nothing during one (#848)

- During a clip move, a clip trim, a track-reorder drag or an annotation edge drag, Escape puts everything back as it was when the drag began, and does nothing else: it does not also stop playback (`<daw-keyboard-shortcuts playback>`) or deselect an annotation. In 0.0.38 Escape did not cancel a drag: with `<daw-keyboard-shortcuts playback>` it stopped playback, and the drag went on.
- `editor.undo()`, `editor.redo()` and the `<daw-keyboard-shortcuts undo>` keys do nothing while a clip move, a clip trim or a track-reorder drag is in progress (`canUndo` and `canRedo` do not change). `editor.engine.undo()` is not blocked.
- Disconnecting the editor in the middle of a drag cancels it.

**Find:** code of your own that runs on Escape or calls Undo while the pointer may be down:

```bash
grep -rnE "'Escape'|\"Escape\"|\.undo\(|\.redo\(" src
```

**Replace with:** nothing has to change. To stop playback during a drag, call `editor.stop()` from a control of your own.

### `<daw-track kind="midi">` declares a MIDI track; `render-mode="piano-roll"` is removed (#756)

In 0.0.38 a MIDI track was a `<daw-track render-mode="piano-roll">` with `<daw-clip>` children whose `midiNotes` were set, and a track could hold audio and MIDI clips together. Now a `<daw-track>` has a `kind`, `audio` (the default) or `midi`, and holds clips of that kind only. A MIDI track is always drawn as a piano roll; `render-mode` (`waveform` or `spectrogram`) is for audio tracks. `render-mode="piano-roll"`, on the attribute or in `addTrack()` / `updateTrack()`, logs a warning that names `kind="midi"` and is drawn as `waveform`; removing `render-mode` gives `waveform` (it left `null`).

- A clip of the other kind is not added and is reported with `daw-clip-error`: a MIDI clip (no `src`) on an audio track, a `<daw-clip src>` on a MIDI track, `midiNotes` set on a source-less clip of an audio track, an `addClip()` with a `src` onto a MIDI track (it rejects). When every clip of a track is refused, the track enters with no clips and `daw-track-error` follows. An un-migrated `render-mode="piano-roll"` track shows up as these events and an empty track.
- Set `kind` before the track enters: once it has entered, `trackEl.kind` reads the kind it entered with, and a later change warns and changes nothing (the attribute keeps what the page wrote).
- `editor.loadMidi()` and `editor.addTrack({ midi })` set the kind and need no change.
- `editor.startRecording()` onto a MIDI track records nothing and fires `daw-recording-error`.
- `editor.splitAtPlayhead()` splits a MIDI clip: both halves keep its notes, channel and program (in 0.0.38 it did nothing for a MIDI clip and returned `false`).
- `editor.tracks` entries have a `kind` and a `panLaw` field: the exported `TrackDescriptor` and `TrackWithId` have both as required fields, and `TrackRenderMode` no longer includes `'piano-roll'`.

**Find:**

```bash
grep -rnE "piano-roll['\"]|render-mode=piano-roll|midiNotes|TrackDescriptor|TrackWithId" src
```

(and a `<daw-track>` that holds both `<daw-clip src>` children and clips with `midiNotes`.)

**Replace with:** `kind="midi"` on a track of MIDI clips, and audio and MIDI clips on separate tracks:

```html
<!-- Before -->
<daw-track name="Piano" render-mode="piano-roll">
  <daw-clip midi-channel="0" midi-program="0"></daw-clip>
</daw-track>
<!-- After -->
<daw-track name="Piano" kind="midi">
  <daw-clip midi-channel="0" midi-program="0"></daw-clip>
</daw-track>
```

```javascript
// Before
await editor.addTrack({ name: 'Piano', renderMode: 'piano-roll', clips: [{ midiNotes }] });
// After
await editor.addTrack({ name: 'Piano', kind: 'midi', clips: [{ midiNotes }] });
```

### Keyboard shortcuts leave keys to the focused control (#710)

`<daw-keyboard-shortcuts>` and `<daw-annotation-track keyboard-controls>` no longer take a key that the focused control uses itself. In 0.0.38 only a focused `<input>`, `<textarea>` or `contenteditable` element was left alone, and a control inside a shadow root (the strip's buttons and sliders) was not seen.

| Focus is on                                                                                       | In 0.0.38                                           | Now                                                                |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------ |
| a `<button>` you clicked or tabbed to (Mute, your own buttons)                                    | Space toggled playback and did not press the button | Space and Enter press the button                                   |
| a `<select>`                                                                                      | Space, Escape, `0` and the other shortcuts ran      | every key goes to the select                                       |
| a link                                                                                            | Space toggled playback                              | Space unchanged; Enter follows the link and runs no Enter shortcut |
| anything but a text field, while a modal `<dialog>` (or an `aria-modal="true"` container) is open | Escape stopped playback and the dialog stayed open  | Escape closes the dialog                                           |

A focused button that is unavailable (`aria-disabled="true"`, such as Stop while stopped) passes Space and Enter on to the shortcuts. The rule reads the real target from the event's composed path, so it covers controls inside shadow roots. Elements that only carry a role (`<div role="button">`) are not covered.

**Find:** flows and tests that click a button and then press Space expecting play or pause:

```bash
grep -rnE --exclude-dir=node_modules "daw-keyboard-shortcuts|keyboard-controls" .
```

**Replace with:** nothing, for most pages. A button of yours that should hand Space back to the shortcuts after a click can release focus in its click handler (`event.currentTarget.blur()`); a keyboard user who pressed it then loses their place. For key listeners of your own, `keyBelongsToFocusedControl(event)` from `@waveform-playlist/core` answers the same question.

### Track effects are pre-fader inserts, and a track keeps the pan law of its first audio (#668, #684)

A track's effects now run before its volume, pan and mute: `clips → effects → volume → pan → mute → master`. In 0.0.38 they ran last (`volume → pan → mute → effects`). This holds in `editor.exportAudio()`, on `@dawcore/transport` 0.0.16 and on `@waveform-playlist/playout` 13. What changes in the sound:

- The volume fader sets the track's level in the mix; it no longer changes how hard a compressor, limiter or distortion on the track works.
- A mono clip reaches the chain as mono at full level, not as two channels at −3 dB from a centred panner.
- Mute and solo silence a track's effect tails too.

An adapter with only the old post-fader hook (`transport.connectTrackOutput`: transport 0.0.15 and earlier, playout 12) is refused: the effect methods throw an error that names the versions to install.

Every audio track has one pan law, `'mono'` (equal power, −3 dB per side at centre) or `'stereo'` (unity at centre), decided by its first decoded audio and then kept. In 0.0.38 the law followed the track's clips (a `StereoPannerNode` takes it from the signal it receives), so the first stereo clip joining a track of mono clips, or the last one leaving, moved the mono clips by 3 dB at centre. Tracks of mono clips only, or of stereo clips only, sound as before. With effects now before the pan stage, the law is the track's own, so a stereo effect on a mono track does not change it. `<daw-track pan-law="mono|stereo">` declares the law a track enters with; the `panLaw` property, `editor.tracks[i].panLaw` and `updateTrack(id, { panLaw })` read and change it.

**Find:** tracks with level-dependent effects and a track volume other than 1, and tracks that mix mono and stereo clips:

```bash
grep -rnE "addEffect\(|addTrackEffect\(|addWamPlugin\(|addTrackWamPlugin\(|addFaustEffect\(|addTrackFaustEffect\(|setEffectsState\(|setTrackEffectsState\(" src
```

**Replace with:** nothing in the code. Where the track volume was used to drive an effect, set the effect's own input or threshold instead; for a track that should keep the stereo law with mono clips on it, declare it:

```html
<daw-track name="Room" pan-law="stereo">…</daw-track>
```

### The effect registry is imported from `@waveform-playlist/core` (#679)

`@dawcore/components` no longer exports `registerEffect`, `getEffectDefinitions`, `createEffectInstance` or the type `EffectParamDef`. All four are exported from `@waveform-playlist/core`, under the same names. (The definition and instance types moved there too, renamed: the [rename entry](#rename-first-event-fields-recording-options-effect-types-and-the-engine-class).) One registration now serves `<daw-editor>` and the React effects hooks. `EffectState` and `SerializedEffectEntry` stay exported from `@dawcore/components`.

The definition shape is the same, with an optional `label` on `EffectParamDef`. The host owns every connection out of an instance's `output` and disconnects all of them when it rewires the chain: do not connect `output` to anything inside the effect. The `native-*` built-ins are still registered when `@dawcore/components` is imported, each only when that name is not registered yet: a type you registered under a `native-*` name before the import is kept.

**Find:**

```bash
grep -rnwE "registerEffect|getEffectDefinitions|createEffectInstance|EffectParamDef" src
```

(and keep the imports from `@dawcore/components`.)

**Replace with:** the same import from `@waveform-playlist/core` (a peer of `@dawcore/components`; with a strict package manager, add it to your `package.json` to import it):

```typescript
// Before
import { registerEffect, type EffectParamDef } from '@dawcore/components';
// After
import { registerEffect, type EffectParamDef } from '@waveform-playlist/core';
```

## Examples & Documentation

- [`examples/dawcore-native/`](https://github.com/naomiaro/waveform-playlist/tree/main/examples/dawcore-native) — native transport: basics, multi-clip, metronome, beats grid, beat maps, effects, spectrogram, recording, `<daw-player>` (`pnpm example:dawcore-native`)
- [`examples/dawcore-tone/`](https://github.com/naomiaro/waveform-playlist/tree/main/examples/dawcore-tone) — Tone.js adapter: MIDI, SoundFont playback (`pnpm example:dawcore-tone`)
- [`examples/dawcore-wam/`](https://github.com/naomiaro/waveform-playlist/tree/main/examples/dawcore-wam) — WAM plugins end-to-end + in-browser Faust compilation (`pnpm example:dawcore-wam`)
- Guides: [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/docs/web-components/getting-started)

## License

MIT
