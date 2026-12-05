/**
 * Checks the area tags of the Playwright suite against `e2e/areas.ts`
 * (`pnpm test:areas`, part of CI).
 *
 * It reads the suite with `playwright test --list`, which starts no server
 * and no browser, and the text of the spec files, and fails when
 *   - a test has no surface tag (`@react` / `@webcomponents`), or both:
 *     a partial run would leave it out, or run it without its server;
 *   - a test carries a tag the table does not hold;
 *   - a title holds an `@`: Playwright reads `@word` in a title as a tag;
 *   - an area does not list a server one of its tests needs, lists one none
 *     of them needs, or has no test at all;
 *   - a spec holds a `@react` test and never reads `baseURL`, or a
 *     `@webcomponents` test and never reads `DAWCORE_NATIVE_URL` (a wrong
 *     surface tag; a spec that reads both is not checked for this);
 *   - the listing fails (its errors are printed) or lists no test;
 *   - a spec opens `${baseURL}/examples/<page>` and `react` does not list
 *     the page, or every test of the spec carries a feature that does not
 *     list it; or a feature lists a page none of its specs opens. A spec
 *     whose text reads `AREAS.react.routes` opens every page `react` lists.
 *
 * What it cannot see: any other route built from a variable
 * (`/examples/${route}`), and which test of a spec with mixed tags opens
 * which page. A route missing from an area costs its tests the page's
 * first compile.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MAX_LIST_BYTES = 256 * 1024 * 1024;
/** Variables of the caller's shell that would change what the listing prints. */
const ENV_NOT_PASSED_ON = [
  'E2E_AREA',
  'PLAYWRIGHT_JSON_OUTPUT_FILE',
  'PLAYWRIGHT_JSON_OUTPUT_NAME',
];
/** What a spec reads to load a page of each surface's server. */
const SURFACE_READS = {
  react: { word: 'baseURL', pages: 'the website' },
  webcomponents: { word: 'DAWCORE_NATIVE_URL', pages: 'the Vite example' },
};
const ROUTE_LITERAL = /baseURL\}(\/examples\/[a-z0-9-]+)/g;

/**
 * Every spec of a `--reporter=json` report as `{ file, line, titles, tags }`:
 * `titles` is the describe titles down to the test's own, tags have no `@`.
 */
export function flattenSpecs(report) {
  const fromSuite = (suite, path) => [
    ...(suite.specs ?? []).map((spec) => ({
      file: spec.file,
      line: spec.line,
      titles: [...path, spec.title],
      tags: (spec.tags ?? []).map((tag) => tag.replace(/^@/, '')),
    })),
    ...(suite.suites ?? []).flatMap((child) => fromSuite(child, [...path, child.title])),
  ];
  // The top suite is the file; its title is the file name, not a describe.
  return (report.suites ?? []).flatMap((fileSuite) => fromSuite(fileSuite, []));
}

const place = (test) => `e2e/${test.file}:${test.line} "${test.titles.join(' › ')}"`;

function surfaceProblem(own, surfaces) {
  if (own.length === 0) {
    return [`no surface tag (@${surfaces.join(' or @')})`];
  }
  return own.length > 1 ? [`two surface tags (@${own.join(', @')})`] : [];
}

function testProblems(test, { areas, surfaces }) {
  const unknown = test.tags
    .filter((tag) => !Object.hasOwn(areas, tag))
    .map((tag) => `unknown tag @${tag}`);
  const own = surfaces.filter((surface) => test.tags.includes(surface));
  const title = test.titles.some((part) => part.includes('@'))
    ? ['an @ in a title (Playwright reads @word in a title as a tag)']
    : [];
  return [...unknown, ...surfaceProblem(own, surfaces), ...title].map(
    (problem) => `${place(test)}: ${problem}`
  );
}

function areaProblems(name, tests, { areas, surfaces, surfaceServer }) {
  const tagged = tests.filter((test) => test.tags.includes(name));
  if (tagged.length === 0) {
    return [`no test is tagged @${name}`];
  }
  // A test with no surface tag or two is reported as that, and says nothing about servers.
  const needed = new Set(
    tagged
      .map((test) => surfaces.filter((surface) => test.tags.includes(surface)))
      .filter((own) => own.length === 1)
      .map(([surface]) => surfaceServer[surface])
  );
  const listed = areas[name].servers;
  return [
    ...[...needed]
      .filter((server) => !listed.includes(server))
      .map(
        (server) =>
          `the area ${name} does not list the server ${server}, which a test tagged @${name} needs`
      ),
    ...listed
      .filter((server) => !needed.has(server))
      .map(
        (server) =>
          `the area ${name} lists the server ${server} but no test tagged @${name} needs it`
      ),
  ];
}

/**
 * Problems the listing alone shows.
 * @param {{ file: string, line: number, titles: string[], tags: string[] }[]} tests
 * @param {{ areas: Record<string, { servers: readonly string[], routes: readonly string[] }>, surfaces: readonly string[], surfaceServer: Record<string, string> }} table
 * @returns {string[]} one line per problem
 */
export function findProblems(tests, table) {
  return [
    ...tests.flatMap((test) => testProblems(test, table)),
    ...Object.keys(table.areas).flatMap((name) => areaProblems(name, tests, table)),
  ];
}

/** What a spec that loops over every React page reads (`e2e/axe.spec.ts`). */
const ALL_REACT_ROUTES = 'AREAS.react.routes';

const routesOpened = (text, areas) => [
  ...new Set([
    ...[...text.matchAll(ROUTE_LITERAL)].map((m) => m[1]),
    ...(text.includes(ALL_REACT_ROUTES) ? areas.react.routes : []),
  ]),
];

function fileProblems(file, fileTests, text, { areas, surfaces }) {
  const wrongSurface = surfaces
    .filter((surface) => fileTests.some((test) => test.tags.includes(surface)))
    .filter((surface) => !text.includes(SURFACE_READS[surface].word))
    .map(
      (surface) =>
        `e2e/${file} holds a test tagged @${surface} and never reads ${SURFACE_READS[surface].word}: it cannot load a page of ${SURFACE_READS[surface].pages}`
    );
  // react lists every page; a feature every test of the spec carries lists the spec's pages.
  const mustList = [
    'react',
    ...Object.keys(areas).filter(
      (name) => !surfaces.includes(name) && fileTests.every((test) => test.tags.includes(name))
    ),
  ];
  const unlisted = routesOpened(text, areas).flatMap((route) =>
    mustList
      .filter((name) => !areas[name].routes.includes(route))
      .map(
        (name) => `e2e/${file} opens ${route}, which the area ${name} does not list in e2e/areas.ts`
      )
  );
  return [...wrongSurface, ...unlisted];
}

function unopenedRoutes(name, tests, sources, { areas }) {
  const files = [...new Set(tests.filter((test) => test.tags.includes(name)).map((t) => t.file))];
  const opened = new Set(files.flatMap((file) => routesOpened(sources[file] ?? '', areas)));
  return areas[name].routes
    .filter((route) => !opened.has(route))
    .map(
      (route) => `the area ${name} lists ${route} but no spec with a test tagged @${name} opens it`
    );
}

/**
 * Problems that need the text of the spec files.
 * @param {{ file: string, tags: string[] }[]} tests
 * @param {Record<string, string>} sources spec file (as the listing names it) to its text
 * @returns {string[]} one line per problem
 */
export function findSourceProblems(tests, sources, table) {
  const files = [...new Set(tests.map((test) => test.file))];
  const features = Object.keys(table.areas).filter((name) => !table.surfaces.includes(name));
  return [
    ...files.flatMap((file) =>
      fileProblems(
        file,
        tests.filter((test) => test.file === file),
        sources[file] ?? '',
        table
      )
    ),
    ...features.flatMap((name) => unopenedRoutes(name, tests, sources, table)),
  ];
}

function errorLines(errors) {
  return [
    'check-areas: playwright could not list the suite:',
    ...errors.map((error) => {
      const at = error.location ? `${error.location.file}:${error.location.line}: ` : '';
      return at + (error.message ?? JSON.stringify(error));
    }),
  ];
}

/**
 * The whole check over a parsed listing.
 * @param {{ report: object, sources: Record<string, string>, table: object }} input
 * @returns {{ code: 0 | 1, lines: string[] }} the exit code and what to print
 */
export function checkListing({ report, sources, table }) {
  if (report.errors?.length > 0) {
    return { code: 1, lines: errorLines(report.errors) };
  }
  const tests = flattenSpecs(report);
  if (tests.length === 0) {
    return { code: 1, lines: ['check-areas: playwright listed no tests'] };
  }
  const problems = [...findProblems(tests, table), ...findSourceProblems(tests, sources, table)];
  if (problems.length > 0) {
    const count = `check-areas: ${problems.length} problem(s) in ${tests.length} tests`;
    return { code: 1, lines: [...problems, count] };
  }
  return {
    code: 0,
    lines: [`check-areas: ${tests.length} tests, every one with its surface tag`],
  };
}

/**
 * What to print when `playwright test --list` exits non-zero (a spec that
 * does not parse, a `test.only` on CI): the errors are in the JSON it
 * printed, not on stderr.
 * @param {{ stdout?: string, stderr?: string, message: string }} failure
 * @returns {string[]}
 */
export function describeListFailure({ stdout = '', stderr = '', message }) {
  try {
    const report = JSON.parse(stdout);
    if (report.errors?.length > 0) {
      return errorLines(report.errors);
    }
  } catch {
    // Not a JSON report: say what was printed instead.
  }
  return [
    `check-areas: playwright test --list did not print a JSON report (${message})`,
    `stdout: ${stdout.slice(0, 2000)}`,
    `stderr: ${stderr.slice(0, 2000)}`,
  ];
}

/**
 * The parsed listing of the whole suite, or what to print when there is none.
 * @param {(env: Record<string, string | undefined>) => string} exec runs
 *   `playwright test --list --reporter=json` and returns its stdout; throws
 *   with `stdout` and `stderr` on the error when the command exits non-zero
 * @param {Record<string, string | undefined>} callerEnv
 * @returns {{ report: object } | { failure: string[] }}
 */
export function listSuite(exec, callerEnv) {
  // The whole suite, whatever the caller's shell has selected.
  const env = Object.fromEntries(
    Object.entries(callerEnv).filter(([name]) => !ENV_NOT_PASSED_ON.includes(name))
  );
  let stdout = '';
  try {
    stdout = exec(env);
    return { report: JSON.parse(stdout) };
  } catch (err) {
    return {
      failure: describeListFailure({
        stdout: typeof err.stdout === 'string' ? err.stdout : stdout,
        stderr: typeof err.stderr === 'string' ? err.stderr : '',
        message: String(err.message).split('\n')[0],
      }),
    };
  }
}

/**
 * The check, with the command and the file reads handed in.
 * @param {{ exec: (env: object) => string, env: object, read: (file: string) => string, table: object }} input
 *   `read` takes a spec file as the listing names it (relative to `e2e/`)
 * @returns {{ code: 0 | 1, lines: string[] }}
 */
export function run({ exec, env, read, table }) {
  const listed = listSuite(exec, env);
  if (listed.failure) {
    return { code: 1, lines: listed.failure };
  }
  const files = [...new Set(flattenSpecs(listed.report).map((test) => test.file))];
  const sources = Object.fromEntries(files.map((file) => [file, read(file)]));
  return checkListing({ report: listed.report, sources, table });
}

const execList = (env) =>
  execFileSync('pnpm', ['exec', 'playwright', 'test', '--list', '--reporter=json'], {
    cwd: REPO_ROOT,
    env,
    encoding: 'utf8',
    maxBuffer: MAX_LIST_BYTES,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

async function main() {
  const { AREAS, SURFACES, SURFACE_SERVER } = await import('../../e2e/areas.ts');
  return run({
    exec: execList,
    env: process.env,
    read: (file) => readFileSync(resolve(REPO_ROOT, 'e2e', file), 'utf8'),
    table: { areas: AREAS, surfaces: SURFACES, surfaceServer: SURFACE_SERVER },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    ({ code, lines }) => {
      for (const line of lines) {
        (code === 0 ? console.log : console.error)(line);
      }
      process.exit(code);
    },
    (err) => {
      console.error('check-areas: ' + (err?.stack ?? String(err)));
      process.exit(1);
    }
  );
}
