// What the provider entries give a consumer: the names of `.`, `/web-audio`,
// `/media-element` and `/tone-adapter` (#892: the providers and what works
// under one of them are in subpaths). For the tests that ask whether a name
// of the provider code is public, not which entry has it.
import * as root from '../../index';
import * as webAudio from '../../web-audio';
import * as mediaElement from '../../media-element';
import * as toneAdapter from '../../tone-adapter';

export const publicApi: Record<string, unknown> = {
  ...root,
  ...webAudio,
  ...mediaElement,
  ...toneAdapter,
};
