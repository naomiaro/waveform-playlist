/**
 * The axe violations the example pages have today, each against the open
 * issue that fixes it. `e2e/axe.spec.ts` fails on a violation no entry
 * matches, and on an entry, or one of its selectors or colour pairs, that
 * matches nothing on a page it names: the PR that fixes an issue removes its
 * entries, or the pages, selectors or pairs it fixed.
 *
 * Add an entry only for an open issue that describes the violation (skill
 * `accessibility`: search the open issues, and put a finding on an existing
 * subject into that issue's body). A new page with an old violation gets its
 * name added to the entry's `pages`.
 *
 * A node matches an entry when the rule is the same, the page is in `pages`,
 * the element matches one of `selectors` (when given) and axe reports one of
 * `colors` for it (when given). `colors` is for `color-contrast`: a pair
 * names a colour of a theme or a page, whichever element draws it. Every
 * selector and every pair must match on every page the entry names, so an
 * alternative found on only some pages is an entry of its own.
 *
 * An entry names a kind of failure on a page, not each element: another
 * nameless dnd-kit draggable, or another button in the theme's #0091ff, on
 * a page the entry names passes. That is the same defect, and the issue's
 * fix removes all of them; counting elements would fail whenever a page gains
 * a track. Keep selectors as narrow as the defect, so a different cause on
 * the same page cannot hide behind an entry.
 */

/** A React example route, as `AREAS.react.routes` lists it, or a dawcore-native page file. */
export type PageName = `/examples/${string}` | `${string}.html`;

/** The surface a page belongs to: the Docusaurus site or the dawcore-native example. */
export type Surface = 'react' | 'webcomponents';

export interface ColorPair {
  readonly fg: string;
  readonly bg: string;
}

export interface KnownViolation {
  /** The axe rule id; its page is https://dequeuniversity.com/rules/axe/4.14/<rule>. */
  readonly rule: string;
  /** The open issue that fixes it. */
  readonly issue: number;
  /** What fails, in a few words, for the failure message. */
  readonly what: string;
  /** CSS selectors, any of which the failing element matches (tested inside the element's own shadow root). */
  readonly selectors?: readonly string[];
  /** `color-contrast` only: text and background colours axe reports, lowercase `#rrggbb`; any pair matches. */
  readonly colors?: readonly ColorPair[];
  /** The pages it is on, or every page of one surface but those in `except`. */
  readonly pages:
    | readonly PageName[]
    | { readonly all: Surface; readonly except?: readonly PageName[] };
}

const DND_KIT_DRAGGABLE = '[aria-roledescription="draggable"]';

export const KNOWN: readonly KnownViolation[] = [
  // React: dnd-kit's attributes (#1112) and target sizes (#1111)
  {
    rule: 'aria-command-name',
    issue: 1112,
    what: 'dnd-kit draggable with role="button" and no name (clip containers, trim handles, annotation handles)',
    selectors: [DND_KIT_DRAGGABLE],
    pages: [
      '/examples/annotations',
      '/examples/beats-and-bars',
      '/examples/custom-drag-setup',
      '/examples/effects',
      '/examples/fades',
      '/examples/flexible-api',
      '/examples/media-element',
      '/examples/media-element-annotations',
      '/examples/midi',
      '/examples/minimal',
      '/examples/mobile-annotations',
      '/examples/mobile-multi-clip',
      '/examples/multi-clip',
      '/examples/multiple-views',
      '/examples/stem-tracks',
      '/examples/stereo',
      '/examples/styling',
      '/examples/wam-effects',
      '/examples/waveform-data',
    ],
  },
  {
    rule: 'nested-interactive',
    issue: 1112,
    what: 'clip container role="button" that holds the header and trim handles',
    selectors: ['[data-clip-container]'],
    pages: [
      '/examples/beats-and-bars',
      '/examples/custom-drag-setup',
      '/examples/mobile-multi-clip',
      '/examples/multi-clip',
    ],
  },
  {
    rule: 'target-size',
    issue: 1111,
    what: 'track Volume slider, 5 px high (39.6 to 124.5 px wide by page)',
    selectors: ['input[type="range"][aria-label^="Volume, "]'],
    pages: [
      '/examples/annotations',
      '/examples/beats-and-bars',
      '/examples/custom-drag-setup',
      '/examples/effects',
      '/examples/midi',
      '/examples/midi-split',
      '/examples/mir-spectrogram',
      '/examples/mobile-multi-clip',
      '/examples/multi-clip',
      '/examples/stem-tracks',
      '/examples/stereo',
      '/examples/wam-effects',
      '/examples/waveform-data',
    ],
  },
  {
    rule: 'target-size',
    issue: 1111,
    what: 'track Pan slider, 5 px high (45.5 to 124.5 px wide by page)',
    selectors: ['input[type="range"][aria-label^="Pan, "]'],
    pages: [
      '/examples/annotations',
      '/examples/beats-and-bars',
      '/examples/custom-drag-setup',
      '/examples/midi',
      '/examples/midi-split',
      '/examples/mir-spectrogram',
      '/examples/mobile-multi-clip',
      '/examples/multi-clip',
      '/examples/stem-tracks',
      '/examples/stereo',
      '/examples/wam-effects',
      '/examples/waveform-data',
    ],
  },
  {
    rule: 'target-size',
    issue: 1111,
    what: 'dnd-kit drag targets: annotation handles 8×30 px, clip headers 22 px high',
    selectors: [DND_KIT_DRAGGABLE],
    pages: ['/examples/annotations', '/examples/custom-drag-setup', '/examples/mobile-annotations'],
  },
  {
    rule: 'target-size',
    issue: 1111,
    what: 'Remove track button, 20×16 px',
    selectors: ['button[title^="Remove track "]'],
    pages: ['/examples/effects'],
  },
  {
    rule: 'target-size',
    issue: 1111,
    what: 'track reorder rail: grip 16×20 px, Move track up/down 16×14 px',
    selectors: [
      'button[aria-label^="Drag to reorder track "]',
      'button[aria-label^="Move track up "]',
      'button[aria-label^="Move track down "]',
    ],
    pages: ['/examples/stem-tracks'],
  },

  // React: theme colours (#1110)
  {
    rule: 'color-contrast',
    issue: 1110,
    what: 'control buttons, white on #0091ff (3.23:1): the light theme, and the styling page in both',
    colors: [{ fg: '#ffffff', bg: '#0091ff' }],
    pages: [
      '/examples/annotations',
      '/examples/beats-and-bars',
      '/examples/custom-drag-setup',
      '/examples/effects',
      '/examples/fades',
      '/examples/media-element',
      '/examples/media-element-annotations',
      '/examples/midi',
      '/examples/midi-split',
      '/examples/minimal',
      '/examples/mir-spectrogram',
      '/examples/mobile-annotations',
      '/examples/mobile-multi-clip',
      '/examples/multi-clip',
      '/examples/multiple-views',
      '/examples/recording',
      '/examples/stem-tracks',
      '/examples/stereo',
      '/examples/styling',
      '/examples/wam-effects',
      '/examples/waveform-data',
    ],
  },
  {
    rule: 'color-contrast',
    issue: 1110,
    what: "SegmentedVUMeter's default label colour #888 on white (3.54:1)",
    colors: [{ fg: '#888888', bg: '#ffffff' }],
    pages: ['/examples/recording'],
  },

  // React: scroll areas with nothing focusable (#1122)
  {
    rule: 'scrollable-region-focusable',
    issue: 1122,
    what: "a view's scroll container (WaveformFrame's ScrollArea) with no focusable control in it",
    selectors: ['[data-scroll-container]'],
    pages: ['/examples/multiple-views', '/examples/recording'],
  },
  {
    rule: 'scrollable-region-focusable',
    issue: 1122,
    what: 'AnnotationText list',
    // The container has no attribute of its own: it is the div whose rows hold the
    // id label (AnnotationItem > AnnotationHeader > AnnotationInfo > AnnotationIdLabel).
    selectors: ['div:has(> div > div > div > span[contenteditable])'],
    pages: ['/examples/media-element-annotations'],
  },

  // React example pages and the docs site (#1121)
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'docs site primary #ff6b6b as text on white (2.77:1): active navbar link, instruction labels',
    colors: [{ fg: '#ff6b6b', bg: '#ffffff' }],
    pages: { all: 'react' },
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    // Depends on the browser: under Playwright's Desktop Chrome device (a Windows
    // user agent) the hint reads `ctrl`, which axe checks; on macOS it is `⌘`, which it does not.
    what: 'docs site search hint key, #bec3c9 on #ebedf0 (1.51:1)',
    colors: [{ fg: '#bec3c9', bg: '#ebedf0' }],
    pages: { all: 'react' },
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'white on the docs site primary #ff6b6b (2.77:1): FX, Browse community plugins, On',
    colors: [{ fg: '#ffffff', bg: '#ff6b6b' }],
    pages: ['/examples/effects', '/examples/media-element', '/examples/wam-effects'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'effects page: reverb chip #ff4757 on #ff9999 (1.63:1)',
    colors: [{ fg: '#ff4757', bg: '#ff9999' }],
    pages: ['/examples/effects'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'effects page: Remove, white on #fa383e (3.68:1)',
    colors: [{ fg: '#ffffff', bg: '#fa383e' }],
    pages: ['/examples/effects'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'effects page: Clear All, #fa383e on white (3.68:1)',
    colors: [{ fg: '#fa383e', bg: '#ffffff' }],
    pages: ['/examples/effects'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'media-element page, dark theme: On, white on #63c75f (2.12:1)',
    colors: [{ fg: '#ffffff', bg: '#63c75f' }],
    pages: ['/examples/media-element'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'example pages: muted text in --ifm-color-emphasis-600, #8d949e on the code background #f6f7f8 (2.85:1)',
    colors: [{ fg: '#8d949e', bg: '#f6f7f8' }],
    pages: ['/examples/styling', '/examples/wc-multiclip', '/examples/wc-player'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'styling page: captions in --ifm-color-emphasis-600, #8d949e on white (3.06:1)',
    colors: [{ fg: '#8d949e', bg: '#ffffff' }],
    pages: ['/examples/styling'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'waveform-data page: figures #e6a700 on #fff8e6 (2:1)',
    colors: [{ fg: '#e6a700', bg: '#fff8e6' }],
    pages: ['/examples/waveform-data'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'waveform-data page, dark theme: #a89078 on #4d3800 (3.68:1)',
    colors: [{ fg: '#a89078', bg: '#4d3800' }],
    pages: ['/examples/waveform-data'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'recording page: Radix --gray-9 text (3.3:1 light, 3.79:1 and 3.68:1 dark)',
    colors: [
      { fg: '#8b8d98', bg: '#ffffff' },
      { fg: '#696e77', bg: '#0d0d0e' },
      { fg: '#696e77', bg: '#111113' },
    ],
    pages: ['/examples/recording'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'recording page: Radix soft button #0c74ce on #e6f4fe (4.25:1)',
    colors: [{ fg: '#0c74ce', bg: '#e6f4fe' }],
    pages: ['/examples/recording'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'annotations page: the "(Fn+←)" hints at opacity 0.6 (4.31 to 4.41:1)',
    selectors: ['span[style*="opacity: 0.6"]'],
    pages: ['/examples/annotations'],
  },
  {
    rule: 'target-size',
    issue: 1121,
    what: 'effects page: FX button, 148×22 px',
    selectors: ['button[title="Configure track effects"]'],
    pages: ['/examples/effects'],
  },
  {
    rule: 'meta-viewport',
    issue: 1121,
    what: 'mobile pages block zoom (maximum-scale=1, user-scalable=no)',
    selectors: ['meta[name="viewport"]'],
    pages: ['/examples/mobile-annotations', '/examples/mobile-multi-clip'],
  },
  {
    rule: 'label',
    issue: 1121,
    what: 'file input with no label',
    selectors: ['input[type="file"]'],
    pages: [
      '/examples/annotations',
      '/examples/effects',
      '/examples/midi',
      '/examples/mir-spectrogram',
      '/examples/newtracks',
      '/examples/recording',
    ],
  },
  {
    rule: 'select-name',
    issue: 1121,
    what: 'effects page: the category, effect and export mode selects, with no label',
    selectors: ['select'],
    pages: ['/examples/effects'],
  },
  {
    rule: 'button-name',
    issue: 1121,
    what: 'flexible-api page: Radix Switch and Select trigger with no name',
    selectors: ['button[role="switch"]', 'button[role="combobox"]'],
    pages: ['/examples/flexible-api'],
  },
  {
    rule: 'aria-input-field-name',
    issue: 1121,
    what: 'flexible-api page: Radix Slider thumb with no name',
    selectors: ['[role="slider"]'],
    pages: ['/examples/flexible-api'],
  },
  {
    rule: 'heading-order',
    issue: 1121,
    what: 'an h3 straight after the page h1',
    selectors: ['h3'],
    pages: [
      '/examples/effects',
      '/examples/fades',
      '/examples/flexible-api',
      '/examples/media-element',
      '/examples/styling',
      '/examples/wam-effects',
      '/examples/wc-player',
    ],
  },

  // dawcore: track controls (#1111, #493) and scroll areas (#1122)
  {
    rule: 'target-size',
    issue: 1111,
    what: 'Volume and Pan inputs, 96.9×20 px (80.9×20 in the custom row of controls-slot.html)',
    selectors: ['input[type="range"][part="control"]'],
    pages: [
      '/examples/wc-basic',
      '/examples/wc-multiclip',
      'analyser.html',
      'annotations.html',
      'basic.html',
      'beats-grid.html',
      'controls-slot.html',
      'effects.html',
      'mixer.html',
      'multiclip.html',
      'sonnet.html',
      'spectrogram.html',
    ],
  },
  {
    rule: 'target-size',
    issue: 1111,
    what: 'Mute and Move track buttons, 18 px high',
    selectors: ['button[part="control"]'],
    pages: ['controls-slot.html', 'multiclip.html'],
  },
  {
    rule: 'color-contrast',
    issue: 493,
    what: "slider label and value parts: the pages' own #c49a6c, drawn at the slider's built-in opacity 0.6 (3.23 to 3.35:1)",
    selectors: ['[part="label"]', '[part="value"]'],
    pages: ['controls-slot.html', 'mixer.html'],
  },
  {
    rule: 'scrollable-region-focusable',
    issue: 1122,
    what: "daw-editor's scroll area with nothing focusable in it",
    selectors: ['.scroll-area'],
    pages: ['/examples/wc-multiclip', 'beat-map-grid.html', 'beats-grid.html', 'sonnet.html'],
  },
  {
    rule: 'scrollable-region-focusable',
    issue: 1122,
    what: 'daw-annotation-list',
    selectors: ['daw-annotation-list'],
    pages: ['sonnet.html'],
  },

  // dawcore example pages (#1121)
  {
    rule: 'landmark-one-main',
    issue: 1121,
    what: 'example page with no <main>',
    pages: { all: 'webcomponents' },
  },
  {
    rule: 'region',
    issue: 1121,
    what: 'content outside a landmark (the page has no <main>)',
    pages: { all: 'webcomponents' },
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'automation page: pattern description #666 on #0f0f1a (3.31:1)',
    selectors: ['#pattern-desc'],
    pages: ['automation.html'],
  },
  {
    rule: 'color-contrast',
    issue: 1121,
    what: 'beat-map-grid page: "or" between the drop zones, #555 (2.55:1)',
    selectors: ['.or'],
    pages: ['beat-map-grid.html'],
  },
  {
    rule: 'label',
    issue: 1121,
    what: 'range input with no label (tempo, metronome volume)',
    selectors: ['input[type="range"]'],
    pages: ['beat-map-grid.html', 'metronome.html'],
  },
  {
    rule: 'select-name',
    issue: 1121,
    what: 'select with no label (count-in, microphone)',
    selectors: ['select'],
    pages: ['metronome.html', 'record.html'],
  },
];
