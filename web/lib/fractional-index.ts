// Copy of api/src/common/fractional-index.ts. Keep the two identical: the browser computes the same
// key the server will, so a dropped card stays exactly where it landed while the request is in flight.
// Fractional indexing: every item has a string `position`; the list order is the string order.
// To put an item between A and B we only generate ONE new key between them. No other row changes,
// so two people dragging cards at the same time rarely touch the same rows.
//
// Keys are base-36 digit strings read as fractions ("i" = 0.5, "i5" = 0.5 + 5/36^2). A valid key never
// ends with "0" (that would equal a shorter key and leave no room below it).

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;

const digit = (ch: string | undefined): number => (ch === undefined ? 0 : DIGITS.indexOf(ch));

function validate(key: string): void {
  if (key.length === 0 || key.endsWith('0') || [...key].some((c) => !DIGITS.includes(c))) {
    throw new Error(`Invalid position key: "${key}"`);
  }
}

// a: lower bound ('' means "start of the list"); b: upper bound (null means "end of the list").
function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    // Skip the shared prefix; a shorter `a` counts as if it were padded with zeros.
    let n = 0;
    while ((a[n] ?? '0') === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const da = digit(a[0]);
  const db = b === null ? BASE : digit(b[0]);
  // Appending or prepending: step by one digit instead of halving, so a long run of
  // "add to the end" (the common case) grows the key by one character every ~35 items, not every ~5.
  if (b === null && a !== '' && da < BASE - 1) return DIGITS[da + 1];
  if (b !== null && a === '' && db > 1) return DIGITS[db - 1];
  if (b === null && a === '') return DIGITS[BASE / 2];
  if (db - da > 1) return DIGITS[Math.round((da + db) / 2)];
  // The first digits are neighbours, so there is no digit between them.
  if (b !== null && b.length > 1) return b.slice(0, 1); // longer b is bigger than its own first digit
  // Nothing is left to split below `a`'s first digit: continue on the next digit. For a plain append
  // continue from "1" (not the middle), for a prepend before "1" continue from "z"; this keeps runs short.
  if (b === null) return DIGITS[da] + (a.length > 1 ? midpoint(a.slice(1), null) : DIGITS[1]);
  if (a === '') return DIGITS[0] + DIGITS[BASE - 1];
  return DIGITS[da] + midpoint(a.slice(1), null);
}

/** A key strictly between `a` and `b`. `null` means "no neighbour on that side". */
export function keyBetween(a: string | null, b: string | null): string {
  if (a !== null) validate(a);
  if (b !== null) validate(b);
  if (a !== null && b !== null && a >= b) {
    throw new Error(`Cannot place a key between "${a}" and "${b}": the lower key must be smaller`);
  }
  return midpoint(a ?? '', b);
}

/** `count` increasing keys, used to rebuild positions when two items ended up with the same key. */
export function evenKeys(count: number): string[] {
  const keys: string[] = [];
  let prev: string | null = null;
  for (let i = 0; i < count; i++) {
    prev = keyBetween(prev, null);
    keys.push(prev);
  }
  return keys;
}
