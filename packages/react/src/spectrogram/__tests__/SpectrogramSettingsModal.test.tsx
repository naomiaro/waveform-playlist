import { describe, it, expect, vi, beforeAll, afterEach, type Mock } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ThemeProvider, type DefaultTheme } from 'styled-components';
import type { SpectrogramConfig, ColorMapValue } from '@waveform-playlist/core';
import { SpectrogramSettingsModal } from '../components/SpectrogramSettingsModal';

// jsdom historically lacked <dialog> showModal/close. Polyfill only when absent
// so the open/close effect doesn't throw. The form content renders regardless
// of actual modal open-state, so assertions hold either way.
beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  }
});

afterEach(() => cleanup());

const baseConfig: SpectrogramConfig = {
  fftSize: 4096,
  windowFunction: 'hamming',
  frequencyScale: 'linear',
  minFrequency: 100,
  maxFrequency: 18000,
  gainDb: 30,
  rangeDb: 70,
  zeroPaddingFactor: 4,
  hopSize: 1024,
  labels: true,
};

function renderModal(
  overrides: {
    open?: boolean;
    config?: SpectrogramConfig;
    colorMap?: ColorMapValue;
    onApply?: Mock<(config: SpectrogramConfig, colorMap: ColorMapValue) => void>;
    onClose?: Mock<() => void>;
    sampleRate?: number;
  } = {}
) {
  const onApply = overrides.onApply ?? vi.fn();
  const onClose = overrides.onClose ?? vi.fn();
  const utils = render(
    <SpectrogramSettingsModal
      open={overrides.open ?? true}
      onClose={onClose}
      config={overrides.config ?? baseConfig}
      colorMap={overrides.colorMap ?? 'magma'}
      onApply={onApply}
      sampleRate={overrides.sampleRate}
    />
  );
  // DOM order: [fftSize, hopSize, zeroPadding, windowFn, freqScale, colorMap]
  const selects = () => screen.getAllByRole('combobox') as HTMLSelectElement[];
  // DOM order: [minFreq, maxFreq, rangeDb, gainDb]
  const numbers = () => screen.getAllByRole('spinbutton') as HTMLInputElement[];
  return { onApply, onClose, selects, numbers, ...utils };
}

describe('SpectrogramSettingsModal', () => {
  it('initialises form fields from the config and color map', () => {
    const { selects, numbers } = renderModal();
    const [fft, hop, zeroPad, windowFn, freqScale, colorMap] = selects();
    expect(fft.value).toBe('4096');
    expect(hop.value).toBe('1024');
    expect(zeroPad.value).toBe('4');
    expect(windowFn.value).toBe('hamming');
    expect(freqScale.value).toBe('linear');
    expect(colorMap.value).toBe('magma');

    const [minFreq, maxFreq, rangeDb, gainDb] = numbers();
    expect(minFreq.value).toBe('100');
    expect(maxFreq.value).toBe('18000');
    expect(rangeDb.value).toBe('70');
    expect(gainDb.value).toBe('30');

    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
  });

  it('updates hop size when the FFT size changes', () => {
    const { selects } = renderModal();
    fireEvent.change(selects()[0], { target: { value: '8192' } });
    // hop size resets to fftSize / 4 = 2048
    expect(selects()[1].value).toBe('2048');
  });

  it('Apply emits the edited config plus color map, then closes', () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    const { selects } = renderModal({ onApply, onClose });

    fireEvent.change(selects()[3], { target: { value: 'blackman' } }); // window function

    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(onApply).toHaveBeenCalledTimes(1);
    const [emittedConfig, emittedColorMap] = onApply.mock.calls[0];
    expect(emittedConfig).toMatchObject({
      fftSize: 4096,
      windowFunction: 'blackman',
      frequencyScale: 'linear',
      minFrequency: 100,
      maxFrequency: 18000,
      gainDb: 30,
      rangeDb: 70,
      zeroPaddingFactor: 4,
      hopSize: 1024,
      labels: true,
    });
    expect(emittedColorMap).toBe('magma');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Cancel closes without applying', () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    renderModal({ onApply, onClose });

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
  });

  it('keeps unapplied edits when re-rendered with an equal but new config object', () => {
    const { selects, rerender } = renderModal({ config: {} });
    fireEvent.change(selects()[0], { target: { value: '8192' } });

    rerender(
      <SpectrogramSettingsModal
        open
        onClose={vi.fn()}
        config={{}}
        colorMap="magma"
        onApply={vi.fn()}
      />
    );

    expect(selects()[0].value).toBe('8192');
  });

  it('starts from the current props each time it opens', () => {
    const { selects, rerender } = renderModal();
    const modal = (open: boolean, config: SpectrogramConfig, colorMap: ColorMapValue) => (
      <SpectrogramSettingsModal
        open={open}
        onClose={vi.fn()}
        config={config}
        colorMap={colorMap}
        onApply={vi.fn()}
      />
    );

    // An abandoned edit does not survive a close and reopen.
    fireEvent.change(selects()[0], { target: { value: '8192' } });
    rerender(modal(false, baseConfig, 'magma'));
    rerender(modal(true, baseConfig, 'magma'));
    expect(selects()[0].value).toBe('4096');

    // Reopened for another track: the form shows that track's settings.
    rerender(modal(false, baseConfig, 'magma'));
    rerender(modal(true, { ...baseConfig, fftSize: 512, windowFunction: 'hann' }, 'viridis'));
    expect(selects()[0].value).toBe('512');
    expect(selects()[3].value).toBe('hann');
    expect(selects()[5].value).toBe('viridis');
  });

  it('renders no form controls while closed', () => {
    renderModal({ open: false });
    expect(screen.queryAllByRole('combobox', { hidden: true })).toHaveLength(0);
  });

  it('keeps one close listener across onClose identity changes and calls the latest', () => {
    const add = vi.spyOn(HTMLDialogElement.prototype, 'addEventListener');
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender, container } = renderModal({ onClose: first });
    // React attaches its own `close` listener to a <dialog>, so compare counts
    // before and after the re-render instead of expecting exactly one.
    const closeListeners = () => add.mock.calls.filter(([type]) => type === 'close').length;
    const afterMount = closeListeners();
    expect(afterMount).toBeGreaterThan(0);
    rerender(
      <SpectrogramSettingsModal
        open
        onClose={latest}
        config={baseConfig}
        colorMap="magma"
        onApply={vi.fn()}
      />
    );

    expect(closeListeners()).toBe(afterMount);

    // Native close (Escape)
    container.querySelector('dialog')!.dispatchEvent(new Event('close'));
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
    add.mockRestore();
  });

  it('labels every control and names the dialog', () => {
    renderModal();
    for (const name of [
      'FFT Size',
      'Hop Size',
      'Zero Padding',
      'Window Function',
      'Frequency Scale',
      'Color Map',
      'Min Frequency (Hz)',
      'Max Frequency (Hz)',
      'Range (dB)',
      'Gain (dB)',
      'Show Frequency Labels',
    ]) {
      expect(screen.getByLabelText(name)).toBeDefined();
    }
    expect(screen.getByRole('dialog', { name: 'Spectrogram Settings' })).toBeDefined();
  });
});

// #814: Apply sends only what the user changed; every other field of the
// config, and the colour map, go back as they came in. An Apply that changed
// nothing calls no onApply (it would be an undo step that does nothing).
describe('SpectrogramSettingsModal: Apply changes only what was edited (#814)', () => {
  const apply = () => fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  const maxFrequency = () => screen.getByLabelText('Max Frequency (Hz)') as HTMLInputElement;

  it('Apply with no edit only closes: onApply is not called', () => {
    const { onApply, onClose } = renderModal({ config: { fftSize: 1024 }, colorMap: 'inferno' });
    apply();
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a field set back to the value it had is no edit', () => {
    const { onApply, selects } = renderModal({ config: { windowFunction: 'hamming' } });
    fireEvent.change(selects()[3], { target: { value: 'blackman' } });
    fireEvent.change(selects()[3], { target: { value: 'hamming' } });
    fireEvent.change(selects()[5], { target: { value: 'magma' } }); // the colour map it had
    apply();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('an edit keeps the fields the form does not show', () => {
    const config: SpectrogramConfig = {
      fftSize: 1024,
      alpha: 0.6,
      labels: true,
      labelsColor: '#abcdef',
      labelsBackground: 'rgba(0, 0, 0, 0.3)',
    };
    const { onApply, numbers } = renderModal({ config, colorMap: 'inferno' });
    fireEvent.change(numbers()[2], { target: { value: '60' } }); // range
    apply();
    expect(onApply).toHaveBeenCalledWith({ ...config, rangeDb: 60 }, 'inferno');
  });

  it('an edit is added to the config, and nothing else is written', () => {
    const config: SpectrogramConfig = { alpha: 0.6, labelsColor: '#abcdef' };
    const { onApply, numbers } = renderModal({ config });
    fireEvent.change(numbers()[3], { target: { value: '35' } }); // gain
    apply();
    expect(onApply.mock.lastCall?.[0]).toEqual({ alpha: 0.6, labelsColor: '#abcdef', gainDb: 35 });
  });

  it('with no maxFrequency, the field shows half the sample rate and Apply leaves it unset', () => {
    const { onApply, numbers } = renderModal({ config: {}, sampleRate: 48000 });
    expect(maxFrequency().value).toBe('24000');
    expect(maxFrequency().max).toBe('24000');
    fireEvent.change(numbers()[3], { target: { value: '35' } }); // gain
    apply();
    expect(onApply.mock.lastCall?.[0]).toEqual({ gainDb: 35 });
  });

  it('with no maxFrequency and no sample rate, the field is empty', () => {
    renderModal({ config: {} });
    expect(maxFrequency().value).toBe('');
  });

  it('a typed maxFrequency is written; an emptied one goes back to the default', () => {
    const { onApply } = renderModal({ config: { maxFrequency: 18000 }, sampleRate: 48000 });
    fireEvent.change(maxFrequency(), { target: { value: '12000' } });
    apply();
    expect(onApply.mock.lastCall?.[0]).toEqual({ maxFrequency: 12000 });

    cleanup();
    const second = renderModal({ config: { maxFrequency: 18000 }, sampleRate: 48000 });
    fireEvent.change(maxFrequency(), { target: { value: '' } });
    expect(maxFrequency().value).toBe('');
    apply();
    expect(second.onApply.mock.lastCall?.[0]).toEqual({ maxFrequency: undefined });
  });

  it('a custom colour map shows as custom and is kept by Apply', () => {
    const custom: ColorMapValue = [
      [0, 0, 0],
      [255, 255, 255],
    ];
    const { onApply, selects, numbers } = renderModal({ colorMap: custom });
    const colorMap = selects()[5];
    expect(colorMap.selectedOptions[0].textContent).toBe('custom');
    fireEvent.change(numbers()[3], { target: { value: '35' } }); // gain
    apply();
    expect(onApply.mock.lastCall?.[1]).toBe(custom);
  });

  it('picking a named colour map replaces a custom one', () => {
    const { onApply, selects } = renderModal({ colorMap: [[0, 0, 0]] });
    fireEvent.change(selects()[5], { target: { value: 'roseus' } });
    apply();
    expect(onApply.mock.lastCall?.[1]).toBe('roseus');
  });

  it('picking custom again after a named map keeps the given colour map', () => {
    const custom: ColorMapValue = [
      [0, 0, 0],
      [255, 255, 255],
    ];
    const { onApply, selects, numbers } = renderModal({ colorMap: custom });
    fireEvent.change(selects()[5], { target: { value: 'magma' } });
    fireEvent.change(selects()[5], { target: { value: 'custom' } });
    expect(selects()[5].value).toBe('custom');
    fireEvent.change(numbers()[3], { target: { value: '35' } }); // gain
    apply();
    expect(onApply.mock.lastCall?.[1]).toBe(custom);
  });

  it('picking custom again and changing nothing else is no change', () => {
    const { onApply, selects } = renderModal({ colorMap: [[0, 0, 0]] });
    fireEvent.change(selects()[5], { target: { value: 'magma' } });
    fireEvent.change(selects()[5], { target: { value: 'custom' } });
    apply();
    expect(onApply).not.toHaveBeenCalled();
  });

  // Tracker #934: over a config without the field, the form shows the default,
  // and a field set back to what the form showed is no edit either.
  it('a checkbox toggled away and back over a config without the field is no edit', () => {
    const { onApply, onClose } = renderModal({ config: {} });
    const labels = screen.getByRole('checkbox') as HTMLInputElement;
    expect(labels.checked).toBe(false);
    fireEvent.click(labels);
    fireEvent.click(labels);
    apply();
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('an FFT size changed and set back over an empty config is no edit (the hop size follows)', () => {
    const { onApply, selects } = renderModal({ config: {} });
    fireEvent.change(selects()[0], { target: { value: '4096' } });
    fireEvent.change(selects()[0], { target: { value: '2048' } });
    apply();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('an FFT size changed and set back over a config with no hop size is no edit', () => {
    const { onApply, selects } = renderModal({ config: { fftSize: 4096 } });
    fireEvent.change(selects()[0], { target: { value: '1024' } });
    fireEvent.change(selects()[0], { target: { value: '4096' } });
    apply();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('a Max Frequency typed back to the half sample rate it showed is no edit', () => {
    const { onApply } = renderModal({ config: {}, sampleRate: 48000 });
    fireEvent.change(maxFrequency(), { target: { value: '20000' } });
    fireEvent.change(maxFrequency(), { target: { value: '24000' } });
    apply();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('an emptied Max Frequency over a config that has none is no edit', () => {
    const { onApply } = renderModal({ config: {}, sampleRate: 48000 });
    fireEvent.change(maxFrequency(), { target: { value: '' } });
    expect(maxFrequency().value).toBe('');
    apply();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('a field set back to the default it showed is not written with another edit', () => {
    const { onApply, selects, numbers } = renderModal({ config: { alpha: 0.6 } });
    const labels = screen.getByRole('checkbox') as HTMLInputElement;
    fireEvent.click(labels);
    fireEvent.click(labels);
    fireEvent.change(selects()[3], { target: { value: 'blackman' } });
    fireEvent.change(selects()[3], { target: { value: 'hann' } }); // the default it showed
    fireEvent.change(numbers()[3], { target: { value: '35' } }); // gain
    apply();
    expect(onApply.mock.lastCall?.[0]).toEqual({ alpha: 0.6, gainDb: 35 });
  });

  it('a default picked over a config that has another value is an edit', () => {
    const { onApply, selects } = renderModal({ config: { windowFunction: 'hamming' } });
    fireEvent.change(selects()[3], { target: { value: 'hann' } }); // the default
    apply();
    expect(onApply.mock.lastCall?.[0]).toEqual({ windowFunction: 'hann' });
  });

  // An unset hop size is drawn as a quarter of the FFT size Apply writes, so
  // a hop size picked after an FFT-size change is an edit, also when it is a
  // quarter of the config's FFT size.
  const hopAfterFft = [
    [{}, '4096', '512', { fftSize: 4096, hopSize: 512 }],
    [{ fftSize: 4096 }, '2048', '1024', { fftSize: 2048, hopSize: 1024 }],
    [{}, '1024', '512', { fftSize: 1024, hopSize: 512 }],
  ] as const;
  for (const [config, fft, hop, expected] of hopAfterFft) {
    it(`over ${JSON.stringify(config)}, FFT ${fft} then hop ${hop} writes both`, () => {
      const { onApply, selects } = renderModal({ config });
      fireEvent.change(selects()[0], { target: { value: fft } });
      fireEvent.change(selects()[1], { target: { value: hop } });
      expect(selects()[1].value).toBe(hop);
      apply();
      expect(onApply.mock.lastCall?.[0]).toEqual(expected);
    });
  }

  it('a hop size changed and set back over an empty config is no edit', () => {
    const { onApply, selects } = renderModal({ config: {} });
    fireEvent.change(selects()[1], { target: { value: '1024' } });
    fireEvent.change(selects()[1], { target: { value: '512' } });
    apply();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('an FFT size picked over an empty config is written with its hop size', () => {
    const { onApply, selects } = renderModal({ config: {} });
    fireEvent.change(selects()[0], { target: { value: '4096' } });
    apply();
    expect(onApply.mock.lastCall?.[0]).toEqual({ fftSize: 4096, hopSize: 1024 });
  });

  // Tracker #934: an emptied number field means unset, as Max Frequency does.
  describe('an emptied number field', () => {
    const full: SpectrogramConfig = { minFrequency: 100, rangeDb: 70, gainDb: 30, alpha: 0.6 };
    const fields = [
      ['Min Frequency (Hz)', 'minFrequency'],
      ['Range (dB)', 'rangeDb'],
      ['Gain (dB)', 'gainDb'],
      ['Max Frequency (Hz)', 'maxFrequency'],
    ] as const;

    for (const [label, key] of fields) {
      it(`${label}: stays empty while typing, and Apply leaves the field out`, () => {
        const config = { ...full, maxFrequency: 18000 };
        const { onApply } = renderModal({ config, sampleRate: 48000 });
        const input = screen.getByLabelText(label) as HTMLInputElement;
        fireEvent.change(input, { target: { value: '' } });
        expect(input.value).toBe('');
        apply();
        const applied = onApply.mock.lastCall?.[0] as SpectrogramConfig;
        expect(key in applied).toBe(false);
        const { [key]: _removed, ...rest } = config;
        expect(applied).toEqual(rest);
      });
    }

    it('emptied over a config that has no value for it is no edit', () => {
      const { onApply, numbers } = renderModal({ config: { alpha: 0.6 } });
      for (const index of [0, 2, 3]) {
        fireEvent.change(numbers()[index], { target: { value: '' } });
        expect(numbers()[index].value).toBe('');
      }
      apply();
      expect(onApply).not.toHaveBeenCalled();
    });

    it('emptied, then typed: the number typed is written', () => {
      const { onApply, numbers } = renderModal({ config: full });
      fireEvent.change(numbers()[3], { target: { value: '' } });
      fireEvent.change(numbers()[3], { target: { value: '25' } });
      expect(numbers()[3].value).toBe('25');
      apply();
      expect(onApply.mock.lastCall?.[0]).toEqual({ ...full, gainDb: 25 });
    });

    it('a zero typed is a value, not an emptied field', () => {
      const { onApply, numbers } = renderModal({ config: full });
      fireEvent.change(numbers()[3], { target: { value: '0' } });
      expect(numbers()[3].value).toBe('0');
      apply();
      expect(onApply.mock.lastCall?.[0]).toEqual({ ...full, gainDb: 0 });
    });
  });

  // Tracker #934: the form never shows a hop size the config does not hold.
  describe('a hop size that is not one of the options', () => {
    const hopOptions = (select: HTMLSelectElement) =>
      Array.from(select.options, (o) => [o.value, o.textContent]);

    it('is shown as an option of its own, and kept by an Apply of another edit', () => {
      const config: SpectrogramConfig = { fftSize: 2048, hopSize: 300 };
      const { onApply, selects, numbers } = renderModal({ config });
      expect(selects()[1].value).toBe('300');
      expect(hopOptions(selects()[1])[0]).toEqual(['300', '300 (custom)']);
      expect(selects()[1].options).toHaveLength(5);
      fireEvent.change(numbers()[3], { target: { value: '35' } }); // gain
      apply();
      expect(onApply.mock.lastCall?.[0]).toEqual({ ...config, gainDb: 35 });
    });

    it('goes when another hop size is picked, or the FFT size changes', () => {
      const { selects } = renderModal({ config: { fftSize: 2048, hopSize: 300 } });
      fireEvent.change(selects()[1], { target: { value: '1024' } });
      expect(selects()[1].value).toBe('1024');
      expect(selects()[1].options).toHaveLength(4);

      cleanup();
      const second = renderModal({ config: { fftSize: 2048, hopSize: 300 } });
      fireEvent.change(second.selects()[0], { target: { value: '4096' } });
      expect(second.selects()[1].value).toBe('1024');
      expect(second.selects()[1].options).toHaveLength(4);
    });

    it('is not offered for a hop size that is one of the four', () => {
      const { selects } = renderModal({ config: { fftSize: 2048, hopSize: 1024 } });
      expect(selects()[1].value).toBe('1024');
      expect(selects()[1].options).toHaveLength(4);
    });
  });

  it('offers no custom option for a named colour map', () => {
    const { selects } = renderModal({ colorMap: 'magma' });
    const texts = Array.from(selects()[5].options, (o) => o.textContent);
    expect(texts).not.toContain('custom');
  });

  it('the Apply button takes its colours from the theme', () => {
    render(
      <ThemeProvider
        theme={
          {
            buttonBackground: 'rgb(1, 2, 3)',
            buttonText: 'rgb(4, 5, 6)',
            buttonBorder: 'rgb(7, 8, 9)',
          } as DefaultTheme
        }
      >
        <SpectrogramSettingsModal
          open
          onClose={vi.fn()}
          config={{}}
          colorMap="viridis"
          onApply={vi.fn()}
        />
      </ThemeProvider>
    );
    const style = getComputedStyle(screen.getByRole('button', { name: 'Apply' }));
    expect(style.backgroundColor).toBe('rgb(1, 2, 3)');
    expect(style.color).toBe('rgb(4, 5, 6)');
    expect(style.borderColor).toBe('rgb(7, 8, 9)');
  });
});

describe('SpectrogramSettingsModal — primary button colour (#1110)', () => {
  it('falls back to #0070e0 (white text 4.8:1) when the theme has no buttonBackground', () => {
    renderModal();
    const apply = screen.getByRole('button', { name: 'Apply' });
    expect(getComputedStyle(apply).backgroundColor).toBe('rgb(0, 112, 224)');
    expect(getComputedStyle(apply).color).toBe('rgb(255, 255, 255)');
  });

  it("takes the theme's buttonBackground", () => {
    render(
      <ThemeProvider theme={{ buttonBackground: '#123456' } as DefaultTheme}>
        <SpectrogramSettingsModal
          open
          onClose={vi.fn()}
          config={baseConfig}
          colorMap="magma"
          onApply={vi.fn()}
        />
      </ThemeProvider>
    );
    expect(getComputedStyle(screen.getByRole('button', { name: 'Apply' })).backgroundColor).toBe(
      'rgb(18, 52, 86)'
    );
  });
});

// #1108: the dialog's controls have the editors' focus ring, in the theme's text
// colour, 2 px off the control so it borders the dialog's background, not
// Apply's fill; a hover changes the fill, not the opacity, which would fade
// a focused button's ring under the pointer.
describe('SpectrogramSettingsModal focus ring', () => {
  const css = () =>
    Array.from(document.querySelectorAll('style'))
      .map((style) => style.textContent ?? '')
      .join('\n');
  const rules = (pseudo: string) =>
    Array.from(css().matchAll(/([^{}]+)\{([^{}]*)\}/g))
      .filter(([, selector]) => selector.includes(pseudo))
      .map(([, , body]) => body);

  it("draws the ring 2 px off every control, in the theme's text colour", () => {
    renderModal();
    const [ring, forced] = rules(':is(button');
    expect(ring).toBe('outline:3px solid #333;outline-offset:2px;');
    expect(forced).toBe('outline-color:Highlight;');
  });

  it('a hover changes the fill, not the opacity', () => {
    renderModal();
    const hover = rules(':hover');
    expect(hover.length).toBeGreaterThan(0);
    for (const body of hover) {
      expect(body).not.toMatch(/opacity/);
      expect(body).toMatch(/background:/);
    }
  });
});
