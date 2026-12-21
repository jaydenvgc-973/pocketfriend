import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * processMonthlyVGCMobileBilling — the monthly VGC Mobile bill for every active character.
 *
 * Each character is charged their own bill, and the revenue is credited to the account that
 * OWNS that character — resolved from Character.owner_email to that account's specific User
 * record and its own UserSettings. The account running or viewing the automation is never
 * the recipient, and revenue is never pooled into one account's settings record.
 *
 * One bill per character per calendar month (Eastern Time): a second run in the same month
 * charges nothing, so two billing pathways can never charge the same month twice.
 */

const VGC_MOBILE_MONTHLY_COST = 50;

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
  try {
    const base44 = createClientFromRequest(req);

    const allChars = await base44.asServiceRole.entities.Character.filter(
      { status: 'active' },
      null,
      1000
    );

    const now = new Date();
    const billingMonth = now.toLocaleDateString('en-US', {
      timeZone: 'America/New_York', month: 'long', year: 'numeric',
    });
    const monthKey = easternMonthKey(now.toISOString());
    let successCount = 0;
    let skippedCount = 0;
    let unownedCount = 0;
    let failureCount = 0;

    for (const char of allChars) {
      try {
        if (await alreadyBilledThisMonth(base44, char.id, monthKey)) {
          skippedCount++;
          continue;
        }

        const financialRecs = await base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: char.id });
        let financial = financialRecs[0];

        if (!financial) {
          const transactions = await base44.asServiceRole.entities.FinancialTransaction.filter({ character_id: char.id }, null, 1);
          let startingBalance = 6000;
          if (transactions.length > 0) {
            const allTxns = await base44.asServiceRole.entities.FinancialTransaction.filter({ character_id: char.id }, null, 500);
            startingBalance = 6000;
            for (const tx of allTxns) {
              if (tx.direction === 'income') startingBalance += tx.amount || 0;
              else if (tx.direction === 'expense') startingBalance -= tx.amount || 0;
            }
          }
          financial = await base44.asServiceRole.entities.CharacterFinancial.create({
            character_id: char.id,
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

        await base44.asServiceRole.entities.FinancialTransaction.create({
          character_id: char.id,
          character_name: char.name,
          owner_email: char.owner_email || null,
          sender_id: 'vgc_mobile_system',
          sender_type: 'system',
          sender_name: 'VGC Mobile',
          receiver_id: char.id,
          receiver_type: 'character',
          receiver_name: char.name,
          amount: VGC_MOBILE_MONTHLY_COST,
          direction: 'expense',
          transaction_type: 'utilities',
          description: `VGC Mobile monthly phone bill (${billingMonth})`,
          timestamp: now.toISOString(),
          balance_after: newBalance,
        });

        // Revenue to the account that owns THIS character — never a shared or first record.
        const owner = await resolveAccountOwner(base44, char);
        if (!owner) {
          unownedCount++;
          console.warn(`[processMonthlyVGCMobileBilling] ${char.name} has no resolvable owning account (owner_email="${char.owner_email || ''}"). No account was credited.`);
          successCount++;
          continue;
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

        successCount++;
      } catch (err) {
        console.error(`[processMonthlyVGCMobileBilling] Failed to charge ${char.name}:`, err.message);
        failureCount++;
      }
    }

    console.log(`[processMonthlyVGCMobileBilling] Charged ${successCount}, skipped ${skippedCount} (already billed), ${unownedCount} with no resolvable owner, ${failureCount} failures`);

    return Response.json({
      success: failureCount === 0,
      totalCharacters: allChars.length,
      charged: successCount,
      skipped_already_billed: skippedCount,
      unowned_characters: unownedCount,
      failed: failureCount,
      month: billingMonth,
    });
  } catch (error) {
    console.error('[processMonthlyVGCMobileBilling]', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});