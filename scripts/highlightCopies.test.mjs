// The guard against a second highlighter, on install layouts built in a
// temporary directory.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";

import { highlightCopies, problem } from "./highlightCopies.mjs";

let root;
afterEach(() => rmSync(root, { recursive: true, force: true }));

function pkg(dir, name) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name }));
  return dir;
}

function link(target, path) {
  mkdirSync(join(path, ".."), { recursive: true });
  // A junction needs no privileges on Windows; elsewhere the type is ignored.
  symlinkSync(target, path, "junction");
}

/** A workspace whose store holds the fork, linked from one store package and
 *  from `packages/core`. */
function install() {
  root = mkdtempSync(join(tmpdir(), "highlight-"));
  writeFileSync(join(root, "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\n');
  const store = join(root, "node_modules/.pnpm");
  const fork = pkg(join(store, "@latentic+lezer-highlight@1.0.1/node_modules/@latentic/lezer-highlight"), "@latentic/lezer-highlight");
  link(fork, join(store, "@codemirror+language@6.0.0/node_modules/@lezer/highlight"));
  pkg(join(root, "packages/core"), "core");
  link(fork, join(root, "packages/core/node_modules/@lezer/highlight"));
  return { store, fork };
}

test("passes when every importer reaches the fork", () => {
  install();
  assert.equal(problem(highlightCopies(root)), null);
});

test("fails on a second copy installed as a real directory", () => {
  const { store } = install();
  pkg(join(store, "some-lib@1.0.0/node_modules/@lezer/highlight"), "@lezer/highlight");
  assert.match(problem(highlightCopies(root)), /expected one copy/);
});

test("fails on a package that depends on the fork by name at another version", () => {
  const { store } = install();
  const other = pkg(join(store, "@latentic+lezer-highlight@1.0.0/node_modules/@latentic/lezer-highlight"), "@latentic/lezer-highlight");
  link(other, join(store, "other-lib@1.0.0/node_modules/@latentic/lezer-highlight"));
  assert.match(problem(highlightCopies(root)), /expected one copy/);
});

test("fails when the store links no highlighter at all", () => {
  install();
  rmSync(join(root, "node_modules/.pnpm/@codemirror+language@6.0.0"), { recursive: true });
  assert.match(problem(highlightCopies(root)), /store was not read/);
});

test("reads packages outside packages/ from the workspace file", () => {
  install();
  writeFileSync(join(root, "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\n  - "apps/*"\n');
  const upstream = pkg(join(root, "elsewhere/@lezer/highlight"), "@lezer/highlight");
  pkg(join(root, "apps/demo"), "demo");
  link(upstream, join(root, "apps/demo/node_modules/@lezer/highlight"));
  assert.match(problem(highlightCopies(root)), /expected one copy/);
});
