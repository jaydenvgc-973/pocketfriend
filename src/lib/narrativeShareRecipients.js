import { base44 } from "@/api/base44Client";
import { resolveCharacterContacts } from "@/lib/characterContactsResolver";
import { loadLinkedCharacterRecords } from "@/lib/linkedCharacterRecords";

/**
 * narrativeShareRecipients.js
 *
 * Builds the recipient list for the narrative Share option on Chat and Text.
 *
 * Two groups, each sorted A → Z:
 *   1. own     — the current user's own active characters (existing behavior)
 *   2. crossAccount — characters belonging to OTHER accounts who are already
 *      known to the character whose narrative is being shared.
 *
 * "Known" comes from the app's existing contact graph via
 * resolveCharacterContacts (family_members, fictional_relationships,
 * people_in_world, conversation-linked contacts). Nothing outside that graph
 * is included — this is not a global character search.
 */

function byName(a, b) {
  return (a?.name || "").localeCompare(b?.name || "");
}

export async function resolveNarrativeShareRecipients({ message, me, originCharacter = null }) {
  if (!me?.email) return { own: [], crossAccount: [] };

  const ownChars = await base44.entities.Character
    .filter({ status: "active", owner_email: me.email })
    .catch(() => []);

  const own = (ownChars || []).slice().sort(byName);
  const ownIds = new Set(own.map(c => c.id));

  // The character whose thread this comes from is the origin of the contact graph.
  // Narratives carry their own character_id; an image that the USER sent does not,
  // so the chat page's character is passed in explicitly.
  const originId = originCharacter?.id || message?.character_id || null;
  if (!originId) return { own, crossAccount: [] };

  let origin = originCharacter || own.find(c => c.id === originId) || null;
  if (!origin) {
    origin = await base44.entities.Character.get(originId).catch(() => null);
  }
  if (!origin) return { own, crossAccount: [] };

  const contacts = await resolveCharacterContacts(origin, me.email, me).catch(() => []);

  const candidateIds = [...new Set(
    (contacts || [])
      .map(c => c?.related_character_id)
      .filter(id => id && id !== originId && !ownIds.has(id))
  )];
  if (candidateIds.length === 0) return { own, crossAccount: [] };

  // Verified contact-graph fetch — returns full records, including owner_email. Batched:
  // the lookup resolves at most 100 IDs per request, so a longer contact graph is asked
  // for in several passes instead of losing everyone past the hundredth.
  const records = await loadLinkedCharacterRecords(candidateIds);

  const myEmail = me.email.toLowerCase();
  const crossAccount = records
    .filter(c => c && c.id && !ownIds.has(c.id))
    .filter(c => c.owner_email && c.owner_email.toLowerCase() !== myEmail)
    .filter(c => !["deleted", "soft_deleted", "merged"].includes(c.status))
    .filter(c => c.life_status !== "deceased")
    .sort(byName);

  return { own, crossAccount };
}