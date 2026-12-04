/**
 * The source modules only tests use: harnesses, fuzz edits, step definitions.
 *
 * A module is test-only when something imports it and every importer is a
 * test or another test-only module. The build leaves these out, so a helper
 * that imports `vitest` never reaches a consumer's bundle. A module nothing
 * imports is an entry point a host may name by path, and is kept.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const SOURCE = /\.tsx?$/;
const TEST = /\.(test|spec)\.tsx?$/;
const RELATIVE_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*["'](\.\.?\/[^"']*)["']/g;

function sources(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sources(path, found);
    else if (SOURCE.test(path) && !path.endsWith(".d.ts")) found.push(path);
  }
  return found;
}

function resolveImport(from, specifier, known) {
  const base = resolve(dirname(from), specifier).replace(/\.js$/, "");
  return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((path) => known.has(path));
}

function importersByModule(files) {
  const known = new Set(files);
  const importers = new Map(files.map((file) => [file, []]));
  for (const file of files) {
    for (const [, specifier] of readFileSync(file, "utf8").matchAll(RELATIVE_IMPORT)) {
      const target = resolveImport(file, specifier, known);
      if (target) importers.get(target).push(file);
    }
  }
  return importers;
}

/** Paths relative to `srcDir`, sorted. */
export function testOnlyModules(srcDir) {
  const files = sources(resolve(srcDir));
  const importers = importersByModule(files);
  const testOnly = new Set();
  const usedOnlyByTests = (file) => {
    const by = importers.get(file);
    return by.length > 0 && by.every((importer) => TEST.test(importer) || testOnly.has(importer));
  };
  let grew = true;
  while (grew) {
    grew = false;
    for (const file of files) {
      if (TEST.test(file) || testOnly.has(file) || !usedOnlyByTests(file)) continue;
      testOnly.add(file);
      grew = true;
    }
  }
  return [...testOnly].map((file) => relative(resolve(srcDir), file).split("\\").join("/")).sort();
}
