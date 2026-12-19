import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import {
  RECOVERY_YARD_EXTERIOR,
  ADMIN_OFFICES_URL,
  RECOVERY_WAREHOUSE_URLS,
  INSPECTION_AREA_URLS,
  WORKSHOP_URLS,
  QUARANTINE_STORAGE_URLS,
  ARCHIVE_STORAGE_URLS,
  ADMIN_OFFICES_URLS,
  RESIDENTIAL_SUITE_URLS,
  RECOVERY_WAREHOUSE_URL,
  INSPECTION_AREA_URL,
  WORKSHOP_URL,
  SERVICIO_DESIGNATION_ROTATION,
  SERVICIO_RECIPROCAL,
  SERVICIO_COMMUNICATION_STYLE,
  buildServicioProfileSummary,
  buildServicioPersonalitySummary,
  buildServicioCurrentSituation,
  ORIGINAL_VICK_ID,
} from './blueprint.ts';
import {
  readAll,
  collectAllCharacters,
  isRealPortrait,
  isReachablePortrait,
  isAuthoritativeServicio,
  readOriginalVick,
  designationFromReciprocal,
  pickServicioFirstName,
  generateServicioPortrait,
  generateServicioIdentity,
  ensureServicioFamilyTie,
  resolveServicioFamilyEligibility,
  reconcileProvisioning,
  verifyProvisioning,
  cleanupDuplicateProvisioning,
} from './helpers.ts';

/**
 * ensureVickServicio — the single authoritative Servicio provisioning operation.
 *
 * ONE-TRUTH ARCHITECTURE (permanent): this function is the canonical Servicio blueprint and the
 * only provisioning path. Signup, login, character creation, administrative remediation and the
 * startup safeguard all invoke THIS operation, and every call is idempotent.
 *
 * ACCOUNT ISOLATION (permanent): each account receives its own Character record, its own VGC
 * Recovery Yard, its own CharacterFinancial record and its own history. No account shares or
 * writes another account's records. The original Vick (identified by ID) is never a write target
 * except for APPENDING a newly authorized familial relationship.
 *
 * HARD BOUNDARY: the blueprint constants in ./blueprint.ts are captured values. They are never
 * read from a live account record and are never written back to one.
 *
 * ATOMICITY: the Recovery Yard must exist before the character is created, because his location
 * IDs reference it. A failed read is never evidence that a record does not exist — every
 * existence read is retried, and a read that still fails stops the run instead of creating.
 *
 * CLASSIFICATION: a Servicio hybrid is BOTH an Active Created Character (character_type) and an
 * NPC World Service character (is_world_service), exactly as the original Vick is. The two
 * designations coexist; neither replaces the other, and neither alone is the hybrid.
 *
 * PROTECTION: is_world_service + is_protected exclude him
 * from NPC rotation, sleep debt, autonomous travel and cleanup targeting.
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    let payload = {};
    try { payload = await req.json(); } catch (_) {}
    const { ownerEmail: payloadEmail } = payload;

    // ── AUTHORIZATION ─────────────────────────────────────────────────────────
    // Provisioning is a privileged operation: it creates a character, a property, a financial
    // record and family relationships. Authority comes from the verified caller only. The signup
    // workflow invokes this as an app admin, so account creation is authorized the same way
    // administrative remediation is. An anonymous caller has no authority here, and an email
    // address in a request payload proves nothing.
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
    // Service accounts, test harnesses and infrastructure accounts are NOT user worlds.
    // Provisioning them creates orphaned records that contaminate real-user lookups.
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
    // Only one run may create this account's Servicio and Recovery Yard: a run that finds a live
    // claim waits for that run's record instead of creating a second one beside it.
    const claimKey = `servicio_provisioning_claim:${ownerEmail}`;
    const CLAIM_TTL_MS = 30000;
    let claimHeld = false;
    const readClaims = () => base44.asServiceRole.entities.AppWorldState
      .filter({ key: claimKey }, '-created_date', 20)
      .catch(() => []);
    const liveClaims = (rows) => (rows || []).filter((row) => {
      const at = Date.parse(String(row?.value || ''));
      return Number.isFinite(at) && (Date.now() - at) < CLAIM_TTL_MS;
    }).sort((a, b) => {
      const t = String(a.value || '').localeCompare(String(b.value || ''));
      return t !== 0 ? t : String(a.id).localeCompare(String(b.id));
    });
    const waitForOtherRun = async () => {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const rows = await base44.asServiceRole.entities.Character
          .filter({ owner_email: ownerEmail, character_type: 'npc_world_service' }, '-created_date', 5)
          .catch(() => []);
        if ((rows || []).length > 0) return true;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      return false;
    };
    const standDown = async () => {
      console.warn(`[ensureVickServicio] Another run holds provisioning for ${ownerEmail} — not creating alongside it`);
      // A run that stands down reports the SAME success criteria as any other execution, never its
      // own: if the other run's records are complete it says so, and if they are not it says that.
      if (await waitForOtherRun()) {
        const settled = await verifyProvisioning(base44, ownerEmail);
        return Response.json({
          success: settled.provisioned,
          provisioned: settled.provisioned,
          missing: settled.missing,
          stood_down: true,
          in_progress: false,
          ownerEmail,
          vick: settled.vick ? { id: settled.vick.id, name: settled.vick.name } : null,
          recoveryYard: settled.yard ? { id: settled.yard.id, name: settled.yard.name } : null,
          message: settled.provisioned
            ? 'A simultaneous run created this account\'s Servicio and Recovery Yard. Verified complete by the same criteria as any provisioning run.'
            : `A simultaneous run holds provisioning and it is not yet complete: ${settled.missing.join(', ')}`,
        }, settled.provisioned ? undefined : { status: 500 });
      }
      return Response.json({
        success: false,
        provisioned: false,
        in_progress: true,
        ownerEmail,
        message: 'Another provisioning run is creating this account\'s Servicio. No second record was created.',
      }, { status: 409 });
    };

    try {
      const claimRows = await readClaims();
      const live = liveClaims(claimRows);

      if (live.length > 0) {
        if (!(await waitForOtherRun())) return await standDown();
      } else {
        // Write this run's claim, then confirm it is the earliest claim. Two runs can both find
        // no claim and both write one; the earlier write is the winner and the other stands down.
        const staleRow = claimRows[0] || null;
        const written = staleRow
          ? await base44.asServiceRole.entities.AppWorldState.update(staleRow.id, { value: new Date().toISOString() }).catch(() => null)
          : await base44.asServiceRole.entities.AppWorldState.create({ key: claimKey, value: new Date().toISOString() }).catch(() => null);
        const myClaimId = written?.id || staleRow?.id || null;
        await new Promise((resolve) => setTimeout(resolve, 500));
        const settled = liveClaims(await readClaims());
        if (settled.length > 0 && myClaimId && settled[0].id !== myClaimId) {
          if (!(await waitForOtherRun())) return await standDown();
        } else {
          claimHeld = true;
        }
      }
    } catch (claimError) {
      // A claim that cannot be established must never be treated as permission to provision.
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
      reconciled_duplicate_creation: false,
    };

    // ── STEP 1: Find or create VGC Recovery Yard ──────────────────────────────
    // SEARCH EXHAUSTIVELY before creating any Recovery Yard.
    // A FAILED READ IS NOT PROOF THAT NOTHING EXISTS: reading the account's yards must succeed
    // before anything is created, because a rate-limited read previously looked like "no yard
    // exists" and produced duplicate yards beside a perfectly valid one.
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

    // The canonical yard is the oldest one — the yard this account was actually provisioned with.
    if (yardCandidates.length > 0) {
      const sorted = [...yardCandidates].sort((a, b) => String(a.created_date || '').localeCompare(String(b.created_date || '')));
      recoveryYard = sorted[0];
      if (yardCandidates.length > 1) {
        console.warn(`[ensureVickServicio] ${yardCandidates.length} Recovery Yards exist for ${ownerEmail}; using the oldest (${recoveryYard.id}). No new yard was created.`);
      }
    }

    if (!recoveryYard) {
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

    // ── STEP 2: Ensure the Servicio character exists ──────────────────────────
    // IDEMPOTENCY ANCHOR: the Recovery Yard's `owner_character_id` is the canonical reference.
    // If it resolves to a real record, that character is authoritative — never create another.
    let vick = null;

    if (recoveryYard.owner_character_id) {
      ownerCharacterId = recoveryYard.owner_character_id;
      vick = {
        id: recoveryYard.owner_character_id,
        name: recoveryYard.owner_character_name || 'Vick Servicio',
      };
      console.log(`[ensureVickServicio] Found Servicio via Recovery Yard anchor: id=${vick.id} for ${ownerEmail}`);
    }

    // SECONDARY: this account's established Servicio. A failed read is never treated as
    // "no Servicio exists" — that is exactly what produced a second character beside one.
    if (!vick) {
      try {
        // The NPC World Service designation is what identifies this account's Servicio record —
        // whether it already carries the Active Created Character designation too (a complete
        // hybrid) or is missing it (a provisioning defect repaired below).
        const worldService = await readAll(() => base44.asServiceRole.entities.Character.filter(
          { is_world_service: true, owner_email: ownerEmail, status: 'active' },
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
      // Adoption is duplicate prevention, never classification: this account's own Servicio
      // record is the one carrying the NPC World Service designation. A surname, diagnostic_only
      // or location ownership never stands in for it.
      vick = owned.find((c) => c.is_world_service === true) || null;
      if (vick) console.log(`[ensureVickServicio] Found established Servicio by designation: id=${vick.id} (${vick.name})`);
    }

    // The yard this Servicio actually lives and works at is the canonical one.
    if (vick && yardCandidates.length > 1) {
      const matching = yardCandidates.find((y) => y.id === vick.current_home_location_id || y.id === vick.occupation_location_id);
      if (matching) recoveryYard = matching;
    }

    // ── FINAL COMPREHENSIVE DUPLICATE GUARD ─────────────────────────────────────
    // Before creating, run exhaustive checks across ALL paths. Uncertainty blocks creation.
    // PATH 1: Recovery Yard owner_character_id (already checked above).
    if (!vick && recoveryYard?.owner_character_id) {
      vick = {
        id: recoveryYard.owner_character_id,
        name: 'Vick Servicio',
      };
      console.log(`[ensureVickServicio] FINAL GUARD PATH 1: Recovery Yard owner anchor: ${vick.id}`);
    }

    // PATH 2: Direct yard array lookups (worker_character_ids, resident_character_ids).
    if (!vick && recoveryYard) {
      const yardWorkers = recoveryYard.worker_character_ids || [];
      const yardResidents = recoveryYard.resident_character_ids || [];
      const yardRefCandidates = [...new Set([...yardWorkers, ...yardResidents])].filter(Boolean);

      if (ownerCharacterId && yardRefCandidates.includes(ownerCharacterId)) {
        vick = { id: ownerCharacterId, name: 'Vick Servicio' };
        console.log(`[ensureVickServicio] FINAL GUARD PATH 2: Canonical Servicio from yard arrays: ${vick.id}`);
      } else if (yardRefCandidates.length === 1) {
        vick = { id: yardRefCandidates[0], name: 'Vick Servicio' };
        console.log(`[ensureVickServicio] FINAL GUARD PATH 2: Single yard candidate: ${vick.id}`);
      } else if (yardRefCandidates.length > 1) {
        console.error(`[ensureVickServicio] CREATION BLOCKED: Recovery Yard has ${yardRefCandidates.length} conflicting character references.`);
        return Response.json({
          success: false,
          error: `Duplicate Servicio candidates detected in Recovery Yard (${yardRefCandidates.length} IDs). Cleanup required before new creation.`,
          ownerEmail,
          recoveryYard: { id: recoveryYard.id, name: recoveryYard.name },
          duplicateCandidates: yardRefCandidates,
        }, { status: 409 });
      }
    }

    // PATH 3: User-scoped filter by character_type.
    if (!vick) {
      try {
        const userWorldService = await base44.entities.Character.filter(
          { is_world_service: true, owner_email: ownerEmail, status: 'active' },
          '-created_date',
          10
        ).catch(() => []);

        if (userWorldService.length > 0) {
          vick = userWorldService[0];
          console.log(`[ensureVickServicio] FINAL GUARD PATH 3: User-scoped world-service filter: ${vick.id}`);
        }
      } catch (_) {
        console.warn('[ensureVickServicio] FINAL GUARD PATH 3: User-scoped filter blocked by RLS. Relying on yard anchor.');
      }
    }

    // PATH 4: User-scoped filter by owner_email and name.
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
        console.warn('[ensureVickServicio] FINAL GUARD PATH 4: User-scoped name filter blocked by RLS.');
      }
    }

    // A duplicate guard may have resolved only the canonical ID. Re-read the real record so an
    // established hybrid keeps its own name, avatar and background.
    // A stub whose record does not exist is a DANGLING ANCHOR, not an established Servicio.
    let danglingAnchorId = null;
    if (vick?.id && !vick.owner_email) {
      // A FAILED READ IS NOT PROOF OF ABSENCE. The anchor is only treated as dangling once a
      // read has actually succeeded and returned nothing; a read that cannot complete stops the
      // run, because concluding "the record does not exist" from a failed retrieval is exactly
      // how a second character gets created beside a perfectly valid one.
      let hydrated = null;
      let readCompleted = false;
      for (let attempt = 0; attempt < 3 && !readCompleted; attempt += 1) {
        try {
          hydrated = await base44.asServiceRole.entities.Character.get(vick.id);
          readCompleted = true;
        } catch (readError) {
          const status = readError?.status || readError?.response?.status;
          if (status === 404) { readCompleted = true; hydrated = null; break; }
          if (attempt === 2) {
            console.error('[ensureVickServicio] Anchor read failed — nothing was concluded:', readError?.message);
            return Response.json({
              success: false,
              provisioned: false,
              error: 'The Recovery Yard anchor could not be read, so it is unknown whether this account already has its Servicio. Nothing was created.',
              detail: readError?.message,
              ownerEmail,
            }, { status: 503 });
          }
          await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
        }
      }
      if (hydrated) {
        vick = hydrated;
      } else {
        danglingAnchorId = vick.id;
        console.warn(`[ensureVickServicio] Dangling anchor ${vick.id} for ${ownerEmail} — a completed read returned no record. Treating the account as unprovisioned.`);
        vick = null;
      }
    }

    // CREATION SAFETY CHECK: block creation only when a reference that ACTUALLY RESOLVES
    // suggests an existing Servicio.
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

      // Adoption prevents a duplicate; it does not classify. The account's Servicio is the record
      // carrying the NPC World Service designation.
      const establishedHybrid = resolvedRows.find((row) => row.is_world_service === true);
      if (establishedHybrid) {
        vick = establishedHybrid;
        console.log(`[ensureVickServicio] Adopted the account's established hybrid from its Recovery Yard: ${vick.id} (${vick.name})`);
      }
    }

    let servicioDesignation = null;

    if (!vick) {
      // ── SERVICIO HYBRID IDENTITY ────────────────────────────────────────────
      // Each account receives its OWN Servicio hybrid: a member of the extended family, never
      // another copy of the original Vick. Distinct first name (V), the surname Servicio, an
      // individual avatar with familial resemblance, Vick's personality foundation, and an
      // independent personal history. The original Vick's record is never written here.
      // ── AUTHORITATIVE NAME AVAILABILITY ─────────────────────────────────────
      // Every active character is read, page by page, before a name is chosen. A retrieval that
      // cannot complete is a failure — never an empty population, never proof a name is free.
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

      // Simultaneous-initialization guard: the chosen identity is re-verified against the live
      // records immediately before creation, and a taken name is never reused.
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

      // The familial connection to the original Vick belongs to legitimate user accounts. An
      // automated test-harness or fixture account still receives its own Servicio so the app
      // functions, but it never enters an established character's family, contacts or history.
      const familyEligibility = await resolveServicioFamilyEligibility(base44, ownerEmail);
      results.family_eligibility = familyEligibility;
      const servicioFamilyAllowed = familyEligibility.eligible;
      servicioDesignation = servicioFamilyAllowed
        ? SERVICIO_DESIGNATION_ROTATION[servicioIndex % SERVICIO_DESIGNATION_ROTATION.length]
        : null;

      const servicioProfileSummary = buildServicioProfileSummary(servicioFirst);
      const servicioPersonalitySummary = buildServicioPersonalitySummary(servicioFirst);
      const servicioCurrentSituation = buildServicioCurrentSituation(servicioFirst);

      // Individual identity — appearance and personal history are established for THIS person.
      const servicioIdentity = await generateServicioIdentity(base44, servicioFirst, [...takenFirsts]);
      results.identity = { generated: true, avatar_generated: false };

      // THIS character's own portrait. If it cannot be generated he has no avatar — another
      // character's portrait is never substituted, and a stand-in image is never accepted.
      const servicioAvatar = await generateServicioPortrait(
        base44,
        `${servicioIdentity.avatar_prompt} Photorealistic portrait, head and shoulders, natural daylight, sharp detail, no text, no other people.`
      );
      results.identity.avatar_generated = !!servicioAvatar;

      const originalVick = await readOriginalVick(base44);

      vick = await base44.asServiceRole.entities.Character.create({
        name: servicioName,
        primary_name: servicioFirst,
        display_name: servicioName,
        full_name: `${servicioFirst} Servicio`,
        owner_email: ownerEmail,
        // ── THE HYBRID'S TWO DESIGNATIONS, COEXISTING ─────────────────────────
        // Exactly as the original Vick carries them: character_type is the Active Created
        // Character designation and is_world_service is the NPC World Service designation.
        // Neither replaces the other; their coexistence is the hybrid.
        character_type: 'active_created_character',
        is_world_service: true,
        is_active_character: true,
        is_protected: true,
        protected_active: true,
        created_by_user: false,
        status: 'active',
        data_scope: 'private_user',
        visibility_scope: 'account_private',

        gender: 'male',
        age: 42,
        appearance_age: 42,
        age_range: '40s',
        ethnicities: ['Latino', 'Mixed'],
        zodiac_sign: 'Taurus',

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

        occupation: 'Recovery Yard Operator',
        occupation_location_id: recoveryYard.id,
        occupation_location_name: recoveryYard.name,
        work_start_time: '07:00',
        work_end_time: '19:00',
        work_days: [1, 2, 3, 4, 5, 6],
        current_work_location_id: recoveryYard.id,

        current_home_location_id: recoveryYard.id,
        lives_alone: true,
        housing_context: 'stable_home',
        is_homeless: false,

        resolved_current_location_id: recoveryYard.id,
        resolved_current_location_name: recoveryYard.name,
        resolved_location_type: 'home',
        resolved_presence_status: 'home',
        resolved_source_reason: 'world_service_initial_placement',
        resolved_last_updated_at: now,
        location_status: 'home',
        travel_status: 'not_traveling',
        location_visibility_state: 'visible',

        sleep_start_time: '22:00',
        wake_up_time: '05:30',

        profile_summary: servicioProfileSummary,
        backstory: servicioIdentity.backstory,
        current_situation: servicioCurrentSituation,
        personality_summary: servicioPersonalitySummary,
        communication_style: SERVICIO_COMMUNICATION_STYLE,
        archetype: 'The Specialist',
        social_energy: 'introvert',
        style_identity: 'Functional. Dark tactical-adjacent workwear. Clean and professional without being formal. No logos.',

        trait_blunt: true,
        trait_loyal: true,
        trait_conscientious: true,
        trait_law_abiding: true,
        trait_leader: true,
        trait_dry_humor: true,
        trait_hard_to_read: true,
        trait_morning_person: true,
        trait_adaptable: true,
        trait_health_conscious: true,
        trait_performance_analyst: true,
        trait_adaptive_strategist: true,
        trait_evidence_conscious_researcher: true,

        personality_traits: [
          'Workaholic', 'Honest', 'Resourceful', 'Utilitarian', 'Loves data',
          'Calm', 'Observant', 'Methodical', 'Direct', 'Dry-humored',
        ],
        quirks: [
          { quirk_id: 'workaholic', label: 'Workaholic', type: 'quirk', category: 'work' },
          { quirk_id: 'disciplined', label: 'Disciplined', type: 'quirk', category: 'lifestyle' },
        ],

        hunger_value: 75,
        energy_value: 80,
        social_value: 60,
        health_value: 85,
        mental_value: 78,
        hygiene_value: 85,
        comfort_value: 80,
        financial_need_value: 70,
        needs_initialized: true,

        exclude_from_homepage: false,
        exclude_from_default_scene_queries: false,
        exclude_from_roster: false,
        is_test_character: false,
        diagnostic_only: false,
      });
      results.created.vick = true;
      console.log(`[ensureVickServicio] Created Servicio (${vick.id}) for ${ownerEmail}`);
    } else {
      // ── OPERATIONAL REPAIR ONLY ───────────────────────────────────────────────
      // Identity, appearance, voice, personality, narrative, traits, quirks, memories and
      // established relationships are NEVER rewritten here. Only operational state is
      // reconciled. The original Vick is never a write target at all.
      const isOriginalVick = vick.id === ORIGINAL_VICK_ID;
      if (isOriginalVick) {
        console.log('[ensureVickServicio] Original Vick is protected — no character-record writes.');
      } else if (
        // The complete hybrid, or a record carrying the NPC World Service designation without
        // its Active Created Character designation. Either way it IS this account's Servicio, so
        // it is repaired rather than duplicated.
        isAuthoritativeServicio(vick)
        || vick.is_world_service === true
      ) {
        // ONLY A CHARACTER THAT ALREADY CARRIES AN ESTABLISHED SERVICIO DESIGNATION reaches this
        // repair, and a classification is never invented here. A repair may restore missing
        // protection, a missing portrait, or a designation the provisioning itself failed to set
        // — never a home, never a workplace, and never on the strength of owning a location.
        const repairData = {};

        // A Servicio created without the Active Created Character designation is corrected to the
        // established hybrid. The designation is restored, never swapped for the other one.
        if (vick.is_world_service === true && vick.character_type !== 'active_created_character') {
          repairData.character_type = 'active_created_character';
          repairData.is_active_character = true;
          repairData.exclude_from_homepage = false;
          results.repaired.push('active_created_character_designation');
        }

        if (vick.is_protected !== true || vick.protected_active !== true) {
          repairData.is_protected = true;
          repairData.protected_active = true;
          results.repaired.push('protection_flags');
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
          await base44.entities.Character.update(vick.id, repairData)
            .catch(e => console.warn(`[ensureVickServicio] Repair write failed (non-fatal): ${e.message}`));
          console.log(`[ensureVickServicio] Operational repair (${vick.id}): ${results.repaired.join(', ')} for ${ownerEmail}`);
        } else {
          console.log(`[ensureVickServicio] Servicio already exists and is healthy (${vick.id}) for ${ownerEmail}`);
        }
      } else {
        console.log(`[ensureVickServicio] Servicio already initialized (${vick.id}) for ${ownerEmail}`);
      }
    }
    // ── SIMULTANEOUS-CREATION RECONCILIATION ─────────────────────────────────
    // The claim narrows the window; this closes it. If two runs created anyway, the oldest
    // surviving Servicio and Recovery Yard are the account's own, and the run whose records lost
    // removes exactly what it created itself before any relationship, assignment or financial
    // record is written from them.
    let lostCreationRace = false;
    if (results.created.vick || results.created.recoveryYard) {
      const race = await reconcileProvisioning({
        base44,
        ownerEmail,
        yardId: recoveryYard.id,
        vickId: vick.id,
        thisRunCreatedCharacter: results.created.vick,
        thisRunCreatedYard: results.created.recoveryYard,
      });
      if (race.lost) {
        lostCreationRace = true;
        results.reconciled_duplicate_creation = true;
        results.reconciliation_cleanup = race.cleanup;
        console.warn(`[ensureVickServicio] This run's records lost a simultaneous creation for ${ownerEmail}; converging on the account's linked pair (${race.canonical?.basis}).`);

        // A cleanup that did not take effect is a failure, never a quiet success.
        if ((race.cleanup_failed || []).length > 0) {
          return Response.json({
            success: false,
            provisioned: false,
            ownerEmail,
            reconciled_duplicate_creation: true,
            cleanup: race.cleanup,
            cleanup_failed: race.cleanup_failed,
            error: 'This run lost a simultaneous creation, but its own duplicate records could not be removed. Nothing further was written.',
          }, { status: 500 });
        }

        // Adopt the surviving records and continue through the SAME verification every run uses.
        // No relationship, assignment or financial write happens for a run that lost.
        if (race.canonical) {
          vick = race.canonical.vick;
          recoveryYard = race.canonical.yard;
        }
      }
    }

    // A stub resolved from an anchor is an ID, not a character record. Its name is never assumed.
    const vickRecordResolved = !!(vick && vick.owner_email);
    results.vick = { id: vick.id, name: vickRecordResolved ? vick.name : null };

    // ── STEP 3: Ensure Recovery Yard has its Servicio as owner, worker, and resident ──
    const yardWorkerIds = Array.from(new Set([...(recoveryYard.worker_character_ids || []), vick.id]));
    const yardResidentIds = Array.from(new Set([...(recoveryYard.resident_character_ids || []), vick.id]));

    // ── Familial relationship: reliably established on BOTH sides ───────────────
    // Authorized narrowly: ADDING a new familial relationship between the original Vick
    // (identified by his authoritative character ID) and an eligible Servicio hybrid.
    const isOriginalVickRecord = vick.id === ORIGINAL_VICK_ID;
    if (!lostCreationRace && !isOriginalVickRecord && vickRecordResolved) {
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

    if (!lostCreationRace) {
      await base44.asServiceRole.entities.LocationReference.update(recoveryYard.id, yardUpdatePayload)
        .catch(e => console.warn(`[ensureVickServicio] Non-fatal: could not update yard ownership — ${e.message}`));
    }

    // ── STEP 4: Ensure CharacterFinancial record ($20,000 starting balance) ───
    try {
      const finRecs = await base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: vick.id });
      if (!lostCreationRace && !finRecs[0] && vickRecordResolved) {
        await base44.asServiceRole.entities.CharacterFinancial.create({
          character_id: vick.id,
          character_name: vick.name,
          owner_email: ownerEmail,
          is_npc: true,
          home_location_id: recoveryYard.id,
          home_location_name: recoveryYard.name,
          work_location_ids: [recoveryYard.id],
          work_location_names: [recoveryYard.name],
          current_balance: 20000,
          total_income: 0,
          total_expenses: 0,
        });
        console.log(`[ensureVickServicio] Created CharacterFinancial for Servicio ($20,000) for ${ownerEmail}`);
      }
    } catch (finErr) {
      console.warn(`[ensureVickServicio] Non-fatal: CharacterFinancial create failed — ${finErr.message}`);
    }

    // ── VERIFICATION — WHAT ACTUALLY EXISTS, NOT WHAT WAS ATTEMPTED ───────────
    // The ONE success definition every execution shares: the creating run, the run that lost a
    // race and the run that stood down all report through this same function.
    let verification = await verifyProvisioning(base44, ownerEmail);

    // ── AUTHORIZED DUPLICATE CLEANUP ─────────────────────────────────────────
    // Unresolved duplicates are never concealed behind a successful status. They are removed only
    // on the approved conditions (not the linked pair, no established identity, referenced by
    // nothing) and only records that satisfy every one of them. Anything holding established
    // information is left alone and reported.
    let duplicateCleanup = null;
    if (verification.duplicates_unresolved > 0 && !lostCreationRace) {
      duplicateCleanup = await cleanupDuplicateProvisioning(base44, ownerEmail);
      verification = await verifyProvisioning(base44, ownerEmail);
    }

    const verifiedVick = verification.vick;
    // The pair itself, and any duplicates that could not be safely removed, are both reported —
    // an account with leftovers is never presented as fully settled.
    const missing = verification.missing.length > 0
      ? verification.missing
      : (verification.duplicates_unresolved > 0 ? ['unresolved_duplicate_records'] : []);
    const provisioned = verification.provisioned;
    if (verification.yard) recoveryYard = verification.yard;
    if (verifiedVick) {
      vick = verifiedVick;
      results.vick = { id: verifiedVick.id, name: verifiedVick.name };
      results.recoveryYard = { id: recoveryYard?.id || null, name: recoveryYard?.name || null };
    }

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
      core_provisioning_complete: verification.core_provisioning_complete,
      duplicates_unresolved: verification.duplicates_unresolved,
      duplicates: verification.duplicates,
      canonical_basis: verification.canonical_basis,
      reconciliation_cleanup: results.reconciliation_cleanup || null,
      duplicate_cleanup: duplicateCleanup,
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
          ? `World service initialized: Servicio=${results.created.vick ? 'created' : 'existed'}, RecoveryYard=${results.created.recoveryYard ? 'created' : 'existed'}`
          : results.repaired.length > 0
            ? `World service repaired: ${results.repaired.join(', ')}`
            : 'World service already fully initialized — no changes made.',
    }, provisioned ? undefined : { status: 500 });

  } catch (error) {
    console.error('[ensureVickServicio]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});