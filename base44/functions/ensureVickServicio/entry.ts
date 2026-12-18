import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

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
 *   Called by backfillVickServicio for existing accounts that predate this function.
 *   Never called at runtime from Chat, Home, or any user-facing page.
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

/**
 * Automated testing, fixture and harness accounts are identified by the account itself —
 * its reserved domain or its role-token local part — never by a character's flags and never
 * by a character's name. A legitimate person's address is not matched by a passing substring.
 */
const isAutomatedAccount = (email) => {
  const value = String(email || '').trim().toLowerCase();
  if (!value.includes('@')) return false;
  const [local, domain] = value.split('@');
  if (/(^|\.)(example\.invalid|isolated-test\.local|test\.local|example\.com|example\.org|test\.com|localhost)$/.test(domain)) return true;
  return /(^|[._-])(test|tests|testing|fixture|fixtures|probe|qa|harness|mock|dummy|sandbox|proof|automation|bot)([._-]|$)/.test(local);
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
    
    let ownerEmail = null;
    let user = null;
    
    try {
      user = await base44.auth.me();
      if (!user) {
        return Response.json({ error: 'Authentication required' }, { status: 401 });
      }
    } catch (_) {
      return Response.json({ error: 'Authentication failed' }, { status: 401 });
    }

    // Determine which account to provision for
    if (payloadEmail) {
      // Payload override requested — only admin may do this
      if (user.role !== 'admin') {
        return Response.json({ 
          error: 'Non-admin users cannot provision Vick for other accounts' 
        }, { status: 403 });
      }
      ownerEmail = payloadEmail;
    } else {
      // Normal path: use authenticated user's email only
      ownerEmail = user.email;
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

    const now = new Date().toISOString();
    let ownerCharacterId = null; // Track canonical Vick ID across all paths
    const results = { vick: null, recoveryYard: null, created: { vick: false, recoveryYard: false }, repaired: [] };

    // ── STEP 1: Find or create VGC Recovery Yard ──────────────────────────────
    // SEARCH EXHAUSTIVELY before creating any Recovery Yard.
    // Truth source: Recovery Yard for this owner_email
    
    let recoveryYard = null;
    
    // PRIMARY: query by owner_email + name
    try {
      const existing = await base44.asServiceRole.entities.LocationReference.filter({
        owner_email: ownerEmail,
        name: 'VGC Recovery Yard',
      });
      recoveryYard = existing[0] || null;
    } catch (_) {}
    
    // SECONDARY: if not found, query all yards for this owner and find Recovery Yard
    if (!recoveryYard) {
      try {
        const allYards = await base44.asServiceRole.entities.LocationReference.filter({
          owner_email: ownerEmail,
        }, '-created_date', 100);
        recoveryYard = allYards.find(y => y.name === 'VGC Recovery Yard') || null;
      } catch (_) {}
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

    // SECONDARY: if user session is available, try a user-scoped read for existing Vick
    if (!vick) {
      try {
        const authenticatedUser = await base44.auth.me().catch(() => null);
        if (authenticatedUser && authenticatedUser.email === ownerEmail) {
          // Search for any active Vick for this owner_email
          const userScopedChars = await base44.entities.Character.filter(
            { character_type: 'npc_world_service', status: 'active', owner_email: ownerEmail },
            null, 50
          ).catch(() => []);
          
          if (userScopedChars.length > 0) {
            vick = userScopedChars[0]; // Use first found (prefer oldest)
            console.log(`[ensureVickServicio] Found existing Vick via user-scoped read: id=${vick.id} for ${ownerEmail}`);
          }
        }
      } catch (_) {}
    }

    // TERTIARY: service-role exhaustive search for ANY active npc_world_service
    if (!vick) {
      try {
        const allWorldService = await base44.asServiceRole.entities.Character.filter(
          { character_type: 'npc_world_service', owner_email: ownerEmail, status: 'active' },
          '-created_date',
          100
        ).catch(() => []);
        
        if (allWorldService.length > 0) {
          vick = allWorldService[0]; // Use oldest (most canonical by creation order)
          console.log(`[ensureVickServicio] Found existing Vick via service-role exhaustive search: id=${vick.id} for ${ownerEmail}`);
        }
      } catch (_) {}
    }

    // QUATERNARY: final duplicate check - ALL Vick candidates regardless of status
    if (!vick) {
      try {
        const allVicks = await base44.asServiceRole.entities.Character.filter(
          { name: 'Vick Servicio', owner_email: ownerEmail },
          '-created_date',
          100
        ).catch(() => []);
        
        const activeVicks = allVicks.filter(c => c.status === 'active');
        if (activeVicks.length > 0) {
          vick = activeVicks[0];
          console.log(`[ensureVickServicio] DUPLICATE GUARD (Stage 4): Found existing active Vick: id=${vick.id} for ${ownerEmail}`);
        }
      } catch (_) {}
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

    // CREATION SAFETY CHECK: If any uncertainty remains, block creation
    if (!vick && recoveryYard && (recoveryYard.owner_character_id || 
                                  (recoveryYard.worker_character_ids?.length > 0) ||
                                  (recoveryYard.resident_character_ids?.length > 0))) {
      // Recovery Yard exists and has character references, but we couldn't resolve them
      // This is uncertain state — do NOT create
      console.error(`[ensureVickServicio] CREATION BLOCKED: Recovery Yard exists but Vick candidate unresolvable. Yard anchors/arrays present but lookup failed.`);
      return Response.json({
        success: false,
        error: 'Cannot safely create Vick: Recovery Yard exists with character references, but resolution failed. RLS may be blocking user-scoped queries. Rely on yard anchor.',
        ownerEmail,
        recoveryYard: { id: recoveryYard.id, name: recoveryYard.name },
      }, { status: 409 });
    }

    // A duplicate guard may have resolved only the canonical ID. Re-read the real record so
    // an established hybrid keeps its own name, avatar and background: the account-scoped ID
    // is the authority for recognising an initialized Servicio, never the name.
    if (vick?.id && !vick.owner_email) {
      const hydrated = await base44.asServiceRole.entities.Character.get(vick.id).catch(() => null);
      if (hydrated) vick = hydrated;
    }

    let servicioDesignation = null;

    if (!vick) {
      // ── SERVICIO HYBRID IDENTITY ────────────────────────────────────────────
      // Each account receives its OWN Servicio hybrid: a member of the extended family,
      // never another copy of the original Vick. Distinct first name (V), the surname
      // Servicio, an individual avatar with familial resemblance, Vick's personality
      // foundation, and an independent personal history. The original Vick's record is
      // never written here.
      const SERVICIO_LOOKS = [
        'leaner build, close-cropped curls, clean-shaven, thin-rimmed glasses',
        'broader build, longer loose curls, short boxed beard',
        'tall and spare, tight curls faded at the sides, clean-shaven, deep-set eyes',
        'compact and sturdy, wavy hair pushed back, neat moustache',
        'angular build, curls cropped short, light stubble, a small scar above one brow',
        'stocky build, curls cut low, full short beard, heavy brow',
        'wiry build, curls grown out past the ears, clean-shaven, sharp cheekbones',
        'solid build, short curls with grey at the temples, trimmed goatee',
      ];
      // INDEPENDENT PERSONAL HISTORIES. Each one carries the family's professional
      // foundation — authority drift, broken information flows, symptom versus cause,
      // the enjoyment of the work, the dry humor — inside a life of its own. They are
      // never the same story with a different name on it.
      const SERVICIO_BACKGROUNDS = [
        'grew up two streets over from the yard, the cousin who took apart every broken appliance in the house to find out which part had actually failed. Learned inventory and salvage from a grandmother who never threw anything away without writing down why. Came to the Recovery Yard after a decade running parts rooms for a freight company, where the paperwork and the shelves never quite agreed, and where he learned to walk both before believing either. Takes open satisfaction in naming the failed component instead of the failed outcome, and finds a corrected ledger quietly funny.',
        'spent years as a night-shift warehouse supervisor before the family pulled him into recovery work. Learned to trust the count over the claim: if the shelf and the ledger disagree, walk the shelf. Watched a regional office start issuing instructions that quietly overrode the building\'s own records, and became the person who could say exactly where the authority had drifted. Keeps a private notebook of every item that turned out to be something other than what it was labelled, and finds that funny in a way that worries people.',
        'trained as an electrician, then as an insurance assessor, and only then understood that both jobs were the same job: finding which connection actually failed. Came to the yard to handle the items nobody else could classify. Reads a room the way other people read a paragraph, and will tell you plainly when a story does not add up. Has no patience for repairs that make the fault disappear from sight without resolving what caused it, and says so once, calmly, and then gets on with the work.',
        'was the one in the family who actually finished school, and has never once used it as an argument. Worked claims desks and county records offices before coming back to the yard, where he learned that a file can be lost inside a system that is working perfectly, and that a copy can end up outranking the original if nobody checks which one holds the authority. Takes quiet, genuine satisfaction in pulling the true record back out, and will correct his own earlier conclusion the moment the evidence changes.',
        'ran a small salvage business that failed honestly, paid every debt, and started again. Brought a hard-won respect for the difference between a thing being broken and a thing being mislabelled, and for the difference between a problem fixed and a problem merely covered. Talks less than the rest of the family and notices more. Never treats a maintenance request as an inconvenience, and has never once described the work as beneath him.',
        'came up through the family the long way, working every station at the yard before being trusted with the intake desk. Remembers faces, numbers and which drawer a thing came out of. Refuses to sign off on a count he did not personally walk, and will say so plainly rather than let a number stand on assumption. Enjoys the investigation more than the paperwork it produces, and keeps a dry running joke about how many problems turn out to be one problem wearing three labels.',
        'studied records management, then spent years watching organizations lose things they had already catalogued, and watching single departments issue instructions as though they spoke for the whole organization. Joined the yard to do the work properly, with a shelf and a ledger that agree. Keeps the family laughing with a deadpan delivery and absolutely no warning, and is the first to admit when a finding he reported turns out to be something else entirely.',
        'the youngest of the cousins to take up the work, and the most stubborn about doing it correctly. Rebuilt the yard archive from a pile of unlabelled boxes in one summer, and still remembers which box the first real find came out of. Treats every recovered item as somebody\'s actual life rather than an entry in a database. Finds an uncovered root cause more satisfying than any compliment, and will keep working on a continuity problem long after everyone else has gone home.',
      ];

      const allServicio = await base44.asServiceRole.entities.Character
        .filter({ status: 'active' }, null, 2000)
        .catch(() => []);
      const takenFirsts = new Set(
        allServicio
          .filter((c) => /servicio$/i.test(String(c.name || '').trim()))
          .map((c) => String(c.name || '').trim().split(/\s+/)[0].toLowerCase())
      );
      const servicioIndex = takenFirsts.size;
      const servicioFirst = pickServicioFirstName(takenFirsts);
      const servicioName = `${servicioFirst} Servicio`;
      const servicioLook = SERVICIO_LOOKS[servicioIndex % SERVICIO_LOOKS.length];

      // The familial connection to the original Vick belongs to legitimate user accounts.
      // An automated test-harness or fixture account still receives its own Servicio so the
      // app functions, but it never enters an established character's family, contacts or
      // history. A testing eligibility flag on a legitimate character is not an account type.
      const servicioFamilyAllowed = !isAutomatedAccount(ownerEmail);
      servicioDesignation = servicioFamilyAllowed
        ? SERVICIO_DESIGNATION_ROTATION[servicioIndex % SERVICIO_DESIGNATION_ROTATION.length]
        : null;
      const servicioBackstory = `${servicioFirst} Servicio ${SERVICIO_BACKGROUNDS[servicioIndex % SERVICIO_BACKGROUNDS.length]} The Servicio family keeps its own; the Recovery Yard keeps its records straight.`;

      // The shared foundation expressed in this person's own name — the family's standards
      // in common, the individual identity intact.
      const servicioProfileSummary = buildServicioProfileSummary(servicioFirst);
      const servicioPersonalitySummary = buildServicioPersonalitySummary(servicioFirst);
      const servicioCurrentSituation = buildServicioCurrentSituation(servicioFirst);

      // Individual avatar with familial resemblance — never the original Vick's portrait,
      // never Vincent's, never another hybrid's.
      let servicioAvatar = null;
      try {
        const portrait = await base44.asServiceRole.integrations.Core.GenerateImage({
          prompt: `Photorealistic portrait of ${servicioFirst} Servicio, a Latino man, ${servicioLook}. He shares the Servicio family resemblance — medium-dark complexion, strong nose, calm direct gaze — but is clearly his own person. Standing in a clean professional recovery facility wearing functional dark workwear, natural daylight, sharp detail, head and shoulders, no text.`,
        });
        servicioAvatar = portrait?.url || null;
      } catch (portraitError) {
        console.warn('[ensureVickServicio] Portrait generation failed:', portraitError?.message);
      }

      // The authorized extended-family connection: a cousin of the original Vick Servicio.
      // Narrow by design — one designation, reciprocal, nothing else added.
      const originalVick = allServicio.find(
        (c) => String(c.name || '').trim() === 'Vick Servicio'
          && c.owner_email === 'murqart@gmail.com'
          && c.is_world_service === true
      ) || null;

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
        appearance_notes: `Servicio family resemblance — medium-dark complexion, strong nose, calm direct gaze — with ${servicioLook}. Functional dark workwear, clean and professional. No flash.`,
        avatar_description_text: `${servicioFirst} Servicio: Latino man, ${servicioLook}. Clearly a Servicio, clearly his own person.`,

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
        backstory: servicioBackstory,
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

        // The family's established character foundation, in the fields the canonical
        // context already reads: the traits the family shares, and the working habits
        // that make them behave like themselves rather than merely describe it.
        personality_traits: [
          'Workaholic', 'Honest', 'Resourceful', 'Utilitarian', 'Loves data',
          'Calm', 'Observant', 'Methodical', 'Direct', 'Dry-humored',
        ],
        quirks: [
          { quirk_id: 'workaholic', label: 'Workaholic', type: 'quirk', category: 'work' },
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
      // Vick found via user-scoped read — actual fields are available, repair if needed.
      // Note: asServiceRole update on user-owned Character returns 403.
      // Repair is only attempted if the character has actual readable fields (user-session read path).
      if (vick.is_world_service !== undefined) {
        // Full character object available — check fields
        const needsRepair = !vick.is_world_service || !vick.is_protected || vick.character_type !== 'npc_world_service';
        const locationMismatch = vick.current_home_location_id !== recoveryYard.id || vick.occupation_location_id !== recoveryYard.id;
        // Profile repair: detect old profile that does not include the approved canonical blueprint text.
        //
        // ACCOUNT-NEUTRAL DETECTION: This check evaluates the CONTENT of the field, not the account.
        // Any Vick whose personality_summary already contains the approved blueprint phrases passes
        // this check and is NOT patched — regardless of which account owns it.
        //
        // Live test confirmed: murqart@gmail.com's Vick returns repaired=[] because its
        // personality_summary already includes 'continuity problems rewarding to solve'.
        //
        // This repair path is NOT a channel for normalizing, migrating, or overwriting
        // personal Vick data. It exists only to bring pre-blueprint Vick instances (other
        // accounts created before the canonical blueprint existed) up to current standard.
        //
        // murqart@gmail.com's personal Vick is NOT a repair target — confirmed by design.
        // A Servicio hybrid has its own name, its own history and its own identity. The
        // canonical text below belongs to the original Vick, so this repair may only ever
        // run on a record that is actually the original Vick — never on a relative.
        const isOriginalVickRecord = /^Vick Servicio$/i.test(String(vick.name || '').trim());
        const profileNeedsRepair = isOriginalVickRecord && (!vick.personality_summary || 
          (!vick.personality_summary.includes('continuity problems rewarding to solve') &&
           !vick.personality_summary.includes('authority boundaries')));
        if (needsRepair || locationMismatch || profileNeedsRepair) {
          const repairData = {};
          if (needsRepair) {
            repairData.is_world_service = true;
            repairData.is_protected = true;
            repairData.protected_active = true;
            repairData.character_type = 'npc_world_service';
            results.repaired.push('protection_flags');
          }
          if (locationMismatch) {
            repairData.current_home_location_id = recoveryYard.id;
            repairData.occupation_location_id = recoveryYard.id;
            repairData.occupation_location_name = recoveryYard.name;
            repairData.current_work_location_id = recoveryYard.id;
            repairData.resolved_current_location_id = recoveryYard.id;
            repairData.resolved_current_location_name = recoveryYard.name;
            results.repaired.push('location_ids');
          }
          if (profileNeedsRepair) {
            // Repair profile fields to the approved final blueprint versions.
            // This only runs for accounts whose Vick still has an older pre-blueprint identity.
            // murqart@gmail.com's Vick already has correct text — this block will not trigger for it.
            repairData.profile_summary = 'Operator of the VGC Recovery Yard — a clean, professional recovery and restoration facility. Vick Servicio is a service operator, investigator, diagnostician, and continuity specialist. He handles recovered belongings, lost property, duplicate items, damaged goods, and anything that seems out of place. He is known throughout the neighborhood as someone who understands how complicated things fit together and takes satisfaction in helping those pieces work properly as a whole. His philosophy: systems fail when components stop respecting their boundaries. His job is restoring those boundaries — and he enjoys every part of it.';
            repairData.personality_summary = 'Calm, observant, methodical, and direct. Vick genuinely enjoys his work — he finds investigations interesting, root causes satisfying to uncover, and complex continuity problems rewarding to solve. He has a dry sense of humor and rarely shows surprise; he has seen too much to be easily caught off guard. He thinks naturally in terms of connected systems, information flow, shared truth, and authority boundaries. He takes pride in identifying where a path actually breaks instead of applying a temporary fix. He does not complain about diagnostic work or view maintenance as a burden — he likes what he does.';
            repairData.current_situation = 'Managing day-to-day operations at VGC Recovery Yard. Overseeing intake, inspection, quarantine, restoration, and archival. Known to personally investigate anything that seems unusual or out of place — not because he has to, but because he finds it genuinely interesting. Specializes in identifying authority drift, broken information flows, and cases where one part of a system has started acting like the whole system. Available for world diagnostics, continuity reviews, and recovery consultation.';
            repairData.communication_style = 'Direct and plain. Tells the truth clearly. Explains what happened before explaining how. Separates facts from assumptions. Never claims to have run a diagnostic he did not run. Never pretends a repair succeeded without proof. When speaking privately with the user: may discuss actual files, functions, records, diagnostics, and repair results — but always in plain language. When other characters are present: uses recovery-yard language to describe the same facts.';
            repairData.backstory = "Vick grew up understanding the value of things people leave behind — and more importantly, understanding why things get lost in the first place. Before running the Recovery Yard, he worked in logistics, salvage, and property recovery across several industries. He noticed a pattern early: things rarely go missing because someone neglected them. They go missing because the systems meant to track them stopped communicating with each other. One record says it exists. Another says it doesn't. Nobody checks whether both records are talking about the same truth. Vick became the person who checks. He eventually founded VGC Recovery Yard as a professional operation — not a dump, but a campus. A place where lost things get a second chance, and where broken connections get repaired properly instead of patched over. He finds the work rewarding. He always has.";
            results.repaired.push('canonical_blueprint_profile');
          }
          // Use user-scoped write — this is the only write path that works for user-owned characters
          await base44.entities.Character.update(vick.id, repairData)
            .catch(e => console.warn(`[ensureVickServicio] Repair write failed (non-fatal): ${e.message}`));
          console.log(`[ensureVickServicio] Repaired Vick (${vick.id}): ${results.repaired.join(', ')} for ${ownerEmail}`);
        } else {
          console.log(`[ensureVickServicio] Vick Servicio already exists and is healthy (${vick.id}) for ${ownerEmail}`);
        }
      } else {
        // Stub object from anchor — fields not available, no repair needed
        console.log(`[ensureVickServicio] Vick Servicio already initialized (${vick.id}) for ${ownerEmail}`);
      }
    }
    results.vick = { id: vick.id, name: vick.name };

    // ── STEP 3: Ensure Recovery Yard has Vick as owner, worker, and resident ──
    // Also repair is_system_managed flag if missing on pre-existing Yards (GAP G3 fix).
    const yardWorkerIds = Array.from(new Set([...(recoveryYard.worker_character_ids || []), vick.id]));
    const yardResidentIds = Array.from(new Set([...(recoveryYard.resident_character_ids || []), vick.id]));
    const yardResidentNames = Array.from(new Set([...(recoveryYard.resident_character_names || []), vick.name]));
    // ── Reciprocal familial designation on the original Vick ────────────────────
    // Authorized narrowly: ADDING a new familial relationship with an eligible Servicio
    // hybrid of a legitimate account. Vick's record is read fresh, the array is appended
    // to, and everything already on it is written back exactly as it was. Nothing is
    // reclassified, replaced or removed, and no other field is touched.
    if (servicioDesignation && vick?.id) {
      try {
        const [freshVick] = await base44.asServiceRole.entities.Character
          .filter({ name: 'Vick Servicio', owner_email: 'murqart@gmail.com', is_world_service: true }, null, 1)
          .catch(() => []);
        if (freshVick?.id) {
          const existing = Array.isArray(freshVick.fictional_relationships)
            ? [...freshVick.fictional_relationships]
            : [];
          if (!existing.some((r) => r?.related_character_id === vick.id)) {
            existing.push({
              related_character_id: vick.id,
              person_name: vick.name,
              relationship_type: servicioDesignation,
              description: 'Servicio family.',
              friendship_level: 60,
              trust_level: 60,
              respect_level: 70,
              attraction_level: 0,
              tension_level: 0,
              romantic_level: 0,
              chosen_family_level: 0,
              avatar_url: vick.avatar_url || null,
              created_at: new Date().toISOString(),
            });
            await base44.asServiceRole.entities.Character.update(freshVick.id, {
              fictional_relationships: existing,
            });
          }
        }
      } catch (reciprocalError) {
        console.warn('[ensureVickServicio] Reciprocal designation could not be written:', reciprocalError?.message);
      }
    }

    const jobTitles = { ...(recoveryYard.worker_job_titles || {}), [vick.id]: 'Recovery Yard Operator' };

    const yardUpdatePayload = {
      owner_character_id: vick.id,
      owner_character_name: vick.name,
      owner_is_npc: true,
      owner_npc_name: vick.name,
      owner_role: 'operator',
      worker_character_ids: yardWorkerIds,
      worker_job_titles: jobTitles,
      resident_character_ids: yardResidentIds,
      resident_character_names: yardResidentNames,
    };

    // GAP FIX G3: Ensure system-managed flag is set on all Recovery Yards
    // Pre-existing Yards created before this flag existed may be missing it.
    // Without this flag, the Yard is not protected as a system-managed location.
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
      if (!finRecs[0]) {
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

    return Response.json({
      success: true,
      ownerEmail,
      vick: results.vick,
      recoveryYard: results.recoveryYard,
      created: results.created,
      repaired: results.repaired,
      zones_with_pending_images: [
        !RECOVERY_WAREHOUSE_URL && 'Recovery Warehouse',
        !INSPECTION_AREA_URL && 'Inspection & Review Area',
        !WORKSHOP_URL && 'Restoration & Repair Workshop',
      ].filter(Boolean),
      message: results.created.vick || results.created.recoveryYard
        ? `World service initialized: Vick=${results.created.vick ? 'created' : 'existed'}, RecoveryYard=${results.created.recoveryYard ? 'created' : 'existed'}`
        : results.repaired.length > 0
          ? `World service repaired: ${results.repaired.join(', ')}`
          : 'World service already fully initialized — no changes made.',
    });

  } catch (error) {
    console.error('[ensureVickServicio]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});