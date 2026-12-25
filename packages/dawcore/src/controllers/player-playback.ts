import { createPlayback } from '@waveform-playlist/core';
import type { Announcer, Playback, PlayNews } from '@waveform-playlist/core';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import type { DawErrorDetail } from '../events';

/** `MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED`: an element with it refuses every play. */
const SRC_NOT_SUPPORTED = 4;

/** What the play state needs from `<daw-player>`. */
export interface PlayerPlaybackHost extends HTMLElement {
  readonly _engine: MediaElementPlayout;
  /** What the player says to a screen reader. */
  readonly _announcements: Announcer;
  readonly audioElement: HTMLAudioElement | null;
  /** Run or rest the playhead as the play state now says. */
  _followPlayState(): void;
}

/** The player plays one stretch of audio: no annotations, so none is ever named. */
export interface PlayerPlayback extends Playback<never> {
  /** Other audio, or none: what played ends, at 0, and a screen reader is not told so. */
  audioChanged(): void;
  /** The audio element refused the play that runs. It has warned of that itself. */
  refusedLate(error: unknown): void;
}

function tellPage(host: PlayerPlaybackHost, news: PlayNews): void {
  const send = <T>(name: string, detail?: T) =>
    host.dispatchEvent(new CustomEvent<T>(name, { bubbles: true, composed: true, detail }));
  if (news.what === 'playing') send('daw-play');
  else if (news.what === 'paused') send('daw-pause');
  else if (news.what === 'stopped') send(news.atEnd ? 'daw-ended' : 'daw-stop');
  else if (news.what === 'refused') {
    const operation = news.during === 'seek' ? 'seek' : 'play';
    send<DawErrorDetail>('daw-error', { operation, error: news.error });
  }
}

/**
 * The one play state of a `<daw-player>`: core's, over the player's audio
 * element, as `MediaElementProvider` has it. No play waits: the element is
 * there as soon as there is a source, and takes a play before it has loaded.
 */
export function createPlayerPlayback(host: PlayerPlaybackHost): PlayerPlayback {
  let isAudioChanging = false;
  let warnedRefusal: unknown = null;

  /**
   * Not the engine's `seekTo`, which holds the time to a length that is 0
   * until the audio has loaded: the element keeps a time set before that.
   */
  const place = (at: number): void => {
    const element = host.audioElement;
    if (element) element.currentTime = at;
  };

  const playback = createPlayback<never>({
    now: () => ({
      isReady: true,
      // `play()` of the player says why it cannot, and sends nothing then.
      canPlay: true,
      isTakeRunning: false,
      isLooping: false,
      selection: { start: 0, end: 0 },
      annotation: () => undefined,
      isContinuous: () => false,
    }),
    position: () => (host.audioElement ? host._engine.getCurrentTime() : null),
    prepare: () => Promise.resolve(),
    start(from) {
      const element = host.audioElement;
      if (!element || element.error?.code === SRC_NOT_SUPPORTED) {
        // As the element refuses it, but at once.
        throw new DOMException('The source failed to load.', 'NotSupportedError');
      }
      host._engine.play(undefined, from);
    },
    move: (to) => place(to),
    setEnd: () => {},
    pause: () => host._engine.pause(),
    // Not its `stop()`, which rewinds the element to 0.
    silence(at) {
      host._engine.pause();
      place(at);
    },
    place,
    endTakes: () => {},
    tell(news) {
      // First, so that the last `daw-timeupdate` comes before the event.
      // A refusal moves nothing: the stop before it, if any, was followed.
      if (news.what !== 'refused') host._followPlayState();
      if (!isAudioChanging) host._announcements.playback(news, playback.getSnapshot);
      if (news.what === 'refused') {
        if (news.error !== warnedRefusal) {
          console.warn('[dawcore] <daw-player> play() failed: ' + String(news.error));
        }
        warnedRefusal = null;
      }
      tellPage(host, news);
    },
  });

  return {
    ...playback,
    audioChanged() {
      // The stop is not the user's; one of the user's that is not said yet is.
      host._announcements.keepPlayback();
      isAudioChanging = true;
      try {
        playback.send({ type: 'audioChanged' });
      } finally {
        isAudioChanging = false;
      }
    },
    refusedLate(error) {
      warnedRefusal = error;
      playback.send({ type: 'refused', error });
    },
  };
}
