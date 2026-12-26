/**
 * CLOSET IDENTITY — one entry per outfit, decided by its own id.
 *
 * A closet is a flat array, and the same outfit could end up written into it more than
 * once: the entry then appears in its category several times, every copy carries the same
 * rotation number (so the closet flags a conflict), and deleting "one" of them removes all
 * of them, because they are the same outfit.
 *
 * These are not separate records and not separate outfits. They are one outfit whose id
 * appears several times in the same array, so identity — the id the outfit already has —
 * is what collapses them. Two different outfits that happen to share a label, a category,
 * an image or a rotation number are NOT touched: they have different ids and both stay.
 *
 * The last occurrence wins, because the newest write of that outfit is the current one.
 * Its position is the first one, so the list keeps the order the person already sees.
 */

/** The identity of a closet entry: a piece is its piece_id, an outfit is its outfit_id. */
export function closetEntryId(item) {
  if (!item || typeof item !== "object") return "";
  return String(item.piece_id || item.outfit_id || "");
}

/**
 * The closet with each identity appearing exactly once. Entries without any id are left
 * as they are — an entry that cannot be identified is never silently removed.
 */
export function uniqueCloset(items) {
  const list = Array.isArray(items) ? items.filter((item) => item && typeof item === "object") : [];
  const positions = new Map();
  const latest = new Map();
  list.forEach((item, index) => {
    const id = closetEntryId(item);
    if (!id) return;
    if (!positions.has(id)) positions.set(id, index);
    latest.set(id, item);
  });
  const seen = new Set();
  const out = [];
  list.forEach((item, index) => {
    const id = closetEntryId(item);
    if (!id) { out.push(item); return; }
    if (seen.has(id)) return;
    seen.add(id);
    // The entry is placed where it first appeared, holding its newest written version.
    out.push(positions.get(id) === index ? latest.get(id) : latest.get(id));
  });
  return out;
}