/**
 * Remark plugin for the `next` docs build: on every install command in a code
 * block or inline code, our packages get the `@next` dist-tag, so a reader of
 * the next docs installs the prereleases those docs describe.
 *
 *   npm install @waveform-playlist/browser tone
 *   → npm install @waveform-playlist/browser@next tone
 *
 * A command continued over several lines with a backslash is tagged on each
 * of them.
 *
 * The Markdown itself stays plain (`npm install @waveform-playlist/browser`)
 * and the stable build leaves it alone. Registered in docusaurus.config.ts
 * only when DOCS_CHANNEL is `next`.
 * Test: node --test website/src/remark/nextInstallTag.test.ts
 */

type Manager = 'npm' | 'pnpm' | 'yarn' | 'bun';

// One group per package manager: the verbs differ.
const INSTALL_COMMAND =
  /\b(?:(npm)\s+(?:install|i|add)|(pnpm)\s+(?:add|install|i)|(yarn)\s+add|(bun)\s+add)\s/;

// A word that names a manager where a command can start: alone, or glued to
// `;`, `&&`, `|`, `(` or a path. With the manager's verb after it (the verbs
// of INSTALL_COMMAND), a command starts there; `npm install pnpm` installs it.
const COMMAND_WORD = /(?:^|[;&|(/])(npm|pnpm|yarn|bun)$/;
const VERBS: Record<Manager, ReadonlySet<string>> = {
  npm: new Set(['install', 'i', 'add']),
  pnpm: new Set(['add', 'install', 'i']),
  yarn: new Set(['add']),
  bun: new Set(['add']),
};

// Options whose value is the name of a workspace package or a path, not a
// package to install, each as the package manager's own help gives it
// (`pnpm help add`, `npm install --help` and `npm help 7 config`,
// `bun add --help`, yarn's CLI page). Per manager: `-w` takes a workspace
// name in npm and is the switch `--workspace-root` in pnpm.
const VALUE_OPTIONS: Record<Manager, ReadonlySet<string>> = {
  npm: new Set(['-w', '--workspace', '--prefix', '-C']),
  pnpm: new Set(['--filter', '-F', '--filter-prod', '-C', '--dir']),
  yarn: new Set(['--cwd']),
  bun: new Set(['--cwd', '--filter', '-F']),
};

// A package of ours that names no version or tag yet. The lookahead keeps
// `@waveform-playlist/browser@16` and subpaths like `@waveform-playlist/browser/tone`;
// the lookbehind keeps a name that is part of something else: a URL's path,
// a `#ref`, the value of an assignment (`NAME=@dawcore/x`, a quoted
// `"--opt=@dawcore/x"`).
const OWN_PACKAGE = /(?<![/#=])(@(?:waveform-playlist|dawcore)\/[a-z0-9][a-z0-9-]*)(?![\w@/-])/g;

// A line that goes on at the next one (the `\r` of a Windows line ending
// stays on the line after the split at `\n`).
const CONTINUED = /\\\r?$/;

const NEXT_TAG = '@next';

/** Where the reading of a command stands. */
interface Reading {
  /** The package manager whose command is being read. */
  manager: Manager;
  /** The word before was an option that takes a value: the next word is that value. */
  valueNext: boolean;
}

interface TaggedWords extends Reading {
  words: string[];
}

/** Tags our packages in the words of a command, except the values of the manager's options. */
const tagWords = (command: string, from: Reading): TaggedWords =>
  // Split with the whitespace kept, so the line is put together again as it was.
  command.split(/(\s+)/).reduce<TaggedWords>(
    (state, word, at, all) => {
      const keep = (change: Partial<Reading>) => ({
        ...state,
        ...change,
        words: [...state.words, word],
      });
      // Whitespace, and the backslash of a continued line, are between words.
      if (word.trim() === '' || word === '\\') return keep({});
      // A value is a value whatever it is called (`--cwd bun`), and what
      // separates two commands (`&&`, `;`) takes the place of a missing one.
      if (state.valueNext) return keep({ valueNext: false });
      // Another command on the line (`… && pnpm add …`): its own options from
      // here. `all` alternates words and whitespace: the next word is two on.
      const named = COMMAND_WORD.exec(word)?.[1] as Manager | undefined;
      const manager = named && VERBS[named].has(all[at + 2] ?? '') ? named : state.manager;
      // `--filter\` at the end of a line: the option, then the continuation.
      if (VALUE_OPTIONS[manager].has(word.replace(/\\$/, ''))) {
        return keep({ manager, valueNext: true });
      }
      // An option written with its value, `--opt=value`, quoted or not: the
      // value is not a package to install, whatever the option is.
      if (word.startsWith('-') && word.includes('=')) return keep({ manager });
      return {
        ...state,
        manager,
        words: [...state.words, word.replace(OWN_PACKAGE, (name) => name + NEXT_TAG)],
      };
    },
    { ...from, words: [] }
  );

interface TaggedLine {
  line: string;
  /** Set when the command goes on at the next line: where its reading stands. */
  goesOn: Reading | null;
}

/** Tags our packages on one line: from its install command on, or all of a continued line. */
const tagLine = (line: string, continued: Reading | null): TaggedLine => {
  // Only the command is rewritten: a shell comment may name a package too.
  const commentAt = line.search(/(^|\s)#/);
  const code = commentAt === -1 ? line : line.slice(0, commentAt);
  const found = continued ? null : INSTALL_COMMAND.exec(code);
  if (!continued && !found) return { line, goesOn: null };
  // What stands before the command on its line (an `import`, a `cd … &&`) is not part of it.
  const start = found ? found.index : 0;
  // The command's first word names the manager; `npm` is only where the reading starts.
  const tagged = tagWords(code.slice(start), continued ?? { manager: 'npm', valueNext: false });
  // No shell continues a comment that ends with a backslash.
  const goesOn = commentAt === -1 && CONTINUED.test(line);
  return {
    line: code.slice(0, start) + tagged.words.join('') + line.slice(code.length),
    goesOn: goesOn ? { manager: tagged.manager, valueNext: tagged.valueNext } : null,
  };
};

interface Tagged {
  lines: string[];
  /** The reading of an install command whose line before ended with a backslash. */
  continued: Reading | null;
}

export const tagInstallCommands = (text: string): string =>
  text
    .split('\n')
    .reduce<Tagged>(
      ({ lines, continued }, line) => {
        const tagged = tagLine(line, continued);
        return { lines: [...lines, tagged.line], continued: tagged.goesOn };
      },
      { lines: [], continued: null }
    )
    .lines.join('\n');

interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
}

const CODE_NODE_TYPES = new Set(['code', 'inlineCode']);

const visit = (node: MarkdownNode, onNode: (node: MarkdownNode) => void): void => {
  onNode(node);
  node.children?.forEach((child) => visit(child, onNode));
};

export default function remarkNextInstallTag() {
  // A remark transformer edits the tree it is given in place; that is the API.
  return (tree: MarkdownNode): void => {
    visit(tree, (node) => {
      if (CODE_NODE_TYPES.has(node.type) && typeof node.value === 'string') {
        node.value = tagInstallCommands(node.value);
      }
    });
  };
}
