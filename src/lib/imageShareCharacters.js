import { base44 } from "@/api/base44Client";

/**
 * Shared helpers for image sharing on Scenes and Gathering Rooms.
 *
 * Recipients are always presented alphabetically and always distinguish the
 * user's own characters from characters that belong to another account.
 * Account identity comes from Character.owner_email — the same ownership field
 * the rest of the app already uses.
 */

const INACTIVE_STATUSES = new Set(["deleted", "soft_deleted", "merged"]);

export function alphabetizeByName(list) {
  return [...(list || [])].sort((a, b) => {
    const aName = (a?.name || "").trim().toLowerCase();
    const bName = (b?.name || "").trim().toLowerCase();
    return aName.localeCompare(bName);
  });
}

function displayNameOf(character) {
  return character?.name || character?.display_name || character?.primary_name || "Character";
}

/**
 * The user's own characters — valid senders and recipients.
 * Legacy characters with missing newer fields stay included; only explicitly
 * deleted/merged records are excluded.
 */
export function buildOwnShareCharacters(characters, ownerEmail) {
  const seen = new Set();
  const collected = [];
  (characters || []).forEach((character) => {
    if (!character?.id || seen.has(character.id)) return;
    if (String(character.id).startsWith("npc_")) return;
    if (character.is_user) return;
    if (INACTIVE_STATUSES.has(character.status)) return;
    if (character.owner_email && ownerEmail && character.owner_email !== ownerEmail) return;
    seen.add(character.id);
    collected.push({
      id: character.id,
      name: displayNameOf(character),
      avatar_url: character.avatar_url || character.image_avatar_url || null,
      is_other_account: false,
    });
  });
  return alphabetizeByName(collected);
}

/**
 * Characters belonging to a different account.
 */
export function buildOtherAccountCharacters(characters, ownerEmail) {
  const seen = new Set();
  const collected = [];
  (characters || []).forEach((character) => {
    if (!character?.id || seen.has(character.id)) return;
    if (INACTIVE_STATUSES.has(character.status)) return;
    if (!character.owner_email || character.owner_email === ownerEmail) return;
    seen.add(character.id);
    collected.push({
      id: character.id,
      name: displayNameOf(character),
      avatar_url: character.avatar_url || character.image_avatar_url || null,
      is_other_account: true,
    });
  });
  return alphabetizeByName(collected);
}

/**
 * Cross-account recipients reachable through the existing World Phone contact
 * graph: characters the user's own characters already know (related_character_id
 * on fictional_relationships), recovered through the existing
 * fetchCharactersByIds contact-graph resolver.
 */
/**
 * SHARED CROSS-ACCOUNT CONTACT RETRIEVAL
 *
 * This function answers one question only: which characters on other accounts are
 * established contacts of the given characters? It is shared by the Media Gallery, the
 * Scene Photo Modal, the Regenerate Image Modal and the User World Phone, so it carries NO
 * surface-specific eligibility rule of its own.
 *
 * A caller whose own eligibility differs passes it as `eligibility(targetRecord, linkingSources)`,
 * which receives the resolved contact record and the account characters that link to it. Every
 * other caller passes nothing and receives the full established contact graph. Deciding
 * eligibility here instead would make one surface's rule a restriction on all of them.
 */
export async function loadCrossAccountContacts({ characterRecords = [], ownerEmail, excludeIds = [], eligibility = null, additionalLinks = [] } = {}) {
  // Which of the user's own characters reference each known contact. Eligibility is decided
  // once the contact's own record is known, because the classification lives on that record.
  const sourcesByTarget = new Map();
  const noteSource = (targetId, source) => {
    if (!targetId) return;
    if (!sourcesByTarget.has(targetId)) sourcesByTarget.set(targetId, []);
    sourcesByTarget.get(targetId).push(source);
  };

  (characterRecords || []).forEach((character) => {
    (character?.fictional_relationships || []).forEach((rel) => noteSource(rel?.related_character_id, character));
    // Family members linked to a real character record are part of the same
    // established contact graph the Media Grid generator uses.
    (character?.family_members || []).forEach((member) => noteSource(member?.character_id, character));
  });

  // Links a caller supplies for contacts established outside the relationship arrays — a
  // conversation or a Scene the account's own character actually took part in. The linking
  // source is that own character, so a caller's eligibility rule still receives a real source.
  (additionalLinks || []).forEach((link) => noteSource(link?.targetId, link?.source));

  const requested = [...sourcesByTarget.keys()].filter((id) => !excludeIds.includes(id));
  if (requested.length === 0) return [];

  // The verified lookup resolves at most 100 IDs per request and ignores the rest, so a
  // larger contact graph is asked for in batches — otherwise the people past the
  // hundredth vanish from the list as if this account had never met them.
  const batches = [];
  for (let i = 0; i < requested.length; i += 100) batches.push(requested.slice(i, i + 100));
  const fetchAll = async () => {
    const results = await Promise.all(
      batches.map((batch) => base44.functions.invoke("fetchCharactersByIds", { ids: batch }))
    );
    return results.flatMap((r) => r?.data?.characters || []);
  };

  // A failed lookup must never be presented as "no contacts". One retry covers a
  // transient failure; a second failure is surfaced to the caller so the surface can
  // say the list could not load instead of claiming the account knows nobody.
  let found;
  try {
    found = await fetchAll();
  } catch {
    await new Promise((r) => setTimeout(r, 1200));
    found = await fetchAll();
  }

  // Retrieval stays neutral. Only a caller that supplied its own eligibility rule narrows the
  // result, and it decides per resolved contact — so a rule written for one surface can never
  // silently restrict the others.
  const eligible = typeof eligibility === "function"
    ? (found || []).filter((target) => eligibility(target, sourcesByTarget.get(target.id) || []))
    : (found || []);

  return buildOtherAccountCharacters(eligible, ownerEmail);
}