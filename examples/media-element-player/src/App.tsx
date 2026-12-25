import { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { loadWaveformData, WaveformViewOptions } from '@waveform-playlist/browser';
import {
  MediaElementProvider,
  MediaElementWaveform,
  type MediaElementTrackConfig,
} from '@waveform-playlist/browser/media-element';
import { Controls } from './Controls';

// Audio + pre-computed `.dat` peaks, served from website/static (Vite publicDir).
const AUDIO_SRC = '/media/audio/AlbertKader_Ubiquitous/08_Bass.opus';
const PEAKS_SRC = '/media/audio/AlbertKader_Ubiquitous/08_Bass.dat';

const Page = styled.main`
  max-width: 980px;
  margin: 0 auto;
  padding: 2.5rem 1.5rem 4rem;
  color: #e6e6ea;
  font-family:
    system-ui,
    -apple-system,
    sans-serif;
`;

const Header = styled.header`
  margin-bottom: 1.5rem;

  h1 {
    margin: 0 0 0.4rem;
    color: #d08070;
    font-size: 1.5rem;
    letter-spacing: 0.02em;
  }
  p {
    margin: 0;
    color: #9a9aa6;
    font-size: 0.95rem;
  }
  code {
    font-family: 'Courier New', monospace;
    color: #c49a6c;
  }
`;

const Banner = styled.div`
  padding: 0.9rem 1.1rem;
  border: 1px solid #d08070;
  border-radius: 0.5rem;
  background: rgba(208, 128, 112, 0.12);
  color: #f0c4bb;
  font-size: 0.9rem;
`;

const Status = styled.div`
  padding: 2rem;
  text-align: center;
  color: #9a9aa6;
`;

export function App() {
  const [track, setTrack] = useState<MediaElementTrackConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preservesPitch, setPreservesPitch] = useState(true);
  // Stable: the provider creates its player again when `onError` (or `onReady`,
  // `createPlayout`) gets a new identity, which stops playback.
  // Shown above the player, which stays mounted: the provider reports both a
  // player that could not be created and media that failed to load.
  const [playerError, setPlayerError] = useState<string | null>(null);
  const handlePlayoutError = useCallback(
    (err: Error) => setPlayerError('Player error: ' + err.message),
    []
  );

  // Load the pre-computed waveform peaks once, then build the single-track config.
  useEffect(() => {
    let cancelled = false;
    loadWaveformData(PEAKS_SRC)
      .then((waveformData) => {
        if (!cancelled) {
          setTrack({ source: AUDIO_SRC, waveformData, name: 'Bass — AlbertKader “Ubiquitous”' });
        }
      })
      .catch((err) => {
        if (!cancelled) setError('Failed to load waveform data: ' + String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Page>
      <Header>
        <h1>MediaElement starter</h1>
        <p>
          Single-track playback with pitch-preserving speed — no <code>tone</code>, no{' '}
          <code>@waveform-playlist/playout</code>.
        </p>
      </Header>

      {error && <Banner role="alert">{error}</Banner>}
      {/* Shown only: the provider announces audio that could not be loaded. */}
      {playerError && <Banner>{playerError}</Banner>}

      {!error && !track && <Status>Loading waveform…</Status>}

      {!error && track && (
        <MediaElementProvider
          track={track}
          samplesPerPixel={512}
          preservesPitch={preservesPitch}
          // Surface a player that could not be created (e.g. a missing peer) and
          // media that failed to load.
          onError={handlePlayoutError}
        >
          <Controls preservesPitch={preservesPitch} onPreservesPitchChange={setPreservesPitch} />
          <WaveformViewOptions waveHeight={140} barWidth={2} barGap={0}>
            <MediaElementWaveform />
          </WaveformViewOptions>
        </MediaElementProvider>
      )}
    </Page>
  );
}
