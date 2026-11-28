import React from 'react';
import Layout from '@theme/Layout';
import Head from '@docusaurus/Head';
import { createLazyExample } from '../../components/BrowserOnlyWrapper';

const LazyMidiSplitExample = createLazyExample(() =>
  import('../../components/examples/MidiSplitExample').then((m) => ({ default: m.MidiSplitExample }))
);

const DESCRIPTION =
  'Split MIDI clips at the playhead: both halves keep the notes, each plays the part inside its own range';

export default function MidiSplitExamplePage(): React.ReactElement {
  return (
    <Layout title="MIDI Clip Splitting" description={DESCRIPTION}>
      <Head>
        <meta property="og:title" content="MIDI Clip Splitting - Waveform Playlist" />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="https://naomiaro.github.io/waveform-playlist/img/social/example-midi-split.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="MIDI Clip Splitting - Waveform Playlist" />
        <meta name="twitter:description" content={DESCRIPTION} />
        <meta name="twitter:image" content="https://naomiaro.github.io/waveform-playlist/img/social/example-midi-split.png" />
      </Head>
      <main className="container margin-vert--lg">
        <h1>MIDI Clip Splitting</h1>
        <p>
          Three MIDI tracks from one file, played with SoundFont samples. Click inside a clip to
          select its track and put the playhead there, then press <kbd>S</kbd> to split the clip at
          the playhead. <kbd>Cmd</kbd>/<kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes a split.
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
          <LazyMidiSplitExample />
        </div>

        <div style={{ marginTop: '2rem' }}>
          <h2>About This Example</h2>
          <p>This example demonstrates:</p>
          <ul>
            <li>
              Splitting a MIDI clip with <code>&lt;KeyboardShortcuts clipSplitting /&gt;</code>, and
              undoing it with the <code>undo</code> shortcuts or the Undo button
            </li>
            <li>
              Clip headers (<code>&lt;WaveformClipHeaders /&gt;</code>), which show where one clip
              ends and the next begins
            </li>
            <li>
              Both halves of a split keep the clip's notes, channel and program; each half plays and
              draws the notes inside its own range. A note that crosses the split is played by both
              halves: the left half releases it at the split and the right half strikes it again
              there (a SoundFont sample that does not loop, such as a piano, rings on past the
              split)
            </li>
          </ul>
          <h3>Keyboard Shortcuts</h3>
          <ul>
            <li>
              <kbd>S</kbd>: split the clip under the playhead on the selected track
            </li>
            <li>
              <kbd>Cmd</kbd>/<kbd>Ctrl</kbd>+<kbd>Z</kbd>: undo; <kbd>Cmd</kbd>/<kbd>Ctrl</kbd>+
              <kbd>Shift</kbd>+<kbd>Z</kbd>: redo
            </li>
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
