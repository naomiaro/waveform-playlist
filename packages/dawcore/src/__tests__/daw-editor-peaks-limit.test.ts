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

  /** `.dat` requests hang until their signal aborts; everything else answers 8 bytes. */
  function holdPeaks() {
    const peaks: Array<{ url: string; signal: AbortSignal }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const s = String(url);
        if (!s.endsWith('.dat')) {
          return Promise.resolve(new Response(new ArrayBuffer(8), { status: 200 }));
        }
        const signal = init!.signal as AbortSignal;
        peaks.push({ url: s, signal });
        return new Promise<Response>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        });
      })
    );
    return peaks;
  }
  const clips = (prefix: string, n: number) =>
    Array.from(
      { length: n },
      (_, i) =>
        `<daw-track name="${prefix}${i}"><daw-clip src="/${prefix}-${i}.wav" ` +
        `peaks-src="/${prefix}-${i}.dat" duration="2"></daw-clip></daw-track>`
    ).join('');

  it('a removed editor ends its peaks fetches, so a later editor fetches its own', async () => {
    const peaks = holdPeaks();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = await mountEditor({ html: clips('a', 4), before: (e) => stubPeakPipeline(e) });
    await tick(6);
    expect(peaks.map((p) => p.url)).toEqual(['/a-0.dat', '/a-1.dat']);
    first.remove();
    await tick(3);
    expect(peaks.every((p) => p.signal.aborted)).toBe(true);

    const second = await mountEditor({ html: clips('b', 1), before: (e) => stubPeakPipeline(e) });
    await tick(6);
    // The first editor's waiting files were never fetched.
    expect(peaks.map((p) => p.url)).toEqual(['/a-0.dat', '/a-1.dat', '/b-0.dat']);
    second.arrangement = createArrangement({ tracks: [] });
    await tick(3);
  });

  it('a reattached editor fetches the preview again for a clip still loading, once', async () => {
    const fake = makeFakeAdapter();
    const decoding = fake.holdDecode(''); // the audio stays loading
    const peaks = holdPeaks();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({
      adapter: fake.adapter,
      html: clips('c', 1),
      before: (e) => stubPeakPipeline(e),
    });
    await tick(6);
    expect(peaks.map((p) => p.url)).toEqual(['/c-0.dat']);
    editor.remove();
    await tick(3);
    expect(peaks[0].signal.aborted).toBe(true);
    document.body.appendChild(editor);
    await tick(6);
    expect(peaks.map((p) => p.url)).toEqual(['/c-0.dat', '/c-0.dat']);
    expect(peaks[1].signal.aborted).toBe(false);
    editor.arrangement = createArrangement({ tracks: [] });
    await tick(3);
    decoding.resolve();
  });

  it('a reattached editor does not fetch again a preview it has drawn', async () => {
    const fake = makeFakeAdapter();
    const decoding = fake.holdDecode(''); // the audio stays loading
    const peaksJson = {
      version: 2,
      channels: 1,
      sample_rate: 48000,
      samples_per_pixel: 256,
      bits: 8,
      length: 2,
      data: [-1, 1, -1, 1],
    };
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requested.push(String(url));
        const body = String(url).endsWith('.json') ? JSON.stringify(peaksJson) : new ArrayBuffer(8);
        return new Response(body, { status: 200 });
      })
    );
    const editor = await mountEditor({
      adapter: fake.adapter,
      html:
        '<daw-track name="D"><daw-clip src="/d.wav" peaks-src="/d.json" duration="2">' +
        '</daw-clip></daw-track>',
      before: (e) => stubPeakPipeline(e),
    });
    await tick(6);
    const drawn = (editor as unknown as { _previewPeaks: Map<string, unknown> })._previewPeaks;
    expect(drawn.size).toBe(1);
    editor.remove();
    await tick(3);
    document.body.appendChild(editor);
    await tick(6);
    expect(requested.filter((u) => u.endsWith('.json'))).toHaveLength(1);
    decoding.resolve();
  });
});
