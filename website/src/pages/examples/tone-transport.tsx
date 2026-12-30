import React from 'react';
import Layout from '@theme/Layout';
import Head from '@docusaurus/Head';
import { createLazyExample } from '../../components/BrowserOnlyWrapper';

const LazyExample = createLazyExample(
  () => import('../../components/examples/ToneTransportExample').then(m => ({ default: m.ToneTransportExample }))
);

const TITLE = 'Tone Transport Example - Waveform Playlist';
const DESCRIPTION =
  "Clips in the editor, and your own Tone.js loops, sequences and events on Tone's Transport beside them, with a readout of how far apart they are.";
const IMAGE = 'https://naomiaro.github.io/waveform-playlist/img/social/example-tone-transport.png';

export default function ToneTransportPage(): React.ReactElement {
  return (
    <Layout title="Tone Transport" description={DESCRIPTION}>
      <Head>
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:image" content={IMAGE} />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={TITLE} />
        <meta name="twitter:description" content={DESCRIPTION} />
        <meta name="twitter:image" content={IMAGE} />
      </Head>
      <main className="container margin-vert--lg">
        <h1>Tone Transport Example</h1>
        <p>
          The clicks, the kick and the bass are clips of the editor. The hi-hat, the melody, the
          bell, the block and the echo are not: this page schedules them on <code>Tone.getTransport()</code>{' '}
          itself, in Tone's notation. The readout says how far apart the two are, from the times
          Tone gives the callbacks.
        </p>
        <LazyExample />
      </main>
    </Layout>
  );
}
