// Run with: node --test website/src/remark/nextInstallTag.test.ts
// (website's `test` script; at the root `pnpm test:website`, not part of `pnpm test:unit`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import remarkNextInstallTag, { tagInstallCommands } from './nextInstallTag.ts';

test('tags each of our packages on an npm install line', () => {
  assert.equal(
    tagInstallCommands(
      'npm install @waveform-playlist/browser @waveform-playlist/core tone @dnd-kit/react'
    ),
    'npm install @waveform-playlist/browser@next @waveform-playlist/core@next tone @dnd-kit/react'
  );
});

test('tags @dawcore packages and the pnpm, yarn and bun forms', () => {
  assert.equal(
    tagInstallCommands('pnpm add @dawcore/components'),
    'pnpm add @dawcore/components@next'
  );
  assert.equal(tagInstallCommands('yarn add @dawcore/wam'), 'yarn add @dawcore/wam@next');
  assert.equal(tagInstallCommands('bun add @dawcore/midi'), 'bun add @dawcore/midi@next');
  assert.equal(tagInstallCommands('npm i @dawcore/transport'), 'npm i @dawcore/transport@next');
});

test('leaves a comment after the command alone', () => {
  assert.equal(
    tagInstallCommands('npm install @dawcore/transport  # pairs with @waveform-playlist/core'),
    'npm install @dawcore/transport@next  # pairs with @waveform-playlist/core'
  );
});

test('leaves a package that already names a version or tag', () => {
  assert.equal(
    tagInstallCommands('npm install @waveform-playlist/browser@16 @dawcore/components@next'),
    'npm install @waveform-playlist/browser@16 @dawcore/components@next'
  );
});

test('leaves a subpath on an install line: a tag does not go inside a path', () => {
  assert.equal(
    tagInstallCommands('npm install @waveform-playlist/browser/tone @dawcore/transport'),
    'npm install @waveform-playlist/browser/tone @dawcore/transport@next'
  );
});

test('leaves lines that are not install commands', () => {
  const lines = [
    "import { Waveform } from '@waveform-playlist/browser';",
    "import { effects } from '@waveform-playlist/browser/tone';",
    'npm install tone@next',
    'pnpm build',
  ].join('\n');
  assert.equal(tagInstallCommands(lines), lines);
});

test('changes only the install lines of a multi-line block', () => {
  assert.equal(
    tagInstallCommands(
      '# Native Web Audio\nnpm install @dawcore/transport\n# or\nnpm install @waveform-playlist/playout tone'
    ),
    '# Native Web Audio\nnpm install @dawcore/transport@next\n# or\nnpm install @waveform-playlist/playout@next tone'
  );
});

test('tags the lines an install command is continued on with a backslash', () => {
  assert.equal(
    tagInstallCommands(
      'npm install @waveform-playlist/browser \\\n  @waveform-playlist/core \\\n  tone @dawcore/midi\nnpx @dawcore/components'
    ),
    'npm install @waveform-playlist/browser@next \\\n  @waveform-playlist/core@next \\\n  tone @dawcore/midi@next\nnpx @dawcore/components'
  );
});

test('tags a continued line of a block with Windows line endings', () => {
  assert.equal(
    tagInstallCommands('npm install @waveform-playlist/browser \\\r\n  @dawcore/midi\r\nnpm test'),
    'npm install @waveform-playlist/browser@next \\\r\n  @dawcore/midi@next\r\nnpm test'
  );
});

test('leaves the continuation of a line that is not an install command', () => {
  const lines = 'echo @dawcore/transport \\\n  @dawcore/midi';
  assert.equal(tagInstallCommands(lines), lines);
});

test('leaves the value of a --filter option', () => {
  assert.equal(
    tagInstallCommands('pnpm add --filter @waveform-playlist/browser @dawcore/midi'),
    'pnpm add --filter @waveform-playlist/browser @dawcore/midi@next'
  );
  assert.equal(
    tagInstallCommands('pnpm add --filter=@waveform-playlist/browser @dawcore/midi'),
    'pnpm add --filter=@waveform-playlist/browser @dawcore/midi@next'
  );
  assert.equal(
    tagInstallCommands('pnpm add -F @waveform-playlist/browser @dawcore/midi'),
    'pnpm add -F @waveform-playlist/browser @dawcore/midi@next'
  );
});

// Each option is in the package manager's own help: `pnpm help add` (8.15),
// `npm install --help` and `npm help 7 config` (11.19), `bun add --help`,
// and yarn's CLI page for `--cwd`.
const VALUE_OPTIONS = [
  ['pnpm add', '--filter'],
  ['pnpm add', '-F'],
  ['pnpm add', '--filter-prod'],
  ['pnpm add', '-C'],
  ['pnpm add', '--dir'],
  ['npm install', '-w'],
  ['npm install', '--workspace'],
  ['npm install', '--prefix'],
  ['npm install', '-C'],
  ['yarn add', '--cwd'],
  ['bun add', '--cwd'],
  ['bun add', '--filter'],
  ['bun add', '-F'],
] as const;

for (const [command, option] of VALUE_OPTIONS) {
  test(`leaves the value of ${command} ${option}, in each way of writing it`, () => {
    const forms = [
      `${option} @waveform-playlist/browser`,
      `${option} "@waveform-playlist/browser"`,
      `${option} '@waveform-playlist/browser'`,
      `${option}=@waveform-playlist/browser`,
      `${option}="@waveform-playlist/browser"`,
      `${option} \\\n  @waveform-playlist/browser`,
      `${option}\\\n  @waveform-playlist/browser`,
    ];
    for (const form of forms) {
      assert.equal(
        tagInstallCommands(`${command} ${form} @dawcore/midi`),
        `${command} ${form} @dawcore/midi@next`
      );
      assert.equal(
        tagInstallCommands(`${command} @dawcore/midi ${form}`),
        `${command} @dawcore/midi@next ${form}`
      );
    }
  });
}

test('an option takes a value only in the package manager that defines it', () => {
  // pnpm's -w is --workspace-root, a switch: what follows is a package.
  assert.equal(tagInstallCommands('pnpm add -w @dawcore/midi'), 'pnpm add -w @dawcore/midi@next');
  assert.equal(
    tagInstallCommands('pnpm add -w \\\n  @dawcore/midi'),
    'pnpm add -w \\\n  @dawcore/midi@next'
  );
  // An option that only starts like one with a value is not that option.
  assert.equal(
    tagInstallCommands('npm install --workspaces @dawcore/midi'),
    'npm install --workspaces @dawcore/midi@next'
  );
});

test('a line with two package managers reads each command with its own options', () => {
  assert.equal(
    tagInstallCommands(
      'npm install @dawcore/midi && pnpm add --filter @waveform-playlist/browser @dawcore/transport'
    ),
    'npm install @dawcore/midi@next && pnpm add --filter @waveform-playlist/browser @dawcore/transport@next'
  );
  assert.equal(
    tagInstallCommands(
      'npm install -w @waveform-playlist/core @dawcore/midi && pnpm add -w @dawcore/transport'
    ),
    'npm install -w @waveform-playlist/core @dawcore/midi@next && pnpm add -w @dawcore/transport@next'
  );
  // A value still waited for does not pass to the next command: the `&&` takes its place.
  assert.equal(
    tagInstallCommands('npm install -w && pnpm add @dawcore/midi'),
    'npm install -w && pnpm add @dawcore/midi@next'
  );
});

test('a package manager installed as a package does not start a command', () => {
  for (const name of ['pnpm', 'yarn']) {
    assert.equal(
      tagInstallCommands(`npm install ${name} -w @waveform-playlist/core @dawcore/x`),
      `npm install ${name} -w @waveform-playlist/core @dawcore/x@next`
    );
  }
});

test('a second command starts where its manager is glued to what separates the two', () => {
  const second = 'pnpm add --filter @waveform-playlist/browser @dawcore/y';
  const tagged = 'pnpm add --filter @waveform-playlist/browser @dawcore/y@next';
  assert.equal(
    tagInstallCommands(`npm install @dawcore/x;${second}`),
    `npm install @dawcore/x@next;${tagged}`
  );
  assert.equal(
    tagInstallCommands(`npm install @dawcore/x &&${second}`),
    `npm install @dawcore/x@next &&${tagged}`
  );
  assert.equal(
    tagInstallCommands(`npm install @dawcore/x && (${second})`),
    `npm install @dawcore/x@next && (${tagged})`
  );
  assert.equal(
    tagInstallCommands(`npm install @dawcore/x && /usr/bin/${second}`),
    `npm install @dawcore/x@next && /usr/bin/${tagged}`
  );
  assert.equal(
    tagInstallCommands(`npm install @dawcore/x |${second}`),
    `npm install @dawcore/x@next |${tagged}`
  );
});

test('a second command starts at each verb of its manager', () => {
  // The verbs of INSTALL_COMMAND, which the word reader repeats.
  for (const verb of ['add', 'install', 'i']) {
    assert.equal(
      tagInstallCommands(
        `npm install @dawcore/a && pnpm ${verb} --filter @waveform-playlist/browser @dawcore/b`
      ),
      `npm install @dawcore/a@next && pnpm ${verb} --filter @waveform-playlist/browser @dawcore/b@next`
    );
    assert.equal(
      tagInstallCommands(
        `pnpm add @dawcore/a && npm ${verb} -w @waveform-playlist/core @dawcore/b`
      ),
      `pnpm add @dawcore/a@next && npm ${verb} -w @waveform-playlist/core @dawcore/b@next`
    );
  }
  for (const manager of ['yarn', 'bun']) {
    assert.equal(
      tagInstallCommands(`npm install @dawcore/a && ${manager} add --cwd @dawcore/dir @dawcore/b`),
      `npm install @dawcore/a@next && ${manager} add --cwd @dawcore/dir @dawcore/b@next`
    );
  }
});

test('a value named like a package manager is a value', () => {
  assert.equal(
    tagInstallCommands('yarn add --cwd npm -w @dawcore/midi'),
    'yarn add --cwd npm -w @dawcore/midi@next'
  );
  assert.equal(
    tagInstallCommands('yarn add --cwd npm @dawcore/midi'),
    'yarn add --cwd npm @dawcore/midi@next'
  );
});

test('a continuation line that holds another manager command starts with the manager it continues', () => {
  assert.equal(
    tagInstallCommands(
      'pnpm add @dawcore/midi \\\n  --filter @waveform-playlist/browser && npm install -w @waveform-playlist/core @dawcore/transport'
    ),
    'pnpm add @dawcore/midi@next \\\n  --filter @waveform-playlist/browser && npm install -w @waveform-playlist/core @dawcore/transport@next'
  );
  // A package that stands before the second command on the continued line is still tagged.
  assert.equal(
    tagInstallCommands(
      'npm install @dawcore/a \\\n  @dawcore/b && pnpm add --filter @waveform-playlist/browser @dawcore/c'
    ),
    'npm install @dawcore/a@next \\\n  @dawcore/b@next && pnpm add --filter @waveform-playlist/browser @dawcore/c@next'
  );
  // The manager the line ends with is the one the next line continues.
  assert.equal(
    tagInstallCommands('npm install tone && pnpm add \\\n  -w @dawcore/midi'),
    'npm install tone && pnpm add \\\n  -w @dawcore/midi@next'
  );
});

test('leaves a comment that starts the line', () => {
  const lines = ['# npm install @dawcore/midi', '  # pnpm add @dawcore/midi'].join('\n');
  assert.equal(tagInstallCommands(lines), lines);
});

test('a comment that ends with a backslash is not continued', () => {
  const lines = ['npm install tone # then @dawcore/midi \\', 'echo @dawcore/transport'].join('\n');
  assert.equal(tagInstallCommands(lines), lines);
  const whole = ['# npm install tone \\', '@dawcore/transport'].join('\n');
  assert.equal(tagInstallCommands(whole), whole);
});

test('leaves what comes before the install command on its line', () => {
  assert.equal(
    tagInstallCommands("import x from '@dawcore/midi'; // npm install @dawcore/midi"),
    "import x from '@dawcore/midi'; // npm install @dawcore/midi@next"
  );
  assert.equal(
    tagInstallCommands('cd packages/@dawcore/x && echo @dawcore/y && npm i @dawcore/midi'),
    'cd packages/@dawcore/x && echo @dawcore/y && npm i @dawcore/midi@next'
  );
});

test('leaves the value of an option it does not know, written with =', () => {
  for (const value of ['@dawcore/x', '"@dawcore/x"', "'@dawcore/x'"]) {
    assert.equal(
      tagInstallCommands(`npm install --some-option=${value} @dawcore/midi`),
      `npm install --some-option=${value} @dawcore/midi@next`
    );
  }
});

test('leaves a name that is the value of an assignment', () => {
  assert.equal(
    tagInstallCommands('npm install @dawcore/y NAME=@dawcore/x'),
    'npm install @dawcore/y@next NAME=@dawcore/x'
  );
  assert.equal(
    tagInstallCommands('npm install "--opt=@dawcore/x" @dawcore/y'),
    'npm install "--opt=@dawcore/x" @dawcore/y@next'
  );
});

test('a quoted package is tagged inside its quotes', () => {
  assert.equal(
    tagInstallCommands('npm install "@dawcore/midi"'),
    'npm install "@dawcore/midi@next"'
  );
});

test('leaves a name inside a URL or after a #', () => {
  const lines = [
    'npm install https://www.npmjs.com/package/@waveform-playlist/browser',
    'npm install naomiaro/waveform-playlist#@dawcore/components',
  ].join('\n');
  assert.equal(tagInstallCommands(lines), lines);
});

test('tags the target of an npm alias', () => {
  assert.equal(
    tagInstallCommands('npm install wp@npm:@waveform-playlist/browser'),
    'npm install wp@npm:@waveform-playlist/browser@next'
  );
});

test('the plugin rewrites code and inline code, not prose', () => {
  const tree = {
    type: 'root',
    children: [
      { type: 'code', lang: 'bash', value: 'npm install @waveform-playlist/annotations' },
      {
        type: 'paragraph',
        children: [
          { type: 'text', value: 'Run npm install @waveform-playlist/midi, or ' },
          { type: 'inlineCode', value: 'npm install @waveform-playlist/midi' },
        ],
      },
    ],
  };
  remarkNextInstallTag()(tree);
  assert.equal(tree.children[0].value, 'npm install @waveform-playlist/annotations@next');
  const paragraph = tree.children[1].children ?? [];
  assert.equal(paragraph[0].value, 'Run npm install @waveform-playlist/midi, or ');
  assert.equal(paragraph[1].value, 'npm install @waveform-playlist/midi@next');
});
