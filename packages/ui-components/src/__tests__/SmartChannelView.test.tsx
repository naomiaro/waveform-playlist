import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { SpectrogramCanvasRegistration } from '@waveform-playlist/core';
import { SmartChannel } from '../components/SmartChannel';

// #803: SmartChannel hands its view's getters to the spectrogram canvases it
// draws, in the spectrogram mode and in the mode that draws both.

type TransferStub = { transferControlToOffscreen?: () => unknown };

describe('SmartChannel passes the view getters to its spectrogram (#803)', () => {
  beforeEach(() => {
    (HTMLCanvasElement.prototype as unknown as TransferStub).transferControlToOffscreen =
      function () {
        return {};
      };
    // The waveform half of 'both' draws on a 2D context jsdom does not have.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    cleanup();
    delete (HTMLCanvasElement.prototype as unknown as TransferStub).transferControlToOffscreen;
    vi.restoreAllMocks();
  });

  it.each(['spectrogram', 'both'] as const)('render mode %s', (renderMode) => {
    const registered: SpectrogramCanvasRegistration[] = [];
    const element = document.createElement('div');
    const getScrollContainer = () => element;
    render(
      <SmartChannel
        index={0}
        data={new Int8Array(0)}
        bits={8}
        length={500}
        renderMode={renderMode}
        spectrogramClipId="clip"
        spectrogramOnCanvasRegister={(reg) => registered.push(reg)}
        spectrogramOnCanvasUnregister={() => {}}
        spectrogramGetViewNumber={() => 4}
        spectrogramGetScrollContainer={getScrollContainer}
      />
    );
    expect(registered).toHaveLength(1);
    expect(registered[0].canvasId).toBe('clip-ch0-chunk0@4');
    expect(registered[0].getScrollContainer).toBe(getScrollContainer);
  });
});
