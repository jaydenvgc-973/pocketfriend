/**
 * The operational helpers of Servicio provisioning: authoritative retrieval, portrait
 * validation, name establishment, individual identity generation, the authorized familial
 * tie, and account eligibility.
 *
 * Every retrieval here distinguishes a confirmed absence (a successful read that returned
 * nothing) from a failed read (which is retried, and then stops the run). A failed read is
 * never evidence that a record does not exist.
 */
import {
  SERVICIO_CURATED_FIRSTS,
  SERVICIO_RECIPROCAL,
  SERVICIO_IDENTITY_SCHEMA,
  ORIGINAL_VICK_ID,
  ORIGINAL_VICK_OWNER,
} from './blueprint.ts';

/**
 * A read that must succeed before anything is decided from it. Rate limits and transient
 * failures are retried; a read that still fails throws, so the caller stops instead of
 * concluding that nothing exists.
 */
export const readAll = async (fn, attempts = 4) => {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const res = await fn();
      return Array.isArray(res) ? res : (res?.items || []);
    } catch (error) {
      lastError = error;
      const msg = String(error?.message || '');
      if (!/429|rate limit|timed? ?out|fetch failed|network/i.test(msg)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
    }
  }
  throw lastError;
};

/**
 * Complete, authoritative retrieval. Every page is read; a retrieval that cannot finish
 * throws, because an incomplete read is not an empty population.
 */
export const collectAllCharacters = async (base44, query) => {
  const all = [];
  let cursor = null;
  for (let page = 0; page < 500; page += 1) {
    const options = cursor
      ? { sort: 'created_date', limit: 500, cursor }
      : { sort: 'created_date', limit: 500 };
    const res = await base44.asServiceRole.entities.Character.filter(query, options);
    const items = Array.isArray(res) ? res : (res?.items || []);
    all.push(...items);
    const more = Array.isArray(res) ? false : !!res?.has_more && !!res?.next_cursor;
    if (!more) return all;
    cursor = res.next_cursor;
  }
  throw new Error('Character retrieval did not complete — page limit reached');
};

/** A portrait that is actually an image of this person. A stand-in file is not a face. */
export const isRealPortrait = (url) => !!url && !/placeholder/i.test(String(url));

/** A portrait only counts when it is an actual, reachable image file. */
export const isReachablePortrait = async (url) => {
  if (!isRealPortrait(url)) return false;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return false;
    const type = String(res.headers.get('content-type') || '');
    if (type && !type.startsWith('image/')) return false;
    const bytes = await res.arrayBuffer();
    return bytes.byteLength > 512;
  } catch (_) {
    return false;
  }
};

/** The original Vick, identified by his authoritative ID — never by name. */
export const readOriginalVick = async (base44) => {
  try {
    const rec = await base44.asServiceRole.entities.Character.get(ORIGINAL_VICK_ID);
    if (!rec || rec.id !== ORIGINAL_VICK_ID) return null;
    if (rec.owner_email !== ORIGINAL_VICK_OWNER) return null;
    return rec;
  } catch (_) {
    return null;
  }
};

export const designationFromReciprocal = (label) => {
  const v = String(label || '').trim().toLowerCase();
  if (v === 'cousin') return 'Cousin';
  if (v === 'uncle') return 'Nephew';
  if (v === 'nephew') return 'Uncle';
  if (v === 'aunt') return 'Niece';
  if (v === 'niece') return 'Aunt';
  return null;
};

/** A distinct first name beginning with V, for as long as accounts keep being created. */
export const pickServicioFirstName = (taken) => {
  for (const name of SERVICIO_CURATED_FIRSTS) {
    if (!taken.has(name.toLowerCase())) return name;
  }
  const prefixes = ['Va', 'Ve', 'Vi', 'Vo', 'Vu', 'Vic', 'Val', 'Ver', 'Vin', 'Vas'];
  const suffixes = ['len', 'ron', 'cente', 'rio', 'nito', 'dimir', 'silio', 'ntino', 'dor', 'mar', 'nuel', 'turo'];
  for (const prefix of prefixes) {
    for (const suffix of suffixes) {
      const candidate = `${prefix}${suffix}`;
      if (candidate.length >= 5 && !taken.has(candidate.toLowerCase())) return candidate;
    }
  }
  const tails = ['is', 'us', 'an', 'el', 'or', 'en'];
  for (const prefix of prefixes) {
    for (const suffix of suffixes) {
      for (const tail of tails) {
        const candidate = `${prefix}${suffix}${tail}`;
        if (!taken.has(candidate.toLowerCase())) return candidate;
      }
    }
  }
  throw new Error('No unused Servicio first name could be established.');
};

/**
 * Generate this character's own portrait, retrying once. Returns null when no real image could
 * be produced — the caller then treats the character as having no avatar rather than pretending.
 */
export const generateServicioPortrait = async (base44, prompt) => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const portrait = await base44.asServiceRole.integrations.Core.GenerateImage({ prompt });
      if (await isReachablePortrait(portrait?.url)) return portrait.url;
    } catch (portraitError) {
      console.warn(`[ensureVickServicio] Portrait attempt ${attempt + 1} failed:`, portraitError?.message);
    }
  }
  return null;
};

/**
 * An individual identity for THIS Servicio: his own appearance and his own history. The
 * family's shared foundation is given as context, never as a template to copy, and the names
 * already in the world are given so no two Servicios share a life.
 */
export const generateServicioIdentity = async (base44, first, existingFirstNames) => {
  const prompt = `Establish the individual identity of ${first} Servicio, a newly introduced member of the Servicio family. He is a Latino man in his late 30s to late 40s, male, and an operator at the VGC Recovery Yard (recovery, restoration, records and continuity work).

FAMILIAL RESEMBLANCE (fixed, must be described): medium-dark complexion, strong nose, calm direct gaze. Everything else about his build, hair, facial hair and bearing must be his own and must differ from the other Servicios.

SHARED FAMILY FOUNDATION (context only — do not retell it as a story): direct, measured, unhurried; separates established facts from assumptions; never claims a diagnostic or repair that was not performed; thinks in connected systems, information flows and authority boundaries; identifies root causes rather than symptoms; genuinely enjoys the work; composed under pressure; dry humor; corrects his own conclusions when evidence changes.

Write:
1. "appearance": one or two sentences describing his build, hair, facial hair, distinguishing features and usual dress. Concrete and visual. Must not read like any other Servicio.
2. "appearance_notes": a short operational note on how he looks and dresses.
3. "avatar_prompt": a single detailed photorealistic portrait prompt for him alone (face, build, hair, facial hair, clothing, setting, light). No text, no other people.
4. "backstory": 4 to 6 sentences of his own personal history in third person. It must be a distinct life, not a template: how he grew up, what he did before the yard, and the specific experience that taught him about authority drift, broken information flows or symptoms mistaken for causes. Do not open with his name. Do not reuse a plot already used for another Servicio.

Existing Servicio first names already in the world (his story must not duplicate theirs): ${existingFirstNames.join(', ') || 'none'}.`;

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const out = await base44.asServiceRole.integrations.Core.InvokeLLM({
        prompt,
        response_json_schema: SERVICIO_IDENTITY_SCHEMA,
      });
      if (out?.appearance && out?.avatar_prompt && out?.backstory) return out;
      lastError = new Error('Incomplete identity returned');
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`Individual Servicio identity could not be generated: ${lastError?.message || 'unknown'}`);
};

/**
 * The authoritative Servicio hybrid classification.
 *
 * A Servicio hybrid is BOTH an Active Created Character and an NPC World Service character. The
 * original Vick carries exactly that coexistence: `character_type: 'active_created_character'`
 * (the Active Created Character designation) together with `is_world_service: true` (the NPC
 * World Service designation). The two designations are not mutually exclusive and neither
 * replaces the other — their coexistence IS the hybrid.
 *
 * Neither designation alone qualifies. A surname is never a classification. Ownership of a
 * location is never a classification: an ordinary character may own a VGC Recovery Yard, and that
 * establishes ownership of the place and nothing about the character's type, capabilities,
 * permissions or family membership. `diagnostic_only` and the protection flags establish other
 * functionality; they do not establish the hybrid either.
 */
export const isAuthoritativeServicio = (record) => !!record
  && record.character_type === 'active_created_character'
  && record.is_world_service === true;

const isRecoveryYard = (record) => /^vGC Recovery Yard$/i.test(String(record?.name || '').trim());

const oldestFirst = (list) => [...list].sort((a, b) => {
  const t = String(a.created_date || '').localeCompare(String(b.created_date || ''));
  return t !== 0 ? t : String(a.id).localeCompare(String(b.id));
});

/**
 * The account's canonical Servicio and Recovery Yard, resolved through their own authoritative
 * linkage: the yard's `owner_character_id` pointing at a live authoritative Servicio, or a
 * Servicio whose home and workplace are the same yard. Creation dates never decide which records
 * belong together — they only break a tie between pairs that are equally linked.
 */
export const resolveCanonicalPair = async (base44, ownerEmail) => {
  const yards = (await readAll(() => base44.asServiceRole.entities.LocationReference
    .filter({ owner_email: ownerEmail }, '-created_date', 200))).filter(isRecoveryYard);
  const chars = (await readAll(() => base44.asServiceRole.entities.Character
    .filter({ owner_email: ownerEmail }, '-created_date', 200))).filter(isAuthoritativeServicio);

  const pairs = [];
  for (const yard of yards) {
    const linked = chars.find((c) => c.id === yard.owner_character_id);
    if (linked) pairs.push({ yard, vick: linked, basis: 'yard_owner_anchor' });
  }
  for (const vick of chars) {
    const yard = yards.find((y) => y.id === vick.current_home_location_id && y.id === vick.occupation_location_id);
    if (yard && !pairs.some((p) => p.vick.id === vick.id)) pairs.push({ yard, vick, basis: 'home_and_workplace' });
  }

  // A pair is {yard, vick, basis} — the creation dates and ids belong to the RECORDS inside it,
  // never to the pair object. Sorting the pair by a.created_date/b.created_date compared
  // undefined to undefined, so the order was decided by whatever order the reads happened to
  // return. Tie-breaking therefore runs on the actual persisted values, and only between pairs
  // that are equally linked: character creation order, then yard creation order, then their ids.
  const pairOrder = (a, b) => {
    const byVickDate = String(a.vick?.created_date || '').localeCompare(String(b.vick?.created_date || ''));
    if (byVickDate !== 0) return byVickDate;
    const byYardDate = String(a.yard?.created_date || '').localeCompare(String(b.yard?.created_date || ''));
    if (byYardDate !== 0) return byYardDate;
    const byVickId = String(a.vick?.id || '').localeCompare(String(b.vick?.id || ''));
    if (byVickId !== 0) return byVickId;
    return String(a.yard?.id || '').localeCompare(String(b.yard?.id || ''));
  };
  const canonical = [...pairs].sort(pairOrder)[0] || null;
  return { yards, chars, pairs, canonical };
};

/**
 * ONE definition of provisioning success, used by every execution — the run that creates, the run
 * that loses a race, and the run that stands down for another. No run may report completion using
 * criteria of its own.
 */
export const verifyProvisioning = async (base44, ownerEmail) => {
  const { yards, chars, canonical } = await resolveCanonicalPair(base44, ownerEmail);
  const vick = canonical?.vick || chars[0] || null;
  const yard = canonical?.yard || yards[0] || null;
  const missing = [];

  if (!vick) missing.push('servicio_character');
  if (!yard) missing.push('recovery_yard');

  const isProtectedOriginal = vick?.id === ORIGINAL_VICK_ID;
  const isInvestigativeHybrid = vick?.diagnostic_only === true;

  // Provisioning includes his face: a stored URL alone is not evidence that a portrait exists.
  if (vick && !isProtectedOriginal) {
    const portraitOk = (await isReachablePortrait(vick.avatar_url))
      || (await isReachablePortrait(vick.image_avatar_url));
    if (!portraitOk) missing.push('servicio_avatar');
  }

  if (vick && yard) {
    // The original and an investigative hybrid are never moved; their own placement is their life.
    if (!isProtectedOriginal && !isInvestigativeHybrid) {
      // An established placement is never a failure. What is required is that the person HAS a
      // home and a workplace — a Servicio who already lives and works somewhere is never flagged
      // for not being relocated to the Yard, and never relocated to satisfy a check.
      if (!vick.current_home_location_id) missing.push('home_assignment');
      if (!vick.occupation_location_id) missing.push('workplace_assignment');
    }
    if (vick.owner_email !== ownerEmail) missing.push('character_ownership');
    if (yard.owner_email && yard.owner_email !== ownerEmail) missing.push('yard_ownership');
  }

  // ── DUPLICATES ARE NOT CONCEALED BEHIND A SUCCESSFUL STATUS ────────────────
  // `core_provisioning_complete` says the required pair exists and is correct.
  // `provisioned` is only true when that AND nothing is left over — so a success can never be
  // reported while unresolved duplicate records are still sitting on the account.
  const duplicateCharacters = Math.max(chars.length - 1, 0);
  const duplicateYards = Math.max(yards.length - 1, 0);
  const duplicatesUnresolved = duplicateCharacters + duplicateYards;

  return {
    provisioned: missing.length === 0 && duplicatesUnresolved === 0,
    core_provisioning_complete: missing.length === 0,
    duplicates_unresolved: duplicatesUnresolved,
    missing,
    vick,
    yard,
    duplicates: { characters: chars.length, yards: yards.length, duplicate_characters: duplicateCharacters, duplicate_yards: duplicateYards },
    canonical_basis: canonical?.basis || null,
  };
};

/**
 * Simultaneous-creation reconciliation.
 *
 * A claim record alone cannot make creation atomic on this platform: two runs can both find no
 * claim at the same instant and both create. Creation is therefore reconciled onto the account's
 * AUTHORITATIVELY LINKED pair — never onto whichever record happens to be oldest, and never by
 * surname. Prevention (the claim) remains the mechanism; reconciliation only closes a window it
 * did not fully cover.
 *
 * Only records THIS RUN created are ever removed, only when the surviving pair does not reference
 * them, and every removal is verified against the persisted result. A cleanup that did not take
 * effect is reported, never suppressed.
 */
/**
 * Whether a record is actually gone. A read that FAILS is never confirmation of absence: it is
 * retried, and a read that still fails returns 'unverified', so a deleted record can never be
 * reported as removed on the strength of a failed retrieval.
 */
const confirmAbsent = async (base44, entityName, id) => {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const rec = await base44.asServiceRole.entities[entityName].get(id);
      return rec ? 'present' : 'absent';
    } catch (error) {
      const status = error?.status || error?.response?.status;
      if (status === 404) return 'absent';
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    }
  }
  return 'unverified';
};

export const reconcileProvisioning = async ({
  base44,
  ownerEmail,
  yardId,
  vickId,
  thisRunCreatedCharacter,
  thisRunCreatedYard,
  settleMs = 1500,
}) => {
  await new Promise((resolve) => setTimeout(resolve, settleMs));

  const { canonical } = await resolveCanonicalPair(base44, ownerEmail);
  if (!canonical) {
    // Nothing authoritative to converge on: this run's own records stand and are verified normally.
    return { lost: false, canonical: null, cleanup: {}, cleanup_failed: [] };
  }

  const lost = canonical.vick.id !== vickId || canonical.yard.id !== yardId;
  if (!lost) return { lost: false, canonical, cleanup: {}, cleanup_failed: [] };

  const cleanup = {};
  const cleanup_failed = [];
  const referencedBySurvivor = (id) => id === canonical.vick.id
    || id === canonical.yard.id
    || (canonical.yard.worker_character_ids || []).includes(id)
    || (canonical.yard.resident_character_ids || []).includes(id)
    || canonical.vick.current_home_location_id === id
    || canonical.vick.occupation_location_id === id;

  if (thisRunCreatedCharacter && vickId && vickId !== canonical.vick.id) {
    if (referencedBySurvivor(vickId)) {
      cleanup.character = 'kept_referenced_by_surviving_records';
    } else {
      try {
        await base44.asServiceRole.entities.Character.delete(vickId);
        const state = await confirmAbsent(base44, 'Character', vickId);
        if (state === 'present') {
          cleanup.character = 'failed';
          cleanup_failed.push('character_still_present_after_delete');
        } else if (state === 'unverified') {
          cleanup.character = 'unverified';
          cleanup_failed.push('character_absence_could_not_be_verified');
        } else {
          cleanup.character = 'deleted';
        }
      } catch (deleteError) {
        cleanup.character = 'failed';
        cleanup_failed.push(`character_delete_failed: ${deleteError?.message}`);
      }
    }
  } else if (vickId && vickId !== canonical.vick.id) {
    cleanup.character = 'kept_not_created_by_this_run';
  }

  if (thisRunCreatedYard && yardId && yardId !== canonical.yard.id) {
    if (referencedBySurvivor(yardId)) {
      cleanup.yard = 'kept_referenced_by_surviving_records';
    } else {
      try {
        await base44.asServiceRole.entities.LocationReference.delete(yardId);
        const state = await confirmAbsent(base44, 'LocationReference', yardId);
        if (state === 'present') {
          cleanup.yard = 'failed';
          cleanup_failed.push('yard_still_present_after_delete');
        } else if (state === 'unverified') {
          cleanup.yard = 'unverified';
          cleanup_failed.push('yard_absence_could_not_be_verified');
        } else {
          cleanup.yard = 'deleted';
        }
      } catch (deleteError) {
        cleanup.yard = 'failed';
        cleanup_failed.push(`yard_delete_failed: ${deleteError?.message}`);
      }
    }
  } else if (yardId && yardId !== canonical.yard.id) {
    cleanup.yard = 'kept_not_created_by_this_run';
  }

  return { lost: true, canonical, cleanup, cleanup_failed };
};

/**
 * Establishes the authorized familial relationship on BOTH sides. Existing entries are never
 * rewritten — only a missing entry is appended. If either side cannot be written, the result is
 * reported as incomplete so the next run can finish exactly that addition.
 */
export const ensureServicioFamilyTie = async ({ base44, hybrid, designation }) => {
  const reciprocal = SERVICIO_RECIPROCAL[designation];
  const result = { designation, reciprocal, hybrid_side: false, vick_side: false, complete: false };
  if (!reciprocal) {
    result.error = 'unsupported_designation';
    return result;
  }

  const original = await readOriginalVick(base44);
  if (!original) {
    result.error = 'original_vick_unavailable';
    return result;
  }

  // Hybrid side — append only the missing entry.
  try {
    const freshHybrid = await base44.asServiceRole.entities.Character.get(hybrid.id);
    const hasFamily = (freshHybrid.family_members || []).some(
      (m) => (m.character_id || m.related_character_id) === ORIGINAL_VICK_ID
    );
    const hasRelationship = (freshHybrid.fictional_relationships || []).some(
      (r) => r?.related_character_id === ORIGINAL_VICK_ID
    );
    if (hasFamily && hasRelationship) {
      result.hybrid_side = true;
    } else {
      const patch = {};
      if (!hasFamily) {
        patch.family_members = [...(freshHybrid.family_members || []), {
          name: original.name,
          relationship_type: reciprocal,
          relationship: String(reciprocal).toLowerCase(),
          character_id: ORIGINAL_VICK_ID,
          source_character_id: ORIGINAL_VICK_ID,
          isNPC: false,
        }];
      }
      if (!hasRelationship) {
        patch.fictional_relationships = [...(freshHybrid.fictional_relationships || []), {
          related_character_id: ORIGINAL_VICK_ID,
          person_name: original.name,
          relationship_type: reciprocal,
          description: 'Family. Vick set the standard the rest of us work to.',
          friendship_level: 60,
          trust_level: 60,
          respect_level: 70,
          attraction_level: 0,
          tension_level: 0,
          romantic_level: 0,
          chosen_family_level: 0,
          avatar_url: original.avatar_url || null,
          created_at: new Date().toISOString(),
        }];
      }
      await base44.asServiceRole.entities.Character.update(freshHybrid.id, patch);
      result.hybrid_side = true;
    }
  } catch (hybridError) {
    result.error = `hybrid_side_failed: ${hybridError?.message}`;
  }

  // Original Vick's side — read fresh, append only, existing entries preserved verbatim.
  try {
    const existing = Array.isArray(original.fictional_relationships)
      ? [...original.fictional_relationships]
      : [];
    if (existing.some((r) => r?.related_character_id === hybrid.id)) {
      result.vick_side = true;
    } else {
      existing.push({
        related_character_id: hybrid.id,
        person_name: hybrid.name,
        relationship_type: designation,
        description: 'Servicio family.',
        friendship_level: 60,
        trust_level: 60,
        respect_level: 70,
        attraction_level: 0,
        tension_level: 0,
        romantic_level: 0,
        chosen_family_level: 0,
        avatar_url: hybrid.avatar_url || null,
        created_at: new Date().toISOString(),
      });
      await base44.asServiceRole.entities.Character.update(ORIGINAL_VICK_ID, {
        fictional_relationships: existing,
      });
      const verified = await readOriginalVick(base44);
      result.vick_side = (verified?.fictional_relationships || [])
        .some((r) => r?.related_character_id === hybrid.id);
    }
  } catch (vickError) {
    result.error = `${result.error ? `${result.error}; ` : ''}vick_side_failed: ${vickError?.message}`;
  }

  result.complete = result.hybrid_side && result.vick_side;
  return result;
};

/**
 * Authorized duplicate cleanup.
 *
 * Runs only on the approved conditions: a record is removed ONLY when it is not the account's
 * authoritatively linked pair, carries no established identity of its own (no relationships, no
 * family, no memories, no financial record) and is referenced by nothing. A duplicate that holds
 * anything a person would lose is left in place and reported instead — an unresolved duplicate is
 * never concealed, and never removed at the cost of established information.
 */
export const cleanupDuplicateProvisioning = async (base44, ownerEmail) => {
  const { yards, chars, canonical } = await resolveCanonicalPair(base44, ownerEmail);
  const report = { deleted: [], retained: [], failed: [], basis: canonical?.basis || null };
  if (!canonical) return report;

  const referencedCharacterIds = new Set();
  const referencedYardIds = new Set();
  for (const yard of yards) {
    [yard.owner_character_id, ...(yard.worker_character_ids || []), ...(yard.resident_character_ids || [])]
      .filter(Boolean)
      .forEach((id) => referencedCharacterIds.add(id));
  }
  for (const person of chars) {
    [person.current_home_location_id, person.occupation_location_id, person.resolved_current_location_id, person.current_work_location_id]
      .filter(Boolean)
      .forEach((id) => referencedYardIds.add(id));
  }

  for (const person of chars) {
    if (person.id === canonical.vick.id) continue;
    if (person.id === ORIGINAL_VICK_ID) { report.retained.push({ id: person.id, name: person.name, reason: 'original_vick' }); continue; }
    if (person.is_protected === true) { report.retained.push({ id: person.id, name: person.name, reason: 'protected' }); continue; }
    if (referencedCharacterIds.has(person.id)) { report.retained.push({ id: person.id, name: person.name, reason: 'referenced_by_a_yard' }); continue; }
    const hasTies = (person.fictional_relationships || []).length > 0
      || (person.family_members || []).length > 0
      || (person.memories || []).length > 0;
    if (hasTies) { report.retained.push({ id: person.id, name: person.name, reason: 'established_identity' }); continue; }

    let financials = [];
    try {
      financials = await readAll(() => base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: person.id }, null, 5));
    } catch (readError) {
      report.retained.push({ id: person.id, name: person.name, reason: 'financial_state_unverified' });
      continue;
    }
    if (financials.length > 0) { report.retained.push({ id: person.id, name: person.name, reason: 'has_financial_record' }); continue; }

    try {
      await base44.asServiceRole.entities.Character.delete(person.id);
      const state = await confirmAbsent(base44, 'Character', person.id);
      if (state === 'absent') report.deleted.push({ kind: 'character', id: person.id, name: person.name });
      else report.failed.push({ kind: 'character', id: person.id, state });
    } catch (deleteError) {
      report.failed.push({ kind: 'character', id: person.id, error: deleteError?.message });
    }
  }

  for (const yard of yards) {
    if (yard.id === canonical.yard.id) continue;
    if (referencedYardIds.has(yard.id)) { report.retained.push({ id: yard.id, name: yard.name, reason: 'used_as_a_home_or_workplace' }); continue; }
    const occupants = [...(yard.resident_character_ids || []), ...(yard.worker_character_ids || [])].filter(Boolean);
    if (occupants.length > 0) { report.retained.push({ id: yard.id, name: yard.name, reason: 'has_residents_or_workers' }); continue; }

    try {
      await base44.asServiceRole.entities.LocationReference.delete(yard.id);
      const state = await confirmAbsent(base44, 'LocationReference', yard.id);
      if (state === 'absent') report.deleted.push({ kind: 'yard', id: yard.id, name: yard.name });
      else report.failed.push({ kind: 'yard', id: yard.id, state });
    } catch (deleteError) {
      report.failed.push({ kind: 'yard', id: yard.id, error: deleteError?.message });
    }
  }

  return report;
};

// Addresses that cannot belong to a person at all.
const RESERVED_ADDRESS_DOMAIN = /@(example\.invalid|isolated-test\.local|test\.local|example\.com|example\.org|test\.com|localhost)$/i;
const INFRASTRUCTURE_ADDRESS = /^(service\+|noreply|no-reply|system|test-harness)([+._-]|$)/i;

/**
 * Whether a new familial connection to an established character may be created for this
 * account. Reserved/infrastructure addresses are refused outright; otherwise a verified account
 * record is required, and an account whose own characters were created by a test run is refused.
 * If eligibility cannot be established, no familial connection is created — the character is
 * still provisioned so the app works.
 */
export const resolveServicioFamilyEligibility = async (base44, ownerEmail) => {
  const value = String(ownerEmail || '').trim().toLowerCase();
  const local = value.split('@')[0];
  if (!value.includes('@') || RESERVED_ADDRESS_DOMAIN.test(value) || INFRASTRUCTURE_ADDRESS.test(local)) {
    return { eligible: false, basis: 'reserved_or_infrastructure_address' };
  }

  let account = null;
  try {
    const users = await base44.asServiceRole.entities.User.filter({ email: value }, null, 1);
    account = (users || [])[0] || null;
  } catch (_) {
    return { eligible: false, basis: 'account_unverifiable' };
  }
  if (!account) return { eligible: false, basis: 'account_not_found' };

  try {
    const owned = await base44.asServiceRole.entities.Character.filter({ owner_email: value }, null, 200);
    const fixture = (owned || []).some((c) => c?.is_disposable === true || !!c?.test_fixture_origin);
    if (fixture) return { eligible: false, basis: 'fixture_account' };
  } catch (_) {
    return { eligible: false, basis: 'account_characters_unverifiable' };
  }

  return { eligible: true, basis: 'verified_account' };
};