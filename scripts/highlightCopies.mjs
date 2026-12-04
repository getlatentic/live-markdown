// Finds every copy of the highlighter that installed packages can resolve.
// The workspace replaces `@lezer/highlight` with `@latentic/lezer-highlight`
// (`pnpm.overrides` in the root package.json); a package may also depend on
// the fork by its own name. Both names must reach one copy.
//
// The walk starts at each importer pnpm installed and follows what Node would
// resolve: from a package, every `node_modules` directory above it, up to the
// repository root. Store entries nothing reaches (left over from another
// branch's install) are never read.

import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";

const NAMES = new Set(["@lezer/highlight", "@latentic/lezer-highlight"]);

/** The importer directories pnpm installed, from the lockfile it wrote into
 *  `node_modules/.pnpm`, or null when there is no install. */
export function installedImporters(root) {
  const file = join(root, "node_modules/.pnpm/lock.yaml");
  if (!existsSync(file)) return null;
  const section = readFileSync(file, "utf8").split(/^importers:\s*$/m)[1]?.split(/^\S/m)[0] ?? "";
  // An importer key is one line: `name:` before its block, or `name: {}`
  // when it has no dependencies.
  return [...section.matchAll(/^ {2}(['"]?)([^'"\s][^'"\n]*?)\1:(?: \{\})?[ \t]*$/gm)].map((match) => join(root, match[2]));
}

/** The packages in one `node_modules` directory, by name. */
function packagesIn(dir) {
  const names = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".")) continue;
    if (!entry.startsWith("@")) names.push(entry);
    else for (const scoped of readdirSync(join(dir, entry))) names.push(`${entry}/${scoped}`);
  }
  return names;
}

/** Every `node_modules` directory a package at `dir` resolves from, nearest
 *  first. Inside the repository that is every one up to the root. Outside it
 *  (a global store, a linked checkout) it is the package's own and the one
 *  holding it, if any: the directories above belong to someone else. */
function resolutionDirs(dir, root) {
  const inside = (at) => !relative(root, at).startsWith("..");
  if (!inside(dir)) {
    const holder = dir.split(sep).lastIndexOf("node_modules");
    const own = join(dir, "node_modules");
    return holder < 0 ? [own] : [own, dir.split(sep).slice(0, holder + 1).join(sep)];
  }
  const dirs = [];
  for (let at = dir; ; at = dirname(at)) {
    dirs.push(basename(at) === "node_modules" ? at : join(at, "node_modules"));
    if (at === root || at === dirname(at)) return dirs;
  }
}

/** Each copy's directory with its package name and how many links reach it,
 *  the highlighter links that point nowhere, and whether an install exists. */
export function highlightCopies(repository) {
  // Packages are compared by real path, so the root must be one too.
  const root = realpathSync(repository);
  const copies = new Map();
  const broken = [];
  const importers = installedImporters(root);
  const queue = (importers ?? []).map((importer) => join(importer, "node_modules"));
  const readDirs = new Set();
  const reachedPackages = new Set();
  while (queue.length > 0) {
    const dir = queue.pop();
    if (readDirs.has(dir) || !existsSync(dir)) continue;
    readDirs.add(dir);
    for (const name of packagesIn(dir)) {
      const path = join(dir, ...name.split("/"));
      let real;
      try {
        real = realpathSync(path);
      } catch {
        if (NAMES.has(name)) broken.push(path);
        continue;
      }
      if (NAMES.has(name)) {
        const copy = copies.get(real) ?? { name: JSON.parse(readFileSync(join(real, "package.json"), "utf8")).name, links: 0 };
        copy.links += 1;
        copies.set(real, copy);
      }
      if (reachedPackages.has(real)) continue;
      reachedPackages.add(real);
      queue.push(...resolutionDirs(real, root));
    }
  }
  return { installed: importers !== null, copies, broken };
}

/** Why the install fails the check, or null when every importer shares one
 *  copy of the fork. */
export function problem({ installed, copies, broken }) {
  if (!installed) return "not installed: node_modules/.pnpm/lock.yaml is missing";
  if (broken.length > 0) return `broken link to the highlighter:\n${broken.map((path) => `  ${path}`).join("\n")}`;
  if (copies.size === 0) return "no installed package reaches the highlighter";
  const found = [...copies].map(([dir, { name, links }]) => `  ${name} at ${dir} (${links} links)`).join("\n");
  if (copies.size !== 1) return `expected one copy of @latentic/lezer-highlight, found:\n${found}`;
  const [{ name }] = copies.values();
  return name === "@latentic/lezer-highlight" ? null : `expected @latentic/lezer-highlight, found:\n${found}`;
}
