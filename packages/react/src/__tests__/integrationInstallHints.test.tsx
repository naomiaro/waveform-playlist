// @vitest-environment jsdom
/**
 * The integration hooks' errors name the entry of this package that has the
 * provider: nothing is installed for it (#670).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useAnnotationIntegration } from '../AnnotationIntegrationContext';
import { useSpectrogramIntegration } from '../SpectrogramIntegrationContext';

afterEach(() => vi.restoreAllMocks());

describe('integration hooks outside their provider', () => {
  it('useAnnotationIntegration names the annotations entry', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useAnnotationIntegration())).toThrow(
      'from "@dawcore/react/annotations"'
    );
  });

  it('useSpectrogramIntegration names the spectrogram entry', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useSpectrogramIntegration())).toThrow(
      'from "@dawcore/react/spectrogram"'
    );
  });
});
