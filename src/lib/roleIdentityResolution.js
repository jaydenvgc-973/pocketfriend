/**
 * roleIdentityResolution — IS THIS ROLE ALREADY A REAL PERSON?
 *
 * A property's legacy role-based records name a role: "Linda Thompson — mother",
 * "Sarah — daughter", "Vick Servicio — operator". Those records exist to describe the
 * household and the establishment. They are not a licence to mint a second individual
 * wearing that person's name.
 *
 * When an established character already holds the role, that character represents it: their
 * own identity, their own avatar, their own presence and availability decide whether they
 * are here. Only a role with NOBODY behind it becomes an NPC of its own — which is exactly
 * the rule already applied to a property's ownership, where an established owner represents
 * the ownership and only an ownership with nobody behind it is offered as an NPC.
 *
 * Identity is resolved from what the records already establish, in this order:
 *
 *   1. a direct character id on the role record, when it names that same person;
 *   2. this household's own established residents (by their own name);
 *   3. a resident's own relationship record that links this person to a real character
 *      (`fictional_relationships[].related_character_id`, `family_members[].*linked*`).
 *
 * Two deliberate limits:
 *   - `resident_family_members[].source_character_id` names the PARENT character whose
 *     family list the entry was written from, never the member. It only identifies the
 *     person when that character's own name is the entry's name, so a parent is never
 *     substituted for their child.
 *   - Name matching is CONTEXTUAL: the household's own residents and their own linked
 *     relationships. It is never a global name match, so two unrelated people who happen to
 *     share a first name, a surname or a full name stay two different people, and no
 *     cross-account substitution is ever made.
 */

const norm = (value) => String(value ?? '').trim().toLowerCase();

const sameName = (person, key) => !!person && !!key
  && (norm(person.name) === key || norm(person.display_name) === key || norm(person.full_name) === key);

/**
 * The established character who already represents this role, or null when nobody does.
 *
 * @param {object}   role            the legacy role record (name, relationship_type, …)
 * @param {object[]} characters      the account's characters, used to resolve ids
 * @param {object[]} residents       THIS household's / establishment's own people
 */
export function resolveRoleIdentity({ role, characters = [], residents = [] } = {}) {
  const key = norm(role?.name);
  const pool = [...(residents || []), ...(characters || [])].filter((c) => c?.id);
  const byId = (id) => (id ? pool.find((c) => c.id === id) || null : null);

  // 1. An id written on the role record, honoured only when it is that same person.
  const direct = byId(role?.character_id);
  if (direct && (!key || sameName(direct, key))) return direct;
  const source = byId(role?.source_character_id);
  if (source && key && sameName(source, key)) return source;

  if (!key) return null;

  // 2. This household's own established residents.
  const resident = (residents || []).find((c) => sameName(c, key));
  if (resident) return resident;

  // 3. A resident's own relationship record, when it links this person to a real character.
  //    The parent whose family list the entry came from is included: its relationships are
  //    the household's own record of who each of these people actually is.
  const recordHolders = [...(residents || []), source].filter(Boolean);
  for (const holder of recordHolders) {
    for (const rel of holder.fictional_relationships || []) {
      if (norm(rel.person_name) !== key) continue;
      const linked = byId(rel.related_character_id);
      if (linked) return linked;
    }
    for (const member of holder.family_members || []) {
      if (norm(member.name) !== key) continue;
      const linked = byId(member.linked_character_id || member._linked_character_id
        || member.related_character_id || member.character_id);
      if (linked) return linked;
    }
  }
  return null;
}

/**
 * Splits legacy role entries into the ones an established character already represents and
 * the ones nobody does. Repeats of the same person are collapsed, so one individual is
 * never offered twice.
 */
export function partitionRoleEntries(entries = [], { characters = [], residents = [] } = {}) {
  const represented = [];
  const unrepresented = [];
  const seen = new Set();
  for (const entry of entries || []) {
    const key = norm(entry?.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const character = resolveRoleIdentity({ role: entry, characters, residents });
    if (character) represented.push({ entry, character });
    else unrepresented.push(entry);
  }
  return { represented, unrepresented };
}

/**
 * A residence's legacy family entries, split by where those people currently are — with the
 * ones an established character already represents left out entirely. That person is already
 * listed as themselves through the household's own residents, so a role-based copy of them
 * would be a second individual wearing their name: selectable, speakable, and written into
 * the scene beside themselves.
 *
 * `resolveLocationId(entry)` reads the household's own record of where that person is; it is
 * supplied by the caller so this stays a pure reading of existing data.
 */
export function splitFamilyRoleEntries(entries = [], { locationId, resolveLocationId, characters = [], residents = [] } = {}) {
  const { unrepresented } = partitionRoleEntries(entries, { characters, residents });
  const present = [];
  const away = [];
  for (const entry of unrepresented) {
    const locId = typeof resolveLocationId === 'function' ? resolveLocationId(entry) : null;
    if (locId && locId !== locationId) away.push(entry);
    else present.push(entry);
  }
  return { present, away };
}