import { createValueSource } from '../valueSource';
import type { ValueSource } from '../valueSource';
import { callTextFunction, readableText } from '../trackControlText';
import type { PlayNews, PlayState } from '../playback/types';
import { DEFAULT_ANNOUNCEMENT_TEXT } from './text';
import type { AnnouncementName, AnnouncementText } from './text';

/** One message in a live region. The same text said again has another id. */
export interface Announcement {
  readonly id: number;
  readonly text: string;
}

/**
 * What an editor's two live regions hold. A view draws each message as an
 * element of its own, keyed by its id: a message that is said twice is then
 * added twice, and read twice.
 */
export interface AnnouncementRegions {
  readonly polite: readonly Announcement[];
  readonly assertive: readonly Announcement[];
}

export interface AnnounceOptions {
  /** Interrupts what is being read. For failures only. */
  readonly assertive?: boolean;
}

export interface AnnouncerOptions {
  /** The app's texts, read for each message; a text left out is the English one. */
  readonly text?: () => Partial<AnnouncementText> | undefined;
  /** An app's text function threw, or returned something that is not a string. */
  readonly onTextProblem?: (name: AnnouncementName, detail: string) => void;
}

type Facts<K extends AnnouncementName> = Parameters<AnnouncementText[K]>[0];

/** What an editor says to a screen reader. One per editor. */
export interface Announcer {
  /** What the live regions draw. */
  readonly regions: ValueSource<AnnouncementRegions>;
  /** A message of the app's own. Said also while a take records. */
  announce(message: string, options?: AnnounceOptions): void;
  /**
   * One of the table's messages. `facts` is read when it is said, a moment
   * later, and says nothing with `null`. A message of a `topic` takes the place
   * of one of that topic that has not been said yet.
   */
  say<K extends AnnouncementName>(name: K, facts: () => Facts<K> | null, topic?: string): void;
  /** The word for a track or a clip with no name, as the app gives it. */
  untitledTrack(): string;
  /** What the play state told its player (`PlaybackPort.tell`). */
  playback(news: PlayNews, state: () => PlayState<unknown>): void;
  /**
   * Say how an export ended, and return what it returns. Of several, one after
   * another or side by side (a file for each track), the last says that it has
   * finished; each that fails is said.
   */
  followExport<T>(exporting: Promise<T>): Promise<T>;
  /**
   * Keep the table's messages back until the returned function is called: a
   * take records, and the microphone would hear them. One that says that the
   * recording failed is not kept back.
   */
  hold(): () => void;
}

/**
 * A message is written when none has been asked for during this time. A focus
 * change is read at once and cuts off what is being read, so a message written
 * with it is lost; and what follows quickly takes the place of what it makes
 * stale: a held key says where it left the clip, not every step.
 */
export const ANNOUNCEMENT_DELAY = 150;
/** The longest that messages which go on arriving put one off. */
export const ANNOUNCEMENT_MAX_DELAY = 1000;
/** How long a message stays: read by then, and not found later in browse mode. */
export const ANNOUNCEMENT_LIFETIME = 7000;

const ASSERTIVE: ReadonlySet<AnnouncementName> = new Set<AnnouncementName>([
  'loadFailed',
  'exportFailed',
  'recordingFailed',
]);

/** What is about the take itself. Everything else waits until the microphone is off. */
const SAID_DURING_A_TAKE: ReadonlySet<AnnouncementName> = new Set<AnnouncementName>([
  'recordingStarted',
  'recordingFailed',
]);

const TRANSPORT = 'transport';
/** The end of a take, a topic of its own: it says what the stop it came with would. */
const TAKE_ENDED: AnnouncementName = 'recordingStopped';

interface Pending {
  readonly region: keyof AnnouncementRegions;
  /** Waits for the end of a take. */
  readonly canBeHeld: boolean;
  readonly text: () => string;
}

export function createAnnouncer(options: AnnouncerOptions = {}): Announcer {
  const { source, publish } = createValueSource<AnnouncementRegions>({ polite: [], assertive: [] });
  /** By topic, in the order they are said. */
  let pending: ReadonlyMap<string, Pending> = new Map();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Since when a message has been ready to be said. */
  let readySince: number | null = null;
  let holds = 0;
  let exportsRunning = 0;
  let count = 0;

  const textOf = <K extends AnnouncementName>(name: K, facts: Facts<K>): string => {
    // The union of the table's functions takes no argument they all accept.
    type Say = (facts: unknown) => unknown;
    const own = options.text?.()?.[name] as Say | null | undefined;
    const said =
      own === undefined || own === null
        ? undefined
        : callTextFunction(own, facts, (detail) => options.onTextProblem?.(name, detail));
    return said ?? ((DEFAULT_ANNOUNCEMENT_TEXT[name] as Say)(facts) as string);
  };

  const isReady = (entry: Pending) => holds === 0 || !entry.canBeHeld;

  const schedule = () => {
    clearTimeout(timer);
    if (![...pending.values()].some(isReady)) {
      readySince = null;
      return;
    }
    readySince ??= Date.now();
    const longest = readySince + ANNOUNCEMENT_MAX_DELAY - Date.now();
    timer = setTimeout(flush, Math.min(ANNOUNCEMENT_DELAY, Math.max(0, longest)));
  };

  const write = (region: keyof AnnouncementRegions, texts: readonly string[]) => {
    if (texts.length === 0) return;
    const added = texts.map((text): Announcement => ({ id: ++count, text }));
    const now = source.getSnapshot();
    publish({ ...now, [region]: [...now[region], ...added] });
    setTimeout(() => {
      const later = source.getSnapshot();
      publish({ ...later, [region]: later[region].filter((held) => !added.includes(held)) });
    }, ANNOUNCEMENT_LIFETIME);
  };

  function flush(): void {
    readySince = null;
    const ready = [...pending].filter(([, entry]) => isReady(entry));
    // A failure cuts off what is being read, so what else there is comes after it.
    const failures = ready.filter(([, entry]) => entry.region === 'assertive');
    const now = failures.length > 0 ? failures : ready;
    const topics = new Set(now.map(([topic]) => topic));
    pending = new Map([...pending].filter(([topic]) => !topics.has(topic)));
    const said = now
      .map(([topic, entry]) => ({ topic, text: entry.text().trim() }))
      .filter(({ text }) => text !== '');
    const takeEnded = said.some(({ topic }) => topic === TAKE_ENDED);
    write(
      failures.length > 0 ? 'assertive' : 'polite',
      said.filter(({ topic }) => !(takeEnded && topic === TRANSPORT)).map(({ text }) => text)
    );
    schedule();
  }

  const add = (topic: string, entry: Pending) => {
    // Taken out first, so that it is said in the place of the newest.
    const others = [...pending].filter(([held]) => held !== topic);
    pending = new Map([...others, [topic, entry]]);
    schedule();
  };

  const cancel = (topic: string) => {
    pending = new Map([...pending].filter(([held]) => held !== topic));
  };

  const say: Announcer['say'] = (name, facts, topic = name) =>
    add(topic, {
      region: ASSERTIVE.has(name) ? 'assertive' : 'polite',
      canBeHeld: !SAID_DURING_A_TAKE.has(name),
      text: () => {
        const known = facts();
        return known === null ? '' : textOf(name, known);
      },
    });

  return {
    regions: source,
    announce(message, { assertive = false } = {}) {
      if (typeof message !== 'string') return;
      add(`app ${++count}`, {
        region: assertive ? 'assertive' : 'polite',
        canBeHeld: false,
        text: () => message,
      });
    },
    say,
    untitledTrack: () =>
      readableText(options.text?.()?.untitledTrack) ?? DEFAULT_ANNOUNCEMENT_TEXT.untitledTrack,
    playback(news, state) {
      if (news.what === 'starting' || news.what === 'playing') {
        cancel(TRANSPORT);
      } else if (news.what === 'paused' || news.what === 'stopped') {
        const { what } = news;
        const ended = news.what === 'stopped' && news.atEnd === true;
        const name = what === 'paused' ? 'paused' : ended ? 'playbackEnded' : 'stopped';
        // Read when it is said: a click may have moved the cursor meanwhile.
        const position = () => {
          const now = state();
          return now.kind === what ? { position: now.cursor } : null;
        };
        say(name, position, TRANSPORT);
      }
    },
    async followExport(exporting) {
      exportsRunning++;
      try {
        const result = await exporting;
        say('exportFinished', () => (exportsRunning === 0 ? undefined : null));
        return result;
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        // Of files one after another, the one before this did not end it.
        cancel('exportFinished');
        say('exportFailed', () => ({ error }));
        throw err;
      } finally {
        exportsRunning--;
      }
    },
    hold() {
      holds++;
      let isHeld = true;
      return () => {
        if (!isHeld) return;
        isHeld = false;
        holds--;
        schedule();
      };
    },
  };
}
