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

const INSTALL_COMMAND =
  /\b(?:npm\s+(?:install|i|add)|pnpm\s+(?:add|install|i)|yarn\s+add|bun\s+add)\s/;

// A package of ours that names no version or tag yet. The lookahead keeps
// `@waveform-playlist/browser@16` and subpaths like `@waveform-playlist/browser/tone`;
// the lookbehind keeps a name that is part of something else: a URL's path,
// a `#ref`, the value of `--filter=`.
const OWN_PACKAGE = /(?<![/#=])(@(?:waveform-playlist|dawcore)\/[a-z0-9][a-z0-9-]*)(?![\w@/-])/g;

// What comes before the value of pnpm's filter option: the name of a
// workspace package, not a package to install.
const FILTER_OPTION = /(?:--filter|-F)\s+$/;

// A line that goes on at the next one (the `\r` of a Windows line ending
// stays on the line after the split at `\n`).
const CONTINUED = /\\\r?$/;

const NEXT_TAG = '@next';

/** Tags our packages on one line of an install command. */
const tagCommandLine = (line: string): string => {
  // Only the command is rewritten: a shell comment after it may name a package too.
  const commentAt = line.search(/\s#/);
  const command = commentAt === -1 ? line : line.slice(0, commentAt);
  const comment = commentAt === -1 ? '' : line.slice(commentAt);
  const tagged = command.replace(OWN_PACKAGE, (name: string, _own: string, at: number) =>
    FILTER_OPTION.test(command.slice(0, at)) ? name : name + NEXT_TAG
  );
  return tagged + comment;
};

interface Tagged {
  lines: string[];
  /** The line before was (part of) an install command and ended with a backslash. */
  inCommand: boolean;
}

export const tagInstallCommands = (text: string): string =>
  text
    .split('\n')
    .reduce<Tagged>(
      ({ lines, inCommand }, line) => {
        const isCommand = inCommand || INSTALL_COMMAND.test(line);
        return {
          lines: [...lines, isCommand ? tagCommandLine(line) : line],
          inCommand: isCommand && CONTINUED.test(line),
        };
      },
      { lines: [], inCommand: false }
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
