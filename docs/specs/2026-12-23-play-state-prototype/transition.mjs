// throwaway: the table of the design, run
const SAME = 1e-6;
const isSel = (s, a, b) =>
  b !== undefined &&
  s &&
  s.end > s.start &&
  a >= s.start - SAME &&
  a < s.end &&
  Math.abs(b - s.end) < SAME;
const tell = (what, x = {}) => ({ do: 'tell', what, ...x });
const base = (s) => ({ request: s.request });
const plain = (origin) => ({ origin, end: undefined, annotation: null, isSelection: false });
const stopped = (s, cursor) => ({ ...base(s), kind: 'stopped', cursor });
const active = (s) => s.kind !== 'stopped';
export const cursorOf = (s, now) => (s.kind === 'playing' ? now.position : s.cursor);
// what isPlaying / isPaused read
export const shown = (s) => (s.kind === 'starting' ? s.shows : s.kind);
function plan(s, e, from) {
  const n = e.now,
    held = s.kind === 'paused' ? s.play : null;
  if (held?.annotation != null && e.annotation == null && e.end === undefined && !n.take) {
    const a = n.annotations[held.annotation];
    if (a && !n.continuous && from === s.cursor && from >= a.start && from < a.end)
      return { ...held, end: a.end, isSelection: false };
  }
  const isSelection = !n.take && isSel(n.selection, from, e.end);
  return {
    origin: isSelection ? n.selection.start : from,
    end: e.end,
    annotation: e.annotation ?? null,
    isSelection,
  };
}
function begin(s, from, play, now) {
  // start now, following the annotation as it is now
  let p = play;
  if (p.annotation !== null) {
    if (now.continuous && !p.isSelection) p = { ...p, end: undefined, annotation: null };
    else {
      const a = now.annotations[p.annotation];
      const end = a ? a.end : p.end;
      if (end !== p.end && from >= end)
        return [
          stopped(s, p.origin),
          [
            { do: 'silence', at: p.origin },
            ...(now.take ? [{ do: 'endTakes' }] : []),
            tell('stopped'),
          ],
        ];
      p = { ...p, end };
    }
  }
  if (p.end !== undefined && from >= p.end) return halt(s, p.origin, now);
  return [
    { ...base(s), kind: 'playing', cursor: from, play: p },
    [{ do: 'start', from, end: p.end }, tell('playing')],
  ];
}
const halt = (s, at, now, extra = []) => [
  stopped(s, at),
  [{ do: 'silence', at }, ...(now.take ? [{ do: 'endTakes' }] : []), tell('stopped'), ...extra],
];
export function transition(s, e) {
  const n = e.now;
  switch (e.type) {
    case 'play': {
      const from = e.from ?? cursorOf(s, n);
      if (!Number.isFinite(from) || Number.isNaN(e.end ?? 0) || !n.canPlay) return [s, []];
      if (
        n.take &&
        (e.annotation != null ||
          s.kind === 'playing' ||
          s.kind === 'starting' ||
          from !== cursorOf(s, n))
      )
        return [s, []];
      const play = plan(s, e, from),
        next = { ...s, request: s.request + 1 };
      if (n.isReady) return begin(next, from, play, n);
      const shows = shown(s);
      return [
        { request: next.request, kind: 'starting', cursor: from, play, shows },
        [{ do: 'silence', at: from }, { do: 'prepare', request: next.request }, tell('starting')],
      ];
    }
    case 'prepared':
      return s.kind === 'starting' && e.request === s.request
        ? begin(s, s.cursor, s.play, n)
        : [s, []];
    case 'refused': {
      if (e.request !== undefined && !(s.kind === 'starting' && e.request === s.request))
        return [s, []];
      if (s.kind !== 'starting' && s.kind !== 'playing') return [s, []];
      return halt(s, n.take ? s.play.origin : cursorOf(s, n), n, [
        tell('refused', { error: e.error }),
      ]);
    }
    case 'failed': {
      // an effect of the last event threw; `at` is where a start or a move was to go
      const at = s.kind === 'playing' ? (n.take ? s.play.origin : (e.at ?? n.position)) : s.cursor;
      const [t, fx] = halt(s, at, n);
      return [
        t,
        [...fx.filter((x) => x.do !== 'tell' || e.wasActive), tell('refused', { error: e.error })],
      ];
    }
    case 'pause':
    case 'enginePaused':
      if (e.type === 'enginePaused' && s.kind !== 'playing') return [s, []];
      if (n.take) return transition(s, { ...e, type: 'stop' });
      if (s.kind === 'playing')
        return [
          { ...base(s), kind: 'paused', cursor: n.position, play: s.play },
          [...(e.type === 'pause' ? [{ do: 'pause' }] : []), tell('paused')],
        ];
      if (s.kind === 'starting')
        return s.shows === 'stopped'
          ? halt(s, s.cursor, n)
          : [
              { ...base(s), kind: 'paused', cursor: s.cursor, play: s.play },
              [{ do: 'silence', at: s.cursor }, tell('paused')],
            ];
      return [s, []];
    case 'stop':
      if (active(s)) return halt(s, s.play.origin, n);
      return [s, n.take ? [{ do: 'endTakes' }] : []];
    case 'ended':
      return s.kind === 'playing' ? halt(s, s.play.origin, n) : [s, []];
    case 'engineStopped':
      return s.kind === 'playing' || s.kind === 'paused' ? halt(s, s.play.origin, n) : [s, []];
    case 'enginePlayed':
      return [
        {
          request: s.request + 1,
          kind: 'playing',
          cursor: e.from,
          play: plan(s, { now: n }, e.from),
        },
        [tell('playing')],
      ];
    case 'moveTo': {
      // seek, a click, a new selection, a released drag
      if (!Number.isFinite(e.to) || n.take) return [s, []];
      const play = { ...plain(e.to), end: e.end, isSelection: e.end !== undefined };
      const told = e.isSeek ? [tell('seeked')] : [];
      if (s.kind === 'playing')
        return [{ ...s, cursor: e.to, play }, [{ do: 'move', to: e.to, end: e.end }, ...told]];
      if (s.kind === 'starting')
        return [{ ...s, cursor: e.to, play }, [{ do: 'place', at: e.to }, ...told]];
      if (s.kind === 'paused')
        return [{ ...s, cursor: e.to, play: plain(e.to) }, [{ do: 'place', at: e.to }, ...told]];
      return [{ ...s, cursor: e.to }, [{ do: 'place', at: e.to }, ...told]];
    }
    case 'annotationsChanged': {
      if (s.kind === 'stopped' || s.play.annotation === null) return [s, []];
      const id = e.renamed?.[s.play.annotation] ?? s.play.annotation;
      const t = id === s.play.annotation ? s : { ...s, play: { ...s.play, annotation: id } };
      if (t.kind !== 'playing') return [t, []];
      const a = n.annotations[id];
      if (!a || a.end === t.play.end) return [t, []];
      if (n.position >= a.end) return halt(t, t.play.origin, n);
      return [{ ...t, play: { ...t.play, end: a.end } }, [{ do: 'setEnd', end: a.end }]];
    }
    case 'continuousPlayOn':
      if (
        (s.kind !== 'playing' && s.kind !== 'starting') ||
        s.play.annotation === null ||
        s.play.isSelection
      )
        return [s, []];
      return [
        { ...s, play: { ...s.play, annotation: null, end: undefined } },
        s.kind === 'playing' ? [{ do: 'setEnd', end: undefined }] : [],
      ];
    case 'playerReplaced':
      if (s.kind === 'playing')
        return [
          {
            request: s.request + 1,
            kind: 'starting',
            cursor: n.position,
            play: s.play,
            shows: 'playing',
          },
          [{ do: 'prepare', request: s.request + 1 }],
        ];
      if (s.kind === 'starting')
        return [{ ...s, request: s.request + 1 }, [{ do: 'prepare', request: s.request + 1 }]];
      return [s, []];
    case 'playerGone': // mode: 'origin' (dawcore out of the page) | 'here' (MediaElement, same audio) | 'zero' (new audio)
      if (e.mode === 'here') return s.kind === 'playing' ? halt(s, n.position, n) : [s, []];
      if (e.mode === 'zero')
        return active(s) ? halt(s, 0, n) : [{ ...s, cursor: 0 }, [{ do: 'place', at: 0 }]];
      return active(s) ? halt(s, s.play.origin, n) : [s, []];
    case 'takeBegan':
      return s.kind === 'paused' ? [{ ...s, play: plain(s.cursor) }, []] : [s, []];
    case 'takesEnded':
      return s.kind === 'playing' || s.kind === 'starting'
        ? halt(s, s.play.origin, { ...n, take: false })
        : [s, []];
  }
  throw new Error(e.type);
}
