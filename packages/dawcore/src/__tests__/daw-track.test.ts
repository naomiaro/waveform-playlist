import { describe, it, expect, beforeAll, vi } from 'vitest';

beforeAll(async () => {
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-track');
});

describe('DawTrackElement', () => {
  it('is registered as a custom element', () => {
    expect(customElements.get('daw-track')).toBeDefined();
  });

  it('has a stable trackId', () => {
    const el = document.createElement('daw-track') as any;
    expect(typeof el.trackId).toBe('string');
    expect(el.trackId).toBe(el.trackId);
  });

  it('reflects track attributes', () => {
    const el = document.createElement('daw-track') as any;
    el.setAttribute('name', 'Vocals');
    el.setAttribute('volume', '0.8');
    el.setAttribute('pan', '-0.5');
    expect(el.name).toBe('Vocals');
    expect(el.volume).toBe(0.8);
    expect(el.pan).toBe(-0.5);
  });

  it('reflects boolean attributes', () => {
    const el = document.createElement('daw-track') as any;
    expect(el.muted).toBe(false);
    expect(el.soloed).toBe(false);
    el.setAttribute('muted', '');
    expect(el.muted).toBe(true);
  });

  it('can query child daw-audio-clip elements', () => {
    const track = document.createElement('daw-track') as any;
    const clip1 = document.createElement('daw-audio-clip');
    clip1.setAttribute('src', '/audio/a.mp3');
    const clip2 = document.createElement('daw-audio-clip');
    clip2.setAttribute('src', '/audio/b.mp3');
    track.appendChild(clip1);
    track.appendChild(clip2);
    expect(track.querySelectorAll('daw-audio-clip').length).toBe(2);
  });

  it('dispatches daw-track-update on attribute change (not on initial render)', async () => {
    const track = document.createElement('daw-track') as any;
    document.body.appendChild(track);

    // Wait for initial render to complete (skipped by _hasRendered guard)
    await track.updateComplete;

    const events: CustomEvent[] = [];
    track.addEventListener('daw-track-update', (e: CustomEvent) => events.push(e));

    // Now change a property — this should fire the event
    track.volume = 0.5;
    await track.updateComplete;

    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events[0].detail.trackId).toBe(track.trackId);

    document.body.removeChild(track);
  });

  it('daw-track-update names the changed properties (#843)', async () => {
    const track = document.createElement('daw-track') as any;
    document.body.appendChild(track);
    await track.updateComplete;

    const details: any[] = [];
    track.addEventListener('daw-track-update', (e: CustomEvent) => details.push(e.detail));

    // One update, two track properties.
    track.volume = 0.5;
    track.pan = -0.25;
    await track.updateComplete;
    // Then only the name.
    track.setAttribute('name', 'Vocals');
    await track.updateComplete;

    expect(details).toEqual([
      { trackId: track.trackId, changed: ['volume', 'pan'] },
      { trackId: track.trackId, changed: ['name'] },
    ]);
    document.body.removeChild(track);
  });

  it('defaults renderMode to "waveform"', () => {
    const el = document.createElement('daw-track') as any;
    expect(el.renderMode).toBe('waveform');
  });

  it('reflects render-mode attribute', () => {
    const el = document.createElement('daw-track') as any;
    el.setAttribute('render-mode', 'spectrogram');
    expect(el.renderMode).toBe('spectrogram');
  });

  it('removing the render-mode attribute goes back to waveform without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('daw-track') as any;
    el.setAttribute('render-mode', 'spectrogram');
    el.removeAttribute('render-mode');
    expect(el.renderMode).toBe('waveform');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('render-mode="piano-roll" is not a render mode any more: waveform, with a hint about kind', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('daw-track') as any;
    el.setAttribute('render-mode', 'piano-roll');
    expect(el.renderMode).toBe('waveform');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('set kind="midi"'));
    warn.mockRestore();
  });

  it('dispatches daw-track-update when renderMode changes after first render', async () => {
    const el = document.createElement('daw-track') as any;
    document.body.appendChild(el);
    await el.updateComplete;

    let detail: any = null;
    el.addEventListener('daw-track-update', (e: any) => {
      detail = e.detail;
    });

    el.renderMode = 'spectrogram';
    await el.updateComplete;

    expect(detail).toEqual({ trackId: el.trackId, changed: ['renderMode'] });
    document.body.removeChild(el);
  });

  it('accepts render-mode="spectrogram" attribute', () => {
    const el = document.createElement('daw-track') as any;
    el.setAttribute('render-mode', 'spectrogram');
    document.body.appendChild(el);
    expect(el.renderMode).toBe('spectrogram');
    el.remove();
  });

  it('exposes spectrogramConfig JS property defaulting to null', () => {
    const el = document.createElement('daw-track') as any;
    expect(el.spectrogramConfig).toBeNull();
  });

  it('accepts and stores a spectrogramConfig object', () => {
    const el = document.createElement('daw-track') as any;
    el.spectrogramConfig = { fftSize: 1024, frequencyScale: 'mel' };
    expect(el.spectrogramConfig.fftSize).toBe(1024);
  });
});
