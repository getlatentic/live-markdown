import { Text } from "@codemirror/state";

/**
 * `text` as a document whose lines are strings of their own.
 *
 * A line cut out of a string shares that string's memory, and WebKit keeps
 * some of the lines it has drawn for the life of the page. Each would keep
 * the whole window it was cut from, and a page that goes through a large
 * file would grow by a window at every jump. Reading the lines back from
 * JSON is the one plain way to have the engine copy them.
 */
export function ownLines(text: string): Text {
  return Text.of(JSON.parse(JSON.stringify(text.split("\n"))) as string[]);
}
