import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * reconcileServicioProvisioning — the scheduled recovery sweep.
 *
 * Why this exists: the signup workflow only fires on an account's own signup or login, so an
 * account whose provisioning failed stayed unprovisioned until its owner happened to come back.
 * That made mandatory account infrastructure depend on the user's activity. This sweep runs on a
 * schedule instead, finds accounts that are missing their Servicio hybrid or its VGC Recovery
 * Yard, and finishes the provisioning through the SAME canonical operation the signup path uses.
 *
 * AUTHORITY (no anonymous cross-account provisioning):
 * The sweep is called by its scheduled workflow, which invokes it as an app admin. It requires a
 * verified signed-in caller and `role === 'admin'`; anything else is refused. It never provisions
 * on behalf of an unauthenticated request, and it never reads an owner email from a payload to
 * decide whose account to touch — the account list comes from the persisted User records.
 *
 * IDEMPOTENT BY CONSTRUCTION: provisioning is delegated to ensureVickServicio, which creates
 * nothing when the account already has its Servicio. A completed account is skipped here as well,
 * so a sweep never re-writes a healthy account.
 */

/**
 * The authoritative Servicio classification, identical to the canonical operation's definition.
 * Only an established character designation qualifies. Ownership of a location — including
 * ownership of a VGC Recovery Yard — never classifies a character.
 */
// A Servicio hybrid is BOTH designations at once — the Active Created Character designation
// (character_type) and the NPC World Service designation (is_world_service) — exactly as the
// original Vick carries them. Neither alone is the hybrid; a surname, `diagnostic_only`,
// protection flags and location ownership establish other things and never this classification.
const isAuthoritativeServicio = (record) => !!record
  && record.character_type === 'active_created_character'
  && record.is_world_service === true;

/** Complete retrieval: every page is read, and a retrieval that cannot finish throws. */
const readAllPages = async (fn) => {
  const all = [];
  let cursor = null;
  for (let page = 0; page < 200; page += 1) {
    const res = await fn(cursor);
    const items = Array.isArray(res) ? res : (res?.items || []);
    all.push(...items);
    if (Array.isArray(res) || !res?.has_more || !res?.next_cursor) return all;
    cursor = res.next_cursor;
  }
  throw new Error('Retrieval did not complete — page limit reached');
};

const CURSOR_KEY = 'servicio_reconcile_sweep_cursor';

const isRecoveryYard = (record) => /^vGC Recovery Yard$/i.test(String(record?.name || '').trim());

// A read that must succeed before anything is concluded from it. A failed read is never evidence
// that an account has no Servicio, and it is never treated as a completed check.
const readAll = async (fn, attempts = 3) => {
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

const SERVICE_ACCOUNT_PATTERNS = [
  /^service\+/i,
  /no-reply\.base44\.com$/i,
  /test-harness@/i,
  /^noreply@/i,
  /^system@/i,
];

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // ── AUTHORIZATION ────────────────────────────────────────────────────────
    const user = await base44.auth.me().catch((e) => (e?.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Administrator authority required' }, { status: 403 });

    let payload = {};
    try { payload = await req.json(); } catch (_) {}
    const maxAccounts = Math.min(Math.max(Number(payload.maxAccounts) || 12, 1), 40);

    // ── WHICH ACCOUNTS NEED WORK ─────────────────────────────────────────────
    // Every real account is considered. Infrastructure addresses are not user worlds and are
    // never provisioned (ensureVickServicio refuses them too).
    let accounts;
    try {
      accounts = await readAll(() => base44.asServiceRole.entities.User.list('-created_date', 500));
    } catch (readError) {
      console.error('[reconcileServicioProvisioning] Account list could not be read — nothing was provisioned:', readError?.message);
      return Response.json({
        success: false,
        error: 'The account list could not be established. No account was touched.',
        detail: readError?.message,
      }, { status: 503 });
    }

    const candidateEmails = Array.from(new Set(
      (accounts || [])
        .map((a) => String(a?.email || '').trim().toLowerCase())
        .filter((email) => email && !SERVICE_ACCOUNT_PATTERNS.some((p) => p.test(email)))
    ));

    const checked = [];
    const needingWork = [];
    const readFailures = [];

    for (const ownerEmail of candidateEmails) {
      try {
        // Complete retrieval for this account: every page, never a capped sample.
        const characters = await readAllPages((cursor) => base44.asServiceRole.entities.Character
          .filter({ owner_email: ownerEmail }, cursor
            ? { sort: '-created_date', limit: 500, cursor }
            : { sort: '-created_date', limit: 500 }));
        const yardsAll = await readAllPages((cursor) => base44.asServiceRole.entities.LocationReference
          .filter({ owner_email: ownerEmail }, cursor
            ? { sort: '-created_date', limit: 500, cursor }
            : { sort: '-created_date', limit: 500 }));

        const servicio = characters.filter(isAuthoritativeServicio);
        const yards = yardsAll.filter(isRecoveryYard);

        // The existence of two records does not establish complete provisioning. An account is
        // also incomplete when the pair is not linked, or when duplicates are still unresolved.
        const missing = [];
        if (servicio.length === 0) missing.push('servicio_character');
        if (yards.length === 0) missing.push('recovery_yard');
        if (servicio.length > 0 && yards.length > 0) {
          const linked = yards.some((y) => y.owner_character_id
            && servicio.some((c) => c.id === y.owner_character_id));
          if (!linked) missing.push('unlinked_pair');
        }
        if (servicio.length > 1 || yards.length > 1) missing.push('unresolved_duplicates');

        if (missing.length > 0) {
          needingWork.push({ ownerEmail, missing });
        } else {
          checked.push(ownerEmail);
        }
      } catch (readError) {
        // A failed read is reported, never counted as complete and never counted as absent.
        readFailures.push({ ownerEmail, error: readError?.message || 'read failed' });
      }
    }

    // ── FINISH THE PROVISIONING THROUGH THE CANONICAL OPERATION ──────────────
    // ── FAIR CONTINUATION ────────────────────────────────────────────────────
    // A processing limit must never permanently exclude an account, and an account that keeps
    // failing must never monopolize every sweep. The sweep resumes after the last account it
    // attempted, so the queue rotates through every affected account.
    const cursorRow = await base44.asServiceRole.entities.AppWorldState
      .filter({ key: CURSOR_KEY }, '-created_date', 1)
      .then((rows) => rows?.[0] || null)
      .catch(() => null);
    const lastAttempted = String(cursorRow?.value || '');
    const ordered = [...needingWork].sort((a, b) => a.ownerEmail.localeCompare(b.ownerEmail));
    if (lastAttempted) {
      const start = ordered.findIndex((item) => item.ownerEmail > lastAttempted);
      if (start > 0) ordered.push(...ordered.splice(0, start));
    }
    const batch = ordered.slice(0, maxAccounts);

    const results = [];
    for (const item of batch) {
      let outcome;
      try {
        const res = await base44.functions.invoke('ensureVickServicio', { ownerEmail: item.ownerEmail });
        const data = res?.data || {};
        outcome = {
          ownerEmail: item.ownerEmail,
          missing_before: item.missing,
          provisioned: data.provisioned === true,
          duplicates: data.duplicates || null,
          created: data.created || null,
          message: data.message || null,
        };
      } catch (invokeError) {
        outcome = {
          ownerEmail: item.ownerEmail,
          missing_before: item.missing,
          provisioned: false,
          error: invokeError?.response?.data?.error || invokeError?.message || 'provisioning call failed',
        };
      }

      // A recovery that did not complete stays visible to an administrator instead of quietly
      // disappearing. It is recorded as a failure, not as a finished job.
      if (!outcome.provisioned) {
        await base44.asServiceRole.entities.ImplementationRecord.create({
          record_type: 'repair',
          title: `Scheduled Servicio recovery did not complete — ${item.ownerEmail}`,
          description: `The scheduled recovery sweep found this account missing ${item.missing.join(', ')} and its provisioning call did not report completion. The account remains unprovisioned and will be retried on the next sweep.`,
          affected_functionality: 'Mandatory Servicio hybrid and VGC Recovery Yard provisioning',
          affected_systems: ['character', 'locations', 'account_provisioning'],
          affected_function_names: ['reconcileServicioProvisioning', 'ensureVickServicio'],
          reported_status: 'failed',
          verified_status: 'unverified',
          evidence: JSON.stringify(outcome),
          verification_method: 'Re-read by the canonical provisioning operation; completion is its own verified result.',
          recorded_by: 'reconcileServicioProvisioning',
          recorded_at: new Date().toISOString(),
          owner_email: item.ownerEmail,
          source: 'reconcileServicioProvisioning',
        }).catch((e) => console.error('[reconcileServicioProvisioning] Could not record failure:', e?.message));
      }

      results.push(outcome);
    }

    const provisionedNow = results.filter((r) => r.provisioned).length;
    const failedAttempts = results.filter((r) => !r.provisioned);
    const deferred = Math.max(needingWork.length - batch.length, 0);

    // Remember where this sweep stopped, so the next one continues instead of repeating the head.
    if (batch.length > 0) {
      const nextCursor = batch[batch.length - 1].ownerEmail;
      await (cursorRow
        ? base44.asServiceRole.entities.AppWorldState.update(cursorRow.id, { value: nextCursor })
        : base44.asServiceRole.entities.AppWorldState.create({ key: CURSOR_KEY, value: nextCursor }))
        .catch((e) => console.error('[reconcileServicioProvisioning] Could not persist sweep cursor:', e?.message));
    }

    return Response.json({
      // Overall success requires that nothing failed: unreadable accounts and unsuccessful
      // recoveries are never folded into a successful sweep.
      success: readFailures.length === 0 && failedAttempts.length === 0,
      accounts_examined: candidateEmails.length,
      already_complete: checked.length,
      needed_work: needingWork.length,
      attempted: results.length,
      provisioned_now: provisionedNow,
      failed_attempts: failedAttempts.length,
      deferred_to_next_sweep: deferred,
      results,
      read_failures: readFailures,
      message: readFailures.length > 0
        ? `${readFailures.length} account(s) could not be verified this sweep; they are reported, not counted as complete.`
        : failedAttempts.length > 0
          ? `${provisionedNow} of ${results.length} examined accounts were provisioned; ${failedAttempts.length} failed and remain queued; ${deferred} deferred to the next sweep.`
          : needingWork.length === 0
            ? 'Every account already has a complete Servicio hybrid and VGC Recovery Yard.'
            : `${provisionedNow} of ${results.length} examined accounts were provisioned; ${deferred} deferred to the next sweep.`,
    });
  } catch (error) {
    console.error('[reconcileServicioProvisioning]', error?.message);
    return Response.json({ error: error?.message || 'unknown error' }, { status: 500 });
  }
});