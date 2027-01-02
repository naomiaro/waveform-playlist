/**
 * The rows of the matrix: `id`, the `steps` that `page.html` does, and how it is
 * pressed (`press`, a click of the mouse by default). `frame`: the steps are done
 * in a frame. `headers`: of the page. `only`: the browsers it can be run in.
 * `settings`: run with each of the changed settings below too.
 */
const press = (id, event, how, more = {}) => ({
  id,
  steps: `make input:${event} measure`,
  press: how,
  ...more,
});
const later = (ms, before = '', after = '') =>
  ['make input', before, `wait:${ms}`, after, 'measure'].filter(Boolean).join(' ');

export const ROWS = [
  { id: 'nothing pressed', steps: 'make measure', settings: true },
  { id: 'nothing pressed: a new context', steps: 'state', settings: true },
  { id: 'nothing pressed: a source is started', steps: 'source state' },
  { id: 'nothing pressed: the promises', steps: 'promises', settings: true },

  press('mouse: click', 'click', 'mouse', { settings: true }),
  press('mouse: pointerdown', 'pointerdown', 'mouse'),
  press('mouse: mousedown', 'mousedown', 'mouse'),
  press('mouse: pointerup', 'pointerup', 'mouse'),
  { id: 'mouse: click, context made in it', steps: 'input measure' },
  press('finger: pointerdown', 'pointerdown', 'tap'),
  press('finger: touchstart', 'touchstart', 'tap'),
  press('finger: pointerup', 'pointerup', 'tap'),
  press('finger: touchend', 'touchend', 'tap'),
  press('finger: click', 'click', 'tap'),
  press('pen: pointerdown', 'pointerdown', 'pen', { only: ['chromium'] }),
  press('pen: click', 'click', 'pen', { only: ['chromium'] }),
  press('key: Enter, click', 'click', 'key:Enter'),
  press('key: Space, click', 'click', 'key:Space'),
  press('key: letter, keydown', 'keydown', 'key:a'),
  press('key: arrow, keydown', 'keydown', 'key:ArrowRight'),
  press('key: Tab, keydown', 'keydown', 'key:Tab'),
  press('key: Shift, keydown', 'keydown', 'key:Shift'),
  press('key: Control, keydown', 'keydown', 'key:Control'),
  press('key: Escape, keydown', 'keydown', 'key:Escape'),
  { id: 'resume() waits, then a click', steps: 'make resume wait:500 input wait:1000 resumed' },
  {
    id: 'finger: resume() in pointerdown alone',
    steps: 'make input:pointerdown resume wait:1000 resumed measure',
    press: 'tap',
  },
  { id: 'button.click() by the page', steps: 'make scripted measure' },

  { id: 'click, 1 s later', steps: later(1000) },
  { id: 'click, 4 s later', steps: later(4000) },
  { id: 'click, 6 s later', steps: later(6000), settings: true },
  { id: 'click, 15 s later', steps: later(15000) },

  { id: 'context ran, 7 s after the click', steps: later(7000, 'run'), settings: true },
  { id: 'context suspended before any audio, 7 s', steps: later(7000, 'early'), settings: true },
  { id: 'element played in the click, 7 s', steps: later(7000, 'own-element') },
  { id: 'another context sounds, 7 s', steps: later(7000, 'other-context') },
  { id: 'another element sounds, 7 s', steps: later(7000, 'other-element') },

  { id: 'next page after a click on a link', steps: 'input go', next: 'measure' },
  { id: 'page loaded again after a click', steps: 'input reload measure' },
  { id: 'popup that a click opened', steps: 'input open silent', next: 'measure' },
  { id: 'popup, 7 s', steps: 'input open silent', next: 'wait:7000 measure' },
  {
    id: 'opener, 7 s, just after a click in its popup',
    steps: 'make input open message measure',
    next: 'wait:7000 input tell-opener silent',
  },

  { id: 'frame, same site: nothing', steps: 'measure', frame: {} },
  { id: 'frame, same site: click outside', steps: 'make message measure', frame: { press: 'out' } },
  { id: 'frame, other site: nothing', steps: 'measure', frame: { other: true } },
  {
    id: 'frame, other site: click inside',
    steps: 'make input measure',
    frame: { other: true, press: 'in' },
  },
  {
    id: 'frame, other site: click outside',
    steps: 'make message measure',
    frame: { other: true, press: 'out' },
  },
  {
    id: 'frame, other site: click outside, 2 s',
    steps: 'make message wait:2000 measure',
    frame: { other: true, press: 'out' },
  },
  {
    id: 'frame, other site, allow=autoplay: click outside',
    steps: 'make message measure',
    frame: { other: true, press: 'out', allow: 'autoplay' },
  },
  {
    id: 'frame, other site, allow=autoplay: click outside, 2 s',
    steps: 'make message wait:2000 measure',
    frame: { other: true, press: 'out', allow: 'autoplay' },
  },
  {
    id: 'Permissions-Policy: autoplay=(), nothing',
    steps: 'measure',
    headers: { 'Permissions-Policy': 'autoplay=()' },
  },
  {
    id: 'Permissions-Policy: autoplay=(), click',
    steps: 'make input measure',
    headers: { 'Permissions-Policy': 'autoplay=()' },
  },

  { id: 'microphone, then context', steps: 'mic measure', settings: true },
  { id: 'context, then microphone', steps: 'make mic measure' },
  { id: 'resume() waits, then microphone', steps: 'mic-while-waiting' },
  { id: 'microphone, click, 7 s', steps: 'make mic input wait:7000 measure' },
  { id: 'context, microphone, track disabled', steps: 'make mic mic-disable wait:500 measure' },
  { id: 'microphone, track disabled, then context', steps: 'mic mic-disable wait:500 measure' },
  {
    id: 'microphone, track disabled, click, 7 s',
    steps: 'make mic mic-disable input wait:7000 measure',
  },
  { id: 'microphone, stopped', steps: 'make mic mic-stop wait:1000 measure', settings: true },
  {
    id: 'microphone, first stream stopped, a clone open',
    steps: 'make mic mic-clone wait:1000 measure',
  },
  {
    id: 'context ran with the microphone, then stopped',
    steps: 'mic run mic-stop wait:1000 measure',
  },
  { id: 'microphone of a frame in the page', steps: 'make mic-in-child measure' },
  { id: 'frame, same site: microphone of the page', steps: 'measure', frame: { mic: true } },
  { id: 'stream made by Web Audio', steps: 'make made-stream measure' },
  { id: 'camera alone', steps: 'make camera measure', only: ['chromium', 'firefox'] },
  {
    id: 'microphone: names and permission',
    steps: 'devices:before permission mic devices:open mic-stop devices:stopped',
  },

  {
    id: 'mediaSession: question in a click',
    steps: 'input session:before question session:at_once wait:500 session:later',
  },
  { id: 'mediaSession: context alone', steps: 'make input run session:later' },
  {
    id: 'mediaSession: set at once after the question',
    steps: 'input question session-set:paused wait:500 session:later',
  },
  {
    id: 'mediaSession: set 50 ms after the question',
    steps: 'input question wait:50 session-set:paused wait:500 session:later',
  },
  { id: 'load event, for comparison', steps: 'wait:2500 loaded' },
  { id: 'element left with an empty stream', steps: 'keep-stream wait:2500 loaded' },
];

const FIREFOX = {
  'media.navigator.streams.fake': true,
  // The permission is given without a prompt and is not stored.
  'media.navigator.permission.disabled': true,
  // Or a fake microphone that is open does not count as one.
  'media.navigator.permission.fake': true,
};
const CHROMIUM = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
const firefox = (name, settings, base = FIREFOX) => ({
  name: `firefox, ${name}`,
  browser: 'firefox',
  launch: { firefoxUserPrefs: { ...base, ...settings } },
});
const chromium = (policy) => ({
  name: `chromium, ${policy}`,
  browser: 'chromium',
  launch: { args: [...CHROMIUM, `--autoplay-policy=${policy}`] },
});

/** The browsers, and then the same with one setting changed (only the rows with `settings`). */
export const BROWSERS = [
  { name: 'chromium', browser: 'chromium', isDefault: true, launch: { args: CHROMIUM } },
  { name: 'firefox', browser: 'firefox', isDefault: true, launch: { firefoxUserPrefs: FIREFOX } },
  { name: 'webkit', browser: 'webkit', isDefault: true, launch: {} },
  chromium('user-gesture-required'),
  chromium('no-user-gesture-required'),
  firefox('media.autoplay.default=0', { 'media.autoplay.default': 0 }),
  firefox('media.autoplay.default=5', { 'media.autoplay.default': 5 }),
  firefox('media.autoplay.blocking_policy=1', { 'media.autoplay.blocking_policy': 1 }),
  firefox('media.autoplay.blocking_policy=2', { 'media.autoplay.blocking_policy': 2 }),
  firefox(
    'microphone permission stored',
    { 'permissions.default.microphone': 1 },
    { 'media.navigator.streams.fake': true }
  ),
];
