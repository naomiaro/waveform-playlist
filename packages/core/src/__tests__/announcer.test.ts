import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnnouncer, createPlayback, DEFAULT_ANNOUNCEMENT_TEXT } from '../index';
import type {
  AnnouncementRegions,
  AnnouncementText,
  Announcer,
  AnnouncerOptions,
  PlaybackPort,
  PlayState,
} from '../index';
import {
  ANNOUNCEMENT_DELAY,
  ANNOUNCEMENT_LIFETIME,
  ANNOUNCEMENT_MAX_DELAY,
} from '../announcements/announcer';
import { spokenTime } from '../announcements/spokenTime';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const texts = (announcer: Announcer, region: keyof AnnouncementRegions = 'polite') =>
  announcer.regions.getSnapshot()[region].map(({ text }) => text);

const wait = (ms = ANNOUNCEMENT_DELAY) => vi.advanceTimersByTime(ms);

function setup(options: AnnouncerOptions = {}) {
  const announcer = createAnnouncer(options);
  return announcer;
}

const at = (position: number, kind: 'stopped' | 'paused' | 'playing' = 'stopped') =>
  (() => ({ request: 0, cursor: position, kind })) as unknown as () => PlayState<unknown>;

describe('createAnnouncer', () => {
  it('begins with two empty regions, and writes a message a moment after it was asked for', () => {
    const announcer = setup();
    expect(announcer.regions.getSnapshot()).toEqual({ polite: [], assertive: [] });
    announcer.announce('Saved');
    wait(ANNOUNCEMENT_DELAY - 1);
    expect(texts(announcer)).toEqual([]);
    wait(1);
    expect(texts(announcer)).toEqual(['Saved']);
    expect(texts(announcer, 'assertive')).toEqual([]);
  });

  it('takes a message away again, each when its own time is over', () => {
    const announcer = setup();
    announcer.announce('One');
    wait();
    wait(ANNOUNCEMENT_LIFETIME / 2);
    announcer.announce('Two');
    wait();
    expect(texts(announcer)).toEqual(['One', 'Two']);
    wait(ANNOUNCEMENT_LIFETIME / 2);
    expect(texts(announcer)).toEqual(['Two']);
    wait(ANNOUNCEMENT_LIFETIME);
    expect(texts(announcer)).toEqual([]);
  });

  it('says the same message again as another message', () => {
    const announcer = setup();
    announcer.announce('Saved');
    wait();
    announcer.announce('Saved');
    wait();
    const { polite } = announcer.regions.getSnapshot();
    expect(polite.map(({ text }) => text)).toEqual(['Saved', 'Saved\u00a0']);
    expect(new Set(polite.map(({ id }) => id)).size).toBe(2);
  });

  // In Chrome, VoiceOver does not say the text a region had last once more, also
  // when the region was empty in between.
  it('never writes the text a region had last', () => {
    const announcer = setup();
    const said: string[] = [];
    for (const message of ['Saved', 'Saved', 'Saved', 'Opened', 'Saved']) {
      announcer.announce(message);
      wait();
      said.push(...texts(announcer));
      wait(ANNOUNCEMENT_LIFETIME);
      expect(texts(announcer)).toEqual([]);
    }
    expect(said).toEqual(['Saved', 'Saved\u00a0', 'Saved', 'Opened', 'Saved']);
  });

  // `_` is a no-break space.
  it.each<[string, string[][], string[][]]>([
    [
      'the same messages together again',
      [
        ['One', 'Two'],
        ['One', 'Two'],
        ['One', 'Two'],
      ],
      [
        ['One', 'Two'],
        ['One', 'Two__'],
        ['One', 'Two'],
      ],
    ],
    ['the last of two, alone', [['One', 'Two'], ['Two']], [['One', 'Two'], ['Two_']]],
    ['the first of two, alone: no repeat', [['One', 'Two'], ['One']], [['One', 'Two'], ['One']]],
    [
      'one message twice together, again',
      [['Two'], ['Two', 'Two'], ['Two', 'Two']],
      [['Two'], ['Two_', 'Two'], ['Two_', 'Two__']],
    ],
  ])('marks a repeat: %s', (_what, writes, expected) => {
    const announcer = setup();
    const written = writes.map((messages) => {
      messages.forEach((message) => announcer.announce(message));
      wait();
      const said = texts(announcer);
      wait(ANNOUNCEMENT_LIFETIME);
      return said.map((text) => text.replace(/\u00a0/g, '_'));
    });
    expect(written).toEqual(expected);
  });

  it('compares a message with what its own region had last', () => {
    const announcer = setup();
    const failed = () => {
      announcer.announce('Failed', { assertive: true });
      wait();
      const said = texts(announcer, 'assertive');
      wait(ANNOUNCEMENT_LIFETIME);
      return said;
    };
    announcer.announce('Failed');
    wait();
    expect(failed()).toEqual(['Failed']);
    announcer.announce('Saved');
    wait();
    expect(failed()).toEqual(['Failed\u00a0']);
  });

  it("keeps every message of the app's own, in order, also equal ones", () => {
    const announcer = setup();
    announcer.announce('One');
    announcer.announce('Two');
    announcer.announce('Two');
    wait();
    expect(texts(announcer)).toEqual(['One', 'Two', 'Two\u00a0']);
  });

  it('says only the newest message of a topic, in the place of the newest', () => {
    const announcer = setup();
    announcer.say('paused', () => ({ position: 1 }), 'a');
    announcer.say('trackRemoved', () => ({ track: 'Drums', count: 1 }));
    announcer.say('stopped', () => ({ position: 2 }), 'a');
    wait();
    expect(texts(announcer)).toEqual(['Track Drums removed', 'Stopped at 2 seconds']);
  });

  it('says where quick changes ended, not each of them', () => {
    const announcer = setup();
    for (let position = 1; position <= 9; position++) {
      announcer.say('stopped', () => ({ position }));
      wait(33);
    }
    expect(texts(announcer)).toEqual([]);
    wait();
    expect(texts(announcer)).toEqual(['Stopped at 9 seconds']);
  });

  it('is not put off for ever by messages that go on arriving', () => {
    const announcer = setup();
    announcer.announce('First');
    for (let waited = 0; waited < ANNOUNCEMENT_MAX_DELAY; waited += 100) {
      expect(texts(announcer)).toEqual([]);
      announcer.say('stopped', () => ({ position: 1 }));
      wait(100);
    }
    expect(texts(announcer)).toEqual(['First', 'Stopped at 1 second']);
  });

  it('reads the facts when it speaks, and says nothing when they no longer hold', () => {
    const announcer = setup();
    let position: number | null = 1;
    announcer.say('stopped', () => (position === null ? null : { position }));
    position = 3;
    wait();
    expect(texts(announcer)).toEqual(['Stopped at 3 seconds']);
    announcer.say('stopped', () => (position === null ? null : { position }));
    position = null;
    wait();
    expect(texts(announcer)).toEqual(['Stopped at 3 seconds']);
  });

  it('says a failure first and alone, and the rest after it', () => {
    const announcer = setup();
    announcer.say('exportFinished', () => undefined);
    announcer.say('exportFailed', () => ({ error: new Error('no space') }));
    wait();
    expect(texts(announcer, 'assertive')).toEqual(['Export failed: no space']);
    expect(texts(announcer)).toEqual([]);
    wait();
    expect(texts(announcer)).toEqual(['Export finished']);
    expect(texts(announcer, 'assertive')).toEqual(['Export failed: no space']);
  });

  it('does not put a failure off for the messages that go on arriving', () => {
    const announcer = setup();
    announcer.say('exportFailed', () => ({ error: new Error('no space') }));
    for (let waited = 0; waited < ANNOUNCEMENT_DELAY; waited += 50) {
      expect(texts(announcer, 'assertive')).toEqual([]);
      announcer.say('stopped', () => ({ position: 1 }));
      wait(50);
    }
    expect(texts(announcer, 'assertive')).toEqual(['Export failed: no space']);
    expect(texts(announcer)).toEqual([]);
    wait();
    expect(texts(announcer)).toEqual(['Stopped at 1 second']);
  });

  it('says a polite message after the longest wait, also when failures keep coming', () => {
    const announcer = setup();
    announcer.announce('Saved');
    let waited = 0;
    while (texts(announcer).length === 0 && waited < 10 * ANNOUNCEMENT_MAX_DELAY) {
      // One is about to be said when the longest wait is over.
      if (waited % 200 === 100) announcer.announce(`Failure ${waited}`, { assertive: true });
      wait(50);
      waited += 50;
    }
    expect(waited).toBe(ANNOUNCEMENT_MAX_DELAY);
    // The next one waits its own time.
    announcer.announce('Saved again');
    wait(ANNOUNCEMENT_DELAY - 1);
    expect(texts(announcer)).toEqual(['Saved']);
  });

  it('puts off what a text function announces, also after the longest wait', () => {
    const announcer = setup({
      text: () => ({
        exportFinished: () => {
          announcer.announce('Mix saved');
          return 'Done';
        },
      }),
    });
    announcer.say('exportFinished', () => undefined);
    for (let waited = 0; waited < ANNOUNCEMENT_MAX_DELAY; waited += 100) {
      announcer.announce('');
      wait(100);
    }
    expect(texts(announcer)).toEqual(['Done']);
    wait(ANNOUNCEMENT_DELAY - 1);
    expect(texts(announcer)).toEqual(['Done']);
    wait(1);
    expect(texts(announcer)).toEqual(['Done', 'Mix saved']);
  });

  it('leaves a moment between a failure and what was asked for with it', () => {
    const announcer = setup();
    announcer.announce('Failed', { assertive: true });
    announcer.announce('Saved');
    wait();
    expect([texts(announcer, 'assertive'), texts(announcer)]).toEqual([['Failed'], []]);
    wait(ANNOUNCEMENT_DELAY - 1);
    expect(texts(announcer)).toEqual([]);
    wait(1);
    expect(texts(announcer)).toEqual(['Saved']);
  });

  it('says every failure, also two of one kind at once', () => {
    const announcer = setup();
    for (const name of ['exportFailed', 'recordingFailed', 'microphoneFailed'] as const) {
      announcer.say(name, () => ({ error: new Error('one') }));
      announcer.say(name, () => ({ error: new Error('two') }));
    }
    wait();
    expect(texts(announcer, 'assertive')).toEqual([
      'Export failed: one',
      'Export failed: two',
      'Recording failed: one',
      'Recording failed: two',
      'Microphone not available: one',
      'Microphone not available: two',
    ]);
  });

  it("interrupts with an app's own message only when it asks for it", () => {
    const announcer = setup();
    announcer.announce('Upload failed', { assertive: true });
    wait();
    expect(texts(announcer, 'assertive')).toEqual(['Upload failed']);
  });

  it('writes nothing for an empty message, and leaves the regions as they are', () => {
    const announcer = setup();
    const before = announcer.regions.getSnapshot();
    announcer.announce('   ');
    announcer.announce(undefined as unknown as string);
    wait();
    expect(announcer.regions.getSnapshot()).toBe(before);
  });

  describe("the app's texts", () => {
    it('are read for each message', () => {
      let text: Partial<AnnouncementText> | undefined;
      const announcer = setup({ text: () => text });
      text = { exportFinished: () => 'Export fertig' };
      announcer.say('exportFinished', () => undefined);
      wait();
      expect(texts(announcer)).toEqual(['Export fertig']);
    });

    it("silence a message with '', and leave the others", () => {
      const announcer = setup({ text: () => ({ stopped: () => '' }) });
      announcer.say('stopped', () => ({ position: 0 }));
      announcer.say('paused', () => ({ position: 0 }));
      wait();
      expect(texts(announcer)).toEqual(['Paused at 0 seconds']);
    });

    it.each([
      [
        'throws',
        () => {
          throw new Error('bad');
        },
        'threw (Error: bad)',
      ],
      ['gives no string', () => 5, 'returned number, not a string'],
    ])('fall back to English when one %s', (_, fn, detail) => {
      const onTextProblem = vi.fn();
      const announcer = setup({
        text: () => ({ stopped: fn }) as unknown as Partial<AnnouncementText>,
        onTextProblem,
      });
      announcer.say('stopped', () => ({ position: 0 }));
      wait();
      expect(texts(announcer)).toEqual(['Stopped at 0 seconds']);
      expect(onTextProblem).toHaveBeenCalledWith('stopped', detail);
    });

    it('name a track without a name', () => {
      expect(setup().untitledTrack()).toBe('Untitled');
      expect(setup({ text: () => ({ untitledTrack: 'Ohne Titel' }) }).untitledTrack()).toBe(
        'Ohne Titel'
      );
      expect(setup({ text: () => ({ untitledTrack: ' ' }) }).untitledTrack()).toBe('Untitled');
    });
  });

  describe('while a take records', () => {
    it('keeps the messages back, and then says what still holds', () => {
      const announcer = setup();
      const release = announcer.hold();
      announcer.say('undone', () => ({ edit: 'pan', track: 'Bass', clip: '', count: 1 }));
      announcer.say('exportFailed', () => ({ error: new Error('x') }));
      wait(10_000);
      expect(announcer.regions.getSnapshot()).toEqual({ polite: [], assertive: [] });
      release();
      wait();
      expect(texts(announcer, 'assertive')).toEqual(['Export failed: x']);
      wait();
      expect(texts(announcer)).toEqual(['Undone: pan, Bass']);
    });

    it('says at once that the recording failed, and what the app announces', () => {
      const announcer = setup();
      announcer.hold();
      announcer.say('recordingFailed', () => ({ error: new Error('unplugged') }));
      wait();
      expect(texts(announcer, 'assertive')).toEqual(['Recording failed: unplugged']);
      announcer.announce('Bar 3');
      wait();
      expect(texts(announcer)).toEqual(['Bar 3']);
    });

    it('waits again after it for what was asked for before, as a stop may still follow', () => {
      const announcer = setup();
      announcer.say('undone', () => ({ edit: 'pan', track: 'Bass', clip: '', count: 1 }));
      const release = announcer.hold();
      announcer.say('exportFinished', () => undefined);
      wait(5000);
      release();
      wait(ANNOUNCEMENT_DELAY - 1);
      expect(texts(announcer)).toEqual([]);
      wait(1);
      expect(texts(announcer)).toEqual(['Undone: pan, Bass', 'Export finished']);
    });

    it('waits again also when more was asked for while it was kept back', () => {
      const announcer = setup();
      announcer.say('exportFinished', () => undefined);
      wait(50);
      const release = announcer.hold();
      announcer.playback({ what: 'stopped' }, at(1));
      wait(5000);
      release();
      wait(ANNOUNCEMENT_DELAY - 1);
      expect(texts(announcer)).toEqual([]);
      wait(1);
      expect(texts(announcer)).toHaveLength(2);
    });

    it('waits for every hold, each released once', () => {
      const announcer = setup();
      const first = announcer.hold();
      const second = announcer.hold();
      announcer.say('exportFinished', () => undefined);
      first();
      first();
      wait();
      expect(texts(announcer)).toEqual([]);
      second();
      wait();
      expect(texts(announcer)).toEqual(['Export finished']);
    });

    it('says the end of the take in place of the stop that came with it, in either order', () => {
      for (const isTakeFirst of [true, false]) {
        const announcer = setup();
        const take = () =>
          announcer.say('recordingStopped', () => ({ track: 'Vox', duration: 2.5 }));
        if (isTakeFirst) take();
        announcer.playback({ what: 'stopped' }, at(0));
        if (!isTakeFirst) take();
        wait();
        expect(texts(announcer)).toEqual(['Recorded 2.5 seconds on Vox']);
      }
    });

    it('says the end of each of two takes, and not the stop they came with', () => {
      const announcer = setup();
      for (const track of ['Vox', 'Bass']) {
        announcer.say('recordingStopped', () => ({ track, duration: 1 }), `take ${track}`);
      }
      announcer.playback({ what: 'stopped' }, at(0));
      wait();
      expect(texts(announcer)).toEqual(['Recorded 1 second on Vox', 'Recorded 1 second on Bass']);
    });

    it('says the stop when the app has silenced the end of the take', () => {
      const announcer = setup({ text: () => ({ recordingStopped: () => '' }) });
      announcer.say('recordingStopped', () => ({ track: 'Vox', duration: 1 }));
      announcer.playback({ what: 'stopped' }, at(4));
      wait();
      expect(texts(announcer)).toEqual(['Stopped at 4 seconds']);
    });
  });

  describe('exports', () => {
    it('says that an export finished, and gives its result', async () => {
      const announcer = setup();
      await expect(announcer.followExport(Promise.resolve(7))).resolves.toBe(7);
      wait();
      expect(texts(announcer)).toEqual(['Export finished']);
    });

    it('says it once for files exported one after another', async () => {
      const announcer = setup();
      for (let i = 0; i < 3; i++) {
        let finish = () => {};
        const file = announcer.followExport(new Promise<void>((resolve) => (finish = resolve)));
        wait(500);
        finish();
        await file;
      }
      expect(texts(announcer)).toEqual([]);
      wait();
      expect(texts(announcer)).toEqual(['Export finished']);
    });

    it('does not say that files are finished when the next one fails at once', async () => {
      const announcer = setup();
      await announcer.followExport(Promise.resolve());
      await expect(announcer.followExport(Promise.reject(new Error('x')))).rejects.toThrow('x');
      wait(10 * ANNOUNCEMENT_DELAY);
      expect(texts(announcer, 'assertive')).toEqual(['Export failed: x']);
      expect(texts(announcer)).toEqual([]);
    });

    it('says a failure, rejects with it, and still says that the next one finished', async () => {
      const announcer = setup();
      const cause = 'no space';
      await expect(announcer.followExport(Promise.reject(cause))).rejects.toBe(cause);
      wait();
      await announcer.followExport(Promise.resolve());
      wait();
      expect(texts(announcer, 'assertive')).toEqual(['Export failed: no space']);
      expect(texts(announcer)).toEqual(['Export finished']);
    });
  });

  describe('playback', () => {
    it('says where a pause and a stop left the cursor', () => {
      const announcer = setup();
      announcer.playback({ what: 'paused' }, at(64.5, 'paused'));
      wait();
      announcer.playback({ what: 'stopped' }, at(0));
      wait();
      expect(texts(announcer)).toEqual(['Paused at 1 minute 4.5 seconds', 'Stopped at 0 seconds']);
    });

    it.each(['starting', 'playing'] as const)(
      'says nothing of a pause that is over: %s',
      (what) => {
        const announcer = setup();
        announcer.playback({ what: 'paused' }, at(1, 'paused'));
        announcer.playback({ what }, at(1, 'paused'));
        wait();
        expect(texts(announcer)).toEqual([]);
      }
    );

    it('says nothing of a pause that is over by the time it is said', () => {
      const announcer = setup();
      announcer.playback({ what: 'paused' }, at(1, 'playing'));
      wait();
      expect(texts(announcer)).toEqual([]);
    });

    it('says nothing of a play that could not start', () => {
      const cause = new Error('no audio');
      for (const during of ['play', 'playAnnotation', 'toggle', 'prepared'] as const) {
        const announcer = setup();
        announcer.playback({ what: 'starting' }, at(3));
        announcer.playback({ what: 'stopped' }, at(3));
        announcer.playback({ what: 'refused', error: cause, during }, at(3));
        wait();
        expect(texts(announcer)).toEqual([]);
      }
      // One that ran, and broke at a seek, has stopped.
      const announcer = setup();
      announcer.playback({ what: 'stopped' }, at(3));
      announcer.playback({ what: 'refused', error: cause, during: 'seek' }, at(3));
      wait();
      expect(texts(announcer)).toEqual(['Stopped at 3 seconds']);
    });

    it('keeps the place a stop was at when other audio takes over', () => {
      const announcer = setup();
      let position = 5;
      announcer.playback({ what: 'stopped' }, () => at(position)());
      announcer.keepPlayback();
      position = 0;
      wait();
      expect(texts(announcer)).toEqual(['Stopped at 5 seconds']);
      announcer.keepPlayback();
      wait();
      expect(texts(announcer)).toHaveLength(1);
    });

    it('says nothing of a play that starts, or of a seek', () => {
      const announcer = setup();
      announcer.playback({ what: 'starting' }, at(0));
      announcer.playback({ what: 'playing' }, at(0));
      announcer.playback({ what: 'seeked', at: 5 }, at(5));
      wait();
      expect(announcer.regions.getSnapshot()).toEqual({ polite: [], assertive: [] });
    });

    it('tells a play that ended from one that was stopped', () => {
      const announcer = setup();
      const nothing = () => {};
      let playAtEnd = false;
      const port: PlaybackPort<string> = {
        now: () => ({
          isReady: true,
          canPlay: true,
          isTakeRunning: false,
          isLooping: false,
          selection: { start: 0, end: 0 },
          annotation: () => undefined,
          isContinuous: () => false,
        }),
        position: () => 5,
        prepare: () => Promise.resolve(),
        start: nothing,
        move: nothing,
        setEnd: nothing,
        pause: nothing,
        silence: nothing,
        place: nothing,
        endTakes: nothing,
        tell(news) {
          announcer.playback(news, playback.getSnapshot);
          if (news.what === 'stopped' && playAtEnd) {
            playAtEnd = false;
            playback.send({ type: 'play', from: 6 });
          }
        },
      };
      const playback = createPlayback<string>(port);
      playback.send({ type: 'play', from: 2, end: 5 });
      playback.reached(5);
      wait();
      playback.send({ type: 'play', from: 2, end: 5 });
      playback.send({ type: 'stop' });
      wait();
      expect(texts(announcer)).toEqual([
        'Playback ended, cursor at 2 seconds',
        'Stopped at 2 seconds',
      ]);
      // A play that begins as one ends (a playlist of an app's own): nothing is said.
      playAtEnd = true;
      playback.send({ type: 'play', from: 2, end: 5 });
      playback.reached(5);
      expect(playback.getSnapshot().kind).toBe('playing');
      wait(10 * ANNOUNCEMENT_DELAY);
      expect(texts(announcer)).toHaveLength(2);
    });
  });
});

describe('spokenTime', () => {
  it.each([
    [0, '0 seconds'],
    [1, '1 second'],
    [4.5, '4.5 seconds'],
    [4.567, '4.57 seconds'],
    [59.999, '1 minute'],
    [60, '1 minute'],
    [64.5, '1 minute 4.5 seconds'],
    [121, '2 minutes 1 second'],
    [3600, '1 hour'],
    [7325.25, '2 hours 2 minutes 5.25 seconds'],
    [-1, '0 seconds'],
    [NaN, '0 seconds'],
  ])('%s is "%s"', (time, words) => {
    expect(spokenTime(time)).toBe(words);
  });
});

describe('DEFAULT_ANNOUNCEMENT_TEXT', () => {
  const say = DEFAULT_ANNOUNCEMENT_TEXT;
  const clip = { clip: 'Kick', track: 'Drums', start: 4, end: 6.25, count: 1 };
  const step = { track: 'Drums', clip: 'Kick', count: 1 };

  it.each([
    [say.clipMoved(clip), 'Kick moved to 4 seconds'],
    [say.clipMoved({ ...clip, count: 2 }), '2 clips moved'],
    [say.clipTrimmed(clip), 'Kick trimmed, 4 seconds to 6.25 seconds'],
    [say.clipTrimmed({ ...clip, count: 2 }), '2 clips trimmed'],
    [say.clipSplit(clip), 'Kick split at 6.25 seconds'],
    [say.clipSplit({ ...clip, count: 3 }), '3 clips split'],
    [say.clipAdded(clip), 'Kick added to Drums'],
    [say.clipAdded({ ...clip, clip: 'Drums' }), 'Clip added to Drums'],
    [say.clipAdded({ ...clip, count: 2 }), '2 clips added'],
    [say.clipRemoved(clip), 'Kick removed'],
    [say.clipRemoved({ ...clip, count: 2 }), '2 clips removed'],
    [
      say.clipAtLimit({ clip: 'Kick', track: 'Drums', edit: 'clipMove' }),
      'Kick cannot be moved further',
    ],
    [
      say.clipAtLimit({ clip: 'Kick', track: 'Drums', edit: 'clipTrim' }),
      'Kick cannot be trimmed further',
    ],
    [say.trackAdded({ track: 'Drums', count: 1 }), 'Track Drums added'],
    [say.trackAdded({ track: 'Drums', count: 3 }), '3 tracks added'],
    [say.trackRemoved({ track: 'Drums', count: 1 }), 'Track Drums removed'],
    [say.trackRemoved({ track: 'Drums', count: 3 }), '3 tracks removed'],
    [
      say.trackMoved({ track: 'Drums', position: 2, trackCount: 5 }),
      'Track Drums moved to position 2 of 5',
    ],
    [say.undone({ ...step, edit: 'trackAdd' }), 'Undone: add track Drums'],
    [say.undone({ ...step, edit: 'trackRemove', count: 2 }), 'Undone: remove 2 tracks'],
    [say.undone({ ...step, edit: 'trackMove' }), 'Undone: move track Drums'],
    [say.undone({ ...step, edit: 'trackChange' }), 'Undone: change track Drums'],
    [say.undone({ ...step, edit: 'clipAdd' }), 'Undone: add clip Kick'],
    [say.undone({ ...step, edit: 'clipRemove', count: 2 }), 'Undone: remove 2 clips'],
    [say.undone({ ...step, edit: 'clipMove' }), 'Undone: move clip Kick'],
    [say.undone({ ...step, edit: 'clipTrim' }), 'Undone: trim clip Kick'],
    [say.undone({ ...step, edit: 'clipSplit' }), 'Undone: split clip Kick'],
    [say.undone({ ...step, edit: 'clipChange' }), 'Undone: change clip Kick'],
    [say.undone({ ...step, edit: 'volume' }), 'Undone: volume, Drums'],
    [say.undone({ ...step, edit: 'mute', count: 2 }), 'Undone: mute, 2 tracks'],
    [say.undone({ ...step, edit: 'panLaw' }), 'Undone: pan law, Drums'],
    [say.redone({ ...step, edit: 'several' }), 'Redone: several changes'],
    [say.tracksLoaded({ tracks: ['Drums'] }), 'Drums loaded'],
    [say.tracksLoaded({ tracks: ['a', 'b'] }), '2 tracks loaded'],
    [say.loadFailed({ names: ['a'] }), 'a could not be loaded'],
    [say.loadFailed({ names: ['a', 'b'] }), '2 files could not be loaded: a, b'],
    [
      say.loadFailed({ names: ['a', 'b', 'c', 'd', 'e'] }),
      '5 files could not be loaded: a, b, c and 2 more',
    ],
    [say.exportFailed({ error: new Error('') }), 'Export failed'],
    [
      say.exportFailed({ error: new Error('[waveform-playlist] export: no tracks [1]') }),
      'Export failed: export: no tracks [1]',
    ],
    [say.recordingFailed({ error: new Error('[dawcore] ') }), 'Recording failed'],
    [say.recordingStarted({ track: 'Vox' }), ''],
    [say.recordingStopped({ track: 'Vox', duration: 61 }), 'Recorded 1 minute 1 second on Vox'],
    [say.recordingStopped({ track: 'Vox', duration: null }), 'Recording stopped'],
  ])('%s', (said, expected) => {
    expect(said).toBe(expected);
  });
});
