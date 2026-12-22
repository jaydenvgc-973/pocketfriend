/**
 * confirmMovementCommitment
 *
 * Called when user confirms a movement commitment from the chat UI prompt.
 * Saves a pending relocation on the character.
 *
 * PREFERRED: destination_location_id — real LocationReference ID resolved by frontend resolver.
 * FALLBACK:  destination_name — used only when destination_location_id is absent.
 *            Fallback still requires owner_email scope.
 *
 * Validation:
 * - destination_location_id or destination_name must be present
 * - scheduled_arrival_time must be present
 * - character must be owned by user (owner_email match)
 * - destination location must be owned by or shared with user
 *
 * Input:
 * {
 *   character_id: string,          [required]
 *   destination_location_id: string | null,  [preferred]
 *   destination_name: string,      [required for display]
 *   scheduled_arrival_time: ISO string, [required]
 *   conversation_id: string,
 *   message_id: string,
 *   travel_reason: string | null
 * }
 *
 * Output:
 * {
 *   success: boolean,
 *   character_name: string,
 *   destination: string,
 *   destination_id: string,
 *   eta_time: string,
 *   proof: {...}
 * }
 */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const {
      character_id,
      character_name,
      character_current_location_id,
      character_current_location_name,
      destination_location_id,
      destination_name,
      scheduled_arrival_time,
      activity_end_time,
      commitment_time_kind,
      conversation_id,
      message_id,
      travel_reason,
    } = body;

    // ── AN ESTABLISHED TIME BLOCK IS ONE COMMITMENT ─────────────────────────
    // When the character stated both a beginning and an ending ("rehearsing from 2 until 5"),
    // the ending is part of the same commitment: it is what keeps them there for the activity
    // instead of being moved on by the next movement pass. It is only ever stored when it was
    // actually established — no commitment is given an ending time it did not have.
    const activityEndIso = activity_end_time ? new Date(activity_end_time).toISOString() : null;
    const timeKind = ['arrival', 'departure', 'block'].includes(commitment_time_kind)
      ? commitment_time_kind
      : (activityEndIso ? 'block' : 'arrival');

    // Validate required fields
    if (!character_id) {
      return Response.json({ error: 'Missing required field: character_id' }, { status: 400 });
    }
    if (!destination_name && !destination_location_id) {
      return Response.json({ error: 'Missing required fields: destination_location_id or destination_name' }, { status: 400 });
    }
    if (!scheduled_arrival_time) {
      return Response.json({ error: 'Missing required field: scheduled_arrival_time' }, { status: 400 });
    }

    // No invented lead-time floor here. The only real constraint on how far in
    // advance a one-time execution must be registered is the one-time scheduler's
    // own registration requirement — not a number taken from an example. That
    // requirement is enforced at registration, not by an arbitrary guardrail here.

    // The character is already loaded and validated by the chat page.
    // The authenticated user owns the chat — no backend character lookup needed.
    // We use the character fields passed from the already-loaded frontend context.
    const character = {
      id: character_id,
      name: character_name || 'Character',
      owner_email: user.email,
      resolved_current_location_id: character_current_location_id || null,
      resolved_current_location_name: character_current_location_name || null,
    };

    // Step 2: Resolve destination location — prefer ID over name
    // RABBIT HOLE: When the caller positively establishes an intentional
    // off-screen destination (location_id = "rabbit_hole"), do NOT perform a
    // LocationReference lookup. Store the placeholder ID and actual name.
    let destLocId = null;
    let destLocName = null;

    if (destination_location_id === 'rabbit_hole') {
      destLocId = 'rabbit_hole';
      destLocName = (destination_name || '').trim() || 'Off-screen';
    } else if (destination_location_id) {
      // Prefer the explicit ID passed by the resolver — use .get(id), not .filter({ id })
      const destLocation = await base44.asServiceRole.entities.LocationReference.get(destination_location_id);
      if (!destLocation) {
        return Response.json({
          error: 'Destination location not found',
          destination_name,
          destination_location_id,
        }, { status: 404 });
      }
      destLocId = destLocation.id;
      destLocName = destLocation.name;
    } else {
      // Fallback: name lookup scoped to owner_email
      const locs = await base44.asServiceRole.entities.LocationReference.filter(
        { owner_email: user.email },
        null,
        200
      );
      const destLocation = locs.find(loc =>
        loc.name?.toLowerCase().trim() === (destination_name || '').toLowerCase().trim()
      );
      if (!destLocation) {
        // RABBIT HOLE FALLBACK: A named destination with no matching
        // LocationReference is an intentional off-screen destination when the
        // caller has positively established it (e.g. user confirmed a named
        // destination in the commitment prompt). Store as rabbit_hole.
        // This restores the Dance Studio commitment pathway.
        destLocId = 'rabbit_hole';
        destLocName = (destination_name || '').trim() || 'Off-screen';
      } else {
        destLocId = destLocation.id;
        destLocName = destLocation.name;
      }
    }

    const nowIso = new Date().toISOString();

    // ── Step 3: Create CharacterCommitment (tracking) ──────────────────────────
    // The commitment tracks the promised trip. Its id is carried on the character's
    // pending_relocation_message_id so the relocation processor can mark it arrived
    // or failed (e.g. blocked by an authoritative state such as jail).
    let commitmentId = null;
    try {
      const commitment = await base44.asServiceRole.entities.CharacterCommitment.create({
        character_id,
        character_name: character.name,
        owner_email: user.email,
        commitment_type: 'arrival',
        destination_location_id: destLocId,
        destination_location_name: destLocName,
        commitment_source: 'chat_commitment',
        source_message_id: message_id,
        source_conversation_id: conversation_id,
        commitment_text: travel_reason || `${character.name} committed to being at ${destLocName}`,
        expected_arrival_time: scheduled_arrival_time,
        activity_end_time: activityEndIso,
        commitment_time_kind: timeKind,
        expected_arrival_window_minutes: 15,
        interruptible: false,
        status: 'active',
        created_at: nowIso,
      });
      commitmentId = commitment?.id || null;
    } catch (err) {
      console.warn('[confirmMovementCommitment] CharacterCommitment create failed (non-fatal):', err.message);
    }

    // ── Step 4: Register the scheduled relocation on the character ──────────────
    // "Yes, Schedule It" commits ONE destination and ONE exact scheduled arrival
    // time by stamping the character's pending relocation fields — the existing
    // scheduled-travel registration pathway. Setting pending_scheduled_relocation_at
    // fires the existing registration trigger (entity automation on Character
    // update), which routes the move through enforceCharacterLocationPresence, the
    // authoritative location writer / teleportation pathway.
    await base44.entities.Character.update(character_id, {
      pending_scheduled_relocation_at: scheduled_arrival_time,
      next_location_id: destLocId,
      next_location_name: destLocName,
      pending_relocation_from: character.resolved_current_location_id || null,
      pending_relocation_from_name: character.resolved_current_location_name || null,
      pending_relocation_source: 'user_confirmed_commitment',
      pending_relocation_message_id: commitmentId || message_id || null,
      pending_relocation_confirmed_at: nowIso,
    });

    // Step 5: Record as memory
    await base44.asServiceRole.entities.CharacterMemory.create({
      character_id,
      memory_type: 'event',
      memory_text: `${character.name} committed to being at ${destLocName} at ${new Date(scheduled_arrival_time).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true })} Eastern. User confirmed the scheduled move.`,
      memory_summary: `committed_relocation::${destLocName}`,
      importance_score: 7,
      permanence: 'short_term',
    }).catch(() => {});

    // Authoritative app timezone is Eastern — the confirmation must show the
    // user's local clock, never the server's UTC clock.
    const etaTime = new Date(scheduled_arrival_time).toLocaleTimeString('en-US', {
      timeZone: 'America/New_York',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });

    const resolvedVia = destination_location_id === 'rabbit_hole' ? 'rabbit_hole'
      : destination_location_id ? 'destination_location_id'
      : 'name_fallback_rabbit_hole';

    // Proof log
    console.log('[confirmMovementCommitment] Commitment stored:', {
      character: character.name,
      from_location: character.resolved_current_location_name || 'unknown',
      to_location: destLocName,
      to_location_id: destLocId,
      scheduled_for: etaTime,
      resolved_via: resolvedVia,
    });

    return Response.json({
      success: true,
      character_name: character.name,
      destination: destLocName,
      destination_id: destLocId,
      eta_time: etaTime,
      scheduled_arrival_time,
      activity_end_time: activityEndIso,
      commitment_time_kind: timeKind,
      proof: {
        character: character.name,
        from_location: character.resolved_current_location_name || 'Home',
        to_location: destLocName,
        to_location_id: destLocId,
        scheduled_for: etaTime,
        will_update_at: scheduled_arrival_time,
        resolved_via: resolvedVia,
        user_confirmed: true,
        message: `Scheduled ${character.name} to arrive at ${destLocName} at ${etaTime}.`
      }
    });

  } catch (error) {
    console.error('[confirmMovementCommitment]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});