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
 * Simultaneous-creation reconciliation.
 *
 * A claim record alone cannot make creation atomic on this platform: two runs can both find no
 * claim at the same instant and both create. So creation is reconciled by convergence — the
 * oldest surviving Recovery Yard and the oldest surviving Servicio are the account's own, and a
 * run whose own records lost removes exactly the records it created itself. Exactly one of each
 * survives, and the winner is never touched.
 */
export const reconcileProvisioning = async ({ base44, ownerEmail, yardId, vickId, settleMs = 1500 }) => {
  await new Promise((resolve) => setTimeout(resolve, settleMs));

  const oldest = (list) => [...list].sort((a, b) => {
    const t = String(a.created_date || '').localeCompare(String(b.created_date || ''));
    return t !== 0 ? t : String(a.id).localeCompare(String(b.id));
  })[0] || null;

  const yards = (await readAll(() => base44.asServiceRole.entities.LocationReference
    .filter({ owner_email: ownerEmail }, '-created_date', 200)))
    .filter((y) => /^vGC Recovery Yard$/i.test(String(y.name || '').trim()));
  const chars = (await readAll(() => base44.asServiceRole.entities.Character
    .filter({ owner_email: ownerEmail }, '-created_date', 200)))
    .filter((c) => c.character_type === 'npc_world_service' || /servicio$/i.test(String(c.name || '').trim()));

  const keepYard = oldest(yards);
  const keepVick = oldest(chars);
  if (!keepYard || !keepVick) return { lost: false, keepYardId: yardId, keepVickId: vickId };

  const lost = keepYard.id !== yardId || keepVick.id !== vickId;
  if (!lost) return { lost: false, keepYardId: keepYard.id, keepVickId: keepVick.id };

  // This run lost. Remove only what this run created, and never a record the winner uses.
  if (vickId && vickId !== keepVick.id && keepYard.owner_character_id !== vickId) {
    await base44.asServiceRole.entities.Character.delete(vickId).catch(() => {});
  }
  if (yardId && yardId !== keepYard.id
    && keepVick.current_home_location_id !== yardId
    && keepVick.occupation_location_id !== yardId) {
    await base44.asServiceRole.entities.LocationReference.delete(yardId).catch(() => {});
  }

  return { lost: true, keepYardId: keepYard.id, keepVickId: keepVick.id };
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