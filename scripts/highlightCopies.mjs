// Finds every copy of the highlighter that installed packages resolve to.
// The workspace replaces `@lezer/highlight` with `@latentic/lezer-highlight`
// (`pnpm.overrides` in the root package.json); a package may also depend on
// the fork by its own name. Both names must reach one copy.

import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

const NAMES = ["@lezer/highlight", "@latentic/lezer-highlight"];

/** The store entries that are the highlighter packages themselves. */
const isOwnEntry = (entry) => entry.startsWith("@lezer+highlight@") || entry.startsWith("@latentic+lezer-highlight@");

/** The workspace's package directories, from the `packages:` list in
 *  pnpm-workspace.yaml: exact paths and `dir/*` patterns. */
export function workspacePackages(root) {
  const file = join(root, "pnpm-workspace.yaml");
  if (!existsSync(file)) return [];
  const patterns = [...readFileSync(file, "utf8").matchAll(/^\s*-\s*["']?([^"'\s#]+)["']?/gm)].map((match) => match[1]);
  return patterns.flatMap((pattern) => {
    if (!pattern.endsWith("/*")) return [join(root, pattern)];
    const dir = join(root, pattern.slice(0, -2));
    return existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)) : [];
  });
}

/** Each copy's directory, its package name and how many packages reach it,
 *  and how many of those links were found in the store. */
export function highlightCopies(root) {
  const copies = new Map();
  let fromStore = 0;
  const count = (path) => {
    const dir = realpathSync(path);
    const copy = copies.get(dir) ?? { name: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name, importers: 0 };
    copy.importers += 1;
    copies.set(dir, copy);
  };
  const store = join(root, "node_modules/.pnpm");
  for (const entry of existsSync(store) ? readdirSync(store) : []) {
    if (isOwnEntry(entry)) continue;
    for (const name of NAMES) {
      const path = join(store, entry, "node_modules", name);
      // A link is the usual dependency; a real directory is a copy of its own.
      if (existsSync(path) || isLink(path)) {
        count(path);
        fromStore += 1;
      }
    }
  }
  for (const importer of [root, ...workspacePackages(root)]) {
    for (const name of NAMES) {
      const path = join(importer, "node_modules", name);
      if (existsSync(path)) count(path);
    }
  }
  return { copies, fromStore };
}

function isLink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/** Why the install fails the check, or null when every importer shares one
 *  copy of the fork. */
export function problem({ copies, fromStore }) {
  if (fromStore === 0) return "no installed package links the highlighter: the store was not read";
  const found = [...copies].map(([dir, { name, importers }]) => `  ${name} at ${dir} (${importers} importers)`).join("\n");
  if (copies.size !== 1) return `expected one copy of @latentic/lezer-highlight, found:\n${found}`;
  const [{ name }] = copies.values();
  return name === "@latentic/lezer-highlight" ? null : `expected @latentic/lezer-highlight, found:\n${found}`;
}
