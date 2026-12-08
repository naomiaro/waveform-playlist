import { describe, it, expect } from 'vitest';
import { sourceLabel } from '../sourceLabel';

describe('sourceLabel', () => {
  it.each([
    ['a plain relative URL', 'media/a.mp3', 'media/a.mp3'],
    ['a query string and a fragment', 'https://x/a.mp3?token=SECRET#t=1', 'https://x/a.mp3'],
    [
      'a user name and password',
      'https://alice:s3cret@x.example/a.mp3?t=T',
      'https://x.example/a.mp3',
    ],
    ['a user name only', 'https://alice@x.example/a.mp3', 'https://x.example/a.mp3'],
    ['an @ in the path only', 'https://x.example/@alice/a.mp3', 'https://x.example/@alice/a.mp3'],
    ['an @ in the query only', 'https://x.example/a.mp3?to=a@b', 'https://x.example/a.mp3'],
    ['a relative URL with an @', 'media/@2x/a.mp3', 'media/@2x/a.mp3'],
    ['a protocol-relative URL', '//alice:pw@x.example/a.mp3', '//x.example/a.mp3'],
    ['leading white space', '  https://alice:pw@x.example/a.mp3', 'https://x.example/a.mp3'],
    ['one slash after the scheme', 'https:/alice:pw@x.example/a.mp3', 'https://x.example/a.mp3'],
    ['backslashes for slashes', 'https:\\\\alice:pw@x.example\\a.mp3', 'https://x.example/a.mp3'],
    [
      'a fragment and no query',
      'https://x.example/a.mp3#access_token=T',
      'https://x.example/a.mp3',
    ],
    ['a data: URL', 'data:audio/wav;base64,AAAA', 'data: URL'],
    ['a blob: URL', 'blob:https://x/abc-123', 'blob: URL'],
  ])('%s', (_name, src, label) => {
    expect(sourceLabel(src)).toBe(label);
  });

  it('calls a File by its name and any other Blob "Blob"', () => {
    expect(sourceLabel(new File(['x'], 'kick.wav'))).toBe('kick.wav');
    expect(sourceLabel(new Blob(['x']))).toBe('Blob');
  });
});
