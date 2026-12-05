import { base44 } from "@/api/base44Client";

/**
 * issueStarterOutfits — the starter outfits of a person who has just been created.
 *
 * Called from the creation paths themselves (a new character, a new account holder), so a
 * new person's two outfits are issued and finished at the moment they exist. It is never
 * called from a schedule, a poll or a search for empty closets: an existing person's closet
 * is only ever filled by the creation that made them.
 *
 * Both functions are the same authorized operation the closets already use:
 *   ensureStarterOutfits   — writes the two outfit records (only for an empty wardrobe, and
 *                            only once per person: the issuance record prevents a second pair,
 *                            so a deliberately deleted starter outfit is never re-issued).
 *   completeStarterOutfits — reads that person's own finalized avatar, registers the clothing
 *                            they are actually wearing, and generates the outfit images.
 *
 * The caller does not wait: creation returns immediately and the outfits finish on their own.
 */
export function issueStarterOutfits(ownerIds) {
  const ids = (Array.isArray(ownerIds) ? ownerIds : [ownerIds]).filter(Boolean);
  if (!ids.length) return;

  base44.functions
    .invoke("ensureStarterOutfits", { owner_ids: ids })
    .then(() => base44.functions.invoke("completeStarterOutfits", { owner_ids: ids, limit: ids.length }))
    .catch((err) => {
      // Creation itself already succeeded; the outfits are simply left for the closet's own
      // Generate Outfit Image control rather than failing the creation.
      console.warn("[Starter Outfits] could not be issued:", err?.message || err);
    });
}