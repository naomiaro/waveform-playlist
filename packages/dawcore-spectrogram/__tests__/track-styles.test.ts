import { expect, it } from 'vitest';
import { TrackStyles } from '../src/orchestrator/track-styles';

it('a track without settings of its own has the shared style, and nothing is kept of it', () => {
  const styles = new TrackStyles({ fftSize: 1024 }, 'viridis');
  const shared = styles.of('a');
  expect(styles.of('b')).toBe(shared);
  styles.setOwn('a', { colorMap: 'magma' });
  expect(styles.of('a')).not.toBe(shared);
  styles.setOwn('a', null);
  expect(styles.of('a')).toBe(shared);
  expect((styles as unknown as { own: Map<string, unknown> }).own.size).toBe(0);
});

it('each setter says whether a track looks different now', () => {
  const styles = new TrackStyles({ fftSize: 1024 }, 'viridis');
  expect(styles.setConfig({ fftSize: 1024 })).toBe(false);
  expect(styles.setConfig({ fftSize: 512 })).toBe(true);
  expect(styles.setColorMap('viridis')).toBe(false);
  expect(styles.setColorMap('magma')).toBe(true);
  expect(styles.setOwn('a', { colorMap: 'magma' })).toBe(false);
  expect(styles.setOwn('a', { colorMap: 'igray' })).toBe(true);
  expect(styles.setOwn('a', { colorMap: 'igray' })).toBe(false);
  expect(styles.setColorMap('grayscale')).toBe(true);
  expect(styles.of('a').colorMap).toBe('igray');
  expect(styles.setConfig({ fftSize: 256 })).toBe(true);
  expect(styles.of('a').config.fftSize).toBe(256);
});
