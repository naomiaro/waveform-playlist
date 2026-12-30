/**
 * `<daw-audio-clip peaks-src>` fetches go through core's `fetchPeaksFile`, which
 * fetches at most two peaks files at once on the page (#1151): on an HTTP/1.1
 * host, peaks files that hang cannot take every connection from the audio.
 * The limit itself is tested in core; this checks the editor reaches it, and
 * that a swap ends the waiting fetches without a warning.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { isLoadingClip } from '@waveform-playlist/core';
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
        `<daw-track name="T${i + 1}"><daw-audio-clip src="/audio-${i + 1}.wav" ` +
        `peaks-src="/peaks-${i + 1}.dat" duration="2"></daw-audio-clip></daw-track>`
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
        `<daw-track name="${prefix}${i}"><daw-audio-clip src="/${prefix}-${i}.wav" ` +
        `peaks-src="/${prefix}-${i}.dat" duration="2"></daw-audio-clip></daw-track>`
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

  /** An adapter whose decodes stay pending (`hold`), so the clips stay loading. */
  function adapterFor(hold: boolean) {
    const fake = makeFakeAdapter();
    const decoding = hold ? fake.holdDecode('') : null;
    return { adapter: fake.adapter, end: () => decoding?.resolve() };
  }
  const PEAKS_JSON = JSON.stringify({
    version: 2,
    channels: 1,
    sample_rate: 48000,
    samples_per_pixel: 256,
    bits: 8,
    length: 2,
    data: [-1, 1, -1, 1],
  });
  /**
   * Peaks files answer a JSON body, except those named in `hang`, whose first
   * request hangs until its signal aborts; audio answers 8 bytes.
   */
  function stubPeaks(hang: string[] = []) {
    const requested: Array<{ url: string; signal: AbortSignal }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const s = String(url);
        const signal = init?.signal as AbortSignal;
        if (s.endsWith('.wav')) {
          return Promise.resolve(new Response(new ArrayBuffer(8), { status: 200 }));
        }
        const first = !requested.some((r) => r.url === s);
        requested.push({ url: s, signal });
        if (!(first && hang.includes(s))) {
          return Promise.resolve(new Response(PEAKS_JSON, { status: 200 }));
        }
        return new Promise<Response>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        });
      })
    );
    return requested;
  }
  /** The previews the editor's `PeaksFiles` holds, by clip id. */
  const previewsOf = (editor: HTMLElement) =>
    (editor as unknown as { _peaksFiles: { _previews: ReadonlyMap<string, unknown> } })._peaksFiles
      ._previews;
  const track = (name: string, peaksSrc?: string) =>
    `<daw-track name="${name}"><daw-audio-clip src="/${name}.wav"` +
    (peaksSrc ? ` peaks-src="${peaksSrc}"` : '') +
    ` duration="2"></daw-audio-clip></daw-track>`;
  const peaksWarned = (warn: { mock: { calls: unknown[][] } }) =>
    warn.mock.calls.some(([m]) => /peaks/i.test(String(m)));
  /** Remove the editor, append it again, and set a new adapter, as a page does. */
  async function reattach(editor: HTMLElement & { adapter: unknown }, adapter: unknown) {
    editor.remove();
    await tick(3);
    document.body.appendChild(editor);
    await tick(3);
    editor.adapter = adapter;
    await tick(6);
  }

  it('a reattached editor fetches and draws a missing preview once a new adapter is set', async () => {
    const first = adapterFor(true);
    const second = adapterFor(true);
    const requested = stubPeaks(['/r.json']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({
      adapter: first.adapter,
      html: track('r', '/r.json'),
      before: (e) => stubPeakPipeline(e),
    });
    await tick(6);
    expect(requested.map((r) => r.url)).toEqual(['/r.json']);
    editor.remove();
    await tick(3);
    expect(requested[0].signal.aborted).toBe(true);
    document.body.appendChild(editor);
    await tick(6);
    // No adapter yet: the disconnect disposed the engine and let go of it.
    expect(requested).toHaveLength(1);
    editor.adapter = second.adapter as never;
    await tick(6);
    expect(requested.map((r) => r.url)).toEqual(['/r.json', '/r.json']);
    expect(previewsOf(editor).size).toBe(1);
    expect(peaksWarned(warn)).toBe(false);
    first.end();
    second.end();
  });

  it('an adapter set while detached: the editor fetches the missing preview when it is appended', async () => {
    const first = adapterFor(true);
    const second = adapterFor(true);
    const requested = stubPeaks(['/w.json']);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({
      adapter: first.adapter,
      html: track('w', '/w.json'),
      before: (e) => stubPeakPipeline(e),
    });
    await tick(6);
    editor.remove();
    await tick(3);
    (editor as unknown as { adapter: unknown }).adapter = second.adapter;
    await tick(3);
    expect(requested).toHaveLength(1);
    document.body.appendChild(editor);
    await tick(6);
    expect(requested).toHaveLength(2);
    expect(previewsOf(editor).size).toBe(1);
    first.end();
    second.end();
  });

  it('a reattached editor does not fetch again a preview it has drawn', async () => {
    const first = adapterFor(true);
    const second = adapterFor(true);
    const requested = stubPeaks();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({
      adapter: first.adapter,
      html: track('d', '/d.json'),
      before: (e) => stubPeakPipeline(e),
    });
    await tick(6);
    expect(previewsOf(editor).size).toBe(1);
    await reattach(editor as never, second.adapter);
    expect(requested).toHaveLength(1);
    first.end();
    second.end();
  });

  it('a reattached editor fetches no peaks for a clip that has loaded', async () => {
    const first = adapterFor(false);
    const second = adapterFor(false);
    const requested = stubPeaks();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({
      adapter: first.adapter,
      html: track('l', '/l.json'),
      before: (e) => stubPeakPipeline(e),
    });
    await tick(10);
    const arrangement = (
      editor as unknown as { _arrangement: { getTracks(): Array<{ clips: unknown[] }> } }
    )._arrangement;
    expect(arrangement.getTracks()[0].clips.some((c) => !isLoadingClip(c as never))).toBe(true);
    // The real peaks drop the preview: the clip has none now.
    (
      editor as unknown as { _peaksFiles: { dropPreviews(ids: Iterable<string>): void } }
    )._peaksFiles.dropPreviews([...previewsOf(editor).keys()]);
    await reattach(editor as never, second.adapter);
    expect(requested).toHaveLength(1);
  });

  it('a reattached editor fetches nothing for a clip still loading that has no peaks-src', async () => {
    const first = adapterFor(true);
    const second = adapterFor(true);
    const requested = stubPeaks();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({
      adapter: first.adapter,
      html: track('n'),
      before: (e) => stubPeakPipeline(e),
    });
    await tick(6);
    await reattach(editor as never, second.adapter);
    expect(requested).toHaveLength(0);
    expect(peaksWarned(warn)).toBe(false);
    first.end();
    second.end();
  });

  it('a move in one step keeps the new fetch in the cache, so a file is fetched once', async () => {
    const first = adapterFor(true);
    const second = adapterFor(true);
    const requested = stubPeaks(['/s.json']);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({
      adapter: first.adapter,
      html: track('s1', '/s.json') + track('s2', '/s.json'),
      before: (e) => stubPeakPipeline(e),
    });
    await tick(6);
    const other = document.createElement('div');
    document.body.appendChild(other);
    // Disconnect and connect in one task, and the new adapter in the same task:
    // the aborted fetch rejects after the new one is in the cache.
    other.appendChild(editor);
    (editor as unknown as { adapter: unknown }).adapter = second.adapter;
    await tick(6);
    const cache = (editor as unknown as { _peaksCache: Map<string, unknown> })._peaksCache;
    expect(requested.map((r) => r.url)).toEqual(['/s.json', '/s.json']);
    expect(cache.has('/s.json')).toBe(true);
    first.end();
    second.end();
  });

  it('an adapter set over a built engine does not fetch a failed peaks file again', async () => {
    const first = adapterFor(true);
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requested.push(String(url));
        return String(url).endsWith('.json')
          ? new Response('missing', { status: 404 })
          : new Response(new ArrayBuffer(8), { status: 200 });
      })
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({
      adapter: first.adapter,
      html: track('f', '/f.json'),
      before: (e) => stubPeakPipeline(e),
    });
    await tick(6);
    const peaksRequests = () => requested.filter((u) => u.endsWith('.json'));
    expect(peaksRequests()).toHaveLength(1);
    expect(peaksWarned(warn)).toBe(true);
    (editor as unknown as { adapter: unknown }).adapter = first.adapter;
    await tick(6);
    expect(peaksRequests()).toHaveLength(1);
    first.end();
  });
});
