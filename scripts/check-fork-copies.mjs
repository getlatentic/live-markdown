// Every installed package must reach one copy of each fork (see forkCopies.mjs).

import { fileURLToPath } from "node:url";

import { FORKS, forkCopies, problems } from "./forkCopies.mjs";

const found = forkCopies(fileURLToPath(new URL("..", import.meta.url)), FORKS);
const failures = problems(found);
if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
for (const [fork, { copies }] of found.forks) {
  const [[dir, { links }]] = copies;
  console.log(`${links} links share one ${fork}: ${dir}`);
}
