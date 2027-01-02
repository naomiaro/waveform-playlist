---
sidebar_position: 7
description: 'Record audio with AudioWorklet processing, live waveform preview, and VU metering'
---

# Recording

Record audio directly from the microphone with level monitoring and waveform visualization.

## Installation

The recording hooks are an entry of `@dawcore/react`, `@dawcore/react/recording`. They record on the audio context of the Tone.js engine, so install the engine's two packages, which are optional peers of `@dawcore/react`:

```bash npm2yarn
npm install @waveform-playlist/playout tone
```

## Basic Recording

```tsx
import { WebAudioProvider, Waveform, useCreateArrangement } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { useRecording, useMicrophoneAccess } from '@dawcore/react/recording';

function RecordButton() {
  const { requestAccess, stream } = useMicrophoneAccess();
  const { isRecording, startRecording, stopRecording } = useRecording(stream);

  const handleRecord = async () => {
    if (!stream) {
      // This render's startRecording has no stream yet: the next press records.
      await requestAccess();
      return;
    }

    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  return (
    <button onClick={handleRecord}>{isRecording ? 'Stop Recording' : 'Start Recording'}</button>
  );
}

function RecordingExample() {
  const createAdapter = useToneAdapter();
  // An empty arrangement: this example only captures; see below for adding the take to a track
  const arrangement = useCreateArrangement();

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <RecordButton />
      <Waveform />
    </WebAudioProvider>
  );
}
```

## Microphone Access

### useMicrophoneAccess Hook

Request and manage microphone permissions:

```tsx
import { useMicrophoneAccess } from '@dawcore/react/recording';

function MicrophoneSetup() {
  const { stream, isLoading, error, requestAccess, stopStream } = useMicrophoneAccess();

  if (isLoading) {
    return <div>Requesting microphone access...</div>;
  }

  if (error) {
    return <div>Microphone error: {error.message}</div>;
  }

  return (
    <div>
      <p>Microphone: {stream ? 'Open' : 'Not open'}</p>
      {!stream ? (
        <button onClick={() => requestAccess()}>Grant Microphone Access</button>
      ) : (
        <button onClick={stopStream}>Stop Microphone</button>
      )}
    </div>
  );
}
```

To ask from a mount effect, call `requestAccess()` in the effect without a run-once guard (a ref that skips the second run). In development, StrictMode runs the effect, cleans it up and runs it again. The hook stops a request that was still waiting for the browser when a cleanup ran, so a guarded effect opens no microphone; an unguarded one asks again and gets it. React's own advice is the same: [don't use refs to prevent an effect from running twice](https://react.dev/learn/synchronizing-with-effects#dont-use-refs-to-prevent-effects-from-firing).

```tsx
const { requestAccess } = useMicrophoneAccess();
useEffect(() => {
  requestAccess();
}, [requestAccess]);
```

### Audio Constraints

Customize microphone settings:

```tsx
const { requestAccess } = useMicrophoneAccess();

// Pass audio constraints when requesting access:
await requestAccess(undefined, {
  echoCancellation: false, // Preserve raw audio
  noiseSuppression: false, // No processing
  autoGainControl: false, // Manual gain control
  sampleRate: 48000, // Higher sample rate
});
```

Default constraints optimize for recording quality:

| Constraint         | Default | Purpose                 |
| ------------------ | ------- | ----------------------- |
| `echoCancellation` | `false` | Preserve raw audio      |
| `noiseSuppression` | `false` | No processing artifacts |
| `autoGainControl`  | `false` | Consistent levels       |
| `latency`          | `0`     | Low latency monitoring  |

### Choosing a Microphone

Browsers hide the microphones until the page has been granted microphone permission: `devices` is then usually one entry with an empty `deviceId` (none on a machine with no microphone), and `hasLabels` is `false`. After a grant, `devices` names every microphone and `hasLabels` is `true`. `hasLabels` changes only when the list is read again (on mount, on a `devicechange`, after a grant), so it stays `true` after `stopStream()`. Showing a hidden component reads the list again, with no microphone open; whether the browser names the devices then decides `hasLabels` (not run: our runs listed devices with no stream only before a first grant).

What the browsers did in our runs (headless Chromium, Firefox and WebKit, Safari's engine, with fake devices; not on real hardware):

- Chromium, with the permission already granted, named the microphones before any was open: the app can offer the list and open only the one chosen.
- Firefox and WebKit named them only once a microphone was open, WebKit also with the permission granted. There the first open is `requestMicAccess()`, the browser's default microphone (or the one the `audioConstraints` option names), and the picker can be offered after it.

`selectedDevice` of `useIntegratedRecording` is the microphone that is open: the id its stream reports (`getSettings().deviceId`), or `null` while none is open. That is before the first request, after an unplug or a request that failed, and while a request is opening one (a request closes the open microphone first). For the default microphone, Chromium reported `'default'`, the id of its list's "Default" entry; Firefox and WebKit reported the device's own id.

A picker shows `selectedDevice` only when `devices` holds it: React gives a `<select>` whose value matches no option its first enabled option, which would name another microphone. That happens when a list read fails, and for a moment after a first grant, before the list is read again.

```tsx
const { devices, hasLabels, stream, selectedDevice, isRecording, requestMicAccess, changeDevice } =
  useIntegratedRecording(arrangement, selectedTrackId);

// Before a first grant the browser names no device: open the default one.
// Once the devices are named, choosing one opens only that microphone.
if (!stream && !hasLabels) {
  return <button onClick={requestMicAccess}>Enable microphone</button>;
}

const listed = devices.some((d) => d.deviceId === selectedDevice);
return (
  <label>
    Microphone
    <select
      value={(listed && selectedDevice) || ''}
      onChange={(e) => changeDevice(e.target.value)}
      disabled={isRecording}
    >
      {!listed && (
        <option value="" disabled>
          Choose a microphone
        </option>
      )}
      {devices.map((d) => (
        <option key={d.deviceId} value={d.deviceId}>
          {d.label}
        </option>
      ))}
    </select>
  </label>
);
```

With `useMicrophoneAccess` alone, `hasLabels` is the same field, `requestAccess(deviceId)` opens one microphone by its id, and the open one is `stream?.getAudioTracks()[0]?.getSettings().deviceId`.

## Recording Controls

### useRecording Hook

The main hook for recording functionality. It requires a `MediaStream` from `useMicrophoneAccess`:

```tsx
import { useRecording, useRecordingProgress, useMicrophoneAccess } from '@dawcore/react/recording';

function RecordingControls() {
  const { stream } = useMicrophoneAccess();
  const { isRecording, progress, audioBuffer, startRecording, stopRecording } =
    useRecording(stream);
  // Elapsed time changes every animation frame, so the hook returns it as a
  // source (`progress`) and does not re-render for it. useRecordingProgress
  // turns it into state at 10 updates a second, which is enough for a label.
  const { duration } = useRecordingProgress(progress);

  return (
    <div>
      <p>Recording: {isRecording ? 'Yes' : 'No'}</p>
      <p>Duration: {duration.toFixed(1)}s</p>

      {!isRecording ? (
        <button onClick={startRecording}>Record</button>
      ) : (
        <button onClick={stopRecording}>Stop</button>
      )}

      {audioBuffer && <p>Recorded {audioBuffer.duration.toFixed(1)}s of audio</p>}
    </div>
  );
}
```

A recording cannot be paused: end the take and record another one.

To start a take from an effect, start it on a value of your own (`shouldRecord` below), call the latest `startRecording` through a ref, and ignore the result once the effect has been cleaned up:

- `startRecording` of `useRecording` changes with the stream and the hook's options (`channelCount`, `samplesPerPixel`, `bits`). An effect that depends on it starts again on each change, also during a take, and that start resolves `false` at once.
- A start still getting ready when the component's effects are cleaned up (an unmount, a hide, Fast Refresh, StrictMode's development cleanup) resolves `false`. Under StrictMode that is the first run's start; the second run's start records.

Acting on such a `false` (releasing a session, showing a failure) can do so under a running take: StrictMode's second run, or the take a re-run was refused for. The `active` flag drops the ones a cleanup made stale. While `shouldRecord` stays `true`, the effect starts a new take when a hidden `<Activity>` is shown again (or on Fast Refresh): set it back to `false` when the take ends.

```tsx
const startRef = useRef(startRecording);
useLayoutEffect(() => {
  startRef.current = startRecording;
});

useEffect(() => {
  if (!shouldRecord) return;
  let active = true;
  startRef.current().then((started) => {
    if (active && !started) {
      // the take did not start: release what was set up for it
    }
  });
  return () => {
    active = false;
  };
}, [shouldRecord]);
```

### Mic Disconnect Detection

`useRecording` automatically detects when the microphone is unplugged or permission is revoked during recording. When the `MediaStreamTrack` 'ended' event fires, the hook stops the take and sets an `error` state. What was recorded until then is kept: it is in `audioBuffer`. A take that is stopped before any audio arrived has none: `audioBuffer` is `null` and `error` says "No audio data captured".

```tsx
const { error, audioBuffer } = useRecording(stream);

// error.message === 'Microphone disconnected during recording'
{
  error && <p style={{ color: 'red' }}>{error.message}</p>;
}
```

`useIntegratedRecording` adds that take to the track it was started on, as `stopRecording()` does.

`useMicrophoneAccess` follows the same event, recording or not: when the microphone's track ends, `stream` becomes `null` and `error` says "The microphone was disconnected or its permission was revoked." (`useIntegratedRecording` reports this one). The hooks never open another microphone by themselves, also when one is available: call `requestAccess()` / `requestMicAccess()` again, or `changeDevice(deviceId)` for a specific one. `devices` follows what is plugged in, and `selectedDevice` of `useIntegratedRecording` is `null` until a microphone is open again (see [Choosing a Microphone](#choosing-a-microphone)).

`useRecording` given an ended stream of your own refuses to start: `startRecording()` resolves `false` with an `error`, in place of recording silence. The same when the stream ends while the start is still getting ready (the audio context, the recording worklet): another microphone was opened (`requestAccess()`, or `requestMicAccess()` / `changeDevice()` of `useIntegratedRecording`), or it was unplugged. Press Record again once a microphone is open again.

### When the Component Is Hidden or Unmounted Mid-Take

React runs the hooks' effect cleanups when the component unmounts, when an `<Activity>` around it is hidden, and on Fast Refresh. The cleanups stop the recording worklet and the microphone stream, and the hooks' state says so:

- `useRecording`: the take ends as with `stopRecording()`, whole. About 20 ms later (at most about a second, when the audio context was closed) `isRecording` is `false` and `audioBuffer` holds the take; until then `startRecording()` resolves `false`. `useIntegratedRecording` adds it to the take's track, also after an unmount: the arrangement outlives the component.
- `useMicrophoneAccess`: `stream` is `null` and `isLoading` is `false`, as after `stopStream()`. A request that was waiting for the browser when the component was hidden opens nothing: the microphone the browser grants it is stopped, also when that happens after the component is shown again, and a refusal sets no `error`. Call `requestAccess()` again when the component is shown (`requestMicAccess()` of `useIntegratedRecording`). That opens the default microphone (or the one the `audioConstraints` option names), which `selectedDevice` then names; a microphone chosen earlier is opened again with `changeDevice(deviceId)`. The hooks keep no memory of it: keep the id in your app to offer it again.

### Without `navigator.mediaDevices`

On an origin that is not a secure context (plain `http` that is not `localhost`) the browser has no `navigator.mediaDevices`. `useMicrophoneAccess` mounts there with an empty `devices` list, and `requestAccess()` sets `error` ("Microphone access is not available: navigator.mediaDevices is undefined. It needs a secure context (https or localhost).").

:::tip Sample Rate Mismatch
The mic's native sample rate (from `MediaStreamTrack.getSettings().sampleRate`) may differ from the `AudioContext.sampleRate`. The browser automatically resamples at the `MediaStreamAudioSourceNode` boundary. To avoid resampling, match input and output sample rates in your system audio settings (e.g., macOS Audio MIDI Setup).
:::

## Accessing Recorded Audio Data

After recording stops, the `audioBuffer` from `useRecording` contains the full recorded audio as a Web Audio API [AudioBuffer](https://developer.mozilla.org/en-US/docs/Web/API/AudioBuffer). You can also await the return value of `stopRecording()` to get the buffer directly.

### Getting the AudioBuffer

```tsx
import { useRecording, useMicrophoneAccess } from '@dawcore/react/recording';

function RecordingWithDataAccess() {
  const { stream } = useMicrophoneAccess();
  const { isRecording, audioBuffer, startRecording, stopRecording } = useRecording(stream);

  const handleStopAndProcess = async () => {
    // Option 1: Await stopRecording() directly
    const buffer = await stopRecording();
    if (buffer) {
      console.log('Duration:', buffer.duration, 'seconds');
      console.log('Sample rate:', buffer.sampleRate);
      console.log('Channels:', buffer.numberOfChannels);
    }
  };

  // Option 2: Access audioBuffer state after recording
  useEffect(() => {
    if (audioBuffer) {
      console.log('Recording complete:', audioBuffer.duration, 'seconds');
    }
  }, [audioBuffer]);

  return (
    <button onClick={isRecording ? handleStopAndProcess : startRecording}>
      {isRecording ? 'Stop' : 'Record'}
    </button>
  );
}
```

### Extracting Raw PCM Data

The `AudioBuffer` provides access to raw PCM sample data via `getChannelData()`:

```tsx
function processRecordedAudio(audioBuffer: AudioBuffer) {
  // Get raw PCM samples for each channel
  const leftChannel = audioBuffer.getChannelData(0); // Float32Array
  const rightChannel =
    audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : leftChannel;

  console.log('Samples:', leftChannel.length);
  console.log('Sample rate:', audioBuffer.sampleRate);
  console.log('Duration:', audioBuffer.duration, 'seconds');

  // Sample values are floats between -1.0 and 1.0
  const peakLevel = Math.max(...leftChannel.map(Math.abs));
  console.log('Peak level:', peakLevel);

  return { leftChannel, rightChannel };
}
```

### Converting to Other Formats

You can convert the recorded audio to various formats:

```tsx
// Convert to 16-bit integer PCM
function toInt16PCM(floatData: Float32Array): Int16Array {
  const int16 = new Int16Array(floatData.length);
  for (let i = 0; i < floatData.length; i++) {
    // Clamp and convert float [-1, 1] to int16 [-32768, 32767]
    const s = Math.max(-1, Math.min(1, floatData[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return int16;
}

// Example usage
const pcmData = audioBuffer.getChannelData(0);
const int16Data = toInt16PCM(pcmData);
```

### Sending to a Server

```tsx
async function uploadRecording(audioBuffer: AudioBuffer) {
  // Get raw PCM data
  const pcmData = audioBuffer.getChannelData(0);

  // Send as Float32Array
  const response = await fetch('/api/upload-audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: pcmData.buffer,
  });

  return response.json();
}
```

For WAV file export, use the `useExportWav` hook or `ExportWavButton` component described in the [Download Recorded Audio](#download-recorded-audio) section.

## Level Monitoring

### useMicrophoneLevel Hook

`useMicrophoneLevel` returns a `meter`: a source of `{ levels, peakLevels, rmsLevels }` that changes about 60 times a second. The hook does not re-render when it changes. The simplest display is `<SegmentedVUMeter meter={meter} />` from `@dawcore/react/ui`, which draws each value straight to the DOM.

To build your own display from values in render, read the meter with `useMeterLevels`, which re-renders at most 10 times a second by default. Pass `channelCount: 2` to monitor stereo inputs:

```tsx
import { useMicrophoneAccess, useMicrophoneLevel } from '@dawcore/react/recording';
import { useMeterLevels } from '@dawcore/react/ui';

function LevelMeter() {
  const { stream } = useMicrophoneAccess();
  const { meter } = useMicrophoneLevel(stream, { channelCount: 2 });
  const { levels, peakLevels } = useMeterLevels(meter, { updateRate: 20 });

  // levels: number[] (per-channel peak levels, 0-1)
  // peakLevels: number[] (per-channel held peak levels, 0-1)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      {levels.map((level, ch) => (
        <div key={ch} style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
          <label>{ch === 0 ? 'L' : 'R'}</label>
          <div style={{ width: '200px', height: '20px', background: '#ddd' }}>
            <div
              style={{
                width: `${level * 100}%`,
                height: '100%',
                background: level > 0.9 ? 'red' : level > 0.7 ? 'yellow' : 'green',
                transition: 'width 50ms',
              }}
            />
          </div>
          <div style={{ width: '200px', height: '20px', background: '#ddd' }}>
            <div
              style={{
                width: `${peakLevels[ch] * 100}%`,
                height: '100%',
                background: peakLevels[ch] > 0.9 ? 'red' : '#333',
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
```

For advanced metering including output meters and custom visualizations, see the [VU Meters guide](./vu-meters.md).

### Clipping Indicator

Warn users when audio is too loud:

```tsx
function ClippingIndicator({ stream }: { stream: MediaStream | null }) {
  const { meter } = useMicrophoneLevel(stream);
  const { peakLevels } = useMeterLevels(meter);
  const isClipping = peakLevels.some((peak) => peak > 0.95);

  return (
    <div
      style={{
        padding: '0.5rem 1rem',
        background: isClipping ? '#ff4444' : '#44ff44',
        color: isClipping ? 'white' : 'black',
        borderRadius: '4px',
      }}
    >
      {isClipping ? 'CLIPPING!' : 'Levels OK'}
    </div>
  );
}
```

## Adding Recorded Audio to Playlist

For multi-track recording with automatic track management, use the `useIntegratedRecording` hook from `@dawcore/react/recording`. It takes the arrangement that owns the tracks and the id of the track to record onto:

```tsx
import { useIsPlaying } from '@dawcore/react';
import { useArrangement, useSelectedTrackId } from '@dawcore/react/web-audio';
import { useIntegratedRecording } from '@dawcore/react/recording';
import { stopUnavailableClicks } from '@dawcore/react/ui';

// Under <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
// (createAdapter from useToneAdapter(), in the component that renders the provider)
function RecordToPlaylist() {
  const arrangement = useArrangement();
  // The provider's selection: do not keep a second copy of it in your app
  const { selectedTrackId } = useSelectedTrackId();

  const { isRecording, startRecording, stopRecording, requestMicAccess, stream, error } =
    useIntegratedRecording(arrangement, selectedTrackId);

  // A take starts at rest, once the playlist is ready
  const { isPlaying, isStarting, canPlay } = useIsPlaying();
  const isUnavailable = !isRecording && (isPlaying || isStarting || !canPlay);

  const handleRecord = async () => {
    if (!stream) {
      // Records on the next press, once the stream is open.
      await requestMicAccess();
      return;
    }

    if (isRecording) {
      // Stop recording — the clip lands at the record-start position and
      // replaces any overlapped clip content on the track (punch-in)
      stopRecording();
    } else {
      startRecording();
    }
  };

  return (
    <>
      <button
        ref={stopUnavailableClicks}
        aria-disabled={isUnavailable || undefined}
        onClick={handleRecord}
      >
        {isRecording ? 'Stop & Add to Playlist' : 'Start Recording'}
      </button>
      {error && <span>{error.message}</span>}
    </>
  );
}
```

The provider that plays the arrangement announces the end of a take, a take that failed and a microphone that is not available to a screen reader, so the text above has no `role="alert"` ([Screen Reader Announcements](/docs/react/guides/screen-readers)). The start of a take is silent unless you give it a text: the open microphone would record it.

The hook keeps no copy of the tracks: it reads the arrangement when the take starts and when it ends. The take is added to the track it was started on (whatever is selected by then) with one `arrangement.updateTrack()`, so the take and the clips it trims, removes or splits are **one undo step**.

`startRecording()` resolves `false`, records nothing and sets `error` when the take cannot start. Except for the last three, which are checked last, each message starts with `Cannot start recording: `; one about a track names it (a track with no name is "Untitled"):

| Case                                              | Message                                                                                                                                                    |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No track selected                                 | `Cannot start recording: no track selected. Select or create a track first.`                                                                               |
| Before the playlist's first ready                 | `Cannot start recording: the playlist is not ready yet. Start the take once it is (…).`                                                                    |
| The playlist is playing                           | `Cannot start recording: the playlist is playing. Pause or stop it first. To hear the other tracks during the take, start the take and then the playback.` |
| The arrangement has no track of the selected id   | `Cannot start recording: the selected track "<id>" is not in the arrangement. Add it with arrangement.addTrack() first.`                                   |
| A MIDI track                                      | `Cannot start recording: "<name>" is a MIDI track. Select or create an audio track first.`                                                                 |
| The track holds a clip still loading              | `Cannot start recording: "<name>" holds a clip whose audio is still loading ("<clip id>"). Start the take once it has loaded.`                             |
| A clip of the track failed to load                | `Cannot start recording: the audio of clip "<clip id>" on "<name>" could not be loaded (<reason>). Retry it with arrangement.retry(), or remove the clip.` |
| A clip of the track cannot be made from its audio | `Cannot start recording: a clip on "<name>" cannot be made from its audio (<reason>). Correct or remove the clip.`                                         |
| No microphone is open                             | `No microphone stream available`                                                                                                                           |
| The open microphone has ended                     | `The microphone stream has ended (the device was disconnected or its permission revoked).`                                                                 |
| The browser lets no audio start, without a click  | `[waveform-playlist] The browser does not let audio start now: usually it needs a click or a key press first`                                              |

The track of a take stays until the take is saved: `arrangement.removeTrack()` throws, and `<TrackRemoveButton />` and `<ClearAllButton />` are unavailable. To remove it, end the take first: `await stopRecording()`, then `arrangement.removeTrack(trackId)`.

An Undo, a Redo or an aborted transaction can still take the track away. The take goes on, and is saved when the track is back at its end. When it is not, `error` says `The recording on "<name>" could not be saved: the track is gone.` When the arrangement refuses the finished take, it says `The recording on "<name>" could not be saved: the track does not take it.`, with the arrangement's error as `cause`. Both are logged as console warnings, and `lostTake` holds the audio, so that your app can keep it:

```tsx
const { error, lostTake, ...recording } = useIntegratedRecording(arrangement, selectedTrackId);

const restore = () => {
  if (!lostTake) return;
  const { audioBuffer, start, duration, offset } = lostTake;
  const clip = createClipFromSeconds({ audioBuffer, start, duration, offset });
  arrangement.addTrack(createTrack({ name: 'Recovered', clips: [clip] }), { undoable: true });
};

return lostTake && <button onClick={restore}>Put the recording on a new track</button>;
```

`lostTake` is `null` again once the next take starts (a refused start leaves it). A component that unmounts during a take saves the take as it goes; one that cannot be saved then is only a console warning, since nothing is left to return it to. Keep the component that calls `useIntegratedRecording()` mounted, or call `stopRecording()` before it goes.

### A Take Without a Click

Start a take in a click or a key press. From a timer, an effect or a MIDI pedal the browser may let no audio start. An open microphone lets it start: in our runs, with fake devices in Chromium, Firefox and WebKit, such a take recorded. A stream of the app's own does not. The take is refused then, with an error named `NotAllowedError`: it is over, also when something else lets the audio start later, and the next press of Record starts a new one.

`requestMicAccess()` and `changeDevice()` need no click. They return once the microphone is open, or with the reason in `error` when it is not. The level meter of a stream of the app's own moves once the audio runs.

In WebKit `navigator.mediaSession.playbackState` reads `'playing'` after a take that had to start the audio, and stays so when it has ended: an app that shows the state there sets it itself. A microphone that `useIntegratedRecording` opens starts the audio before the take, and then it stays as it was.

A browser that denies the microphone gives a `NotAllowedError` too. `stream` tells the two apart, and a screen reader hears "Microphone not available: …" for that one and "Recording failed: …" for the refused take:

```tsx
if (error?.name === 'NotAllowedError') {
  return stream ? (
    <button onClick={() => startRecording()}>Press to record</button>
  ) : (
    <p>Allow the microphone for this page, then try again.</p>
  );
}
```

### Naming the Take

The clip is saved with the name given to `startRecording({ clipName })`, trimmed; without one (or with an empty or blank one) it is named `Recording`. `recordingClipName` returns the name the running take was started with, for the live preview's header (`recordingState.clipName`, below), which reads `Recording…` when there is none. `<daw-editor>` names its takes the same way (`startRecording(stream, { clipName })`). To translate the two default words, pass the translated name with each take:

```tsx
startRecording({ clipName: t('Recording') });
```

## Latency Compensation

A musician plays to what they hear, and playback is heard a little late: by the latency of the audio output (the sound card, or Bluetooth headphones), and by the look-ahead of the adapter that plays (0.1 s with Tone.js, none with a `NativePlayoutAdapter`). The microphone is also open before the playback begins: a few milliseconds, or a whole count-in. A take skips both at its start, in the live preview and in the clip, so that the performance lies where it was played. What is skipped stays in the clip's audio, before its `offset`: drag the clip's left edge to bring it back (move a clip that starts at 0 to the right first). The playhead waits for the same latency during playback. A take recorded without playback is kept whole.

By default the latency of the output is what the browser reports. That figure can be wrong for a device, and it leaves out the latency of the input. An app that measured better values gives them to the playlist's adapter, in seconds:

| Value              | What it is                                                                         | What uses it                                                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `outputLatency`    | from the audio context to the ear: the output alone                                | the playhead, the time readout, the playing annotation, a split at the playhead; and a take, when `roundTripLatency` is not given |
| `roundTripLatency` | from the audio context, out and back into the recording: output and input together | takes and their preview, in the place of `outputLatency`; never the playhead                                                      |

With Tone.js they are options of `useToneAdapter`:

```tsx
import { useToneAdapter } from '@dawcore/react/tone-adapter';

const [latencies, setLatencies] = useState<{ outputLatency?: number; roundTripLatency?: number }>(
  {}
);
const createAdapter = useToneAdapter(latencies);

// after a measurement, also while playing
setLatencies({ outputLatency: 0.18, roundTripLatency: 0.195 });
// back to what the browser reports
setLatencies({});
```

An adapter you make yourself (`NativePlayoutAdapter` of `@dawcore/transport`, `createToneAdapter()` of `@waveform-playlist/playout`) takes the same two names as options, and has them as properties:

```tsx
const adapter = new NativePlayoutAdapter(audioContext, { roundTripLatency: 0.031 });

adapter.outputLatency = 0.024;
adapter.roundTripLatency = undefined; // not given any more
```

- **A change needs no new engine and does not interrupt playback.** The playhead uses a new `outputLatency` at its next frame. A take keeps the values the adapter had when its playback began, also when it had none, in the preview and in the clip; a change after that is for the next one.
- **Do not count the look-ahead in.** The adapter's look-ahead is added to either value.
- **`0` is a value:** no latency. `undefined` is not given.
- A value that is not a finite number of 0 or more (`NaN`, a negative one) counts as not given, with one console warning.

To read the latency in use, call `useEngineRefs().getOutputLatency()`, or read `outputLatency` of the engine. `adapter.audioContext.outputLatency` is `undefined` with Tone.js, whose default audio context does not pass the browser's value on; the adapter reads it from the browser's context underneath.

:::tip Try it live
The [recording example](/examples/recording) has a **Round trip (s)** input in its toolbar: enter the round trip you measured and record, or leave it empty for the latency the browser reports.
:::

### Count-In

The native transport can count in before a take ([its README](https://github.com/naomiaro/waveform-playlist/tree/main/packages/transport#count-in)). It is off until you turn it on:

```tsx
const createAdapter = useCallback(() => {
  const adapter = new NativePlayoutAdapter(audioContext);
  adapter.setCountIn(true); // one bar, before each take recorded with playback
  return adapter;
}, [audioContext]);
```

The editor tells the adapter that a take runs, so the default mode, `'recording-only'`, counts in for a take and for no other play. The playhead rests during the count-in and the preview is empty; the clip starts on the bar, with the count-in hidden before its `offset`. A take stopped before the bar saves nothing and sets `error`. The Tone.js adapter has no count-in.

### Measuring the Latency

The library measures nothing itself: your app finds the values with its own method. `outputLatency` is the output alone, and moves the playhead. `roundTripLatency` is output and input together, and moves takes. Do not give a round trip as `outputLatency`: the playhead would be late by the input's part.

Leave the adapter's look-ahead out of both. Measure with `echoCancellation`, `noiseSuppression` and `autoGainControl` off, as takes are recorded, and measure again when the output device, the input device or the sample rate changes. Until then, set both back to `undefined`.

### Keeping Preview and Clip in Sync

The take is drawn while it is recorded by `<WaveformRecordingPreview>`, a child of `<WaveformTracks>` in your composition of the view. The preview and the clip skip the same latency, with nothing to pass between them:

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
} from '@dawcore/react';
import {
  WaveformRoot,
  WaveformTrackControls,
  WaveformRecordingPreview,
} from '@dawcore/react/web-audio';

const { progress, recordingTrackId, recordingStartSample, recordingClipName, ... } =
  useIntegratedRecording(arrangement, selectedTrackId);

<WaveformRoot>
  <WaveformTimescale />
  <WaveformTrackControls />
  <WaveformTracks>
    {recordingTrackId !== null && recordingStartSample !== null ? (
      <WaveformRecordingPreview
        recordingState={{
          isRecording: true,
          // The track the take was started on (from useIntegratedRecording): the
          // take is added there even if another track is selected meanwhile.
          trackId: recordingTrackId,
          // Where the take began, which is where its clip lands.
          startSample: recordingStartSample,
          // The take's elapsed time and peaks, as a source. Only the preview clip
          // follows it frame by frame; this component does not re-render.
          progress,
          bits: 16,
          // The name the take was started with: the header reads it, else 'Recording…'.
          clipName: recordingClipName,
        }}
      />
    ) : null}
  </WaveformTracks>
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
```

`<WaveformRecordingPreview>` only draws the take. The provider knows that a take runs from the arrangement, where `useIntegratedRecording` puts it.

### Play, Pause and Stop During a Take

A take starts at rest, records in one piece and lies where the cursor was when it began. It cannot be paused. `useIntegratedRecording` adds it to the arrangement (`arrangement.takes`), so the playlist's controls reach it: everything that pauses or stops the playlist ends the take and saves it, stops the playback that runs with it, and returns the cursor to where the take began.

| During a take                             | What happens                                                       |
| ----------------------------------------- | ------------------------------------------------------------------ |
| Space, `pause()`                          | the take ends and is saved, playback stops                         |
| the Stop button, Escape, `stop()`         | the same                                                           |
| `stopRecording()`                         | the same                                                           |
| a play with a length reaches its end      | the same                                                           |
| the app pauses or stops the engine itself | the same                                                           |
| the playback fails                        | the same, and the error is reported (below)                        |
| `play()`                                  | starts playback from the cursor with the take; nothing if it plays |

A take that is still starting (the microphone's audio context, the recording worklet) is cancelled by the same controls: `startRecording()` resolves `false` with no `error`. After a take the user can record a second one from where the first ended: move the cursor there and press Record.

**An overdub** is a take with playback. Start the take first, then the playback:

```tsx
const { play } = usePlaybackControls();

const handleOverdub = async () => {
  // false: refused (`error` says why), or stopped while it was starting
  if (await startRecording()) await play();
};
```

**When the playback fails, the take ends and is saved,** with the cursor back where it began: the audio context or the adapter refuses the `play()` of an overdub, the engine throws, or an engine built during the take fails. The error is reported as it is without a take, through the provider's `onPlayRefused` or, for a build that failed, `onError`. A take recorded without playback goes on when an engine cannot be built.

The other order is refused. **A take does not start while the playlist plays**, and a play that still waits for its engine or the audio context counts as playing: `play()` followed by `startRecording()` in one handler goes on playing and records nothing (`false`, and `error` says the playlist is playing). Paused playback is not playing: a take started there begins at the cursor. Show your record button as unavailable meanwhile, with `aria-disabled` so that it keeps focus:

```tsx
import { useIsPlaying } from '@dawcore/react';
import { ignoreHeldEnter } from '@waveform-playlist/core';
import { stopUnavailableClicks } from '@dawcore/react/ui';

const { isPlaying, isStarting, canPlay } = useIsPlaying();
const isUnavailable = !isRecording && (isPlaying || isStarting || !canPlay);

<button
  ref={stopUnavailableClicks} // stops a press while aria-disabled
  onKeyDown={ignoreHeldEnter} // a held Enter is one press
  aria-disabled={isUnavailable || undefined}
  onClick={isRecording ? stopRecording : handleOverdub}
>
  {isRecording ? 'Stop recording' : 'Record'}
</button>;
```

**The playhead stays with the take.** A click or a drag on the timeline, `seekTo()`, `setSelection()`, `playAnnotation()`, the `0` key and `play(time)` with a time other than the cursor's do nothing; a press on a track still selects it. The Play/Pause (it reads "Pause"), Rewind, Fast Forward and skip buttons are unavailable (`aria-disabled="true"`). A loop that is on does not wrap; it stays switched on and applies again after the take.

Start playback with the take or not at all: a page that starts a take alone and calls `play()` some seconds into it hears the playlist behind the take, since the playhead did not move meanwhile.

Show a `<StopButton />` on a page that records, or a button of your own that calls `stopRecording()`: `<PlayPauseButton />` does not end a take. Space on it does, where the page has `<KeyboardShortcuts playback />`.

### The Recorded Track Is Muted During the Take

While a take records, its track plays muted, so what it already holds does not play under the punch-in that replaces it:

- the mixer (`useMixer().trackStates`) and the track's Mute button show it muted;
- the built-in `<TrackMuteButton />` of that track is unavailable (`aria-disabled="true"`: it keeps focus and ignores a press), and `useTrack().isRecording` is true for it, for a mute control of your own;
- the take's mute is not an undo step and does not change the track's own mute: `arrangement.getMixer()` keeps it, so a mute changed on that track during the take (a `setTrackMute`) stays after it;
- the take's mute ends with the take, once the take is on its track.

This is not a record-arm: it lasts only while a take is recorded, and the app does not set it.

Edges to know:

- A take does not start before the playlist's first [ready](/docs/react/guides/loading-audio#ready): `startRecording()` resolves `false` with `Cannot start recording: the playlist is not ready yet. …`. The record button above is unavailable until then (`useIsPlaying().canPlay`).
- An unmount or an `<Activity>` hide of the component that calls `useIntegratedRecording` ends the take: it is added to its track, and `isRecording` is `false` when the component is shown again.
- Removing the take's track during a take as an undo step: the end of the take still clears its take mute, so undoing the removal after the take brings the track back with its own mute. Undone during the take, the track comes back muted until the take ends.
- A mute control of your own that toggles from the reported value (`setMuted(!muted)`) during a take sets the track's own mute to false, because `muted` is true for the take: the track stays muted for the take and comes out of it unmuted. Make it unavailable while `isRecording`, as the built-in button is (`aria-disabled`, with `stopUnavailableClicks` from `@dawcore/react/ui` as its `ref`).
- Only the built-in Mute button is unavailable. Solo, volume and pan stay available.

---

## Download Recorded Audio

Recordings are captured as raw PCM audio using an AudioWorklet. After recording, the audio is available as an `AudioBuffer` which can be exported to WAV format.

Use the `ExportWavButton` component or the `useExportWav` hook to download recordings:

```tsx
import { ExportWavButton } from '@dawcore/react/tone';
import { useToneAdapter } from '@dawcore/react/tone-adapter';

function RecordingWithExport() {
  const createAdapter = useToneAdapter();
  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      {/* Recording controls... */}
      <ExportWavButton label="Download Recording" filename="my-recording" />
      <Waveform />
    </WebAudioProvider>
  );
}
```

Or use the hook for more control:

```tsx
import { useTimeline, useMixer } from '@dawcore/react/web-audio';
import { useExportWav } from '@dawcore/react/tone';

function DownloadRecording() {
  const { tracks } = useTimeline();
  const { trackStates } = useMixer();
  const { exportWav, isExporting } = useExportWav();

  const handleDownload = async () => {
    await exportWav(tracks, trackStates, {
      filename: `recording-${Date.now()}`,
      // trackId: tracks[0].id,  // one track alone, as a stem
      bitDepth: 16,
    });
  };

  return (
    <button onClick={handleDownload} disabled={isExporting || tracks.length === 0}>
      {isExporting ? 'Exporting WAV…' : 'Download Recording'}
    </button>
  );
}
```

## Recording Format

Recordings are captured using an AudioWorklet that processes raw PCM audio samples directly from the microphone. This approach provides:

- **Lossless quality** - No compression artifacts during capture
- **Sample-accurate timing** - Precise synchronization with other tracks
- **Real-time waveform** - Live visualization as you record
- **Seamless integration** - Recorded audio is added directly as playlist tracks

The AudioWorklet runs in a separate thread to ensure smooth recording without blocking the main UI thread.

### Export Options

When exporting recordings, you can choose:

| Option                                         | Description                                                                              |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| no `trackId`                                   | Export all audible tracks as a mixdown                                                   |
| `trackId: id`                                  | Export that track alone as a stem (its mute and the other tracks' solo are ignored)      |
| `channels: 1`                                  | One channel, the mix of both sides; left out, the file has two, also for mono recordings |
| `bitDepth: 16`                                 | Standard CD quality (16-bit PCM)                                                         |
| `bitDepth: 32`                                 | High resolution (32-bit float)                                                           |
| `effectsFunction`, `createOfflineTrackEffects` | Include the master and track effects; fades are always included                          |

## Complete Example

This example uses `useIntegratedRecording` for automatic track management. Recorded audio is automatically added as a clip to the selected track:

```tsx
import { useCallback } from 'react';
import { WaveformViewOptions, PlayPauseButton, StopButton, useIsPlaying } from '@dawcore/react';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
  useEditorControls,
  useSelectedTrackId,
} from '@dawcore/react/web-audio';
import { ExportWavButton } from '@dawcore/react/tone';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { useIntegratedRecording, useRecordingProgress } from '@dawcore/react/recording';
import { SegmentedVUMeter, stopUnavailableClicks } from '@dawcore/react/ui';
import { createTrack, type RecordingProgressSource } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';

// Only this label re-renders as the take grows (10 times a second).
function ElapsedTime({ progress }: { progress: RecordingProgressSource }) {
  const { duration } = useRecordingProgress(progress);
  return <>{duration.toFixed(1)}s</>;
}

function RecordingControls({ arrangement }: { arrangement: Arrangement }) {
  const { isPlaying, isStarting, canPlay } = useIsPlaying();
  // The provider owns the selection: a click on a track changes it too
  const { selectedTrackId } = useSelectedTrackId();
  const { setSelectedTrackId } = useEditorControls();

  // addTrack is synchronous: the next take finds the track
  const handleAddTrack = useCallback(() => {
    const newTrack = createTrack({ name: `Track ${arrangement.getTracks().length + 1}` });
    // The user's "new track": one undo step (an add without the option is none)
    arrangement.addTrack(newTrack, { undoable: true });
    setSelectedTrackId(newTrack.id);
  }, [arrangement, setSelectedTrackId]);

  const {
    isRecording,
    meter,
    progress,
    stream,
    startRecording,
    stopRecording,
    requestMicAccess,
    error,
  } = useIntegratedRecording(arrangement, selectedTrackId);

  // A take starts at rest, once the playlist is ready
  const isUnavailable = !isRecording && (!selectedTrackId || isPlaying || isStarting || !canPlay);

  const handleRecord = async () => {
    if (!stream) {
      // Records on the next press, once the stream is open.
      await requestMicAccess();
      return;
    }

    if (isRecording) {
      stopRecording(); // the take lands on its track: one undo step
    } else {
      // Refused (false, and `error` set) when the take cannot start
      await startRecording();
    }
  };

  return (
    <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
      <button
        ref={stopUnavailableClicks}
        aria-disabled={isUnavailable || undefined}
        onClick={handleRecord}
      >
        {isRecording ? (
          <>
            Stop (<ElapsedTime progress={progress} />)
          </>
        ) : (
          'Record'
        )}
      </button>
      <button onClick={handleAddTrack}>+ Add Track</button>
      {stream && <SegmentedVUMeter meter={meter} />}
      {error && <span>{error.message}</span>}
    </div>
  );
}

function RecordingExample() {
  const createAdapter = useToneAdapter();
  // Starts empty: a take lands on a track added with "+ Add Track"
  const arrangement = useCreateArrangement();

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
    >
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        <PlayPauseButton />
        <StopButton />
        <ExportWavButton label="Export" filename="recording" />
      </div>
      <RecordingControls arrangement={arrangement} />
      <WaveformViewOptions waveHeight={100}>
        <Waveform />
      </WaveformViewOptions>
    </WebAudioProvider>
  );
}

export default RecordingExample;
```

## AudioWorklet Setup

Recording uses [AudioWorklets](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet) for low-latency, sample-accurate audio capture and metering. The worklet files need to be served as separate JavaScript files that the browser loads at runtime.

### How It Works

The `@waveform-playlist/worklets` package (a dependency of `@dawcore/react`, installed with it) includes pre-built worklet files at:

```
node_modules/@waveform-playlist/worklets/dist/worklet/recording-processor.worklet.js
node_modules/@waveform-playlist/worklets/dist/worklet/meter-processor.worklet.js
```

The recording and metering hooks automatically resolve these files using `import.meta.url`, which works out of the box with modern bundlers that support ES modules.

### Bundler Configuration

#### Vite

Vite handles `import.meta.url` natively. No additional configuration needed.

#### Webpack 5

Add the worklet to your asset configuration:

```js
// webpack.config.js
module.exports = {
  module: {
    rules: [
      {
        test: /\.worklet\.(js|mjs)$/,
        type: 'asset/resource',
        generator: {
          filename: 'worklets/[name][ext]',
        },
      },
    ],
  },
};
```

#### Next.js

Next.js uses Webpack under the hood. Add to `next.config.js`:

```js
// next.config.js
module.exports = {
  webpack: (config) => {
    config.module.rules.push({
      test: /\.worklet\.(js|mjs)$/,
      type: 'asset/resource',
      generator: {
        filename: 'static/worklets/[name][ext]',
      },
    });
    return config;
  },
};
```

### Troubleshooting

**"Failed to load recording processor" error:**

This usually means the worklet file couldn't be loaded. Check:

1. **Network tab**: Look for a 404 on `recording-processor.worklet.js`
2. **CORS**: The worklet must be served from the same origin or with proper CORS headers
3. **HTTPS**: AudioWorklet requires a secure context (HTTPS or localhost)

**"Module already registered" warning:**

This is harmless and occurs when the worklet is loaded multiple times (e.g., hot reloading during development). The hook handles this gracefully.

### Integrating third-party AudioWorklet code

Recording (and the rest of `@waveform-playlist/playout`) runs on a shared global audio context from `getGlobalContext()` / `getGlobalAudioContext()`. That context is Tone.js's, and its `rawContext` is **always** a [`standardized-audio-context`](https://github.com/chrisguttandin/standardized-audio-context) ponyfill — **not** a native `BaseAudioContext` / `AudioContext`. This is deliberate: the ponyfill normalizes cross-browser Web Audio differences (e.g. Firefox `AudioWorkletNode` / `AudioParam`).

Two consequences for third-party Web Audio code you run alongside the playlist:

- `getGlobalAudioContext() instanceof window.AudioContext` is `false`.
- The **native** `AudioWorkletNode` constructor rejects it — `new AudioWorkletNode(getGlobalAudioContext(), 'my-processor')` throws `TypeError: parameter 1 is not of type 'BaseAudioContext'` (same in Chrome and Firefox).

So don't hardcode the native constructor. Use the dependency-injection pattern from [`chrisguttandin/limiter-audio-worklet`](https://github.com/chrisguttandin/limiter-audio-worklet) — accept the `AudioWorkletNode` constructor and the module loader as parameters — or import `AudioWorkletNode` from `standardized-audio-context`, so your code works on a native **or** ponyfilled context. That is exactly what `@waveform-playlist/worklets` does:

```ts
// caller supplies addModule for whichever context type is in use
await addRecordingWorkletModule((url) => ctx.audioWorklet.addModule(url));
```

If you genuinely need a native `AudioContext`, own it yourself via the web-components surface (`@dawcore/*`), which uses native Web Audio rather than Tone.

## Browser Compatibility

Recording requires:

- `getUserMedia` API for microphone access
- `AudioWorklet` API for sample-accurate recording
- Secure context (HTTPS or localhost)

| Browser | Support            |
| ------- | ------------------ |
| Chrome  | Full support (66+) |
| Firefox | Full support (76+) |
| Safari  | Safari 14.1+       |
| Edge    | Full support (79+) |

## Next Steps

- [Screen Reader Announcements](/docs/react/guides/screen-readers) - What is said during and after a take
- [Annotations](/docs/react/guides/annotations) - Add annotations to recordings
- [Track Management](/docs/react/guides/track-management) - Manage recorded tracks
