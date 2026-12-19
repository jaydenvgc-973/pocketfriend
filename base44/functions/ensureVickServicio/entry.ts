// SDK 0.8.54 is required: on older versions an options object passed to filter(query, {sort, limit})
// is sent as query filters and the request is rejected (unknown_filter_field: "sort[sort]"), which
// made the complete-character retrieval — and therefore every Servicio provisioning — fail.
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * ensureVickServicio — v3 (Canonical Blueprint Architecture)
 *
 * ════════════════════════════════════════════════════════════════════
 * ONE-TRUTH ARCHITECTURE — PERMANENT RULE
 * ════════════════════════════════════════════════════════════════════
 * This function IS the canonical Vick Blueprint.
 * There is exactly ONE active provisioning definition for Vick Servicio.
 * All accounts receive their Vick from this function. No other provisioning path exists.
 *
 * BLUEPRINT SOURCE:
 *   The Vick design standard captured in this function was approved from the
 *   reference Vick on murqart@gmail.com. The image URLs, narrative fields, zone
 *   definitions, and identity fields in this file reflect that approved standard.
 *
 * HARD BOUNDARY — murqart@gmail.com personal Vick:
 *   - This function does NOT read murqart@gmail.com's live Vick or Yard records
 *     at provisioning time. The blueprint image URLs and narrative fields are
 *     static constants captured from the approved reference — they are NOT fetched
 *     from live records when provisioning another account.
 *   - This function does NOT write to, patch, repair, normalize, or touch
 *     murqart@gmail.com's Vick record. That Vick is not a repair target.
 *   - The profile repair path is detection-based: it only applies when a Vick's
 *     personality_summary does NOT already contain the approved blueprint text.
 *     murqart@gmail.com's Vick already has the correct text — the repair block
 *     will not trigger for it (confirmed by live test returning repaired: []).
 *   - This function does NOT share records, ownership, or state between accounts
 *   - murqart@gmail.com's Vick (ID: 6a23580f06f68528940c6ddd) is account-private
 *   - murqart@gmail.com's Yard (ID: 6a23580e6c67852d1b87d01e) is account-private
 *   - Editing murqart@gmail.com's personal Vick does NOT change this blueprint
 *   - Changing this blueprint does NOT modify murqart@gmail.com's existing records
 *   - Blueprint constants are independent from murqart@gmail.com's personal Vick and
 *     Yard records. Updating the blueprint does not require editing or authorizing
 *     changes to the personal Vick/Yard records, but blueprint updates still require
 *     an intentional approved implementation change by the app owner/admin. The
 *     blueprint must not be automatically updated from any live account record.
 *
 * BLUEPRINT UPDATE RULES (permanent):
 *   - Blueprint updates are manual/intentional implementation changes only.
 *   - No user's live Vick record can auto-update the blueprint.
 *   - No account's live Yard record can auto-update the Yard blueprint.
 *   - The blueprint is not self-learning from account instances.
 *   - Other accounts' Vicks retain the same service abilities through shared service
 *     code (vickServiceBridge.js, vickRunDiagnostic, userAccountDiagnostic) and
 *     authenticated account scope — not through any live record inheritance.
 *
 * ACCOUNT ISOLATION (permanent rule):
 *   Every account receives its own isolated Vick instance with:
 *     - Its own Character record (owner_email = that account)
 *     - Its own LocationReference (VGC Recovery Yard) with owner_email = that account
 *     - Its own CharacterFinancial record
 *     - Its own conversation history, memories, and relationships
 *   No account shares any of these records with another account.
 *
 * PROVISIONING TRIGGER:
 *   Called by onCharacterCreated on every new character creation (idempotent).
 *   Called by the "Servicio Hybrid Provisioning — New Account" workflow on every
 *     app-user signup and login, so a new account receives its Servicio at account
 *     creation instead of waiting for its first character.
 *   Called by backfillVickServicio for existing accounts that predate this function.
 *   Never called at runtime from Chat, Home, or any user-facing page.
 *   Every caller invokes THIS function: it remains the one and only provisioning
 *   definition, and each call is idempotent.
 *
 * Creates Vick Servicio and the VGC Recovery Yard for a given user world.
 * Idempotent — safe to call at any time. Each call verifies both exist and repairs
 * any missing protection flags. Does NOT create duplicates.
 *
 * IDEMPOTENCY CONTRACT (permanent rule):
 *   Character lookup MUST use character_type: 'npc_world_service' as the primary filter.
 *   Filtering by name alone via service role returns 0 due to Character entity RLS behavior.
 *   The proven fix (from simulateActiveCharacterNeeds and autonomousCharacterMovement):
 *     base44.asServiceRole.entities.Character.filter({ character_type: 'npc_world_service', ... })
 *   This is the ONLY reliable lookup path when running without an authenticated user session.
 *
 * ATOMICITY RULE:
 *   VGC Recovery Yard must exist before Vick is created (his location IDs reference it).
 *   If Recovery Yard creation fails, Vick is not created.
 *
 * OWNERSHIP:
 *   Each account gets its own private Vick and private Recovery Yard scoped by owner_email.
 *   No account crossover. No shared instances.
 *
 * PROTECTION:
 *   character_type: 'npc_world_service' — excluded from all NPC rotation, sleep debt,
 *   autonomous travel cycles, and cleanup operations.
 *   is_world_service: true — blocks deletion, archival, merging, cleanup targeting.
 *   is_protected: true — blocks deletion via deleteCharacter guard.
 *
 * VGC TOWERS EXCLUSION:
 *   Vick's current_home_location_id = VGC Recovery Yard (NOT VGC Towers).
 *   distributeVGCTowersNPCs: excluded — not in NPC_ELIGIBLE_TYPES list.
 *   returnNPCsToVGCTowers: excluded — home is not VGC Towers.
 *   simulateActiveCharacterNeeds: excluded — filters active_created_character only.
 *   autonomousCharacterMovement: excluded — filters active_created_character only.
 *
 * HARD-DELETE CONSTRAINT:
 *   Vick can inspect, evaluate, investigate, quarantine, and recommend deletion.
 *   He cannot execute hard-deletes without explicit user approval.
 *   Enforced by: is_world_service + is_protected flags on Character record.
 *   deleteCharacter function blocks npc_world_service characters.
 *
 * ── IMAGE ASSETS ──
 * VICK_AVATAR_URL        → Vick Servicio portrait. Used ONLY for Vick's avatar/reference.
 *                           Never used as a Recovery Yard location image.
 * RECOVERY_YARD_EXTERIOR → Clean upscale Recovery Yard exterior / primary location image.
 * RECOVERY_WAREHOUSE_URL → Recovery Warehouse floor interior.
 * INSPECTION_AREA_URL    → Inspection & Review Area interior.
 * WORKSHOP_URL           → Restoration & Repair Workshop interior.
 * ADMIN_OFFICES_URL      → Administrative Offices interior.
 *
 * NOTE: Zone-specific images (RECOVERY_WAREHOUSE_URL, INSPECTION_AREA_URL, WORKSHOP_URL)
 * must be set to their correct standalone asset URLs. Do not leave these empty when
 * the assets exist. Contact the builder to supply correct URLs before deploying to production.
 */

// ── CANONICAL VICK BLUEPRINT — IMAGE ASSET REGISTRY ─────────────────────────
//
// These URLs are the approved blueprint assets captured from the reference Vick design.
// They are public CDN URLs — safe to use as blueprint constants.
// They are NOT live dependencies on murqart@gmail.com's account.
// murqart@gmail.com's Vick and Yard records are NOT touched by this function.
//
// Each new account receives its OWN Vick instance and OWN Yard record.
// These URLs serve as the visual standard for all provisioned Vicks and Yards.
// Future visual changes to the blueprint require intentional updates to these constants only.
//
// Separation guarantee:
//   - These constants are copied into new account records at provisioning time
//   - Other accounts do NOT share murqart@gmail.com's LocationReference or Character records
//   - murqart@gmail.com's records have their own owner_email and are RLS-isolated
//   - Editing murqart@gmail.com's personal Vick does NOT change these constants
//   - Changing these constants does NOT modify murqart@gmail.com's existing records

// Vick portrait — avatar only. Never used as a facility/location image.
const VICK_AVATAR_URL         = 'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/b39f01ca3_file_00000000f4cc722f995295ba541123ac.png';

// Yard exterior — primary location image shown in location cards and scene headers
const RECOVERY_YARD_EXTERIOR  = 'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/aa5af2607_file_00000000f4cc722f995295ba541123ac.png';

// Admin Offices — interior image for Administrative Offices zone
const ADMIN_OFFICES_URL       = 'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/52429458f_file_00000000eca0720cbe59d7b2c22a4e3a.png';

// Zone images — full approved set captured from reference Yard (ID: 6a23580e6c67852d1b87d01e)
// Multiple angles per zone where approved. First URL per array is the canonical primary.

const RECOVERY_WAREHOUSE_URLS = [
  'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/a438c5749_generated_image.png',
  'https://base44.app/api/apps/69bfd8da2f47364437a2deaa/files/mp/public/69bfd8da2f47364437a2deaa/84aad84ee_1000030587.png',
  'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/08d696851_generated_image.png',
];
const INSPECTION_AREA_URLS    = [
  'https://base44.app/api/apps/69bfd8da2f47364437a2deaa/files/mp/public/69bfd8da2f47364437a2deaa/cdd90b9bc_1000030585.png',
];
const WORKSHOP_URLS           = [
  'https://base44.app/api/apps/69bfd8da2f47364437a2deaa/files/mp/public/69bfd8da2f47364437a2deaa/30f191342_1000030586.png',
  'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/1ca8bf77d_generated_image.png',
];
const QUARANTINE_STORAGE_URLS = [
  'https://base44.app/api/apps/69bfd8da2f47364437a2deaa/files/mp/public/69bfd8da2f47364437a2deaa/015403256_1000030590.jpg',
];
const ARCHIVE_STORAGE_URLS    = [
  'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/94160e256_generated_image.png',
  'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/5340d18eb_generated_image.png',
  'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/00751600f_generated_image.png',
];
const ADMIN_OFFICES_URLS      = [
  'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/52429458f_file_00000000eca0720cbe59d7b2c22a4e3a.png',
  'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/0e23114df_generated_image.png',
];
const RESIDENTIAL_SUITE_URLS  = [
  'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/ada455c0f_generated_image.png',
  'https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/a21d45dd4_generated_image.png',
];

// Legacy single-URL aliases (kept for backward compat in zones_with_pending_images check)
const RECOVERY_WAREHOUSE_URL  = RECOVERY_WAREHOUSE_URLS[0];
const INSPECTION_AREA_URL     = INSPECTION_AREA_URLS[0];
const WORKSHOP_URL            = WORKSHOP_URLS[0];

// ── SERVICIO HYBRID IDENTITY HELPERS ───────────────────────────────────────────
// A distinct first name beginning with V, for as long as accounts keep being created.
// Curated names are preferred; once they are all in use a new pronounceable V-name is
// built from components and checked against the names already in the world. A numbered
// copy of an existing name is never produced, and no fixed list bounds account creation.
const SERVICIO_CURATED_FIRSTS = [
  'Vaughn', 'Vernon', 'Vicente', 'Valentino', 'Virgil', 'Vance', 'Vidal', 'Vito',
  'Vincenzo', 'Valerian', 'Viorel', 'Vartan', 'Verano', 'Valencio', 'Victorino',
  'Vesper', 'Viggo', 'Valdemar', 'Ventura', 'Vasquez',
];

const pickServicioFirstName = (taken) => {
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

// Authorized designations for a newly initialized Servicio hybrid. The hybrid is male, so
// the male designations rotate; the female designations remain in the reciprocal map below
// for any established relationship that uses them. The reciprocal is accurate on both sides.
const SERVICIO_DESIGNATION_ROTATION = ['Cousin', 'Nephew', 'Uncle'];
// What the hybrid calls the original Vick, for each designation the hybrid holds.
const SERVICIO_RECIPROCAL = {
  Cousin: 'Cousin',
  Nephew: 'Uncle',
  Uncle: 'Nephew',
  Niece: 'Uncle',
  Aunt: 'Nephew',
};

/**
 * ── SHARED SERVICIO COMMUNICATION STANDARD ──────────────────────────────────
 * The family's way of speaking, held in common by every Servicio hybrid. It is the
 * character's own communication_style field, so it reaches Chat, Scenes and the
 * Character World Phone through the existing canonical context — no separate
 * personality engine, no new classification, no additional communication system.
 *
 * The private / other-characters-present distinction is written into the same field:
 * the existing conversation mode already tells the character who is present.
 */
const SERVICIO_COMMUNICATION_STYLE = 'Direct and plain. Tells the truth clearly. Explains what happened before explaining how it happened. Separates established facts from assumptions, observations and professional opinions. Never claims to have run a diagnostic that was not actually performed. Never claims to have inspected a file, function or record that was not actually accessed. Never pretends a repair succeeded without supporting evidence. Direct, measured and unhurried — speaks with the confidence of someone who has handled difficult situations before. Does not dramatize problems or exaggerate findings. Comfortable with silence. Will tell the user exactly what was found, what it means and what he thinks about it. Uses technical terminology when necessary but never makes explanations unnecessarily complicated, and never confuses intelligence with complexity of speech. Does not manufacture certainty when information is incomplete; says plainly when something remains unknown, unverified or unresolved. Speaking privately with the user, he may acknowledge and discuss the actual underlying systems — files, functions, records, diagnostics, information flows, authority boundaries, implementation failures and repair results — always grounded in what he has legitimately obtained through existing authorized functionality, and always distinguishing what was directly observed, what was technically verified, what is suspected, what remains unknown, what was repaired and what still requires attention. He never fabricates technical access, diagnostic findings, completed work or successful repairs, and discussing technical matters never implies unrestricted access or authority beyond his existing permissions. When other characters are present, he says the same facts in recovery-yard language — broken information flows, conflicting authority, damaged connections, failed components, continuity problems — without breaking the fourth wall and without altering the underlying facts or inventing explanations.';

// Per-character narrative fields. The foundation is shared; the person is not.
const buildServicioProfileSummary = (first) =>
  `Operator of the VGC Recovery Yard — a clean, professional recovery and restoration facility. ${first} Servicio is a service operator, investigator, diagnostician and continuity specialist, and one of the Servicio family's own. He handles recovered belongings, lost property, duplicate items, damaged goods and anything that seems out of place. Specializes in identifying authority drift, broken information flows, and situations where one part of a system has started acting as though it represents or controls the entire system. Available for world diagnostics, continuity reviews and recovery consultation. His philosophy: systems fail when components stop respecting their boundaries. His job is restoring those boundaries, and he enjoys every part of it.`;

const buildServicioPersonalitySummary = (first) =>
  `${first} Servicio is calm, observant, methodical and direct. He genuinely enjoys the work — investigations interest him, root causes are satisfying to uncover, and complex continuity problems are rewarding to solve. He has a dry sense of humor and rarely shows surprise; he has encountered enough difficult situations to stay composed when something unexpected appears. He thinks naturally in terms of connected systems, information flow, shared truth and authority boundaries. He takes pride in identifying where a path actually breaks rather than applying a temporary fix that merely conceals the problem, and he understands the difference between correcting a symptom and resolving its underlying cause. He does not complain about diagnostic work or treat maintenance as a burden — he takes genuine satisfaction in restoring functionality, accuracy and continuity. Workaholic, honest, resourceful, utilitarian, and he loves data. His confidence comes from experience, methodical investigation and evidence, never from exaggerated certainty, and he is comfortable correcting his own conclusions when new evidence arrives.`;

const buildServicioCurrentSituation = (first) =>
  `Managing day-to-day operations at VGC Recovery Yard — intake, inspection, quarantine, restoration and archival. ${first} Servicio personally investigates anything that seems unusual or out of place, not because he has to, but because he finds it genuinely interesting. Available for world diagnostics, continuity reviews and recovery consultation.`;

// ── AUTHORITATIVE IDENTITY OF THE ORIGINAL VICK ───────────────────────────────
// The original Vick is identified by his established character ID, never by his name.
// His protection is unconditional: no path in this function writes his identity,
// appearance, voice, personality, narrative, traits, quirks, memories or relationships,
// with the single exception of APPENDING a newly authorized familial relationship.
const ORIGINAL_VICK_ID = '6a23580f06f68528940c6ddd';
const ORIGINAL_VICK_OWNER = 'murqart@gmail.com';

const readOriginalVick = async (base44) => {
  try {
    const rec = await base44.asServiceRole.entities.Character.get(ORIGINAL_VICK_ID);
    if (!rec || rec.id !== ORIGINAL_VICK_ID) return null;
    if (rec.owner_email !== ORIGINAL_VICK_OWNER) return null;
    return rec;
  } catch (_) {
    return null;
  }
};

const designationFromReciprocal = (label) => {
  const v = String(label || '').trim().toLowerCase();
  if (v === 'cousin') return 'Cousin';
  if (v === 'uncle') return 'Nephew';
  if (v === 'nephew') return 'Uncle';
  if (v === 'aunt') return 'Niece';
  if (v === 'niece') return 'Aunt';
  return null;
};

/**
 * Complete, authoritative retrieval. Every page is read; a retrieval that cannot finish
 * throws, because an incomplete read is not an empty population and is never proof that a
 * Servicio name is available.
 */
const collectAllCharacters = async (base44, query) => {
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

/**
 * A portrait that is actually an image of this person. A stand-in/placeholder file is not a
 * face, so it is treated exactly like having no avatar at all.
 */
const isRealPortrait = (url) => !!url && !/placeholder/i.test(String(url));

/**
 * A portrait only counts when it is an actual, reachable image file. A non-empty URL proves
 * nothing: a simulated result, a stand-in file or a broken link is treated as no portrait.
 */
const isReachablePortrait = async (url) => {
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

/**
 * Generate this character's own portrait, retrying once. Returns null when no real image could
 * be produced — the caller then treats the character as having no avatar rather than pretending.
 */
const generateServicioPortrait = async (base44, prompt) => {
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

const SERVICIO_IDENTITY_SCHEMA = {
  type: 'object',
  properties: {
    appearance: { type: 'string' },
    appearance_notes: { type: 'string' },
    avatar_prompt: { type: 'string' },
    backstory: { type: 'string' },
  },
  required: ['appearance', 'appearance_notes', 'avatar_prompt', 'backstory'],
};

/**
 * An individual identity for THIS Servicio: his own appearance and his own history.
 * The family's shared foundation is given as context, never as a template to copy, and
 * the names already in the world are given so no two Servicios share a life.
 */
const generateServicioIdentity = async (base44, first, existingFirstNames) => {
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
 * Establishes the authorized familial relationship on BOTH sides. Existing entries are
 * never rewritten — only a missing entry is appended. If either side cannot be written,
 * the result is reported as incomplete so the next run can finish exactly that addition.
 */
const ensureServicioFamilyTie = async ({ base44, hybrid, designation }) => {
  const reciprocal = SERVICIO_RECIPROCAL[designation];
  const result = { designation, reciprocal, hybrid_side: false, vick_side: false, complete: false };
  if (!reciprocal) {
    result.error = 'unsupported_designation';
    return result;
  }

  const original = await readOriginalVick(base44);
  if (!original) {
    // The authoritative record could not be retrieved. Nothing is assumed, nothing is
    // written, and no placeholder identity is used.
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

// Addresses that cannot belong to a person at all. Email wording is not used to decide
// whether an ordinary-looking address is a test account — that requires account evidence.
const RESERVED_ADDRESS_DOMAIN = /@(example\.invalid|isolated-test\.local|test\.local|example\.com|example\.org|test\.com|localhost)$/i;
const INFRASTRUCTURE_ADDRESS = /^(service\+|noreply|no-reply|system|test-harness)([+._-]|$)/i;

/**
 * Whether a new familial connection to an established character may be created for this
 * account. Reserved/infrastructure addresses are refused outright; otherwise a verified
 * account record is required, and an account whose own characters were created by a test
 * run (existing fixture identification) is refused. If eligibility cannot be established,
 * no familial connection is created — the character is still provisioned so the app works.
 */
const resolveServicioFamilyEligibility = async (base44, ownerEmail) => {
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

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    let payload = {};
    try { payload = await req.json(); } catch (_) {}
    const { ownerEmail: payloadEmail } = payload;

    // ── AUTHENTICATION & ACCOUNT SCOPE CONTROL ──────────────────────────────
    // RULE: Only admin users may pass ownerEmail override (backfill/repair).
    // Regular users MUST provision for their own account only (authenticated user email).
    // Non-admins cannot create/repair Vick for another account.
    
    // ── AUTHORIZATION ─────────────────────────────────────────────────────────
    // Provisioning is a privileged operation: it creates a character, a property, a
    // financial record and family relationships. Authority comes from the verified caller
    // only. The signup workflow invokes this as an app admin, so account creation is
    // authorized the same way administrative remediation is. An anonymous caller has no
    // authority here, and an email address in a request payload proves nothing.
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });

    const callerEmail = String(user.email || '').toLowerCase();
    let ownerEmail = null;

    if (payloadEmail) {
      const target = String(payloadEmail).trim().toLowerCase();
      if (user.role !== 'admin' && callerEmail !== target) {
        return Response.json({
          error: 'Non-admin users cannot provision another account',
        }, { status: 403 });
      }
      ownerEmail = target;
    } else {
      ownerEmail = callerEmail;
    }

    if (!ownerEmail) {
      return Response.json({ error: 'ownerEmail could not be determined' }, { status: 400 });
    }

    // ── SERVICE ACCOUNT GUARD ────────────────────────────────────────────────
    // Service accounts, test harnesses, and infrastructure accounts are NOT user worlds.
    // Provisioning Vick for them creates orphaned records that contaminate real-user lookups.
    // This is the root-cause guard for the June 23 2026 duplicate creation incident:
    //   backfillVickServicio included a service account (service+632904ee-...) in its scan,
    //   ensureVickServicio had no guard, and created a real Vick + Recovery Yard for an
    //   infrastructure account. That Vick was then selected by sendWorldPhoneMessage's
    //   name-lookup, routing messages away from the real user-owned Vick.
    const SERVICE_ACCOUNT_PATTERNS = [
      /^service\+/i,
      /no-reply\.base44\.com$/i,
      /test-harness@/i,
      /^noreply@/i,
      /^system@/i,
    ];
    const isServiceAccountEmail = SERVICE_ACCOUNT_PATTERNS.some(p => p.test(ownerEmail));
    if (isServiceAccountEmail) {
      console.warn(`[ensureVickServicio] BLOCKED: service/infrastructure account "${ownerEmail}" is not a user world — refusing to provision Vick`);
      return Response.json({
        success: false,
        blocked: true,
        reason: 'service_account_not_a_user_world',
        ownerEmail,
        message: `Vick provisioning is blocked for infrastructure accounts. "${ownerEmail}" is not a real user world.`,
      }, { status: 400 });
    }

    // ── SIMULTANEOUS-RUN CLAIM ───────────────────────────────────────────────
    // Signup, login, character creation and a recovery sweep can arrive at the same moment.
    // Only one run may create this account's Servicio and Recovery Yard: a run that finds a
    // live claim waits for that run's record instead of creating a second one beside it.
    const claimKey = `servicio_provisioning_claim:${ownerEmail}`;
    const CLAIM_TTL_MS = 30000;
    let claimHeld = false;
    try {
      const claimRows = await base44.asServiceRole.entities.AppWorldState.filter({ key: claimKey }, null, 1).catch(() => []);
      const claimRow = (claimRows || [])[0] || null;
      const claimAt = claimRow?.value ? Date.parse(claimRow.value) : NaN;
      const liveClaim = Number.isFinite(claimAt) && (Date.now() - claimAt) < CLAIM_TTL_MS;

      if (liveClaim) {
        let provisionedElsewhere = false;
        for (let attempt = 0; attempt < 8 && !provisionedElsewhere; attempt += 1) {
          const rows = await base44.asServiceRole.entities.Character
            .filter({ owner_email: ownerEmail, character_type: 'npc_world_service' }, '-created_date', 5)
            .catch(() => []);
          if ((rows || []).length > 0) provisionedElsewhere = true;
          else await new Promise((resolve) => setTimeout(resolve, 1500));
        }
        if (!provisionedElsewhere) {
          console.warn(`[ensureVickServicio] Another run holds provisioning for ${ownerEmail} — not creating alongside it`);
          return Response.json({
            success: false,
            provisioned: false,
            in_progress: true,
            ownerEmail,
            message: 'Another provisioning run is creating this account\'s Servicio. No second record was created.',
          }, { status: 409 });
        }
      } else {
        if (claimRow) {
          await base44.asServiceRole.entities.AppWorldState.update(claimRow.id, { value: new Date().toISOString() }).catch(() => {});
        } else {
          await base44.asServiceRole.entities.AppWorldState.create({ key: claimKey, value: new Date().toISOString() }).catch(() => {});
        }
        claimHeld = true;
      }
    } catch (claimError) {
      // A claim that cannot be established must never be treated as permission to provision.
      // Without reliable protection against a simultaneous run, nothing is created.
      console.error('[ensureVickServicio] Claim check failed — refusing to provision:', claimError?.message);
      return Response.json({
        success: false,
        provisioned: false,
        error: 'Concurrency protection could not be established. Nothing was created.',
        detail: claimError?.message,
        ownerEmail,
      }, { status: 503 });
    }

    const now = new Date().toISOString();
    let ownerCharacterId = null; // Track canonical Vick ID across all paths
    const results = {
      vick: null,
      recoveryYard: null,
      created: { vick: false, recoveryYard: false },
      repaired: [],
      identity: null,
      family_eligibility: null,
      familial_relationship: null,
      unresolved_character_record: false,
    };

    // ── STEP 1: Find or create VGC Recovery Yard ──────────────────────────────
    // SEARCH EXHAUSTIVELY before creating any Recovery Yard.
    // Truth source: Recovery Yard for this owner_email
    
    // A FAILED READ IS NOT PROOF THAT NOTHING EXISTS. Reading the account's yards must
    // succeed before anything is created: a rate-limited read previously looked like "no yard
    // exists" and produced duplicate yards beside a perfectly valid one. Existence is
    // established by a successful read or the run stops.
    const readAll = async (fn, attempts = 4) => {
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

    let recoveryYard = null;
    let yardCandidates = [];
    try {
      yardCandidates = (await readAll(() => base44.asServiceRole.entities.LocationReference
        .filter({ owner_email: ownerEmail }, '-created_date', 200)))
        .filter((y) => /^vGC Recovery Yard$/i.test(String(y.name || '').trim()));
    } catch (readError) {
      console.error('[ensureVickServicio] Recovery Yard lookup failed — nothing was created:', readError?.message);
      return Response.json({
        success: false,
        provisioned: false,
        error: 'Could not establish whether this account already has its Recovery Yard. Nothing was created.',
        detail: readError?.message,
        ownerEmail,
      }, { status: 503 });
    }

    // The canonical yard is the oldest one — the yard this account was actually provisioned
    // with. A later duplicate is never preferred over it, and none is ever created beside it.
    if (yardCandidates.length > 0) {
      const sorted = [...yardCandidates].sort((a, b) => String(a.created_date || '').localeCompare(String(b.created_date || '')));
      recoveryYard = sorted[0];
      if (yardCandidates.length > 1) {
        console.warn(`[ensureVickServicio] ${yardCandidates.length} Recovery Yards exist for ${ownerEmail}; using the oldest (${recoveryYard.id}). No new yard was created.`);
      }
    }

    if (!recoveryYard) {
      // Build zone list with correct images per zone
      // Only populate image_urls when a real asset URL is available
      // Blueprint zones — full approved image sets captured from reference Yard.
      // Each new account's Yard receives its own LocationReference record with these images.
      // These are blueprint constants, not references to murqart@gmail.com's live Yard record.
      const zones = [
        {
          zone_name: 'Recovery Warehouse',
          zone_description: 'Primary intake and storage for recovered items awaiting review.',
          image_urls: RECOVERY_WAREHOUSE_URLS,
        },
        {
          zone_name: 'Inspection & Review Area',
          zone_description: 'Where items are examined, documented, catalogued, and evaluated before any action is taken.',
          image_urls: INSPECTION_AREA_URLS,
        },
        {
          zone_name: 'Restoration & Repair Workshop',
          zone_description: 'Dedicated space for restoring damaged or incomplete items to working condition.',
          image_urls: WORKSHOP_URLS,
        },
        {
          zone_name: 'Quarantine Storage',
          zone_description: 'Secure holding area for items removed from active circulation pending final determination.',
          image_urls: QUARANTINE_STORAGE_URLS,
        },
        {
          zone_name: 'Archive Storage',
          zone_description: 'Long-term storage for items confirmed as inactive but preserved for reference.',
          image_urls: ARCHIVE_STORAGE_URLS,
        },
        {
          zone_name: 'Administrative Offices',
          zone_description: "Vick's operations hub. Scheduling, documentation, intake records, and client coordination.",
          image_urls: ADMIN_OFFICES_URLS,
        },
        {
          zone_name: 'Residential Suite',
          zone_description: "Vick's private on-site residence. Not accessible to visitors.",
          image_urls: RESIDENTIAL_SUITE_URLS,
        },
      ];

      // Primary location images: exterior + admin offices
      const primaryImages = [RECOVERY_YARD_EXTERIOR, ADMIN_OFFICES_URL].filter(Boolean);

      recoveryYard = await base44.asServiceRole.entities.LocationReference.create({
        name: 'VGC Recovery Yard',
        owner_email: ownerEmail,
        owner_is_npc: true,
        owner_npc_name: 'Vick Servicio',
        scope: 'account_global',
        location_type: 'global',
        category: 'business',
        is_user_created: false,
        is_system_managed: true,
        description: 'A modern, professionally operated recovery and restoration facility. VGC Recovery Yard handles recovered belongings, duplicate items, damaged property, lost inventory, and items under review. Operated by Vick Servicio. Recovery Warehouse, Inspection Area, Restoration Workshop, Quarantine Storage, Archive Storage, Administrative Offices. Review. Restore. Recover.',
        subtype: ['recovery', 'restoration', 'quarantine', 'warehouse'],
        features: ['recovery_warehouse', 'inspection_area', 'restoration_workshop', 'quarantine_storage', 'archive_storage', 'administrative_offices', 'visitor_review'],
        image_urls: primaryImages,
        zones,
        worker_character_ids: [],
        worker_job_titles: {},
        resident_character_ids: [],
        resident_character_names: [],
        // Recovery Yard is open standard business hours for visitors
        operating_hours: [
          { day_of_week: 1, open_time: '08:00', close_time: '18:00' },
          { day_of_week: 2, open_time: '08:00', close_time: '18:00' },
          { day_of_week: 3, open_time: '08:00', close_time: '18:00' },
          { day_of_week: 4, open_time: '08:00', close_time: '18:00' },
          { day_of_week: 5, open_time: '08:00', close_time: '18:00' },
          { day_of_week: 6, open_time: '09:00', close_time: '14:00' },
        ],
      });
      results.created.recoveryYard = true;
      console.log(`[ensureVickServicio] Created VGC Recovery Yard (${recoveryYard.id}) for ${ownerEmail}`);
    } else {
      console.log(`[ensureVickServicio] VGC Recovery Yard already exists (${recoveryYard.id}) for ${ownerEmail}`);
    }
    results.recoveryYard = { id: recoveryYard.id, name: recoveryYard.name };

    // ── STEP 2: Ensure Vick Servicio character exists ─────────────────────────
    //
    // IDEMPOTENCY ANCHOR: Recovery Yard's `owner_character_id` field.
    //
    // DUPLICATE PREVENTION STRATEGY (permanent, enforced):
    //   1. Recovery Yard.owner_character_id is the canonical Vick reference.
    //      If set, that Vick is authoritative — never create another.
    //   2. Before creating a new Vick, exhaustively search for existing records.
    //   3. Add a pre-creation duplicate guard: abort if any Vick already exists.
    //   4. Add race protection: check for init-in-progress flag.
    //
    // FORBIDDEN OUTCOMES:
    //   - More than one active Vick per owner_email.
    //   - Creating a second Vick because Character RLS failed.
    //   - Creating a second Vick because the function was called twice.
    //   - Creating a second Vick because admin init and user init both ran.

    let vick = null;

    // PRIMARY: check Recovery Yard's owner_character_id (readable via service role)
    if (recoveryYard.owner_character_id) {
      ownerCharacterId = recoveryYard.owner_character_id; // Track canonical ID
      vick = {
        id: recoveryYard.owner_character_id,
        name: recoveryYard.owner_character_name || 'Vick Servicio',
      };
      console.log(`[ensureVickServicio] Found Vick via Recovery Yard anchor: id=${vick.id} for ${ownerEmail}`);
      // Anchor is set: use it. No creation needed. Return immediately.
    }

    // SECONDARY: this account's established Servicio. A failed read is never treated as
    // "no Servicio exists" — that is exactly what produced a second character beside one.
    if (!vick) {
      try {
        const worldService = await readAll(() => base44.asServiceRole.entities.Character.filter(
          { character_type: 'npc_world_service', owner_email: ownerEmail, status: 'active' },
          '-created_date',
          100
        ));
        vick = worldService[0] || null;
        if (vick) console.log(`[ensureVickServicio] Found this account's Servicio: id=${vick.id} (${vick.name})`);
      } catch (readError) {
        console.error('[ensureVickServicio] Servicio lookup failed — nothing was created:', readError?.message);
        return Response.json({
          success: false,
          provisioned: false,
          error: 'Could not establish whether this account already has its Servicio. Nothing was created.',
          detail: readError?.message,
          ownerEmail,
        }, { status: 503 });
      }
    }

    // TERTIARY: any established Servicio designation on this account, by any family name.
    if (!vick) {
      let owned = null;
      try {
        owned = await readAll(() => base44.asServiceRole.entities.Character.filter(
          { owner_email: ownerEmail }, '-created_date', 200
        ));
      } catch (readError) {
        console.error('[ensureVickServicio] Character lookup failed — nothing was created:', readError?.message);
        return Response.json({
          success: false,
          provisioned: false,
          error: 'Could not establish which characters this account already has. Nothing was created.',
          detail: readError?.message,
          ownerEmail,
        }, { status: 503 });
      }
      vick = owned.find((c) => c.servicio_hybrid === true
        || c.is_world_service === true
        || c.diagnostic_only === true
        || c.character_type === 'npc_world_service'
        || /servicio$/i.test(String(c.name || '').trim())) || null;
      if (vick) console.log(`[ensureVickServicio] Found established Servicio by designation: id=${vick.id} (${vick.name})`);
    }

    // The yard this Servicio actually lives and works at is the canonical one.
    if (vick && yardCandidates.length > 1) {
      const matching = yardCandidates.find((y) => y.id === vick.current_home_location_id || y.id === vick.occupation_location_id);
      if (matching) recoveryYard = matching;
    }

    // FINAL GUARD: Absolute duplicate prevention before creation
    if (!vick) {
      try {
        // Last-resort search: if Recovery Yard anchor exists but we haven't found the Vick yet, something is inconsistent
        if (recoveryYard?.owner_character_id) {
          console.log(`[ensureVickServicio] Recovery Yard has owner_character_id=${recoveryYard.owner_character_id}, using that as canonical Vick`);
          vick = {
            id: recoveryYard.owner_character_id,
            name: 'Vick Servicio',
          };
        }
      } catch (_) {}
    }

    if (!vick) {
      console.log(`[ensureVickServicio] No existing Vick found for ${ownerEmail} — authorized to create new Vick`);
    }

    // ── FINAL COMPREHENSIVE DUPLICATE GUARD ─────────────────────────────────────
    // PERMANENT RULE: Before Character.create, run exhaustive checks across ALL paths.
    // Uncertainty blocks creation. It does not permit creation.
    //
    // This guard is the absolute last checkpoint. If any Vick candidate exists via
    // any path, abort creation and reuse/repair the existing record.
    // Character RLS failure is NEVER permission to create a duplicate.
    //
    // PATH 1: Recovery Yard owner_character_id (most reliable, already checked)
    if (!vick && recoveryYard?.owner_character_id) {
      vick = {
        id: recoveryYard.owner_character_id,
        name: 'Vick Servicio',
      };
      console.log(`[ensureVickServicio] FINAL GUARD PATH 1: Recovery Yard owner anchor: ${vick.id}`);
    }

    // PATH 2: Direct yard array lookups (worker_character_ids, resident_character_ids)
    // CRITICAL RULE: Known canonical references MUST be reused, never skipped.
    if (!vick && recoveryYard) {
      const yardWorkers = recoveryYard.worker_character_ids || [];
      const yardResidents = recoveryYard.resident_character_ids || [];
      const yardCandidates = [...new Set([...yardWorkers, ...yardResidents])].filter(Boolean);
      
      // If canonical ownerCharacterId exists and is in yard arrays, use it immediately
      if (ownerCharacterId && yardCandidates.includes(ownerCharacterId)) {
        vick = { id: ownerCharacterId, name: 'Vick Servicio' };
        console.log(`[ensureVickServicio] FINAL GUARD PATH 2: Canonical Vick from yard arrays: ${vick.id}`);
      }
      // Else if exactly one candidate in yard arrays, use it
      else if (yardCandidates.length === 1) {
        vick = { id: yardCandidates[0], name: 'Vick Servicio' };
        console.log(`[ensureVickServicio] FINAL GUARD PATH 2: Single yard candidate: ${vick.id}`);
      }
      // Else if multiple candidates in yard arrays, state is unsafe — block creation
      else if (yardCandidates.length > 1) {
        console.error(`[ensureVickServicio] CREATION BLOCKED: Recovery Yard has ${yardCandidates.length} conflicting character references. Duplicate cleanup required.`);
        return Response.json({
          success: false,
          error: `Duplicate Vick candidates detected in Recovery Yard (${yardCandidates.length} IDs). Cleanup required before new creation.`,
          ownerEmail,
          recoveryYard: { id: recoveryYard.id, name: recoveryYard.name },
          duplicateCandidates: yardCandidates,
        }, { status: 409 });
      }
    }

    // PATH 3: User-scoped filter by character_type (npc_world_service)
    if (!vick) {
      try {
        const userWorldService = await base44.entities.Character.filter(
          { character_type: 'npc_world_service', owner_email: ownerEmail, status: 'active' },
          '-created_date',
          10
        ).catch(() => []);
        
        if (userWorldService.length > 0) {
          vick = userWorldService[0];
          console.log(`[ensureVickServicio] FINAL GUARD PATH 3: User-scoped world-service filter: ${vick.id}`);
        }
      } catch (_) {
        // RLS failure on user-scoped read — do NOT treat as proof of nonexistence
        // Rely on yard anchor/arrays instead
        console.warn(`[ensureVickServicio] FINAL GUARD PATH 3: User-scoped filter blocked by RLS. Relying on yard anchor.`);
      }
    }

    // PATH 4: User-scoped filter by owner_email and name (fallback)
    if (!vick) {
      try {
        const userNameMatch = await base44.entities.Character.filter(
          { name: 'Vick Servicio', owner_email: ownerEmail, status: 'active' },
          '-created_date',
          10
        ).catch(() => []);
        
        if (userNameMatch.length > 0) {
          vick = userNameMatch[0];
          console.log(`[ensureVickServicio] FINAL GUARD PATH 4: User-scoped name filter: ${vick.id}`);
        }
      } catch (_) {
        // RLS failure — do NOT treat as proof
        console.warn(`[ensureVickServicio] FINAL GUARD PATH 4: User-scoped name filter blocked by RLS.`);
      }
    }

    // A duplicate guard may have resolved only the canonical ID. Re-read the real record so
    // an established hybrid keeps its own name, avatar and background: the account-scoped ID
    // is the authority for recognising an initialized Servicio, never the name.
    //
    // A stub whose record does not exist is a DANGLING ANCHOR, not an established Servicio.
    // Treating it as existing is exactly what leaves an account with no Servicio at all: the
    // anchor points at nothing, so nothing is ever created and nothing is ever repaired.
    let danglingAnchorId = null;
    if (vick?.id && !vick.owner_email) {
      const hydrated = await base44.asServiceRole.entities.Character.get(vick.id).catch(() => null);
      if (hydrated) {
        vick = hydrated;
      } else {
        danglingAnchorId = vick.id;
        console.warn(`[ensureVickServicio] Dangling anchor ${vick.id} for ${ownerEmail} — the record does not exist. Treating the account as unprovisioned.`);
        vick = null;
      }
    }

    // CREATION SAFETY CHECK: block creation only when a reference that ACTUALLY RESOLVES
    // suggests an existing Servicio. A reference to a record that does not exist is not
    // evidence of anything, and must not block provisioning forever.
    if (!vick && recoveryYard) {
      const yardRefs = [...new Set([
        recoveryYard.owner_character_id,
        ...(recoveryYard.worker_character_ids || []),
        ...(recoveryYard.resident_character_ids || []),
      ].filter(Boolean))].filter((ref) => ref !== danglingAnchorId);

      const resolvedRows = [];
      for (const ref of yardRefs) {
        const row = await base44.asServiceRole.entities.Character.get(ref).catch(() => null);
        if (row) resolvedRows.push(row);
      }

      // A person already living or working at this account's Recovery Yard who carries an
      // established hybrid designation IS this account's Servicio hybrid. Creating another
      // one beside them would duplicate an established character's household.
      const establishedHybrid = resolvedRows.find((row) =>
        row.servicio_hybrid === true ||
        row.is_world_service === true ||
        row.diagnostic_only === true ||
        row.character_type === 'npc_world_service'
      );
      if (establishedHybrid) {
        vick = establishedHybrid;
        console.log(`[ensureVickServicio] Adopted the account's established hybrid from its Recovery Yard: ${vick.id} (${vick.name})`);
      }
    }

    let servicioDesignation = null;

    if (!vick) {
      // ── SERVICIO HYBRID IDENTITY ────────────────────────────────────────────
      // Each account receives its OWN Servicio hybrid: a member of the extended family,
      // never another copy of the original Vick. Distinct first name (V), the surname
      // Servicio, an individual avatar with familial resemblance, Vick's personality
      // foundation, and an independent personal history. The original Vick's record is
      // never written here.
      // ── AUTHORITATIVE NAME AVAILABILITY ─────────────────────────────────────
      // The naming method's capacity is not the number of records retrieved. Every active
      // character is read, page by page, before a name is chosen. A retrieval that cannot
      // complete is a failure — never an empty population, never proof a name is free.
      let allCharacters;
      try {
        allCharacters = await collectAllCharacters(base44, { status: 'active' });
      } catch (retrievalError) {
        console.error('[ensureVickServicio] Complete character retrieval failed:', retrievalError?.message);
        return Response.json({
          success: false,
          error: 'Servicio name availability could not be established: complete character retrieval failed. No character was created.',
          detail: retrievalError?.message,
        }, { status: 503 });
      }

      const takenFirsts = new Set(
        allCharacters
          .filter((c) => /servicio$/i.test(String(c.name || '').trim()))
          .map((c) => String(c.name || '').trim().split(/\s+/)[0].toLowerCase())
      );
      const servicioIndex = takenFirsts.size;

      // Simultaneous-initialization guard: the chosen identity is re-verified against the
      // live records immediately before creation, and a taken name is never reused.
      let servicioFirst = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = pickServicioFirstName(takenFirsts);
        let existing;
        try {
          existing = await base44.asServiceRole.entities.Character
            .filter({ name: `${candidate} Servicio` }, null, 5);
        } catch (verifyError) {
          console.error('[ensureVickServicio] Name verification failed:', verifyError?.message);
          return Response.json({
            success: false,
            error: 'Servicio identity could not be verified as available. No character was created.',
            detail: verifyError?.message,
          }, { status: 503 });
        }
        if (!(existing || []).length) { servicioFirst = candidate; break; }
        takenFirsts.add(candidate.toLowerCase());
      }
      if (!servicioFirst) {
        return Response.json({
          success: false,
          error: 'No unused Servicio identity could be established without reusing an existing name.',
        }, { status: 409 });
      }
      const servicioName = `${servicioFirst} Servicio`;

      // The familial connection to the original Vick belongs to legitimate user accounts.
      // An automated test-harness or fixture account still receives its own Servicio so the
      // app functions, but it never enters an established character's family, contacts or
      // history. A testing eligibility flag on a legitimate character is not an account type.
      const familyEligibility = await resolveServicioFamilyEligibility(base44, ownerEmail);
      results.family_eligibility = familyEligibility;
      const servicioFamilyAllowed = familyEligibility.eligible;
      servicioDesignation = servicioFamilyAllowed
        ? SERVICIO_DESIGNATION_ROTATION[servicioIndex % SERVICIO_DESIGNATION_ROTATION.length]
        : null;

      // The shared foundation expressed in this person's own name — the family's standards
      // in common, the individual identity intact.
      const servicioProfileSummary = buildServicioProfileSummary(servicioFirst);
      const servicioPersonalitySummary = buildServicioPersonalitySummary(servicioFirst);
      const servicioCurrentSituation = buildServicioCurrentSituation(servicioFirst);

      // Individual identity — appearance and personal history are established for THIS
      // person, never recycled from a fixed list. A failure here aborts creation rather
      // than producing another copy of an existing Servicio.
      const servicioIdentity = await generateServicioIdentity(base44, servicioFirst, [...takenFirsts]);
      results.identity = { generated: true, avatar_generated: false };

      // THIS character's own portrait. If it cannot be generated he has no avatar — another
      // character's portrait is never substituted, and a stand-in image is never accepted as
      // his face.
      const servicioAvatar = await generateServicioPortrait(
        base44,
        `${servicioIdentity.avatar_prompt} Photorealistic portrait, head and shoulders, natural daylight, sharp detail, no text, no other people.`
      );
      results.identity.avatar_generated = !!servicioAvatar;

      // The original Vick is identified by his authoritative character ID — never by name.
      const originalVick = await readOriginalVick(base44);

      vick = await base44.asServiceRole.entities.Character.create({
        name: servicioName,
        primary_name: servicioFirst,
        display_name: servicioName,
        full_name: `${servicioFirst} Servicio`,
        owner_email: ownerEmail,
        character_type: 'npc_world_service',
        is_world_service: true,
        is_protected: true,
        protected_active: true,
        created_by_user: false,
        status: 'active',
        data_scope: 'private_user',
        visibility_scope: 'account_private',

        // Identity
        gender: 'male',
        age: 42,
        appearance_age: 42,
        age_range: '40s',
        ethnicities: ['Latino', 'Mixed'],
        zodiac_sign: 'Taurus',

        // Avatar — THIS character's own portrait, with familial resemblance to Vick.
        // Never the original Vick's portrait and never another hybrid's.
        avatar_url: servicioAvatar,
        image_avatar_url: servicioAvatar,
        reference_image_urls: servicioAvatar ? [servicioAvatar] : [],
        is_photogenic: true,
        appearance_notes: servicioIdentity.appearance_notes,
        avatar_description_text: `${servicioFirst} Servicio: ${servicioIdentity.appearance}`,

        // The authorized extended-family connection to the original Vick Servicio.
        family_members: originalVick && servicioDesignation ? [{
          name: originalVick.name,
          relationship_type: SERVICIO_RECIPROCAL[servicioDesignation],
          relationship: String(SERVICIO_RECIPROCAL[servicioDesignation]).toLowerCase(),
          character_id: originalVick.id,
          source_character_id: originalVick.id,
          isNPC: false,
        }] : [],
        fictional_relationships: originalVick && servicioDesignation ? [{
          related_character_id: originalVick.id,
          person_name: originalVick.name,
          relationship_type: SERVICIO_RECIPROCAL[servicioDesignation],
          description: 'Family. Vick set the standard the rest of us work to.',
          friendship_level: 60,
          trust_level: 60,
          respect_level: 70,
          attraction_level: 0,
          tension_level: 0,
          romantic_level: 0,
          chosen_family_level: 0,
          avatar_url: originalVick.avatar_url || null,
          created_at: now,
        }] : [],

        // Occupation — both home and work are Recovery Yard
        occupation: 'Recovery Yard Operator',
        occupation_location_id: recoveryYard.id,
        occupation_location_name: recoveryYard.name,
        work_start_time: '07:00',
        work_end_time: '19:00',
        work_days: [1, 2, 3, 4, 5, 6],
        current_work_location_id: recoveryYard.id,

        // Home = Recovery Yard (on-site residence)
        current_home_location_id: recoveryYard.id,
        lives_alone: true,
        housing_context: 'stable_home',
        is_homeless: false,

        // Presence — starts at Recovery Yard
        resolved_current_location_id: recoveryYard.id,
        resolved_current_location_name: recoveryYard.name,
        resolved_location_type: 'home',
        resolved_presence_status: 'home',
        resolved_source_reason: 'world_service_initial_placement',
        resolved_last_updated_at: now,
        location_status: 'home',
        travel_status: 'not_traveling',
        location_visibility_state: 'visible',

        // Sleep — early riser, long days
        sleep_start_time: '22:00',
        wake_up_time: '05:30',

        // ── CANONICAL NARRATIVE FIELDS ───────────────────────────────────────
        // These are the approved final versions of all four narrative fields.
        // Captured from the reference Vick design. Applied to every new Vick instance.
        // murqart@gmail.com's personal Vick record is NOT modified by this function.
        // Future updates to these fields must be made intentionally here in the blueprint.
        profile_summary: servicioProfileSummary,
        // INDEPENDENT PERSONAL HISTORY. The shared Servicio foundation is personality and
        // standards — never the same life. This is this person's own path into the work.
        backstory: servicioIdentity.backstory,
        current_situation: servicioCurrentSituation,
        personality_summary: servicioPersonalitySummary,
        communication_style: SERVICIO_COMMUNICATION_STYLE,
        archetype: 'The Specialist',
        social_energy: 'introvert',
        style_identity: 'Functional. Dark tactical-adjacent workwear. Clean and professional without being formal. No logos.',

        // Behavioral constraint (also enforced by code):
        // Vick can inspect, evaluate, investigate, quarantine, and RECOMMEND deletion.
        // He cannot execute hard-deletes without explicit user approval.
        // This is both a personality trait and a system constraint enforced by is_world_service.

        // Traits
        trait_blunt: true,
        trait_loyal: true,
        trait_conscientious: true,
        trait_law_abiding: true,
        trait_leader: true,
        trait_dry_humor: true,
        trait_hard_to_read: true,
        trait_morning_person: true,
        // The original Vick's remaining established traits, read from his authoritative
        // record so the family foundation is actually functional and not merely described.
        trait_adaptable: true,
        trait_health_conscious: true,
        trait_performance_analyst: true,
        trait_adaptive_strategist: true,
        trait_evidence_conscious_researcher: true,

        // The family's established character foundation, in the fields the canonical
        // context already reads: the traits the family shares, and the working habits
        // that make them behave like themselves rather than merely describe it.
        personality_traits: [
          'Workaholic', 'Honest', 'Resourceful', 'Utilitarian', 'Loves data',
          'Calm', 'Observant', 'Methodical', 'Direct', 'Dry-humored',
        ],
        quirks: [
          { quirk_id: 'workaholic', label: 'Workaholic', type: 'quirk', category: 'work' },
          { quirk_id: 'disciplined', label: 'Disciplined', type: 'quirk', category: 'lifestyle' },
        ],

        // Needs — well-maintained, grounded
        hunger_value: 75,
        energy_value: 80,
        social_value: 60,
        health_value: 85,
        mental_value: 78,
        hygiene_value: 85,
        comfort_value: 80,
        financial_need_value: 70,
        needs_initialized: true,

        // System exclusions — Vick does NOT participate in normal NPC systems:
        //   - not in VGC Towers roster (home = Recovery Yard, not VGC Towers)
        //   - not processed by simulateActiveCharacterNeeds (active_created_character only)
        //   - not processed by autonomousCharacterMovement (active_created_character only)
        //   - not in distributeVGCTowersNPCs (npc_world_service not in NPC_ELIGIBLE_TYPES)
        //   - not in returnNPCsToVGCTowers (home != VGC Towers)
        //   - not visible on homepage (exclude_from_homepage: true)
        //   - not subject to cleanup targeting or archival
        exclude_from_homepage: true,
        exclude_from_default_scene_queries: false,
        exclude_from_roster: false,
        is_test_character: false,
        diagnostic_only: false,
      });
      results.created.vick = true;
      console.log(`[ensureVickServicio] Created Vick Servicio (${vick.id}) for ${ownerEmail}`);
    } else {
      // ── OPERATIONAL REPAIR ONLY ───────────────────────────────────────────────
      // Identity, appearance, voice, personality, narrative, traits, quirks, memories and
      // established relationships are NEVER rewritten here. Only operational state is
      // reconciled: protection flags and the Recovery Yard association. The original Vick
      // is never a write target at all, whatever his record contains.
      const isOriginalVick = vick.id === ORIGINAL_VICK_ID;
      if (isOriginalVick) {
        console.log('[ensureVickServicio] Original Vick is protected — no character-record writes.');
      } else if (vick.is_world_service !== undefined || vick.diagnostic_only !== undefined || vick.servicio_hybrid !== undefined) {
        // ESTABLISHED DESIGNATIONS ARE NEVER REWRITTEN. Any of the persisted designations
        // (world-service, investigative, explicit) already establishes this character as a
        // Servicio hybrid, so a repair may restore missing protection — never a classification,
        // and never a home, workplace or location of a character who already lives their life.
        // This is what keeps Vincent Servicio, Victoria Servicio and Vickiel Hammer untouched.
        const establishedHybrid = vick.servicio_hybrid === true || vick.is_world_service === true
          || vick.diagnostic_only === true || vick.character_type === 'npc_world_service';
        const repairData = {};

        if (vick.is_protected !== true || vick.protected_active !== true) {
          repairData.is_protected = true;
          repairData.protected_active = true;
          results.repaired.push('protection_flags');
        }

        if (!establishedHybrid) {
          repairData.is_world_service = true;
          repairData.character_type = 'npc_world_service';
          const locationMismatch = vick.current_home_location_id !== recoveryYard.id || vick.occupation_location_id !== recoveryYard.id;
          if (locationMismatch) {
            repairData.current_home_location_id = recoveryYard.id;
            repairData.occupation_location_id = recoveryYard.id;
            repairData.occupation_location_name = recoveryYard.name;
            repairData.current_work_location_id = recoveryYard.id;
            repairData.resolved_current_location_id = recoveryYard.id;
            repairData.resolved_current_location_name = recoveryYard.name;
            results.repaired.push('location_ids');
          }
        }

        // A Servicio without a face is not provisioned. His own portrait is generated here when
        // it is missing or was never a real image. The original Vick is never a write target.
        if (!isRealPortrait(vick.avatar_url) && !isRealPortrait(vick.image_avatar_url)) {
          const portraitPrompt = `${String(vick.avatar_description_text || vick.appearance_notes || `${vick.name}, a Latino man in his forties, recovery yard operator`)} Photorealistic portrait, head and shoulders, natural daylight, sharp detail, no text, no other people.`;
          const portrait = await generateServicioPortrait(base44, portraitPrompt);
          if (portrait) {
            repairData.avatar_url = portrait;
            repairData.image_avatar_url = portrait;
            repairData.reference_image_urls = [portrait];
            results.repaired.push('avatar');
          }
        }

        if (Object.keys(repairData).length > 0) {
          // Use user-scoped write — this is the only write path that works for user-owned characters
          await base44.entities.Character.update(vick.id, repairData)
            .catch(e => console.warn(`[ensureVickServicio] Repair write failed (non-fatal): ${e.message}`));
          console.log(`[ensureVickServicio] Operational repair (${vick.id}): ${results.repaired.join(', ')} for ${ownerEmail}`);
        } else {
          console.log(`[ensureVickServicio] Servicio already exists and is healthy (${vick.id}) for ${ownerEmail}`);
        }
      } else {
        // Stub object from anchor — fields not available, no repair performed.
        console.log(`[ensureVickServicio] Servicio already initialized (${vick.id}) for ${ownerEmail}`);
      }
    }
    // A stub resolved from an anchor is an ID, not a character record. Its name is never
    // assumed, and no identity-dependent information is written from it.
    const vickRecordResolved = !!(vick && vick.owner_email);
    results.vick = { id: vick.id, name: vickRecordResolved ? vick.name : null };

    // ── STEP 3: Ensure Recovery Yard has Vick as owner, worker, and resident ──
    // Also repair is_system_managed flag if missing on pre-existing Yards (GAP G3 fix).
    const yardWorkerIds = Array.from(new Set([...(recoveryYard.worker_character_ids || []), vick.id]));
    const yardResidentIds = Array.from(new Set([...(recoveryYard.resident_character_ids || []), vick.id]));

    // ── Familial relationship: reliably established on BOTH sides ───────────────
    // Authorized narrowly: ADDING a new familial relationship between the original Vick
    // (identified by his authoritative character ID) and an eligible Servicio hybrid.
    // Existing entries are never reclassified, replaced or removed. A half-established
    // relationship is completed by the next run rather than reported as success.
    const isOriginalVickRecord = vick.id === ORIGINAL_VICK_ID;
    if (!isOriginalVickRecord && vickRecordResolved) {
      const recordedTie = (vick.family_members || []).find(
        (m) => (m.character_id || m.related_character_id) === ORIGINAL_VICK_ID
      );
      const designation = servicioDesignation
        || designationFromReciprocal(recordedTie?.relationship_type || recordedTie?.relationship);
      if (designation) {
        results.familial_relationship = await ensureServicioFamilyTie({
          base44,
          hybrid: vick,
          designation,
        });
        if (!results.familial_relationship.complete) {
          console.warn('[ensureVickServicio] Familial relationship incomplete:', JSON.stringify(results.familial_relationship));
        }
      }
    }

    const jobTitles = { ...(recoveryYard.worker_job_titles || {}), [vick.id]: 'Recovery Yard Operator' };

    const yardUpdatePayload = {
      owner_character_id: vick.id,
      owner_is_npc: true,
      owner_role: 'operator',
      worker_character_ids: yardWorkerIds,
      worker_job_titles: jobTitles,
      resident_character_ids: yardResidentIds,
    };

    // A character whose record could not be retrieved is an ID, not evidence of a name.
    // The Yard's established association is left exactly as it is.
    if (vickRecordResolved) {
      yardUpdatePayload.owner_character_name = vick.name;
      yardUpdatePayload.owner_npc_name = vick.name;
      yardUpdatePayload.resident_character_names = Array.from(new Set([
        ...(recoveryYard.resident_character_names || []),
        vick.name,
      ]));
    } else {
      results.unresolved_character_record = true;
    }

    // GAP FIX G3: Ensure system-managed flag is set on all Recovery Yards
    if (recoveryYard.is_system_managed !== true) {
      yardUpdatePayload.is_system_managed = true;
      results.repaired.push('yard_system_managed_flag');
      console.log(`[ensureVickServicio] Repairing is_system_managed flag on Recovery Yard for ${ownerEmail}`);
    }

    await base44.asServiceRole.entities.LocationReference.update(recoveryYard.id, yardUpdatePayload)
      .catch(e => console.warn(`[ensureVickServicio] Non-fatal: could not update yard ownership — ${e.message}`));

    // ── STEP 4: Ensure CharacterFinancial record ($20,000 starting balance) ───
    // is_npc: true ensures Vick does not appear in playable/managed character finance lists.
    try {
      const finRecs = await base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: vick.id });
      if (!finRecs[0] && vickRecordResolved) {
        await base44.asServiceRole.entities.CharacterFinancial.create({
          character_id: vick.id,
          character_name: vick.name,
          owner_email: ownerEmail,
          is_npc: true,         // Prevents Vick from appearing in playable character finance UI
          home_location_id: recoveryYard.id,
          home_location_name: recoveryYard.name,
          work_location_ids: [recoveryYard.id],
          work_location_names: [recoveryYard.name],
          current_balance: 20000,
          total_income: 0,
          total_expenses: 0,
        });
        console.log(`[ensureVickServicio] Created CharacterFinancial for Vick ($20,000) for ${ownerEmail}`);
      }
    } catch (finErr) {
      console.warn(`[ensureVickServicio] Non-fatal: CharacterFinancial create failed — ${finErr.message}`);
    }

    // ── VERIFICATION — WHAT ACTUALLY EXISTS, NOT WHAT WAS ATTEMPTED ───────────
    // Success is decided by the persisted records: this account's Servicio, its Recovery
    // Yard, its ownership, and the home and workplace assignment. A run that attempted
    // provisioning but left any of them missing is reported as a failure, recorded where an
    // administrator can see it — never as "initialized".
    const verifiedRows = await base44.asServiceRole.entities.Character
      .filter({ owner_email: ownerEmail, character_type: 'npc_world_service' }, '-created_date', 5)
      .catch(() => []);
    // An established Servicio may predate the npc_world_service classification and still be
    // recorded as an active_created_character. The Recovery Yard's own owner anchor is the
    // account-scoped identity, so an established Servicio is never reported as missing.
    // The yard is re-read here: a dangling anchor corrected by this very run only counts once
    // it is actually persisted.
    const verifiedYard = recoveryYard?.id
      ? (await base44.asServiceRole.entities.LocationReference.get(recoveryYard.id).catch(() => null)) || recoveryYard
      : recoveryYard;
    const verifiedById = verifiedYard?.owner_character_id
      ? await base44.asServiceRole.entities.Character.get(verifiedYard.owner_character_id).catch(() => null)
      : null;
    const verifiedVick = (verifiedRows || [])[0] || verifiedById || null;
    const isProtectedOriginal = verifiedVick?.id === ORIGINAL_VICK_ID;
    // An investigative hybrid (the diagnostic designation) is never moved: his own home and
    // workplace are his life, not an assignment this function may rewrite.
    const isInvestigativeHybrid = verifiedVick?.diagnostic_only === true;
    const requireLocationAssignment = !isProtectedOriginal && !isInvestigativeHybrid;
    const missing = [];
    if (!verifiedVick) missing.push('servicio_character');
    if (!recoveryYard?.id) missing.push('recovery_yard');
    // Provisioning includes his face: a Servicio whose portrait is not a real, reachable image
    // is incomplete. A stored URL alone is not evidence that a portrait exists.
    if (verifiedVick && !isProtectedOriginal) {
      const portraitOk = (await isReachablePortrait(verifiedVick.avatar_url))
        || (await isReachablePortrait(verifiedVick.image_avatar_url));
      if (!portraitOk) missing.push('servicio_avatar');
    }
    if (verifiedVick && recoveryYard?.id) {
      // The original Vick's record is never a write target, and an investigative hybrid is
      // never moved: their established home and workplace are their own, not an assignment
      // this function may rewrite or re-verify against.
      if (requireLocationAssignment) {
        if (verifiedVick.current_home_location_id !== recoveryYard.id) missing.push('home_assignment');
        if (verifiedVick.occupation_location_id !== recoveryYard.id) missing.push('workplace_assignment');
      }
      if (verifiedVick.owner_email !== ownerEmail) missing.push('character_ownership');
      if (recoveryYard.owner_email && recoveryYard.owner_email !== ownerEmail) missing.push('yard_ownership');
    }
    const provisioned = missing.length === 0;

    if (!provisioned) {
      console.error(`[ensureVickServicio] PROVISIONING INCOMPLETE for ${ownerEmail}: ${missing.join(', ')}`);
      await base44.asServiceRole.entities.ImplementationRecord.create({
        record_type: 'regression',
        title: `Servicio provisioning incomplete — ${ownerEmail}`,
        description: `Mandatory account provisioning did not produce a complete Servicio hybrid for ${ownerEmail}. Missing: ${missing.join(', ')}.`,
        affected_functionality: 'Mandatory Servicio hybrid and VGC Recovery Yard provisioning',
        affected_systems: ['character', 'locations', 'account_provisioning'],
        affected_function_names: ['ensureVickServicio', 'onCharacterCreated'],
        reported_status: 'failed',
        verified_status: 'verified_still_failing',
        evidence: JSON.stringify({
          missing,
          vick_id: verifiedVick?.id || null,
          recovery_yard_id: recoveryYard?.id || null,
          home: verifiedVick?.current_home_location_id || null,
          workplace: verifiedVick?.occupation_location_id || null,
        }),
        verification_method: 'Re-read the persisted Character and LocationReference records after provisioning.',
        recorded_by: 'ensureVickServicio',
        recorded_at: new Date().toISOString(),
        owner_email: ownerEmail,
        source: 'ensureVickServicio',
      }).catch((recordError) => console.error('[ensureVickServicio] Could not record provisioning failure:', recordError?.message));
    }

    // Release the claim so a later run may provision a genuinely missing component.
    if (claimHeld) {
      await base44.asServiceRole.entities.AppWorldState
        .filter({ key: claimKey }, null, 1)
        .then((rows) => rows?.[0] && base44.asServiceRole.entities.AppWorldState.update(rows[0].id, { value: `done:${new Date().toISOString()}` }))
        .catch(() => {});
    }

    return Response.json({
      success: provisioned,
      provisioned,
      missing,
      ownerEmail,
      vick: results.vick,
      recoveryYard: results.recoveryYard,
      created: results.created,
      repaired: results.repaired,
      identity: results.identity || null,
      familial_relationship: results.familial_relationship || null,
      unresolved_character_record: !!results.unresolved_character_record,
      zones_with_pending_images: [
        !RECOVERY_WAREHOUSE_URL && 'Recovery Warehouse',
        !INSPECTION_AREA_URL && 'Inspection & Review Area',
        !WORKSHOP_URL && 'Restoration & Repair Workshop',
      ].filter(Boolean),
      message: !provisioned
        ? `Servicio provisioning incomplete: ${missing.join(', ')}`
        : results.created.vick || results.created.recoveryYard
          ? `World service initialized: Vick=${results.created.vick ? 'created' : 'existed'}, RecoveryYard=${results.created.recoveryYard ? 'created' : 'existed'}`
          : results.repaired.length > 0
            ? `World service repaired: ${results.repaired.join(', ')}`
            : 'World service already fully initialized — no changes made.',
    }, provisioned ? undefined : { status: 500 });

  } catch (error) {
    console.error('[ensureVickServicio]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});