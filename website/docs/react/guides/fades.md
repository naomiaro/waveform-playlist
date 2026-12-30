---
sidebar_position: 4
description: 'Apply fade-in and fade-out effects with linear, logarithmic, exponential, and S-curve types'
---

# Fades

Add fade in and fade out effects to your audio clips for smooth transitions. Waveform Playlist supports four different fade curve types to suit different audio scenarios.

## Fade Types

### Linear

Volume changes at a constant rate, creating a straight-line transition.

**Best for:** General purpose fading, predictable behavior

```
Volume
  |    ╱
  |   ╱
  |  ╱
  | ╱
  |╱_________ Time
```

### Logarithmic

Fast initial change that gradually slows down. Mimics human hearing perception.

**Best for:** Natural-sounding fade outs, music endings

```
Volume
  |    ___
  |   ╱
  |  ╱
  | ╱
  |╱_________ Time
```

### Exponential

Slow initial change that accelerates toward the end.

**Best for:** Fade ins, dramatic builds

```
Volume
  |        ╱
  |       ╱
  |     ╱
  |___╱
  |__________ Time
```

### S-Curve

Smooth, gradual start and end with faster transition in the middle. Provides the smoothest perceived transition.

**Best for:** Crossfades, seamless transitions, professional audio work

```
Volume
  |      ___
  |     ╱
  |    │
  |   ╱
  |__╱_______ Time
```

## Basic Usage

### Using audioTrack()

The simplest way to add fades is through the options of `audioTrack()`:

```tsx
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function MyEditor() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({
      src: '/audio/vocals.mp3',
      name: 'Vocals',
      fadeIn: { duration: 2, type: 'linear' },
      fadeOut: { duration: 2, type: 'logarithmic' },
    }),
  ]);

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <Waveform />
    </WebAudioProvider>
  );
}
```

### Showing the Fade Curves

The fades are applied to the audio whatever the view draws. To draw each clip's fade-in and fade-out curve over its waveform, render `<WaveformFades />` inside `<WaveformTracks>`. The ready-made `<WaveformEditor />` does (together with clip headers); `<Waveform />` does not.

Each fade is drawn as a see-through fill above the curve (the theme's `fadeOverlayColor`) and a 1 px line along it (`fadeCurveColor`, else the trim handle's `clipBoundaryColor`; see [Theming](/docs/react/guides/theming)), at the curve the players play. Fades that together run longer than the clip are played, and drawn, shortened in proportion, so they meet and do not overlap. `<daw-editor fades>` draws the same.

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformFades,
  WaveformSelection,
  WaveformPlayhead,
} from '@waveform-playlist/browser';
import { WaveformRoot, WaveformTrackControls } from '@waveform-playlist/browser/web-audio';

<WaveformRoot>
  <WaveformTimescale />
  <WaveformTrackControls />
  <WaveformTracks>
    <WaveformFades />
  </WaveformTracks>
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>;
```

See [Composing the View](/docs/react/guides/composing-the-view).

### Fade Configuration

Each fade is defined with just two properties:

```typescript
interface Fade {
  /** Duration of the fade in seconds */
  readonly duration: number;
  /** Type of fade curve (default: core's `DEFAULT_FADE_TYPE`, 'logarithmic') */
  readonly type?: FadeType; // 'linear' | 'logarithmic' | 'exponential' | 'sCurve'
}
```

**For fade in:** The fade starts at the beginning of the clip and lasts for the specified duration.

**For fade out:** The fade ends at the end of the clip, starting `duration` seconds before the clip ends.

Playback that starts inside a fade (a seek, a loop) continues it from where it had got to, on the same curve. A fade-in and a fade-out that together are longer than the clip are both shortened in proportion, so they meet and do not overlap. Playback and export place the fades by the same code.

A fade with no `type` plays logarithmic, the curve the view draws for it: core's `DEFAULT_FADE_TYPE`, which the players, the export and the drawing all read. Give `type: 'linear'` for a linear fade.

## Fade Type Comparison

| Type          | Fade In    | Fade Out   | Use Case                     |
| ------------- | ---------- | ---------- | ---------------------------- |
| `linear`      | Good       | Good       | General purpose              |
| `logarithmic` | Acceptable | Excellent  | Music endings, natural decay |
| `exponential` | Excellent  | Acceptable | Dramatic intros, builds      |
| `sCurve`      | Excellent  | Excellent  | Crossfades, seamless edits   |

## Advanced Usage

### Creating Clips with Fades Programmatically

For more control, create clips directly using the core library:

```tsx
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';

// Create a clip with fades
const clip = createClipFromSeconds({
  audioBuffer,
  start: 0,
  duration: audioBuffer.duration,
  offset: 0,
  name: 'My Clip',
  fadeIn: { duration: 1.5, type: 'exponential' },
  fadeOut: { duration: 3, type: 'logarithmic' },
});

// Create a track with the clip
const track = createTrack({
  name: 'My Track',
  clips: [clip],
  volume: 1,
  pan: 0,
  muted: false,
  soloed: false,
});
```

### Different Fade Types per Track

Apply different fade curves to different tracks for varied effects:

```tsx
const arrangement = useCreateArrangement(() => [
  audioTrack({
    src: '/audio/intro.mp3',
    name: 'Intro',
    fadeIn: { duration: 3, type: 'exponential' }, // Dramatic build
    fadeOut: { duration: 1, type: 'sCurve' }, // Smooth transition
  }),
  audioTrack({
    src: '/audio/main.mp3',
    name: 'Main Section',
    fadeIn: { duration: 0.5, type: 'sCurve' }, // Quick smooth fade in
    fadeOut: { duration: 4, type: 'logarithmic' }, // Natural fade out
  }),
  audioTrack({
    src: '/audio/outro.mp3',
    name: 'Outro',
    fadeIn: { duration: 1, type: 'linear' },
    fadeOut: { duration: 5, type: 'logarithmic' }, // Long natural ending
  }),
]);
```

### Fade In Only or Fade Out Only

You can apply just a fade in or just a fade out:

```tsx
// Fade in only (no fade out)
{
  src: '/audio/track.mp3',
  name: 'Track',
  fadeIn: { duration: 2, type: 'exponential' },
  // fadeOut is undefined - no fade out
}

// Fade out only (no fade in)
{
  src: '/audio/track.mp3',
  name: 'Track',
  // fadeIn is undefined - no fade in
  fadeOut: { duration: 3, type: 'logarithmic' },
}
```

## Common Fade Durations

| Context            | Recommended Duration |
| ------------------ | -------------------- |
| Quick transition   | 0.25 - 0.5 seconds   |
| Standard fade      | 1 - 2 seconds        |
| Smooth transition  | 2 - 4 seconds        |
| Dramatic fade out  | 4 - 8 seconds        |
| Ambient/slow music | 8+ seconds           |

## Choosing the Right Fade Type

### For Fade Ins

- **Exponential**: Creates anticipation, dramatic effect
- **S-Curve**: Smooth, professional, unnoticeable
- **Linear**: Predictable, mechanical

### For Fade Outs

- **Logarithmic**: Natural decay, mimics acoustic instruments
- **S-Curve**: Smooth, seamless
- **Linear**: Even, steady decline

### For Crossfades

Clips on one track cannot overlap (the arrangement refuses a track whose clips do). For a crossfade, put the two clips on two tracks, overlapping in time, one fading out while the other fades in:

- Use **S-Curve** on both for the smoothest transition
- Ensure fade durations match the overlap duration
- Consider using slightly longer fade outs than fade ins

## Complete Example

```tsx
import React from 'react';
import { PlayPauseButton, StopButton } from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function FadesDemo() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({
      src: '/audio/vocals.mp3',
      name: 'Linear Fade',
      fadeIn: { duration: 2, type: 'linear' },
      fadeOut: { duration: 2, type: 'linear' },
    }),
    audioTrack({
      src: '/audio/drums.mp3',
      name: 'Logarithmic Fade',
      fadeIn: { duration: 2, type: 'logarithmic' },
      fadeOut: { duration: 2, type: 'logarithmic' },
    }),
    audioTrack({
      src: '/audio/guitar.mp3',
      name: 'Exponential Fade',
      fadeIn: { duration: 2, type: 'exponential' },
      fadeOut: { duration: 2, type: 'exponential' },
    }),
    audioTrack({
      src: '/audio/synth.mp3',
      name: 'S-Curve Fade',
      fadeIn: { duration: 2, type: 'sCurve' },
      fadeOut: { duration: 2, type: 'sCurve' },
    }),
  ]);

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
    >
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        <PlayPauseButton />
        <StopButton />
      </div>
      <Waveform />
    </WebAudioProvider>
  );
}

export default FadesDemo;
```

## TypeScript Types

```typescript
import type { Fade, FadeType } from '@waveform-playlist/core';

// FadeType is a union type
type FadeType = 'linear' | 'logarithmic' | 'exponential' | 'sCurve';

// Fade interface - simple duration-based API
interface Fade {
  /** Duration of the fade in seconds */
  readonly duration: number;
  /** Type of fade curve (default: core's `DEFAULT_FADE_TYPE`, 'logarithmic') */
  readonly type?: FadeType;
}

// audioTrack() options with fades (from @waveform-playlist/core)
interface AudioTrackOptions {
  src?: ClipSource;
  name?: string;
  fadeIn?: Fade;
  fadeOut?: Fade;
  // ... other properties
}
```

## Next Steps

- [Effects](/docs/react/guides/effects) - Add audio effects like reverb and delay
- [Playback Controls](/docs/react/guides/playback-controls) - Control playback with play, pause, and stop
- [Track Management](/docs/react/guides/track-management) - Manage tracks dynamically
