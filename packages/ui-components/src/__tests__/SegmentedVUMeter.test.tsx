import { describe, it, expect, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { defaultTheme } from '../wfpl-theme';
import { SegmentedVUMeter } from '../components/SegmentedVUMeter';

const renderWithTheme = (ui: React.ReactElement) =>
  render(<ThemeProvider theme={defaultTheme}>{ui}</ThemeProvider>);

describe('SegmentedVUMeter', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('warns in development about peakLevels of another length', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    renderWithTheme(<SegmentedVUMeter levels={[0.5, 0.3]} peakLevels={[0.5]} />);
    expect(String(warn.mock.calls[0]?.[0])).toContain('peakLevels length (1)');
  });

  // #818: the glow appended a hex alpha (`40`) to the stop's colour, invalid
  // CSS for a stop that is not hex. It mixes the colour at 25 % now.
  it('glows an active segment in its colour at 25 %, a colour that is not hex included', () => {
    const { container } = renderWithTheme(
      <SegmentedVUMeter
        levels={[1]}
        segmentCount={4}
        colorStops={[{ dB: Infinity, color: 'rgb(10, 20, 30)' }]}
      />
    );
    const styles = Array.from(container.querySelectorAll('[data-segment]')).map(
      (segment) => segment.getAttribute('style') ?? ''
    );
    expect(
      styles.some((style) => style.includes('color-mix(in srgb, rgb(10, 20, 30) 25%, transparent)'))
    ).toBe(true);
  });

  it('renders correct number of segments per channel', () => {
    const { container } = renderWithTheme(
      <SegmentedVUMeter levels={[0.5, 0.3]} segmentCount={12} />
    );
    const segments = container.querySelectorAll('[data-segment]');
    expect(segments.length).toBe(24); // 2 channels x 12 segments
  });

  it('renders channel labels', () => {
    renderWithTheme(<SegmentedVUMeter levels={[0.5, 0.3]} channelLabels={['L', 'R']} />);
    expect(screen.getByText('L')).toBeTruthy();
    expect(screen.getByText('R')).toBeTruthy();
  });

  it('defaults to L/R labels for 2 channels', () => {
    renderWithTheme(<SegmentedVUMeter levels={[0.5, 0.3]} />);
    expect(screen.getByText('L')).toBeTruthy();
    expect(screen.getByText('R')).toBeTruthy();
  });

  it('renders single channel', () => {
    const { container } = renderWithTheme(
      <SegmentedVUMeter levels={[0.5]} channelLabels={['M']} />
    );
    expect(screen.getByText('M')).toBeTruthy();
    const channels = container.querySelectorAll('[data-channel]');
    expect(channels.length).toBe(1);
  });

  it('renders dB scale labels by default', () => {
    renderWithTheme(<SegmentedVUMeter levels={[0.5, 0.3]} />);
    // Check that at least one numeric dB label is rendered
    expect(screen.getByText('5')).toBeTruthy();
  });

  it('hides dB scale labels with hideScale', () => {
    renderWithTheme(<SegmentedVUMeter levels={[0.5, 0.3]} hideScale />);
    // Should not have scale column
    expect(screen.queryByText('-20')).toBeNull();
  });

  it('renders peak indicators when peakLevels provided', () => {
    const { container } = renderWithTheme(
      <SegmentedVUMeter levels={[0.3]} peakLevels={[0.8]} channelLabels={['M']} />
    );
    const peaks = container.querySelectorAll('[data-peak]');
    expect(peaks.length).toBe(1);
  });

  it('applies orientation data attribute', () => {
    const { container } = renderWithTheme(
      <SegmentedVUMeter levels={[0.5]} orientation="horizontal" channelLabels={['M']} />
    );
    const meter = container.querySelector('[data-meter-orientation="horizontal"]');
    expect(meter).toBeTruthy();
  });
});
