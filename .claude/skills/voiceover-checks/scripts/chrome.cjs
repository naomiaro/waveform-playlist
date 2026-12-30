// The steps of a pass in Chrome, with real keys. SKILL.md has an example.
//
// listenTo(address, steps, { ready }): a step is [name, act, { writes, pause }].
//   act(page)  what the step does, with Playwright's page
//   writes     the message the page has to write to a live region in this step; else it FAILED
//   pause      milliseconds until the next step (default 7000)
//   ready      async (page) => …: waits until the page can be used
// `node steps.cjs --headless` tries the steps without VoiceOver.
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const headless = process.argv.includes('--headless');
if (!headless && !process.env.VO_LOG) {
  console.error('Run this through listen.sh, or with --headless.');
  process.exit(2);
}
/** Long enough for a sentence to be said, and for one more caption after it. */
const PAUSE = 7000;
const HEADLESS_PAUSE = 500;
/** VoiceOver reads the title and the first elements of a new page. */
const PAGE_PAUSE = 14000;
/** The window ends above the caption panel, whose pictures would show the page behind it. */
const WINDOW = { width: 1200, height: 700 };

function say(kind, text) {
  if (process.env.VO_LOG) {
    fs.appendFileSync(process.env.VO_LOG, JSON.stringify({ at: Date.now(), kind, text }) + '\n');
  }
  console.log(kind.padEnd(7), text);
}

const quoted = (text) => JSON.stringify(text);

/**
 * Moves VoiceOver's own cursor: 124 to the next element, 123 to the one before. The keyboard focus
 * can follow it, so focus an element again before the next key. Does nothing with --headless, and
 * throws when another window than the page's is in front.
 */
async function voKey(page, code) {
  if (headless) return;
  const title = (await page.title()) || new URL(page.url()).host;
  fs.writeFileSync(process.env.VO_OWN, '');
  const script = `tell application "System Events"
    set inFront to first process whose frontmost is true
    set windowName to name of front window of inFront
    if name of inFront is not "Google Chrome" or windowName does not contain ${quoted(title)} then return windowName
    key code ${Number(code)} using {control down, option down}
    return "pressed"
  end tell`;
  const answer = execFileSync('osascript', ['-e', script], {
    encoding: 'utf8',
    timeout: 10000,
  }).trim();
  fs.writeFileSync(process.env.VO_OWN, '');
  if (answer !== 'pressed') throw new Error(`another window is in front: ${answer}`);
}

async function listenTo(url, steps, { ready } = {}) {
  const { chromium } = createRequire(path.join(process.cwd(), 'steps.cjs'))('@playwright/test');
  const browser = await chromium.launch({
    headless,
    ...(headless ? {} : { channel: 'chrome' }),
    args: [
      '--force-renderer-accessibility',
      '--window-position=0,40',
      `--window-size=${WINDOW.width},${WINDOW.height}`,
    ],
  });
  let failed = 0;
  let written = [];
  const fail = (text) => {
    failed += 1;
    say('FAILED', text);
  };
  try {
    const page = await browser.newPage(headless ? {} : { viewport: null });
    await page.exposeFunction('voWrote', (text) => {
      written = [...written, text];
      say('wrote', text);
    });
    await page.addInitScript({ path: path.join(__dirname, 'page-log.js') });
    say('page', url);
    await page.goto(url);
    await ready?.(page);
    await page.bringToFront();
    await page.waitForTimeout(headless ? HEADLESS_PAUSE : PAGE_PAUSE);
    for (const [name, act, { writes, pause = PAUSE } = {}] of steps) {
      say('step', name);
      written = [];
      try {
        await act(page);
      } catch (error) {
        fail(name + ': ' + error.message.slice(0, 200));
      }
      await page.waitForTimeout(headless ? HEADLESS_PAUSE : pause);
      if (writes && !written.includes(writes)) fail(`${name}: the page did not write "${writes}"`);
      say('focus', await page.evaluate(() => window.voFocus()));
    }
  } finally {
    await browser.close();
  }
  process.exitCode = failed ? 1 : 0;
}

module.exports = { listenTo, voKey };
