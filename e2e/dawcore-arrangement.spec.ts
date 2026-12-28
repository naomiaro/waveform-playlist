/**
 * #848 PR 3 in Chromium: element properties read the arrangement live,
 * `:state(detached)` (happy-dom has no ElementInternals, so only here),
 * a handed-in `editor.arrangement`, and an outside change cancelling a drag
 * in both editors.
 *
 * The dawcore tests run against the dawcore-native Vite example (see
 * dawcore-spectrogram.spec.ts); the React test against /examples/multi-clip.
 */
import { test, expect, type Page } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const MIDI = { tag: '@midi' };
const WEBCOMPONENTS = { tag: '@webcomponents' };

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const TRACK_COUNT = 7;
const SPP = 1024; // samples-per-pixel of multiclip.html
const TRACK = 'HiHat'; // one clip, room to its right

/** A clip as the arrangement holds it: its times are seconds. */
interface Clip {
  id: string;
  start?: number;
  duration?: number;
}
interface Arrangement {
  getTracks(): ReadonlyArray<{ id: string; name?: string; clips: readonly Clip[] }>;
  undo(): void;
  setTrackVolume(id: string, v: number): void;
  sources: { getSnapshot(): { isLoading: boolean } };
}
interface Editor extends HTMLElement {
  arrangement: Arrangement | null;
  effectiveSampleRate: number;
  tracks: Array<{ name: string }>;
  engine: { getState(): { isPlaying: boolean } } | null;
}

/** An editor whose position is read. */
interface PlacedEditor {
  currentTime: number;
  seekTo(time: number): void;
  engine: { getCurrentTime(): number } | null;
}

/** The named track's first clip, as the arrangement holds it. */
const arrangementClip = (page: Page, name = TRACK) =>
  page.evaluate((trackName) => {
    const editor = document.querySelector('daw-editor') as unknown as Editor;
    const clip = editor.arrangement!.getTracks().find((t) => t.name === trackName)?.clips[0];
    if (!clip) return null;
    // In samples of the editor's view, the unit its pixels are counted in.
    return { ...clip, startSample: Math.round((clip.start ?? 0) * editor.effectiveSampleRate) };
  }, name);

const startPx = async (page: Page) => Math.round((await arrangementClip(page))!.startSample / SPP);

async function pressAt(page: Page, selector: string) {
  const el = page.locator(selector).first();
  await expect(el).toBeVisible();
  await el.scrollIntoViewIfNeeded();
  let box: { x: number; y: number; width: number; height: number } | null = null;
  await expect(async () => {
    box = await el.boundingBox();
    expect(box).toBeTruthy();
  }).toPass({ timeout: 5000 });
  const x = box!.x + Math.min(40, box!.width / 2);
  const y = box!.y + box!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  return { x, y };
}

async function pressHeader(page: Page) {
  const id = (await arrangementClip(page))!.id;
  return pressAt(page, `daw-editor .clip-header[data-clip-id="${id}"]`);
}

test.describe('dawcore: the arrangement and the elements (#848 PR 3)', WEBCOMPONENTS, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/multiclip.html`);
    await page.waitForFunction(
      (count) => {
        const editor = document.querySelector('daw-editor') as unknown as Editor | null;
        return (
          !!editor?.engine &&
          (editor.arrangement?.getTracks().length ?? 0) === count &&
          (editor.shadowRoot?.querySelectorAll('daw-track-controls').length ?? 0) === count &&
          !editor.arrangement!.sources.getSnapshot().isLoading
        );
      },
      TRACK_COUNT,
      { timeout: 30000 }
    );
  });

  test('after a clip drag, clipEl.start is where the clip is; the start attribute is unchanged', async ({
    page,
  }) => {
    const before = await page.evaluate(
      (name) =>
        document.querySelector(`daw-track[name="${name}"] daw-audio-clip`)!.getAttribute('start'),
      TRACK
    );
    const start = await startPx(page);
    const p = await pressHeader(page);
    await page.mouse.move(p.x + 40, p.y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => startPx(page)).toBe(start + 40);
    const after = await page.evaluate((name) => {
      const clip = document.querySelector(
        `daw-track[name="${name}"] daw-audio-clip`
      ) as HTMLElement & {
        start: number;
      };
      return { start: clip.start, attribute: clip.getAttribute('start') };
    }, TRACK);
    expect(after.attribute).toBe(before);
    expect(Math.round((after.start * 48000) / SPP)).toBeCloseTo(start + 40, -1);
  });

  test('a <daw-track> the page appends after an edit is no undo step: Undo leaves it live (#994)', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      editor.arrangement!.setTrackVolume(editor.arrangement!.getTracks()[0].id, 0.5);
      const late = document.createElement('daw-track');
      late.setAttribute('name', 'Late');
      late.setAttribute('kind', 'midi');
      editor.appendChild(late);
    });
    await page.waitForFunction(
      (count) =>
        (document.querySelector('daw-editor') as unknown as Editor).arrangement!.getTracks()
          .length === count,
      TRACK_COUNT + 1
    );
    const state = () =>
      page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as Editor;
        const arrangement = editor.arrangement!;
        return {
          tracks: arrangement.getTracks().length,
          volume: (arrangement as unknown as { getMixer(): Map<string, { volume: number }> })
            .getMixer()
            .get(arrangement.getTracks()[0].id)!.volume,
          detached: document.querySelector('daw-track[name="Late"]')!.matches(':state(detached)'),
        };
      });
    // The one Undo takes back the volume; the appended track stays.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(state).toEqual({ tracks: TRACK_COUNT + 1, volume: 1, detached: false });
  });

  test('a removal made through the arrangement detaches the element (:state(detached)); Undo makes it live', async ({
    page,
  }) => {
    await page.evaluate(() => {
      const late = document.createElement('daw-track');
      late.setAttribute('name', 'Late');
      late.setAttribute('kind', 'midi');
      document.querySelector('daw-editor')!.appendChild(late);
    });
    await page.waitForFunction(
      (count) =>
        (document.querySelector('daw-editor') as unknown as Editor).arrangement!.getTracks()
          .length === count,
      TRACK_COUNT + 1
    );
    const detached = () =>
      page.evaluate(() =>
        document.querySelector('daw-track[name="Late"]')!.matches(':state(detached)')
      );
    expect(await detached()).toBe(false);
    // #994: no Undo detaches a page track any more (its arrival is no step);
    // an app's removal through the arrangement does, and is one step.
    await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      const arrangement = editor.arrangement as unknown as { removeTrack(id: string): void };
      const late = editor.arrangement!.getTracks().find((t) => t.name === 'Late')!;
      arrangement.removeTrack(late.id);
    });
    await expect.poll(detached).toBe(true);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(detached).toBe(false);
  });

  test('one loadFiles() call is one undo step for all its files (#994)', async ({ page }) => {
    const loaded = await page.evaluate(async () => {
      const editor = document.querySelector('daw-editor') as unknown as Editor & {
        loadFiles(files: File[]): Promise<{ loaded: string[] }>;
      };
      const src = '/media/audio/AlbertKader_Whiptails/03_Kick.opus';
      const bytes = await (await fetch(src)).arrayBuffer();
      const files = ['One.opus', 'Two.opus'].map(
        (name) => new File([bytes], name, { type: 'audio/ogg' })
      );
      return (await editor.loadFiles(files)).loaded.length;
    });
    expect(loaded).toBe(2);
    const names = () =>
      page.evaluate(() =>
        (document.querySelector('daw-editor') as unknown as Editor)
          .arrangement!.getTracks()
          .map((t) => t.name)
      );
    expect(await names()).toEqual(expect.arrayContaining(['One', 'Two']));
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(async () => (await names()).filter((n) => n === 'One' || n === 'Two'))
      .toEqual([]);
    expect((await names()).length).toBe(TRACK_COUNT);
  });

  test('a handed-in arrangement plays alone; null brings the page tracks back', async ({
    page,
  }) => {
    const enginePath = `${process.cwd()}/packages/engine/src/index.ts`;
    await page.evaluate(async (path) => {
      const { createArrangement } = await import(/* @vite-ignore */ `/@fs${path}`);
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      const src = (editor.arrangement!.getTracks()[0].clips[0] as { src?: string }).src;
      editor.arrangement = createArrangement({
        tracks: [
          {
            id: 'handed',
            name: 'Handed',
            kind: 'audio',
            volume: 1,
            pan: 0,
            muted: false,
            soloed: false,
            clips: [{ id: 'handed-clip', src, start: 0, duration: 4 }],
          },
        ],
      });
    }, enginePath);
    await expect
      .poll(() =>
        page.evaluate(() =>
          (document.querySelector('daw-editor') as unknown as Editor).tracks.map((t) => t.name)
        )
      )
      .toEqual(['Handed']);
    expect(
      await page.evaluate(() => document.querySelector('daw-track')!.matches(':state(detached)'))
    ).toBe(true);
    // The inner button: it is aria-disabled until the handed-in arrangement's
    // first ready, and Playwright waits for it (a click on the host does not).
    await page.locator('daw-play-pause-button button').first().click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (document.querySelector('daw-editor') as unknown as Editor).engine?.getState().isPlaying
        )
      )
      .toBe(true);
    await page.evaluate(() => {
      (document.querySelector('daw-editor') as unknown as Editor).arrangement = null;
    });
    await expect
      .poll(() =>
        page.evaluate(
          () => (document.querySelector('daw-editor') as unknown as Editor).tracks.length
        )
      )
      .toBe(TRACK_COUNT);
    expect(
      await page.evaluate(() => document.querySelector('daw-track')!.matches(':state(detached)'))
    ).toBe(false);
  });

  test('the engine is where the cursor is after another arrangement is handed in (#1296)', async ({
    page,
  }) => {
    const enginePath = `${process.cwd()}/packages/engine/src/index.ts`;
    const read = () =>
      page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as PlacedEditor;
        return { shown: editor.currentTime, engine: editor.engine?.getCurrentTime() };
      });
    await page.evaluate(() =>
      (document.querySelector('daw-editor') as unknown as PlacedEditor).seekTo(3)
    );
    expect(await read()).toEqual({ shown: 3, engine: 3 });
    await page.evaluate(async (path) => {
      const { createArrangement } = await import(/* @vite-ignore */ `/@fs${path}`);
      (document.querySelector('daw-editor') as unknown as Editor).arrangement = createArrangement();
    }, enginePath);
    await expect.poll(read).toEqual({ shown: 0, engine: 0 });
  });

  test('arrangement.undo() during a clip drag cancels it; the clip stays where the undo put it', async ({
    page,
  }) => {
    const start = await startPx(page);
    let p = await pressHeader(page);
    await page.mouse.move(p.x + 40, p.y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => startPx(page)).toBe(start + 40);

    p = await pressHeader(page);
    await page.mouse.move(p.x + 60, p.y, { steps: 8 });
    await page.evaluate(() =>
      (document.querySelector('daw-editor') as unknown as Editor).arrangement!.undo()
    );
    await expect.poll(() => startPx(page)).toBe(start);
    await page.mouse.move(p.x + 120, p.y, { steps: 8 });
    await page.mouse.up();
    expect(await startPx(page)).toBe(start);
  });

  test('moveBefore() of a <daw-audio-clip> into another track moves its clip; a <daw-track> out and back in is live again', async ({
    page,
  }) => {
    // Real Element.moveBefore() (Chromium): the elements' connectedMoveCallback
    // must reach the editor (an empty hook missed both cases). The second Claps
    // clip (16 to 20 s) starts where HiHat's (4 to 16 s) ends, so it fits
    // there (#859: clips on a track do not overlap).
    const where = await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as Editor & {
        _trackLinkState(id: string): string;
      };
      const claps = editor.querySelector('daw-track[name="Claps"]') as HTMLElement & {
        trackId: string;
      };
      const hihat = editor.querySelector('daw-track[name="HiHat"]') as HTMLElement & {
        trackId: string;
      };
      const clip = claps.querySelectorAll('daw-audio-clip')[1] as HTMLElement & { clipId: string };
      (hihat as unknown as { moveBefore(n: Node, c: Node | null): void }).moveBefore(clip, null);
      const shakers = editor.querySelector('daw-track[name="Shakers"]') as HTMLElement & {
        trackId: string;
      };
      const outside = document.createElement('div');
      document.body.appendChild(outside);
      (outside as unknown as { moveBefore(n: Node, c: Node | null): void }).moveBefore(
        shakers,
        null
      );
      return {
        claps: claps.trackId,
        hihat: hihat.trackId,
        clip: clip.clipId,
        shakers: shakers.trackId,
      };
    });
    const state = () =>
      page.evaluate((w) => {
        const editor = document.querySelector('daw-editor') as unknown as Editor & {
          _trackLinkState(id: string): string;
        };
        const tracks = editor.arrangement!.getTracks();
        const holds = (id: string) =>
          tracks.find((t) => t.id === id)?.clips.some((c) => c.id === w.clip);
        return {
          inClaps: holds(w.claps),
          inHiHat: holds(w.hihat),
          shakers: editor._trackLinkState(w.shakers),
        };
      }, where);
    await expect.poll(state).toEqual({ inClaps: false, inHiHat: true, shakers: 'pending' });
    await page.evaluate((w) => {
      const editor = document.querySelector('daw-editor') as unknown as HTMLElement & {
        moveBefore(n: Node, c: Node | null): void;
      };
      const shakers = [...document.querySelectorAll('daw-track')].find(
        (t) => (t as unknown as { trackId: string }).trackId === w.shakers
      )!;
      editor.moveBefore(shakers, null);
    }, where);
    await expect.poll(state).toEqual({ inClaps: false, inHiHat: true, shakers: 'live' });
  });

  test('a <daw-track> moved just before the editor is reparented, or while it is out of the page, is reordered (#992)', async ({
    page,
  }) => {
    // In a browser a reparent in one call runs disconnect and connect after
    // the insertion, before the observer's callback: happy-dom does not.
    const result = await page.evaluate(async () => {
      type Track = HTMLElement & { trackId: string };
      type Movable = HTMLElement & { moveBefore(n: Node, c: Node | null): void };
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      const els = () => [...editor.querySelectorAll('daw-track')] as Track[];
      const inStep = () => {
        const dom = els().map((el) => el.trackId);
        const held = editor.arrangement!.getTracks().map((t) => t.id);
        return dom.length === held.length && dom.every((id, i) => id === held[i]);
      };
      const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
      const moveLastFirst = () => editor.insertBefore(els()[els().length - 1], els()[0]);
      const parent = document.body.appendChild(document.createElement('div')) as Movable;
      const steps: Record<string, boolean> = { before: inStep() };

      moveLastFirst();
      parent.append(editor);
      steps.append = inStep();
      await nextTask();

      moveLastFirst();
      (document.body as unknown as Movable).moveBefore(editor, null);
      steps.moveBefore = inStep();
      await nextTask();

      editor.remove();
      moveLastFirst();
      await nextTask();
      steps.detached = inStep();
      parent.append(editor);
      await nextTask();
      steps.back = inStep();

      // One undo step each: three Undos give the order the page loaded with.
      const last = els().map((el) => el.trackId);
      for (let i = 0; i < 3; i++) editor.arrangement!.undo();
      const undone = editor.arrangement!.getTracks().map((t) => t.id);
      steps.undone = [...last.slice(3), ...last.slice(0, 3)].every((id, i) => id === undone[i]);
      return steps;
    });
    expect(result).toEqual({
      before: true,
      append: true,
      moveBefore: true,
      detached: true,
      back: true,
      undone: true,
    });
  });

  test('a clip moved into a new track, 2 s after a clip of the same loaded file with no duration: that one is cut to 2 s, both are drawn', async ({
    page,
  }) => {
    const placed = await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as Editor;
      const hihat = editor.querySelector('daw-track[name="HiHat"]') as HTMLElement;
      const clip = hihat.querySelector('daw-audio-clip') as HTMLElement & {
        clipId: string;
        start: number;
      };
      const errors: string[] = [];
      (window as unknown as { entryErrors: string[] }).entryErrors = errors;
      for (const type of ['daw-clip-error', 'daw-track-error']) {
        editor.addEventListener(type, () => errors.push(type));
      }
      const late = document.createElement('daw-track');
      late.setAttribute('name', 'Late');
      const earlier = document.createElement('daw-audio-clip') as HTMLElement & { clipId: string };
      earlier.setAttribute('src', clip.getAttribute('src')!);
      earlier.setAttribute('start', String(clip.start - 2));
      late.appendChild(earlier);
      const start = clip.start;
      editor.appendChild(late);
      late.appendChild(clip);
      return { start, moved: clip.clipId, earlier: earlier.clipId };
    });
    const clipsOf = (name: string) =>
      page.evaluate((trackName) => {
        const editor = document.querySelector('daw-editor') as unknown as Editor;
        const track = editor.arrangement!.getTracks().find((t) => t.name === trackName);
        return track?.clips.map((c) => ({ id: c.id, start: c.start })) ?? null;
      }, name);
    await expect
      .poll(() => clipsOf('Late'))
      .toEqual([
        { id: placed.earlier, start: placed.start - 2 },
        { id: placed.moved, start: placed.start },
      ]);
    expect(await clipsOf(TRACK)).toEqual([]);
    expect((await arrangementClip(page, 'Late'))!.duration).toBe(2);
    expect(
      await page.evaluate(() => (window as unknown as { entryErrors: string[] }).entryErrors)
    ).toEqual([]);
    for (const id of [placed.earlier, placed.moved]) {
      await expect(page.locator(`daw-editor .clip-header[data-clip-id="${id}"]`)).toBeVisible();
    }
  });

  test('moveBefore() of a <daw-audio-clip> into a track where it would overlap is refused (#859)', async ({
    page,
  }) => {
    const result = await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as Editor & {
        canUndo: boolean;
      };
      const kick = editor.querySelector('daw-track[name="Kick"]') as HTMLElement & {
        trackId: string;
      };
      const hihat = editor.querySelector('daw-track[name="HiHat"]') as HTMLElement & {
        trackId: string;
      };
      // Kick's first clip (0 to 8 s) would overlap HiHat's (4 to 16 s).
      const clip = kick.querySelector('daw-audio-clip') as HTMLElement & { clipId: string };
      const errors: string[] = [];
      (window as unknown as { clipErrors: string[] }).clipErrors = errors;
      editor.addEventListener('daw-clip-error', (e) =>
        errors.push(String((e as CustomEvent<{ error: Error }>).detail.error.message))
      );
      const canUndo = editor.canUndo;
      (hihat as unknown as { moveBefore(n: Node, c: Node | null): void }).moveBefore(clip, null);
      return { kick: kick.trackId, hihat: hihat.trackId, clip: clip.clipId, canUndo };
    });
    await expect
      .poll(() =>
        page.evaluate((w) => {
          const editor = document.querySelector('daw-editor') as unknown as Editor & {
            canUndo: boolean;
          };
          const tracks = editor.arrangement!.getTracks();
          const holds = (id: string) =>
            tracks.find((t) => t.id === id)?.clips.some((c) => c.id === w.clip);
          const errors = (window as unknown as { clipErrors: string[] }).clipErrors;
          return {
            inKick: holds(w.kick),
            inHiHat: holds(w.hihat),
            canUndo: editor.canUndo,
            errors: errors.map((m) => /overlaps clip/.test(m)),
          };
        }, result)
      )
      .toEqual({ inKick: true, inHiHat: false, canUndo: result.canUndo, errors: [true] });
  });

  test(
    'moveBefore() of an audio <daw-audio-clip> into a MIDI track is refused: nothing changes, the element stays linked to its clip',
    MIDI,
    async ({ page }) => {
      await page.evaluate(() => {
        const editor = document.querySelector('daw-editor')!;
        const midi = document.createElement('daw-track');
        midi.setAttribute('name', 'Notes');
        midi.setAttribute('kind', 'midi');
        editor.appendChild(midi);
      });
      await page.waitForFunction(
        (count) =>
          (document.querySelector('daw-editor') as unknown as Editor).arrangement!.getTracks()
            .length === count,
        TRACK_COUNT + 1
      );
      const result = await page.evaluate(async () => {
        const editor = document.querySelector('daw-editor') as unknown as Editor & {
          canUndo: boolean;
        };
        const kick = editor.querySelector('daw-track[name="Kick"]')!;
        const notes = editor.querySelector('daw-track[name="Notes"]') as unknown as {
          moveBefore(n: Node, c: Node | null): void;
        };
        const clip = kick.querySelector('daw-audio-clip') as HTMLElement & {
          clipId: string;
          start: number;
        };
        // Move the clip in the arrangement first, so the live start differs
        // from the start attribute (the declaration).
        const arr = editor.arrangement as unknown as Arrangement & {
          moveClip(c: string, d: number): number;
        };
        const kickId = (kick as unknown as { trackId: string }).trackId;
        arr.moveClip(clip.clipId, 1);
        const liveStart =
          arr
            .getTracks()
            .find((t) => t.id === kickId)!
            .clips.find((c) => c.id === clip.clipId)!.start ?? 0;
        const before = editor.arrangement!.getTracks();
        const canUndo = editor.canUndo;
        let errors = 0;
        editor.addEventListener('daw-clip-error', () => errors++);
        notes.moveBefore(clip, null);
        await new Promise((r) => setTimeout(r, 300));
        return {
          stays: clip.parentElement === (notes as unknown as Element),
          linked: !clip.matches(':state(detached)'),
          readsLive: clip.start === liveStart && clip.start !== Number(clip.getAttribute('start')),
          sameTracks: editor.arrangement!.getTracks() === before,
          sameUndo: editor.canUndo === canUndo,
          errors,
        };
      });
      expect(result).toEqual({
        stays: true,
        linked: true,
        readsLive: true,
        sameTracks: true,
        sameUndo: true,
        errors: 1,
      });
    }
  );
});

test.describe('React: an outside change cancels a drag (#848 PR 3)', { tag: '@react' }, () => {
  /** The provider's arrangement, reached through React's fiber tree (test code only). */
  const exposeArrangement = (page: Page) =>
    page.evaluate(() => {
      const el = document.querySelector('[data-waveform-state]') as unknown as Record<
        string,
        unknown
      >;
      const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'))!;
      let fiber = el[key] as { memoizedProps?: { arrangement?: unknown }; return?: unknown } | null;
      while (fiber) {
        const a = fiber.memoizedProps?.arrangement as Arrangement | undefined;
        if (a && typeof a.undo === 'function') {
          (window as unknown as { __arrangement: Arrangement }).__arrangement = a;
          return true;
        }
        fiber = fiber.return as typeof fiber;
      }
      return false;
    });

  const clipStart = (page: Page, clipId: string) =>
    page.evaluate((id) => {
      const a = (window as unknown as { __arrangement: Arrangement }).__arrangement;
      for (const t of a.getTracks()) {
        const c = t.clips.find((x) => x.id === id);
        if (c) return c.start ?? null;
      }
      return null;
    }, clipId);

  test('arrangement.undo() during a clip move cancels the drag; the release moves nothing', async ({
    page,
    baseURL,
  }) => {
    await page.goto(`${baseURL}/examples/multi-clip`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    expect(await exposeArrangement(page)).toBe(true);
    const header = page.locator('[data-clip-id]').first();
    await expect(header).toBeVisible();
    const clipId = (await header.getAttribute('data-clip-id'))!;
    const start = await clipStart(page, clipId);

    const drag = async (dx: number, during?: () => Promise<void>) => {
      await header.scrollIntoViewIfNeeded();
      let box: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        box = await header.boundingBox();
        expect(box).toBeTruthy();
      }).toPass({ timeout: 5000 });
      const x = box!.x + box!.width / 2;
      const y = box!.y + box!.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx / 2, y, { steps: 6 });
      if (during) await during();
      await page.mouse.move(x + dx, y, { steps: 6 });
      await page.mouse.up();
    };

    await drag(100);
    await expect.poll(() => clipStart(page, clipId)).not.toBe(start);
    await drag(100, async () => {
      await page.evaluate(() =>
        (window as unknown as { __arrangement: Arrangement }).__arrangement.undo()
      );
      await expect.poll(() => clipStart(page, clipId)).toBe(start);
    });
    // The drag was cancelled: the release changed nothing, and moving on does nothing.
    expect(await clipStart(page, clipId)).toBe(start);
    await page.mouse.move(600, 300, { steps: 4 });
    expect(await clipStart(page, clipId)).toBe(start);
  });
});
