/**
 * uniqueById — one entry per character, keyed by the character's own id.
 *
 * A list of candidates can legitimately contain the same person more than once: the same
 * record arrives through several established sources (the account's own roster, the
 * cross-account pool, a location's own employment assignments), and a roster built by
 * concatenating sources can carry a character it already contained. This collapses those
 * references to a single entry, keeping the first record — the one whose identity,
 * photograph, ownership and professional assignment were resolved first.
 *
 * The NAME is never the key. Two different people may share a name, and their separate ids
 * must stay independently selectable.
 */
export default function uniqueById(list) {
  const seen = new Set();
  const out = [];
  for (const c of list || []) {
    if (!c?.id || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out;
}