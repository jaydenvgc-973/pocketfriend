import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

const VGC_MOBILE_MONTHLY_COST = 50;
const OFF_APP_RENT = 3000; // Default monthly rent for characters with no in-app home

/**
 * Determines if a character requires off-app rent:
 * - Must be an active_created_character
 * - Must have NO valid in-app home location (current_home_location_id is null/empty)
 * - Must NOT be homeless, in a shelter, or in a hotel (housing_context checks)
 */
function requiresOffAppRent(character) {
  if (character.character_type !== 'active_created_character') return false;
  if (character.current_home_location_id) return false; // has a real in-app home
  if (character.is_homeless) return false;
  if (character.housing_context === 'temporary_shelter' || character.housing_context === 'homeless_unsheltered') return false;
  if (character.temporary_housing_location_id) return false; // hotel/shelter
  return true;
}

/**
 * Charges off-app rent and updates CharacterFinancial.
 * Returns the new balance.
 */
async function chargeOffAppRent(base44, character, financial, label) {
  const amount = OFF_APP_RENT;
  const newBalance = Math.max(0, (financial.current_balance || 6000) - amount);
  await base44.asServiceRole.entities.CharacterFinancial.update(financial.id, {
    current_balance: newBalance,
    total_expenses: (financial.total_expenses || 0) + amount,
    last_updated: new Date().toISOString(),
  });
  await base44.asServiceRole.entities.FinancialTransaction.create({
    character_id: character.id,
    character_name: character.name,
    sender_id: 'rent_system',
    sender_type: 'system',
    sender_name: 'Rent System',
    receiver_id: character.id,
    receiver_type: 'character',
    receiver_name: character.name,
    amount,
    direction: 'expense',
    transaction_type: 'rent',
    description: `Off-app living situation rent (${label})`,
    timestamp: new Date().toISOString(),
    balance_after: newBalance,
  });
  console.log(`[onCharacterCreated] Off-app rent charged $${amount} (${label}) to ${character.name} — new balance: $${newBalance}`);
  return newBalance;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { data: character } = await req.json();

    if (!character || !character.id) {
      return Response.json({ error: 'No character data in payload' }, { status: 400 });
    }

    // ══════════════════════════════════════════════════════════════
    // OWNERSHIP RESOLUTION — CRITICAL
    // ══════════════════════════════════════════════════════════════
    // Entity automation payloads wrap all custom schema properties inside a nested
    // `data` sub-object. Root-level fields (id, created_by, created_date) are at
    // the top level. Custom fields like owner_email and owner_user_id live inside
    // character.data — NOT on character directly.
    //
    // WRONG: character.owner_email  → always undefined in automations
    // RIGHT: character.data?.owner_email  → correct value from the saved record
    //
    // We also fall back to the authoritative record if data is missing entirely.
    let ownerEmail = character.data?.owner_email || character.owner_email || null;
    let ownerUserId = character.data?.owner_user_id || character.owner_user_id || null;
    const characterType = character.data?.character_type || character.character_type || null;
    const characterStatus = character.data?.status || character.status || 'active';

    // If ownership fields are still missing, fetch the record authoritatively to repair inline.
    // This is a safety net — createCharacterWithRelationships always writes these fields,
    // but if they arrive null here, we recover rather than proceeding ownerless.
    if (!ownerEmail) {
      try {
        const authoritative = await base44.asServiceRole.entities.Character.get(character.id);
        if (authoritative) {
          ownerEmail = authoritative.owner_email || null;
          ownerUserId = authoritative.owner_user_id || ownerUserId;
          if (!ownerEmail) {
            console.error(`[onCharacterCreated] CRITICAL: Character "${character.name || character.id}" has no owner_email in saved record. This is a pipeline defect. Skipping ownership-dependent operations.`);
          }
        }
      } catch (fetchErr) {
        console.error('[onCharacterCreated] Failed to fetch authoritative character record:', fetchErr.message);
      }
    }

    // ── CHRONOLOGICAL PROFILE FIELDS ─────────────────────────────────────────
    // A recorded birthday establishes the character's birth year and their current age, and
    // both belong on the record itself. Every creation pathway passes through here, so the
    // fields are written once, here, for whichever pathway created the character. Only these
    // two fields are touched, and nothing is derived without a recorded birthday.
    try {
      const birthday = character.data?.birthday || character.birthday || null;
      if (birthday) {
        const born = String(birthday).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
        if (born) {
          const birthYear = Number(born[1]);
          const birthMonth = Number(born[2]);
          const birthDay = Number(born[3]);
          const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric',
          }).formatToParts(new Date());
          const read = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
          const today = { year: read('year'), month: read('month'), day: read('day') };
          let age = today.year - birthYear;
          if (today.month < birthMonth || (today.month === birthMonth && today.day < birthDay)) age -= 1;

          const chronological: Record<string, any> = {};
          if (Number(character.data?.birth_year ?? character.birth_year) !== birthYear) {
            chronological.birth_year = birthYear;
          }
          if (age >= 0 && Number(character.data?.age ?? character.age) !== age) {
            chronological.age = age;
          }
          if (Object.keys(chronological).length > 0) {
            await base44.asServiceRole.entities.Character.update(character.id, chronological);
          }
        }
      }
    } catch (chronoErr: any) {
      console.error('[onCharacterCreated] Failed to record birth year and age:', chronoErr?.message);
    }

    const isNPC = ['npc_regular', 'npc_family_member', 'npc_fictitious'].includes(characterType);
    const isActive = characterType === 'active_created_character';

    // ── NPC: Auto-assign VGC Towers as home (if not already set) ─────────────
    const currentHomeLocationId = character.data?.current_home_location_id || character.current_home_location_id;
    if (isNPC && !currentHomeLocationId) {
      try {
        if (ownerEmail) {
          const userVGCList = await base44.asServiceRole.entities.LocationReference.filter({
            owner_email: ownerEmail,
            name: 'VGC Towers',
          });
          const userVGC = userVGCList.find(l => l.scope !== 'shared') || userVGCList[0];

          if (userVGC) {
            const now = new Date().toISOString();
            // Initialize sleep rhythm — backfill only if missing (preserve existing schedules)
            const sleepPatch = {};
            const sleepStart = character.data?.sleep_start_time || character.sleep_start_time;
            const wakeUp = character.data?.wake_up_time || character.wake_up_time;
            const sleepDebt = character.data?.sleep_debt_hours ?? character.sleep_debt_hours;
            if (!sleepStart) sleepPatch.sleep_start_time = '23:00';
            if (!wakeUp) sleepPatch.wake_up_time = '07:00';
            if (sleepDebt === undefined || sleepDebt === null) sleepPatch.sleep_debt_hours = 0;

            await base44.asServiceRole.entities.Character.update(character.id, {
              current_home_location_id: userVGC.id,
              resolved_current_location_id: userVGC.id,
              resolved_current_location_name: userVGC.name,
              resolved_location_type: 'home',
              resolved_presence_status: 'home',
              resolved_source_reason: 'npc_default_home',
              resolved_last_updated_at: now,
              location_status: 'home',
              travel_status: 'not_traveling',
              location_visibility_state: 'visible',
              ...sleepPatch,
            });

            const residentIds = Array.from(new Set([...(userVGC.resident_character_ids || []), character.id]));
            const residentNames = Array.from(new Set([...(userVGC.resident_character_names || []), character.name]));
            await base44.asServiceRole.entities.LocationReference.update(userVGC.id, {
              resident_character_ids: residentIds,
              resident_character_names: residentNames,
            });
            console.log(`[onCharacterCreated] NPC ${character.name} assigned to VGC Towers (${userVGC.id}) for ${ownerEmail}`);
          } else {
            console.warn(`[onCharacterCreated] No user-scoped VGC Towers found for ${ownerEmail} — NPC ${character.name} has no home`);
          }
        }
      } catch (npcHomeErr) {
        console.error('[onCharacterCreated] Failed to assign NPC home:', npcHomeErr.message);
      }
    }

    // ── ENSURE CharacterFinancial record exists (for ALL character types) ─────────────
    let financial = null;
    try {
      const financialRecs = await base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: character.id });
      financial = financialRecs[0] || null;

      if (!financial) {
        financial = await base44.asServiceRole.entities.CharacterFinancial.create({
          character_id: character.id,
          character_name: character.name,
          is_npc: isNPC,
          owner_email: ownerEmail || null,
          current_balance: 6000,
          total_income: 0,
          total_expenses: 0,
        });
      } else if (!financial.owner_email && ownerEmail) {
        // Backfill owner_email on existing records that were created without it
        await base44.asServiceRole.entities.CharacterFinancial.update(financial.id, {
          owner_email: ownerEmail,
        }).catch(() => {});
      }
    } catch (finErr) {
      console.error('[onCharacterCreated] Failed to ensure CharacterFinancial:', finErr.message);
    }

    // ── WORLD SERVICE INIT: Ensure Vick Servicio + VGC Recovery Yard exist ──────
    // Fires on every new character creation but is idempotent — safe to call repeatedly.
    // npc_world_service characters are excluded from this path to prevent recursion.
    const isWorldService = character.character_type === 'npc_world_service' || character.is_world_service === true;
    if (!isWorldService && ownerEmail) {
      // Provisioning is VERIFIED, never assumed. The call's own result says whether the
      // account's Servicio and Recovery Yard actually exist; an attempt that produced
      // nothing is a failure that gets recorded where an administrator can see it. It is
      // never treated as done because character creation itself succeeded.
      try {
        const wsRes = await base44.asServiceRole.functions.invoke('ensureVickServicio', { ownerEmail });
        const wsData = wsRes?.data || wsRes || {};
        if (wsData.provisioned === true) {
          console.log(`[onCharacterCreated] Servicio provisioning verified for ${ownerEmail}`);
        } else {
          console.error(`[onCharacterCreated] Servicio provisioning NOT complete for ${ownerEmail}:`, wsData.missing || wsData.error || wsData.message);
        }
      } catch (wsErr) {
        console.error(`[onCharacterCreated] Servicio provisioning call failed for ${ownerEmail}:`, wsErr.message);
        await base44.asServiceRole.entities.ImplementationRecord.create({
          record_type: 'regression',
          title: `Servicio provisioning call failed — ${ownerEmail}`,
          description: `The account provisioning call failed while a character was being created for ${ownerEmail}.`,
          affected_functionality: 'Mandatory Servicio hybrid and VGC Recovery Yard provisioning',
          affected_systems: ['character', 'account_provisioning'],
          affected_function_names: ['onCharacterCreated', 'ensureVickServicio'],
          reported_status: 'failed',
          verified_status: 'verified_still_failing',
          evidence: String(wsErr?.message || wsErr),
          recorded_by: 'onCharacterCreated',
          recorded_at: new Date().toISOString(),
          owner_email: ownerEmail,
          source: 'onCharacterCreated',
        }).catch(() => {});
      }
    }

    // Skip billing for NPCs — financial record is now ensured above
    if (!isActive || characterStatus !== 'active') {
      return Response.json({ success: true, skipped: true, reason: isNPC ? 'NPC financial record ensured, no billing' : 'Not an active character' });
    }

    // ── ACTIVE CHARACTER: Auto-link home location ─────────────────────────────
    try {
      const homeId = character.data?.current_home_location_id || character.current_home_location_id;
      if (homeId) {
        const home = await base44.asServiceRole.entities.LocationReference.get(homeId);
        // A character in custody — or one whose HOME is the institution holding them — is
        // not an ordinary resident being sent home. Custody and institutional standing own
        // their presence, so this auto-link must never overwrite it back to "home".
        const inCustody = character.is_jailed === true
          || character.house_arrest_active === true
          || ['incarcerated', 'house_arrest', 'confined', 'hospitalized'].includes(character.resolved_presence_status);
        const institutionalHome = !!home && (home.category === 'jail_prison' || home.is_confinement_facility === true);
        if (home && inCustody) {
          console.log(`[onCharacterCreated] Skipped home auto-link for ${character.name}: in custody`);
        } else if (home && institutionalHome) {
          console.log(`[onCharacterCreated] Skipped home auto-link for ${character.name}: HOME is a confinement facility`);
        } else if (home) {
          const residentIds = Array.from(new Set([...(home.resident_character_ids || []), character.id]));
          const residentNames = Array.from(new Set([...(home.resident_character_names || []), character.name]));
          await base44.asServiceRole.entities.LocationReference.update(homeId, {
            resident_character_ids: residentIds,
            resident_character_names: residentNames,
          });
          // ── THIS PASS NEVER OVERWRITES A PLACEMENT THE CHARACTER HAS ALREADY MADE ──
          // Creation processing runs well after the record exists (observed runs of 6-51
          // seconds) and works from the snapshot taken AT creation. A character can
          // legitimately have moved inside that window — a journey, a visit, a scene — and
          // their own committed presence is the authority from that moment. The residence
          // link above always applies; only the presence fields are withheld, so an arrival
          // that already happened is never rewritten back to "home".
          const currentRecord = await base44.asServiceRole.entities.Character
            .get(character.id).catch(() => null);
          const movedSinceCreation = !!currentRecord && (
            (currentRecord.resolved_current_location_id && currentRecord.resolved_current_location_id !== homeId)
            || !!currentRecord.presence_space_id
          );
          if (movedSinceCreation) {
            console.log(`[onCharacterCreated] Residence linked, presence kept for ${character.name}: already at ${currentRecord.resolved_current_location_name || currentRecord.resolved_current_location_id}`);
          } else {
            await base44.asServiceRole.entities.Character.update(character.id, {
              location_status: 'home',
              resolved_current_location_id: homeId,
              resolved_current_location_name: home.name,
              resolved_location_type: 'home',
              resolved_presence_status: 'home',
            });
            console.log(`[onCharacterCreated] Auto-linked ${character.name} to home: ${home.name}`);
          }
        }
      }
    } catch (homeLinkErr) {
      console.error('[onCharacterCreated] Failed to auto-link home location:', homeLinkErr.message);
    }



    // ── ACTIVE CHARACTER: Charge VGC Mobile ──────────────────────────────────
    // financial was set above in the ensure block; re-fetch in case create updated it
    try {
      const freshRecs = await base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: character.id });
      financial = freshRecs[0] || financial;
    } catch (_e) {}

    try {
      if (financial) {
        const newBalance = Math.max(0, (financial.current_balance || 6000) - VGC_MOBILE_MONTHLY_COST);
        await base44.asServiceRole.entities.CharacterFinancial.update(financial.id, {
          current_balance: newBalance,
          total_expenses: (financial.total_expenses || 0) + VGC_MOBILE_MONTHLY_COST,
        });

        const now = new Date();
        const billingMonth = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        await base44.asServiceRole.entities.FinancialTransaction.create({
          character_id: character.id,
          character_name: character.name,
          sender_id: 'vgc_mobile_system',
          sender_type: 'system',
          sender_name: 'VGC Mobile',
          receiver_id: character.id,
          receiver_type: 'character',
          receiver_name: character.name,
          amount: VGC_MOBILE_MONTHLY_COST,
          direction: 'expense',
          transaction_type: 'utilities',
          description: `VGC Mobile monthly phone bill (${billingMonth})`,
          timestamp: now.toISOString(),
          balance_after: newBalance,
        });

        // Refresh financial record after VGC charge
        financial = { ...financial, current_balance: newBalance, total_expenses: (financial.total_expenses || 0) + VGC_MOBILE_MONTHLY_COST };

        // User revenue from VGC Mobile
        if (ownerEmail) {
          const userSettingsList = await base44.asServiceRole.entities.UserSettings.filter({ owner_email: ownerEmail }, null, 1);
          const userSettings = userSettingsList[0];
          if (!userSettings) {
            await base44.asServiceRole.entities.UserSettings.create({
              owner_email: ownerEmail,
              vgc_mobile_revenue: VGC_MOBILE_MONTHLY_COST,
            });
          } else {
            await base44.asServiceRole.entities.UserSettings.update(userSettings.id, {
              vgc_mobile_revenue: (userSettings.vgc_mobile_revenue || 0) + VGC_MOBILE_MONTHLY_COST,
            });
          }
        }
      }
    } catch (chargeErr) {
      console.error('[onCharacterCreated] Failed to charge VGC Mobile:', chargeErr.message);
    }

    // ── ACTIVE CHARACTER: Off-app rent scheduling ─────────────────────────────
    // Only charge if the character has NO in-app home and is not homeless/sheltered.
    // Rule:
    //   - Charge 2 days after creation (initial rent)
    //   - UNLESS the 1st of next month falls within those 2 days → skip initial, charge on the 1st only.
    //   - Recurring: 1st of each month via processRecurringExpenses.
    //
    // Build a flat character object for requiresOffAppRent that reads from data sub-object.
    const charForRentCheck = {
      character_type: characterType,
      current_home_location_id: character.data?.current_home_location_id || character.current_home_location_id,
      is_homeless: character.data?.is_homeless ?? character.is_homeless,
      housing_context: character.data?.housing_context || character.housing_context,
      temporary_housing_location_id: character.data?.temporary_housing_location_id || character.temporary_housing_location_id,
    };
    try {
      if (financial && requiresOffAppRent(charForRentCheck)) {
        const now = new Date();
        const creationDate = now;

        // Compute the next 1st of month
        const nextFirst = new Date(creationDate.getFullYear(), creationDate.getMonth() + 1, 1);
        const msUntilFirst = nextFirst - creationDate;
        const daysUntilFirst = msUntilFirst / (1000 * 60 * 60 * 24);

        if (daysUntilFirst <= 2) {
          // 1st arrives within 2 days — skip early charge, let monthly billing handle it
          console.log(`[onCharacterCreated] Off-app rent: 1st of month is in ${daysUntilFirst.toFixed(1)} days — skipping 2-day charge, monthly billing will apply`);
        } else {
          // Charge now (creation = day 0, charge at 2-day mark = immediately for simplicity since
          // we can't schedule a delayed function here — we charge on creation as the "initial" rent)
          const chargeLabel = `initial — ${creationDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`;
          financial.current_balance = await chargeOffAppRent(base44, character, financial, chargeLabel);
        }

        // Register as a recurring_expense entry in CharacterFinancial so processRecurringExpenses
        // picks it up on the 1st of every month automatically — using the existing recurring expense path.
        const refreshed = await base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: character.id });
        const fin = refreshed[0];
        if (fin) {
          const existing = (fin.recurring_expenses || []);
          const alreadyHasRent = existing.some(e => e.expense_type === 'rent' && e.description === 'Off-app living situation rent');
          if (!alreadyHasRent) {
            await base44.asServiceRole.entities.CharacterFinancial.update(fin.id, {
              recurring_expenses: [
                ...existing,
                {
                  expense_type: 'rent',
                  description: 'Off-app living situation rent',
                  monthly_cost: OFF_APP_RENT,
                  total_paid: 0,
                  last_payment_date: null,
                },
              ],
            });
            console.log(`[onCharacterCreated] Registered off-app rent ($${OFF_APP_RENT}/mo) as recurring expense for ${character.name}`);
          }
        }
      }
    } catch (rentErr) {
      console.error('[onCharacterCreated] Failed to schedule off-app rent:', rentErr.message);
    }

    return Response.json({ success: true, characterId: character.id });
  } catch (error) {
    console.error('[onCharacterCreated]', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});