/**
 * dawcore annotation store (#983): each <daw-annotation-track> owns its
 * annotations; the <daw-annotation> elements are the page's declaration and
 * the library writes none of their attributes or text.
 *
 * What happy-dom cannot show: a real pointer drag, a real list edit, a
 * framework's node reuse and a morph's replace-then-remove timed against the
 * browser's microtasks and tasks, a real `moveBefore()` (connectedMoveCallback),
 * and the HTML parser creating defined elements with microtask checkpoints
 * between an element's start tag and its text.
 *
 * Runs against the dawcore-native Vite example (started by
 * `playwright.config.ts`, port 5273 by default; see dawcore-spectrogram.spec.ts):
 * `annotations.html`, and `annotation-store-fixture.html` (a test fixture, not
 * a demo) for the parse-time entry.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** The page's <daw-track> count (examples/dawcore-native/annotations.html). */
const TRACK_COUNT = 2;

interface EditorProbe extends HTMLElement {
  engine?: { getState(): { tracks: unknown[] } };
  _arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
  _secondsToTicks(seconds: number): number;
  _ticksToSeconds(ticks: number): number;
}

interface Annotation {
  id: string;
  start: number;
  end: number;
  startTick?: number;
  endTick?: number;
  lines: string[];
}

interface TrackProbe extends HTMLElement {
  annotations: Annotation[];
  annotationStore: {
    getAnnotations(): readonly Annotation[];
    subscribe(fn: () => void): () => void;
  };
}

interface AnnotationProbe extends HTMLElement {
  annotationId: string;
  start: number;
  end: number;
  startTick: number | null;
  endTick: number | null;
}

/** `[dawcore]` warnings the page gives, collected from the start of the test. */
function collectWarnings(page: Page): string[] {
  const warnings: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'warning' && m.text().includes('[dawcore]')) warnings.push(m.text());
  });
  return warnings;
}

/** annotations.html with its four boxes drawn and both audio tracks loaded. */
async function openAnnotationsPage(page: Page): Promise<void> {
  await page.goto(`${BASE}/annotations.html`);
  await page.waitForFunction(
    (count) => {
      const editor = document.getElementById('editor') as EditorProbe | null;
      return (
        editor?.shadowRoot?.querySelectorAll('.annotation-box').length === 4 &&
        !!editor.engine &&
        editor.engine.getState().tracks.length === count &&
        !editor._arrangement.sources.getSnapshot().isLoading
      );
    },
    TRACK_COUNT,
    { timeout: 30000 }
  );
}

/** The page's annotations of `#sections`, from the track's store. */
function sections(page: Page): Promise<Annotation[]> {
  return page.evaluate(() => (document.getElementById('sections') as TrackProbe).annotations);
}

/** Every attribute and the text of each `<daw-annotation>` of `#sections`. */
function declarations(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('#sections > daw-annotation')].map((el) => ({
      attributes: [...el.attributes].map((a) => `${a.name}=${a.value}`),
      text: el.textContent,
    }))
  );
}

/** A drag of one edge handle by `dx` px with the real mouse; returns nothing until the release. */
async function dragEdge(page: Page, id: string, edge: 'start' | 'end', dx: number): Promise<void> {
  const handle = page.locator(
    `#editor .annotation-box[data-annotation-id="${id}"] .annotation-boundary[data-edge="${edge}"]`
  );
  await expect(handle).toBeVisible();
  await handle.scrollIntoViewIfNeeded();
  const box = await handle.boundingBox();
  if (!box) throw new Error('no box for the ' + edge + ' handle of ' + id);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
}

/** Appends a `<daw-annotation-track id>` with `html` children after `#sections`. */
async function addTrack(page: Page, id: string, html: string): Promise<void> {
  await page.evaluate(
    ({ id, html }) => {
      const track = document.createElement('daw-annotation-track');
      track.id = id;
      track.innerHTML = html;
      document.getElementById('sections')!.after(track);
    },
    { id, html }
  );
  await expect
    .poll(() =>
      page.evaluate((id) => (document.getElementById(id) as TrackProbe).annotations.length, id)
    )
    .toBeGreaterThan(0);
}

test.describe('dawcore annotation store', () => {
  test('an edge drag changes annotations and writes no attribute', async ({ page }) => {
    await openAnnotationsPage(page);
    const before = await sections(page);
    const declared = await declarations(page);
    // Verse 1's start edge, 40 px right: it carries Intro's end (link-endpoints).
    await dragEdge(page, before[1].id, 'start', 40);

    await expect.poll(async () => (await sections(page))[1].start).toBeGreaterThan(4.5);
    const after = await sections(page);
    expect(after[0].end).toBe(after[1].start);
    expect(after.map((a) => a.id)).toEqual(before.map((a) => a.id));
    // Let the microtask and task after the drag run (events, judgement) before the read.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(await declarations(page)).toEqual(declared);
  });

  test("a list text edit leaves the element's text as the page wrote it", async ({ page }) => {
    await openAnnotationsPage(page);
    const before = await sections(page);
    const declared = await declarations(page);
    const span = page.locator(
      `daw-annotation-list .annotation-row-text[data-id="${before[1].id}"]`
    );
    await expect(span).toHaveText('Verse 1');
    await span.click();
    await span.fill('Verse one, edited');
    await span.press('Enter');

    await expect.poll(async () => (await sections(page))[1].lines).toEqual(['Verse one, edited']);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(await declarations(page)).toEqual(declared);
    expect(
      await page.evaluate(
        () =>
          (document.querySelectorAll('#sections > daw-annotation')[1] as AnnotationProbe)
            .textContent
      )
    ).toBe('Verse 1');
  });

  test('node reuse with index keys keeps ids with their values', async ({ page }) => {
    const warnings = collectWarnings(page);
    await openAnnotationsPage(page);
    await addTrack(
      page,
      'reuse',
      '<daw-annotation id="a" start="0" end="1">A</daw-annotation>' +
        '<daw-annotation id="b" start="1" end="2">B</daw-annotation>' +
        '<daw-annotation id="c" start="2" end="3">C</daw-annotation>'
    );
    // What a framework with index keys commits when item a of a, b, c is
    // deleted: N1 and N2 take the next item's id and values, N3 goes. One
    // task, then a read in the same task.
    const sameTask = await page.evaluate(() => {
      const track = document.getElementById('reuse') as TrackProbe;
      const [n1, n2, n3] = [...track.querySelectorAll('daw-annotation')] as AnnotationProbe[];
      n1.id = 'b';
      n1.start = 1;
      n1.end = 2;
      n1.textContent = 'B';
      n2.id = 'c';
      n2.start = 2;
      n2.end = 3;
      n2.textContent = 'C';
      n3.remove();
      return track.annotations;
    });
    const expected = [
      { id: 'b', start: 1, end: 2, lines: ['B'] },
      { id: 'c', start: 2, end: 3, lines: ['C'] },
    ];
    expect(sameTask).toEqual(expected);

    const later = await page.evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const track = document.getElementById('reuse') as TrackProbe;
      const elements = [...track.querySelectorAll('daw-annotation')] as AnnotationProbe[];
      return {
        annotations: track.annotations,
        linked: elements.map((el) => el.annotationId),
        detached: elements.map((el) => el.matches(':state(detached)')),
      };
    });
    expect(later).toEqual({ annotations: expected, linked: ['b', 'c'], detached: [false, false] });
    expect(warnings).toEqual([]);
  });

  test('replace then remove with a read in between keeps the new annotation', async ({ page }) => {
    const warnings = collectWarnings(page);
    await openAnnotationsPage(page);
    await addTrack(page, 'morph', '<daw-annotation id="x" start="1" end="2">Old</daw-annotation>');
    // A morph library's order: the new element goes in, then the old one
    // leaves; something reads the track in between, and the removal comes in
    // a later microtask of the same task (an await, a framework's commit).
    const result = await page.evaluate(async () => {
      const track = document.getElementById('morph') as TrackProbe;
      const oldX = track.querySelector('#x')!;
      const newX = document.createElement('daw-annotation') as AnnotationProbe;
      newX.id = 'x';
      newX.setAttribute('start', '5');
      newX.setAttribute('end', '6');
      newX.textContent = 'New';
      track.append(newX);
      const between = track.annotations;
      await Promise.resolve();
      oldX.remove();
      await new Promise((resolve) => setTimeout(resolve, 50));
      return {
        between,
        after: track.annotations,
        linked: newX.annotationId,
        detached: newX.matches(':state(detached)'),
      };
    });
    expect(result).toEqual({
      between: [{ id: 'x', start: 1, end: 2, lines: ['Old'] }],
      after: [{ id: 'x', start: 5, end: 6, lines: ['New'] }],
      linked: 'x',
      detached: false,
    });
    expect(warnings).toEqual([]);
  });

  test('moving an element into another track with moveBefore() moves its live values', async ({
    page,
  }) => {
    await openAnnotationsPage(page);
    await addTrack(page, 'other', '<daw-annotation id="o1" start="30" end="31">O</daw-annotation>');
    const result = await page.evaluate(() => {
      const from = document.getElementById('sections') as TrackProbe;
      const to = document.getElementById('other') as TrackProbe & {
        moveBefore?: (node: Node, child: Node | null) => void;
      };
      if (typeof to.moveBefore !== 'function') return { moveBefore: false };
      const chorus = from.querySelectorAll('daw-annotation')[2] as AnnotationProbe;
      const id = chorus.annotationId;
      chorus.start = 13; // a request: the attribute keeps "12"
      chorus.textContent = 'Chorus, moved'; // not flushed before the move
      let told = 0;
      to.annotationStore.subscribe(() => {
        told += 1;
      });
      to.moveBefore(chorus, null);
      // Before any read: the move was taken over at connectedMoveCallback.
      const toldAtMove = told;
      return {
        moveBefore: true,
        toldAtMove,
        moved: to.annotations.find((a) => a.id === id),
        leftInFrom: from.annotations.some((a) => a.id === id),
        otherIds: to.annotations.map((a) => a.id).filter((x) => x !== id),
        linked: chorus.annotationId === id,
        startAttribute: chorus.getAttribute('start'),
      };
    });
    expect(result).toEqual({
      moveBefore: true,
      toldAtMove: 1,
      moved: { id: expect.any(String), start: 13, end: 20, lines: ['Chorus, moved'] },
      leftInFrom: false,
      otherIds: ['o1'],
      linked: true,
      startAttribute: '12',
    });
  });

  test('page load with definitions before parsing gives full text and no update event', async ({
    page,
  }) => {
    // The fixture's classic script blocks the parser; its response is held
    // until the async module has defined the elements (see the page).
    let release: () => void = () => {};
    const defined = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.exposeFunction('__annotationStoreDefined', () => release());
    await page.route('**/annotation-store-fixture-hold.js', async (route) => {
      await defined;
      await route.fulfill({ contentType: 'text/javascript', body: '' });
    });
    await page.goto(`${BASE}/annotation-store-fixture.html`);

    const result = await page.evaluate(async () => {
      // The per-track timer and the update microtasks run before the read.
      await new Promise((resolve) => setTimeout(resolve, 50));
      const parse = (window as unknown as { __parse: Record<string, unknown> }).__parse;
      const track = document.getElementById('parsed') as TrackProbe;
      const annotations = track.annotations.map((a) => ({ id: a.id, lines: a.lines }));
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { parse, annotations };
    });
    expect(result).toEqual({
      parse: { definedWhileLoading: true, markupAtDefine: false, updates: [] },
      annotations: [
        { id: 'p1', lines: ['First line'] },
        { id: 'p2', lines: ['Second line'] },
        { id: 'p3', lines: ['Third line'] },
      ],
    });
  });

  test('a tick-based neighbour carried by a seconds drag meets the dragged edge exactly', async ({
    page,
  }) => {
    await openAnnotationsPage(page);
    // Verse 1 (4–12 s) becomes tick-based; Intro (0–4 s) stays in seconds.
    const startTick = await page.evaluate(() => {
      const editor = document.getElementById('editor') as EditorProbe;
      const verse = document.querySelectorAll('#sections > daw-annotation')[1] as AnnotationProbe;
      const tick = Math.round(editor._secondsToTicks(4));
      verse.startTick = tick;
      verse.endTick = Math.round(editor._secondsToTicks(12));
      return tick;
    });
    await expect.poll(async () => (await sections(page))[1].startTick).toBe(startTick);
    const before = await sections(page);
    expect(before[0].end).toBe(before[1].start);

    // Intro's end edge, a fractional distance right: a seconds drag that
    // carries Verse 1's start (link-endpoints).
    await dragEdge(page, before[0].id, 'end', 30.37);

    await expect.poll(async () => (await sections(page))[1].startTick).toBeGreaterThan(startTick);
    const after = await sections(page);
    const tickSeconds = await page.evaluate(
      (tick) => (document.getElementById('editor') as EditorProbe)._ticksToSeconds(tick),
      after[1].startTick as number
    );
    expect(Number.isInteger(after[1].startTick)).toBe(true);
    expect(after[1].start).toBe(tickSeconds);
    expect(after[0].end).toBe(after[1].start);
  });
});
