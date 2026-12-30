// @vitest-environment jsdom
// Separate file: vi.doMock makes the dynamic import REJECT, as when the
// optional peer is not installed (the pattern of dawcore's
// daw-editor-load-midi-no-peer.test.ts).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { installSpecs } from '../../../../scripts/build/install-specs.mjs';

// The range the package's published manifest has for each peer (#884).
const specs = installSpecs('react');

vi.doMock('@waveform-playlist/playout', () => {
  throw new Error("Cannot find module '@waveform-playlist/playout'");
});

import { useToneAdapter } from '../playout/useToneAdapter';

let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warnSpy.mockRestore());

describe('useToneAdapter — @waveform-playlist/playout unavailable', () => {
  it('rejects with the install hint', async () => {
    const { result } = renderHook(() => useToneAdapter());
    await expect(Promise.resolve(result.current())).rejects.toThrow(
      `npm install "${specs['@waveform-playlist/playout']}" "${specs.tone}"`
    );
  });

  it('console.warns the original module-resolution error', async () => {
    const { result } = renderHook(() => useToneAdapter());
    await expect(Promise.resolve(result.current())).rejects.toThrow();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        '[waveform-playlist] @waveform-playlist/playout dynamic import failed:'
      )
    );
  });
});
