import { transition, shown } from './transition.mjs';
let seed = 1;
const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647,
  pick = (a) => a[Math.floor(r() * a.length)];
const T = [0, 1, 2, 3, 4, 5, 6, 8];
const cover = {};
const AUDIO = ['start', 'move', 'setEnd', 'pause', 'silence', 'place'];
let thrown = 0,
  steps = 0,
  fails = {};
const fail = (m, d) => {
  (fails[m] ??= { n: 0, d }).n++;
};
const types = [
  'play',
  'play',
  'play',
  'playAnn',
  'playSel',
  'prepared',
  'prepared',
  'late',
  'refused',
  'pause',
  'pause',
  'enginePaused',
  'stop',
  'ended',
  'engineStopped',
  'enginePlayed',
  'seek',
  'seek',
  'select',
  'annotationsChanged',
  'continuousPlayOn',
  'playerReplaced',
  'playerGone',
  'take',
];
for (let run = 0; run < 40000; run++) {
  let s = { request: 0, kind: 'stopped', cursor: 0 },
    open = false; // open: a 'starting' told and not closed
  const w = {
    canPlay: true,
    isReady: r() < 0.5,
    take: false,
    continuous: false,
    selection: null,
    annotations: { a: { start: 2, end: 5 }, b: { start: 5, end: 8 } },
  };
  let audio = 'silent',
    position = 0;
  const send = (e) => {
    const now = { ...w, position },
      from = s.kind;
    const before = JSON.stringify(s);
    const [t, fx] = transition(s, { ...e, now });
    steps++;
    if (JSON.stringify(s) !== before) fail('mutated', e);
    if (JSON.stringify(transition(s, { ...e, now })) !== JSON.stringify([t, fx]))
      fail('not pure', e);
    (cover[from] ??= {})[e.type] = (cover[from][e.type] ?? 0) + 1;
    if (t === s && fx.some((f) => f.do === 'tell')) fail('told about nothing', { e, s });
    const prev = s;
    s = t;
    if (t.kind === 'starting' && prev.kind === 'playing' && shown(t) !== 'playing')
      fail('isPlaying dropped by a wait', { e, prev });
    const hadTake = w.take;
    if (['enginePlayed', 'playerGone'].includes(e.type)) w.takeAt = null;
    for (const f of fx) {
      if (e.type !== 'failed' && AUDIO.includes(f.do) && r() < 0.04) {
        // the player throws
        thrown++;
        send({
          type: 'failed',
          at: f.do === 'start' ? f.from : f.do === 'move' ? f.to : undefined,
          wasActive: prev.kind !== 'stopped',
          error: 'x',
        });
        if (s.kind !== 'stopped' || w.take)
          fail('a failure left something running', { e, prev, s });
        return;
      }
      if (f.do === 'start') {
        audio = 'on';
        position = f.from;
        w.isReady = true;
      }
      if (f.do === 'move') {
        if (audio !== 'on') fail('move of silence', { e, prev });
        position = f.to;
      }
      if (f.do === 'setEnd' && audio !== 'on') fail('setEnd of silence', { e, prev });
      if (f.do === 'pause') audio = 'silent';
      if (f.do === 'silence' || f.do === 'place') {
        if (f.do === 'place' && audio === 'on') fail('place while audible', { e, prev });
        audio = 'silent';
        position = f.at;
      }
      if (f.do === 'endTakes') w.take = false;
      if (f.do === 'tell' && f.what === 'starting') open = true;
      if (f.do === 'tell' && ['playing', 'paused', 'stopped'].includes(f.what)) open = false;
    }
    if (hadTake && !w.take && w.takeAt !== null && s.cursor !== w.takeAt)
      fail('cursor not where the take began', { e, prev, s, at: w.takeAt });
    if (e.type === 'playerReplaced' && s.kind === 'starting') {
      open = true;
      audio = 'silent';
      w.isReady = false;
    }
    if ((s.kind === 'playing') !== (audio === 'on'))
      fail('audio disagrees with state', { e, prev, s, audio });
    if (open !== (s.kind === 'starting')) fail('starting not closed', { e, prev, s });
    if (s.kind === 'stopped' && position !== s.cursor)
      fail('player not at cursor', { e, prev, s, position });
    if (s.kind === 'playing' && s.play.end !== undefined && s.play.end <= position)
      fail('plays past its end', { e, prev, s, position });
    if (w.take && s.kind === 'paused' && prev.kind === 'playing') fail('take paused', e);
  };
  for (let i = 0; i < 25; i++) {
    if (audio === 'on') position = Math.min(position + r(), (s.play.end ?? 99) - 0.001);
    if (r() < 0.1) w.isReady = false; // the audio context was suspended
    const k = pick(types);
    if (k === 'play') send({ type: 'play', from: r() < 0.5 ? undefined : pick(T) });
    else if (k === 'playAnn') {
      const id = pick(['a', 'b']);
      send({
        type: 'play',
        from: w.annotations[id].start,
        end: w.continuous ? undefined : w.annotations[id].end,
        annotation: w.continuous ? null : id,
      });
    } else if (k === 'playSel') {
      if (w.selection) send({ type: 'play', from: w.selection.start, end: w.selection.end });
    } else if (k === 'prepared') {
      if (s.kind === 'starting') {
        w.isReady = true;
        send({ type: 'prepared', request: s.request });
      }
    } else if (k === 'late') {
      const b = s;
      send({ type: 'prepared', request: s.request - 1 });
      if (s !== b) fail('late answer acted', b);
    } else if (k === 'refused')
      send({ type: 'refused', error: 'x', request: s.kind === 'starting' ? s.request : undefined });
    else if (k === 'enginePaused') {
      if (audio === 'on') {
        audio = 'silent';
        send({ type: k });
      } else send({ type: k });
    } else if (k === 'engineStopped') {
      audio = 'silent';
      send({ type: k });
    } else if (k === 'enginePlayed') {
      if (w.isReady || r() < 0.3) {
        w.isReady = true;
        audio = 'on';
        position = pick(T);
        send({ type: k, from: position });
      }
    } else if (k === 'seek') send({ type: 'moveTo', to: pick(T), isSeek: true });
    else if (k === 'select') {
      if (!w.take) {
        const a = pick(T),
          b = pick(T);
        w.selection = { start: Math.min(a, b), end: Math.max(a, b) };
        send({ type: 'moveTo', to: w.selection.start, end: a === b ? undefined : w.selection.end });
      }
    } else if (k === 'annotationsChanged') {
      w.annotations = { ...w.annotations, a: { start: 2, end: pick([2.5, 4, 5]) } };
      send({ type: k });
    } else if (k === 'continuousPlayOn') {
      w.continuous = !w.continuous;
      if (w.continuous) send({ type: k });
    } else if (k === 'playerGone') {
      const mode = pick(['origin', 'here', 'zero']);
      send({ type: k, mode });
    } else if (k === 'take') {
      if (w.take) {
        w.take = false;
        send({ type: 'takesEnded' });
      } else if (s.kind === 'stopped' || s.kind === 'paused') {
        w.take = true;
        w.takeAt = s.cursor;
        send({ type: 'takeBegan' });
      }
    } else send({ type: k });
  }
}
console.log('steps', steps, 'thrown', thrown);
console.log('failures', JSON.stringify(fails, null, 1));
const ev = [...new Set(Object.values(cover).flatMap(Object.keys))];
process.exitCode = Object.keys(fails).length ? 1 : 0;
console.log(
  'uncovered',
  ev.flatMap((e) =>
    ['stopped', 'starting', 'playing', 'paused']
      .filter((k) => !cover[k]?.[e])
      .map((k) => k + '/' + e)
  )
);
