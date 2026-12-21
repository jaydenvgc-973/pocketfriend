/**
 * processLandlordRentIncome — credits residential rent to the recipient DESIGNATED on each
 * location page.
 *
 * RESPONSIBILITY SPLIT (permanent):
 *   - processHousingCosts        → CHARGES tenants.
 *   - processLandlordRentIncome  → CREDITS the designated recipient.
 * Neither performs the other's work, so one rental obligation can never produce two credits.
 *
 * THE RECIPIENT IS THE DESIGNATION, NOT THE ACCOUNT:
 *   LocationReference.owner_character_id holds whoever the location page signed —
 *   a Character id (on ANY account) or a User id (the account holder who signed themselves).
 *   Administrative ownership (owner_email) decides who may manage the location; it never
 *   decides who is paid. The authenticated caller is likewise not the recipient.
 *
 * INTEGRITY ORDER:
 *   1. The per-period ledger row is written first and is the idempotency anchor.
 *   2. The recipient's balance is then updated.
 *   3. A failed balance update removes the row again and is reported as a failure, so a retry
 *      can never double-credit and a failure is never reported as success.
 *
 * Preserved: NPC owners are skipped (NPC financial treatment is unchanged), the charge side of
 * rent is untouched, and no historical reconciliation is performed.
 */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const caller = await base44.auth.me().catch((e) => (e?.status === 401 ? null : Promise.reject(e)));
    if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { dry_run = false, backdated = false } = await req.json().catch(() => ({}));
    const paymentDate = new Date();
    if (backdated) paymentDate.setDate(paymentDate.getDate() - 1);
    const billingPeriod = `${paymentDate.getFullYear()}-${String(paymentDate.getMonth() + 1).padStart(2, '0')}`;

    const results = [];
    const skipped = [];
    const failed = [];

    // Every location carrying rent is considered. Revenue must reach a recipient on another
    // account when the residence belongs to that account, so the scan is not limited to the
    // caller's own administrative ownership. Processing is idempotent per period.
    const allLocations = await base44.asServiceRole.entities.LocationReference
      .filter({}, '-created_date', 500).catch(() => []);

    const rentable = allLocations.filter((loc) => loc.owner_character_id
      && loc.rent_or_housing_cost > 0
      && (loc.resident_character_ids || []).length > 0);

    for (const loc of rentable) {
      const recipientId = loc.owner_character_id;
      const recipientLabel = loc.owner_character_name || loc.owner_npc_name || recipientId;

      // NPC owners keep their established treatment: no ledger, no credit.
      if (loc.owner_is_npc === true) {
        skipped.push({ location: loc.name, owner: recipientLabel, reason: 'npc_owner_skipped' });
        continue;
      }

      // ── RESOLVE THE DESIGNATED RECIPIENT ───────────────────────────────────
      // A Character id is credited through that character's own financial record, whichever
      // account owns them. A User id is credited through that account holder's own balance.
      const recipientCharacter = await base44.asServiceRole.entities.Character
        .get(recipientId).catch(() => null);
      const recipientUser = recipientCharacter
        ? null
        : await base44.asServiceRole.entities.User.get(recipientId).catch(() => null);

      if (!recipientCharacter && !recipientUser) {
        skipped.push({ location: loc.name, owner: recipientLabel, reason: 'recipient_not_resolvable' });
        continue;
      }

      let recipientKind = recipientCharacter ? 'character' : 'user';
      let financialRecord = null;
      let userSettings = null;

      if (recipientCharacter) {
        const fin = await base44.asServiceRole.entities.CharacterFinancial
          .filter({ character_id: recipientCharacter.id }, null, 1).catch(() => []);
        financialRecord = fin?.[0] || null;
        if (!financialRecord) {
          skipped.push({ location: loc.name, owner: recipientLabel, reason: 'no_financial_record' });
          continue;
        }
      } else {
        const rows = await base44.asServiceRole.entities.UserSettings
          .filter({ owner_email: recipientUser.email }, null, 1).catch(() => []);
        userSettings = rows?.[0] || null;
        if (!userSettings || typeof userSettings.user_balance !== 'number') {
          skipped.push({ location: loc.name, owner: recipientLabel, reason: 'account_holder_settings_unavailable' });
          continue;
        }
      }

      // ── IDEMPOTENCY: ONE CREDIT PER RECIPIENT, LOCATION AND PERIOD ─────────
      const ledgerRows = await base44.asServiceRole.entities.FinancialTransaction.filter({
        character_id: recipientKind === 'user' ? 'user' : recipientCharacter.id,
        transaction_type: 'rent',
        location_id: loc.id,
        direction: 'income',
      }, '-timestamp', 20).catch(() => []);

      const alreadyCredited = (ledgerRows || []).some((txn) => txn.timestamp
        && txn.timestamp.substring(0, 7) === billingPeriod
        && String(txn.description || '').includes('Rental income'));

      if (alreadyCredited) {
        skipped.push({ location: loc.name, owner: recipientLabel, reason: `already_credited_${billingPeriod}` });
        continue;
      }

      const totalRent = loc.rent_or_housing_cost;
      const residentCount = (loc.resident_character_ids || []).length;

      if (dry_run) {
        results.push({
          location_id: loc.id,
          location: loc.name,
          recipient_id: recipientId,
          recipient: recipientLabel,
          recipient_kind: recipientKind,
          rent_income: totalRent,
          resident_count: residentCount,
          billing_period: billingPeriod,
          status: 'dry_run',
        });
        continue;
      }

      const balanceBefore = recipientKind === 'character'
        ? financialRecord.current_balance
        : userSettings.user_balance;
      const newBalance = Math.round((balanceBefore + totalRent) * 100) / 100;

      // 1. The ledger row is the idempotency anchor and is written first.
      let ledgerRow = null;
      try {
        ledgerRow = await base44.asServiceRole.entities.FinancialTransaction.create({
          character_id: recipientKind === 'user' ? 'user' : recipientCharacter.id,
          character_name: recipientKind === 'user'
            ? (recipientUser.full_name || recipientUser.email)
            : recipientLabel,
          owner_email: recipientKind === 'user' ? recipientUser.email : (recipientCharacter.owner_email || loc.owner_email || null),
          sender_id: null,
          sender_type: 'system',
          sender_name: 'Rental Income',
          receiver_id: recipientId,
          receiver_type: recipientKind,
          receiver_name: recipientLabel,
          amount: totalRent,
          direction: 'income',
          transaction_type: 'rent',
          description: `Rental income — ${loc.name} | ${residentCount} tenant(s) | period: ${billingPeriod}`,
          location_id: loc.id,
          location_name: loc.name,
          balance_after: newBalance,
          timestamp: paymentDate.toISOString(),
        });
      } catch (ledgerError) {
        failed.push({ location: loc.name, recipient: recipientLabel, error: `ledger_write_failed: ${ledgerError?.message}` });
        continue;
      }

      // 2. Then the balance. A failure removes the row so nothing is half-applied.
      try {
        if (recipientKind === 'character') {
          await base44.asServiceRole.entities.CharacterFinancial.update(financialRecord.id, {
            current_balance: newBalance,
            total_income: Math.round(((financialRecord.total_income || 0) + totalRent) * 100) / 100,
          });
        } else {
          await base44.asServiceRole.entities.UserSettings.update(userSettings.id, {
            user_balance: newBalance,
          });
        }
      } catch (balanceError) {
        await base44.asServiceRole.entities.FinancialTransaction.delete(ledgerRow.id).catch(() => {});
        failed.push({ location: loc.name, recipient: recipientLabel, error: `balance_update_failed: ${balanceError?.message}` });
        continue;
      }

      // 3. Verify the persisted balance actually moved before reporting success.
      const verified = recipientKind === 'character'
        ? (await base44.asServiceRole.entities.CharacterFinancial.get(financialRecord.id).catch(() => null))?.current_balance
        : (await base44.asServiceRole.entities.UserSettings.get(userSettings.id).catch(() => null))?.user_balance;

      if (Math.abs(Number(verified) - newBalance) > 0.009) {
        failed.push({
          location: loc.name,
          recipient: recipientLabel,
          error: 'balance_verification_failed',
          expected: newBalance,
          actual: verified ?? null,
        });
        continue;
      }

      console.log(`[processLandlordRentIncome] Credited $${totalRent} → ${recipientLabel} (${recipientKind}) for ${loc.name} | period=${billingPeriod}`);

      results.push({
        location_id: loc.id,
        location: loc.name,
        recipient_id: recipientId,
        recipient: recipientLabel,
        recipient_kind: recipientKind,
        rent_income: totalRent,
        resident_count: residentCount,
        new_balance: newBalance,
        billing_period: billingPeriod,
        payment_date: paymentDate.toISOString(),
        status: 'success',
      });
    }

    return Response.json({
      success: failed.length === 0,
      credited: results.filter((r) => r.status === 'success').length,
      dry_run_count: results.filter((r) => r.status === 'dry_run').length,
      skipped: skipped.length,
      failed: failed.length,
      billing_period: billingPeriod,
      results,
      skipped_details: skipped,
      failures: failed,
    });
  } catch (error) {
    console.error('[processLandlordRentIncome] Fatal:', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});