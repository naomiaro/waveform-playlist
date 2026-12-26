import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DEFAULT_WAVE_HEIGHT, type ClipSegment } from '@waveform-playlist/core';
import '../elements/daw-spectrogram';
import type { DawSpectrogramElement } from '../elements/daw-spectrogram';

describe('<daw-spectrogram>', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it('is a custom element', () => {
    const el = document.createElement('daw-spectrogram');
    expect(el).toBeInstanceOf(HTMLElement);
  });

  it('exposes default JS properties', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = document.createElement('daw-spectrogram') as any;
    expect(el.clipId).toBe('');
    expect(el.trackId).toBe('');
    expect(el.channelIndex).toBe(0);
    expect(el.length).toBe(0);
    expect(el.waveHeight).toBe(DEFAULT_WAVE_HEIGHT);
    expect(el.samplesPerPixel).toBe(1024);
    expect(el.sampleRate).toBe(48000);
  });

  it('rejects invalid samplesPerPixel values', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = document.createElement('daw-spectrogram') as any;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    el.samplesPerPixel = 0;
    expect(el.samplesPerPixel).toBe(1024);
    el.samplesPerPixel = -5;
    expect(el.samplesPerPixel).toBe(1024);
    el.samplesPerPixel = NaN;
    expect(el.samplesPerPixel).toBe(1024);
    el.samplesPerPixel = 2048;
    expect(el.samplesPerPixel).toBe(2048);
    warn.mockRestore();
  });

  it("reads text by HTML's float rules, as the editor's samples-per-pixel does (#1183)", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = document.createElement('daw-spectrogram') as any;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    el.samplesPerPixel = '512';
    el.sampleRate = '44100px';
    expect(el.samplesPerPixel).toBe(512);
    expect(el.sampleRate).toBe(44100);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('names a refused string as a string in its warnings (#1156)', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = document.createElement('daw-spectrogram') as any;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    el.samplesPerPixel = 'wide';
    el.sampleRate = '0';
    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      '[dawcore] daw-spectrogram samplesPerPixel the string "wide" is invalid — ignored',
      '[dawcore] daw-spectrogram sampleRate the string "0" is invalid — ignored',
    ]);
    expect(el.samplesPerPixel).toBe(1024);
    expect(el.sampleRate).toBe(48000);
    warn.mockRestore();
  });

  it('rejects invalid sampleRate values', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = document.createElement('daw-spectrogram') as any;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    el.sampleRate = 0;
    expect(el.sampleRate).toBe(48000);
    el.sampleRate = 44100;
    expect(el.sampleRate).toBe(44100);
    warn.mockRestore();
  });

  it('registers its canvases with the mono flag, and again when mono changes (#1281)', async () => {
    const rafCallbacks: Array<(time: number) => void> = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: (time: number) => void) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      })
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    // happy-dom has no OffscreenCanvas; a canvas can be transferred once.
    const transferred = new WeakSet<HTMLCanvasElement>();
    vi.spyOn(HTMLCanvasElement.prototype, 'transferControlToOffscreen').mockImplementation(
      function (this: HTMLCanvasElement) {
        if (transferred.has(this))
          throw new DOMException('already transferred', 'InvalidStateError');
        transferred.add(this);
        return {} as OffscreenCanvas;
      }
    );

    const registrations: Array<{ canvasId: string; mono?: boolean }> = [];
    const editor = document.createElement('daw-editor') as unknown as HTMLElement & {
      _spectrogramRegisterCanvas: (reg: { canvasId: string; mono?: boolean }) => void;
      _spectrogramUnregisterCanvas: (canvasId: string) => void;
    };
    editor._spectrogramRegisterCanvas = vi.fn((reg) => registrations.push(reg));
    editor._spectrogramUnregisterCanvas = vi.fn();
    const shadow = editor.attachShadow({ mode: 'open' });
    document.body.appendChild(editor);

    const el = document.createElement('daw-spectrogram') as DawSpectrogramElement;
    el.clipId = 'c1';
    el.length = 1500;
    el.waveHeight = 50;
    shadow.appendChild(el);
    await el.updateComplete;
    rafCallbacks.splice(0).forEach((cb) => cb(0));
    expect(registrations).toHaveLength(2);
    expect(registrations.every((reg) => reg.mono === false)).toBe(true);

    registrations.length = 0;
    el.mono = true;
    await el.updateComplete;
    rafCallbacks.splice(0).forEach((cb) => cb(0));
    expect(registrations).toHaveLength(2);
    expect(registrations.every((reg) => reg.mono === true)).toBe(true);

    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('registers its canvases with the segments, and again when those change', async () => {
    const frames: Array<(time: number) => void> = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((frame: (time: number) => void) => frames.push(frame))
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'transferControlToOffscreen').mockImplementation(
      () => ({}) as OffscreenCanvas
    );
    const registrations: Array<{ segments?: readonly ClipSegment[] }> = [];
    const editor = Object.assign(document.createElement('daw-editor'), {
      _spectrogramRegisterCanvas: (reg: { segments?: readonly ClipSegment[] }) =>
        registrations.push(reg),
      _spectrogramUnregisterCanvas: vi.fn(),
    });
    document.body.appendChild(editor);
    const el = Object.assign(document.createElement('daw-spectrogram'), {
      clipId: 'c1',
      length: 1500,
    });
    editor.attachShadow({ mode: 'open' }).appendChild(el);
    /** The segments of each canvas registered since the last look. */
    const registered = async () => {
      await el.updateComplete;
      frames.splice(0).forEach((frame) => frame(0));
      return registrations.splice(0).map(({ segments }) => segments);
    };
    expect(await registered()).toEqual([undefined, undefined]);

    const segments: ClipSegment[] = [
      { start: 0, end: 1, pixelStart: 0, pixelEnd: 500 },
      { start: 1, end: 2, pixelStart: 500, pixelEnd: 1500 },
    ];
    el.segments = segments;
    expect(await registered()).toEqual([segments, segments]);
    // As a clip that moves at one tempo has them.
    el.segments = segments.map((s) => ({ ...s, end: s.end + 1e-14 }));
    expect(await registered()).toEqual([]);
    el.segments = [segments[0], { ...segments[1], end: 1.9 }];
    expect(await registered()).toHaveLength(2);

    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});
