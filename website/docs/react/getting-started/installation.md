---
sidebar_position: 1
description: 'Install Waveform Playlist packages via npm or pnpm for React multitrack audio editing'
---

# Installation

## Package Manager

Install the main package, the Tone.js engine that `useToneAdapter` loads for `WebAudioProvider`, and the packages your own code imports from:

```bash npm2yarn
npm install @waveform-playlist/browser @waveform-playlist/playout @waveform-playlist/core tone @dnd-kit/react
```

If you already have React and styled-components in your project, you're ready to go!

### Types and helpers come from `@waveform-playlist/core`

`@waveform-playlist/browser` has one entry per provider. The main entry holds what works under both providers (`PlayPauseButton`, `useCurrentTime`, `WaveformViewOptions`, ...); `@waveform-playlist/browser/web-audio` holds `WebAudioProvider` and the names that need it; `@waveform-playlist/browser/media-element` holds `MediaElementProvider` and its own names; `@waveform-playlist/browser/tone-adapter` holds `useToneAdapter`, the `createAdapter` for the Tone.js engine; `@waveform-playlist/browser/tone` holds the Tone.js effects, export and meters. Import each name from the entry that exports it.

`@waveform-playlist/browser` exports its own components, hooks and types and re-exports nothing from the other packages. The types of the data you pass in (`ClipTrack`, `AudioClip`, `Fade`, `AnnotationData`) and the helpers that build it (`audioTrack`, `createTrack`, `createClipFromSeconds`) are exports of `@waveform-playlist/core`, and the pages of this documentation import them from there:

```tsx
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { audioTrack, type ClipTrack } from '@waveform-playlist/core';
```

`@waveform-playlist/core` is a dependency of `@waveform-playlist/browser`, so it is always installed with it. An import of it in your own code resolves under a package manager with a flat `node_modules` (npm) even when your project does not list it; under a strict one (pnpm) it does not. The install line above therefore names it. The same holds for `@waveform-playlist/ui-components`, also a dependency of browser, when you import from it (for example the `TimeFormat` type or `useWaveformViewInfo`), and for `@waveform-playlist/engine` when you import the `Arrangement` type (the object `useCreateArrangement` returns): add it to your project then. Keep all `@waveform-playlist/*` packages on the versions of one release, so that a single copy of each is installed.

## Peer Dependencies

Waveform Playlist requires the following peer dependencies:

| Package                      | Version                                                                                    | Purpose                                                                                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `react`                      | ^19.0.0                                                                                    | UI framework                                                                                                                                                            |
| `react-dom`                  | ^19.0.0                                                                                    | React DOM rendering                                                                                                                                                     |
| `styled-components`          | ^6.0.0                                                                                     | CSS-in-JS styling                                                                                                                                                       |
| `tone`                       | ^15.0.0                                                                                    | Web Audio framework. An optional peer: needed for `useToneAdapter` (the Tone.js engine of `WebAudioProvider`), not for `MediaElementProvider` or an adapter of your own |
| `@waveform-playlist/playout` | the range `browser` declares as its peer (the two packages have their own version numbers) | The Tone.js engine `useToneAdapter` loads when the provider builds an engine. An optional peer, so a package manager does not install it for you                        |
| `@dnd-kit/react`             | ^0.5.0                                                                                     | React bindings for drag and drop (includes `@dnd-kit/dom` and `@dnd-kit/abstract`)                                                                                      |

### Bundling without the Tone.js engine

`WebAudioProvider` loads no engine itself: its `createAdapter` prop is required, and only `useToneAdapter` (from `@waveform-playlist/browser/tone-adapter`) imports `@waveform-playlist/playout` and `tone`. With `MediaElementProvider` or an adapter of your own, install neither. For the MediaElement provider:

```bash npm2yarn
npm install @waveform-playlist/browser @waveform-playlist/media-element-playout @dnd-kit/react
```

Each engine is imported by one entry only: `@waveform-playlist/browser/tone-adapter` imports `@waveform-playlist/playout`, and `@waveform-playlist/browser/media-element` imports `@waveform-playlist/media-element-playout`. An app that imports neither entry never resolves them, so no bundler asks for an engine you did not install. An entry you do import needs its engine: `/tone-adapter` without `@waveform-playlist/playout` stops an esbuild build with `Could not resolve`, as `/media-element` does without `@waveform-playlist/media-element-playout`.

### Which Tone.js version?

`npm install tone` gives you the stable release (15.1.x). That is the default, and what the examples on this site run.

Tone.js also publishes a prerelease line, `npm install tone@next` (15.5.x), which is where its fixes land between the infrequent stable releases. Waveform Playlist supports both: every pull request is built and unit-tested against each. With `tone@next`, `configureGlobalContext({ sampleRate })` from `@waveform-playlist/playout` is honoured on the default audio context; on 15.1.x the context keeps the hardware sample rate.

`next` is a moving tag, so pin an exact version if you use it.

## Additional Packages

Depending on your needs, you may want to install additional packages:

### Annotations

For time-synchronized annotations:

```bash npm2yarn
npm install @waveform-playlist/annotations
```

Give the provider an annotation store, and render `AnnotationProvider` above the view. Without the store there are no annotations; without `AnnotationProvider` the annotation boxes and the annotation list draw nothing:

```tsx
import { useCreateAnnotationStore } from '@waveform-playlist/browser';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { AnnotationProvider } from '@waveform-playlist/annotations';

const annotationStore = useCreateAnnotationStore(() => annotations);

const createAdapter = useToneAdapter();
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  annotationStore={annotationStore}
  annotationList={{ editable: true }}
>
  <AnnotationProvider>
    <Waveform />
  </AnnotationProvider>
</WebAudioProvider>;
```

### Recording

For microphone recording:

```bash npm2yarn
npm install @waveform-playlist/recording
```

This automatically installs `@waveform-playlist/worklets`, which provides the AudioWorklet processors for recording and VU metering. See the [AudioWorklet setup guide](/docs/react/guides/recording#audioworklet-setup) for bundler configuration.

Use `useIntegratedRecording` inside a `WebAudioProvider` to combine mic access, recording, and track management:

```tsx
import { useArrangement, useSelectedTrackId } from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { useIntegratedRecording } from '@waveform-playlist/recording';
import { SegmentedVUMeter } from '@waveform-playlist/ui-components';

function RecordingControls() {
  const arrangement = useArrangement();
  const { selectedTrackId } = useSelectedTrackId();
  // The take is added to the arrangement's track: one undo step
  const { isRecording, meter, startRecording, stopRecording, requestMicAccess } =
    useIntegratedRecording(arrangement, selectedTrackId);

  return (
    <>
      <button onClick={requestMicAccess}>Enable Mic</button>
      <button onClick={isRecording ? stopRecording : () => startRecording()}>
        {isRecording ? 'Stop' : 'Record'}
      </button>
      <SegmentedVUMeter meter={meter} />
    </>
  );
}

const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <RecordingControls />
  <Waveform />
</WebAudioProvider>;
```

### Spectrogram

For spectrogram visualization (FFT computation, worker-based rendering, color maps):

```bash npm2yarn
npm install @waveform-playlist/spectrogram
```

Put `SpectrogramProvider` inside `WebAudioProvider`, around the view, to enable spectrogram features:

```tsx
import { SpectrogramProvider } from '@waveform-playlist/spectrogram';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <SpectrogramProvider config={spectrogramConfig} colorMap="viridis">
    <Waveform />
  </SpectrogramProvider>
</WebAudioProvider>;
```

## TypeScript

All packages include TypeScript definitions. No additional `@types` packages are needed.

## Next Steps

- [Basic Usage](/docs/react/getting-started/basic-usage) - Create your first playlist
