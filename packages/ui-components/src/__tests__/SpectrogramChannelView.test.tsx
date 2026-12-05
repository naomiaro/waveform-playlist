import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { SpectrogramCanvasRegistration } from '@waveform-playlist/core';
import { SpectrogramChannel } from '../components/SpectrogramChannel';

// #803: under several views, a spectrogram canvas carries its view's number
// in its id and registration, and a getter for the view's scrolling element.
// Both getters are read when a canvas registers.

type TransferStub = { transferControlToOffscreen?: () => unknown };

describe('SpectrogramChannel registers with its view (#803)', () => {
  beforeEach(() => {
    // jsdom has no transferControlToOffscreen.
    (HTMLCanvasElement.prototype as unknown as TransferStub).transferControlToOffscreen =
      function () {
        return {};
      };
  });

  afterEach(() => {
    cleanup();
    delete (HTMLCanvasElement.prototype as unknown as TransferStub).transferControlToOffscreen;
  });

  const setup = () => {
    const registered: SpectrogramCanvasRegistration[] = [];
    const props = {
      index: 0,
      clipId: 'clip',
      length: 500,
      waveHeight: 100,
      onCanvasRegister: (reg: SpectrogramCanvasRegistration) => registered.push(reg),
      onCanvasUnregister: () => {},
    };
    return { registered, props };
  };

  it('a view number ends the id and is in the registration, with the getter', () => {
    const { registered, props } = setup();
    const element = document.createElement('div');
    const getScrollContainer = () => element;
    render(
      <SpectrogramChannel
        {...props}
        getViewNumber={() => 2}
        getScrollContainer={getScrollContainer}
      />
    );
    expect(registered).toHaveLength(1);
    expect(registered[0].canvasId).toBe('clip-ch0-chunk0@2');
    expect(registered[0].viewNumber).toBe(2);
    expect(registered[0].getScrollContainer).toBe(getScrollContainer);
  });

  it.each([
    ['no getter', {}],
    ['a getter that returns undefined', { getViewNumber: () => undefined }],
  ])('%s: the id has no view part and the registration no viewNumber', (_name, extra) => {
    const { registered, props } = setup();
    render(<SpectrogramChannel {...props} {...extra} />);
    expect(registered).toHaveLength(1);
    expect(registered[0].canvasId).toBe('clip-ch0-chunk0');
    expect('viewNumber' in registered[0]).toBe(false);
    expect('getScrollContainer' in registered[0]).toBe(false);
  });

  it("a canvas that registers after a render reads that render's getters", () => {
    const { registered, props } = setup();
    const { rerender } = render(<SpectrogramChannel {...props} getViewNumber={() => 1} />);
    const later = () => null;
    // Longer: the canvases remount (the length is in their key), two chunks.
    rerender(
      <SpectrogramChannel
        {...props}
        length={1500}
        getViewNumber={() => 3}
        getScrollContainer={later}
      />
    );
    expect(registered.map((r) => r.canvasId)).toEqual([
      'clip-ch0-chunk0@1',
      'clip-ch0-chunk0@3',
      'clip-ch0-chunk1@3',
    ]);
    expect(registered.slice(1).map((r) => r.getScrollContainer)).toEqual([later, later]);
  });

  it('a new getter identity registers nothing again', () => {
    const { registered, props } = setup();
    const { rerender } = render(<SpectrogramChannel {...props} getViewNumber={() => 1} />);
    rerender(<SpectrogramChannel {...props} getViewNumber={() => 1} />);
    rerender(<SpectrogramChannel {...props} getScrollContainer={() => null} />);
    expect(registered).toHaveLength(1);
  });
});
