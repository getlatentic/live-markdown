/**
 * Fail when the built package carries test code: a module only tests use, or
 * any module that imports a test runner.
 *
 *   node scripts/check-dist.mjs <srcDir> <distDir>
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { testOnlyModules } from "./test-only-modules.mjs";

const TEST_RUNNER = /\bfrom\s*["'](vitest|@vitest\/[^"']+|@amiceli\/vitest-cucumber)["']/;

function files(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files(path, found);
    else found.push(path);
  }
  return found;
}

const [srcDir, distDir] = process.argv.slice(2);
const problems = [];
for (const module of testOnlyModules(srcDir)) {
  const built = join(distDir, module.replace(/\.tsx?$/, ".js"));
  if (existsSync(built)) problems.push(`${relative(distDir, built)}: only tests use it`);
}
for (const file of files(distDir)) {
  if (/\.(js|d\.ts)$/.test(file) && TEST_RUNNER.test(readFileSync(file, "utf8"))) {
    problems.push(`${relative(distDir, file)}: imports a test runner`);
  }
}
if (problems.length > 0) {
  console.error(`check-dist: ${problems.length} problems in ${distDir}\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`check-dist: no test code in ${distDir}`);
