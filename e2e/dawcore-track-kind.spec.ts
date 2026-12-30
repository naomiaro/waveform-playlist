/**
 * dawcore track kinds (#756): a <daw-track> holds audio clips or MIDI clips,
 * declared with kind="audio|midi".
 *
 * Runs against the dawcore-native Vite example (started by
 * `playwright.config.ts`, port 5273 by default; see dawcore-spectrogram.spec.ts).
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

const NOTES = [
  { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 },
  { midi: 64, name: 'E4', startBeat: 1, durationBeats: 1, velocity: 0.7 },
];

test.describe('dawcore track kinds', { tag: ['@webcomponents', '@midi'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/programmatic.html`);
    await page.waitForSelector('daw-editor');
    await page.waitForFunction(() => {
      const editor = document.getElementById('editor') as unknown as { adapter?: unknown } | null;
      return Boolean(editor?.adapter);
    });
  });

  test('addTrack({ midi }) makes a kind="midi" track drawn as a piano roll', async ({ page }) => {
    const result = await page.evaluate(async (notes) => {
      const editor = document.getElementById('editor') as any;
      // addTrack resolves with the track id once it has entered (#848).
      const trackId = await editor.addTrack({ name: 'Keys', midi: { notes } });
      await editor.updateComplete;
      // No element (#848 PR 3): the track is in the arrangement only.
      const elements = [...editor.querySelectorAll('daw-track')].filter(
        (el: any) => el.trackId === trackId
      ).length;
      const entry = editor.tracks.find((t: any) => t.trackId === trackId);
      return {
        elements,
        kind: entry.kind,
        renderMode: entry.renderMode,
        engineKind: editor.engine.getState().tracks.find((t: any) => t.id === trackId).kind,
      };
    }, NOTES);

    expect(result).toEqual({
      elements: 0,
      kind: 'midi',
      renderMode: 'waveform',
      engineKind: 'midi',
    });
    await expect(page.locator('daw-piano-roll')).toHaveCount(1);
  });

  test('render-mode="piano-roll" without kind="midi" refuses the MIDI clip', async ({ page }) => {
    const result = await page.evaluate(async (notes) => {
      const editor = document.getElementById('editor') as any;
      const clipErrors: string[] = [];
      editor.addEventListener('daw-clip-error', (e: CustomEvent) =>
        clipErrors.push(String(e.detail.error?.message ?? e.detail.error))
      );
      const trackErrors: string[] = [];
      editor.addEventListener('daw-track-error', (e: CustomEvent) =>
        trackErrors.push(e.detail.trackId)
      );
      // The track enters with no clip and stays, like a broken <img> (#848).
      const trackId = await editor.addTrack({
        name: 'Lead',
        renderMode: 'piano-roll',
        clips: [{ midiNotes: notes }],
      });
      return {
        trackErrors: trackErrors.filter((id) => id === trackId).length,
        clipErrors,
        engineClips: (editor.engine?.getState().tracks ?? []).reduce(
          (n: number, t: any) => n + t.clips.length,
          0
        ),
      };
    }, NOTES);

    expect(result.trackErrors).toBe(1);
    expect(result.clipErrors).toHaveLength(1);
    expect(result.clipErrors[0]).toContain('midiNotes is a field of a MIDI clip');
    expect(result.engineClips).toBe(0);
    await expect(page.locator('daw-piano-roll')).toHaveCount(0);
  });

  test('an audio clip is refused on a MIDI track without being fetched', async ({ page }) => {
    const audioRequests: string[] = [];
    page.on('request', (request) => {
      if (/refused-take\.opus/.test(request.url())) audioRequests.push(request.url());
    });

    const result = await page.evaluate(async (notes) => {
      const editor = document.getElementById('editor') as any;
      const trackId = await editor.addTrack({ name: 'Keys', midi: { notes } });
      let message = 'resolved';
      try {
        await editor.addClip(trackId, { src: '/media/audio/refused-take.opus', gain: 0.5 });
      } catch (err) {
        message = String((err as Error)?.message ?? err);
      }
      const engineTrack = editor.engine.getState().tracks.find((t: any) => t.id === trackId);
      return { message, clipCount: engineTrack.clips.length };
    }, NOTES);

    expect(result.message).toContain('gain is a field of an audio clip');
    expect(result.clipCount).toBe(1);
    expect(audioRequests).toEqual([]);
  });
});
