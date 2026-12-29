// See react-spectrogram-fixture.html. The page's test calls `mountClip` with its clip.
import { Activity, createElement as h, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ClipInteractionProvider,
  useEditorControls,
  WaveformRoot,
  WebAudioProvider,
} from '@waveform-playlist/browser/web-audio';
import { ClipInteractionOptions, WaveformClipHeaders, WaveformTracks } from '@waveform-playlist/browser';
import { SpectrogramProvider } from '@waveform-playlist/spectrogram';
import { beatsAxis } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import { NativePlayoutAdapter } from '@dawcore/transport';

function ZoomOut() {
  window.zoomOut = useEditorControls().zoomOut;
  return null;
}

/** The view of the clip; `window.setPage` changes what the app gives it. */
function View() {
  const [{ enabled, view, removed }, setPage] = useState({
    enabled: true,
    view: 'visible',
    removed: false,
  });
  window.setPage = setPage;
  if (removed) return null;
  return h(
    ClipInteractionOptions,
    { enabled },
    h(
      Activity,
      { mode: view },
      h(WaveformRoot, null, h(WaveformTracks, null, h(WaveformClipHeaders)))
    )
  );
}

/** Everything, for `window.setApp`: 'hidden' hides the provider too. */
function App({ children }) {
  const [mode, setApp] = useState('visible');
  window.setApp = setApp;
  return h(Activity, { mode }, children);
}

/** `renderMode` and `tempos` for the tests that need others; with `tempos`, on even bars. */
window.mountClip = ({ clip, samplesPerPixel, config, renderMode = 'spectrogram', tempos }) => {
  const track = {
    id: 't',
    name: 't',
    kind: clip.midiNotes ? 'midi' : 'audio',
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  };
  const arrangement = createArrangement();
  if (tempos) arrangement.setMusicalTime({ tempos, meters: [] });
  arrangement.addTrack(clip.midiNotes ? track : { ...track, renderMode });
  const sampleRate = clip.audioBuffer?.sampleRate ?? 48000;
  const createAdapter = () => new NativePlayoutAdapter(new AudioContext({ sampleRate }));
  const root = createRoot(document.getElementById('root'));
  window.unmount = () => root.unmount();
  root.render(
    h(
      App,
      null,
      h(
        WebAudioProvider,
        {
          arrangement,
          createAdapter,
          samplesPerPixel,
          zoomLevels: [samplesPerPixel, 2 * samplesPerPixel],
          sampleRate,
          timelineAxis: tempos && beatsAxis,
        },
        h(ZoomOut),
        h(SpectrogramProvider, { config }, h(ClipInteractionProvider, null, h(View)))
      )
    )
  );
  return arrangement;
};
