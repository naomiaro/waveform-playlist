import React from 'react';
import Layout from '@theme/Layout';
import Head from '@docusaurus/Head';
import Link from '@docusaurus/Link';
import { createLazyExample } from '../../components/BrowserOnlyWrapper';

const LazyMultipleViewsExample = createLazyExample(() =>
  import('../../components/examples/MultipleViewsExample').then((m) => ({ default: m.MultipleViewsExample }))
);

const DESCRIPTION =
  'Two views of one playlist under one provider: both follow playback, keep their own zoom anchor and draw the spectrogram, one of them built from low-level parts';

export default function MultipleViewsExamplePage(): React.ReactElement {
  return (
    <Layout title="Multiple Views" description={DESCRIPTION}>
      <Head>
        <meta property="og:title" content="Multiple Views - Waveform Playlist" />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="https://naomiaro.github.io/waveform-playlist/img/social/example-multiple-views.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Multiple Views - Waveform Playlist" />
        <meta name="twitter:description" content={DESCRIPTION} />
        <meta name="twitter:image" content="https://naomiaro.github.io/waveform-playlist/img/social/example-multiple-views.png" />
      </Head>
      <main className="container margin-vert--lg">
        <h1>Multiple Views</h1>
        <p>
          One <code>WebAudioProvider</code>, two views of the same tracks at different row heights and widths.
          Play, zoom or click in either view: both follow the playhead, each keeps its own place
          when you zoom, and both draw the spectrogram.
        </p>

        <div
          style={{
            marginTop: '2rem',
            padding: '2rem',
            background: 'var(--ifm-background-surface-color)',
            borderRadius: '8px',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.1)',
            border: '1px solid var(--ifm-color-emphasis-300)',
          }}
        >
          <LazyMultipleViewsExample />
        </div>

        <div style={{ marginTop: '2rem' }}>
          <h2>About This Example</h2>
          <p>This example demonstrates:</p>
          <ul>
            <li>
              Two views under one provider: they share zoom, selection and playback, and each
              follows the playhead in its own width (automatic scroll)
            </li>
            <li>
              A zoom keeps each view in place: the view under the mouse keeps the time under the
              pointer, the other keeps the selection, the cursor or its centre
            </li>
            <li>
              View 1 composed from the view parts (<code>&lt;WaveformRoot&gt;</code>
              ); view 2 built from <code>@dawcore/react/ui</code>: <code>WaveformFrame</code>,{' '}
              <code>SmartScale</code>, <code>SpectrogramChannel</code> and{' '}
              <code>PlayheadWithMarker</code>. It registers its scrolling element with{' '}
              <code>usePlaybackControls().registerScrollContainer</code>, and its spectrogram rows
              pass <code>getViewNumber</code> and <code>getScrollContainer</code>
            </li>
            <li>
              Removing view 1 leaves view 2 following; restoring it adds it again
            </li>
          </ul>
          <p>
            The guide: <Link to="/docs/react/guides/composing-the-view">Composing the view</Link>.
          </p>
          <h3>Keyboard Shortcuts</h3>
          <ul>
            <li>
              <kbd>Space</kbd>: play or pause; <kbd>Escape</kbd>: stop; <kbd>0</kbd>: back to the
              start
            </li>
          </ul>
        </div>
      </main>
    </Layout>
  );
}
