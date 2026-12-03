/**
 * Checks the area tags of the Playwright suite against `e2e/areas.ts`
 * (`pnpm test:areas`, part of CI).
 *
 * It reads the suite with `playwright test --list`, which starts no server
 * and no browser, and fails when
 *   - a test has no surface tag (`@react` / `@webcomponents`), or both:
 *     a partial run would leave it out, or run it without its server;
 *   - a test carries a tag the table does not hold;
 *   - an area does not list a server one of its tests needs, lists one none
 *     of them needs, or has no test at all.
 *
 * It cannot see which routes a test opens: an area's `routes` are kept by
 * hand (a missing one costs that test the route's first compile).
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MAX_LIST_BYTES = 256 * 1024 * 1024;

/** Every spec of a `--reporter=json` report as `{ file, title, tags }`, tags without the `@`. */
export function flattenSpecs(report) {
  const fromSuite = (suite) => [
    ...(suite.specs ?? []).map((spec) => ({
      file: spec.file,
      title: spec.title,
      tags: (spec.tags ?? []).map((tag) => tag.replace(/^@/, '')),
    })),
    ...(suite.suites ?? []).flatMap(fromSuite),
  ];
  return (report.suites ?? []).flatMap(fromSuite);
}

function testProblems(test, { areas, surfaces }) {
  const where = `${test.file} "${test.title}"`;
  const unknown = test.tags
    .filter((tag) => !Object.hasOwn(areas, tag))
    .map((tag) => `${where}: unknown tag @${tag}`);
  const own = surfaces.filter((surface) => test.tags.includes(surface));
  if (own.length === 0) {
    return [...unknown, `${where}: no surface tag (@${surfaces.join(' or @')})`];
  }
  if (own.length > 1) {
    return [...unknown, `${where}: two surface tags (@${own.join(', @')})`];
  }
  return unknown;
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
 * @param {{ file: string, title: string, tags: string[] }[]} tests
 * @param {{ areas: Record<string, { servers: readonly string[] }>, surfaces: readonly string[], surfaceServer: Record<string, string> }} table
 * @returns {string[]} one line per problem; empty when the tags are right
 */
export function findProblems(tests, table) {
  return [
    ...tests.flatMap((test) => testProblems(test, table)),
    ...Object.keys(table.areas).flatMap((name) => areaProblems(name, tests, table)),
  ];
}

function listTests() {
  // The whole suite, whatever area the caller's shell has selected.
  const { E2E_AREA: _ignored, ...env } = process.env;
  const out = execFileSync('pnpm', ['exec', 'playwright', 'test', '--list', '--reporter=json'], {
    cwd: REPO_ROOT,
    env,
    encoding: 'utf8',
    maxBuffer: MAX_LIST_BYTES,
  });
  const report = JSON.parse(out);
  if (report.errors?.length > 0) {
    throw new Error('playwright test --list reported errors: ' + JSON.stringify(report.errors));
  }
  return flattenSpecs(report);
}

async function main() {
  const { AREAS, SURFACES, SURFACE_SERVER } = await import('../../e2e/areas.ts');
  const tests = listTests();
  if (tests.length === 0) {
    console.error('check-areas: playwright listed no tests');
    return 1;
  }
  const problems = findProblems(tests, {
    areas: AREAS,
    surfaces: SURFACES,
    surfaceServer: SURFACE_SERVER,
  });
  for (const problem of problems) {
    console.error(problem);
  }
  if (problems.length > 0) {
    console.error(`check-areas: ${problems.length} problem(s) in ${tests.length} tests`);
    return 1;
  }
  console.log(`check-areas: ${tests.length} tests, every one with its surface tag`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error('check-areas: ' + (err?.stack ?? String(err)));
      process.exit(1);
    }
  );
}
