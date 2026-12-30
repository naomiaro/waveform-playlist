// Type check of a snippet as an app with `exactOptionalPropertyTypes` compiles
// it (the packages' own typecheck runs without that option), shared by the
// tests of playout, transport and `@dawcore/react`. Test support only: no build reads
// this file.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * The errors of `source`, compiled as a file of `dir` (its relative imports
 * resolve from there). Errors in the files it imports are left out.
 */
export function exactOptionalErrors(dir, source) {
  const { config } = ts.readConfigFile(join(root, 'tsconfig.base.json'), ts.sys.readFile);
  const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, root);
  const exact = {
    ...options,
    exactOptionalPropertyTypes: true,
    noEmit: true,
    noUnusedLocals: false,
    jsx: ts.JsxEmit.ReactJSX,
  };
  const file = join(dir, '__exactOptional.ts');
  const host = ts.createCompilerHost(exact);
  const { fileExists, getSourceFile, readFile } = host;
  const program = ts.createProgram([file], exact, {
    ...host,
    fileExists: (path) => path === file || fileExists.call(host, path),
    readFile: (path) => (path === file ? source : readFile.call(host, path)),
    getSourceFile: (path, target, ...rest) =>
      path === file
        ? ts.createSourceFile(path, source, target)
        : getSourceFile.call(host, path, target, ...rest),
  });
  return ts
    .getPreEmitDiagnostics(program, program.getSourceFile(file))
    .map(
      ({ code, messageText }) => `TS${code}: ${ts.flattenDiagnosticMessageText(messageText, '\n')}`
    );
}
