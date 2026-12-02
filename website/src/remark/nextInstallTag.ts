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

const managerOf = (line: string): Manager | null => {
  const found = INSTALL_COMMAND.exec(line);
  return found ? ((found[1] ?? found[2] ?? found[3] ?? found[4]) as Manager) : null;
};

// Options whose value is the name of a workspace package or a path, not a
// package to install, each as the package manager's own help gives it
// (`pnpm help add`, `npm install --help` and `npm help 7 config`,
// `bun add --help`, yarn's CLI page). Per manager: `-w` takes a workspace
// name in npm and is the switch `--workspace-root` in pnpm.
const VALUE_OPTIONS: Record<Manager, ReadonlySet<string>> = {
  npm: new Set(['-w', '--workspace', '--prefix']),
  pnpm: new Set(['--filter', '-F', '--filter-prod', '-C', '--dir']),
  yarn: new Set(['--cwd']),
  bun: new Set(['--cwd', '--filter', '-F']),
};

// A package of ours that names no version or tag yet. The lookahead keeps
// `@waveform-playlist/browser@16` and subpaths like `@waveform-playlist/browser/tone`;
// the lookbehind keeps a name that is part of something else: a URL's path,
// a `#ref`, the value after an `=`.
const OWN_PACKAGE = /(?<![/#=])(@(?:waveform-playlist|dawcore)\/[a-z0-9][a-z0-9-]*)(?![\w@/-])/g;

// A line that goes on at the next one (the `\r` of a Windows line ending
// stays on the line after the split at `\n`).
const CONTINUED = /\\\r?$/;

const NEXT_TAG = '@next';

interface TaggedWords {
  words: string[];
  /** The word before was an option that takes a value: the next word is that value. */
  valueNext: boolean;
}

/** Tags our packages in the words of a command, except the values of `options`. */
const tagWords = (command: string, options: ReadonlySet<string>, valueNext: boolean): TaggedWords =>
  // Split with the whitespace kept, so the line is put together again as it was.
  command.split(/(\s+)/).reduce<TaggedWords>(
    (state, word) => {
      const keep = (next: boolean) => ({ words: [...state.words, word], valueNext: next });
      // Whitespace, and the backslash of a continued line, are between words.
      if (word.trim() === '' || word === '\\') return keep(state.valueNext);
      if (state.valueNext) return keep(false);
      // `--filter\` at the end of a line: the option, then the continuation.
      if (options.has(word.replace(/\\$/, ''))) return keep(true);
      const equalsAt = word.indexOf('=');
      if (equalsAt !== -1 && options.has(word.slice(0, equalsAt))) return keep(false);
      return {
        words: [...state.words, word.replace(OWN_PACKAGE, (name) => name + NEXT_TAG)],
        valueNext: false,
      };
    },
    { words: [], valueNext }
  );

/** Tags our packages on one line of an install command. */
const tagCommandLine = (line: string, manager: Manager, valueNext: boolean) => {
  // Only the command is rewritten: a shell comment after it may name a package too.
  const commentAt = line.search(/\s#/);
  const command = commentAt === -1 ? line : line.slice(0, commentAt);
  const comment = commentAt === -1 ? '' : line.slice(commentAt);
  const tagged = tagWords(command, VALUE_OPTIONS[manager], valueNext);
  return { line: tagged.words.join('') + comment, valueNext: tagged.valueNext };
};

interface Tagged {
  lines: string[];
  /** The manager of an install command whose line before ended with a backslash. */
  continued: Manager | null;
  /** That line ended with an option that takes a value. */
  valueNext: boolean;
}

export const tagInstallCommands = (text: string): string =>
  text
    .split('\n')
    .reduce<Tagged>(
      ({ lines, continued, valueNext }, line) => {
        const manager = continued ?? managerOf(line);
        if (manager === null) return { lines: [...lines, line], continued: null, valueNext: false };
        const tagged = tagCommandLine(line, manager, valueNext);
        const goesOn = CONTINUED.test(line);
        return {
          lines: [...lines, tagged.line],
          continued: goesOn ? manager : null,
          valueNext: goesOn && tagged.valueNext,
        };
      },
      { lines: [], continued: null, valueNext: false }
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
