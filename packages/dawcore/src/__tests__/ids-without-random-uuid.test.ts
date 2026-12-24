/**
 * A page served over plain HTTP from another machine is not a secure context,
 * and `crypto.randomUUID` does not exist there (#1313). The ids the elements
 * and the editor generate need only `crypto.getRandomValues()`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../elements/daw-annotation';
import '../elements/daw-clip';
import '../elements/daw-track';
import type { DawAnnotationElement } from '../elements/daw-annotation';
import type { DawClipElement } from '../elements/daw-clip';
import type { DawTrackElement } from '../elements/daw-track';

const UUID_V7 = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

describe('generated ids on a page without crypto.randomUUID', () => {
  beforeEach(() => {
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    vi.stubGlobal('crypto', { getRandomValues });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('the page has no randomUUID (the premise)', () => {
    expect(crypto.randomUUID).toBeUndefined();
  });

  it('a <daw-track> gets a track id', () => {
    const track = document.createElement('daw-track') as DawTrackElement;
    expect(track.trackId).toMatch(new RegExp(`^track_${UUID_V7}$`));
  });

  it('a <daw-clip> gets a clip id', () => {
    const clip = document.createElement('daw-clip') as DawClipElement;
    expect(clip.clipId).toMatch(new RegExp(`^clip_${UUID_V7}$`));
  });

  it('a <daw-annotation> gets an annotation id', () => {
    const annotation = document.createElement('daw-annotation') as DawAnnotationElement;
    expect(annotation.annotationId).toMatch(new RegExp(`^annotation_${UUID_V7}$`));
  });
});
