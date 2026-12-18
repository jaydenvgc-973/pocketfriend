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
const SERVICIO_FAMILIAL_LABEL = /^(cousin|nephew|niece|uncle|aunt|family)$/i;

function isServicioWorldService(character) {
  return (character?.is_world_service === true || character?.character_type === "npc_world_service")
    && /servicio$/i.test(String(character?.name || "").trim());
}

/**
 * A Servicio hybrid's familial tie to the original Vick is a relationship between two
 * Servicio characters. It must not become the user's own contact eligibility, and it must
 * not grant access to the relative's account. Any other relationship — including one with a
 * legitimate world-service character — still seeds normally.
 */
export function isServicioFamilialLink(sourceCharacter, entry) {
  if (!isServicioWorldService(sourceCharacter)) return false;
  const label = String(entry?.relationship_type || entry?.relationship || "").trim();
  return SERVICIO_FAMILIAL_LABEL.test(label);
}

export async function loadCrossAccountContacts({ characterRecords = [], ownerEmail, excludeIds = [] } = {}) {
  const knownIds = new Set();
  (characterRecords || []).forEach((character) => {
    (character?.fictional_relationships || []).forEach((rel) => {
      if (rel?.related_character_id && !isServicioFamilialLink(character, rel)) {
        knownIds.add(rel.related_character_id);
      }
    });
    // Family members linked to a real character record are part of the same
    // established contact graph the Media Grid generator uses.
    (character?.family_members || []).forEach((member) => {
      if (member?.character_id && !isServicioFamilialLink(character, member)) {
        knownIds.add(member.character_id);
      }
    });
  });

  const requested = [...knownIds].filter((id) => !excludeIds.includes(id));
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

  return buildOtherAccountCharacters(found, ownerEmail);
}