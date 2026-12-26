// See react-spectrogram-fixture.html. The page's test calls `mountClip` with its clip.
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ClipInteractionProvider,
  useEditorControls,
  WaveformRoot,
  WebAudioProvider,
} from '@waveform-playlist/browser/web-audio';
import { WaveformClipHeaders, WaveformTracks } from '@waveform-playlist/browser';
import { SpectrogramProvider } from '@waveform-playlist/spectrogram';
import { createArrangement } from '@waveform-playlist/engine';
import { NativePlayoutAdapter } from '@dawcore/transport';

function ZoomOut() {
  window.zoomOut = useEditorControls().zoomOut;
  return null;
}

window.mountClip = ({ clip, samplesPerPixel, config }) => {
  const track = { id: 't', name: 't', clips: [clip], muted: false, soloed: false, volume: 1, pan: 0 };
  const arrangement = createArrangement({ tracks: [{ ...track, renderMode: 'spectrogram' }] });
  const { sampleRate } = clip.audioBuffer;
  const createAdapter = () => new NativePlayoutAdapter(new AudioContext({ sampleRate }));
  createRoot(document.getElementById('root')).render(
    h(
      WebAudioProvider,
      {
        arrangement,
        createAdapter,
        samplesPerPixel,
        zoomLevels: [samplesPerPixel, 2 * samplesPerPixel],
        sampleRate,
      },
      h(ZoomOut),
      h(
        SpectrogramProvider,
        { config },
        h(
          ClipInteractionProvider,
          null,
          h(WaveformRoot, null, h(WaveformTracks, null, h(WaveformClipHeaders))),
        ),
      ),
    ),
  );
};
