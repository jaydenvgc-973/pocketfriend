import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

// Retry helper with exponential backoff
const retryWithBackoff = async (fn, maxRetries = 3) => {
  let lastError;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (error.message?.includes('Rate limit')) {
        const delay = Math.pow(2, attempt) * 1000; // 1s, 2s, 4s
        await new Promise(r => setTimeout(r, delay));
      } else {
        throw error;
      }
    }
  }
  throw lastError;
};

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Fetch all active characters with retry
    const allCharacters = await retryWithBackoff(() => 
      base44.entities.Character.filter({ status: 'active' })
    );
    const results = {
      processed: 0,
      businesses: 0,
      failed: 0,
      details: []
    };

    for (const character of allCharacters) {
      try {
        // Collect all businesses (custom + location-based)
        const customBusinesses = character.businesses || [];
        const ownedLocations = await retryWithBackoff(() =>
          base44.entities.LocationReference.filter({ 
            owner_character_id: character.id 
          })
        );

        const allBusinesses = [
          ...customBusinesses,
          ...ownedLocations.map(loc => ({
            id: loc.id,
            name: loc.name,
            income: loc.income_generated || 0,
            isLocationBased: true,
            linkedLocationId: loc.id
          }))
        ];

        // Process each business with income
        for (const business of allBusinesses) {
          if (!business.income || business.income === 0) continue;

          try {
            // Get or create financial record
            let financial = (await retryWithBackoff(() =>
              base44.entities.CharacterFinancial.filter({ 
                character_id: character.id 
              })
            ))[0];

            if (!financial) {
              financial = await retryWithBackoff(() => base44.entities.CharacterFinancial.create({
                character_id: character.id,
                character_name: character.name,
                current_balance: 6000,
                total_income: 0,
                total_expenses: 0,
              }));
            }

            const newBalance = financial.current_balance + business.income;

            // Update financial record with retry
            await retryWithBackoff(() => base44.entities.CharacterFinancial.update(financial.id, {
              current_balance: newBalance,
              total_income: financial.total_income + business.income,
            }));

            // Create transaction with retry
            await retryWithBackoff(() => base44.entities.FinancialTransaction.create({
              character_id: character.id,
              character_name: character.name,
              sender_id: 'system',
              sender_type: 'system',
              sender_name: 'Business System',
              receiver_id: character.id,
              receiver_type: 'character',
              receiver_name: character.name,
              amount: business.income,
              direction: 'income',
              transaction_type: 'income',
              description: `Monthly business income from ${business.name}`,
              balance_after: newBalance,
              timestamp: new Date().toISOString(),
            }));

            results.businesses++;
            results.details.push({
              characterName: character.name,
              businessName: business.name,
              amount: business.income,
              newBalance: newBalance,
              status: 'success'
            });
          } catch (bizErr) {
            results.failed++;
            results.details.push({
              characterName: character.name,
              businessName: business.name,
              error: bizErr.message,
              status: 'failed'
            });
          }
        }

        if (allBusinesses.filter(b => b.income > 0).length > 0) {
          results.processed++;
        }
      } catch (charErr) {
        results.failed++;
        console.error(`Error processing character ${character.id}:`, charErr);
      }
    }

    // ── LOCATIONS WHOSE SIGNED RECIPIENT IS THE ACCOUNT HOLDER ───────────────
    // The location page signs its own recipient in owner_character_id: a character, or the
    // account holder themselves (the page stores their User id). When it is the account
    // holder, that business income is theirs because they are the SIGNED RECIPIENT — never
    // because the account owns the location record. Character recipients were paid above.
    const allLocations = await retryWithBackoff(() =>
      base44.asServiceRole.entities.LocationReference.filter({}, null, 1000)
    ).catch(() => []);
    const allUsers = await retryWithBackoff(() =>
      base44.asServiceRole.entities.User.list('-created_date', 200)
    ).catch(() => []);
    const userById = new Map((allUsers || []).map(u => [u.id, u]));
    const characterIds = new Set(allCharacters.map(c => c.id));

    for (const loc of allLocations) {
      try {
        const income = loc.income_generated || 0;
        const recipientId = loc.owner_character_id;
        if (income <= 0 || !recipientId) continue;
        if (loc.owner_is_npc === true) continue;        // NPC owner — no ledger
        if (characterIds.has(recipientId)) continue;     // character recipient — paid above

        const recipient = userById.get(recipientId);
        if (!recipient) continue;                        // nothing resolvable — nobody is paid
        // The signed recipient must be the account that owns the location record.
        if (String(loc.owner_email || '').toLowerCase() !== String(recipient.email || '').toLowerCase()) continue;

        const settingsList = await retryWithBackoff(() =>
          base44.asServiceRole.entities.UserSettings.filter({ owner_email: recipient.email }, null, 1)
        ).catch(() => []);
        const settings = settingsList?.[0] || null;
        if (!settings || typeof settings.user_balance !== 'number') {
          results.failed++;
          results.details.push({
            location: loc.name,
            recipient: recipient.email,
            error: 'account holder has no settings balance',
            status: 'failed',
          });
          continue;
        }

        const newBalance = Math.round((settings.user_balance + income) * 100) / 100;
        await retryWithBackoff(() =>
          base44.asServiceRole.entities.UserSettings.update(settings.id, { user_balance: newBalance })
        );

        await retryWithBackoff(() => base44.asServiceRole.entities.FinancialTransaction.create({
          character_id: 'user',
          character_name: recipient.full_name || recipient.email,
          owner_email: recipient.email,
          sender_id: 'system',
          sender_type: 'system',
          sender_name: 'Business System',
          receiver_id: recipient.id,
          receiver_type: 'user',
          receiver_name: recipient.full_name || recipient.email,
          amount: income,
          direction: 'income',
          transaction_type: 'income',
          description: `Monthly business income from ${loc.name}`,
          location_id: loc.id,
          location_name: loc.name,
          balance_after: newBalance,
          timestamp: new Date().toISOString(),
        }));

        results.businesses++;
        results.details.push({
          location: loc.name,
          recipient: recipient.email,
          amount: income,
          newBalance,
          status: 'credited_to_account_holder',
        });
      } catch (locErr) {
        results.failed++;
        results.details.push({ location: loc.name, error: locErr.message, status: 'failed' });
      }
    }

    return Response.json({
      success: true,
      ...results,
      message: `Processed ${results.processed} characters with ${results.businesses} business income payments`,
    });
  } catch (error) {
    console.error('Monthly business income error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});