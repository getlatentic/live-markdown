// The workspace replaces `@lezer/highlight` with `@latentic/lezer-highlight`
// (`pnpm.overrides` in the root package.json). Every installed package must
// reach that one copy: a second copy keeps its own rule table, the grammars'
// rules are invisible to it, and code blocks render uncoloured without any
// error.

import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function isSymlink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

const root = fileURLToPath(new URL("..", import.meta.url));
const store = join(root, "node_modules/.pnpm");
const copies = new Map();
function count(link) {
  const dir = realpathSync(link);
  copies.set(dir, (copies.get(dir) ?? 0) + 1);
}

for (const entry of readdirSync(store)) {
  // A dependency is a symlink; a real directory here is a package's own store
  // entry, which can outlive the last package that used it.
  const link = join(store, entry, "node_modules/@lezer/highlight");
  if (isSymlink(link)) count(link);
}
// The workspace's own packages link their dependencies outside the store.
const importers = [root, ...readdirSync(join(root, "packages")).map((name) => join(root, "packages", name))];
for (const importer of importers) {
  const link = join(importer, "node_modules/@lezer/highlight");
  if (existsSync(link)) count(link);
}

const names = [...copies.keys()].map(
  (dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name,
);
if (copies.size !== 1 || names[0] !== "@latentic/lezer-highlight") {
  console.error("expected one copy of @latentic/lezer-highlight, found:");
  for (const [dir, importers] of copies) console.error(`  ${dir} (${importers} importers)`);
  process.exit(1);
}
const [[dir, total]] = copies;
console.log(`${total} importers share one @lezer/highlight: ${dir}`);
