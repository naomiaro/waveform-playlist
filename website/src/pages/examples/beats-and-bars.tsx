import React from 'react';
import Layout from '@theme/Layout';
import Head from '@docusaurus/Head';
import { createLazyExample } from '../../components/BrowserOnlyWrapper';
import { AudioCredits } from '../../components/AudioCredits';

const LazyExample = createLazyExample(
  () => import('../../components/examples/BeatsAndBarsExample').then(m => ({ default: m.BeatsAndBarsExample }))
);

export default function BeatsAndBarsPage(): React.ReactElement {
  return (
    <Layout
      title="Beats & Bars"
      description="Musical timescale with bar and beat markers, BPM, time signatures, and snap-to-grid for multitrack audio editing in the browser."
    >
      <Head>
        <meta property="og:title" content="Beats & Bars Example - Waveform Playlist" />
        <meta property="og:description" content="Musical timescale with bar and beat markers, BPM, time signatures, and snap-to-grid for multitrack audio editing in the browser." />
        <meta property="og:image" content="https://naomiaro.github.io/waveform-playlist/img/social/example-beats-and-bars.png" />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Beats & Bars Example - Waveform Playlist" />
        <meta name="twitter:description" content="Musical timescale with bar and beat markers, BPM, time signatures, and snap-to-grid for multitrack audio editing in the browser." />
        <meta name="twitter:image" content="https://naomiaro.github.io/waveform-playlist/img/social/example-beats-and-bars.png" />
      </Head>
      <main className="container margin-vert--lg">
        <h1>Beats &amp; Bars Example</h1>
        <p>
          Timescale displays the bars and beats of the song, from its tempos and
          time signature: let the tempo halve at bar 5 and the bars after it are
          twice as wide. The tempo can be changed while nothing plays.
          One Snap value decides whether a dragged clip, a drawn selection and a
          click that seeks snap and to what, in either scale: Smart follows the ruler on screen, a musical value (a bar,
          a beat, a subdivision or a triplet) snaps to the tempo's grid, and a time
          value (a second down to a sample) snaps to that step. The Grid checkbox
          draws the timeline grid under the tracks, at the ruler's ticks in either
          scale.
        </p>

        <LazyExample />

        <div style={{ marginTop: '2rem' }}>
          <h2>Beats and seconds</h2>
          <p>
            A place in a song is counted in <strong>beats</strong>: quarter notes from the
            start, <code>0</code> for the first one, in every time signature. A bar
            of 4/4 is 4 beats long and a bar of 6/8 is 3, so bar 3 of a 4/4 song
            begins on beat 8.
          </p>
          <p>
            The tempo says how long a beat is. At <strong>120 BPM</strong> a beat
            is <code>60 / 120 = 0.5</code> seconds; at <strong>240 BPM</strong> it is half
            of that. A beat measures the place in the music and not the time on the
            clock, so what is placed by its beat stays in its bar when the tempo
            changes.
          </p>
          <p>
            Snap-to-grid moves a clip to the nearest line of the selected
            resolution (a bar, a beat or a subdivision).
          </p>
          <p style={{ marginTop: '1rem' }}>
            Try it: change the BPM above and watch the timescale markers shift
            as each bar occupies a different number of audio samples. Drag a
            clip with a musical snap value — it locks to the nearest line of that
            grid, in the Temporal scale too.
          </p>
        </div>

        <AudioCredits track="ubiquitous" />
      </main>
    </Layout>
  );
}
