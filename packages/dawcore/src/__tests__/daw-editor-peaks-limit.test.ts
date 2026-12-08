/**
 * `<daw-clip peaks-src>` fetches go through core's `fetchPeaksFile`, which
 * fetches at most two peaks files at once on the page (#1151): on an HTTP/1.1
 * host, peaks files that hang cannot take every connection from the audio.
 * The limit itself is tested in core; this checks the editor reaches it, and
 * that a swap ends the waiting fetches without a warning.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { makeFakeAdapter, mountEditor, stubPeakPipeline, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('<daw-editor> peaks-src fetches (#1151)', () => {
  it('fetches at most two peaks files at once, without holding back the audio', async () => {
    const requested: string[] = [];
    let activePeaks = 0;
    let maxActivePeaks = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const s = String(url);
        requested.push(s);
        if (!s.endsWith('.dat')) {
          return Promise.resolve(new Response(new ArrayBuffer(8), { status: 200 }));
        }
        // A peaks file that never arrives: it ends only when its signal aborts.
        activePeaks++;
        maxActivePeaks = Math.max(maxActivePeaks, activePeaks);
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            activePeaks--;
            reject(init.signal!.reason);
          });
        });
      })
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const html = Array.from(
      { length: 6 },
      (_, i) =>
        `<daw-track name="T${i + 1}"><daw-clip src="/audio-${i + 1}.wav" ` +
        `peaks-src="/peaks-${i + 1}.dat" duration="2"></daw-clip></daw-track>`
    ).join('');

    const editor = await mountEditor({
      adapter: makeFakeAdapter().adapter,
      html,
      before: (e) => stubPeakPipeline(e),
    });
    await tick(6);

    expect(requested.filter((u) => u.endsWith('.wav'))).toHaveLength(6);
    expect(requested.filter((u) => u.endsWith('.dat'))).toHaveLength(2);
    expect(maxActivePeaks).toBe(2);

    // A swap aborts the two running fetches and the four waiting ones.
    editor.arrangement = createArrangement({ tracks: [] });
    await tick(3);
    expect(activePeaks).toBe(0);
    expect(requested.filter((u) => u.endsWith('.dat'))).toHaveLength(2);
    expect(warn.mock.calls.some(([m]) => /peaks/i.test(String(m)))).toBe(false);
  });
});
