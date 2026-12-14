import { DecodeError } from './errors.js';

export function zip3<A, B, C>(a: A[], b: B[], c: C[]): [A, B, C][] {
  const mismatch = new DecodeError(
    `expected lists of the same length, got ${a.length}, ${b.length} and ${c.length}`,
  );
  if (a.length !== b.length || a.length !== c.length) throw mismatch;
  const rows: [A, B, C][] = [];
  for (const [i, first] of a.entries()) {
    const second = b[i];
    const third = c[i];
    if (second === undefined || third === undefined) throw mismatch;
    rows.push([first, second, third]);
  }
  return rows;
}
