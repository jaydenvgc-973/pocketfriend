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

const isAuthoritativeServicio = (record) => !!record && (
  record.character_type === 'npc_world_service'
  || record.is_world_service === true
  || record.servicio_hybrid === true
);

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
        const characters = await readAll(() => base44.asServiceRole.entities.Character
          .filter({ owner_email: ownerEmail }, '-created_date', 200));
        const yards = await readAll(() => base44.asServiceRole.entities.LocationReference
          .filter({ owner_email: ownerEmail }, '-created_date', 200));

        const servicio = characters.filter(isAuthoritativeServicio);
        const yard = yards.filter(isRecoveryYard);

        const missing = [];
        if (servicio.length === 0) missing.push('servicio_character');
        if (yard.length === 0) missing.push('recovery_yard');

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
    const results = [];
    for (const item of needingWork.slice(0, maxAccounts)) {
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

    return Response.json({
      success: readFailures.length === 0,
      accounts_examined: candidateEmails.length,
      already_complete: checked.length,
      needed_work: needingWork.length,
      attempted: results.length,
      provisioned_now: provisionedNow,
      deferred_to_next_sweep: Math.max(needingWork.length - results.length, 0),
      results,
      read_failures: readFailures,
      message: needingWork.length === 0
        ? 'Every account already has its Servicio hybrid and VGC Recovery Yard.'
        : `${provisionedNow} of ${results.length} examined accounts were provisioned; ${needingWork.length - results.length} remain queued for the next sweep.`,
    });
  } catch (error) {
    console.error('[reconcileServicioProvisioning]', error?.message);
    return Response.json({ error: error?.message || 'unknown error' }, { status: 500 });
  }
});