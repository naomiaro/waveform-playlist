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

/** Sends a key to Safari, and to nothing else. */
function press(code) {
  if (!VO_OWN) return 'click';
  if (!Number.isInteger(code)) return 'not a key code';
  fs.writeFileSync(VO_OWN, '');
  const script = `tell application "System Events"
    set inFront to name of first process whose frontmost is true
    if inFront is not "Safari" then return inFront & " is in front, not Safari"
    key code ${code}
    return "pressed"
  end tell`;
  return execFileSync('osascript', ['-e', script], { encoding: 'utf8' }).trim();
}

function answerThePage(request, response) {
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
    if (VO_LOG) fs.appendFileSync(VO_LOG, body + '\n');
    console.log(body);
    response.end();
  });
}

/** The steps as a string, so that a syntax error in them is reported and ends the pass. */
function withSteps(html) {
  const steps = JSON.stringify(fs.readFileSync(stepsFile, 'utf8'));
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
  return html.replace(
    /<head[^>]*>/,
    (head) => `${head}<script>${script.replaceAll('</', '<\\/')}</script>`
  );
}

http
  .createServer((request, response) => {
    if (request.url.startsWith('/__vo')) return answerThePage(request, response);
    const isStepsPage = /[?&]vo\b/.test(request.url);
    const headers = { ...request.headers, host: `localhost:${upstream}` };
    if (isStepsPage) delete headers['accept-encoding'];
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
          const { 'content-length': _length, etag: _etag, ...rest } = answer.headers;
          response.writeHead(answer.statusCode, rest);
          response.end(withSteps(html));
        });
      }
    );
    forward.on('error', (error) => response.writeHead(502).end(String(error)));
    request.pipe(forward);
  })
  .listen(Number(listen), () => console.log(`http://localhost:${listen}/<path>?vo`));
