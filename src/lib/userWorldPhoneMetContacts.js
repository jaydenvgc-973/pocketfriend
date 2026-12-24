import { base44 } from "@/api/base44Client";

/**
 * USER WORLD PHONE — PEOPLE ACTUALLY MET
 *
 * The relationship graph (fictional_relationships, family_members) is not the only way an
 * account meets someone. A conversation on the World Phone, Chat or Text, and a Scene the
 * account was actually part of, establish the same contact — the person was spoken with and met.
 *
 * This returns those links so the User World Phone lists everyone the account has actually
 * communicated with, instead of only those somebody happened to write into a relationship
 * array. Each link names the linking source: the account's own character that took part, or —
 * for a thread the account holder spoke in directly, and for a Scene the account holder was
 * present in — the account holder themselves. That way the surface's own eligibility rule
 * always receives a real source to judge against.
 *
 * Read-only: nothing is created, changed or removed.
 */
export async function loadMetContactLinks(ownedCharacters, ownerEmail) {
  const ownById = new Map((ownedCharacters || []).filter((c) => c?.id).map((c) => [c.id, c]));
  if (!ownerEmail) return [];

  // The account holder as a linking source: they spoke in the thread, or were in the Scene.
  // Not a Servicio Hybrid, so a direct conversation with the user is their own connection.
  const accountHolder = { id: `user:${ownerEmail}`, name: ownerEmail, character_type: "account_holder" };

  const links = [];
  const seen = new Set();

  const note = (targetId, source) => {
    if (!targetId || ownById.has(targetId)) return;
    if (!source) return;
    const key = `${targetId}::${source.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ targetId, source });
  };

  const [conversations, scenes] = await Promise.all([
    base44.entities.Conversation
      .filter({ owner_email: ownerEmail }, "-updated_date", 500)
      .catch(() => []),
    base44.entities.SceneInteraction
      .filter({ owner_email: ownerEmail }, "-occurred_at", 500)
      .catch(() => []),
  ]);

  for (const conversation of conversations || []) {
    const participants = [
      ...(conversation.character_ids || []),
      ...(conversation.participant_character_ids || []),
    ].filter(Boolean);
    if (participants.length === 0) continue;

    const mine = participants.filter((id) => ownById.has(id));
    const external = participants.filter((id) => !ownById.has(id));
    if (external.length === 0) continue;

    if (mine.length > 0) {
      external.forEach((id) => mine.forEach((sourceId) => note(id, ownById.get(sourceId))));
      continue;
    }

    // No character of this account is in the thread: it is the account holder's own thread —
    // a direct user↔character conversation, or a user World Phone thread keyed to this user.
    const key = String(conversation.shared_conversation_key || "");
    const isAccountHolderThread = participants.length === 1 || key.startsWith("world_phone::user_");
    if (isAccountHolderThread) external.forEach((id) => note(id, accountHolder));
  }

  for (const scene of scenes || []) {
    const participants = (scene.participant_character_ids || []).filter(Boolean);
    if (participants.length === 0) continue;

    const mine = participants.filter((id) => ownById.has(id));
    const external = participants.filter((id) => !ownById.has(id));
    if (external.length === 0) continue;

    const sources = mine.length > 0 ? mine.map((id) => ownById.get(id)) : [accountHolder];
    external.forEach((id) => sources.forEach((source) => note(id, source)));
  }

  return links;
}