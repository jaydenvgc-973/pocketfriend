import { base44 } from "@/api/base44Client";

/**
 * linkedCharacterRecords
 *
 * The Character records behind people a user's own character data already points at —
 * fictional_relationships, family_members, people in their world, and existing
 * conversations. That includes characters belonging to ANOTHER account.
 *
 * A user-scoped Character query cannot see another account's records (RLS returns only
 * the caller's own account), so a list that resolves avatars that way shows initials for
 * a person whose avatar already exists — or drops them from the list entirely.
 *
 * This uses the app's established verified contact-graph pathway (fetchCharactersByIds):
 * the caller only ever names IDs its own records already reference, and the function
 * re-verifies every one against the caller's contact graph. Nothing outside that graph is
 * returned — this is not a global character search, and it changes no eligibility rule.
 */
export async function loadLinkedCharacterRecords(ids = []) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (unique.length === 0) return [];
  try {
    const res = await base44.functions.invoke("fetchCharactersByIds", { ids: unique });
    return res?.data?.characters || [];
  } catch {
    // A failed lookup is never presented as "this person has no avatar": the list keeps
    // what it already had rather than inventing or dropping anyone.
    return [];
  }
}

/** A person's established avatar, in the app's existing resolution order. */
export function characterAvatarUrl(record) {
  if (!record) return null;
  return record.avatar_url || record.image_avatar_url || null;
}

/** Every character ID referenced by a set of relationship / family entries. */
export function referencedCharacterIds(entries = []) {
  const ids = [];
  for (const entry of entries || []) {
    const id = entry?.related_character_id || entry?.character_id;
    if (id) ids.push(id);
  }
  return [...new Set(ids)];
}