/**
 * Runs the matrix of `rows.mjs` in Playwright's browsers and compares it with
 * `expected.txt`. How to read it: `../SKILL.md`.
 *
 *   node .claude/skills/browser-audio-policy/scripts/matrix.mjs [options]
 *
 *   --browser=webkit,firefox   only these (every setting of them too)
 *   --row=microphone           only the rows whose name contains this
 *   --all                      print every row, not only what differs
 *   --update                   write what was seen into `expected.txt`
 *
 * Exit code 1 when a row differs.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import * as playwright from '@playwright/test';
import { BROWSERS, ROWS } from './rows.mjs';

const here = (name) => new URL(name, import.meta.url);
const option = (name) =>
  process.argv.find((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
const valueOf = (name) => option(name)?.split('=').slice(1).join('=');

const ROW_LIMIT = 30000;
const AT_ONCE = 4;
/** Alone: the microphone and the media session are shared by the pages of a browser. */
const isShared = ({ steps, frame }) => /mic|camera|session/.test(steps) || Boolean(frame?.mic);

const CORE = '../../../../packages/core/dist/index.mjs';
const core = await readFile(here(CORE)).catch(() => null);
if (!core) console.log('packages/core is not built: no answers of askToStart (pnpm build)');

const FILES = { '/page.html': 'page.html', '/frame.html': 'frame.html' };
const server = createServer(async (request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://host');
  for (const [name, value] of Object.entries(JSON.parse(searchParams.get('headers') ?? '{}'))) {
    response.setHeader(name, value);
  }
  if (pathname === '/core.mjs') {
    response.setHeader('content-type', 'text/javascript');
    response.end(core ?? 'export {};');
  } else if (pathname === '/blank.html' || FILES[pathname]) {
    response.setHeader('content-type', 'text/html');
    response.end(FILES[pathname] ? await readFile(here(FILES[pathname])) : '<!doctype html>');
  } else {
    response.statusCode = 404;
    response.end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

const pageOf = ({ steps, next, frame, headers }) => {
  const query = new URLSearchParams({ steps });
  if (next) query.set('next', next);
  if (headers) query.set('headers', JSON.stringify(headers));
  for (const name of ['other', 'mic']) if (frame?.[name]) query.set(name, '');
  if (frame?.allow) query.set('allow', frame.allow);
  return `${origin}/${frame ? 'frame' : 'page'}.html?${query}`;
};

/** The middle of the button: of the page, or of the frame below it. */
const placeOf = ({ frame }) => ({ x: 50, y: frame?.press === 'in' ? 90 : 30 });

async function press(page, row) {
  const { x, y } = placeOf(row);
  const [how, key] = (row.press ?? 'mouse').split(':');
  if (how === 'key') return page.keyboard.press(key);
  if (how === 'tap') return page.touchscreen.tap(x, y);
  if (how === 'mouse') return page.mouse.click(x, y);
  const session = await page.context().newCDPSession(page);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await session.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      clickCount: 1,
      pointerType: 'pen',
    });
  }
}

async function run(browser, name, row) {
  const context = await browser.newContext({ hasTouch: row.press === 'tap' });
  let limit;
  try {
    if (name !== 'firefox') await context.grantPermissions(['microphone'], { origin });
    return await new Promise((done, fail) => {
      limit = setTimeout(() => done('no answer'), ROW_LIMIT);
      context.on('page', (page) => {
        page.on('pageerror', (error) => done(`error: ${error.message}`));
        page.on('console', (message) => {
          const text = message.text();
          if (text === '@@PRESS') press(page, row).catch(fail);
          if (text.startsWith('@@DONE ')) done(text.slice('@@DONE '.length));
        });
      });
      const open = async () => {
        const page = await context.newPage();
        // Not 'load': one row keeps that event from coming.
        await page.goto(pageOf(row), { waitUntil: 'commit' });
        if (row.frame?.press !== 'out') return;
        // The steps of the frame wait for the message of this click.
        await new Promise((ready) => setTimeout(ready, 1500));
        await press(page, row);
      };
      open().catch(fail);
    });
  } catch (error) {
    return `error: ${error.message.split('\n')[0]}`;
  } finally {
    clearTimeout(limit);
    await context.close();
  }
}

const SEPARATOR = ' | ';
const file = here('expected.txt');
const lines = (await readFile(file, 'utf8').catch(() => '')).split('\n');
const header = (text) => text.startsWith('#');
const expected = new Map(
  lines
    .filter((line) => line && !header(line))
    .map((line) => line.split(SEPARATOR))
    .map(([browser, row, result]) => [browser + SEPARATOR + row, result])
);

const wantedBrowsers = valueOf('browser')?.split(',');
const wantedRow = valueOf('row');
const seen = new Map();
const versions = new Map();
let differences = 0;

for (const { name, browser: kind, isDefault, launch } of BROWSERS) {
  if (wantedBrowsers && !wantedBrowsers.includes(kind)) continue;
  const rows = ROWS.filter(
    (row) =>
      (isDefault || row.settings) &&
      (!row.only || row.only.includes(kind)) &&
      (!wantedRow || row.id.includes(wantedRow))
  );
  if (rows.length === 0) continue;
  const browser = await playwright[kind].launch(launch);
  versions.set(kind, browser.version());
  console.log(`\n${name} ${browser.version()}: ${rows.length} rows`);

  const results = new Map();
  const queue = rows.filter((row) => !isShared(row));
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        results.set(row.id, await run(browser, kind, row));
      }
    })
  );
  for (const row of rows.filter(isShared)) results.set(row.id, await run(browser, kind, row));

  for (const row of rows) {
    const key = name + SEPARATOR + row.id;
    const before = expected.get(key);
    let now = results.get(row.id);
    let isSteady = true;
    if (now !== before) {
      // A busy machine stalls a row: a changed one is run again, alone, until two runs agree.
      for (let left = before === undefined ? 0 : 3; left > 0; left--) {
        const again = await run(browser, kind, row);
        isSteady = again === now;
        now = again;
        if (isSteady) break;
      }
    }
    seen.set(key, now);
    const isSame = now === before && isSteady;
    if (!isSame) differences++;
    if (isSame && option('all')) console.log(`  ${row.id}\n      ${now}`);
    if (!isSame) {
      console.log(
        `${isSteady ? '≠' : '?'} ${row.id}\n      was ${before ?? '-'}\n      now ${now}`
      );
    }
    if (!isSteady) console.log('      (not the same each time: run it alone with --row)');
  }
  await browser.close();
}
server.close();

if (option('update')) {
  const merged = new Map([...expected, ...seen]);
  const order = BROWSERS.flatMap(({ name }) => ROWS.map(({ id }) => name + SEPARATOR + id));
  const today = new Date().toISOString().slice(0, 10);
  // A browser that was not run keeps its line.
  const ran = ['chromium', 'firefox', 'webkit'].map((kind) =>
    versions.has(kind)
      ? `# ${kind} ${versions.get(kind)}, headless, ${process.platform}, ${today}`
      : lines.find((line) => line.startsWith(`# ${kind} `))
  );
  const text = [
    '# Written by `matrix.mjs --update`.',
    ...ran.filter(Boolean),
    ...order.filter((key) => merged.has(key)).map((key) => key + SEPARATOR + merged.get(key)),
  ];
  await writeFile(file, text.join('\n') + '\n');
  console.log(`\nwritten: ${seen.size} rows`);
} else {
  console.log(`\n${seen.size} rows, ${differences} differ from expected.txt`);
  process.exitCode = differences > 0 ? 1 : 0;
}
