/** Commands that change the note, for an editor it is only read in. */

import type { Command } from "@codemirror/view";

/** `commands`, none of which does a thing in an editor that is only read. */
export function whenEditable<Name extends string>(commands: Record<Name, Command>): Record<Name, Command> {
  const guarded = { ...commands };
  for (const name of Object.keys(commands) as Name[]) guarded[name] = (view) => !view.state.readOnly && commands[name](view);
  return guarded;
}
