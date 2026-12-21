import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * chargeVGCMobileBill — charges ONE character a monthly VGC Mobile bill and credits the
 * revenue to the account that OWNS that character.
 *
 * OWNERSHIP AUTHORITY: the recipient is resolved from the character's own ownership
 * (Character.owner_email → that account's User record → that account's UserSettings).
 * The authenticated caller, the account viewing the transaction, administrative status,
 * shared business names, cross-account relationships and cross-account contacts never
 * decide who is paid. When the owning account cannot be resolved, nobody is credited —
 * revenue is never redirected to another account.
 *
 * IDEMPOTENCY: a character is billed once per calendar month (Eastern Time). A second run
 * in the same month charges nothing, so two billing pathways can never charge twice.
 */

const VGC_MOBILE_MONTHLY_COST = 50;

/** The Eastern-Time calendar month a timestamp belongs to — the app's authoritative clock. */
const easternMonthKey = (value) => new Date(value).toLocaleDateString('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
});

/**
 * The account entitled to this character's payment: its own owner, resolved to a specific
 * User record and that account's own settings. Never a generic user, never another account.
 */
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

const alreadyBilledThisMonth = async (base44, characterId) => {
  const rows = await base44.asServiceRole.entities.FinancialTransaction
    .filter({ character_id: characterId, transaction_type: 'utilities' }, '-timestamp', 50)
    .catch(() => []);
  const current = easternMonthKey(new Date().toISOString());
  return (rows || []).some((row) => /vgc mobile/i.test(String(row.description || ''))
    && row.timestamp
    && easternMonthKey(row.timestamp) === current);
};

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { characterId, billingMonth } = await req.json();

    if (!characterId) return Response.json({ error: 'characterId required' }, { status: 400 });

    const char = await base44.asServiceRole.entities.Character.get(characterId).catch(() => null);
    if (!char) return Response.json({ error: 'Character not found' }, { status: 404 });

    const now = new Date();
    const displayMonth = billingMonth || now.toLocaleDateString('en-US', {
      timeZone: 'America/New_York', month: 'long', year: 'numeric',
    });

    // One bill per character per month — no pathway may charge the same month twice.
    if (await alreadyBilledThisMonth(base44, characterId)) {
      return Response.json({
        success: true,
        skipped: true,
        reason: 'already_billed_this_month',
        characterId,
        amount: 0,
        message: `VGC Mobile was already billed for ${char.name} this month. Nothing was charged.`,
      });
    }

    // Fetch or create CharacterFinancial (the character's own established balance).
    const financialRecs = await base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: characterId });
    let financial = financialRecs[0];

    if (!financial) {
      const transactions = await base44.asServiceRole.entities.FinancialTransaction.filter({ character_id: characterId }, null, 1);
      let startingBalance = 6000;
      if (transactions.length > 0) {
        const allTxns = await base44.asServiceRole.entities.FinancialTransaction.filter({ character_id: characterId }, null, 500);
        startingBalance = 6000;
        for (const tx of allTxns) {
          if (tx.direction === 'income') startingBalance += tx.amount || 0;
          else if (tx.direction === 'expense') startingBalance -= tx.amount || 0;
        }
      }
      financial = await base44.asServiceRole.entities.CharacterFinancial.create({
        character_id: characterId,
        character_name: char.name,
        owner_email: char.owner_email || null,
        current_balance: Math.max(0, startingBalance),
      });
    }

    const newBalance = Math.max(0, (financial.current_balance || 6000) - VGC_MOBILE_MONTHLY_COST);
    await base44.asServiceRole.entities.CharacterFinancial.update(financial.id, {
      current_balance: newBalance,
      total_expenses: (financial.total_expenses || 0) + VGC_MOBILE_MONTHLY_COST,
    });

    const transaction = await base44.asServiceRole.entities.FinancialTransaction.create({
      character_id: characterId,
      character_name: char.name,
      owner_email: char.owner_email || null,
      sender_id: 'vgc_mobile_system',
      sender_type: 'system',
      sender_name: 'VGC Mobile',
      receiver_id: characterId,
      receiver_type: 'character',
      receiver_name: char.name,
      amount: VGC_MOBILE_MONTHLY_COST,
      direction: 'expense',
      transaction_type: 'utilities',
      description: `VGC Mobile monthly phone bill (${displayMonth})`,
      timestamp: now.toISOString(),
      balance_after: newBalance,
    });

    // ── REVENUE BELONGS TO THE ACCOUNT THAT OWNS THIS CHARACTER ───────────────
    // Resolved to that account's specific User ID. No other account is ever credited,
    // and an unresolved owner never falls back to the caller or to any other user.
    const owner = await resolveAccountOwner(base44, char);
    if (!owner) {
      console.warn(`[chargeVGCMobileBill] Owner of ${char.name} could not be resolved (owner_email="${char.owner_email || ''}"). No account was credited.`);
      return Response.json({
        success: true,
        characterId,
        amount: VGC_MOBILE_MONTHLY_COST,
        newBalance,
        transactionId: transaction.id,
        revenue_credited: false,
        reason: 'owning_account_unresolved',
      });
    }

    const currentUserBalance = typeof owner.settings.user_balance === 'number' ? owner.settings.user_balance : 6000;
    const newUserBalance = currentUserBalance + VGC_MOBILE_MONTHLY_COST;
    await base44.asServiceRole.entities.UserSettings.update(owner.settings.id, {
      user_balance: newUserBalance,
      vgc_mobile_revenue: (owner.settings.vgc_mobile_revenue || 0) + VGC_MOBILE_MONTHLY_COST,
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
      amount: VGC_MOBILE_MONTHLY_COST,
      direction: 'income',
      transaction_type: 'income',
      description: `VGC Mobile - Customer Payment from ${char.name}`,
      balance_after: newUserBalance,
      timestamp: now.toISOString(),
    });

    // The owning account's Dashboard balance and VGC Mobile revenue reflect this payment now.
    await base44.asServiceRole.functions.invoke('syncUserAccountFields', { ownerEmail: owner.email })
      .catch((e) => console.error(`[chargeVGCMobileBill] Account synchronization failed for ${owner.email}: ${e?.message}`));

    return Response.json({
      success: true,
      characterId,
      amount: VGC_MOBILE_MONTHLY_COST,
      newBalance,
      transactionId: transaction.id,
      revenue_credited: true,
      revenue_owner_email: owner.email,
      revenue_owner_user_id: owner.userId,
    });
  } catch (error) {
    console.error('[chargeVGCMobileBill]', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});