/**
 * Node tests parse under "never runs out": a transaction's parse otherwise
 * stops after 20 ms, so how far the tree reaches, and what its readers count,
 * would depend on how busy the machine is. A test that wants a parse cut
 * short sets that budget itself, over this one.
 *
 * Each test ends with a turn of the event loop. Vitest runs a file's
 * synchronous tests back to back on microtasks, so a file of them holds its
 * worker for as long as they all take; the worker's reports to the main
 * process wait that long for their replies, and past a minute, as a busy CI
 * runner takes over the math or table guards, it fails the run.
 */
import { afterEach } from "vitest";

import { setParseBudget } from "./src/codemirror/core/parseBudget";

setParseBudget("never runs out");

afterEach(() => new Promise<void>((resume) => setTimeout(resume, 0)));
