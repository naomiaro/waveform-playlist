// node safari-proxy.mjs <port of the page's server> <port to listen on> <steps.js>
// Serves the same site, with steps.js in each page whose address has ?vo. The page then runs the
// steps itself, with no automation setting. safari.sh starts it; SKILL.md has an example.
//
// steps.js: await voStep(name, act, { writes, pause }), as in chrome.cjs; act takes no argument.
//           await voPress(code): a real key for Safari (36 is Enter, 49 is Space, 48 is Tab).
//           Without listen.sh it clicks the focused element instead.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';

const [, , upstream, listen, stepsFile] = process.argv;
const { VO_LOG, VO_OWN } = process.env;
const SITE = `http://localhost:${listen}`;
const STEPS = fs.readFileSync(stepsFile, 'utf8');
const PAGE_LOG = fs.readFileSync(new URL('./page-log.js', import.meta.url), 'utf8');
const PAUSE = VO_OWN ? 7000 : 500;
const PAGE_PAUSE = VO_OWN ? 14000 : 500;

const HELPERS = `
  const post = (path, body) => fetch(path, { method: 'POST', body: JSON.stringify(body) });
  const voLog = (kind, text) => post('/__vo', { at: Date.now(), kind, text });
  const voWait = (ms) => new Promise((done) => setTimeout(done, ms));
  let voWritten = [];
  window.voWrote = (text) => { voWritten = [...voWritten, text]; voLog('wrote', text); };
  const voPress = async (code) => {
    if (!document.hasFocus()) throw new Error('the page is not focused: no key pressed');
    const answer = await (await post('/__vo/key', { code })).text();
    if (answer === 'click') { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; e.click(); }
    else if (answer !== 'pressed') throw new Error(answer);
  };
  const voStep = async (name, act, { writes, pause = ${PAUSE} } = {}) => {
    await voLog('step', name);
    voWritten = [];
    try { await act(); } catch (error) { await voLog('FAILED', name + ': ' + error); }
    await voWait(${VO_OWN ? 'pause' : PAUSE});
    if (writes && !voWritten.includes(writes)) await voLog('FAILED', name + ': the page did not write "' + writes + '"');
    await voLog('focus', window.voFocus());
  };`;

/** Sends a key to Safari while our own page is in its front window, and to nothing else. */
function press(code) {
  if (!VO_OWN) return 'click';
  if (!Number.isInteger(code)) return 'not a key code';
  fs.writeFileSync(VO_OWN, '');
  const script = `tell application "System Events" to set inFront to name of first process whose frontmost is true
  if inFront is not "Safari" then return inFront & " is in front, not Safari"
  tell application "Safari" to set address to URL of current tab of front window
  if address does not start with "${SITE}/" then return "another Safari window is in front"
  tell application "System Events" to key code ${code}
  return "pressed"`;
  const answer = execFileSync('osascript', ['-e', script], {
    encoding: 'utf8',
    timeout: 10000,
  }).trim();
  fs.writeFileSync(VO_OWN, '');
  return answer;
}

function log(line) {
  if (VO_LOG) fs.appendFileSync(VO_LOG, line + '\n');
  console.log(line);
}

/** The page cannot run the steps: says so, and ends the pass. */
function giveUp(reason) {
  log(JSON.stringify({ at: Date.now(), kind: 'FAILED', text: reason }));
  log(JSON.stringify({ at: Date.now(), kind: 'done', text: '' }));
}

function answerThePage(request, response) {
  if (request.headers.origin !== SITE) return response.writeHead(403).end();
  let body = '';
  request.on('data', (part) => (body += part));
  request.on('end', () => {
    if (request.url === '/__vo/key') {
      try {
        response.end(press(JSON.parse(body).code));
      } catch (error) {
        response.end(String(error));
      }
      return;
    }
    log(body);
    response.end();
  });
}

/** The steps as a string, so that a syntax error in them is reported and ends the pass. */
function withSteps(html) {
  const steps = JSON.stringify(STEPS).replaceAll('<', '\\u003c');
  const script = `(() => {${HELPERS}
    addEventListener('load', async () => {
      try {
        await voWait(${PAGE_PAUSE});
        const Steps = (async () => {}).constructor;
        await new Steps('voStep', 'voPress', ${steps})(voStep, voPress);
      } catch (error) { await voLog('FAILED', String(error)); }
      await voLog('done', '');
    });
  })();\n${PAGE_LOG}`;
  const element = `<script>${script.replaceAll('</', '<\\/')}</script>`;
  const start = html.match(/<head(\s[^>]*)?>|<html(\s[^>]*)?>|^\s*<!doctype[^>]*>/i);
  const at = start ? start.index + start[0].length : 0;
  return html.slice(0, at) + element + html.slice(at);
}

/** Headers that would keep the steps out of the page, or an older page in the browser's cache. */
const NOT_PASSED_ON = ['content-length', 'etag', 'last-modified', 'content-security-policy'];
const without = (headers, names) =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !names.includes(name)));

http
  .createServer((request, response) => {
    if (request.url.startsWith('/__vo')) return answerThePage(request, response);
    const isStepsPage = /[?&]vo\b/.test(request.url);
    const conditions = ['accept-encoding', 'if-none-match', 'if-modified-since'];
    const headers = {
      ...without(request.headers, isStepsPage ? conditions : []),
      host: `localhost:${upstream}`,
    };
    const { url: path, method } = request;
    const forward = http.request(
      { host: 'localhost', port: upstream, path, method, headers },
      (answer) => {
        if (!isStepsPage) {
          response.writeHead(answer.statusCode, answer.headers);
          answer.pipe(response);
          return;
        }
        let html = '';
        answer.setEncoding('utf8').on('data', (part) => (html += part));
        answer.on('end', () => {
          const isPage = answer.statusCode === 200;
          if (!isPage) giveUp(`the page's server answered ${answer.statusCode}`);
          const passedOn = without(answer.headers, NOT_PASSED_ON);
          response.writeHead(answer.statusCode, { ...passedOn, 'cache-control': 'no-store' });
          response.end(isPage ? withSteps(html) : html);
        });
      }
    );
    forward.on('error', (error) => {
      if (isStepsPage) giveUp(String(error));
      response.writeHead(502).end(String(error));
    });
    request.pipe(forward);
  })
  .listen(Number(listen), 'localhost', () => console.log(`${SITE}/<path>?vo`));
