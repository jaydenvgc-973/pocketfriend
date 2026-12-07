/**
 * moveCharactersToNewHome — REPAIRED
 *
 * Previously: batch home move with no per-character error handling, no
 * LocationHistory proof, and CharacterMemory.create in a loop with no
 * try/catch — an exception on character 3 left characters 1-2 already moved
 * with no rollback.
 *
 * Now: each character is processed in its own try/catch. After each
 * Character.update, writeVerifiedLocationHistory is called to produce the
 * proof record. If proof fails, that character's Character write is reverted.
 * Per-character success/failure is reported explicitly. No partial batch
 * corruption — each character's outcome is independent.
 */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const {
      sourceHomeId,
      destinationHomeId,
      moversToMove = [],
      npcMovers = [],
      newHomeName,
      destinationUnitId,
    } = await req.json();

    if (!destinationHomeId) return Response.json({ error: 'Missing destinationHomeId' }, { status: 400 });

    const destHomes = await base44.entities.LocationReference.filter({ id: destinationHomeId });
    if (destHomes.length === 0) return Response.json({ error: 'Destination home not found' }, { status: 404 });
    let dest = destHomes[0];

    // ── SHARED RESIDENCY (Gateway House) ──────────────────────────────────
    // Characters from different accounts may live here. The property is read
    // authoritatively and its resident list is written with service role: that
    // list is the cross-account record every user sees, so it cannot depend on
    // the caller's write access (the property belongs to the administrator).
    // Capacity is optional and administrator-set — absent or 0 means no limit.
    const isSharedResidency = dest.canonical_location_key === 'gateway_house'
      || (dest.venue_types || []).includes('shared_residence');
    let sharedConfig = null;
    let destUnits = [...(dest.residential_units || [])];
    if (isSharedResidency) {
      const fresh = await base44.asServiceRole.entities.LocationReference.filter({ id: destinationHomeId }, null, 1).catch(() => []);
      if (fresh[0]) { dest = fresh[0]; destUnits = [...(dest.residential_units || [])]; }
      const cfg = await base44.asServiceRole.entities.SharedResidency.filter({ location_id: destinationHomeId }, null, 1).catch(() => []);
      sharedConfig = cfg[0] || null;
    }
    const residentCapacity = isSharedResidency && Number(sharedConfig?.max_residents) > 0
      ? Number(sharedConfig.max_residents)
      : null;
    const targetUnit = (isSharedResidency && destinationUnitId)
      ? destUnits.find(u => u.unit_id === destinationUnitId) || null
      : null;
    // An activated Residence Assignment Lock refuses an additional residential assignment
    // to that ONE residence, for every account — the property's owner and the account that
    // activated the lock included. The movers still move into the property; they are simply
    // not assigned to the locked residence, and nobody is placed somewhere else instead.
    const targetUnitLocked = !!targetUnit
      && String((dest.resident_housing_context || {})[`unit_lock:${targetUnit.unit_id}`] || '') === 'true';

    let source = null;
    if (sourceHomeId) {
      const sourceHomes = await base44.entities.LocationReference.filter({ id: sourceHomeId });
      source = sourceHomes[0] || null;
    }

    const destResidents = new Set(dest.resident_character_ids || []);
    const destNames = new Set(dest.resident_character_names || []);

    const perCharacterResults = [];
    let successCount = 0;
    let failureCount = 0;

    // ── Move active characters — each in its own try/catch ────────────────
    for (const moverId of moversToMove) {
      const charResult = { character_id: moverId, status: 'pending', error: null };

      try {
        const chars = await base44.entities.Character.filter({ id: moverId });
        if (chars.length === 0) {
          charResult.status = 'failed';
          charResult.error = 'Character not found';
          failureCount++;
          perCharacterResults.push(charResult);
          continue;
        }
        const moverChar = chars[0];

        if (moverChar.owner_email !== user.email) {
          charResult.status = 'failed';
          charResult.error = 'Ownership mismatch';
          failureCount++;
          perCharacterResults.push(charResult);
          continue;
        }

        // Administrator capacity for the shared residence. Checked before any
        // write so a refused move leaves the character exactly where they were.
        if (residentCapacity != null && !destResidents.has(moverId) && destResidents.size >= residentCapacity) {
          charResult.status = 'failed';
          charResult.error = `${dest.name} has no residency openings right now — ${destResidents.size} of ${residentCapacity} residents.`;
          failureCount++;
          perCharacterResults.push(charResult);
          continue;
        }

        // Pre-write snapshot for rollback
        const preMoveSnapshot = {
          current_home_location_id: moverChar.current_home_location_id,
          resolved_current_location_id: moverChar.resolved_current_location_id,
          resolved_current_location_name: moverChar.resolved_current_location_name,
          resolved_presence_status: moverChar.resolved_presence_status,
          resolved_location_type: moverChar.resolved_location_type,
          resolved_source_reason: moverChar.resolved_source_reason,
          resolved_last_updated_at: moverChar.resolved_last_updated_at,
        };

        destResidents.add(moverId);
        destNames.add(moverChar.name);

        // SINGLE-HOME RULE: Remove from any existing home they're listed in
        const existingHomeId = moverChar.current_home_location_id;
        if (existingHomeId && existingHomeId !== destinationHomeId && existingHomeId !== sourceHomeId) {
          try {
            const existingHomes = await base44.entities.LocationReference.filter({ id: existingHomeId });
            if (existingHomes.length > 0) {
              const eh = existingHomes[0];
              await base44.entities.LocationReference.update(existingHomeId, {
                resident_character_ids: (eh.resident_character_ids || []).filter(id => id !== moverId),
                resident_character_names: (eh.resident_character_names || []).filter(n => n !== moverChar.name),
              });
            }
          } catch (secondaryErr) {
            console.warn(`[moveCharactersToNewHome] secondary resident-list cleanup failed for ${moverChar.name}: ${secondaryErr.message}`);
          }
        }

        // Update character's home reference
        await base44.entities.Character.update(moverChar.id, {
          current_home_location_id: destinationHomeId,
          resolved_current_location_id: destinationHomeId,
          resolved_current_location_name: newHomeName || dest.name,
          resolved_presence_status: 'home',
          resolved_location_type: 'home',
          resolved_source_reason: 'move_to_new_home',
          resolved_last_updated_at: new Date().toISOString(),
        });

        // PRODUCE VERIFIED LocationHistory PROOF — revert on failure
        try {
          const proofResult = await base44.asServiceRole.functions.invoke('writeVerifiedLocationHistory', {
            character_id: moverChar.id,
            owner_email: moverChar.owner_email,
            location_id: destinationHomeId,
            event_type: 'return_home',
            travel_source: 'manual',
            travel_reason: 'move_to_new_home',
          });
          if (!proofResult?.data?.success) {
            // Revert Character write
            let revertError = null;
            try { await base44.entities.Character.update(moverChar.id, preMoveSnapshot); }
            catch (e) { revertError = e.message; }
            charResult.status = 'failed';
            charResult.error = `proof_failed: ${proofResult?.data?.error || 'unknown'} | revert_error=${revertError}`;
            failureCount++;
            // Remove from dest residents since the move was reverted
            destResidents.delete(moverId);
            destNames.delete(moverChar.name);
            perCharacterResults.push(charResult);
            continue;
          }
        } catch (proofError) {
          let revertError = null;
          try { await base44.entities.Character.update(moverChar.id, preMoveSnapshot); }
          catch (e) { revertError = e.message; }
          charResult.status = 'failed';
          charResult.error = `proof_threw: ${proofError.message} | revert_error=${revertError}`;
          failureCount++;
          destResidents.delete(moverId);
          destNames.delete(moverChar.name);
          perCharacterResults.push(charResult);
          continue;
        }

        // Memory of the move (consequence — non-fatal if it fails)
        try {
          await base44.entities.CharacterMemory.create({
            character_id: moverChar.id,
            memory_type: 'event',
            memory_text: `Moved into ${newHomeName || dest.name}`,
            memory_summary: `Moved to a new home`,
            importance_score: 8,
          });
        } catch (memErr) {
          console.warn(`[moveCharactersToNewHome] memory write failed for ${moverChar.name}: ${memErr.message}`);
        }

        charResult.status = 'success';
        charResult.character_name = moverChar.name;
        successCount++;
        perCharacterResults.push(charResult);
      } catch (charErr) {
        charResult.status = 'failed';
        charResult.error = charErr.message;
        failureCount++;
        perCharacterResults.push(charResult);
      }
    }

    // ── Move NPC family members ───────────────────────────────────────────
    const destFamilyMembers = [...(dest.resident_family_members || [])];
    for (const npc of npcMovers) {
      if (!npc.name) continue;
      const alreadyThere = destFamilyMembers.some(f => f.name === npc.name);
      if (!alreadyThere) {
        destFamilyMembers.push({
          name: npc.name,
          relationship_type: npc.relationship_type || "Family",
          source_character_id: npc.source_character_id || null,
          isNPC: npc.isNPC || true,
        });
      }
    }

    // ── APARTMENT UNIT ASSIGNMENT (shared residency only) ─────────────────
    // A resident belongs to at most one apartment: removed from every unit of
    // the property first, then placed in the unit the user selected.
    const movedIds = perCharacterResults.filter(r => r.status === 'success').map(r => r.character_id);
    let updatedUnits = destUnits;
    if (isSharedResidency && movedIds.length > 0) {
      updatedUnits = destUnits.map(u => ({
        ...u,
        occupant_character_ids: (u.occupant_character_ids || []).filter(id => !movedIds.includes(id)),
      }));
      if (targetUnit && !targetUnitLocked) {
        updatedUnits = updatedUnits.map(u => u.unit_id === targetUnit.unit_id
          ? { ...u, occupant_character_ids: [...(u.occupant_character_ids || []), ...movedIds] }
          : u);
      }
    }

    // Update destination home resident lists
    try {
      // A location shared across accounts belongs to its own owner: its name and
      // structure are never written here from the resident's account — only the
      // resident lists, with service role, so a resident who belongs to another
      // account appears on every account's view of the same shared location.
      const isSharedDestination = isSharedResidency || dest.scope === 'shared';
      const destPayload = {
        resident_character_ids: Array.from(destResidents),
        resident_character_names: Array.from(destNames),
        resident_family_members: destFamilyMembers,
      };
      if (!isSharedDestination) destPayload.name = newHomeName || dest.name;
      if (isSharedResidency) destPayload.residential_units = updatedUnits;

      const destWriter = isSharedDestination ? base44.asServiceRole.entities.LocationReference : base44.entities.LocationReference;
      await destWriter.update(destinationHomeId, destPayload);
    } catch (locErr) {
      console.warn(`[moveCharactersToNewHome] destination resident-list update failed: ${locErr.message}`);
    }

    // Update source home — remove movers
    if (source) {
      try {
        const sourceResidents = (source.resident_character_ids || []).filter(id => !moversToMove.includes(id));
        const sourceNames = (source.resident_character_names || []).filter(name => !perCharacterResults.some(r => r.character_name === name));
        const npcMoverNames = new Set(npcMovers.map(n => n.name));
        const sourceFamilyMembers = (source.resident_family_members || []).filter(fm => !npcMoverNames.has(fm.name));
        const sourcePayload = {
          resident_character_ids: sourceResidents,
          resident_character_names: sourceNames,
          resident_family_members: sourceFamilyMembers,
        };
        // Leaving a shared residence also vacates its apartment unit.
        if (source.canonical_location_key === 'gateway_house' || (source.venue_types || []).includes('shared_residence')) {
          sourcePayload.residential_units = (source.residential_units || []).map(u => ({
            ...u,
            occupant_character_ids: (u.occupant_character_ids || []).filter(id => !moversToMove.includes(id)),
          }));
        }
        // Leaving a shared location must reach the same cross-account record its owner
        // holds — only the resident lists are written, never its structure.
        const sourceWriter = (source.canonical_location_key === 'gateway_house' || (source.venue_types || []).includes('shared_residence') || source.scope === 'shared')
          ? base44.asServiceRole.entities.LocationReference
          : base44.entities.LocationReference;
        await sourceWriter.update(sourceHomeId, sourcePayload);
      } catch (locErr) {
        console.warn(`[moveCharactersToNewHome] source resident-list update failed: ${locErr.message}`);
      }
    }

    return Response.json({
      success: failureCount === 0,
      // True when the chosen residence was locked against additional assignments: the
      // move happened, but nobody was assigned to that residence.
      residence_assignment_locked: targetUnitLocked,
      movedCharacters: successCount,
      failedCharacters: failureCount,
      movedNpcs: npcMovers.length,
      destinationName: newHomeName || dest.name,
      per_character_results: perCharacterResults,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});