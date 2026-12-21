/**
 * executeSceneTransaction — Scene Transaction Authority
 *
 * The ONLY function that may update user or character balances for Scene actions.
 * All Scene UI code must route through this function. Direct balance updates in UI are forbidden.
 *
 * Validates ALL of the following before any deduction:
 * - action is explicitly paid (is_paid === true)
 * - action_class is 'purchase', 'service', or 'fee'
 * - cost is a real positive number (no invented, fallback, or random prices)
 * - payer is explicitly defined
 * - action_id exists
 * - source context exists (purchase_source for purchase, service_source for service, fee_source for fee)
 *
 * After every successful user balance deduction, writes a FinancialTransaction record
 * for full ledger traceability and audit support.
 *
 * Rejects any transaction that does not meet ALL criteria.
 */

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const data = await req.json();
    const {
      action_class,
      is_paid,
      cost,
      payer_type,
      action_id,
      purchase_source,
      service_source,
      fee_source,
      action_label,
      location_name,
      character_id,
      // Extended context fields (from ProductPurchaseModal and product card)
      item_label,
      item_category,
      target_character_id,
      target_character_name,
      scene_instance_id,
    } = data;

    // ── TRANSACTION AUTHORITY VALIDATION ────────────────────────────────────────
    // Every check must pass. Any failure = no transaction.

    if (is_paid !== true) {
      return Response.json({ error: 'Transaction rejected: action.is_paid must be true' }, { status: 400 });
    }

    if (!action_class || !['purchase', 'service', 'fee'].includes(action_class)) {
      return Response.json({ error: `Transaction rejected: invalid action_class "${action_class}". Only purchase, service, or fee may be paid.` }, { status: 400 });
    }

    const numericCost = Number(cost);
    if (!numericCost || numericCost <= 0 || !isFinite(numericCost)) {
      return Response.json({ error: 'Transaction rejected: cost must be a real positive number' }, { status: 400 });
    }

    if (!payer_type) {
      return Response.json({ error: 'Transaction rejected: payer_type is required' }, { status: 400 });
    }

    if (!action_id) {
      return Response.json({ error: 'Transaction rejected: action_id is required' }, { status: 400 });
    }

    // Source context: class-specific validation
    if (action_class === 'purchase' && !purchase_source) {
      return Response.json({ error: 'Transaction rejected: purchase_source is required for purchase class' }, { status: 400 });
    }
    // For service and fee, also accept a general source fallback
    const hasSource = purchase_source || service_source || fee_source;
    if (!hasSource) {
      return Response.json({ error: 'Transaction rejected: source context required (purchase_source, service_source, or fee_source)' }, { status: 400 });
    }

    // ── EXECUTE TRANSACTION ──────────────────────────────────────────────────────

    if (payer_type === 'user') {
      // Fetch user settings scoped to authenticated user only
      const settingsList = await base44.entities.UserSettings.filter({ owner_email: user.email });
      const settings = settingsList[0];
      if (!settings) {
        return Response.json({ error: 'User settings not found' }, { status: 404 });
      }

      const currentBalance = typeof settings.user_balance === 'number' ? settings.user_balance : 6000;

      // Affordability check — server-side authority; UI pre-check is advisory only
      if (currentBalance < numericCost) {
        return Response.json({ error: 'Transaction rejected: insufficient balance', balance: currentBalance, cost: numericCost }, { status: 400 });
      }

      const newBalance = currentBalance - numericCost;

      // ── BUILD AND VALIDATE LEDGER RECORD FIRST ───────────────────────────────────
      // Build the ledger entry BEFORE any balance change — ensures we know what we're creating
      const now = new Date().toISOString();

      // A purchase made FOR a character is a gift: the row belongs to that character so it
      // appears in their own statement, and it is goods received — not money they spent.
      // The account holder's balance still pays for it.
      const isGift = !!target_character_id;
      let recipientBalance = null;
      if (isGift) {
        const recipientFinancial = await base44.asServiceRole.entities.CharacterFinancial
          .filter({ character_id: target_character_id })
          .then((rows) => rows[0])
          .catch(() => null);
        recipientBalance = typeof recipientFinancial?.current_balance === 'number'
          ? recipientFinancial.current_balance
          : null;
      }

      const ledgerPayload = {
        // Ownership / scope
        // character_id is a REQUIRED string on FinancialTransaction and must never be null.
        // When the purchase is for a character, the row belongs to that character. When the
        // account holder buys for themselves there is no character, so the row is recorded
        // as their own ledger entry under the established 'user' id — the same convention
        // already used by transferMoneyBetweenCharacters and processVGCMobileBills.
        character_id: target_character_id || 'user',
        character_name: target_character_id ? (target_character_name || null) : (user.full_name || 'Player'),
        // The account whose ledger this row is. A user-ledger row belongs to this account only,
        // so no other account's Transaction History can ever read it.
        owner_email: user.email,
        sender_id: user.id,
        sender_type: 'user',
        sender_name: user.full_name || user.email,
        receiver_id: target_character_id || null,
        receiver_type: isGift ? 'character' : 'system',
        receiver_name: isGift ? (target_character_name || 'Character') : (location_name || 'Scene'),
        // Transaction amounts
        amount: numericCost,
        // Goods received by a character are income in their ledger; their own money is untouched.
        direction: isGift ? 'income' : 'expense',
        // Classification
        transaction_type: isGift ? 'gift' : 'scene_purchase',
        description: isGift
          ? `Gift from ${user.full_name || 'the account holder'}: ${action_label || item_label || 'Scene purchase'}${location_name ? ` at ${location_name}` : ''}`
          : [
            action_label || item_label || 'Scene purchase',
            location_name ? `at ${location_name}` : null,
          ].filter(Boolean).join(' '),
        // Location
        location_id: null,
        location_name: location_name || null,
        // Balance snapshot — the recipient's own balance, which a gift never changes.
        balance_after: isGift ? recipientBalance : newBalance,
        // Timestamp
        timestamp: now,
      };

      // ── EXECUTE TRANSACTION WITH LEDGER GUARANTEE ────────────────────────────────
      // Deduct balance, then immediately create ledger. If ledger fails, restore balance.
      // NO BALANCE CHANGE IS FINAL WITHOUT A LEDGER ENTRY.

      // Declared in this scope: the success response below reports the ledger row's id,
      // so the reference must survive the block that creates it.
      let ledgerRecord = null;

      try {
        // Step 1: Deduct balance
        await base44.entities.UserSettings.update(settings.id, { user_balance: newBalance });

        // Step 2: Create ledger record — REQUIRED for transaction to be valid
        try {
          ledgerRecord = await base44.entities.FinancialTransaction.create(ledgerPayload);
        } catch (ledgerErr) {
          // LEDGER CREATION FAILED — Restore the balance and reject the entire transaction
          console.error(`[executeSceneTransaction] CRITICAL: Ledger creation failed. Restoring balance. action_id=${action_id}, user=${user.email}, cost=${numericCost}. Error: ${ledgerErr.message}`);
          
          try {
            await base44.entities.UserSettings.update(settings.id, { user_balance: currentBalance });
            console.log(`[executeSceneTransaction] Balance restored to ${currentBalance} after ledger failure`);
          } catch (restoreErr) {
            // CATASTROPHIC: Cannot restore balance
            console.error(`[executeSceneTransaction] CATASTROPHIC: Failed to restore balance after ledger failure. user=${user.email}, failed_balance=${newBalance}, intended_restore=${currentBalance}. Restore error: ${restoreErr.message}`);
            return Response.json({ 
              error: 'Transaction rejected: ledger record could not be created, and balance restoration encountered an error. Contact support immediately.',
              critical: true,
              user_email: user.email,
              action_id
            }, { status: 500 });
          }

          return Response.json({ 
            error: 'Transaction rejected: ledger record could not be created. Balance has been restored. Please try again.',
            action_id,
            payer: 'user'
          }, { status: 500 });
        }
      } catch (balanceErr) {
        // Balance update failed before we even tried the ledger
        console.error(`[executeSceneTransaction] Balance update failed: ${balanceErr.message}`);
        return Response.json({ 
          error: 'Transaction rejected: balance update failed',
          action_id 
        }, { status: 500 });
      }

      console.log(`[executeSceneTransaction] USER transaction approved + ledger created: ${action_class} "${action_label}" at ${location_name} — $${numericCost} deducted. Balance: ${currentBalance} → ${newBalance}`);

      // The account holder's Dashboard balance reflects the authoritative settings balance
      // immediately. A sync failure never turns an approved transaction into a failure.
      await base44.asServiceRole.functions.invoke('syncUserAccountFields', { ownerEmail: user.email })
        .catch((e) => console.error(`[executeSceneTransaction] Account synchronization failed for ${user.email}: ${e?.message}`));

      return Response.json({
        success: true,
        transaction_class: action_class,
        action_id,
        transaction_id: ledgerRecord?.id || null,
        amount_charged: numericCost,
        balance_before: currentBalance,
        balance_after: newBalance,
        payer: 'user',
        ledger_verified: true
      });

    } else if (payer_type === 'character' && character_id) {
      // Character pays — the character's own established finances are charged through the
      // existing character expense pipeline (recordCharacterExpense), which writes the
      // FinancialTransaction ledger entry and deducts the character's balance.
      //
      // THE SELECTED PAYER IS THE PAYER. The payer's own record is read, so its own class and
      // its own account decide what happens — never the person operating the interface.
      const payerCharacter = await base44.asServiceRole.entities.Character.get(character_id).catch(() => null);
      if (!payerCharacter) {
        return Response.json({ error: 'Character not found' }, { status: 404 });
      }
      // An account's money may only be spent by that account (administrators excepted).
      if (payerCharacter.owner_email && payerCharacter.owner_email !== user.email && user.role !== 'admin') {
        return Response.json({ error: 'Transaction rejected: this character does not belong to your account' }, { status: 403 });
      }

      // ── NPC EXEMPTION ────────────────────────────────────────────────────────
      // An NPC purchase completes without deducting money from the NPC's balance, and that
      // exemption NEVER falls back to the account holder's balance.
      const NPC_PAYER_CLASSES = ['npc_regular', 'npc_family_member', 'npc_fictitious'];
      if (NPC_PAYER_CLASSES.includes(payerCharacter.character_type)) {
        console.log(`[executeSceneTransaction] NPC purchase exempt from deduction: ${payerCharacter.name} (${character_id}) — ${action_class} "${action_label}". No balance was touched.`);
        return Response.json({
          success: true,
          transaction_class: action_class,
          action_id,
          transaction_id: null,
          amount_charged: 0,
          balance_after: null,
          payer: 'character',
          character_id,
          exempt: true,
        });
      }

      const financial = await base44.asServiceRole.entities.CharacterFinancial
        .filter({ character_id })
        .then((rows) => rows[0]);

      if (!financial) {
        return Response.json({ error: 'Character financial record not found' }, { status: 404 });
      }

      const characterBalance = typeof financial.current_balance === 'number' ? financial.current_balance : 0;
      if (characterBalance < numericCost) {
        return Response.json({ error: 'Transaction rejected: insufficient balance', balance: characterBalance, cost: numericCost }, { status: 400 });
      }

      // A character buying FOR another character: the payer's own expense row is written by
      // the existing expense pipeline, and the recipient gets the matching gift row so the
      // purchase is visible in their statement too. Their balance is not touched.
      const giftedTo = target_character_id && target_character_id !== character_id ? target_character_id : null;

      const expense = await base44.functions.invoke('recordCharacterExpense', {
        characterId: character_id,
        amount: numericCost,
        transactionType: 'scene_purchase',
        description: `${action_label || `Scene ${action_class}`}${location_name ? ` at ${location_name}` : ''}${giftedTo ? ` (gift for ${target_character_name || 'another character'})` : ''}`,
        locationName: location_name || null,
      });

      if (expense?.data?.success !== true) {
        return Response.json({ error: expense?.data?.error || 'Character transaction failed' }, { status: 500 });
      }

      if (giftedTo) {
        const recipientFinancial = await base44.asServiceRole.entities.CharacterFinancial
          .filter({ character_id: giftedTo })
          .then((rows) => rows[0])
          .catch(() => null);
        await base44.asServiceRole.entities.FinancialTransaction.create({
          character_id: giftedTo,
          character_name: target_character_name || recipientFinancial?.character_name || null,
          sender_id: character_id,
          sender_type: 'character',
          sender_name: financial.character_name || null,
          receiver_id: giftedTo,
          receiver_type: 'character',
          receiver_name: target_character_name || null,
          amount: numericCost,
          direction: 'income',
          transaction_type: 'gift',
          description: `Gift from ${financial.character_name || 'another character'}: ${action_label || item_label || 'Scene purchase'}${location_name ? ` at ${location_name}` : ''}`,
          location_id: null,
          location_name: location_name || null,
          balance_after: typeof recipientFinancial?.current_balance === 'number' ? recipientFinancial.current_balance : null,
          timestamp: new Date().toISOString(),
        }).catch((giftErr) => {
          // The payer was already charged and their ledger row exists; a failed gift row
          // must not turn a completed purchase into a failure.
          console.error(`[executeSceneTransaction] Gift ledger row failed for recipient ${giftedTo}: ${giftErr.message}`);
        });
      }

      console.log(`[executeSceneTransaction] CHARACTER transaction approved: ${action_class} "${action_label}" — character ${character_id} charged $${numericCost}`);

      return Response.json({
        success: true,
        transaction_class: action_class,
        action_id,
        transaction_id: expense.data.transactionId || null,
        amount_charged: numericCost,
        balance_after: expense.data.newBalance,
        payer: 'character',
        character_id
      });
    }

    return Response.json({ error: 'Unknown payer_type — must be "user" or "character"' }, { status: 400 });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});