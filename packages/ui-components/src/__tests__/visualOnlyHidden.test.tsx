// @vitest-environment jsdom
//
// #481: what only draws is out of the accessibility tree, as in `<daw-editor>`:
// an unnamed canvas or icon is announced as "canvas" or "image".
import './jsdom-polyfills'; // must be first
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';
import { ThemeProvider } from 'styled-components';
import { Channel } from '../components/Channel';
import { PianoRollChannel } from '../components/PianoRollChannel';
import { SpectrogramChannel } from '../components/SpectrogramChannel';
import { SpectrogramLabels } from '../components/SpectrogramLabels';
import { TrackMenu } from '../components/TrackMenu';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

const size = { index: 0, length: 100, waveHeight: 80 };

describe('drawn parts are hidden from assistive technology (#481)', () => {
  it.each([
    [
      'Channel',
      <Channel key="c" {...size} data={new Int8Array(200)} bits={8} devicePixelRatio={1} />,
    ],
    [
      'PianoRollChannel',
      <PianoRollChannel
        key="p"
        {...size}
        midiNotes={[]}
        clipOffsetSeconds={0}
        devicePixelRatio={1}
        samplesPerPixel={480}
        sampleRate={48000}
      />,
    ],
    [
      'SpectrogramChannel',
      <SpectrogramChannel
        key="s"
        {...size}
        clipId="clip"
        onCanvasRegister={() => {}}
        onCanvasUnregister={() => {}}
      />,
    ],
    [
      'SpectrogramLabels',
      <SpectrogramLabels
        key="l"
        waveHeight={80}
        numChannels={1}
        frequencyScaleFn={(f) => f}
        minFrequency={0}
        maxFrequency={20000}
      />,
    ],
  ])('%s', (_name, part) => {
    const { container } = render(<ThemeProvider theme={defaultTheme}>{part}</ThemeProvider>);
    const canvas = container.querySelector('canvas')!;
    expect(canvas.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("the track menu button's icon; the button keeps its name", () => {
    const { container } = render(
      <ThemeProvider theme={defaultTheme}>
        <TrackMenu items={[]} />
      </ThemeProvider>
    );
    expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('button')!.getAttribute('aria-label')).toBe('Track menu');
  });
});
