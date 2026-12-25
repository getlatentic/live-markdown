/** How many characters `a` and `b` have in common at their start, `limit` at most. */
export function sameStart(a: string, b: string, limit = Infinity): number {
  const most = Math.min(a.length, b.length, limit);
  let length = 0;
  while (length < most && a[length] === b[length]) length += 1;
  return length;
}

/** The same at their end. */
export function sameEnd(a: string, b: string, limit = Infinity): number {
  const most = Math.min(a.length, b.length, limit);
  let length = 0;
  while (length < most && a[a.length - 1 - length] === b[b.length - 1 - length]) length += 1;
  return length;
}
