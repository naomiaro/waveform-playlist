/**
 * A page served over plain HTTP from another machine is not a secure context,
 * and `crypto.randomUUID` does not exist there (#1313). The ids the elements
 * and the editor generate need only `crypto.getRandomValues()`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../elements/daw-annotation';
import '../elements/daw-audio-clip';
import '../elements/daw-track';
import '../index';
import type { DawAnnotationElement } from '../elements/daw-annotation';
import type { DawAudioClipElement } from '../elements/daw-audio-clip';
import type { DawTrackElement } from '../elements/daw-track';
import {
  makeAudioFile,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  stubFetch,
  stubPeakPipeline,
} from './helpers/editor-harness';

const UUID_V7 = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

describe('generated ids on a page without crypto.randomUUID', () => {
  beforeEach(() => {
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    vi.stubGlobal('crypto', { getRandomValues });
  });
  afterEach(() => {
    document.body.innerHTML = '';
    restoreFetch();
    vi.unstubAllGlobals();
  });

  it('the page has no randomUUID (the premise)', () => {
    expect(crypto.randomUUID).toBeUndefined();
  });

  it('a <daw-track> gets a track id', () => {
    const track = document.createElement('daw-track') as DawTrackElement;
    expect(track.trackId).toMatch(new RegExp(`^track_${UUID_V7}$`));
  });

  it('a <daw-audio-clip> gets a clip id', () => {
    const clip = document.createElement('daw-audio-clip') as DawAudioClipElement;
    expect(clip.clipId).toMatch(new RegExp(`^clip_${UUID_V7}$`));
  });

  it('a <daw-annotation> gets an annotation id', () => {
    const annotation = document.createElement('daw-annotation') as DawAnnotationElement;
    expect(annotation.annotationId).toMatch(new RegExp(`^annotation_${UUID_V7}$`));
  });

  describe('the editor', () => {
    const TRACK_ID = new RegExp(`^track_${UUID_V7}$`);
    const CLIP_ID = new RegExp(`^clip_${UUID_V7}$`);
    const mount = async () => {
      stubFetch({ '/a.opus': 'ok' });
      return mountEditor({
        adapter: makeFakeAdapter().adapter,
        before: (editor) => stubPeakPipeline(editor),
      });
    };

    it('addTrack() gives a track id, and its clip a clip id', async () => {
      const editor = await mount();
      await editor.addTrack({ clips: [{ src: '/a.opus' }] });
      const [track] = editor.arrangement.getTracks();
      expect(track.id).toMatch(TRACK_ID);
      expect(track.clips[0].id).toMatch(CLIP_ID);
    });

    it('addClip() gives a clip id', async () => {
      const editor = await mount();
      const trackId = await editor.addTrack({});
      const clipId = await editor.addClip(trackId, { src: '/a.opus' });
      expect(clipId).toMatch(CLIP_ID);
    });

    it('loadFiles() gives a track id, and its clip a clip id', async () => {
      const editor = await mount();
      const { loaded, failed } = await editor.loadFiles([makeAudioFile('one.wav')]);
      expect(failed).toEqual([]);
      expect(loaded).toEqual([expect.stringMatching(TRACK_ID)]);
      expect(editor.arrangement.getTracks()[0].clips[0].id).toMatch(CLIP_ID);
    });
  });
});
