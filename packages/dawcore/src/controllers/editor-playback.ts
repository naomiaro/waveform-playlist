import { createPlayback } from '@waveform-playlist/core';
import type { AnnotationData, Announcer, Playback, PlayNews } from '@waveform-playlist/core';
import { endTakes } from '@waveform-playlist/engine';
import type { Arrangement, EditorEngine } from '@waveform-playlist/engine';
import { isAnnotationTrackIn } from '../annotations/annotation-play';
import type { AnnotationPlayTrack, PlayedAnnotation } from '../annotations/annotation-play';
import type { DawErrorDetail, DawSeekDetail } from '../events';

/** What the play state needs from `<daw-editor>`. */
export interface EditorPlaybackHost extends HTMLElement {
  readonly _engine: EditorEngine | null;
  /** What the editor says to a screen reader. */
  readonly _announcements: Announcer;
  /** The audio context `_engine` plays on. */
  readonly _engineContext: AudioContext | null;
  readonly _arrangement: Arrangement;
  readonly canPlay: boolean;
  /** Another arrangement is being handed in: a play asked for now would be of the one that goes. */
  readonly _isSwapping: boolean;
  readonly _playheadHeld: boolean;
  readonly _selectionStartTime: number;
  readonly _selectionEndTime: number;
  _ensureEngine(): Promise<EditorEngine>;
  /** The annotations of `track` without the moves of an edge drag in progress. */
  _committedPlayAnnotations(track: AnnotationPlayTrack): readonly AnnotationData[];
  /** Run or rest the playhead as the play state now says. */
  _followPlayState(): void;
}

const EVENT_NAMES = {
  starting: 'daw-starting',
  playing: 'daw-play',
  paused: 'daw-pause',
  stopped: 'daw-stop',
} as const;

function tellPage(host: EditorPlaybackHost, news: PlayNews): void {
  const send = <T>(name: string, detail?: T) =>
    host.dispatchEvent(new CustomEvent<T>(name, { bubbles: true, composed: true, detail }));
  if (news.what === 'seeked') {
    send<DawSeekDetail>('daw-seek', { time: news.at });
  } else if (news.what === 'refused') {
    const operation = news.during === 'seek' ? 'seek' : 'play';
    console.warn('[dawcore] Playback failed (' + operation + '): ' + String(news.error));
    send<DawErrorDetail>('daw-error', { operation, error: news.error });
  } else {
    send(EVENT_NAMES[news.what]);
  }
}

/** The one play state of a `<daw-editor>` (#1341): core's, over the editor's engine. */
export function createEditorPlayback(host: EditorPlaybackHost): Playback<PlayedAnnotation> {
  // A running audio context does not say it: Tone's adapter throws on a play
  // before its own `init()`, and the native one waits there for Safari's output.
  const initialised = new WeakSet<EditorEngine>();
  /** Not when the page has played the engine again meanwhile: that play stays where it began. */
  const place = (at: number) => {
    const engine = host._engine;
    if (engine && !engine.getState().isPlaying) engine.seek(at);
  };

  const playback = createPlayback<PlayedAnnotation>({
    now() {
      const engine = host._engine;
      return {
        isReady:
          engine !== null && initialised.has(engine) && host._engineContext?.state === 'running',
        canPlay: host.canPlay && !host._isSwapping,
        isTakeRunning: host._playheadHeld,
        isLooping: engine?.getState().isLoopEnabled ?? false,
        selection: { start: host._selectionStartTime, end: host._selectionEndTime },
        annotation: ({ track, id }) =>
          isAnnotationTrackIn(track, host)
            ? host._committedPlayAnnotations(track).find((a) => a.id === id)
            : undefined,
        isContinuous: ({ track }) => track.continuousPlay && isAnnotationTrackIn(track, host),
      };
    },
    position: () => host._engine?.getCurrentTime() ?? null,
    async prepare() {
      const engine = await host._ensureEngine();
      // Resumes the audio context, which needs a user's gesture (Tone's adapter
      // does that once: its later `init()` does nothing).
      await engine.init();
      initialised.add(engine);
    },
    start: (from, end) => host._engine?.play(from, end),
    move(to, end) {
      host._engine?.seek(to);
      host._engine?.setPlayEnd(end);
    },
    setEnd: (end) => host._engine?.setPlayEnd(end),
    pause: () => host._engine?.pause(),
    silence(at) {
      try {
        host._engine?.stop();
      } finally {
        place(at);
      }
    },
    place,
    endTakes: () => endTakes(host._arrangement),
    tell(news) {
      // First, so that the last `daw-timeupdate` comes before the event.
      host._followPlayState();
      if (!host._isSwapping) host._announcements.playback(news, playback.getSnapshot);
      tellPage(host, news);
    },
  });
  return playback;
}
