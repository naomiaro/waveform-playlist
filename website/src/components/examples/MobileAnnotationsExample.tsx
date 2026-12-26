/**
 * Mobile-optimized Annotations Example
 *
 * Demonstrates touch-friendly annotation editing:
 * - Touch delay (250ms) to distinguish drag from scroll gestures
 * - Simplified controls optimized for mobile screens
 * - Larger touch targets for annotation boundaries
 * - Streamlined UI with collapsible sections
 *
 * Usage tip: Touch and hold an annotation boundary to resize.
 * Tap an annotation to select it and play from that point.
 */
import { sitePath } from '../../utils/sitePath';
import React from 'react';
import styled from 'styled-components';
import { audioTrack } from '@waveform-playlist/core';
import {
  ClipInteractionOptions,
  PlayPauseButton,
  StopButton,
  AudioPosition,
  useActiveAnnotation,
  useAnnotations,
  WaveformTimescale,
  WaveformTracks,
  WaveformAnnotationBoxes,
  WaveformSelection,
  WaveformPlayhead,
  AnnotationList,
  WaveformViewOptions,
  useCreateAnnotationStore,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  ZoomInButton,
  ZoomOutButton,
  WaveformRoot,
  WaveformLoopRegion,
  useCreateArrangement,
  useArrangement,
  useArrangementSources,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import {
  AnnotationProvider,
  parseAeneas,
  ContinuousPlayCheckbox,
  LinkEndpointsCheckbox,
} from '@waveform-playlist/annotations';
import { useDocusaurusTheme } from '../../hooks/useDocusaurusTheme';
import { SourceLoadError } from './SourceLoadError';
import { LoadingBadge, LoadingBadgeFrame } from './LoadingBadge';

const SONNET_SRC = sitePath('/media/audio/sonnet.mp3');

// Full annotation data - Shakespeare's Sonnet 1
const mobileAnnotations = [
  {
    "begin": "0.000",
    "end": "2.680",
    "id": "f000001",
    "language": "eng",
    "lines": ["1"]
  },
  {
    "begin": "2.680",
    "end": "5.880",
    "id": "f000002",
    "language": "eng",
    "lines": ["From fairest creatures we desire increase,"]
  },
  {
    "begin": "5.880",
    "end": "9.240",
    "id": "f000003",
    "language": "eng",
    "lines": ["That thereby beauty's rose might never die,"]
  },
  {
    "begin": "9.240",
    "end": "11.920",
    "id": "f000004",
    "language": "eng",
    "lines": ["But as the riper should by time decease,"]
  },
  {
    "begin": "11.920",
    "end": "15.280",
    "id": "f000005",
    "language": "eng",
    "lines": ["His tender heir might bear his memory:"]
  },
  {
    "begin": "15.280",
    "end": "18.600",
    "id": "f000006",
    "language": "eng",
    "lines": ["But thou contracted to thine own bright eyes,"]
  },
  {
    "begin": "18.600",
    "end": "22.800",
    "id": "f000007",
    "language": "eng",
    "lines": ["Feed'st thy light's flame with self-substantial fuel,"]
  },
  {
    "begin": "22.800",
    "end": "25.680",
    "id": "f000008",
    "language": "eng",
    "lines": ["Making a famine where abundance lies,"]
  },
  {
    "begin": "25.680",
    "end": "31.240",
    "id": "f000009",
    "language": "eng",
    "lines": ["Thy self thy foe, to thy sweet self too cruel:"]
  },
  {
    "begin": "31.240",
    "end": "34.280",
    "id": "f000010",
    "language": "eng",
    "lines": ["Thou that art now the world's fresh ornament,"]
  },
  {
    "begin": "34.280",
    "end": "36.960",
    "id": "f000011",
    "language": "eng",
    "lines": ["And only herald to the gaudy spring,"]
  },
  {
    "begin": "36.960",
    "end": "40.680",
    "id": "f000012",
    "language": "eng",
    "lines": ["Within thine own bud buriest thy content,"]
  },
  {
    "begin": "40.680",
    "end": "44.560",
    "id": "f000013",
    "language": "eng",
    "lines": ["And tender churl mak'st waste in niggarding:"]
  },
  {
    "begin": "44.560",
    "end": "48.080",
    "id": "f000014",
    "language": "eng",
    "lines": ["Pity the world, or else this glutton be,"]
  },
  {
    "begin": "48.080",
    "end": "53.240",
    "id": "f000015",
    "language": "eng",
    "lines": ["To eat the world's due, by the grave and thee."]
  }
];

// Simplified annotation actions for mobile (larger touch targets)
const mobileAnnotationActions = [
  {
    text: '−',
    title: 'Shrink',
    repeats: true, // a step: a held Enter goes on
    action: (annotation: any) => {
      // Larger increment for touch; never past the annotation's own start.
      annotation.end -= Math.min(0.1, annotation.end - annotation.start);
    }
  },
  {
    text: '+',
    title: 'Extend',
    repeats: true, // a step: a held Enter goes on
    action: (annotation: any, i: number, annotations: any[]) => {
      // Larger increment for touch; annotations may touch but not overlap.
      const next = annotations[i + 1];
      annotation.end += Math.min(0.1, next ? next.start - annotation.end : Infinity);
    }
  },
];

const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  user-select: none;
  -webkit-user-select: none;
  overscroll-behavior: contain;
`;

const Instructions = styled.div`
  background: var(--ifm-background-surface-color, #f8f9fa);
  border: 1px solid var(--ifm-color-emphasis-300, #dadde1);
  border-radius: 8px;
  padding: 12px 16px;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ifm-font-color-base);

  strong {
    display: block;
    margin-bottom: 4px;
    color: var(--wfpl-primary-text);
  }

  ul {
    margin: 8px 0 0 0;
    padding-left: 20px;
  }

  li {
    margin-bottom: 4px;
  }

  li strong {
    display: inline;
    margin-bottom: 0;
  }
`;

const Controls = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px;
  background: var(--ifm-background-surface-color, #f8f9fa);
  border-radius: 8px;
  align-items: center;

  /* Make buttons larger on mobile */
  button {
    min-width: 44px;
    min-height: 44px;
    padding: 8px 12px;
  }
`;

const ControlGroup = styled.div`
  display: flex;
  gap: 4px;
  align-items: center;
`;

const Separator = styled.div`
  width: 1px;
  height: 32px;
  background: var(--ifm-color-emphasis-300, #ddd);
  margin: 0 4px;
`;

const AnnotationInfo = styled.div`
  padding: 12px;
  background: var(--ifm-background-surface-color, #f8f9fa);
  border-radius: 8px;
  font-size: 14px;

  p {
    margin: 0 0 8px 0;
  }

  strong {
    color: var(--wfpl-primary-text, #c92a2a);
  }
`;

// Shows the annotation the playhead is in while playing (`playingAnnotationId`)
// and, when nothing is playing, the selected one (`activeAnnotationId`).
// The playing annotation changes at every annotation boundary during playback.
// Reading it in this small component keeps the rest of the page from
// re-rendering each time.
const ActiveAnnotationInfo: React.FC = () => {
  const { annotations } = useAnnotations();
  const { activeAnnotationId, playingAnnotationId } = useActiveAnnotation();
  const shownId = playingAnnotationId ?? activeAnnotationId;
  const shownAnnotation = annotations.find(a => a.id === shownId);

  if (!shownAnnotation) return null;

  return (
    <AnnotationInfo>
      <p><strong>{playingAnnotationId !== null ? 'Playing:' : 'Selected:'}</strong> {shownAnnotation.lines?.join(' ') || 'No text'}</p>
      <p>
        Time: {shownAnnotation.start?.toFixed(2)}s - {shownAnnotation.end?.toFixed(2)}s
        ({((shownAnnotation.end || 0) - (shownAnnotation.start || 0)).toFixed(2)}s)
      </p>
    </AnnotationInfo>
  );
};

const MobileAnnotationsContent: React.FC = () => {
  const arrangement = useArrangement();
  const { isLoading } = useArrangementSources(arrangement);
  return (
    // touchOptimized: a touch must be held for 250 ms before it drags an
    // annotation edge, so a swipe still scrolls the waveform. The annotation
    // boxes read it from here.
    <ClipInteractionOptions touchOptimized>
      <Container>
        <Instructions>
          <strong>Touch Controls</strong>
          <ul>
            <li><strong>Play annotation:</strong> Tap an annotation box</li>
            <li><strong>Resize:</strong> Touch and hold boundary (250ms), then drag</li>
            <li><strong>Link Endpoints:</strong> Toggle to keep adjacent annotations connected</li>
            <li><strong>Scroll:</strong> Swipe left/right on the waveform</li>
          </ul>
        </Instructions>

        <Controls>
          <ControlGroup>
            <PlayPauseButton />
            <StopButton />
          </ControlGroup>

          <Separator />

          <ControlGroup>
            <ZoomInButton />
            <ZoomOutButton />
          </ControlGroup>

          <Separator />

          <ControlGroup>
            <AudioPosition />
          </ControlGroup>

          <Separator />

          <ControlGroup>
            <ContinuousPlayCheckbox />
            <LinkEndpointsCheckbox />
          </ControlGroup>

          <SourceLoadError arrangement={arrangement} />
        </Controls>

        <LoadingBadgeFrame>
          <WaveformViewOptions waveHeight={100} barWidth={4} barGap={0}>
            <WaveformRoot>
              <WaveformTimescale />
              <WaveformLoopRegion />
              <WaveformTracks />
              <WaveformAnnotationBoxes />
              <WaveformSelection />
              <WaveformPlayhead />
            </WaveformRoot>
          </WaveformViewOptions>
          <LoadingBadge active={isLoading}>Loading audio with annotations...</LoadingBadge>
        </LoadingBadgeFrame>
        <AnnotationList actions={mobileAnnotationActions} height={200} />

        <ActiveAnnotationInfo />
      </Container>
    </ClipInteractionOptions>
  );
};

export function MobileAnnotationsExample() {
  const { theme } = useDocusaurusTheme();
  // The arrangement owns the track and loads the sonnet: its row is empty until
  // the audio has loaded (a placeholder is drawn only for a clip with a
  // `duration` or peaks)
  const arrangement = useCreateArrangement(() => [audioTrack({ src: SONNET_SRC, name: 'Sonnet' })]);
  const createAdapter = useToneAdapter({ sampleRate: 48000 });
  // The owner of the annotations (#867).
  const annotationStore = useCreateAnnotationStore(() => mobileAnnotations.map(parseAeneas));

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      sampleRate={48000}
      samplesPerPixel={1024}
      mono
      automaticScroll={false}
      theme={theme}
      annotationStore={annotationStore}
      annotationList={{
        editable: true,
        linkEndpoints: true,
        isContinuousPlay: true,
      }}
    >
      <AnnotationProvider>
        <MobileAnnotationsContent />
      </AnnotationProvider>
    </WebAudioProvider>
  );
}
