// The guard against a second copy of a forked package, on install layouts
// built in a temporary directory.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";

import { FORKS, forkCopies, problems } from "./forkCopies.mjs";

const HIGHLIGHT = FORKS.find((fork) => fork.upstream === "@lezer/highlight");

/** The first problem the highlighter check finds, or null. */
function problem(root) {
  return problems(forkCopies(root, [HIGHLIGHT]))[0] ?? null;
}

let base;
let root;
afterEach(() => rmSync(base, { recursive: true, force: true }));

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

/** pnpm writes an importer with dependencies as a block, and one without
 *  as `name: {}` on one line. */
function lockfile(importers, empty = []) {
  const lines = [
    ...empty.map((importer) => `  ${importer}: {}`),
    ...importers.map((importer) => `  ${importer}:\n    dependencies:\n      x:\n        specifier: ^1.0.0`),
  ];
  writeFileSync(join(root, "node_modules/.pnpm/lock.yaml"), `lockfileVersion: '9.0'\n\nimporters:\n\n${lines.join("\n\n")}\n\npackages: {}\n`);
}

/** The fork in the store, reached by `packages/core` directly and through
 *  `@codemirror/language`, as the override installs it. */
function install() {
  base = mkdtempSync(join(tmpdir(), "highlight-"));
  root = join(base, "repo");
  const store = join(root, "node_modules/.pnpm");
  const fork = pkg(join(store, "@latentic+lezer-highlight@1.0.1/node_modules/@latentic/lezer-highlight"), "@latentic/lezer-highlight");
  const language = pkg(join(store, "@codemirror+language@6.0.0/node_modules/@codemirror/language"), "@codemirror/language");
  link(fork, join(store, "@codemirror+language@6.0.0/node_modules/@lezer/highlight"));
  pkg(join(root, "packages/core"), "core");
  link(fork, join(root, "packages/core/node_modules/@lezer/highlight"));
  link(language, join(root, "packages/core/node_modules/@codemirror/language"));
  lockfile([".", "packages/core"]);
  return { store, fork };
}

/** A store package `name` that `packages/core` depends on. */
function dependency(store, name) {
  const dir = pkg(join(store, `${name}@1.0.0/node_modules/${name}`), name);
  link(dir, join(root, "packages/core/node_modules", name));
  return join(store, `${name}@1.0.0/node_modules`);
}

test("passes when every importer reaches the fork", () => {
  install();
  assert.equal(problem(root), null);
});

test("fails on a single upstream copy, as when the override is removed", () => {
  const { store } = install();
  rmSync(join(store, "@latentic+lezer-highlight@1.0.1"), { recursive: true });
  const upstream = pkg(join(store, "@lezer+highlight@1.2.5/node_modules/@lezer/highlight"), "@lezer/highlight");
  rmSync(join(store, "@codemirror+language@6.0.0/node_modules/@lezer/highlight"));
  rmSync(join(root, "packages/core/node_modules/@lezer/highlight"));
  link(upstream, join(store, "@codemirror+language@6.0.0/node_modules/@lezer/highlight"));
  link(upstream, join(root, "packages/core/node_modules/@lezer/highlight"));
  assert.match(problem(root), /expected @latentic\/lezer-highlight, found/);
});

test("fails on a second copy installed as a real directory inside a dependency", () => {
  const { store } = install();
  pkg(join(dependency(store, "some-lib"), "@lezer/highlight"), "@lezer/highlight");
  assert.match(problem(root), /expected one copy/);
});

test("fails on a dependency that reaches the fork by name at another version", () => {
  const { store } = install();
  const other = pkg(join(store, "@latentic+lezer-highlight@1.0.0/node_modules/@latentic/lezer-highlight"), "@latentic/lezer-highlight");
  link(other, join(dependency(store, "other-lib"), "@latentic/lezer-highlight"));
  assert.match(problem(root), /expected one copy/);
});

test("fails on a copy two dependencies deep", () => {
  const { store } = install();
  const outer = dependency(store, "outer-lib");
  const inner = pkg(join(store, "inner-lib@1.0.0/node_modules/inner-lib"), "inner-lib");
  link(inner, join(outer, "inner-lib"));
  pkg(join(inner, "node_modules/@lezer/highlight"), "@lezer/highlight");
  assert.match(problem(root), /expected one copy/);
});

test("ignores node_modules above the repository", () => {
  install();
  pkg(join(base, "node_modules/@lezer/highlight"), "@lezer/highlight");
  assert.equal(problem(root), null);
});

test("fails on a copy that only the root importer reaches", () => {
  install();
  pkg(join(root, "node_modules/@lezer/highlight"), "@lezer/highlight");
  assert.match(problem(root), /expected one copy/);
});

test("fails on a copy a store package resolves from the hoisted directory", () => {
  install();
  pkg(join(root, "node_modules/.pnpm/node_modules/@latentic/lezer-highlight"), "@latentic/lezer-highlight");
  assert.match(problem(root), /expected one copy/);
});

test("fails on a highlighter link that points nowhere", () => {
  const { store } = install();
  link(join(store, "gone@1.0.0/node_modules/@lezer/highlight"), join(dependency(store, "broken-lib"), "@lezer/highlight"));
  assert.match(problem(root), /broken link/);
});

test("ignores a dangling link to anything else", () => {
  const { store } = install();
  link(join(store, "gone@1.0.0/node_modules/gone"), join(root, "packages/core/node_modules/gone"));
  assert.equal(problem(root), null);
});

test("ignores a stale store entry that no importer reaches", () => {
  const { store } = install();
  const stale = pkg(join(store, "@lezer+highlight@1.2.3/node_modules/@lezer/highlight"), "@lezer/highlight");
  link(stale, join(store, "old-lib@1.0.0/node_modules/@lezer/highlight"));
  assert.equal(problem(root), null);
});

test("fails when no importer reaches a highlighter", () => {
  install();
  rmSync(join(root, "packages/core/node_modules"), { recursive: true });
  assert.match(problem(root), /no installed package reaches it/);
});

test("fails when the install has no lockfile", () => {
  install();
  rmSync(join(root, "node_modules/.pnpm/lock.yaml"));
  assert.match(problem(root), /not installed/);
});

test("reads every importer from the installed lockfile, wherever it lives", () => {
  install();
  const upstream = pkg(join(root, "elsewhere/@lezer/highlight"), "@lezer/highlight");
  pkg(join(root, "apps/web/demo"), "demo");
  link(upstream, join(root, "apps/web/demo/node_modules/@lezer/highlight"));
  lockfile([".", "packages/core", "'apps/web/demo'"]);
  assert.match(problem(root), /expected one copy/);
});

test("checks every fork in one walk and names the fork in each problem", () => {
  const { store } = install();
  const markdown = pkg(join(store, "@latentic+lezer-markdown@1.0.0/node_modules/@latentic/lezer-markdown"), "@latentic/lezer-markdown");
  link(markdown, join(root, "packages/core/node_modules/@lezer/markdown"));
  assert.deepEqual(problems(forkCopies(root, FORKS)), []);
  pkg(join(dependency(store, "md-lib"), "@lezer/markdown"), "@lezer/markdown");
  const found = problems(forkCopies(root, FORKS));
  assert.equal(found.length, 1);
  assert.match(found[0], /^@latentic\/lezer-markdown: expected one copy/);
});

test("fails a fork that no installed package reaches", () => {
  install();
  assert.deepEqual(problems(forkCopies(root, FORKS)), ["@latentic/lezer-markdown: no installed package reaches it"]);
});

test("reads an importer pnpm writes on one line as `name: {}`", () => {
  const { store } = install();
  pkg(join(root, "packages/react"), "react");
  pkg(join(dependency(store, "core-only"), "@lezer/highlight"), "@lezer/highlight");
  lockfile(["packages/core", "packages/react"], ["."]);
  assert.match(problem(root), /expected one copy/);
});

test("follows a package whose real path is outside the repository", () => {
  install();
  const outside = join(base, "global-store");
  const language = pkg(join(outside, "@codemirror+language@6.0.0/node_modules/@codemirror/language"), "@codemirror/language");
  pkg(join(outside, "@codemirror+language@6.0.0/node_modules/@lezer/highlight"), "@lezer/highlight");
  rmSync(join(root, "packages/core/node_modules/@codemirror/language"));
  link(language, join(root, "packages/core/node_modules/@codemirror/language"));
  assert.match(problem(root), /expected one copy/);
});

test("does not read node_modules above a package outside the repository", () => {
  install();
  const linked = pkg(join(base, "sibling-repo"), "sibling");
  pkg(join(base, "node_modules/@lezer/highlight"), "@lezer/highlight");
  link(linked, join(root, "packages/core/node_modules/sibling"));
  assert.equal(problem(root), null);
});
