import { sitePath } from '../../utils/sitePath';
import { useEffect, useRef } from 'react';
import '@dawcore/components';
import { NativePlayoutAdapter } from '@dawcore/transport';
import styles from './wc-example.module.css';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'daw-editor': any;
      'daw-track': any;
      'daw-audio-clip': any;
      'daw-keyboard-shortcuts': any;
      'daw-transport': any;
      'daw-play-pause-button': any;
      'daw-stop-button': any;
    }
  }
}

const TRACKS = [
  { src: sitePath('/media/audio/AlbertKader_Whiptails/03_Kick.opus'), name: 'Kick' },
  { src: sitePath('/media/audio/AlbertKader_Whiptails/05_Claps.opus'), name: 'Claps' },
  { src: sitePath('/media/audio/AlbertKader_Whiptails/06_HiHat.opus'), name: 'HiHat' },
  { src: sitePath('/media/audio/AlbertKader_Whiptails/07_Bass1.opus'), name: 'Bass' },
  { src: sitePath('/media/audio/AlbertKader_Whiptails/09_Synth1.opus'), name: 'Synth' },
];

export default function WcBasicExample() {
  const editorRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const editor = editorRef.current as any;
    if (!editor) return;
    const ctx = new AudioContext({ sampleRate: 48000 });
    editor.adapter = new NativePlayoutAdapter(ctx);
    return () => {
      ctx.close().catch(() => {});
    };
  }, []);

  return (
    <>
      <daw-editor
        ref={editorRef}
        id="wc-basic-editor"
        samples-per-pixel="1024"
        wave-height="80"
        timescale
        class={styles.editor}
      >
        {TRACKS.map((t) => (
          <daw-track key={t.src} src={t.src} name={t.name} />
        ))}
      </daw-editor>
      <daw-transport for="wc-basic-editor" class={styles.transport}>
        <daw-play-pause-button />
        <daw-stop-button />
      </daw-transport>
    </>
  );
}
