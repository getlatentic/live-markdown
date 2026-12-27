// @vitest-environment jsdom
/** Part 3 of 3 of the line keys with a host's module mounted. */
import { HOST } from "./hostExample";
import { holdsForKeys, HOST_PARTS } from "./parts";
import { HOST_EXAMPLE } from "./recorded";

holdsForKeys(HOST_PARTS[2], HOST_EXAMPLE, HOST);
