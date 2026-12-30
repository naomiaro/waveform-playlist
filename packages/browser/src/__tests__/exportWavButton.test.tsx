// @vitest-environment jsdom
//
// `ExportWavButton` (#817): it hands the provider's tracks, the chosen track id
// and the effect functions to `exportWav`, and a failed export reaches
// `onExportError`, or the console when none is given; `onExportStart` runs
// before each export (#1037). The hook and the
// provider's contexts are replaced by fakes.
import { describe, it, expect, vi, afterEach } from 'vitest';

const fake = vi.hoisted(() => ({
  calls: [] as unknown[][],
  outcome: 'resolve' as 'resolve' | 'reject',
  isExporting: false,
  progress: 0,
}));

vi.mock('../hooks/useExportWav', () => ({
  useExportWav: () => ({
    exportWav: (...args: unknown[]) => {
      fake.calls.push(args);
      return fake.outcome === 'resolve'
        ? Promise.resolve({ blob: new Blob(['wav']), audioBuffer: {}, duration: 1 })
        : Promise.reject(new Error('the render failed'));
    },
    isExporting: fake.isExporting,
    progress: fake.progress,
    error: null,
  }),
}));
vi.mock('../contexts/providerContexts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../contexts/providerContexts')>()),
  useTimeline: () => ({ tracks: [{ id: 'A', clips: [] }] }),
  useMixer: () => ({ trackStates: [{ muted: false, soloed: false, volume: 1, pan: 0 }] }),
}));

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { ExportWavButton } from '../components/ExportControls';

afterEach(() => {
  cleanup();
  fake.calls.length = 0;
  fake.outcome = 'resolve';
  fake.isExporting = false;
  fake.progress = 0;
  vi.restoreAllMocks();
});

// Unavailable (#726): `aria-disabled="true"`, never `disabled`, so the button keeps focus.
const unavailable = (button: HTMLElement) =>
  button.getAttribute('aria-disabled') === 'true' && !(button as HTMLButtonElement).disabled;
async function click() {
  await act(async () => {
    (document.querySelector('button') as HTMLButtonElement).click();
  });
}

describe('ExportWavButton', () => {
  it('keeps an indeterminate label while export milestones change', () => {
    fake.isExporting = true;
    const { getByRole, rerender } = render(<ExportWavButton label="Save Mix" />);
    for (const progress of [0, 0.1, 0.9, 1]) {
      fake.progress = progress;
      rerender(<ExportWavButton label="Save Mix" />);
      const button = getByRole('button', { name: 'Exporting WAV…' }) as HTMLButtonElement;
      expect(unavailable(button)).toBe(true);
    }
    fake.isExporting = false;
    rerender(<ExportWavButton label="Save Mix" />);
    const button = getByRole('button', { name: 'Save Mix' }) as HTMLButtonElement;
    expect(unavailable(button)).toBe(false);
  });

  it('a held Enter presses it once: the repeats are prevented', () => {
    const button = render(<ExportWavButton />).getByRole('button');
    // `false`: prevented, so the browser sends no click for it.
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false);
  });

  it('while it exports, a click starts nothing and reaches no parent (#726)', async () => {
    fake.isExporting = true;
    const parentClicks = vi.fn();
    render(
      <div ref={(div) => div?.addEventListener('click', parentClicks)}>
        <ExportWavButton />
      </div>
    );
    await click();
    expect(fake.calls).toHaveLength(0);
    expect(parentClicks).not.toHaveBeenCalled();
  });

  it('shows the busy label the app gave while it exports', () => {
    fake.isExporting = true;
    const { getByRole, rerender } = render(
      <ExportWavButton label="Exportieren" exportingLabel="Wird exportiert…" />
    );
    expect(getByRole('button').textContent).toBe('Wird exportiert…');
    fake.isExporting = false;
    rerender(<ExportWavButton label="Exportieren" exportingLabel="Wird exportiert…" />);
    expect(getByRole('button').textContent).toBe('Exportieren');
  });

  it('exports the chosen track by id, with the effect functions it was given', async () => {
    const effectsFunction = vi.fn();
    const createOfflineTrackEffects = vi.fn();
    render(
      <ExportWavButton
        trackId="A"
        filename="stem"
        channels={1}
        duration={2.5}
        bitDepth={32}
        effectsFunction={effectsFunction}
        createOfflineTrackEffects={createOfflineTrackEffects}
      />
    );
    await click();
    expect(fake.calls).toHaveLength(1);
    const [tracks, trackStates, options] = fake.calls[0];
    expect(tracks).toEqual([{ id: 'A', clips: [] }]);
    expect(trackStates).toHaveLength(1);
    expect(options).toEqual({
      filename: 'stem',
      trackId: 'A',
      channels: 1,
      duration: 2.5,
      bitDepth: 32,
      effectsFunction,
      createOfflineTrackEffects,
      autoDownload: true,
    });
  });

  it('a failed export goes to onExportError and not to the console', async () => {
    fake.outcome = 'reject';
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onExportError = vi.fn();
    const onExportComplete = vi.fn();
    render(<ExportWavButton onExportError={onExportError} onExportComplete={onExportComplete} />);
    await click();
    expect(onExportError).toHaveBeenCalledTimes(1);
    expect(onExportError.mock.lastCall?.[0].message).toBe('the render failed');
    expect(onExportComplete).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('a failed export with no onExportError is written to the console with a hint', async () => {
    fake.outcome = 'reject';
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ExportWavButton />);
    await click();
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.lastCall?.[0]).toBe(
      '[waveform-playlist] The WAV export failed. ' +
        'Pass `onExportError` to ExportWavButton to show this in your app.'
    );
    // The error itself, so its stack and cause reach the console.
    expect((consoleError.mock.lastCall?.[1] as Error).message).toBe('the render failed');
  });

  it('onExportStart runs before the export, for a failed one too', async () => {
    const order: string[] = [];
    const onExportStart = vi.fn(() => order.push(`start:${fake.calls.length}`));
    const onExportError = vi.fn(() => order.push('error'));
    fake.outcome = 'reject';
    render(<ExportWavButton onExportStart={onExportStart} onExportError={onExportError} />);
    await click();
    // Called with no arguments, before exportWav was called.
    expect(onExportStart).toHaveBeenCalledTimes(1);
    expect(onExportStart.mock.lastCall).toEqual([]);
    expect(order).toEqual(['start:0', 'error']);
  });

  it('onExportStart is not called for a click while it exports', async () => {
    fake.isExporting = true;
    const onExportStart = vi.fn();
    render(<ExportWavButton onExportStart={onExportStart} />);
    await click();
    expect(onExportStart).not.toHaveBeenCalled();
  });

  it('a throw from onExportStart is an unhandled rejection, and no export starts', async () => {
    const thrown = new Error('the app threw');
    const onExportError = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    // The rejection goes to this test alone: vitest's own listener fails the run.
    const listeners = process.listeners('unhandledRejection');
    const rejections: unknown[] = [];
    process.removeAllListeners('unhandledRejection');
    process.on('unhandledRejection', (reason) => rejections.push(reason));
    try {
      render(
        <ExportWavButton
          onExportStart={() => {
            throw thrown;
          }}
          onExportError={onExportError}
        />
      );
      await click();
      await vi.waitFor(() => expect(rejections).toEqual([thrown]));
    } finally {
      process.removeAllListeners('unhandledRejection');
      listeners.forEach((listener) => process.on('unhandledRejection', listener));
    }
    expect(fake.calls).toHaveLength(0);
    expect(onExportError).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('onExportComplete gets the blob of a finished export', async () => {
    const onExportError = vi.fn();
    const onExportComplete = vi.fn();
    render(<ExportWavButton onExportError={onExportError} onExportComplete={onExportComplete} />);
    await click();
    expect(onExportComplete).toHaveBeenCalledTimes(1);
    expect(onExportComplete.mock.lastCall?.[0]).toBeInstanceOf(Blob);
    expect(onExportError).not.toHaveBeenCalled();
  });
});
