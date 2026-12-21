import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

/**
 * inviteCharacterToLocation
 * Evaluates whether an invited person will come to the user's current location,
 * and if so, updates their location state. Returns a character-based response.
 */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { inviteeId, inviteeName, inviteeType, locationId, locationName, locationCategory, userDisplayName, inviterName, inviterCharacterId, accompanyingCharacterIds } = await req.json();

    if (!locationId || !locationName) {
      return Response.json({ error: 'Missing locationId or locationName' }, { status: 400 });
    }

    // Fetch invitee character data if it's a real character
    let invitee = null;
    if (inviteeId && inviteeType !== 'npc_family') {
      const allChars = await base44.asServiceRole.entities.Character.list('-updated_date', 1000);
      invitee = allChars.find(c => c.id === inviteeId) || null;
    }

    // ── A DESTINATION IS NOT REACHED BY AN INVITATION ─────────────────────
    // Destination is a designation carried by the record itself, never inferred from a name.
    // A place inside a destination World inherits that designation through the World
    // membership the record actually carries, so accepting an invitation can never bypass the
    // established flight and vacation systems.
    const invitationLocation = await base44.asServiceRole.entities.LocationReference
      .get(locationId).catch(() => null);

    const destinationMemo = new Map();
    const isDestinationRecord = async (loc) => {
      if (!loc) return false;
      if (destinationMemo.has(loc.id)) return destinationMemo.get(loc.id);
      destinationMemo.set(loc.id, false); // cycle guard
      let result = loc.location_type === 'destination';
      if (!result) {
        for (const parentId of [loc.source_shared_location_id, loc.same_building_group_id].filter(Boolean)) {
          const parent = await base44.asServiceRole.entities.LocationReference
            .get(parentId).catch(() => null);
          if (parent && await isDestinationRecord(parent)) { result = true; break; }
        }
      }
      destinationMemo.set(loc.id, result);
      return result;
    };

    if (await isDestinationRecord(invitationLocation)) {
      return Response.json({
        success: false,
        error: `${invitationLocation?.name || locationName} is a destination — travel there uses the flight and vacation systems.`,
        reason: 'destination_not_invitable',
      }, { status: 409 });
    }

    // DECEASED — a dead character cannot be invited anywhere.
    if (invitee && (invitee.life_status === 'deceased' || invitee.status === 'deceased')) {
      return Response.json({
        success: false,
        error: `${invitee.name} is deceased and cannot be invited.`,
        reason: 'deceased',
      }, { status: 409 });
    }

    // A baby is never invited on their own. They are part of a parent's invitation, and
    // whether they come along is part of that parent's own answer — so the baby is read
    // here as an accompanying person, never as an invitee with a decision of their own.
    const accompanyingIds = Array.isArray(accompanyingCharacterIds)
      ? accompanyingCharacterIds.filter((id: any) => typeof id === 'string' && id)
      : [];
    let accompanying: any[] = [];
    if (accompanyingIds.length > 0) {
      const roster = await base44.asServiceRole.entities.Character.list('-updated_date', 1000);
      accompanying = accompanyingIds
        .map((id: string) => roster.find((c: any) => c.id === id))
        .filter((c: any) => !!c);
    }

    // Authoritative application time is Eastern. Server time is never used to decide
    // whether someone is asleep, at work, or at school.
    const nowET = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
    const hourNow = nowET.getHours();

    // Evaluate their current state
    let isAsleep = false;
    let isAtWork = false;
    let isAtSchool = false;
    let currentLocationName = null;

    if (invitee) {
      // Sleep check
      if (invitee.sleep_start_time && invitee.wake_up_time) {
        const [sleepH] = (invitee.sleep_start_time || '23:00').split(':').map(Number);
        const [wakeH] = (invitee.wake_up_time || '08:00').split(':').map(Number);
        if (sleepH > wakeH) {
          isAsleep = hourNow >= sleepH || hourNow < wakeH;
        } else {
          isAsleep = hourNow >= sleepH && hourNow < wakeH;
        }
      }

      // Work check
      if (invitee.work_start_time && invitee.work_end_time && invitee.work_days) {
        const dayOfWeek = nowET.getDay();
        const [workStartH] = (invitee.work_start_time || '09:00').split(':').map(Number);
        const [workEndH] = (invitee.work_end_time || '17:00').split(':').map(Number);
        const workDays = invitee.work_days || [];
        if (workDays.includes(dayOfWeek) && hourNow >= workStartH && hourNow < workEndH) {
          isAtWork = true;
        }
      }

      // School check
      if (invitee.student_status === 'enrolled' && invitee.education_location_id) {
        if (hourNow >= 8 && hourNow < 16 && [1,2,3,4,5].includes(nowET.getDay())) {
          isAtSchool = true;
        }
      }

      // Current location name
      if (invitee.current_location_id) {
        try {
          const allLocs = await base44.asServiceRole.entities.LocationReference.filter({ id: invitee.current_location_id });
          currentLocationName = allLocs?.[0]?.name || null;
        } catch (_) {}
      }
    }

    const name = invitee?.name || inviteeName || 'They';
    const personality = invitee?.personality_summary || '';
    const friendshipLevel = invitee?.friendship_level ?? 75;
    const emotionalState = invitee?.emotional_state || 'calm';

    // When a character is doing the inviting, their own existing relationship with
    // the invitee is what the decision turns on — not the account user's bond.
    let inviterBond = null;
    if (inviterCharacterId && invitee) {
      const rel = (invitee.fictional_relationships || []).find((r: any) => r?.related_character_id === inviterCharacterId);
      if (rel) inviterBond = {
        type: (rel.relationship_type || rel.relation || '').toString().replace(/_/g, ' '),
        friendship: rel.friendship_level ?? null,
        romantic: rel.romantic_level ?? null,
      };
    }

    // Build context for LLM decision
    const contextLines = [
      `Person being invited: ${name}`,
      personality ? `Personality: ${personality}` : '',
      `Current emotional state: ${emotionalState}`,
      `Friendship level with user: ${friendshipLevel}/100`,
      inviterName ? `Invitation is from ${inviterName}, who is already at ${locationName} — not from the account user.` : '',
      inviterBond ? `Bond with ${inviterName}: ${inviterBond.type || 'acquaintance'}, friendship ${inviterBond.friendship ?? 'unknown'}/100, romantic ${inviterBond.romantic ?? 0}/100` : '',
      isAsleep ? `Status: ASLEEP right now` : '',
      isAtWork ? `Status: CURRENTLY AT WORK` : '',
      isAtSchool ? `Status: CURRENTLY IN SCHOOL/CLASS` : '',
      currentLocationName ? `Current location: ${currentLocationName}` : '',
      `Invited to: ${locationName} (${locationCategory || 'unknown type'})`,
      `Invited by: ${inviterName || userDisplayName || 'the user'}`,
      accompanying.length > 0
        ? `In ${name}'s care right now: ${accompanying.map((a: any) => a.name).join(', ')} (their baby). If ${name} comes, ${name} alone decides whether the baby comes with them.`
        : '',
    ].filter(Boolean).join('\n');

    const result = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `You are deciding how ${name} responds to being invited to ${locationName}.

${contextLines}

Based on their current situation and personality, determine their response. Be specific and character-based — not generic.

Return JSON:
{
  "decision": "coming_now" | "coming_later" | "maybe" | "declined",
  "delay_minutes": number (0 if coming_now, 5-45 if coming_later, 0 otherwise),
  "reason": "brief reason for decision (e.g. 'finishing up at work', 'asleep', 'sounds fun')",
  "response_text": "What they actually say in response to the invite — 1-2 sentences, in character, natural and specific. No quotes within the string.",
  "bringing_accompanying": boolean (only when a baby in their care was named above: true only if they are bringing that baby with them)
}

Rules:
- If asleep: likely "declined" with reason about sleeping, unless close friends (friendship >85 might wake up)
- If at work: likely "coming_later" after their shift or "declined" depending on strictness and friendship
- If at school: likely "coming_later" or "declined"
- If free and friendly (friendship >60): "coming_now" or "coming_later" depending on mood
- If emotional_state is negative (irritated, defensive, sad): more likely to decline or hesitate
- A baby in their care changes the answer naturally: they may bring the baby, leave the baby with someone at home, or decline because of the baby. Never assume the baby comes — their own words and circumstances decide.
- Vary the language — don't make everyone sound the same`,
      response_json_schema: {
        type: 'object',
        properties: {
          decision: { type: 'string' },
          delay_minutes: { type: 'number' },
          reason: { type: 'string' },
          response_text: { type: 'string' },
          bringing_accompanying: { type: 'boolean' },
        },
      },
    });

    const decision = result?.decision || 'declined';
    const delayMinutes = result?.delay_minutes || 0;
    const responseText = result?.response_text || `${name} doesn't respond.`;

    // If they're coming, update their AUTHORITATIVE resolved location fields.
    // The presence resolver (resolveTravelPresenceEntities → resolveCharacterLocation)
    // reads resolved_current_location_id — NOT current_location_id. Updating only
    // current_location_id left arrived characters invisible to the shared presence
    // pathway (Who's Here, Travel map, Home page). This fixes the systemic break:
    // arrived character → authoritative presence → Who's Here roster.
    const nowISO = new Date().toISOString();

    // A baby comes along only when the parent said so. They are written through the same
    // authoritative fields as the parent, so Who's Here and Travel see them together —
    // and never on their own, since the baby never received an invitation of their own.
    const bringingAccompanying = accompanying.length > 0 && result?.bringing_accompanying === true;
    const moveAccompanying = async () => {
      if (!bringingAccompanying) return;
      for (const baby of accompanying) {
        await base44.asServiceRole.entities.Character.update(baby.id, {
          current_location_id: locationId,
          current_activity: `at ${locationName}`,
          resolved_current_location_id: locationId,
          resolved_current_location_name: locationName,
          resolved_location_type: 'visit',
          resolved_presence_status: 'visiting',
          resolved_source_reason: 'accompanying_parent',
          resolved_last_updated_at: new Date().toISOString(),
          travel_status: 'not_traveling',
          travel_destination_location_id: null,
        }).catch(() => {});
      }
    };

    if ((decision === 'coming_now' || decision === 'coming_later') && invitee?.id) {
      if (decision === 'coming_now') {
        await base44.asServiceRole.entities.Character.update(invitee.id, {
          current_location_id: locationId,
          current_activity: `at ${locationName}`,
          // AUTHORITATIVE resolved fields — the same fields Scene.jsx sets on travel
          resolved_current_location_id: locationId,
          resolved_current_location_name: locationName,
          resolved_location_type: 'visit',
          resolved_presence_status: 'visiting',
          resolved_source_reason: 'invited_to_scene',
          resolved_last_updated_at: nowISO,
          travel_status: 'not_traveling',
          travel_destination_location_id: null,
        }).catch(() => {});
        await moveAccompanying();
      }
      // For coming_later: location update happens after delay
      if (decision === 'coming_later') {
        await base44.asServiceRole.entities.Character.update(invitee.id, {
          current_activity: `heading to ${locationName}`,
        }).catch(() => {});
        // Schedule authoritative location update after delay
        setTimeout(async () => {
          await base44.asServiceRole.entities.Character.update(invitee.id, {
            current_location_id: locationId,
            current_activity: `at ${locationName}`,
            resolved_current_location_id: locationId,
            resolved_current_location_name: locationName,
            resolved_location_type: 'visit',
            resolved_presence_status: 'visiting',
            resolved_source_reason: 'invited_to_scene',
            resolved_last_updated_at: new Date().toISOString(),
            travel_status: 'not_traveling',
            travel_destination_location_id: null,
          }).catch(() => {});
          await moveAccompanying();
        }, delayMinutes * 60 * 1000);
      }
    }

    return Response.json({
      success: true,
      inviteeId: invitee?.id || null,
      inviteeName: name,
      decision,
      delay_minutes: delayMinutes,
      reason: result?.reason || '',
      response_text: responseText,
      bringing_accompanying: bringingAccompanying,
      accompanying_names: bringingAccompanying ? accompanying.map((a: any) => a.name) : [],
      avatar_url: invitee?.avatar_url || null,
    });
  } catch (error) {
    console.error('[inviteCharacterToLocation]', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});