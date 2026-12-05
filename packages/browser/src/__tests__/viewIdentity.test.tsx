// @vitest-environment jsdom
//
// #803: two views under one provider draw the same spectrogram clip. Each
// view's canvases register with that view's number and a getter for its
// scrolling element, so the provider keeps them apart.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React, { use } from 'react';
import type { ClipTrack, SpectrogramCanvasRegistration } from '@waveform-playlist/core';
import { TestProvider } from './helpers/arrangementProvider';
import {
  SpectrogramIntegrationContext,
  type SpectrogramIntegration,
} from '../SpectrogramIntegrationContext';
import { WaveformRoot } from '../components/WaveformRoot';
import { WaveformTracks } from '../components/TrackRows';
import { WaveformViewIdentityContext } from '../components/waveformLayoutContext';
import { useEditorControls, usePlaybackControls, useZoom } from '../contexts/providerContexts';
import { SAMPLE_RATE, SPP, makeClip, makeTrack, singleAdapter } from './trimPreviewFixtures';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

type Prototype = { transferControlToOffscreen?: () => unknown };

const registered: SpectrogramCanvasRegistration[] = [];
const INTEGRATION: SpectrogramIntegration = {
  setTrackRenderMode: () => {},
  setTrackSpectrogramConfig: () => {},
  registerSpectrogramCanvas: (reg) => registered.push(reg),
  unregisterSpectrogramCanvas: () => {},
  getColorMap: () => new Uint8Array(256 * 3),
  getFrequencyScale: () => (f: number) => f,
};

const TRACKS: ClipTrack[] = [
  { ...makeTrack('t1', [makeClip('a', 0, 1)]), renderMode: 'spectrogram' },
];

const identities: Array<React.ContextType<typeof WaveformViewIdentityContext>> = [];
let controls: ReturnType<typeof usePlaybackControls>;
let editor: ReturnType<typeof useEditorControls>;
// Reads the zoom too, so a zoom renders it with the root.
const IdentityProbe: React.FC = () => {
  useZoom();
  identities.push(use(WaveformViewIdentityContext));
  return null;
};
const ControlsProbe: React.FC = () => {
  controls = usePlaybackControls();
  editor = useEditorControls();
  return null;
};

const App: React.FC = () => (
  <TestProvider
    tracks={TRACKS}
    sampleRate={SAMPLE_RATE}
    samplesPerPixel={SPP}
    zoomLevels={[SPP, SPP * 2]}
    createAdapter={singleAdapter()}
  >
    <SpectrogramIntegrationContext value={INTEGRATION}>
      <ControlsProbe />
      <WaveformRoot>
        <WaveformTracks />
        <IdentityProbe />
      </WaveformRoot>
      <WaveformRoot>
        <WaveformTracks />
      </WaveformRoot>
    </SpectrogramIntegrationContext>
  </TestProvider>
);

afterEach(async () => {
  await act(async () => cleanup());
  delete (HTMLCanvasElement.prototype as unknown as Prototype).transferControlToOffscreen;
  registered.length = 0;
  identities.length = 0;
  vi.restoreAllMocks();
});

async function mount() {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  (HTMLCanvasElement.prototype as unknown as Prototype).transferControlToOffscreen = () => ({});
  const view = render(<App />);
  await waitFor(() =>
    expect(new Set(registered.map((r) => r.viewNumber))).toEqual(new Set([1, 2]))
  );
  await act(async () => {});
  return view;
}

describe('the view reaches its spectrogram canvases (#803)', () => {
  it('the canvases of one clip register once per view, with view numbers 1 and 2', async () => {
    const { container } = await mount();
    const [first, second] = Array.from(
      container.querySelectorAll<HTMLElement>('[data-scroll-container]')
    );
    const byView = (n: number) => registered.filter((r) => r.viewNumber === n);
    expect(byView(1).map((r) => r.canvasId)).toEqual(['a-ch0-chunk0@1']);
    expect(byView(2).map((r) => r.canvasId)).toEqual(['a-ch0-chunk0@2']);
    expect(byView(1)[0].getScrollContainer?.()).toBe(first);
    expect(byView(2)[0].getScrollContainer?.()).toBe(second);
    expect(controls.getViewNumber(second)).toBe(2);
  });

  it('keeps the identity context value across a render of the root', async () => {
    await mount();
    const before = identities[identities.length - 1];
    expect(before).not.toBeNull();
    const renders = identities.length;
    // A zoom renders the roots and the probe (the provider owns the zoom).
    await act(async () => editor.zoomOut());
    expect(identities.length).toBeGreaterThan(renders);
    expect(identities[identities.length - 1]).toBe(before);
  });
});
