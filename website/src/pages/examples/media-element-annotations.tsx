import { sitePath } from '../../utils/sitePath';
import React from 'react';
import Layout from '@theme/Layout';
import Head from '@docusaurus/Head';
import { createLazyExample } from '../../components/BrowserOnlyWrapper';

const LazyMediaElementAnnotationsExample = createLazyExample(() =>
  import('../../components/examples/MediaElementAnnotationsExample').then((m) => ({
    default: m.MediaElementAnnotationsExample,
  }))
);

const TITLE = 'Media Element Annotations Example';
const DESCRIPTION =
  'Time-synced annotations on a streamed audio file, using HTMLAudioElement playback and pre-computed peaks';
const IMAGE =
  'https://naomiaro.github.io/waveform-playlist/img/social/example-media-element-annotations.png';

export default function MediaElementAnnotationsExamplePage(): React.ReactElement {
  return (
    <Layout title={TITLE} description={DESCRIPTION}>
      <Head>
        <meta property="og:title" content={`${TITLE} - Waveform Playlist`} />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:image" content={IMAGE} />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={`${TITLE} - Waveform Playlist`} />
        <meta name="twitter:description" content={DESCRIPTION} />
        <meta name="twitter:image" content={IMAGE} />
      </Head>
      <main className="container margin-vert--lg">
        <h1>Media Element Annotations</h1>
        <p style={{ marginBottom: '1rem' }}>
          Time-synced annotations with <code>MediaElementProvider</code>: the audio is
          streamed by an <code>HTMLAudioElement</code> (no Tone.js, no decoding of the whole file)
          and the waveform comes from pre-computed peaks. The boxes under the waveform and the
          text list follow playback; click a box, or a row of the list, to play its annotation.
        </p>

        <LazyMediaElementAnnotationsExample />

        <div style={{ marginTop: '2rem' }}>
          <h2>Keyboard Shortcuts</h2>
          <p>
            <code>Space</code>, <code>Escape</code> and <code>0</code> work anywhere on the page. The
            annotation keys work while focus is in the annotation boxes or in the list. Each of the two
            is one <code>Tab</code> stop, as the ARIA listbox and grid patterns ask: <code>Tab</code>{' '}
            moves focus to the selected annotation (else the one selected last, else the first), and the
            arrow keys move it from annotation to annotation. In the list, <code>F2</code> moves focus
            into a row's fields and buttons, and <code>Escape</code> brings it back to the row.
          </p>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid var(--ifm-color-emphasis-300)' }}>
                <th style={{ textAlign: 'left', padding: '0.5rem' }}>Key</th>
                <th style={{ textAlign: 'left', padding: '0.5rem' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>Space</code></td>
                <td style={{ padding: '0.5rem' }}>Play / pause</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>0</code></td>
                <td style={{ padding: '0.5rem' }}>Rewind to the start</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>↑</code> / <code>←</code></td>
                <td style={{ padding: '0.5rem' }}>Select previous annotation</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>↓</code> / <code>→</code></td>
                <td style={{ padding: '0.5rem' }}>Select next annotation</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>Home</code></td>
                <td style={{ padding: '0.5rem' }}>Select first annotation</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>End</code></td>
                <td style={{ padding: '0.5rem' }}>Select last annotation</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>Escape</code></td>
                <td style={{ padding: '0.5rem' }}>Stop while playing; in the boxes or the list, deselect annotation when stopped</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>Enter</code></td>
                <td style={{ padding: '0.5rem' }}>Play the focused annotation (and select it)</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>[</code> / <code>]</code></td>
                <td style={{ padding: '0.5rem' }}>Move selected annotation start earlier / later (Editable Annotations on)</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>Shift + [</code> / <code>Shift + ]</code></td>
                <td style={{ padding: '0.5rem' }}>Move selected annotation end earlier / later (Editable Annotations on)</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>F2</code></td>
                <td style={{ padding: '0.5rem' }}>In the list, with Editable Annotations on: move focus into the row, to edit its text</td>
              </tr>
              <tr style={{ borderBottom: '1px solid var(--ifm-color-emphasis-200)' }}>
                <td style={{ padding: '0.5rem' }}><code>Escape</code> / <code>Enter</code></td>
                <td style={{ padding: '0.5rem' }}>In the text of a row: back to the row</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: '2rem' }}>
          <h2>What to try</h2>
          <ul>
            <li>
              <strong>Continuous Play</strong> on: playback runs through the annotations and the
              highlight follows it. Off: a clicked annotation plays to its end and stops.
            </li>
            <li>
              <strong>Editable Annotations</strong>: drag the edges of a box to move an annotation boundary,
              and edit the text in the list.
            </li>
            <li>
              <strong>Link Endpoints</strong>: dragging a boundary also moves the boundary of the
              annotation next to it.
            </li>
          </ul>
        </div>

        <p style={{ marginTop: '1.5rem' }}>
          See the{' '}
          <a href={sitePath('/docs/react/guides/media-element-playout')}>
            Media Element Playout guide
          </a>{' '}
          and the <a href={sitePath('/docs/react/guides/annotations')}>Annotations guide</a>.
        </p>
      </main>
    </Layout>
  );
}
