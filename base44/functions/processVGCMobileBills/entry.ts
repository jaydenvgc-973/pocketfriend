/**
 * processVGCMobileBills
 *
 * Monthly VGC Mobile phone bills. Dual-ledger: the character gets an expense, and the account
 * that OWNS that character gets the matching income.
 *
 * ATTRIBUTION: each payment is credited to the account resolved from Character.owner_email to
 * that account's specific User record and its own UserSettings. A scheduled run with no signed-in
 * caller processes every account, and every character is still credited only to its own owner —
 * the first UserSettings record in the app is never used as a recipient.
 *
 * IDEMPOTENCY: one bill per character per calendar month (Eastern Time), so this pathway and
 * any other monthly billing pathway can never charge the same month twice.
 */

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

const easternMonthKey = (value) => new Date(value).toLocaleDateString('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
});

const resolveAccountOwner = async (base44, character) => {
  const email = String(character?.owner_email || '').trim().toLowerCase();
  if (!email) return null;
  const users = await base44.asServiceRole.entities.User.filter({ email }, null, 5).catch(() => []);
  const user = (users || [])[0] || null;
  const settingsRows = await base44.asServiceRole.entities.UserSettings
    .filter({ owner_email: email }, null, 5)
    .catch(() => []);
  const settings = (settingsRows || [])[0] || null;
  if (!user || !settings) return null;
  return { email, userId: user.id, fullName: user.full_name || user.email, settings };
};

const alreadyBilledThisMonth = async (base44, characterId, monthKey) => {
  const rows = await base44.asServiceRole.entities.FinancialTransaction
    .filter({ character_id: characterId, transaction_type: 'utilities' }, '-timestamp', 50)
    .catch(() => []);
  return (rows || []).some((row) => /vgc mobile/i.test(String(row.description || ''))
    && row.timestamp
    && easternMonthKey(row.timestamp) === monthKey);
};

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);

  // A signed-in caller bills their own account's characters; a scheduled run (no caller)
  // bills every account, each character still credited to its own owner.
  const user = await base44.auth.me().catch(() => null);
  const now = new Date().toISOString();
  const monthKey = easternMonthKey(now);

  const query = user ? { owner_email: user.email, status: 'active' } : { status: 'active' };
  const characters = await base44.asServiceRole.entities.Character.filter(query, null, 1000);

  const results = [];
  const skipped = [];
  const unowned = [];

  for (const char of characters) {
    if (await alreadyBilledThisMonth(base44, char.id, monthKey)) {
      skipped.push({ character: char.name, reason: 'already_billed_this_month' });
      continue;
    }

    const financials = await base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: char.id });
    const financial = financials[0];
    if (!financial) continue;

    const phoneBillExpense = (financial.other_monthly_expenses || []).find(
      (e) => e.name?.toLowerCase().includes('vgc mobile') || (e.type === 'cell_phone' && e.name?.toLowerCase().includes('vgc'))
    );
    const billAmount = phoneBillExpense?.amount || 80;

    const newCharBalance = (financial.current_balance || 0) - billAmount;
    const newTotalExpenses = (financial.total_expenses || 0) + billAmount;

    const updatedExpenses = (financial.other_monthly_expenses || []).map((e) => {
      if (e.name?.toLowerCase().includes('vgc mobile') || (e.type === 'cell_phone' && e.name?.toLowerCase().includes('vgc'))) {
        return { ...e, total_paid: (e.total_paid || 0) + billAmount, last_payment_date: now };
      }
      return e;
    });

    await base44.asServiceRole.entities.CharacterFinancial.update(financial.id, {
      current_balance: newCharBalance,
      total_expenses: newTotalExpenses,
      other_monthly_expenses: updatedExpenses,
    });

    await base44.asServiceRole.entities.FinancialTransaction.create({
      character_id: char.id,
      character_name: char.name,
      owner_email: char.owner_email || null,
      sender_id: char.id,
      sender_type: 'character',
      sender_name: char.name,
      receiver_id: 'vgc_mobile',
      receiver_type: 'system',
      receiver_name: 'VGC Mobile',
      amount: billAmount,
      direction: 'expense',
      transaction_type: 'utilities',
      description: `VGC Mobile - Monthly Phone Bill`,
      balance_after: newCharBalance,
      timestamp: now,
    });

    // Income for the account that owns this character — resolved to that specific account.
    const owner = await resolveAccountOwner(base44, char);
    if (!owner) {
      unowned.push({ character: char.name, owner_email: char.owner_email || null });
      continue;
    }

    const currentUserBalance = typeof owner.settings.user_balance === 'number' ? owner.settings.user_balance : 6000;
    const newUserBalance = currentUserBalance + billAmount;
    await base44.asServiceRole.entities.UserSettings.update(owner.settings.id, {
      user_balance: newUserBalance,
      vgc_mobile_revenue: (owner.settings.vgc_mobile_revenue || 0) + billAmount,
    });

    await base44.asServiceRole.entities.FinancialTransaction.create({
      character_id: 'user',
      character_name: owner.fullName,
      owner_email: owner.email,
      sender_id: char.id,
      sender_type: 'character',
      sender_name: char.name,
      receiver_id: owner.userId,
      receiver_type: 'user',
      receiver_name: owner.fullName,
      amount: billAmount,
      direction: 'income',
      transaction_type: 'income',
      description: `VGC Mobile - Customer Payment from ${char.name}`,
      balance_after: newUserBalance,
      timestamp: now,
    });

    // The owning account's Dashboard balance and VGC Mobile revenue reflect this payment now.
    await base44.asServiceRole.functions.invoke('syncUserAccountFields', { ownerEmail: owner.email })
      .catch((e) => console.error(`[processVGCMobileBills] Account synchronization failed for ${owner.email}: ${e?.message}`));

    results.push({ character: char.name, amount: billAmount, newCharBalance, revenue_owner_email: owner.email });
  }

  return Response.json({
    processed: results.length,
    skipped_already_billed: skipped.length,
    unowned_characters: unowned,
    results,
  });
});