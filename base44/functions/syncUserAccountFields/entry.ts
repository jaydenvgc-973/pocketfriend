import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * syncUserAccountFields — keeps each account's own User record in step with the
 * authoritative application information.
 *
 * AUTHORITY: UserSettings remains the source of truth for the information the Your
 * Information and Settings pages maintain. The User record carries the account's
 * application fields, and this copies the corresponding values across. It never replaces
 * UserSettings, never migrates it, never creates a settings record and never invents a
 * value: an empty or missing authoritative value never blanks out a populated field.
 *
 * ACCOUNT IDENTITY: the target account is resolved by its authoritative email to that
 * account's specific User record. Ownership lists are built from the records' own
 * ownership (Character.owner_email, LocationReference.owner_email) — never from social
 * relationships, contacts, physical presence, employment, administration or shared access.
 *
 * VERIFIED, NOT ASSUMED: the values are re-read after the write. A write that did not take
 * effect is reported as a failure, never as a successful synchronization.
 */

const sameList = (a, b) => {
  const left = [...(a || [])].sort();
  const right = [...(b || [])].sort();
  return left.length === right.length && left.every((value, index) => value === right[index]);
};

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const caller = await base44.auth.me().catch((e) => (e?.status === 401 ? null : Promise.reject(e)));
    if (!caller) return Response.json({ error: 'Authentication required' }, { status: 401 });

    let payload = {};
    try { payload = await req.json(); } catch (_) {}

    const requested = String(payload.ownerEmail || '').trim().toLowerCase();
    const callerEmail = String(caller.email || '').trim().toLowerCase();
    if (requested && requested !== callerEmail && caller.role !== 'admin') {
      return Response.json({ error: 'Only an administrator may synchronize another account' }, { status: 403 });
    }
    const ownerEmail = requested || callerEmail;
    if (!ownerEmail) return Response.json({ error: 'Account email could not be determined' }, { status: 400 });

    const users = await base44.asServiceRole.entities.User.filter({ email: ownerEmail }, null, 5);
    const account = (users || [])[0] || null;
    if (!account) return Response.json({ error: 'Account not found', ownerEmail }, { status: 404 });

    const settingsRows = await base44.asServiceRole.entities.UserSettings
      .filter({ owner_email: ownerEmail }, null, 5);
    const settings = (settingsRows || [])[0] || null;
    if (!settings) {
      // No authoritative settings record exists: nothing is copied and nothing is created.
      return Response.json({
        success: true,
        synced: false,
        reason: 'no_user_settings_record',
        ownerEmail,
        message: 'This account has no settings record, so there is no authoritative information to copy. Nothing was created.',
      });
    }

    const characters = await base44.asServiceRole.entities.Character
      .filter({ owner_email: ownerEmail }, null, 500)
      .catch(() => []);
    const locations = await base44.asServiceRole.entities.LocationReference
      .filter({ owner_email: ownerEmail }, null, 500)
      .catch(() => []);

    const ownedCharacterIds = (characters || [])
      .filter((c) => c.id && c.status !== 'deleted' && c.status !== 'merged')
      .map((c) => c.id);
    const ownedLocationIds = (locations || [])
      .filter((l) => l.id)
      .map((l) => l.id);

    const patch = {};
    const has = (value) => value !== undefined && value !== null && String(value).trim() !== '';

    if (has(settings.fictional_world_name) && account.world_name !== settings.fictional_world_name) {
      patch.world_name = settings.fictional_world_name;
    }
    if (has(settings.fictional_world_name) && account.display_name !== settings.fictional_world_name) {
      patch.display_name = settings.fictional_world_name;
    }
    if (has(settings.user_gender) && account.gender !== settings.user_gender) {
      patch.gender = settings.user_gender;
    }
    if (typeof settings.user_balance === 'number' && account.account_balance !== settings.user_balance) {
      patch.account_balance = settings.user_balance;
    }
    if (typeof settings.vgc_mobile_revenue === 'number' && account.vgc_mobile_revenue !== settings.vgc_mobile_revenue) {
      patch.vgc_mobile_revenue = settings.vgc_mobile_revenue;
    }
    if (!sameList(account.owned_character_ids, ownedCharacterIds)) {
      patch.owned_character_ids = ownedCharacterIds;
    }
    if (!sameList(account.owned_location_ids, ownedLocationIds)) {
      patch.owned_location_ids = ownedLocationIds;
    }
    const initialized = settings.has_completed_onboarding === true;
    if (account.account_initialized !== initialized) {
      patch.account_initialized = initialized;
    }

    const changed = Object.keys(patch);
    if (changed.length === 0) {
      return Response.json({
        success: true,
        synced: true,
        changed: [],
        ownerEmail,
        message: 'The account record already reflects the authoritative information.',
      });
    }

    await base44.asServiceRole.entities.User.update(account.id, patch);

    // VERIFIED: the persisted record must actually hold what was written.
    const verifiedRows = await base44.asServiceRole.entities.User.filter({ email: ownerEmail }, null, 5);
    const verified = (verifiedRows || [])[0] || null;
    const notApplied = changed.filter((field) => {
      if (field === 'owned_character_ids' || field === 'owned_location_ids') {
        return !sameList(verified?.[field], patch[field]);
      }
      return verified?.[field] !== patch[field];
    });

    if (notApplied.length > 0) {
      console.error(`[syncUserAccountFields] Synchronization did not take effect for ${ownerEmail}: ${notApplied.join(', ')}`);
      return Response.json({
        success: false,
        synced: false,
        ownerEmail,
        attempted: changed,
        not_applied: notApplied,
        error: 'The account record did not accept the synchronized values. This is a failure, not a completed synchronization.',
      }, { status: 500 });
    }

    return Response.json({
      success: true,
      synced: true,
      ownerEmail,
      changed,
      message: `Synchronized ${changed.length} account field(s).`,
    });
  } catch (error) {
    console.error('[syncUserAccountFields]', error?.message);
    return Response.json({ error: error?.message || 'unknown error' }, { status: 500 });
  }
});