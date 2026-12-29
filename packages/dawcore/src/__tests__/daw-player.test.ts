import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest';
import WaveformData from 'waveform-data';
import { DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/core';
import { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import type { DawPlayerElement } from '../elements/daw-player';
import * as peaksLoader from '../interactions/peaks-loader';
import * as waveformDataUtils from '../workers/waveformDataUtils';

beforeAll(async () => {
  await import('../elements/daw-player');
});

function makePlayer(): DawPlayerElement {
  const el = document.createElement('daw-player') as DawPlayerElement;
  document.body.appendChild(el);
  return el;
}

afterEach(() => {
  document.querySelectorAll('daw-player').forEach((el) => el.remove());
  vi.restoreAllMocks();
});

describe('DawPlayerElement — scaffold', () => {
  it('is registered as a custom element', () => {
    expect(customElements.get('daw-player')).toBeDefined();
  });

  it('uses Shadow DOM', async () => {
    const el = makePlayer();
    await el.updateComplete;
    expect(el.shadowRoot).toBeTruthy();
  });

  it('defaults: the waveHeight of core, timescale false, mono false, barWidth 1, barGap 0, rate 1', () => {
    const el = makePlayer();
    expect(el.waveHeight).toBe(DEFAULT_WAVE_HEIGHT);
    expect(el.timescale).toBe(false);
    expect(el.mono).toBe(false);
    expect(el.barWidth).toBe(1);
    expect(el.barGap).toBe(0);
    expect(el.playbackRate).toBe(1);
  });

  it('reads attributes into properties', async () => {
    const el = makePlayer();
    el.setAttribute('wave-height', '64');
    el.setAttribute('timescale', '');
    el.setAttribute('bar-width', '2');
    await el.updateComplete;
    expect(el.waveHeight).toBe(64);
    expect(el.timescale).toBe(true);
    expect(el.barWidth).toBe(2);
  });

  it('does not clamp playback-rate: the audio element decides (#1185)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = makePlayer();
    el.playbackRate = 8;
    expect(el.playbackRate).toBe(8);
    el.playbackRate = 0.1;
    expect(el.playbackRate).toBe(0.1);
    expect(warn).not.toHaveBeenCalled();
  });
});

class MockAudio extends EventTarget {
  currentTime = 0;
  duration = 120;
  paused = true;
  ended = false;
  playbackRate = 1;
  volume = 1;
  muted = false;
  preservesPitch = true;
  preload = '';
  src = '';
  constructor(source?: string) {
    super();
    if (source) this.src = source;
  }
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  load() {
    this.playbackRate = 1; // model the HTML load-algorithm reset
  }
}

describe('DawPlayerElement — playback wiring', () => {
  let OriginalAudio: typeof Audio;
  beforeAll(() => {
    OriginalAudio = globalThis.Audio;
    // @ts-expect-error test double
    globalThis.Audio = MockAudio;
  });

  afterAll(() => {
    globalThis.Audio = OriginalAudio;
  });

  function loaded(): DawPlayerElement {
    const el = makePlayer();
    el.src = 'episode.mp3';
    return el;
  }

  it('exposes the underlying audio element after src is set', async () => {
    const el = loaded();
    await el.updateComplete;
    expect(el.audioElement).toBeInstanceOf(MockAudio);
  });

  it('play()/pause()/stop() drive the engine', async () => {
    const el = loaded();
    await el.updateComplete;
    el.play();
    expect(el.isPlaying).toBe(true);
    el.pause();
    expect(el.isPlaying).toBe(false);
    el.stop();
    expect(el.audioElement!.currentTime).toBe(0);
  });

  it('isPaused: true after a pause of a play, false after stop() and at the end (#726)', async () => {
    const el = loaded();
    await el.updateComplete;
    const audio = el.audioElement! as unknown as MockAudio;
    expect(el.isPaused).toBe(false);
    el.play();
    audio.dispatchEvent(new Event('play'));
    expect(el.isPaused).toBe(false);
    el.pause();
    audio.dispatchEvent(new Event('pause'));
    expect(el.isPaused).toBe(true);
    el.stop();
    // The media element's pause event of the stop arrives later, as a task.
    audio.dispatchEvent(new Event('pause'));
    expect(el.isPaused).toBe(false);

    el.play();
    audio.dispatchEvent(new Event('play'));
    audio.paused = true;
    audio.ended = true;
    audio.dispatchEvent(new Event('pause'));
    audio.dispatchEvent(new Event('ended'));
    expect(el.isPaused).toBe(false);
  });

  it.each([
    ['playing', false],
    ['paused', true],
  ])(
    'a reparent while %s: one daw-stop, then neither playing nor paused (#726)',
    async (_label, pause) => {
      const el = loaded();
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      el.play();
      audio.dispatchEvent(new Event('play'));
      if (pause) {
        el.pause();
        audio.dispatchEvent(new Event('pause'));
      }
      const stops = vi.fn();
      el.addEventListener('daw-stop', stops);
      el.remove();
      document.body.appendChild(el);
      await el.updateComplete;
      expect(stops).toHaveBeenCalledTimes(1);
      expect(el.isPlaying).toBe(false);
      expect(el.isPaused).toBe(false);
    }
  );

  // A move in one call (`append`, `insertBefore`, `moveBefore` of a player
  // already in the page) runs disconnectedCallback after the insertion, while
  // isConnected is true; happy-dom runs it before, so the order is called
  // directly.
  it.each([
    ['playing', false],
    ['paused', true],
  ])(
    'moved in one call while %s (disconnect runs while connected): one daw-stop, stopped inside it (#726)',
    async (_label, pause) => {
      const el = loaded();
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      el.play();
      audio.dispatchEvent(new Event('play'));
      if (pause) {
        el.pause();
        audio.dispatchEvent(new Event('pause'));
      }
      const seen: Array<[boolean, boolean]> = [];
      el.addEventListener('daw-stop', () => seen.push([el.isPlaying, el.isPaused]));
      el.disconnectedCallback();
      el.connectedCallback();
      await el.updateComplete;
      expect(seen).toEqual([[false, false]]);
    }
  );

  it('a removal while paused sends daw-stop; a removal after stop() sends nothing (#726)', async () => {
    const el = loaded();
    await el.updateComplete;
    const audio = el.audioElement! as unknown as MockAudio;
    const stops = vi.fn();
    el.addEventListener('daw-stop', stops);
    el.play();
    audio.dispatchEvent(new Event('play'));
    el.pause();
    audio.dispatchEvent(new Event('pause'));
    el.remove();
    expect(stops).toHaveBeenCalledTimes(1);

    document.body.appendChild(el);
    await el.updateComplete;
    const again = el.audioElement! as unknown as MockAudio;
    el.play();
    again.dispatchEvent(new Event('play'));
    el.stop();
    expect(stops).toHaveBeenCalledTimes(2);
    el.remove();
    expect(stops).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['playing', false],
    ['paused', true],
  ])(
    'a new src while %s: one daw-stop, then neither playing nor paused (#726)',
    async (_label, pause) => {
      const el = loaded();
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      el.play();
      audio.dispatchEvent(new Event('play'));
      if (pause) {
        el.pause();
        audio.dispatchEvent(new Event('pause'));
      }
      const stops = vi.fn();
      el.addEventListener('daw-stop', stops);
      el.src = 'other.mp3';
      await el.updateComplete;
      expect(stops).toHaveBeenCalledTimes(1);
      expect(el.isPlaying).toBe(false);
      expect(el.isPaused).toBe(false);
    }
  );

  it.each([
    ['emptied while playing', false, (el: DawPlayerElement) => (el.src = '')],
    ['emptied while paused', true, (el: DawPlayerElement) => (el.src = '')],
    [
      'attribute set empty while playing',
      false,
      (el: DawPlayerElement) => el.setAttribute('src', ''),
    ],
  ])(
    'src %s: the audio is emptied, one daw-stop, neither playing nor paused, playhead at 0 (#1124)',
    async (_label, pause, empty) => {
      const el = makePlayer();
      el.setAttribute('src', 'episode.mp3');
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      el.play();
      audio.dispatchEvent(new Event('play'));
      audio.currentTime = 30;
      if (pause) {
        el.pause();
        audio.dispatchEvent(new Event('pause'));
      }
      const stops = vi.fn();
      el.addEventListener('daw-stop', stops);
      const playhead = el.shadowRoot!.querySelector('daw-playhead')!;
      const setPosition = vi.spyOn(playhead, 'setPosition');
      empty(el);
      await el.updateComplete;
      expect(audio.src).toBe('');
      expect(audio.paused).toBe(true);
      expect(stops).toHaveBeenCalledTimes(1);
      expect(el.isPlaying).toBe(false);
      expect(el.isPaused).toBe(false);
      expect(setPosition).toHaveBeenLastCalledWith(0);
    }
  );

  it('an emptied src that fails to load is reported as any failed src: daw-error, no daw-ready (#1124)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = loaded();
    el.timescale = true;
    await el.updateComplete;
    const audio = el.audioElement! as unknown as MockAudio;
    audio.dispatchEvent(new Event('loadedmetadata'));
    await el.updateComplete;
    const ruler = el.shadowRoot!.querySelector('daw-ruler') as unknown as { duration: number };
    expect(ruler.duration).toBe(120);
    const errors = vi.fn();
    const ready = vi.fn();
    el.addEventListener('daw-error', errors);
    el.addEventListener('daw-ready', ready);
    el.src = '';
    await el.updateComplete;
    audio.duration = NaN; // a real element has no length without a source
    expect(audio.src).toBe('');
    audio.dispatchEvent(new Event('error'));
    await el.updateComplete;
    expect(errors).toHaveBeenCalledTimes(1);
    expect(errors.mock.calls[0][0].detail.operation).toBe('load');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('failed to load src'));
    expect(ready).not.toHaveBeenCalled();
    expect(el.duration).toBe(0);
    // The ruler reads the failed load's length, not the old audio's.
    expect(ruler.duration).toBe(0);
  });

  it('a player that never had a src loads nothing (#1124)', async () => {
    const errors = vi.fn();
    const el = document.createElement('daw-player') as DawPlayerElement;
    el.addEventListener('daw-error', errors);
    document.body.appendChild(el);
    await el.updateComplete;
    expect(el.audioElement).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it.each([
    ['the attribute removed', false, (el: DawPlayerElement) => el.removeAttribute('src')],
    [
      'the attribute removed while paused',
      true,
      (el: DawPlayerElement) => el.removeAttribute('src'),
    ],
    [
      'set to null from script',
      false,
      (el: DawPlayerElement) => ((el as { src: unknown }).src = null),
    ],
    [
      'set to undefined from script',
      false,
      (el: DawPlayerElement) => ((el as { src: unknown }).src = undefined),
    ],
  ])(
    'src %s changes nothing, as on <audio>: the audio plays on, no event, no load (#1124)',
    async (_label, pause, remove) => {
      const el = makePlayer();
      el.setAttribute('src', 'episode.mp3');
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      el.play();
      audio.dispatchEvent(new Event('play'));
      if (pause) {
        el.pause();
        audio.dispatchEvent(new Event('pause'));
      }
      const load = vi.spyOn(audio, 'load');
      const seen: string[] = [];
      for (const name of ['daw-stop', 'daw-error', 'daw-pause'])
        el.addEventListener(name, () => seen.push(name));
      remove(el);
      await el.updateComplete;
      expect(load).not.toHaveBeenCalled();
      expect(audio.src).toBe('episode.mp3');
      expect(seen).toEqual([]);
      expect(el.isPlaying).toBe(!pause);
      expect(el.isPaused).toBe(pause);
      // A new src after it loads as usual.
      el.src = 'other.mp3';
      await el.updateComplete;
      expect(audio.src).toBe('other.mp3');
      expect(seen).toEqual(['daw-stop']);
    }
  );

  it.each([
    ['playing', false],
    ['paused', true],
  ])(
    'a removed src, then a move while %s: the player keeps its audio and plays it, as <audio> does (#1124)',
    async (_label, pause) => {
      const el = makePlayer();
      el.setAttribute('src', 'episode.mp3'); // an attribute, for removeAttribute to remove
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      el.play();
      audio.dispatchEvent(new Event('play'));
      if (pause) {
        el.pause();
        audio.dispatchEvent(new Event('pause'));
      }
      el.removeAttribute('src');
      await el.updateComplete;
      const seen: string[] = [];
      for (const name of ['daw-stop', 'daw-error'])
        el.addEventListener(name, () => seen.push(name));
      document.body.appendChild(el); // a reparent: disconnect and connect
      await el.updateComplete;
      expect(seen).toEqual(['daw-stop']);
      const moved = el.audioElement as unknown as MockAudio | null;
      expect(moved?.src).toBe('episode.mp3');
      el.play();
      moved!.dispatchEvent(new Event('play'));
      expect(el.isPlaying).toBe(true);
      expect(moved!.paused).toBe(false);
    }
  );

  it('a removed src, then out of the page and back later: the audio is loaded again (#1124)', async () => {
    const el = makePlayer();
    el.setAttribute('src', 'episode.mp3'); // an attribute, for removeAttribute to remove
    await el.updateComplete;
    el.removeAttribute('src');
    await el.updateComplete;
    el.remove();
    await new Promise((r) => setTimeout(r, 0));
    document.body.appendChild(el);
    await el.updateComplete;
    expect((el.audioElement as unknown as MockAudio | null)?.src).toBe('episode.mp3');
  });

  it('a removed src, then two moves: the audio is still kept and plays (#1124)', async () => {
    const el = makePlayer();
    el.setAttribute('src', 'episode.mp3');
    await el.updateComplete;
    el.removeAttribute('src');
    await el.updateComplete;
    document.body.appendChild(el);
    await el.updateComplete;
    document.body.appendChild(el);
    await el.updateComplete;
    const moved = el.audioElement as unknown as MockAudio | null;
    expect(moved?.src).toBe('episode.mp3');
    el.play();
    moved!.dispatchEvent(new Event('play'));
    expect(el.isPlaying).toBe(true);
  });

  it('a src set and a move in the same task load the source once (#1276)', async () => {
    const el = makePlayer();
    await el.updateComplete;
    const setSource = vi.spyOn(MediaElementPlayout.prototype, 'setSource');
    el.src = 'episode.mp3';
    el.remove();
    document.body.appendChild(el); // a move, before the src set's update runs
    await el.updateComplete;
    expect(setSource).toHaveBeenCalledTimes(1);
    expect((el.audioElement as unknown as MockAudio).src).toBe('episode.mp3');
  });

  it.each([
    ['a new value', 'episode.mp3'],
    ['the failed value again', 'missing.mp3'],
  ])(
    'after a failed load, a src set of %s and a move in the same task load it once (#1276)',
    async (_label, next) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = makePlayer();
      el.src = 'missing.mp3';
      await el.updateComplete;
      (el.audioElement as unknown as MockAudio).dispatchEvent(new Event('error')); // the 404
      const setSource = vi.spyOn(MediaElementPlayout.prototype, 'setSource');
      el.src = next;
      document.body.appendChild(el); // a move: the rebuild loads nothing for a failed source
      await el.updateComplete;
      expect(setSource).toHaveBeenCalledTimes(1);
      expect((el.audioElement as unknown as MockAudio).src).toBe(next);
    }
  );

  it('a src set by a daw-stop listener while a new src stops the play is loaded after it (#1276)', async () => {
    const el = loaded();
    await el.updateComplete;
    const audio = el.audioElement! as unknown as MockAudio;
    el.play();
    audio.dispatchEvent(new Event('play'));
    el.addEventListener('daw-stop', () => (el.src = 'x.mp3'), { once: true });
    const setSource = vi.spyOn(MediaElementPlayout.prototype, 'setSource');
    el.src = 'b.mp3';
    await el.updateComplete;
    await el.updateComplete; // the listener's set schedules a second update
    expect(setSource.mock.calls.map(([arg]) => arg.source)).toEqual(['b.mp3', 'x.mp3']);
    expect((el.audioElement as unknown as MockAudio).src).toBe('x.mp3');
  });

  describe('after a failed load, a move does not load or report again, as on <audio> (#1124)', () => {
    async function failed(removeAttribute: boolean) {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = makePlayer();
      el.setAttribute('src', 'missing.mp3');
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      audio.dispatchEvent(new Event('error')); // the 404
      if (removeAttribute) {
        el.removeAttribute('src');
        await el.updateComplete;
      }
      const seen: Array<[string, unknown]> = [];
      for (const name of ['daw-error', 'daw-ready'])
        el.addEventListener(name, (e) => seen.push([name, (e as CustomEvent).detail]));
      const built: string[] = [];
      const Mock = globalThis.Audio;
      globalThis.Audio = function (source?: string) {
        built.push(source ?? '');
        return new Mock(source);
      } as unknown as typeof Audio;
      try {
        document.body.appendChild(el); // a reparent
        await el.updateComplete;
      } finally {
        globalThis.Audio = Mock;
      }
      return { el, seen, built };
    }

    it.each([
      ['the attribute still set', false],
      ['the attribute removed', true],
    ])('%s: no load and no daw-error', async (_label, remove) => {
      const { el, seen, built } = await failed(remove);
      expect(built).toEqual([]);
      expect(seen).toEqual([]);
      expect(el.audioElement).toBeNull();
    });

    it('a play then is refused as on <audio>: daw-error play with a NotSupportedError, nothing plays', async () => {
      const { el, seen } = await failed(false);
      el.play();
      expect(seen).toHaveLength(1);
      const [name, detail] = seen[0] as [string, { operation: string; error: DOMException }];
      expect(name).toBe('daw-error');
      expect(detail.operation).toBe('play');
      expect(detail.error.name).toBe('NotSupportedError');
      expect(el.isPlaying).toBe(false);
    });

    it('src = undefined keeps the failure: a move loads nothing, no daw-error', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = makePlayer();
      el.setAttribute('src', 'missing.mp3');
      await el.updateComplete;
      (el.audioElement as unknown as MockAudio).dispatchEvent(new Event('error'));
      el.src = undefined as unknown as string;
      await el.updateComplete;
      const errors = vi.fn();
      el.addEventListener('daw-error', errors);
      document.body.appendChild(el); // a reparent
      await el.updateComplete;
      expect(el.audioElement).toBeNull();
      expect(errors).not.toHaveBeenCalled();
    });

    it('a play then sends exactly one event and plays nothing', async () => {
      const { el } = await failed(false);
      const warn = vi.mocked(console.warn);
      warn.mockClear();
      const events: string[] = [];
      for (const name of ['daw-error', 'daw-play', 'daw-stop', 'daw-pause', 'daw-ready'])
        el.addEventListener(name, () => events.push(name));
      el.play();
      await new Promise((r) => setTimeout(r, 0));
      expect(events).toEqual(['daw-error']);
      expect(el.isPlaying).toBe(false);
      expect(el.audioElement).toBeNull();
      // Only the player's own warning: the engine is not asked to play.
      expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
        expect.stringContaining('[dawcore] <daw-player> play() failed'),
      ]);
    });

    it('a play before the move is refused as the audio element refuses it: daw-error with a NotSupportedError', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = makePlayer();
      el.setAttribute('src', 'missing.mp3');
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      audio.dispatchEvent(new Event('error'));
      // As a browser leaves an element whose source it cannot play.
      Object.assign(audio, { error: { code: 4 } });
      const errors: unknown[] = [];
      el.addEventListener('daw-error', (e) => errors.push((e as CustomEvent).detail));
      el.play();
      expect(errors).toEqual([
        { operation: 'play', error: expect.objectContaining({ name: 'NotSupportedError' }) },
      ]);
    });

    async function failedThenOut(): Promise<DawPlayerElement> {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = makePlayer();
      el.setAttribute('src', 'missing.mp3');
      await el.updateComplete;
      (el.audioElement as unknown as MockAudio).dispatchEvent(new Event('error'));
      el.remove();
      return el;
    }

    it('a failed src, out of the page, a new src set there, back: the new src loads and plays', async () => {
      const el = await failedThenOut();
      el.src = 'good.mp3';
      await el.updateComplete;
      document.body.appendChild(el);
      await el.updateComplete;
      const audio = el.audioElement as unknown as MockAudio | null;
      expect(audio?.src).toBe('good.mp3');
      const errors = vi.fn();
      el.addEventListener('daw-error', errors);
      el.play();
      audio!.dispatchEvent(new Event('play'));
      expect(el.isPlaying).toBe(true);
      expect(errors).not.toHaveBeenCalled();
    });

    it('a failed src, out of the page, the same src removed and set again there, back: loaded again, as <audio> starts a new load', async () => {
      const el = await failedThenOut();
      el.removeAttribute('src');
      await el.updateComplete;
      el.setAttribute('src', 'missing.mp3');
      await el.updateComplete;
      document.body.appendChild(el);
      await el.updateComplete;
      expect((el.audioElement as unknown as MockAudio | null)?.src).toBe('missing.mp3');
    });

    it('a failed src, out of the page, the attribute removed there, back: nothing loads', async () => {
      const el = await failedThenOut();
      el.removeAttribute('src');
      await el.updateComplete;
      document.body.appendChild(el);
      await el.updateComplete;
      expect(el.audioElement).toBeNull();
    });

    it.each([
      ['a new src', 'other.mp3'],
      ['the same src set again', 'missing.mp3'],
    ])('%s after it loads as usual', async (_label, next) => {
      const { el } = await failed(false);
      el.removeAttribute('src');
      await el.updateComplete;
      el.setAttribute('src', next);
      await el.updateComplete;
      expect((el.audioElement as unknown as MockAudio | null)?.src).toBe(next);
      // A play of it plays: the failure was the old source's.
      const audio = el.audioElement as unknown as MockAudio;
      el.play();
      audio.dispatchEvent(new Event('play'));
      expect(el.isPlaying).toBe(true);
      // The failure was the old source's: a move loads the new one again.
      document.body.appendChild(el);
      await el.updateComplete;
      expect((el.audioElement as unknown as MockAudio | null)?.src).toBe(next);
    });
  });

  it.each([
    ['a failed', true],
    ['a good', false],
  ])(
    '%s src, out of the page, a new src, then removed, back: the new src loads (one daw-error in all)',
    async (_label, oldFails) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = makePlayer();
      el.setAttribute('src', 'old.mp3');
      await el.updateComplete;
      const errors = vi.fn();
      el.addEventListener('daw-error', errors);
      if (oldFails) (el.audioElement as unknown as MockAudio).dispatchEvent(new Event('error'));
      el.remove();
      el.setAttribute('src', 'new.mp3');
      await el.updateComplete;
      el.removeAttribute('src');
      await el.updateComplete;
      document.body.appendChild(el);
      await el.updateComplete;
      const audio = el.audioElement as unknown as MockAudio;
      expect(audio.src).toBe('new.mp3');
      const ready = vi.fn();
      el.addEventListener('daw-ready', ready);
      audio.dispatchEvent(new Event('loadedmetadata'));
      expect(ready).toHaveBeenCalledTimes(1);
      expect(errors).toHaveBeenCalledTimes(oldFails ? 1 : 0);
    }
  );

  it.each([
    ['a failed', true],
    ['a good', false],
  ])(
    '%s src, out of the page, a new src and its removal in one task, back: only the removal is seen; the old source is kept, a failed one not loaded again',
    async (_label, oldFails) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = makePlayer();
      el.setAttribute('src', 'old.mp3');
      await el.updateComplete;
      const errors = vi.fn();
      el.addEventListener('daw-error', errors);
      if (oldFails) (el.audioElement as unknown as MockAudio).dispatchEvent(new Event('error'));
      el.remove();
      el.setAttribute('src', 'new.mp3');
      el.removeAttribute('src'); // one update: src null
      await el.updateComplete;
      document.body.appendChild(el);
      await el.updateComplete;
      const audio = el.audioElement as unknown as MockAudio | null;
      expect(audio?.src ?? null).toBe(oldFails ? null : 'old.mp3');
      expect(errors).toHaveBeenCalledTimes(oldFails ? 1 : 0);
    }
  );

  it('an emptied src that was reported, then a move: no load, no second daw-error (#1124)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = loaded();
    await el.updateComplete;
    el.src = '';
    await el.updateComplete;
    (el.audioElement as unknown as MockAudio).dispatchEvent(new Event('error'));
    const errors = vi.fn();
    el.addEventListener('daw-error', errors);
    document.body.appendChild(el);
    await el.updateComplete;
    expect(el.audioElement).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it('an emptied src moved before its error arrives: loaded once on the new engine, reported once; play() then sends daw-error play (#1124)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = loaded();
    await el.updateComplete;
    const before = el.audioElement as unknown as MockAudio;
    el.src = '';
    await el.updateComplete;
    const errors: string[] = [];
    el.addEventListener('daw-error', (e) => errors.push((e as CustomEvent).detail.operation));
    document.body.appendChild(el); // the error has not arrived
    await el.updateComplete;
    before.dispatchEvent(new Event('error')); // to the disposed engine: not heard
    const after = el.audioElement as unknown as MockAudio;
    expect(after).not.toBe(before);
    expect(after.src).toBe('');
    after.dispatchEvent(new Event('error'));
    expect(errors).toEqual(['load']);
    // A second move does not load it again.
    document.body.appendChild(el);
    await el.updateComplete;
    expect(el.audioElement).toBeNull();
    el.play();
    expect(errors).toEqual(['load', 'play']);
  });

  it('an empty src set in the same task as a move of a playing player: daw-stop from the move, then the empty src loads and fails (#1124)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = loaded();
    await el.updateComplete;
    const audio = el.audioElement! as unknown as MockAudio;
    el.play();
    audio.dispatchEvent(new Event('play'));
    const seen: string[] = [];
    for (const name of ['daw-stop', 'daw-error']) el.addEventListener(name, () => seen.push(name));
    el.src = '';
    document.body.appendChild(el); // a reparent: disconnect and connect
    await el.updateComplete;
    const fresh = el.audioElement as unknown as MockAudio;
    expect(fresh).not.toBe(audio);
    fresh.dispatchEvent(new Event('error'));
    expect(seen).toEqual(['daw-stop', 'daw-error']);
  });

  describe('a first src of "" is reported as <audio src=""> is (#1124)', () => {
    function withMarkup(html: string): DawPlayerElement {
      const host = document.createElement('div');
      host.innerHTML = html;
      document.body.appendChild(host);
      return host.querySelector('daw-player') as DawPlayerElement;
    }

    it.each([
      ['src="" in the markup', () => withMarkup('<daw-player src=""></daw-player>')],
      [
        "src = '' on a player that never loaded",
        () => {
          const el = makePlayer();
          el.src = '';
          return el;
        },
      ],
    ])('%s: loaded once, one daw-error load', async (_label, make) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const built: string[] = [];
      const Mock = globalThis.Audio;
      globalThis.Audio = function (source?: string) {
        built.push(source ?? '');
        return new Mock(source);
      } as unknown as typeof Audio;
      let el: DawPlayerElement;
      try {
        el = make();
        await el.updateComplete;
      } finally {
        globalThis.Audio = Mock;
      }
      const errors: unknown[] = [];
      el.addEventListener('daw-error', (e) => errors.push((e as CustomEvent).detail.operation));
      expect(built).toEqual(['']);
      (el.audioElement as unknown as MockAudio).dispatchEvent(new Event('error'));
      expect(errors).toEqual(['load']);
    });

    it('src="" then a move: no load and no second daw-error', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = withMarkup('<daw-player src=""></daw-player>');
      await el.updateComplete;
      (el.audioElement as unknown as MockAudio).dispatchEvent(new Event('error'));
      const errors = vi.fn();
      el.addEventListener('daw-error', errors);
      document.body.appendChild(el); // a move
      await el.updateComplete;
      expect(el.audioElement).toBeNull();
      expect(errors).not.toHaveBeenCalled();
    });

    it('src="" then a move before its error arrives: loaded on the new engine, reported once; play() sends daw-error play', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = withMarkup('<daw-player src=""></daw-player>');
      await el.updateComplete;
      const errors: string[] = [];
      el.addEventListener('daw-error', (e) => errors.push((e as CustomEvent).detail.operation));
      document.body.appendChild(el); // a move
      await el.updateComplete;
      const after = el.audioElement as unknown as MockAudio;
      expect(after.src).toBe('');
      after.dispatchEvent(new Event('error'));
      expect(errors).toEqual(['load']);
      const refusal = new DOMException(
        'The element has no supported sources.',
        'NotSupportedError'
      );
      after.play = () => Promise.reject(refusal);
      el.play();
      await vi.waitFor(() => expect(errors).toEqual(['load', 'play']));
    });

    it('src="" then play(): the audio element refuses it (NotSupportedError), reported as daw-error play', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = withMarkup('<daw-player src=""></daw-player>');
      await el.updateComplete;
      const audio = el.audioElement as unknown as MockAudio;
      audio.dispatchEvent(new Event('error'));
      Object.assign(audio, { error: { code: 4 } });
      const seen: unknown[] = [];
      for (const name of ['daw-error', 'daw-play', 'daw-stop'])
        el.addEventListener(name, (e) => seen.push([name, (e as CustomEvent).detail]));
      el.play();
      await new Promise((r) => setTimeout(r, 0));
      const error = expect.objectContaining({ name: 'NotSupportedError' });
      expect(seen).toEqual([['daw-error', { operation: 'play', error }]]);
    });

    it('a player given no src at all loads nothing and reports nothing, also after a move', async () => {
      const errors = vi.fn();
      const el = withMarkup('<daw-player></daw-player>');
      el.addEventListener('daw-error', errors);
      await el.updateComplete;
      document.body.appendChild(el);
      await el.updateComplete;
      expect(el.audioElement).toBeNull();
      expect(errors).not.toHaveBeenCalled();
    });
  });

  it('an empty src set again loads again and fails again, as on <audio>; a removal between them changes nothing (#1124)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = makePlayer();
    el.setAttribute('src', 'episode.mp3');
    await el.updateComplete;
    const audio = el.audioElement! as unknown as MockAudio;
    const load = vi.spyOn(audio, 'load');
    const errors: unknown[] = [];
    el.addEventListener('daw-error', (e) => errors.push((e as CustomEvent).detail.operation));
    el.src = '';
    await el.updateComplete;
    audio.dispatchEvent(new Event('error'));
    expect(load).toHaveBeenCalledTimes(1);
    el.removeAttribute('src'); // '' to null: nothing
    await el.updateComplete;
    expect(load).toHaveBeenCalledTimes(1);
    el.src = '';
    await el.updateComplete;
    audio.dispatchEvent(new Event('error'));
    expect(load).toHaveBeenCalledTimes(2);
    expect(errors).toEqual(['load', 'load']);
  });

  describe('setting src to the value it has starts a new load, as on <audio> (#1124)', () => {
    it.each([
      ['the attribute', (el: DawPlayerElement) => el.setAttribute('src', 'missing.mp3')],
      ['the property', (el: DawPlayerElement) => (el.src = 'missing.mp3')],
    ])(
      'after a failed load, through %s: loaded again, a fresh daw-error, then ready when it loads',
      async (_label, setAgain) => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const el = makePlayer();
        el.setAttribute('src', 'missing.mp3');
        await el.updateComplete;
        const audio = el.audioElement! as unknown as MockAudio;
        audio.dispatchEvent(new Event('error'));
        const load = vi.spyOn(audio, 'load');
        const seen: string[] = [];
        for (const name of ['daw-error', 'daw-ready', 'daw-stop'])
          el.addEventListener(name, () => seen.push(name));
        setAgain(el);
        await el.updateComplete;
        expect(load).toHaveBeenCalledTimes(1);
        audio.dispatchEvent(new Event('error'));
        setAgain(el);
        await el.updateComplete;
        expect(load).toHaveBeenCalledTimes(2);
        audio.dispatchEvent(new Event('loadedmetadata')); // the server is back
        expect(seen).toEqual(['daw-error', 'daw-ready']);
        const errors = vi.fn();
        el.addEventListener('daw-error', errors);
        el.play();
        audio.dispatchEvent(new Event('play'));
        expect(el.isPlaying).toBe(true);
        expect(errors).not.toHaveBeenCalled();
      }
    );

    it('on an idle loaded player: the source loads again, daw-ready, no daw-stop', async () => {
      const el = makePlayer();
      el.setAttribute('src', 'episode.mp3');
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      audio.dispatchEvent(new Event('loadedmetadata'));
      const load = vi.spyOn(audio, 'load');
      const seen: string[] = [];
      for (const name of ['daw-stop', 'daw-ready', 'daw-error'])
        el.addEventListener(name, () => seen.push(name));
      el.src = 'episode.mp3';
      await el.updateComplete;
      expect(load).toHaveBeenCalledTimes(1);
      audio.dispatchEvent(new Event('loadedmetadata'));
      expect(seen).toEqual(['daw-ready']);
    });

    it('on a playing source: the play ends (daw-stop), the source loads again, daw-ready', async () => {
      const el = makePlayer();
      el.setAttribute('src', 'episode.mp3');
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      audio.dispatchEvent(new Event('loadedmetadata'));
      el.play();
      audio.dispatchEvent(new Event('play'));
      const load = vi.spyOn(audio, 'load');
      const seen: string[] = [];
      for (const name of ['daw-stop', 'daw-ready', 'daw-pause', 'daw-error'])
        el.addEventListener(name, () => seen.push(name));
      el.setAttribute('src', 'episode.mp3');
      await el.updateComplete;
      expect(load).toHaveBeenCalledTimes(1);
      expect(el.isPlaying).toBe(false);
      audio.dispatchEvent(new Event('loadedmetadata'));
      expect(seen).toEqual(['daw-stop', 'daw-ready']);
    });

    it.each([
      ['null', null],
      ['undefined', undefined],
    ])('src set to %s twice changes nothing: no load, no event', async (_label, value) => {
      const el = makePlayer();
      el.setAttribute('src', 'episode.mp3');
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      el.play();
      audio.dispatchEvent(new Event('play'));
      const load = vi.spyOn(audio, 'load');
      const seen: string[] = [];
      for (const name of ['daw-stop', 'daw-ready', 'daw-pause', 'daw-error'])
        el.addEventListener(name, () => seen.push(name));
      for (let i = 0; i < 2; i++) {
        el.src = value as unknown as string;
        await el.updateComplete;
      }
      expect(load).not.toHaveBeenCalled();
      expect(seen).toEqual([]);
      expect(el.isPlaying).toBe(true);
    });

    it.each([
      ['the attribute', (el: DawPlayerElement) => el.setAttribute('src', 'episode.mp3')],
      ['the property', (el: DawPlayerElement) => (el.src = 'episode.mp3')],
    ])('a src set through %s before the player enters the page loads once', async (_label, set) => {
      const built: string[] = [];
      const Mock = globalThis.Audio;
      globalThis.Audio = function (source?: string) {
        built.push(source ?? '');
        return new Mock(source);
      } as unknown as typeof Audio;
      const load = vi.spyOn(MockAudio.prototype, 'load');
      try {
        const el = document.createElement('daw-player') as DawPlayerElement;
        set(el);
        document.body.appendChild(el);
        await el.updateComplete;
        await el.updateComplete;
        expect((el.audioElement as unknown as MockAudio).src).toBe('episode.mp3');
        // One element built for the source, and no load() of it again.
        expect(built).toEqual(['episode.mp3']);
        expect(load).not.toHaveBeenCalled();
      } finally {
        globalThis.Audio = Mock;
      }
    });
  });

  it.each([
    ['emptied', ''],
    ['given a new src', 'other.mp3'],
  ])(
    'a src %s while out of the page builds nothing on the disposed engine; the reconnect loads the src it has, the empty one too (#1124)',
    async (_label, next) => {
      const errors = vi.fn();
      const el = makePlayer();
      el.addEventListener('daw-error', errors);
      el.src = 'episode.mp3';
      await el.updateComplete;
      const before = el.audioElement! as unknown as MockAudio;
      el.remove();
      const load = vi.spyOn(before, 'load');
      const built: string[] = [];
      const Mock = globalThis.Audio;
      // A test double that records what is built (a constructor that
      // returns an object makes `new` give that object).
      globalThis.Audio = function (source?: string) {
        built.push(source ?? '');
        return new Mock(source);
      } as unknown as typeof Audio;
      try {
        el.src = next;
        await el.updateComplete;
      } finally {
        globalThis.Audio = Mock;
      }
      expect(load).not.toHaveBeenCalled();
      expect(built).toEqual([]);
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      document.body.appendChild(el);
      await el.updateComplete;
      const after = el.audioElement as unknown as MockAudio;
      expect(after).not.toBe(before);
      expect(after.src).toBe(next);
      expect(errors).not.toHaveBeenCalled();
      // The empty src fails on the new engine, reported once, as an
      // `<audio>` runs the load of a src set out of the document.
      if (!next) {
        after.dispatchEvent(new Event('error'));
        expect(errors).toHaveBeenCalledTimes(1);
      }
    }
  );

  it('stop() sends daw-stop only: the pause event of the stop that arrives later sends no daw-pause (#1124)', async () => {
    const el = loaded();
    await el.updateComplete;
    const audio = el.audioElement! as unknown as MockAudio;
    const seen: string[] = [];
    for (const name of ['daw-stop', 'daw-pause']) el.addEventListener(name, () => seen.push(name));
    el.play();
    audio.dispatchEvent(new Event('play'));
    el.stop();
    audio.dispatchEvent(new Event('pause'));
    expect(seen).toEqual(['daw-stop']);
    // A pause while playing still sends daw-pause.
    el.play();
    audio.dispatchEvent(new Event('play'));
    el.pause();
    audio.dispatchEvent(new Event('pause'));
    expect(seen).toEqual(['daw-stop', 'daw-pause']);
  });

  it('a new src while playing sends daw-stop and no daw-pause for the pause event that follows (#1124)', async () => {
    const el = loaded();
    await el.updateComplete;
    const audio = el.audioElement! as unknown as MockAudio;
    const seen: string[] = [];
    for (const name of ['daw-stop', 'daw-pause']) el.addEventListener(name, () => seen.push(name));
    el.play();
    audio.dispatchEvent(new Event('play'));
    el.src = 'other.mp3';
    await el.updateComplete;
    audio.dispatchEvent(new Event('pause'));
    expect(seen).toEqual(['daw-stop']);
  });

  describe('a refused play (#1124)', () => {
    function refusing(audio: MockAudio, name: string): DOMException {
      const refusal = new DOMException('refused', name);
      audio.play = () => Promise.reject(refusal);
      return refusal;
    }

    it('is reported as daw-error with operation play and the browser error; nothing plays', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = loaded();
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      const refusal = refusing(audio, 'NotAllowedError');
      const seen: Array<[string, unknown]> = [];
      for (const name of ['daw-play', 'daw-stop', 'daw-error'])
        el.addEventListener(name, (e) => seen.push([name, (e as CustomEvent).detail]));
      el.play();
      await vi.waitFor(() => expect(seen).toHaveLength(3));
      expect(seen).toEqual([
        ['daw-play', null],
        ['daw-stop', null],
        ['daw-error', { operation: 'play', error: refusal }],
      ]);
      expect(el.isPlaying).toBe(false);
      expect(el.isPaused).toBe(false);
    });

    it('a refused resume of a paused play ends it: daw-stop, then daw-error', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = loaded();
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      el.play();
      audio.dispatchEvent(new Event('play'));
      el.pause();
      audio.dispatchEvent(new Event('pause'));
      expect(el.isPaused).toBe(true);
      refusing(audio, 'NotSupportedError');
      const seen: string[] = [];
      for (const name of ['daw-stop', 'daw-error'])
        el.addEventListener(name, () => seen.push(name));
      el.play();
      await vi.waitFor(() => expect(seen).toHaveLength(2));
      expect(seen).toEqual(['daw-stop', 'daw-error']);
      expect(el.isPaused).toBe(false);
    });

    it('a play cancelled by a pause (AbortError) is not reported', async () => {
      const el = loaded();
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      refusing(audio, 'AbortError');
      const errors = vi.fn();
      el.addEventListener('daw-error', errors);
      el.play();
      await new Promise((r) => setTimeout(r, 0));
      expect(errors).not.toHaveBeenCalled();
    });
  });

  it('a new src while playing ends the frame loop: no daw-timeupdate after it (#726)', async () => {
    const frames: FrameRequestCallback[] = [];
    const raf = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        frames.push(cb);
        return frames.length;
      });
    try {
      const el = loaded();
      await el.updateComplete;
      const audio = el.audioElement! as unknown as MockAudio;
      el.play();
      audio.dispatchEvent(new Event('play'));
      const updates = vi.fn();
      el.addEventListener('daw-timeupdate', updates);
      el.src = 'other.mp3';
      await el.updateComplete;
      // The one that belongs to the stop: the player rests at 0.
      expect(updates.mock.calls.map(([e]) => (e as CustomEvent).detail)).toEqual([{ time: 0 }]);
      updates.mockClear();
      frames[frames.length - 1]?.(0);
      expect(updates).not.toHaveBeenCalled();
    } finally {
      raf.mockRestore();
    }
  });

  it.each([
    ['playing', 'play'],
    ['paused', 'pause'],
    ['stopped after a seek', 'seek'],
  ])('a new src while %s puts the playhead at 0', async (_label, how) => {
    const el = loaded();
    await el.updateComplete;
    const audio = el.audioElement! as unknown as MockAudio;
    if (how === 'seek') {
      el.seekTo(30);
    } else {
      el.play();
      audio.dispatchEvent(new Event('play'));
      audio.currentTime = 30;
      if (how === 'pause') {
        el.pause();
        audio.dispatchEvent(new Event('pause'));
      }
    }
    // A real load() empties the length until the new metadata arrives.
    const load = audio.load.bind(audio);
    audio.load = () => {
      load();
      audio.duration = NaN;
    };
    const playhead = el.shadowRoot!.querySelector('daw-playhead')!;
    const setPosition = vi.spyOn(playhead, 'setPosition');
    el.src = 'other.mp3';
    await el.updateComplete;
    expect(setPosition).toHaveBeenLastCalledWith(0);
  });

  it('the first src, and a new src after stop(), send no daw-stop (#726)', async () => {
    const el = makePlayer();
    const stops = vi.fn();
    el.addEventListener('daw-stop', stops);
    el.src = 'a.mp3';
    await el.updateComplete;
    expect(stops).not.toHaveBeenCalled();
    const audio = el.audioElement! as unknown as MockAudio;
    el.play();
    audio.dispatchEvent(new Event('play'));
    el.stop();
    expect(stops).toHaveBeenCalledTimes(1);
    el.src = 'b.mp3';
    await el.updateComplete;
    expect(stops).toHaveBeenCalledTimes(1);
  });

  it('play() after pause resumes from the paused position, not 0', async () => {
    const el = loaded();
    await el.updateComplete;
    el.play();
    el.audioElement!.currentTime = 30; // simulate playback progress
    el.pause();
    el.play();
    expect(el.isPlaying).toBe(true);
    expect(el.audioElement!.currentTime).toBe(30);
  });

  it('play() after a paused seek starts from the seeked position', async () => {
    const el = loaded();
    await el.updateComplete;
    el.seekTo(45);
    el.play();
    expect(el.audioElement!.currentTime).toBe(45);
  });

  it('play() after stop() starts from 0', async () => {
    const el = loaded();
    await el.updateComplete;
    el.play();
    el.audioElement!.currentTime = 30;
    el.stop();
    el.play();
    expect(el.audioElement!.currentTime).toBe(0);
  });

  it('seekTo() and currentTime setter move the element', async () => {
    const el = loaded();
    await el.updateComplete;
    el.seekTo(30);
    expect(el.audioElement!.currentTime).toBe(30);
    el.currentTime = 45;
    expect(el.audioElement!.currentTime).toBe(45);
  });

  it('setVolume clamps and reads back via volume', async () => {
    const el = loaded();
    await el.updateComplete;
    el.setVolume(0.5);
    expect(el.volume).toBe(0.5);
    el.setVolume(2);
    expect(el.volume).toBe(1);
  });

  it('duration reads from the engine', async () => {
    const el = loaded();
    await el.updateComplete;
    expect(el.duration).toBe(120);
  });

  it('changing src swaps the source in place', async () => {
    const el = loaded();
    await el.updateComplete;
    const first = el.audioElement;
    el.src = 'episode-2.mp3';
    await el.updateComplete;
    // in-place load() reuses the same element instance
    expect(el.audioElement).toBe(first);
    expect(el.audioElement!.src).toContain('episode-2.mp3');
  });

  describe('DawPlayerElement — events', () => {
    function loadedPlayer(): DawPlayerElement {
      const el = makePlayer();
      el.src = 'episode.mp3';
      return el;
    }

    it('dispatches daw-ready when metadata loads', async () => {
      const el = loadedPlayer();
      await el.updateComplete;
      const ready = vi.fn();
      el.addEventListener('daw-ready', ready);
      el.audioElement!.dispatchEvent(new Event('loadedmetadata'));
      expect(ready).toHaveBeenCalledTimes(1);
    });

    it('re-renders the ruler with the real duration once metadata loads', async () => {
      const el = loadedPlayer();
      el.timescale = true;
      await el.updateComplete;
      const ruler = el.shadowRoot!.querySelector('daw-ruler') as HTMLElement & {
        duration: number;
      };
      expect(ruler).toBeTruthy();

      // Real browsers report duration 0/NaN until metadata arrives — establish
      // that pre-metadata render state (MockAudio starts at 120, so force it).
      (el.audioElement as unknown as { duration: number }).duration = 0;
      el.requestUpdate();
      await el.updateComplete;
      expect(ruler.duration).toBe(0);

      // Metadata arrives AFTER the last render (the peaks-first race) — the
      // ruler must re-bind the real duration, not stay frozen at 0:00.
      (el.audioElement as unknown as { duration: number }).duration = 120;
      el.audioElement!.dispatchEvent(new Event('loadedmetadata'));
      await el.updateComplete;
      expect(ruler.duration).toBe(120);
    });

    it('dispatches daw-play / daw-pause / daw-ended for what happens to the audio element', async () => {
      const el = loadedPlayer();
      await el.updateComplete;
      const play = vi.fn();
      const pause = vi.fn();
      const ended = vi.fn();
      el.addEventListener('daw-play', play);
      el.addEventListener('daw-pause', pause);
      el.addEventListener('daw-ended', ended);
      const audio = el.audioElement!;
      const happens = (name: 'play' | 'pause') => {
        void audio[name]();
        audio.dispatchEvent(new Event(name));
      };
      happens('play');
      happens('pause');
      expect(play).toHaveBeenCalledTimes(1);
      happens('play');
      audio.dispatchEvent(new Event('ended'));
      expect(play).toHaveBeenCalledTimes(2);
      expect(pause).toHaveBeenCalledTimes(1);
      expect(ended).toHaveBeenCalledTimes(1);
    });

    it('dispatches daw-error with operation:load on a media error', async () => {
      const el = loadedPlayer();
      await el.updateComplete;
      const onError = vi.fn();
      el.addEventListener('daw-error', onError);
      // MediaElementTrack emits error(audioElement.error); our MockAudio.error is undefined → null path
      el.audioElement!.dispatchEvent(new Event('error'));
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0].detail.operation).toBe('load');
    });

    it('dispatches daw-stop when stop() is called', async () => {
      const el = loadedPlayer();
      await el.updateComplete;
      const stop = vi.fn();
      el.addEventListener('daw-stop', stop);
      el.stop();
      // Nothing played.
      expect(stop).not.toHaveBeenCalled();
      el.play();
      el.stop();
      expect(stop).toHaveBeenCalledTimes(1);
    });
  });

  describe('daw-ready re-arm on src change (I1)', () => {
    it('fires daw-ready a second time after src-only swap', async () => {
      // No peaks-src → _peaksSettled=true immediately on first update
      const el = makePlayer();
      el.src = 'episode.mp3';
      await el.updateComplete;
      const ready = vi.fn();
      el.addEventListener('daw-ready', ready);
      // First loadedmetadata → daw-ready fires (count: 1)
      el.audioElement!.dispatchEvent(new Event('loadedmetadata'));
      expect(ready).toHaveBeenCalledTimes(1);
      // Swap src only (peaks-src unchanged/absent → _loadPeaks not re-called)
      el.src = 'episode-2.mp3';
      await el.updateComplete;
      // Fresh loadedmetadata for new source → daw-ready must fire again (count: 2)
      el.audioElement!.dispatchEvent(new Event('loadedmetadata'));
      expect(ready).toHaveBeenCalledTimes(2);
    });

    it('does not fire daw-ready prematurely when both src and peaks-src change (stale-metadata guard)', async () => {
      const minimalWd = { sample_rate: 48000 };
      // First peaks load resolves immediately
      vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockResolvedValue(minimalWd as never);
      const el = makePlayer();
      el.src = 'a.mp3';
      el.peaksSrc = 'a.dat';
      await el.updateComplete;
      const ready = vi.fn();
      el.addEventListener('daw-ready', ready);
      // Flush microtasks so first _loadPeaks async continuation runs (_peaksSettled=true)
      await Promise.resolve();
      await Promise.resolve();
      // Fire first loadedmetadata → daw-ready fires (count: 1)
      el.audioElement!.dispatchEvent(new Event('loadedmetadata'));
      expect(ready).toHaveBeenCalledTimes(1);

      // Set up a controlled (pending) peaks mock for the new source
      let resolveNewPeaks!: (v: unknown) => void;
      const newPeaksPromise = new Promise<unknown>((res) => {
        resolveNewPeaks = res;
      });
      vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockReturnValue(newPeaksPromise as never);
      // Swap both src and peaks-src in a single Lit update cycle
      el.src = 'b.mp3';
      el.peaksSrc = 'b.dat';
      await el.updateComplete;

      // Resolve new peaks BEFORE dispatching new loadedmetadata (the stale-metadata race)
      resolveNewPeaks(minimalWd);
      // Flush the awaited _loadPeaks continuation
      await Promise.resolve();
      await Promise.resolve();

      // BUG (pre-fix): _metadataLoaded stayed true from the old src, so daw-ready
      // would have fired prematurely here (count would be 2).
      // FIX: _loadSource resets _metadataLoaded=false so the gate stays closed.
      expect(ready).toHaveBeenCalledTimes(1);

      // Fresh loadedmetadata for new source → daw-ready now fires correctly (count: 2)
      el.audioElement!.dispatchEvent(new Event('loadedmetadata'));
      expect(ready).toHaveBeenCalledTimes(2);
    });
  });
});

describe('DawPlayerElement — seek interaction', () => {
  let OriginalAudio: typeof Audio;
  beforeAll(() => {
    OriginalAudio = globalThis.Audio;
    // @ts-expect-error test double
    globalThis.Audio = MockAudio;
  });
  afterAll(() => {
    globalThis.Audio = OriginalAudio;
  });

  it('click on the waveform area seeks proportionally', async () => {
    const el = makePlayer();
    el.src = 'episode.mp3'; // MockAudio.duration = 120
    await el.updateComplete;
    const area = el.shadowRoot!.querySelector<HTMLElement>('.waveform-area')!;
    Object.defineProperty(area, 'clientWidth', { value: 200, configurable: true });
    // 50% across a 200px area → 60s of a 120s track
    const ev = new MouseEvent('pointerdown', { clientX: 100, bubbles: true });
    Object.defineProperty(ev, 'offsetX', { value: 100 });
    area.dispatchEvent(ev);
    expect(el.audioElement!.currentTime).toBeCloseTo(60, 1);
  });
});

describe('DawPlayerElement — waveform', () => {
  let origClientWidthDescriptor: PropertyDescriptor | undefined;

  beforeAll(() => {
    // happy-dom has no layout engine; stub clientWidth so _timelineWidth > 0
    origClientWidthDescriptor = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientWidth'
    );
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return 500;
      },
    });
  });

  // Re-establish the spy before every test — the outer afterEach calls
  // vi.restoreAllMocks(), which tears it down after the first test if set in beforeAll.
  beforeEach(() => {
    // happy-dom canvas has no 2D context; stub it so child <daw-waveform> and
    // <daw-ruler> draws are no-ops (ruler uses beginPath/moveTo/lineTo/stroke/fillText).
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      resetTransform: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      clip: vi.fn(),
      rect: vi.fn(),
      scale: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      setLineDash: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn().mockReturnValue({ width: 0 }),
      setTransform: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });

  afterAll(() => {
    if (origClientWidthDescriptor) {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientWidthDescriptor);
    } else {
      // Remove the override if original didn't exist
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete (HTMLElement.prototype as unknown as Record<string, unknown>)['clientWidth'];
    }
  });

  function fakeWaveformData(channels: number) {
    // Minimal WaveformData-like stub matching what extractPeaks reads.
    return {
      bits: 16,
      channels,
      length: 100,
      scale: 256,
      sample_rate: 48000,
      duration: (100 * 256) / 48000,
      resample: () => fakeWaveformData(channels),
      channel: () => ({
        min_array: () => new Int16Array(50).fill(-10),
        max_array: () => new Int16Array(50).fill(10),
      }),
    };
  }

  it('renders one <daw-waveform> per channel when peaks-src loads', async () => {
    vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockResolvedValue(
      fakeWaveformData(2) as never
    );
    const el = makePlayer();
    el.src = 'episode.mp3';
    el.peaksSrc = 'episode.dat';
    await el.updateComplete;
    await vi.waitFor(() => {
      const waves = el.shadowRoot!.querySelectorAll('daw-waveform');
      expect(waves.length).toBe(2);
    });
  });

  it('draws a file of one sample per peak as a line when it is that short', async () => {
    const samples = 700;
    const file = WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: 48000,
      samples_per_pixel: 1,
      bits: 8,
      length: samples,
      data: new Array(2 * samples).fill(10),
    });
    vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockResolvedValue(file as never);
    const el = makePlayer();
    el.src = 'episode.mp3';
    el.peaksSrc = 'episode.dat';
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('daw-waveform')).not.toBeNull());
    const wave = el.shadowRoot!.querySelector('daw-waveform')!;
    expect(wave.peaks.length / 2).toBe(samples);
    // The whole file on the 500 pixels of the player.
    expect(wave.lineSamplesPerPixel).toBe(1.4);
  });

  it.each([
    [1, 256],
    [1, 16],
    [4, 256],
  ])('fills its width with %d s of a file of %d samples per peak', async (seconds, scale) => {
    const length = (seconds * 48000) / scale;
    const file = WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: 48000,
      samples_per_pixel: scale,
      bits: 8,
      length: Math.ceil(length),
      // Loud in its last half.
      data: Array.from({ length: 2 * Math.ceil(length) }, (_, i) => (i < length ? 0 : 100)),
    });
    vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockResolvedValue(file as never);
    const el = makePlayer();
    vi.spyOn(el as unknown as { _timelineWidth: number }, '_timelineWidth', 'get').mockReturnValue(
      701
    );
    el.src = 'episode.mp3';
    el.peaksSrc = 'episode.dat';
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('daw-waveform')).not.toBeNull());
    const { peaks } = el.shadowRoot!.querySelector('daw-waveform')!;
    expect(peaks.length / 2).toBe(701);
    const loudFrom = peaks.findIndex((peak) => peak > 0) / 2;
    expect(Math.abs(loudFrom - 350.5)).toBeLessThan(3);
  });

  it('keeps the bars of a file that has the scale of its width', async () => {
    const samplesPerPeak = 16;
    // 17 peaks a pixel; only the first one of the second pixel is loud.
    const length = 17 * 701;
    const file = WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: 48000,
      samples_per_pixel: samplesPerPeak,
      bits: 8,
      length,
      data: Array.from({ length: 2 * length }, (_, i) => (i === 2 * 17 + 1 ? 100 : 0)),
    });
    vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockResolvedValue(file as never);
    const el = makePlayer();
    vi.spyOn(el as unknown as { _timelineWidth: number }, '_timelineWidth', 'get').mockReturnValue(
      701
    );
    el.src = 'episode.mp3';
    el.peaksSrc = 'episode.dat';
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('daw-waveform')).not.toBeNull());
    const { peaks } = el.shadowRoot!.querySelector('daw-waveform')!;
    expect(Array.from(peaks.subarray(0, 6))).toEqual([0, 0, 0, 100, 0, 0]);
  });

  it('gives its ruler the zoom its width is at, not a rounded one', async () => {
    const el = makePlayer();
    const own = el as unknown as { _timelineWidth: number; _engine: { duration: number } };
    vi.spyOn(own, '_timelineWidth', 'get').mockReturnValue(701);
    vi.spyOn(own._engine, 'duration', 'get').mockReturnValue(1);
    el.timescale = true;
    await el.updateComplete;
    const ruler = el.shadowRoot!.querySelector('daw-ruler')!;
    expect(ruler.axis.samplesPerPixel).toBeCloseTo(ruler.axis.sampleRate / 701, 9);
  });

  it('mono attribute collapses to a single waveform', async () => {
    vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockResolvedValue(
      fakeWaveformData(2) as never
    );
    const el = makePlayer();
    el.mono = true;
    el.src = 'episode.mp3';
    el.peaksSrc = 'episode.dat';
    await el.updateComplete;
    await vi.waitFor(() => {
      expect(el.shadowRoot!.querySelectorAll('daw-waveform').length).toBe(1);
    });
  });

  it('renders no waveform (scrubber-only) when peaks-src is absent', async () => {
    const el = makePlayer();
    el.src = 'episode.mp3';
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll('daw-waveform').length).toBe(0);
  });

  it('falls back to scrubber-only when peaks-src fails to load', async () => {
    vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockRejectedValue(new Error('404'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = makePlayer();
    el.src = 'episode.mp3';
    el.peaksSrc = 'missing.dat';
    await el.updateComplete;
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(el.shadowRoot!.querySelectorAll('daw-waveform').length).toBe(0);
  });

  it('renders a <daw-ruler> when timescale is set', async () => {
    const el = makePlayer();
    el.timescale = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('daw-ruler')).toBeTruthy();
  });

  it('changing wave-height does not recompute peaks (only updates display height)', async () => {
    vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockResolvedValue(
      fakeWaveformData(1) as never
    );
    const extractSpy = vi.spyOn(waveformDataUtils, 'cutPeaks');
    const el = makePlayer();
    el.src = 'episode.mp3';
    el.peaksSrc = 'episode.dat';
    el.waveHeight = 100;
    await el.updateComplete;
    await vi.waitFor(() => {
      expect(el.shadowRoot!.querySelectorAll('daw-waveform').length).toBe(1);
    });
    // Guard: confirm the spy actually intercepts the load-time extraction, else the
    // "not called again" assertion below would pass trivially and mean nothing.
    const callsAfterLoad = extractSpy.mock.calls.length;
    expect(callsAfterLoad).toBeGreaterThan(0);

    el.waveHeight = 64;
    await el.updateComplete;

    // wave-height only affects display height (render() reads it directly); it must
    // NOT recompute the fit-to-width peaks (a recompute sets @state mid-updated() →
    // a Lit change-in-update warning + wasted render).
    expect(extractSpy.mock.calls.length).toBe(callsAfterLoad);
    const wf = el.shadowRoot!.querySelector('daw-waveform') as HTMLElement & { waveHeight: number };
    expect(wf.waveHeight).toBe(64);
  });

  // Regression tests: daw-ready must fire even when peaks-src fails or is absent
  describe('daw-ready readiness (peaks-settled gate)', () => {
    let OriginalAudio: typeof Audio;
    beforeAll(() => {
      OriginalAudio = globalThis.Audio;
      // @ts-expect-error test double
      globalThis.Audio = MockAudio;
    });
    afterAll(() => {
      globalThis.Audio = OriginalAudio;
    });

    it('fires daw-ready once when peaks-src fails to load (scrubber fallback)', async () => {
      vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockRejectedValue(new Error('404'));
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = makePlayer();
      el.src = 'episode.mp3';
      el.peaksSrc = 'missing.dat';
      await el.updateComplete;
      const ready = vi.fn();
      el.addEventListener('daw-ready', ready);
      // Wait for the async load to reject, then dispatch metadata
      await vi.waitFor(() => expect(console.warn).toHaveBeenCalled());
      el.audioElement!.dispatchEvent(new Event('loadedmetadata'));
      await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
      // Scrubber-only — no waveform channel elements
      expect(el.shadowRoot!.querySelectorAll('daw-waveform').length).toBe(0);
    });

    it('fires daw-ready once a peaks-src that receives no data fails after 30 s (#1074)', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      vi.stubGlobal(
        'fetch',
        vi.fn(
          (_url: string, init: RequestInit) =>
            new Promise((_resolve, reject) => {
              const signal = init.signal as AbortSignal;
              signal.addEventListener('abort', () => reject(signal.reason));
            })
        )
      );
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const el = makePlayer();
        el.src = 'episode.mp3';
        el.peaksSrc = 'stalled.dat';
        await el.updateComplete;
        const ready = vi.fn();
        el.addEventListener('daw-ready', ready);
        el.audioElement!.dispatchEvent(new Event('loadedmetadata'));
        await vi.advanceTimersByTimeAsync(29_999);
        expect(ready).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(ready).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.lastCall?.[0])).toContain('TimeoutError');
        expect(el.shadowRoot!.querySelectorAll('daw-waveform').length).toBe(0);
      } finally {
        vi.useRealTimers();
        vi.unstubAllGlobals();
      }
    });

    it('fires daw-ready exactly once when peaks-src succeeds (no double-fire)', async () => {
      vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockResolvedValue(
        fakeWaveformData(2) as never
      );
      const el = makePlayer();
      el.src = 'episode.mp3';
      el.peaksSrc = 'episode.dat';
      await el.updateComplete;
      const ready = vi.fn();
      el.addEventListener('daw-ready', ready);
      // Wait for peaks to settle (waveforms rendered), then fire metadata
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelectorAll('daw-waveform').length).toBe(2)
      );
      el.audioElement!.dispatchEvent(new Event('loadedmetadata'));
      expect(ready).toHaveBeenCalledTimes(1);
    });
  });
});

describe('DawPlayerElement — audit wave 4', () => {
  let OriginalAudio: typeof Audio;
  beforeAll(() => {
    OriginalAudio = globalThis.Audio;
    // @ts-expect-error test double
    globalThis.Audio = MockAudio;
  });
  afterAll(() => {
    globalThis.Audio = OriginalAudio;
  });

  it('survives a DOM reparent with a working track', async () => {
    const el = makePlayer();
    el.src = 'episode.mp3';
    await el.updateComplete;
    expect(el.audioElement).toBeTruthy();

    const other = document.createElement('div');
    document.body.appendChild(other);
    other.appendChild(el); // synchronous disconnect → reconnect
    await el.updateComplete;

    // disconnectedCallback disposed the engine — reconnect must rebuild the
    // track or the player is dead forever (play() warns, duration 0).
    expect(el.audioElement).toBeTruthy();
    el.play();
    expect(el.isPlaying).toBe(true);
    other.remove();
  });

  it('a stale peaks-src rejection does not settle readiness for the newer load', async () => {
    let rejectA!: (e: Error) => void;
    vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl')
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectA = reject;
          })
      )
      .mockImplementationOnce(() => new Promise(() => {})); // B stays in flight
    const el = makePlayer();
    el.src = 'a.mp3';
    el.peaksSrc = '/a.dat';
    await el.updateComplete;
    el.peaksSrc = '/b.dat';
    await el.updateComplete;

    rejectA(new Error('404'));
    await new Promise((r) => setTimeout(r, 10));

    // B is still loading — A's late failure must not mark peaks settled
    // (it would fire daw-ready on stale state, violating the re-arm rule).
    expect((el as any)._peaksSettled).toBe(false);
  });

  it('seekTo while paused notifies consumers via daw-timeupdate', async () => {
    const el = makePlayer();
    el.src = 'episode.mp3';
    await el.updateComplete;
    const times: number[] = [];
    el.addEventListener('daw-timeupdate', ((e: CustomEvent) => {
      times.push(e.detail.time);
    }) as EventListener);

    el.seekTo(30);

    // The rAF loop only runs while playing — without an explicit update, the
    // playhead and any <daw-time-display> stay stale until the next play.
    expect(times).toEqual([30]);
  });
});

describe('DawPlayerElement — wave 4 review hardening', () => {
  let OriginalAudio: typeof Audio;
  beforeAll(() => {
    OriginalAudio = globalThis.Audio;
    // @ts-expect-error test double
    globalThis.Audio = MockAudio;
  });
  afterAll(() => {
    globalThis.Audio = OriginalAudio;
  });

  it('the currentTime SETTER routes through seekTo (playhead + daw-timeupdate while paused)', async () => {
    const el = makePlayer();
    el.src = 'episode.mp3';
    await el.updateComplete;
    const times: number[] = [];
    el.addEventListener('daw-timeupdate', ((e: CustomEvent) => {
      times.push(e.detail.time);
    }) as EventListener);

    el.currentTime = 42;

    expect(times).toEqual([42]);
  });

  describe('peaks fetch cancellation (#848, D7)', () => {
    it('aborts the previous peaks fetch on a new peaks-src, and the current one on disconnect', async () => {
      const signals: Array<AbortSignal | undefined> = [];
      vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockImplementation(
        (_src: string, signal?: AbortSignal) => {
          signals.push(signal);
          return new Promise(() => {}) as never;
        }
      );
      const el = makePlayer();
      el.peaksSrc = 'a.dat';
      await el.updateComplete;
      expect(signals).toHaveLength(1);
      expect(signals[0]?.aborted).toBe(false);
      el.peaksSrc = 'b.dat';
      await el.updateComplete;
      expect(signals).toHaveLength(2);
      expect(signals[0]?.aborted).toBe(true);
      expect(signals[1]?.aborted).toBe(false);
      el.remove();
      expect(signals[1]?.aborted).toBe(true);
    });

    it('a reparent while the peaks fetch is in flight fetches them again', async () => {
      const calls: string[] = [];
      vi.spyOn(peaksLoader, 'loadWaveformDataFromUrl').mockImplementation((src: string) => {
        calls.push(src);
        return new Promise(() => {}) as never;
      });
      const el = makePlayer();
      el.peaksSrc = 'a.dat';
      await el.updateComplete;
      const parent = el.parentElement!;
      el.remove();
      parent.appendChild(el);
      await el.updateComplete;
      expect(calls).toEqual(['a.dat', 'a.dat']);
    });
  });
});

/** Takes the rates Chromium took in our runs (0, and 0.0625 to 16) and throws for the rest. */
class ChromiumRateAudio extends MockAudio {
  constructor(source?: string) {
    super(source);
    let rate = 1;
    Object.defineProperty(this, 'playbackRate', {
      get: () => rate,
      set: (next: number) => {
        if (!Number.isFinite(next)) throw new TypeError('not finite');
        if (next !== 0 && (next < 0.0625 || next > 16)) {
          throw new DOMException('unsupported', 'NotSupportedError');
        }
        rate = next;
      },
    });
  }
}

describe('DawPlayerElement — the audio element decides the rate (#1185)', () => {
  let OriginalAudio: typeof Audio;
  beforeAll(() => {
    OriginalAudio = globalThis.Audio;
    // @ts-expect-error test double
    globalThis.Audio = ChromiumRateAudio;
  });
  afterAll(() => {
    globalThis.Audio = OriginalAudio;
  });

  function loaded(): DawPlayerElement {
    const el = makePlayer();
    el.src = 'episode.mp3';
    return el;
  }

  it('plays at a rate the element takes, and keeps the one that plays when it refuses one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = loaded();
    await el.updateComplete;
    el.playbackRate = 8;
    expect(el.playbackRate).toBe(8);
    expect(el.audioElement!.playbackRate).toBe(8);
    el.setPlaybackRate(20);
    expect(el.playbackRate).toBe(8);
    expect(el.audioElement!.playbackRate).toBe(8);
    expect(String(warn.mock.calls[warn.mock.calls.length - 1]?.[0])).toContain('playbackRate 20');
  });

  it('setPlaybackRate() keeps the speed for what is not a number, as React does; the property plays it at 1', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = loaded();
    await el.updateComplete;
    el.setPlaybackRate(2);
    for (const given of [Number.NaN, Infinity, 'abc', '']) el.setPlaybackRate(given as number);
    expect(el.playbackRate).toBe(2);
    expect(warn).toHaveBeenCalledTimes(4);
    el.setPlaybackRate('1.5');
    expect(el.playbackRate).toBe(1.5);
    el.playbackRate = Number.NaN;
    expect(el.playbackRate).toBe(1);
  });

  it('reads 1 when the element refuses the rate set before its audio', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = makePlayer();
    el.setAttribute('playback-rate', '32');
    expect(el.playbackRate).toBe(32);
    el.src = 'episode.mp3';
    await el.updateComplete;
    expect(el.playbackRate).toBe(1);
  });

  it('keeps the rate across a new src and a reconnect', async () => {
    const el = loaded();
    await el.updateComplete;
    el.playbackRate = 3;
    el.src = 'other.mp3';
    await el.updateComplete;
    expect(el.audioElement!.playbackRate).toBe(3);
    el.remove();
    document.body.appendChild(el);
    await el.updateComplete;
    expect(el.playbackRate).toBe(3);
    expect(el.audioElement!.playbackRate).toBe(3);
  });
});
