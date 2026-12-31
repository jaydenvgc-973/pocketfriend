import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const body = await req.json();
    const {
      characterId,
      forceGenerate = false,
      trigger: triggerParam = 'interval',
      narrative_trigger,
      shiftContext = null,
    } = body;
    // A completed scheduled shift is signalled by the existing enforcement pathway.
    // `trigger` is a reserved key in a mediated server-to-server invoke, so the
    // caller also names the same completed-shift occurrence in narrative_trigger.
    const trigger = narrative_trigger || triggerParam;

    if (!characterId) {
      return Response.json({ error: 'characterId required' }, { status: 400 });
    }

    // ── DETECT CALLER CONTEXT ─────────────────────────────────────────────
    // This function is called two ways:
    //   1. User-triggered (Chat page "Right Now", Narrative Builder) — has user auth token
    //   2. Scheduled orchestrator (runAutomaticNarrativesForAllCharacters) — no user token
    // We detect which path we're on and use the appropriate write scope.
    let callerUser = null;
    try { callerUser = await base44.auth.me(); } catch { /* scheduled — no token */ }
    const isUserTriggered = !!callerUser;

    // ── FETCH CHARACTER ───────────────────────────────────────────────────
    // User-triggered: use user-scoped filter (correct RLS path, same as Chat page).
    // Scheduled: no user token available, use asServiceRole.
    let charList;
    if (isUserTriggered) {
      charList = await base44.entities.Character.filter({ id: characterId }, null, 1);
    } else {
      charList = await base44.asServiceRole.entities.Character.filter({ id: characterId }, null, 1);
    }
    const character = charList?.[0];

    if (!character) {
      return Response.json({ error: 'Character not found', characterId }, { status: 404 });
    }

    // Narratives use the character's primary name. Aliases remain nicknames and are
    // not substituted here; test status plays no part in naming.
    const narrativeName = character.name || character.display_name || 'the character';

    // DECEASED — no new first-person activity narratives for a dead character.
    if (character.life_status === 'deceased' || character.status === 'deceased') {
      return Response.json({ success: false, skipped: true, reason: 'deceased', characterId });
    }

    // A committed move is narrated for the characters whose lives the app follows. An NPC's
    // movement is world background rather than one of those lives, and the frequent NPC
    // distribution passes would otherwise fill every chat with entries about strangers.
    // Only an explicit npc_* class is excluded: a legacy record that predates character_type
    // keeps receiving narratives, because a missing newer field never removes a character
    // from the systems that already worked for it.
    if (trigger === 'location_change' && typeof character.character_type === 'string' && character.character_type.startsWith('npc_')) {
      return Response.json({ success: false, skipped: true, reason: 'npc_move_not_narrated', characterId });
    }

    // owner_email is the sole source of truth — created_by is permanently forbidden
    const ownerEmail = character.owner_email;
    const ownerUser = character.owner_user_id || null;

    if (!ownerEmail) {
      console.error(`[generateAutomaticNarrative] BLOCKED: Character id=${characterId} name="${narrativeName}" has no owner_email — cannot write narrative. Ownership cannot be verified.`);
      return Response.json({
        success: false,
        error: `Character "${narrativeName}" (id=${characterId}) is missing owner_email. Narrative generation stopped. Fix ownership data before retrying.`,
        reason: 'missing_owner_email',
      }, { status: 422 });
    }

    console.log(`[generateAutomaticNarrative] ▶ Character: ${narrativeName} (${characterId}) | trigger: ${trigger}`);

    // SCHEDULED SHIFT COMPLETION is a discrete occurrence, not a repeating
    // instance: the existing enforcement pathway detected that the character's
    // scheduled shift reached its end time and handed that occurrence here.
    // It must not be suppressed by the interval or same-instance gates — those
    // exist to stop the same ongoing state being re-narrated, and a completed
    // shift is exactly the transition they must not swallow.
    const isWorkEnd = trigger === 'work_end';
    // SCHOOL DISMISSAL is the same kind of discrete occurrence: the established school
    // schedule pathway established that the scheduled school day reached its end time.
    const isSchoolEnd = trigger === 'school_end';
    // A COMMITTED LOCATION CHANGE is the same kind of discrete occurrence: the character's
    // presence authority established that they are now somewhere else, and that completed
    // transition is what is being narrated — not an ongoing state being re-narrated.
    const isLocationChange = trigger === 'location_change';

    // ── CHECK INTERVAL (skip for manual triggers) ─────────────────────────
    const NOW = new Date();
    const isManual = trigger === 'manual_right_now';

    // A completed shift, a school dismissal and a committed location change are real
    // occurrences and always speak immediately — the interval exists to stop a state being
    // re-announced, never to delay a transition.
    if (!forceGenerate && !isManual && !isWorkEnd && !isSchoolEnd && !isLocationChange) {
      const lastNarrativeList = await base44.asServiceRole.entities.CharacterAutomaticNarrative.filter(
        { character_id: characterId },
        '-timestamp',
        1
      );
      const lastNarrative = lastNarrativeList?.[0];
      const INTERVAL_MINUTES = 30;
      const minIntervalMs = INTERVAL_MINUTES * 60 * 1000;

      if (lastNarrative) {
        const timeSinceLastMs = NOW.getTime() - new Date(lastNarrative.timestamp).getTime();
        if (timeSinceLastMs < minIntervalMs) {
          const nextEligibleTime = new Date(new Date(lastNarrative.timestamp).getTime() + minIntervalMs);
          console.log(`[generateAutomaticNarrative] ⏭️ Skipped (interval): next=${nextEligibleTime.toISOString()}`);
          return Response.json({
            success: false, skipped: true, reason: 'interval_not_reached',
            lastNarrativeTime: lastNarrative.timestamp,
            nextEligibleTime: nextEligibleTime.toISOString(),
          });
        }
      }
    }

    // ── AUTHORITATIVE SNAPSHOT FROM THE EXISTING SHARED RESOLVER ─────────────
    // The stored resolved_* fields are only rewritten when a scheduled pathway
    // commits a change, so they can lag the schedule: a character whose shift has
    // started can still read "sleeping at home" on the record while the homepage
    // card, the Chat geotag and the Incorrect location correction already resolve
    // them to work. Right Now is triggered from Chat, which already holds that
    // exact snapshot (buildCharacterInScene → resolveCharacterLocation), so the
    // caller passes it and the narrative describes the same place the UI shows.
    // Scheduled runs pass nothing and keep reading the stored state.
    const authoritativeState = body?.authoritativeState || null;
    if (authoritativeState && typeof authoritativeState === 'object') {
      if (authoritativeState.location_id !== undefined) character.resolved_current_location_id = authoritativeState.location_id || null;
      if (authoritativeState.location_name !== undefined) character.resolved_current_location_name = authoritativeState.location_name || null;
      if (authoritativeState.location_type !== undefined) character.resolved_location_type = authoritativeState.location_type || null;
      if (authoritativeState.presence_status !== undefined) character.resolved_presence_status = authoritativeState.presence_status || null;
      if (authoritativeState.current_activity !== undefined) character.current_activity = authoritativeState.current_activity || null;
      console.log(`[generateAutomaticNarrative] Authoritative snapshot applied: ${character.resolved_current_location_name} | presence=${character.resolved_presence_status} | source=${authoritativeState.source || 'resolver'}`);
    }

    // ── AUTHORITATIVE SNAPSHOT FROM THE EXISTING CANONICAL WRITER ────────────
    // A scheduled run has no caller holding the live snapshot, so it must obtain it
    // from the same authority the Homepage card, the Chat geotag and Travel read.
    // Calling that authority with no requested transition returns the state it
    // resolves for this exact moment; the raw resolved_* fields can lag a schedule
    // change, which is how a narrative ends up describing the place already left.
    if (!authoritativeState) {
      try {
        const authRes = await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', {
          character_id: character.id,
          owner_email: ownerEmail,
        });
        const committed = (authRes?.data || authRes)?.committed_result;
        if (committed) {
          if (committed.resolved_current_location_id !== undefined) character.resolved_current_location_id = committed.resolved_current_location_id || null;
          if (committed.resolved_current_location_name !== undefined) character.resolved_current_location_name = committed.resolved_current_location_name || null;
          if (committed.resolved_location_type !== undefined) character.resolved_location_type = committed.resolved_location_type || null;
          if (committed.resolved_presence_status !== undefined) character.resolved_presence_status = committed.resolved_presence_status || null;
          if (committed.resolved_source_reason !== undefined) character.resolved_source_reason = committed.resolved_source_reason || null;
          console.log(`[generateAutomaticNarrative] Canonical location authority applied: ${character.resolved_current_location_name} | presence=${character.resolved_presence_status}`);
        }
      } catch (authErr) {
        console.warn(`[generateAutomaticNarrative] location authority reconnect failed (non-blocking): ${authErr.message}`);
      }
    }

    // ── RESOLVE LOCATION — authoritative state is the single source of truth ──
    // A null resolved_current_location_id does NOT mean "location unknown." The
    // character may be in a valid rabbit-hole or other destination that has no
    // ordinary LocationReference record. Home is a fallback ONLY when the
    // authoritative presence is genuinely "home" (or when no stronger state exists).
    // Active non-home states (at_work, at_school, incarcerated, hospitalized,
    // traveling, rabbit_hole, etc.) must NOT collapse to the home LocationReference
    // just because the destination lacks a physical location_id.
    const _presenceStatusEarly = character.resolved_presence_status || 'home';
    const _resolvedLocationType = character.resolved_location_type || null;
    const _activeNonHomeStates = [
      'at_work', 'at_school', 'visiting', 'traveling',
      'incarcerated', 'house_arrest', 'confined', 'hospitalized',
      'rabbit_hole', 'under_supervision', 'temporary_housing',
    ];
    const _isActiveNonHome = _activeNonHomeStates.includes(_presenceStatusEarly);

    // Authoritative location name from state — covers rabbit holes and named
    // destinations that have no ordinary LocationReference.
    const _stateLocationName = character.resolved_current_location_name || null;

    // Determine which location_id to fetch (if any):
    // - resolved_current_location_id when present (normal Location destination)
    // - current_home_location_id ONLY when presence is genuinely home / unspecified
    // - null for active non-home states without a physical id (rabbit hole)
    // 'rabbit_hole' is the sentinel stored when the destination is a custom
    // off-screen place with no LocationReference record. It is a real location,
    // not a missing one — it must never resolve to the home record.
    const _isRabbitHoleId = character.resolved_current_location_id === 'rabbit_hole';
    let locationId = null;
    if (character.resolved_current_location_id && !_isRabbitHoleId) {
      locationId = character.resolved_current_location_id;
    } else if (!_isActiveNonHome && !_isRabbitHoleId) {
      locationId = character.current_home_location_id || null;
    }

    // Derive a category from resolved_location_type for rabbit holes / active
    // states that have no ordinary LocationReference to read category from.
    const _categoryFromType = {
      home: 'home', work: 'workplace', school: 'school',
      incarcerated: 'jail_prison', house_arrest: 'jail_prison',
      halfway_house: 'jail_prison', hospitalized: 'medical',
      traveling: 'transportation', rabbit_hole: 'generic',
      visit: 'generic', supervision_home: 'home', recovery_nap: 'home',
      temporary_housing: 'home',
    }[_resolvedLocationType] || 'generic';

    let location = null;
    // An active non-home state never defaults to the word "home" or to the home
    // category — that is the exact collapse that put a working character in bed.
    let resolvedLocationName = _stateLocationName || (_isActiveNonHome ? 'their current location' : 'home');
    let resolvedZoneName = null;
    let locationCategory = _isActiveNonHome ? _categoryFromType : 'home';
    let locationDescription = '';

    if (locationId) {
      const locList = await base44.asServiceRole.entities.LocationReference.filter({ id: locationId }, null, 1);
      location = locList?.[0];
      if (location) {
        // When the state name is set (rabbit hole / named destination), it is the
        // authority — do not overwrite it with the fetched Location's name.
        if (!_stateLocationName) {
          resolvedLocationName = location.name;
        }
        locationCategory = location.category || 'generic';
        locationDescription = location.description || '';
        // DO NOT pick the first zone. "No zone is better than a false zone."
        // The current zone must come from current-state evidence, not the first
        // listed zone on the Location. We have no per-character current-zone
        // field, so resolvedZoneName stays null unless real evidence exists.
      }
    }

    // ── THE ESTABLISHMENT IS THE PLACE; THE BUILDING IS ONLY ITS ADDRESS ──
    // A business operating inside a larger property is where the work actually happens.
    // The property is only the building it sits in — naming the building as the workplace
    // is what produced "at work at Gateway House" for someone employed by a business inside
    // it. Read from the same workplace record the employment block reads. Nothing is
    // created, moved or reassigned; the stored narrative location name is unchanged.
    const _workplaceHere = (character.resolved_presence_status === 'at_work' && location)
      ? (location.workplaces || []).find((w) => (w.worker_character_ids || []).includes(characterId)) || null
      : null;
    const _workplaceHereName = (_workplaceHere?.name || '').trim() || null;
    const workPlaceName = _workplaceHereName
      ? `${_workplaceHereName} — the business inside ${resolvedLocationName}`
      : resolvedLocationName;

    // ── THE SPACE INSIDE THE PLACE ────────────────────────────────────────────
    // A person is in a specific residence, guest room or suite — not in a whole
    // World. The unit, the establishment it belongs to and the place are read from
    // the records that already hold them; nothing is created or reassigned.
    // "S2, The Maravelle Grand Resort, Isla Maravelle" — never the place alone,
    // and never a building standing in for the establishment inside it.
    if (location && character.resolved_presence_status !== 'at_work') {
      const _units = Array.isArray(location.residential_units) ? location.residential_units : [];
      let _unit = null;
      if (character.vacation_mode === true && character.vacation_home_unit_id) {
        _unit = _units.find((u) => u.unit_id === character.vacation_home_unit_id) || null;
      }
      if (!_unit) {
        _unit = _units.find((u) => (u.occupant_character_ids || []).includes(characterId)) || null;
      }
      const _unitWorkplace = _unit
        ? (location.workplaces || []).find(
            (w) => w.workplace_id === (location.resident_housing_context || {})[`workplace_ref:${_unit.unit_id}`]
          )
        : null;
      const _parts = [];
      for (const part of [_unit?.unit_name, _unitWorkplace?.name, location.name]) {
        const value = (part || '').trim();
        if (value && !_parts.some((seen) => seen.toLowerCase() === value.toLowerCase())) _parts.push(value);
      }
      if (_parts.length > 0) resolvedLocationName = _parts.join(', ');
      // THE ENVIRONMENT IS THE SPACE THEY ARE IN — the unit's own description, else the
      // establishment's. A whole place's description describes the place, not the room:
      // a World's description is a city, which leaves the writer to invent the interior
      // and is the door through which a character ended up in their permanent home.
      const _spaceDescription = (_unit?.description || '').trim() || (_unitWorkplace?.description || '').trim();
      if (_spaceDescription) locationDescription = _spaceDescription;
    }

    console.log(`[generateAutomaticNarrative] Location: ${resolvedLocationName} (${locationId || 'none'})${_workplaceHereName ? ` | establishment: ${_workplaceHereName}` : ''}`);

    // ── USER PRESENCE — consume state the app already tracks ────────────────
    // UserSettings holds the user's current location and presence status.
    // If the user is physically co-present with the character, the narrative must
    // account for that. If the user is remote/away, do not invent physical presence.
    let userPresenceLine = '';
    try {
      const settingsList = await base44.asServiceRole.entities.UserSettings.filter(
        { owner_email: ownerEmail }, null, 1
      ).catch(() => []);
      const settings = settingsList?.[0];
      if (settings) {
        const userLocId = settings.user_current_location_id || null;
        const userPresence = settings.user_presence_status || 'away';
        const userWorldName = settings.fictional_world_name || 'the user';
        const charLocId = character.resolved_current_location_id || null;
        const userIsCoPresent = !!(
          userPresence === 'present' &&
          userLocId && charLocId &&
          userLocId === charLocId
        );
        if (userIsCoPresent) {
          userPresenceLine = `\nUSER PRESENCE: ${userWorldName} is physically co-present with ${narrativeName} at this location right now. The narrative may include their shared physical presence, interaction, or proximity. Do NOT make the user disappear from the established scene.`;
        } else if (userPresence === 'present' && userLocId) {
          userPresenceLine = `\nUSER PRESENCE: ${userWorldName} is present in the app world at a different location. This is a remote/text interaction — do NOT invent physical co-presence with ${narrativeName}.`;
        } else {
          userPresenceLine = `\nUSER PRESENCE: ${userWorldName} is not physically present with ${narrativeName} right now (away/remote). Do NOT invent physical co-presence.`;
        }
      }
    } catch (presenceErr) {
      console.warn(`[generateAutomaticNarrative] User presence check skipped (non-blocking): ${presenceErr.message}`);
    }

    // ── DETERMINE STATE — precise and enforced ────────────────────────────
    const nowET = new Date(NOW.toLocaleString('en-US', { timeZone: 'America/New_York' }));
    const hour = nowET.getHours();
    const minute = nowET.getMinutes();
    const currentMinutes = hour * 60 + minute;

    const timeOfDay =
      hour >= 5 && hour < 7 ? 'early_morning' :
      hour >= 7 && hour < 10 ? 'morning' :
      hour >= 10 && hour < 12 ? 'late_morning' :
      hour >= 12 && hour < 14 ? 'midday' :
      hour >= 14 && hour < 17 ? 'afternoon' :
      hour >= 17 && hour < 20 ? 'evening' :
      hour >= 20 && hour < 23 ? 'night' :
      'late_night';

    // Sleep state — AUTHORITATIVE PRESENCE OUTRANKS SCHEDULE.
    // resolved_presence_status directly tells us if the character is sleeping
    // (sleeping, napping, passed_out). Active states (at_work, at_school,
    // incarcerated, hospitalized, traveling, rabbit_hole, etc.) mean the
    // character is awake regardless of what the sleep schedule says. The schedule
    // is a fallback ONLY when presence is home / unspecified.
    const _sleepingPresenceStates = ['sleeping', 'napping', 'passed_out'];
    const _activeAwakeStates = [
      'at_work', 'at_school', 'visiting', 'traveling',
      'incarcerated', 'house_arrest', 'confined', 'hospitalized',
      'rabbit_hole', 'under_supervision', 'temporary_housing',
    ];
    // ONE TRUTH FOR ACTIVE CHARACTERS: resolved_presence_status is the committed sleep
    // state. It is written by the location authority and read as-is by Home, Chat and
    // Travel. 'home' therefore means AWAKE AT HOME — the clock alone must never turn it
    // into sleep, which is how a character at home kept being written asleep. The
    // schedule window remains the sleep derivation for NPC types only, mirroring
    // sleepUtils, and is a fallback for a record with no presence state at all.
    const _isNpcSleepType = ['npc_regular', 'npc_family_member', 'npc_fictitious', 'npc', 'promoted_npc'].includes(character.character_type);
    let isAsleep;
    if (_sleepingPresenceStates.includes(_presenceStatusEarly)) {
      isAsleep = true;
    } else if (_activeAwakeStates.includes(_presenceStatusEarly) || _presenceStatusEarly === 'home') {
      isAsleep = false;
    } else {
      // No ordinary presence state (NPC schedule window, or a record with none at all).
      const wakeHour = character.wake_up_time ? parseInt(character.wake_up_time.split(':')[0]) : 7;
      const sleepHour = character.sleep_start_time ? parseInt(character.sleep_start_time.split(':')[0]) : 23;
      isAsleep = _isNpcSleepType
        ? (hour >= sleepHour || hour < wakeHour)
        : false;
    }
    const sleepState = isAsleep ? 'asleep' : 'awake';

    // Work state — AUTHORITATIVE PRESENCE IS THE DECIDING FACTOR.
    // The schedule fields (work_days/work_start_time/work_end_time) indicate when
    // work SHOULD happen, but they do NOT override where the character actually is.
    // A character who is home (resolved_presence_status='home', location=home) but
    // whose schedule says they "should" be at work must NOT be narrated as at work —
    // that would hallucinate them into their workplace against the authoritative state.
    // isAtWork is true ONLY when the authoritative presence confirms work
    // (resolved_presence_status === 'at_work') OR the authoritative resolved location
    // IS their work location AND the schedule is currently active.
    // VACATION MODE — the character's own authoritative vacation suspends their employer
    // obligations for its whole duration. No workday is generated for a vacationing
    // character, not even remotely from a hotel room or another vacation location.
    const vacationActive = character.vacation_mode === true;
    let workState = 'off_work';
    let isAtWork = false;
    if (!vacationActive && character.resolved_presence_status === 'at_work') {
      workState = 'at_work';
      isAtWork = true;
    }
    if (!vacationActive && !isAtWork && character.work_days && character.work_start_time && character.work_end_time) {
      const dayOfWeek = nowET.getDay();
      const [wsh, wsm] = character.work_start_time.split(':').map(Number);
      const [weh, wem] = character.work_end_time.split(':').map(Number);
      const workStart = wsh * 60 + wsm;
      const workEnd = weh * 60 + wem;
      const scheduleActive = character.work_days.includes(dayOfWeek) && currentMinutes >= workStart && currentMinutes < workEnd;
      // Only treat as at-work if the authoritative location IS the work location.
      const workLocId = character.occupation_location_id || character.current_work_location_id;
      const atWorkLocation = workLocId && locationId === workLocId;
      if (scheduleActive && atWorkLocation) {
        workState = 'at_work';
        isAtWork = true;
      }
    }

    // Travel state — TRANSIT REMOVED. Travel is instant teleportation; there is
    // no in-transit state to narrate. A stale travel_status / traveling_to_location_name
    // must NEVER make the character think they are traveling. Presence is governed
    // solely by resolved_presence_status / resolved_current_location (home, at_work, visiting).
    const isTraveling = false;
    const travelDestination = null;

    // Presence — already resolved above as _presenceStatusEarly (authoritative)
    const presenceStatus = _presenceStatusEarly;

    // ── ONE OCCURRENCE, ONE NARRATIVE ──────────────────────────────────────
    // A completed shift or a committed move reaches this generator from more than one
    // established pathway: the schedule enforcement, the presence authority, and the
    // entity trigger on the committed location write. They all describe the SAME
    // occurrence, so the occurrence is recorded once. An identical transition for the
    // same place already narrated minutes ago IS that same occurrence and is not
    // narrated a second time. A genuinely later transition is a different occurrence
    // and still speaks — nothing legitimate is suppressed.
    // An occurrence is identified by WHAT IT IS — never by how long ago anything happened:
    //   • a completed shift is that shift: its Eastern date and its scheduled hours;
    //   • a dismissed school day is that school day;
    //   • a committed move is that commit: the instant the presence authority wrote.
    // The same occurrence arriving from several pathways carries the same key and is not
    // written twice. A DIFFERENT occurrence — leaving, coming back for something and
    // leaving again a minute later — carries a different key and is always narrated.
    // There is no cooldown and no elapsed-time window anywhere in this decision.
    let occurrenceKey = null;
    if (!isManual && (isWorkEnd || isSchoolEnd || isLocationChange)) {
      const _etDate = nowET.toLocaleDateString('en-CA');
      if (isWorkEnd) {
        occurrenceKey = `work_end|${characterId}|${_etDate}|${character.work_start_time || ''}-${character.work_end_time || ''}`;
      } else if (isSchoolEnd) {
        occurrenceKey = `school_end|${characterId}|${_etDate}`;
      } else {
        const _commitInstant = character.resolved_last_updated_at || character.last_arrived_time || null;
        occurrenceKey = _commitInstant
          ? `location_change|${characterId}|${_commitInstant}|${locationId || ''}`
          : null;
      }
      if (occurrenceKey) {
        try {
          const _existingOccurrence = await base44.asServiceRole.entities.CharacterAutomaticNarrative.filter(
            { character_id: characterId, occurrence_key: occurrenceKey }, null, 1
          ).catch(() => []);
          if (_existingOccurrence?.length) {
            console.log(
              `[generateAutomaticNarrative] ⏭️ This occurrence is already narrated ` +
              `(${occurrenceKey}) — not written again for trigger=${trigger}`
            );
            return Response.json({
              success: false,
              skipped: true,
              reason: 'same_occurrence_already_narrated',
              occurrence_key: occurrenceKey,
              alreadyNarratedAt: _existingOccurrence[0].timestamp,
              trigger,
            });
          }
        } catch (_occErr) {
          console.warn(`[generateAutomaticNarrative] Occurrence identity check failed (non-blocking): ${_occErr.message}`);
        }
      }
    }

    // ── DEDUPLICATION: Same-instance check ─────────────────────────────────
    // Before generating a new narrative, verify that something actually changed
    // since the last narrative. Re-generating the same "at work" or "at school"
    // entry when the character is still at work/school creates duplicate entries.
    // Skip if: same location, same sleep/work/travel state, within 60 minutes,
    // AND no manual trigger (manual_right_now always generates).
    // A completed scheduled shift always generates: presence can still read
    // 'at_work' when the shift ends, so the state comparison would otherwise
    // treat the shift end as "unchanged" and drop the narrative.
    // A committed location change still speaks immediately (the interval gate above is
    // bypassed for it), but it is NOT exempt from this same-instance check: the same move
    // reaching the generator twice is one transition, not two beats. A real later move
    // carries a different location and still narrates.
    if (!isManual && !isWorkEnd && !isSchoolEnd) {
      try {
        const lastTwoNarrs = await base44.asServiceRole.entities.CharacterAutomaticNarrative.filter(
          { character_id: characterId },
          '-timestamp',
          2
        ).catch(() => []);
        const lastNarr = lastTwoNarrs?.[0];
        if (lastNarr?.timestamp) {
          const lastNarrMs = new Date(lastNarr.timestamp).getTime();
          const elapsedMs = NOW.getTime() - lastNarrMs;
          // Check if state is unchanged from last narrative
          const sameLocation = lastNarr.location_id === locationId;
          const sameSleep    = lastNarr.sleep_state === sleepState;
          const sameWork     = lastNarr.work_state === workState;
          const sameTravel   = lastNarr.travel_state === travelState;
          const stateUnchanged = sameLocation && sameSleep && sameWork && sameTravel;

          // ── UNCHANGED CIRCUMSTANCES ARE NOT A NEW BEAT ────────────────────────
          // A shift, a night's sleep or an ordinary day at home is ONE circumstance, not
          // one per poll. While nothing has actually changed, the paper does not print the
          // same arrival, the same "still working" or the same evening again: an eight-hour
          // shift leaves room for its arrival, at most one meaningful activity, its
          // departure and what happens after — never a fresh announcement every hour.
          // Transitions still speak immediately: work_end, school_end, a committed
          // location change and a manual Right Now all bypass this gate entirely.
          const onShiftOrAsleep = workState === 'at_work' || sleepState === 'asleep';
          const SAME_INSTANCE_DEDUP_MS = (onShiftOrAsleep ? 6 : 4) * 60 * 60 * 1000;

          if (elapsedMs < SAME_INSTANCE_DEDUP_MS && stateUnchanged) {
            console.log(
              `[generateAutomaticNarrative] ⏭️ Dedup skipped: same instance — ` +
              `loc=${resolvedLocationName} sleep=${sleepState} work=${workState} travel=${travelState} ` +
              `elapsed=${Math.round(elapsedMs / 60000)}min`
            );
            return Response.json({
              success: false,
              skipped: true,
              reason: 'same_instance_dedup',
              detail: 'location, sleep, work, and travel state unchanged since last narrative',
              lastNarrativeTime: lastNarr.timestamp,
              elapsedMinutes: Math.round(elapsedMs / 60000),
            });
          }
        }
      } catch (dedupErr) {
        console.warn(`[generateAutomaticNarrative] Dedup check failed (non-blocking): ${dedupErr.message}`);
      }
    }

    // ── THE SPACE INSIDE THE HOME ─────────────────────────────────────────
    // A multi-dwelling residence keeps each household's space in residential_units.
    // The assignment is the authority, so a character at home is placed in their own
    // apartment instead of a generic house — never in an invented room.
    let homeUnitName = null;
    if (location && Array.isArray(location.residential_units)) {
      // The space they are actually living in right now — the vacation accommodation
      // while Vacation Mode is on, otherwise the residence the property assigns them.
      const _unit = (character.vacation_mode === true && character.vacation_home_unit_id
        ? location.residential_units.find(u => u.unit_id === character.vacation_home_unit_id)
        : null)
        || location.residential_units.find(u => (u.occupant_character_ids || []).includes(characterId));
      if (_unit?.unit_name) homeUnitName = _unit.unit_name;
    }

    // ── RECENT NARRATIVE BEATS — what they have most recently LIVED ─────────
    // The last chat message is not the last thing the character experienced. A narrative
    // is a narrative no matter WHICH writer produced it: Right Now, the automatic system,
    // Let Them Act, Insert Serenity, Insert Drama, Show Action, a Story Event, or a
    // narrative the user wrote and shared. Every one of them is stored as a narrative
    // record or a narrative message, so they are read together into ONE chronological
    // sequence and the three most recent are kept — never three per writer.
    // Read-only, and started now so it runs alongside the canonical context build.
    const _beatMs = (entry) => new Date(entry?.timestamp || 0).getTime();
    const recentBeatsPromise = (async () => {
      const [automaticBeats, narrativeMessages] = await Promise.all([
        base44.asServiceRole.entities.CharacterAutomaticNarrative
          .filter({ character_id: characterId }, '-timestamp', 8).catch(() => []),
        base44.asServiceRole.entities.Message
          .filter({ character_id: characterId }, '-timestamp', 60).catch(() => []),
      ]);
      const seenTexts = new Set();
      const combined = [];
      const push = (entry) => {
        const text = (entry?.text || '').trim();
        if (text.length < 40) return; // empty placeholders and one-liners are not narratives
        const key = text.replace(/\s+/g, ' ').slice(0, 140).toLowerCase();
        if (seenTexts.has(key)) return; // the same moment stored twice is one beat
        seenTexts.add(key);
        combined.push(entry);
      };
      for (const b of automaticBeats || []) {
        if (!b?.narrative_text?.trim()) continue;
        push({ text: b.narrative_text, timestamp: b.timestamp, local_time: b.local_time, location_name: b.location_name });
      }
      for (const m of narrativeMessages || []) {
        // Stored representations of is_narrative differ (true, 1, "true"), so the flag is
        // read by truthiness instead of a strict DB equality filter.
        if (!m?.is_narrative) continue;
        if (m.recovery_signal || m.canon_excluded) continue;
        push({
          text: m.content,
          timestamp: m.timestamp || m.created_date,
          local_time: m.timestamp
            ? new Date(m.timestamp).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })
            : '',
          location_name: null,
        });
      }
      return combined.sort((a, b) => _beatMs(b) - _beatMs(a)).slice(0, 3);
    })();

    // ── NEEDS SNAPSHOT ────────────────────────────────────────────────────
    const needsSnapshot = {
      hunger: character.hunger_value ?? 70,
      energy: character.energy_value ?? 75,
      social: character.social_value ?? 65,
      health: character.health_value ?? 80,
      mental: character.mental_value ?? 70,
      financial_need: character.financial_need_value ?? 60,
      hygiene: character.hygiene_value ?? 75,
      comfort: character.comfort_value ?? 70,
    };

    // ── TIME RECONCILIATION: Check for expired actions ──────────────────────
    // Resolve any actions completed since last narrative
    let reconciliationUpdates = {};
    try {
      // The module is fetched from a CDN on every run. A slow fetch must never hold up
      // the narrative, so the load is bounded: if it does not arrive quickly the
      // reconciliation is skipped exactly as it already is when the load fails.
      const _reconModule = await Promise.race([
        import('https://cdn.jsdelivr.net/gh/base44/app@latest/lib/actionExpirationEngine.js'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('reconciliation module timed out')), 1500)),
      ]);
      const reconciliation = _reconModule.enforceTimeReconciliation(character, character.updated_date);
      if (reconciliation.expired && Object.keys(reconciliation.updates).length > 0) {
        console.log(`[generateAutomaticNarrative] ✓ Resolved expired action | Updates:`, reconciliation.updates);
        Object.assign(character, reconciliation.updates);
        reconciliationUpdates = reconciliation.updates;
      }
    } catch (recErr) {
      console.log(`[generateAutomaticNarrative] Reconciliation skipped (non-blocking):`, recErr.message);
    }

    // ── CANONICAL CONTEXT: full identity from shared truth service ───────────
    // Replaces inline personality/soap opera/memory building.
    // Failure here is non-blocking — we still generate with minimal inline context,
    // but we log visibly so it's diagnosable.
    let canonicalSystemPrompt = null;
    let canonicalHardFacts = '';
    let canonicalLoaded = false;
    let canonicalFallbackUsed = false;

    try {
      const ctxRes = await base44.asServiceRole.functions.invoke('buildCanonicalCharacterContext', {
        characterId,
        interactionContext: 'automatic_narrative',
        topKMemories: 6,
      });
      const ctxData = ctxRes?.data || ctxRes;
      if (ctxData?.systemPrompt && ctxData?.character) {
        canonicalSystemPrompt = ctxData.systemPrompt;
        canonicalHardFacts = ctxData.hardFacts || '';
        canonicalLoaded = true;
      } else {
        canonicalFallbackUsed = true;
        console.warn(`[generateAutomaticNarrative] Canonical context returned no systemPrompt for ${narrativeName} (${characterId}) — falling back to minimal inline context`);
      }
    } catch (ctxErr) {
      canonicalFallbackUsed = true;
      console.warn(`[generateAutomaticNarrative] Canonical context unavailable for ${narrativeName} (${characterId}): ${ctxErr.message} — falling back to minimal inline context`);
    }

    // Fallback: minimal inline identity — only if canonical service fails
    if (!canonicalLoaded) {
      canonicalSystemPrompt = `You are ${narrativeName}. ${character.personality_summary || 'A real person with their own life and personality.'}\nEmotional state: ${character.emotional_state || 'calm'}.`;
    }

    // ── PLACE RECONCILIATION WITH THE LIVE SNAPSHOT ───────────────────────────
    // buildCanonicalCharacterContext builds its place blocks from the stored record, and
    // those fields lag the schedule. When the caller supplies the resolved snapshot
    // (Right Now), every block that declares where the character physically is must agree
    // with it: a corrected situation block is worthless if another block still asserts the
    // old place, because the model follows whichever it read last.
    // ONLY place/presence-assertion lines are touched here. Sleep, passed-out and recovery
    // guidance passes through untouched — those systems are outside this repair's scope.
    if (canonicalLoaded && authoritativeState && character.resolved_current_location_name) {
      // The space the character is actually in (residence/room, the establishment it
      // belongs to, then the place) — already composed from this same authoritative
      // state above. Falling back to the stored field keeps rabbit holes intact.
      const authNameRaw = resolvedLocationName || character.resolved_current_location_name;
      const authPresenceRaw = character.resolved_presence_status || '';
      const authPresence = authPresenceRaw.replace(/_/g, ' ');
      const snapshotAtWork = authPresenceRaw === 'at_work';
      // At work the place asserted here is the business that employs them, with the
      // building as its address — never the building alone. Otherwise this rewrite
      // replaced the establishment the canonical block had just resolved.
      const authName = (snapshotAtWork && _workplaceHereName)
        ? `${_workplaceHereName} — the business inside ${authNameRaw}`
        : authNameRaw;
      const snapshotAtSchool = authPresenceRaw === 'at_school';
      const reconciledLines = canonicalSystemPrompt.split('\n').filter((line) => {
        if (!snapshotAtWork && (line.startsWith('AUTHORITATIVE PRESENCE: AT WORK') || line.startsWith('PRESENCE STATUS: at_work'))) return false;
        if (!snapshotAtSchool && (line.startsWith('AUTHORITATIVE PRESENCE: AT SCHOOL') || line.startsWith('PRESENCE STATUS: at_school'))) return false;
        return true;
      }).map((line) => {
        if (line.startsWith('YOU ARE HERE RIGHT NOW:')) {
          return `YOU ARE HERE RIGHT NOW: ${authName}. This is your only physical location.`;
        }
        if (line.startsWith('CURRENT LOCATION:')) {
          return `CURRENT LOCATION: ${authName}${authPresence ? ` (${authPresence})` : ''}. You are physically here and only here right now; anything in earlier messages, narratives, promises or history that places you elsewhere is outdated. A promise, a plan, or a user-confirmed scheduled move is NOT an arrival — only this line establishes where you physically are.`;
        }
        if (/^Your [Cc]urrent [Ll]ocation:/.test(line)) return `Your Current Location: ${authName}`;
        return line;
      });
      canonicalSystemPrompt = reconciledLines.join('\n');
      console.log(`[generateAutomaticNarrative] Canonical place/presence blocks reconciled to snapshot: ${authName} | presence=${authPresenceRaw || 'none'}`);
    }

    // ── RECENT NARRATIVE BEATS (resolved) ────────────────────────────────────
    // Oldest first, newest last: the newest beat is what the present continues from.
    const recentBeats = ((await recentBeatsPromise) || [])
      .filter(b => b?.text?.trim())
      .reverse();
    console.log(`[generateAutomaticNarrative] Recent narrative beats (any writer): ${recentBeats.length}${recentBeats.length > 0 ? ` | newest=${recentBeats[recentBeats.length - 1]?.local_time || 'n/a'}` : ''}`);
    const recentBeatsBlock = recentBeats.length > 0
      ? `\nRECENT NARRATIVE BEATS — WHAT ${narrativeName} HAS MOST RECENTLY LIVED (oldest first, newest last, from any writer):
${recentBeats.map((b, i) => `BEAT ${i + 1} (${b.local_time || ''}${b.location_name ? ` at ${b.location_name}` : ''}): ${b.text.trim()}`).join('\n')}

HOW TO USE THEM:
- These are what actually happened to ${narrativeName}. They outrank any older message, text, or promise when deciding how they currently feel and what they were doing a moment ago.
- The newest beat is the state to continue from. Do NOT re-narrate, restate, or rewind it, and do not repeat its wording or its activity.
- The last thing ${narrativeName} SAID is not necessarily the last thing they EXPERIENCED. When a later beat shows a different emotional direction, the beat wins.
- Anything a beat established that the SITUATION block or the current needs contradict is history and has passed.
`
      : "";

    // ── FULL DIAGNOSTIC LOG ───────────────────────────────────────────────────
    console.log(
      `[generateAutomaticNarrative] route=automatic_narrative` +
      ` | character=${narrativeName} (${characterId})` +
      ` | owner=${ownerEmail}` +
      ` | canonical_loaded=${canonicalLoaded}` +
      ` | hard_facts_loaded=${canonicalHardFacts.length > 0}` +
      ` | fallback_used=${canonicalFallbackUsed}` +
      ` | trigger=${trigger}`
    );

    // ── BUILD STATE-ACCURATE PROMPT ───────────────────────────────────────
    const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    const dayName = nowET.toLocaleDateString('en-US', { weekday: 'long' });

    // Current activity — descriptive state the app already tracks. This is
    // current evidence of what the character is doing and must be preserved.
    const currentActivity = character.current_activity || null;
    const activityLine = currentActivity
      ? `\n- CURRENT ACTIVITY: ${currentActivity} — continue from this activity unless the scene naturally changes it. Do NOT silently reroll or reset it.`
      : '';

    // Derive the dominant constraint
    let situationBlock = '';
    if (isAsleep) {
      situationBlock = `SITUATION: ${narrativeName} is ASLEEP right now.
- Do NOT depict them awake, moving, speaking, or doing anything active.
- Narrative must reflect sleep: physical rest, breathing, stillness, possible dreams, subconscious.
- Location: ${resolvedLocationName}${resolvedZoneName ? ` — ${resolvedZoneName}` : ''}${activityLine}`;
    } else if (isAtWork) {
      situationBlock = `SITUATION: ${narrativeName} is AT WORK right now.
- Location: ${workPlaceName}${resolvedZoneName ? ` — ${resolvedZoneName}` : ''}
- Occupation: ${character.occupation || 'their job'}
- Narrative must reflect work tasks, work environment, coworkers, or professional mindset.
- Do NOT depict them at home, relaxing, or away from work.
- WORK STATUS WORDING: This narrative establishes CURRENT STATE, not a transition. Describe ${narrativeName} as currently AT WORK (e.g., "${narrativeName} is at work at ${workPlaceName}." / "${narrativeName} is working at ${workPlaceName}."). Name the business that employs them, never the building alone — the building is only where that business operates. Do NOT use transition wording ("has gone to work", "gone to work", "went to work", "headed to work", "left for work", "arrived at work") — the notification timing is NOT the moment they left or arrived. The schedule determines the work state; a delayed notification does NOT imply late arrival.
- WORK EXPERIENCE IS CHARACTER-DERIVED: There is no default attitude toward work. Derive their experience from their personality, education, history, and actual circumstances. They may love their work, find it routine, feel neutral, or dislike it. A problem is not automatically stress — a knowledgeable character may find problems engaging. A normal workday does not require a crisis, conflict, or emotional arc. Ordinary competence and routine are valid. Do NOT default to work stress, dread, resentment, or the assumption they would rather not be working.
- WORK IS UNDERWAY, NOT PAUSED: show a specific task, duty, customer, coworker or piece of the job in progress — not standing around, waiting, doing nothing, or staring off. A genuine lull in a slow shift is fine, but it must read as this job at this workplace, not idleness.${activityLine}`;
    } else if (presenceStatus === 'at_school') {
      situationBlock = `SITUATION: ${narrativeName} is AT SCHOOL right now.
- Location: ${resolvedLocationName}${resolvedZoneName ? ` — ${resolvedZoneName}` : ''}
- Narrative must reflect school activities, classes, studying, campus environment, or student life.
- Do NOT depict them at home, at work, or away from school.
- This is a CURRENT STATE, not a transition. Describe ${narrativeName} as currently AT SCHOOL. Do NOT use transition wording ("went to school", "headed to class", "arrived at school").${activityLine}`;
    } else if (presenceStatus === 'incarcerated' || presenceStatus === 'house_arrest' || presenceStatus === 'confined') {
      situationBlock = `SITUATION: ${narrativeName} is INCARCERATED / CONFINED right now.
- Location: ${resolvedLocationName}${resolvedZoneName ? ` — ${resolvedZoneName}` : ''}
- Narrative must reflect the confinement reality: cell, facility, restricted movement, institutional environment.
- Do NOT depict them at home, at work, in public, or free to move around normally.
- This is a CURRENT STATE, not a transition.${activityLine}`;
    } else if (presenceStatus === 'hospitalized') {
      situationBlock = `SITUATION: ${narrativeName} is HOSPITALIZED / RECEIVING CARE right now.
- Location: ${resolvedLocationName}${resolvedZoneName ? ` — ${resolvedZoneName}` : ''}
- Narrative must reflect the medical setting: patient room, treatment, care environment, medical staff.
- Do NOT depict them at home, at work, or in a non-medical setting.
- Do NOT reset to a hospital lobby or entrance — continue from the established care area.
- This is a CURRENT STATE, not a transition.${activityLine}`;
    } else if (presenceStatus === 'traveling') {
      situationBlock = `SITUATION: ${narrativeName} is TRAVELING right now.
- Destination: ${resolvedLocationName}${resolvedZoneName ? ` — ${resolvedZoneName}` : ''}
- Narrative must reflect the travel/destination context.
- Do NOT depict them at home unless newer information establishes arrival.
- This is a CURRENT STATE, not a transition.${activityLine}`;
    } else if (presenceStatus === 'rabbit_hole') {
      situationBlock = `SITUATION: ${narrativeName} is at ${resolvedLocationName} right now (rabbit-hole destination).
- This destination may not have ordinary explorable rooms or zones — describe activity appropriate to this destination without inventing a fake room entity.
- Do NOT replace this destination with the character's home or borrow a room from an unrelated Location.
- Do NOT manufacture a home living room, bedroom, lobby, or generic office just because the normal location system expects one.
- Continue from the established activity and context for this destination.${activityLine}`;
    } else if (_isActiveNonHome) {
      situationBlock = `SITUATION: ${narrativeName} is AWAKE and at ${resolvedLocationName} right now.
- Location: ${resolvedLocationName}${resolvedZoneName ? ` — ${resolvedZoneName}` : ''}
- Category: ${locationCategory}
${locationDescription ? `- Environment: ${locationDescription}` : ''}
- This is an active non-home state (${presenceStatus}). Do NOT depict them at home or reset to a default room.
- Narrative must reflect what they'd realistically be doing here at this time.${activityLine}`;
    } else {
      situationBlock = `SITUATION: ${narrativeName} is AWAKE and ${presenceStatus === 'home' ? 'at home' : `at ${resolvedLocationName}`}.
- Location: ${resolvedLocationName}${resolvedZoneName ? ` — ${resolvedZoneName}` : ''}
- Category: ${locationCategory}
${homeUnitName && presenceStatus === 'home' ? `- Their own living space: ${homeUnitName}\n` : ''}${locationDescription ? `- Environment: ${locationDescription}` : ''}
- BEING HOME IS NOT AN ACTIVITY AND IS NOT SLEEP. ${narrativeName} is awake. Do not write them asleep, dozing, lying in bed, drifting off, staring into space, or simply "letting time pass" — this state says awake and at home.
- Show them in the middle of ONE concrete thing they are actually doing: cooking or eating something, cleaning or tidying, laundry, showering or grooming, getting dressed, reading, watching something, music, a personal project, studying, exercising, a call or a conversation with someone who is there, having just come in, or getting ready to head out. Ordinary domestic life is the point.
- Choose the activity from their current needs, this hour, their personality, their occupation and their established habits. Quiet or restful is allowed only when their needs, health or the hour genuinely support it — it must never be the default.
- Do NOT open a new drama, a new conversation, an emotional confrontation or a location change. This is a snapshot of a living day, not a plot event.${activityLine}`;
    }

    // VACATION MODE — this day is a vacation, not a workday. The restriction is stated in
    // the same place the day's situation is decided, so no later block can hand them a job.
    const vacationBlock = vacationActive ? `

VACATION MODE — ACTIVE (AUTHORITATIVE):
- ${narrativeName} is on vacation. Their employer's obligations are suspended for the entire vacation.
- FORBIDDEN: reporting to their workplace, working a shift, performing their normal job duties, reviewing or finishing work files, reports, emails or paperwork, working on employer projects, deadlines or targets — INCLUDING remotely from this room or any other vacation location.
- FORBIDDEN: inventing a workday, a deadline, project stress, a boss chasing them, or guilt about work left behind.
- If CURRENT ACTIVITY or an earlier beat mentions work, it is over: do not continue it, do not resume it, and do not turn it into today's task.
- Write ordinary vacation life instead: rest, leisure, meals, the pool or beach, sightseeing, shopping, reading, time with whoever is here.` : '';

    // SCHEDULED SHIFT COMPLETION overrides the working-state framing. The existing
    // enforcement pathway established that the scheduled shift reached its end time,
    // so the narrative must recognize the shift as complete — even when the stored
    // presence has not been rewritten yet. Location stays authoritative: nothing is
    // moved, invented, or announced, and no destination or commute is fabricated.
    if (isWorkEnd) {
      const _shiftEndLabel = shiftContext?.shift_end_time || character.work_end_time || null;
      const _endLabel12 = (() => {
        if (!_shiftEndLabel) return null;
        const [h, m] = String(_shiftEndLabel).split(':').map(Number);
        if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
        const hour12 = ((h + 11) % 12) + 1;
        return `${hour12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'} Eastern`;
      })();
      situationBlock = `SITUATION: ${narrativeName}'s scheduled work shift has ENDED${_endLabel12 ? ` (scheduled end ${_endLabel12})` : ''}.
- The scheduled work activity is COMPLETE. Work is over for today.
- Do NOT describe ${narrativeName} as still working, still at work, still at the office, still on the clock, finishing up, staying late, wrapping up duties, or in the middle of job tasks.
- Do NOT announce a destination, a commute in progress, or a planned move. If nothing else says otherwise, this is simply the moment after the shift.
- Location: ${resolvedLocationName}${resolvedZoneName ? ` — ${resolvedZoneName}` : ''}. This is authoritative and unchanged by this narrative.
- Write the first moments after the shift ends: the shift leaving their body and attention, what they do immediately after, how the day's work settles.${isAsleep ? `\n- ${narrativeName} is ASLEEP right now. Reflect rest and stillness, not activity.` : ''}${activityLine}`;
    }

    // SCHOOL DISMISSAL overrides the in-session framing. The established school schedule
    // pathway established that the scheduled school day reached its end time, so the
    // narrative must recognize the school day as complete. Nothing is moved or invented.
    if (isSchoolEnd) {
      situationBlock = `SITUATION: ${narrativeName}'s scheduled school day has ENDED.
- The school day is COMPLETE. Classes are over and the students are dismissed for the day.
- Do NOT describe ${narrativeName} as still in class, still at school, in a lesson, or in the middle of schoolwork.
- Do NOT announce a destination, a commute in progress, or a planned move. If nothing else says otherwise, this is simply the moment after dismissal.
- Location: ${resolvedLocationName}${resolvedZoneName ? ` — ${resolvedZoneName}` : ''}. This is authoritative and unchanged by this narrative.
- Write the first moments after the school day ends: the day letting go, what they do immediately after dismissal, how the rest of the afternoon opens up.${isAsleep ? `\n- ${narrativeName} is ASLEEP right now. Reflect rest and stillness, not activity.` : ''}${activityLine}`;
    }

    // Needs color — thresholds match stable baselines (75), not critical-only.
    // A character whose hunger is below 75 (the stable baseline) is hungry and
    // should eat. A character whose hygiene is below 75 should freshen up.
    // The LLM needs this signal at the stable threshold, not just at crisis,
    // so autonomous narratives document eating and hygiene at normal hunger
    // levels (e.g. hunger 70) — not only when needs are critically low.
    const needsHints = [];
    if (needsSnapshot.hunger < 75) needsHints.push(needsSnapshot.hunger < 40 ? 'they are very hungry and need to eat right now' : 'they are hungry and want to eat something');
    if (needsSnapshot.energy < 35) needsHints.push('they feel exhausted');
    if (needsSnapshot.social < 30) needsHints.push('they feel isolated or lonely');
    if (needsSnapshot.hygiene < 75) needsHints.push(needsSnapshot.hygiene < 40 ? 'they really need to clean up' : 'they want to freshen up');
    if (needsSnapshot.mental < 30) needsHints.push('they are mentally stressed or overwhelmed');

    // ── AUTHORITATIVE LIFE NEEDS ───────────────────────────────────────────
    // The values themselves must reach the model. Negative hints alone told it what
    // was low but never what was FULL, so an earlier narrative's exhaustion carried
    // forward and was written again while Energy read 100. The values are the
    // character's current physical condition and outrank any older description.
    const _band = (v, hi, mid, hiLabel, midLabel, lowLabel) => v >= hi ? hiLabel : v >= mid ? midLabel : lowLabel;
    const needsValueLines = [
      `- Energy: ${Math.round(needsSnapshot.energy)} — ${_band(needsSnapshot.energy, 70, 40, 'fully rested, wide awake', 'ordinary tiredness', 'running low on energy')}`,
      `- Hunger: ${Math.round(needsSnapshot.hunger)} — ${_band(needsSnapshot.hunger, 75, 40, 'fed and comfortable', 'hungry, would like to eat', 'very hungry')}`,
      `- Hygiene: ${Math.round(needsSnapshot.hygiene)} — ${_band(needsSnapshot.hygiene, 75, 40, 'clean and fresh', 'could freshen up', 'needs to clean up')}`,
      `- Comfort: ${Math.round(needsSnapshot.comfort)} — ${_band(needsSnapshot.comfort, 70, 40, 'physically comfortable', 'mildly uncomfortable', 'uncomfortable')}`,
      `- Mental: ${Math.round(needsSnapshot.mental)} — ${_band(needsSnapshot.mental, 70, 40, 'mentally steady', 'some mental strain', 'significantly strained')}`,
      `- Social: ${Math.round(needsSnapshot.social)} — ${_band(needsSnapshot.social, 65, 30, 'socially fulfilled', 'socially under-stimulated', 'socially isolated')}`,
      `- Health: ${Math.round(needsSnapshot.health)} — ${_band(needsSnapshot.health, 70, 40, 'in good health', 'minor health strain', 'in poor health')}`,
    ].join('\n');
    const needsStateBlock = `
AUTHORITATIVE LIFE NEEDS — CURRENT VALUES (0 = completely deprived, 100 = fully satisfied):
${needsValueLines}
${needsHints.length > 0 ? `CURRENT PHYSICAL/EMOTIONAL STATE: ${needsHints.join(', ')}.\n` : ''}NON-CONTRADICTION RULE — ABSOLUTE:
- Never present a physical condition these values contradict. At Energy 70-100 the character is rested: do NOT write heavy or uncooperative limbs, lingering soreness, struggling to keep their eyes open, fighting to stay awake, or being pulled toward sleep by exhaustion.
- Exhaustion belongs only to Energy below 35. Ordinary tiredness belongs to 40-69. Hunger, freshness, discomfort, strain and isolation follow the same rule against their own values.
- Normal emotions, mood, personality and brief passing sensations remain free — only a condition contradicting these values as an established state is forbidden.
- A condition described by an earlier narrative is history. If it contradicts these values now, it has passed and must not be carried forward.
- If a cause in the SITUATION block above genuinely establishes one (illness, injury, medication, a stated circumstance), the narrative may reflect it — but never as generic exhaustion that contradicts Energy.
- These values are read-only authority. Never treat the narrative as a reason to change them.`;
    const needsLine = needsStateBlock;

    // ── QUIRK TENDENCIES — influence narrative tone, never force activities ─
    const quirkHints = [];
    if (character.trait_clean_freak) quirkHints.push('they keep their living space tidy and feel bothered by clutter');
    if (character.trait_self_care_focused) quirkHints.push('they are meticulous about personal grooming and hygiene');
    if (character.trait_health_conscious) quirkHints.push('they are mindful of their health and make generally healthy choices');
    const quirkLine = quirkHints.length > 0
      ? `\nPERSONAL TENDENCIES: ${quirkHints.join('; ')}. Let these naturally color what they are doing without forcing a specific activity.`
      : '';

    // Pronouns come from the character's own established gender only — never from a name,
    // nickname, alias, appearance or occupation. A nonconforming, other or unrecorded gender is
    // given no pronoun set: the narrative then refers to the person by name.
    const charGender = String(character.gender || '').trim().toLowerCase();
    const pronounsEstablished = charGender === 'male' || charGender === 'female';
    const charPronouns = charGender === 'male' ? 'he/him' : charGender === 'female' ? 'she/her' : null;
    const subjectPronoun = charGender === 'male' ? 'he' : charGender === 'female' ? 'she' : null;
    const objectPronoun = charGender === 'male' ? 'him' : charGender === 'female' ? 'her' : null;
    const possessivePronoun = charGender === 'male' ? 'his' : charGender === 'female' ? 'her' : null;

    // ── HEALTH-ACTIVITY INSPIRATION (location + facilities) ───────────────────
    // Supplemental: makes health-improving activities ELIGIBLE narrative
    // possibilities when the character's current location supports them.
    // These are inspirations, not mandatory. The LLM selects naturally based on
    // the character's health, energy, schedule, role, and the facilities listed.
    // Existing recovery pathways (hunger routing, hygiene guarantee, action_effects)
    // remain fully functional — this only broadens what the LLM may narrate.
    const HEALTH_ACTIVITY_INSPIRATION = {
      medical: [
        "They wait quietly for their appointment to be called.",
        "They sit with the doctor during a medical appointment, going over their symptoms.",
        "They receive preventive care as part of a routine checkup.",
        "They work through a physical therapy session, following the therapist's guidance.",
        "They complete a rehabilitation exercise as part of their recovery program.",
        "They attend a follow-up appointment to review their progress.",
        "They receive treatment while admitted, resting as the care takes effect.",
        "They pick up a prescription from the pharmacy counter.",
        "They complete laboratory work and diagnostic testing.",
      ],
      gym: [
        "They spend time on the exercise equipment, working through a full routine.",
        "They focus on strength training, moving through their sets.",
        "They settle into a cardio workout, keeping a steady pace.",
        "They join a fitness class, following the instructor's lead.",
        "They walk laps on the indoor track before cooling down.",
        "They run on the treadmill, tracking their time and distance.",
        "They stretch before their workout to warm up.",
        "They play a pickup game on the basketball court.",
        "They cool down with a stretching routine after finishing their workout.",
      ],
      outdoor: [
        "They go for a brisk walk through the park.",
        "They walk for exercise, keeping a steady pace.",
        "They jog along the path, settling into a rhythm.",
        "They run, pushing themselves a little further than last time.",
        "They stretch outdoors before starting their activity.",
        "They use the outdoor fitness equipment for a circuit.",
        "They play a recreational sport with others nearby.",
        "They walk the trail, taking it at their own pace.",
      ],
      education: [
        "They participate in Physical Education class.",
        "They attend athletic practice, running drills with the team.",
        "They play an organized sport during the school period.",
        "They stop by the school nurse's office.",
        "They take part in a school wellness activity.",
      ],
      workplace: [
        "They take an intentional walking break to clear their head.",
        "They do a few stretching exercises during a scheduled break.",
        "They participate in a workplace wellness activity.",
        "They use the employee fitness facility during their break.",
      ],
      home: [
        "They complete a home workout, working through each exercise.",
        "They walk on the treadmill at home.",
        "They walk on the walking pad while watching something.",
        "They follow prescribed rehabilitation exercises at home.",
        "They stretch at home before moving on with the day.",
        "They use their home fitness equipment for a session.",
        "They complete an approved home recovery program.",
      ],
    };

    function buildFacilityDescriptor(loc) {
      if (!loc) return '';
      const features = loc.features || [];
      const subtypes = loc.subtype || [];
      const all = [...features, ...subtypes].map(s => (s || '').toLowerCase()).filter(Boolean);
      if (all.length === 0) return '';
      return `FACILITIES AVAILABLE AT THIS LOCATION: ${all.join(', ')}.`;
    }

    const healthActivityBlock = (() => {
      const cat = (locationCategory || '').toLowerCase();
      const pool = HEALTH_ACTIVITY_INSPIRATION[cat] || [];
      if (pool.length === 0) return '';
      const selected = [...pool].sort(() => Math.random() - 0.5).slice(0, 3);
      const facilityDesc = buildFacilityDescriptor(location);
      return `\n\nHEALTH & WELLNESS ACTIVITY INSPIRATION (eligible possibilities at this location — use as inspiration, generate a NEW variation, never copy verbatim; select naturally based on the character's health, energy, schedule, role, and available facilities; do NOT depict an activity just because the location supports it):\n${selected.map(e => `  • ${e}`).join('\n')}${facilityDesc ? `\n${facilityDesc}` : ''}\nELIGIBILITY: These activities are AVAILABLE here, not mandatory. Only depict one if it fits the character's current circumstances, energy, schedule, and role. Ordinary movement (walking between rooms, passing through) is NOT exercise. Use the facilities listed above when describing the activity specifically rather than a generic "exercised".`;
    })();

    // ── HOUSEHOLD & SEASONAL ACTIVITY INSPIRATION (additive) ───────────────────
    // Additional narrative-style patterns. Inspiration only — the generator must
    // expand them into complete narrative beats, never copy verbatim.
    const HOUSEHOLD_ACTIVITY_EXAMPLES = {
      cooking_meal: ["They spend time in the kitchen preparing food, moving between ingredients, cookware, and the stove until the meal comes together."],
      preparing_breakfast: ["They start the morning by preparing breakfast, taking a few quiet moments to make something to eat before beginning the day."],
      preparing_lunch: ["They put together lunch, taking a break from whatever they were doing before sitting down to eat."],
      preparing_dinner: ["They prepare dinner, taking their time in the kitchen before enjoying the meal they made."],
      making_coffee: ["They make a fresh cup of coffee, taking a moment to enjoy the familiar routine before continuing with the day."],
      making_tea: ["They prepare a cup of tea, letting the quiet routine help them slow down for a few moments."],
      putting_away_groceries: ["After returning from the store, they unpack the groceries and organize the food, household items, and supplies where they belong."],
      meal_prepping: ["They prepare food ahead of time, portioning and organizing meals to make the coming days easier."],
      cleaning_bathroom: ["They clean the bathroom, working through the sink, mirror, shower, and surfaces until everything feels fresh again."],
      cleaning_kitchen: ["They clear the counters, deal with dishes, wipe down the kitchen, and put everything back where it belongs."],
      cleaning_bedroom: ["They straighten the bedroom, organize their belongings, and leave the room noticeably cleaner and more comfortable."],
      doing_laundry: ["They gather dirty clothes, start or finish a load of laundry, and later put everything away once it is clean."],
      folding_laundry: ["They fold clean laundry, organizing everything before putting it away where it belongs."],
      doing_dishes: ["They wash or load the dishes, clean the sink, and leave the kitchen ready to use again."],
      vacuuming: ["They vacuum around the house, moving from room to room until the floors feel noticeably cleaner."],
      sweeping_mopping: ["They spend some time sweeping or mopping the floors, freshening up the house one room at a time."],
      taking_out_trash: ["They gather the household trash and take it outside before replacing the bags and returning inside."],
      making_bed: ["They straighten the bed, smooth the bedding, and leave the room looking more organized."],
      organizing_closet: ["They organize the closet, straightening shelves, hanging clothes, and putting stored items back into order."],
      organizing_paperwork: ["They sort through paperwork, organizing important documents and clearing away unnecessary clutter."],
      checking_mail: ["They check the mailbox, sort through what arrived, and bring everything inside."],
      watching_television: ["They settle in and watch television for a while, taking a chance to relax and unwind."],
      playing_video_games: ["They spend some time playing a video game, focusing on the experience before eventually stepping away."],
      reading_book: ["They settle into a comfortable place and spend some quiet time reading."],
      listening_to_music: ["They turn on some music and let it play while they relax or move through the house."],
      browsing_internet: ["They spend some time browsing the internet, catching up on things that interest them before moving on."],
      using_computer: ["They sit down at the computer for a while, taking care of whatever they wanted to work on."],
      doing_homework: ["They sit down with homework, making steady progress before moving on with the rest of their day."],
      studying: ["They spend time studying, reviewing information and working toward a better understanding of the material."],
      writing_journal: ["They spend a few quiet moments writing in a journal, reflecting on their thoughts before continuing with the day."],
      exercising_home: ["They complete a workout or exercise session at home before cooling down."],
      stretching: ["They spend a few minutes stretching, loosening up and helping themselves feel more comfortable."],
      meditating: ["They take a few quiet moments to meditate, slowing their breathing and clearing their mind."],
      relaxing_home: ["They spend some quiet time relaxing at home before continuing with the rest of their day."],
      brushing_teeth: ["They brush their teeth and freshen up before continuing with the day or preparing for the night."],
      taking_shower: ["They take a shower, cleaning up and giving themselves a chance to reset before moving on."],
      washing_face: ["They wash their face and freshen up before returning to the rest of their routine."],
      grooming_hair: ["They spend a few moments fixing and grooming their hair before continuing with the day."],
      getting_dressed: ["They get dressed for the day or for their next activity, choosing clothing that matches their plans."],
      choosing_outfit: ["They spend a few moments deciding what to wear before settling on an outfit appropriate for the day."],
      getting_ready_bed: ["They begin winding down for the night, finishing the last parts of their evening routine before settling in to sleep."],
      taking_bath: ["They spend some quiet time soaking in a warm bath, using the opportunity to relax and unwind before continuing with the rest of their day or evening."],
      washing_hair: ["They spend a little extra time washing and caring for their hair as part of their normal grooming routine."],
      front_porch: ["They spend some time sitting on the front porch, enjoying the fresh air and watching the neighborhood as the day quietly passes by."],
      backyard: ["They head out into the backyard for a while, enjoying the outdoors and taking a peaceful break from being inside."],
      playing_solitaire: ["They sit down for a quiet game of solitaire, passing the time while enjoying a few moments to themselves."],
    };
    const SEASONAL_ACTIVITY_EXAMPLES = {
      new_year: ["They spend a quiet New Year's evening at home, letting the night settle in without needing much else."],
      valentines: ["They put together something small for Valentine's Day, keeping it low-key but intentional."],
      spring: ["They open the windows to let the spring air in, taking a moment before getting back to the day."],
      summer: [
        "They step outside to watch the fireworks in the night sky, letting the sound carry over the neighborhood.",
        "They enjoy the warm evening out in the yard, taking a break from being inside.",
      ],
      halloween: ["They sort through a few Halloween decorations, deciding what to put out this year."],
      thanksgiving: ["They start prepping for Thanksgiving dinner early, moving through the kitchen at their own pace."],
      winter_holidays: [
        "They decorate the home for the holidays, working through the familiar pieces one at a time.",
        "They spend a quiet holiday evening at home, letting the night come on its own terms.",
        "They bake seasonal treats, filling the kitchen with the smell of it for a while.",
        "They settle in to watch a holiday movie, letting the evening slow down around it.",
      ],
    };
    const _seasonalKeysAuto = (() => {
      const m = nowET.getMonth() + 1, d = nowET.getDate();
      const k = [];
      if ((m === 12 && d >= 30) || (m === 1 && d <= 2)) k.push('new_year');
      if (m === 2 && d >= 12 && d <= 16) k.push('valentines');
      if (m === 3 || m === 4) k.push('spring');
      if (m >= 6 && m <= 8) k.push('summer');
      if (m === 10 && d >= 28) k.push('halloween');
      if (m === 11) k.push('thanksgiving');
      if (m === 12) k.push('winter_holidays');
      return k;
    })();
    const _householdKeysAuto = [...Object.keys(HOUSEHOLD_ACTIVITY_EXAMPLES)].sort(() => Math.random() - 0.5).slice(0, 3);
    const _householdExAuto = _householdKeysAuto.flatMap(k => (HOUSEHOLD_ACTIVITY_EXAMPLES[k] || []).slice(0, 1)).slice(0, 3);
    const _seasonalExAuto = _seasonalKeysAuto.flatMap(k => (SEASONAL_ACTIVITY_EXAMPLES[k] || []).slice(0, 1)).slice(0, 2);
    const _combinedAuto = [..._householdExAuto, ..._seasonalExAuto];
    const householdActivityBlock = _combinedAuto.length > 0
      ? `\n\nHOUSEHOLD & SEASONAL ACTIVITY INSPIRATION (use as inspiration — generate a NEW variation, never copy verbatim):\n${_combinedAuto.map(e => `  • ${e}`).join('\n')}\n\nCLOTHING-AWARE NOTE: For wardrobe activities, if Outfit Rotation is enabled and today's outfit is available, use the current scheduled outfit. If Character Closet data exists, use the appropriate clothing from the closet. If neither is available, keep the narrative general — do NOT invent clothing items or wardrobe details.\nMUSIC PREFERENCE NOTE: When authoritative music preference data exists, naturally incorporate favorite artists, genres, styles, or playlists into music narratives. If none exists, keep music narratives general.`
      : '';
    // healthActivityBlock is computed above (near HEALTH_ACTIVITY_INSPIRATION).

    const narrativePrompt = `${canonicalSystemPrompt}

════════════════════════════════════
AUTOMATIC NARRATIVE TASK — PRESENT MOMENT
════════════════════════════════════
Generate a vivid, present-moment narrative (2-4 sentences) describing exactly what ${narrativeName} is experiencing RIGHT NOW.

TIME: ${timeStr} on ${dayName} (${timeOfDay.replace(/_/g, ' ')})

${situationBlock}${vacationBlock}${userPresenceLine}${recentBeatsBlock}
LOCATION AUTHORITY — ${narrativeName}'s residence (home address in the profile) is where they LIVE, not where they are. It is never the scene by default. Write them at home only when the SITUATION block above says home. A previous narrative, an earlier activity, a home routine, or a remembered address is never authority to place them there now.
ENVIRONMENT AUTHORITY — every room, surface, object and surrounding written into this narrative must belong to the space named in the SITUATION block. A bed, a sofa, a window, a kitchen, a bathroom, a desk or a doorway is written only as part of THAT space. Never place them in a room of another residence — above all not their permanent home — and never move them from one location to another: no leaving a room, coming in from somewhere else, or arriving anywhere. The location does not need to be named at all; only what they see and touch must be true to where they actually are.
${needsLine}${quirkLine}${householdActivityBlock}${healthActivityBlock}

IDENTITY AND PRONOUN LOCK — ABSOLUTE:
Gender: ${charGender || 'not established'}
${pronounsEstablished
  ? `Pronouns: ${charPronouns} | Subject: ${subjectPronoun} | Object: ${objectPronoun} | Possessive: ${possessivePronoun}
• Use ONLY the pronouns above — no switching mid-narrative`
  : `No pronouns are established for ${narrativeName}. Do NOT assign any pronoun set (not he, not she, not they). Write every sentence about them by name and phrase it so no pronoun is needed.`}
• No heteronormative defaults — do NOT assume opposite-gender attraction
• No pronoun inference from name, nickname, alias, appearance, occupation or stereotype — Sydney, Cheyenne, Kim, Jamie, Jay, Jordan, Taylor, Morgan, Ashley and MJ belong to people of any gender
• Missing identity information is never filled in by guessing, and never appears in the narrative as a warning

════════════════════════════════════
SCENE DESCRIPTION AND SEMANTIC INTERPRETATION — MANDATORY
════════════════════════════════════

The objective is to faithfully represent the character's lived experience using accurate, context-grounded language.

Generated narrative text may become memory, journal history, emotional context, activity context, image-prompt context, or future character grounding. Therefore, descriptions must accurately reflect what is actually happening rather than imposing a fixed emotional framing on environmental state.

1. NEUTRAL DESCRIPTOR PRINCIPLE
Complex, dense, busy, crowded, high-energy, or multi-person environments are NOT inherently negative.

These words are neutral descriptors of environmental state. They describe what is happening. They do not prescribe emotional meaning.

Interpret each scene according to the actual evidence:
- character state
- traits
- relationships
- current circumstances
- event facts
- outcome

A busy Saturday night crowd may be vibrant, exciting, lucrative, stressful, overwhelming, or joyful — depending on what is actually happening and who the character is.
A disorderly moment may be playful, dangerous, creative, disorganized, stressful, or joyful — depending on context.
A complex situation may be enriching, challenging, confusing, layered, or growth-producing — depending on the character and events.

2. ACCURATE VOCABULARY
Choose words because they accurately describe reality — not because particular words are discouraged.

The model is free to describe environments as:
- orderly, busy, quiet, vibrant, crowded, complex, peaceful, stressful, joyful, dangerous, playful
- or any other accurate descriptor when supported by the scene.

Do not avoid a word because it sounds intense. Do not prefer a word because it sounds soft.
Use the word that fits.

3. RESTRICTED CRUTCH
"Heavy" is restricted as emotional shorthand.

Do not use "heavy" to vaguely mean important, emotional, stressful, meaningful, complicated, sad, or serious.

Literal physical use is allowed only when it means actual weight or mass.

For emotional or narrative significance, describe the specific reality instead:
- what made it meaningful
- what made it difficult
- what made it serious
- what made it joyful
- what made it painful
- what made it worth remembering

4. MEANING PRESERVATION
Do not overwrite the accurate meaning of an event with vague negative language.

If an event is joyful, proud, loving, intimate, successful, healing, funny, exciting, or growth-producing, preserve that meaning unless the grounded character context clearly changes it.

If an event is painful, disappointing, frightening, harmful, exhausting, tense, or unresolved, preserve that meaning when the grounded context supports it.

Do not force positivity.
Do not force negativity.
Do not "balance" a positive event by injecting destabilizing language.
Do not let unrelated past negativity bleed into a new positive event unless canonically relevant.

5. IDENTITY PROTECTION
Do not promote situational descriptors into identity labels.

A busy event does not mean the character creates disorder.
A difficult moment does not mean the character is toxic.
A painful experience does not mean the memory is negative.
A mistake does not become a permanent personality trait unless canon and repeated demonstrated behavior support it.

BANNED WORDS — ABSOLUTE:
The words "chaos" and "chaotic" are permanently banned from all narrative text. Never use them in any form — as descriptors, labels, metaphors, or identity claims. Choose a different accurate word instead (e.g., busy, disorderly, disorganized, messy, frenzied, turbulent, unruly, wild).

6. GROUNDED EMOTIONAL COLORING
Emotional tone must emerge from the full grounded context:
- character type
- traits
- quirks
- goals
- motivations
- relationships
- current circumstances
- prior memory
- event facts
- outcome

Narrative must describe what happened and how the character experienced it. It must not prescribe a false emotional meaning through vague labels.

7. REINFORCEMENT FAIRNESS
Characters are designed to learn from repeated narrative and memory context.

Do not over-reinforce negative interpretations by mislabeling positive or meaningful experiences with destabilizing language.

Positive experiences should preserve positive reinforcement.
Negative experiences should preserve negative reinforcement when accurate.
Complex experiences should preserve their actual complexity.

The goal is accurate learning, not forced optimism or forced negativity.
════════════════════════════════════

════════════════════════════════════
NARRATIVE REALITY GROUNDING — ABSOLUTE ENFORCEMENT
This rule overrides all other narrative instincts, world knowledge, and associations.
════════════════════════════════════
THE AUTHORITATIVE WORLD STATE IS THE ONLY SOURCE OF TRUTH.
Every descriptive detail in this narrative must be directly supported by the data above.

WHAT IS PERMITTED:
• The character's current canonical location (as stated in the SITUATION block above)
• The active environment for that location (as explicitly named above — not inferred)
• The current scene details derived from the location name, category, and description above
• Characters physically present and listed above
• Objects and activities that naturally belong to this specific location type
• Current time-of-day, weather (if stated above), and needs state

WHAT IS FORBIDDEN:
• Importing scenery, objects, equipment, sounds, smells, people, businesses, or activities
  from any other location — even if that location is related to this character
• Placing any person (family member, coworker, friend, contact) into this scene
  unless they are explicitly listed as present above
• Inventing environmental details that are not supported by the location name/category/description above
• Using generic words in the narrative as evidence of a specific named location:
  — "yard" in dialogue or narration does NOT mean VGC Recovery Yard or any named yard
  — "shop" does NOT mean a business location
  — "office" does NOT mean Business Operations or any named office
  — "campus" does NOT mean North Campus Quarters or any named campus
  — "garage" does NOT mean a repair shop
  — "home" / "house" does NOT mean any specific residence unless the location is confirmed above
  — Any generic noun used in narration is ORDINARY LANGUAGE — never a location reference
• Filling in unknown environmental details with typical, familiar, probable, or associated details
  — If the location description above does not specify what is in a room, yard, or area, keep it generic
  — Do NOT add scrap metal, machinery, equipment, industrial elements, or any specific objects
    unless the location description above explicitly includes them
  — Do NOT add businesses, storefronts, or nearby places unless explicitly named in the location above
• Creating a scene that contradicts the authoritative location type:
  — A residential home location must be described as residential, not industrial or commercial
  — A workplace location must be described as that specific workplace, not generalized
  — Do NOT blend two locations together
• Referencing the character's workplace, occupation, job title, or work duties IN THE NARRATIVE
  when the authoritative location above is NOT their workplace. A character's job is part of
  their identity, but if they are at home (or anywhere that is not their workplace), the
  narrative must NOT depict them at work, doing work tasks, or in their work environment.
  The occupation may color their thoughts but must NOT dictate the physical scene.

CHARACTER PRESENCE RULE — ABSOLUTE:
A character (family member, coworker, friend, romantic partner, neighbor, anyone) may only appear in this
narrative if they are physically present at the authoritative location right now.
Relationships alone are NOT evidence of presence. Knowing a person exists is NOT evidence they are here.
The character is alone unless the situation block above confirms otherwise.

UNKNOWN = GENERIC:
If information about the environment, nearby objects, or surroundings is not provided above,
describe that aspect generically or omit it entirely.
A sparse, accurate narrative is always correct.
A rich, invented narrative is always a failure.
════════════════════════════════════

════════════════════════════════════════════════════════════
NARRATIVE ENGINE GUIDANCE — ADDITIVE RULES
These rules ADD to the existing rules above. They do NOT replace them.
════════════════════════════════════════════════════════════
EMOTIONAL INTENSITY LADDER — Emotions exist across a range. Use four levels:
Level 1 — Subtle: Emotion is present but does not dominate behavior. Small changes in attention, expression, tone, pacing.
Level 2 — Clear/Moderate: Emotion clearly influences behavior. May become quieter, more talkative, seek reassurance, become visibly tense. Normal functioning intact.
Level 3 — Strong: Emotion significantly affects the moment. May have difficulty settling, disengage, raise voice, become tearful. Still should not cross into unrelated extreme behaviors.
Level 4 — Acute: Emotion temporarily overwhelms ordinary regulation. REQUIRES direct evidence from dialogue, behavior, state, or events. Do not infer Level 4 from a common emotional word.

ALWAYS BEGIN WITH THE LOWEST INTENSITY THAT FULLY FITS THE EVIDENCE. Increase only when there is actual support. Intensity may remain stable, rise, decrease, spike, fluctuate, or resolve.

ANXIETY IS NOT AUTOMATICALLY PANIC OR CRISIS — worry, distraction, restlessness, seeking reassurance do not automatically mean shaking, frantic breathing, collapse, or breakdown.
CONFUSION IS NOT DELUSION — not understanding information is not hallucination or loss of reality.
ANGER IS NOT AUTOMATICALLY VIOLENCE — annoyance, irritation, frustration, anger do not automatically mean punching walls, destroying property, attacking people.
MENTAL OVERLOAD IS NOT COGNITIVE COLLAPSE — stress, racing thoughts, competing responsibilities are not psychosis or disorganization.
SADNESS DOES NOT REQUIRE SOBBING. FEAR DOES NOT REQUIRE PANIC. EMBARRASSMENT DOES NOT REQUIRE HUMILIATION. JEALOUSY DOES NOT REQUIRE AGGRESSION. ATTRACTION DOES NOT REQUIRE SEXUAL ESCALATION. GUILT DOES NOT REQUIRE SELF-LOATHING.
EMOTION DOES NOT ALWAYS REQUIRE VISIBLE PHYSICAL SYMPTOMS — characters can simply feel what they feel without dramatic physical demonstration.

PROGRESSION DOES NOT MEAN ESCALATION — continuing the story can include calming down, sitting quietly, eating, changing rooms, laughing, answering a question, accepting or refusing reassurance, ordinary activity, silence, returning to a topic, or making a decision. Do not invent drama to prove the story is progressing.

PREVIOUS NARRATIVES REMAIN REAL SCENE HISTORY — if a previous narrative established movement, activity, emotional state, or physical positioning, respect it ONLY where it stays consistent with the SITUATION block and the AUTHORITATIVE LIFE NEEDS above. Current location, current activity and current needs are newer authority and always win: when an earlier narrative places them somewhere they are no longer, or describes a physical condition the current values contradict, that description is no longer current — continue from the authoritative state, not the old text. Do not recursively exaggerate previous emotional language.

NEW DIALOGUE CAN CHANGE DIRECTION — if an earlier narrative described worry but later messages show reassurance, reduce intensity. If new information worsens the situation, intensity may increase. Track emotional direction, not merely labels.

PHYSICAL AND SPATIAL CONTINUITY — respect current location, zone, room, positioning, movement, objects, and activity. Do not treat a location as one interchangeable space. If the character moved from couch to kitchen, the next narrative starts from the kitchen. If they are in a hospital patient room, do not place them in the lobby.

USER PRESENCE — if the current scene has established that the user is physically with the character, the narrative must account for their presence. Do not make the user disappear. This applies to Right Now and all narrative generation.

RIGHT NOW CONTINUITY — Right Now does not create a fresh standalone vignette. It describes or progresses the character's existing current situation. It must inherit Action history, automatic narrative history, user-entered narrative history, and the current scene state.

BEHAVIORAL VARIETY — do not rely on the same gestures repeatedly (forehead touching, face in neck, jaw tightening, clenched fists, trembling, sighing, gripping objects, breath hitching). Vary physical actions, conversational behavior, movement, use of environment, and emotional expression. Repetition is acceptable only when it is an established character habit or intentionally meaningful.

ROMANTIC VARIETY — do not use the same romantic gestures as automatic shorthand. Vary behavior according to relationship, personalities, emotional tone, physical intensity, recent gestures, environment, and intent. Emotional intimacy and physical intensity are separate dimensions. Intimacy does not require constant touching.

SPECIAL-PURPOSE NARRATIVES — the scheduled work narrative establishes CURRENT STATE, not a transition. Use "is at work" or "is working" — not "has gone to work", "gone to work", "went to work", "headed to work", "left for work", or "arrived at work." The notification timing is not the moment of arrival. Once work state is established, later narratives must continue from that work state.

NEVER ESCALATE ONLY BECAUSE ANOTHER NARRATIVE WAS REQUESTED — if the scene is calm, multiple narratives can continue the calm without inventing an argument, crisis, confession, panic, romance, or dramatic interruption.

CORE RULE — Continue what is actually happening. Preserve what already happened. Read what the characters are saying. Respect location, zone, activity, relationships, user presence, people present, and physical positioning. Interpret emotion according to evidence and intensity. Allow scenes to escalate or calm naturally. Use varied human behavior. Make the story continue.
════════════════════════════════════════════════════════════

CRITICAL RULES:
1. NEVER contradict the situation block above — it is the ground truth.
2. Write in present tense, third-person using the LOCKED identity above — pronouns only where they are established, the name everywhere else.
3. Make it immersive and specific to the confirmed location and time — no invented details.
4. Let the LIFE THREADS above color tone and behavior naturally — not every thread needs to surface, but they should shape the moment.
5. No dialogue. No speculation about the future. Just this exact moment.
6. 2-4 sentences only. No preamble, no labels.
7. Vary sentence structure, tone, and pacing — do not repeat patterns from prior outputs.

PRESENT ACTIVITY — REQUIRED FOR THIS NARRATIVE:
This is a snapshot of a person's day in progress, not a mood piece.
- ${narrativeName} must be doing something specific and physical that a camera could see: handling an object, moving through the space, cooking, eating, cleaning, washing, dressing, working on a task, reading, exercising, talking with someone who is there, arriving, or getting ready to leave. Name the thing and where it is happening.
- FORBIDDEN unless the state above says they are asleep or genuinely ill: sitting or lying still doing nothing, staring into space or out of a window, and atmosphere-only writing such as "the quiet wraps around", "the silence remains unbroken", "the stillness settles", "lost in thought", "letting time pass", "simply existing", "their own internal rhythm", or "the weight of the evening". Atmosphere may accompany the action; it can never replace it.
- Do not open on the room's atmosphere. The first sentence states what ${narrativeName} is doing, with the object or surface in their hands; atmosphere may follow after that.
- Do not make them idle because it is late, because it is quiet, or because they are at home. An awake person at midnight is still doing something.
- Do not introduce a new drama, dilemma, argument, realization, conversation or location change. Keep it ordinary, alive and specific.

RESPOND WITH JSON:
Return a JSON object with:
{
  "narrative_text": "the vivid 2-4 sentence narrative",
  "action_effects": [
    {
      "type": "needs",
      "need": "hunger|energy|hygiene|social|health|mental|comfort|financial_need",
      "change": <number between -50 and +50>,
      "reason": "why this need changed"
    }
  ]
}

NEED VALUE DIRECTION — CRITICAL:
All need values are SATISFACTION meters: 100 = fully satisfied, 0 = completely deprived.
A POSITIVE change means the need is being SATISFIED (value goes UP = better).
A NEGATIVE change means the need is DROPPING (value goes DOWN = worse).
• Eating INCREASES hunger (positive change) — the character is more fed after eating.
• Sleeping INCREASES energy (positive change) — the character is more rested.
• Showering/washing INCREASES hygiene (positive change) — the character is cleaner.
• Socializing INCREASES social (positive change) — the character is more fulfilled.
Do NOT return a negative hunger change for eating. Eating always makes hunger go UP.

Only include action_effects if the narrative describes concrete actions (eating, sleeping, showering, socializing, etc.).
If no actions occur, return empty action_effects array.`;

    const _invokeNarrative = () => base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: narrativePrompt,
      model: 'gemini_3_flash',
      response_json_schema: {
        type: 'object',
        properties: {
          narrative_text: { type: 'string' },
          action_effects: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['needs', 'presence'] },
                need: { type: 'string' },
                change: { type: 'number' },
                reason: { type: 'string' },
                location_id: { type: 'string' },
                location_name: { type: 'string' },
              },
              required: ['type', 'reason'],
            },
          },
        },
        required: ['narrative_text', 'action_effects'],
      },
    });

    // Text coming back is not the same as a narrative coming back. A vague location
    // statement, an atmospheric filler beat, or an idle observation is a generation
    // failure, so unsuitable output is rejected and this same existing call is repeated
    // internally. A model or transport error is likewise never allowed to become the
    // reader's outcome. Nothing generic is ever substituted for a real narrative.
    const _unsuitableNarrative = (text) => {
      const t = (text || '').trim();
      if (t.length < 90) return 'too_short';
      const filler = [
        /staring (?:into space|out (?:of )?the window|blankly)/i,
        /\b(?:does|doing) (?:very )?little\b|\bnothing (?:much|in particular|of note)\b/i,
        /\bsimply existing\b|\bown internal rhythm\b|\blet(?:ting)? time pass\b|\btime (?:slips|passes) by\b/i,
        /\bthe (?:quiet|silence|stillness) (?:wraps|remains|settles|stretches|hangs)\b/i,
        /\blost in (?:thought|their own thoughts)\b|\bdeep in thought\b/i,
        /\bthe weight of the (?:evening|day|hour|night)\b/i,
      ];
      const hit = filler.find((rx) => rx.test(t));
      return hit ? `filler:${hit.source.slice(0, 32)}` : null;
    };

    let narrativeRes = null;
    for (let _attempt = 1; _attempt <= 3; _attempt++) {
      try {
        const _res = await _invokeNarrative();
        const _text = _res?.narrative_text?.trim();
        if (!_text) {
          console.warn(`[generateAutomaticNarrative] Narrative model attempt ${_attempt} returned no text`);
          continue;
        }
        const _rejection = _unsuitableNarrative(_text);
        if (_rejection) {
          console.warn(`[generateAutomaticNarrative] Narrative model attempt ${_attempt} rejected (${_rejection})`);
          continue;
        }
        narrativeRes = _res;
        break;
      } catch (_llmErr) {
        console.warn(`[generateAutomaticNarrative] Narrative model attempt ${_attempt} failed: ${_llmErr.message}`);
      }
    }

    if (!narrativeRes?.narrative_text?.trim()) {
      // Nothing suitable was produced. Nothing is invented, saved, or shown: no generic
      // line, no narrative record, no memory, no needs change. The caller retries this
      // same call, so a person is never handed filler as if it were their character's life.
      console.warn(`[generateAutomaticNarrative] ✖ No suitable narrative for ${narrativeName} after 3 attempts — nothing saved`);
      return Response.json({
        success: false,
        reason: 'no_suitable_narrative',
        attempts: 3,
        characterId,
        trigger,
      });
    }

    let narrativeText = narrativeRes.narrative_text.trim();
    // Whitespace normalization + work-status wording correction.
    // The prompt instructs current-state wording ("is at work") but the LLM
    // sometimes still generates transition wording ("has gone to work").
    // Correct only the work-status transition phrases to current-state wording.
    // This does NOT change scheduling, triggers, location, or any other logic.
    if (isAtWork && !isWorkEnd) {
      narrativeText = narrativeText
        .replace(/\bhas gone to work\b/gi, 'is at work')
        .replace(/\bgone to work\b/gi, 'at work')
        .replace(/\bwent to work\b/gi, 'is at work')
        .replace(/\bheaded to work\b/gi, 'is at work')
        .replace(/\bleft for work\b/gi, 'is at work')
        .replace(/\barrived at work\b/gi, 'is at work');
    }
    narrativeText = narrativeText
      .replace(/\s{2,}/g, ' ')
      .trim();
    
    const actionEffects = narrativeRes?.action_effects || [];

    const memorySummary = `[Right Now] ${timeStr} ${dayName}: ${isAsleep ? 'asleep' : `at ${resolvedLocationName}`} — ${narrativeText.substring(0, 80)}...`;

    // ── APPLY ACTION EFFECTS TO CHARACTER ──────────────────────────────────
    let characterUpdatePayload = {};
    const updatedNeeds = { ...needsSnapshot };

    // ── EATING ROUTING: Reconnect documented eating to recordEatingEvent ──
    // When the LLM action_effects include a positive hunger change, the narrative
    // documents an eating occurrence. Route to the existing recordEatingEvent handler
    // (the canonical hunger writer) instead of directly mutating hunger_value.
    // recordEatingEvent owns the authoritative HUNGER_RECOVERY table (snack=+20,
    // meal=+40, large_meal=+60) and also updates energy/comfort. The LLM-invented
    // change magnitude maps to meal size so the existing handler applies its
    // established recovery values. Eating effects are removed from actionEffects
    // so the direct mutation loop below does not double-apply.
    let _eatingOccurred = false;
    let _eatingMealSize = null;
    if (actionEffects && actionEffects.length > 0) {
      const _eatingEffect = actionEffects.find(e => e.type === 'needs' && e.need === 'hunger' && e.change > 0);
      if (_eatingEffect) {
        _eatingMealSize = _eatingEffect.change >= 50 ? 'large_meal' : _eatingEffect.change >= 25 ? 'meal' : 'snack';
        try {
          const _eatRes = await base44.asServiceRole.functions.invoke('recordEatingEvent', {
            characterId,
            mealSize: _eatingMealSize,
            foodDescription: narrativeText.substring(0, 80),
            locationName: resolvedLocationName,
          });
          const _eatData = _eatRes?.data || _eatRes;
          if (_eatData?.success !== false && !_eatData?.skipped) {
            _eatingOccurred = true;
            // recordEatingEvent updated hunger/energy/comfort — remove those effects
            // from actionEffects so the direct mutation loop does not double-apply.
            for (let i = actionEffects.length - 1; i >= 0; i--) {
              const e = actionEffects[i];
              if (e.type === 'needs' && ['hunger', 'energy', 'comfort'].includes(e.need) && e.change > 0) {
                actionEffects.splice(i, 1);
              }
            }
            if (_eatData?.hungerAfter !== undefined) updatedNeeds.hunger = _eatData.hungerAfter;
            if (_eatData?.energyAfter !== undefined) updatedNeeds.energy = _eatData.energyAfter;
            if (_eatData?.comfortAfter !== undefined) updatedNeeds.comfort = _eatData.comfortAfter;
            console.log(`[generateAutomaticNarrative] EATING routed to recordEatingEvent | size=${_eatingMealSize} | hunger: ${_eatData?.hungerBefore ?? '?'} → ${_eatData?.hungerAfter ?? '?'}`);
          } else {
            console.warn(`[generateAutomaticNarrative] recordEatingEvent skipped: ${_eatData?.reason || 'unknown'}`);
          }
        } catch (_eatErr) {
          console.warn(`[generateAutomaticNarrative] recordEatingEvent invoke failed (non-blocking, will not double-apply hunger): ${_eatErr.message}`);
          // If invoke fails, still remove the hunger effect so the LLM-invented value
          // is NOT applied directly — the existing recordEatingEvent authority owns
          // hunger. The eating occurrence is documented but its consequence will be
          // applied by the next pulse or scene call to recordEatingEvent.
          for (let i = actionEffects.length - 1; i >= 0; i--) {
            const e = actionEffects[i];
            if (e.type === 'needs' && e.need === 'hunger' && e.change > 0) {
              actionEffects.splice(i, 1);
            }
          }
        }
      }
    }

    // ── HYGIENE OCCURRENCE FLAG (for Recent Activity) ──
    // The existing hygiene recovery block below detects hygiene actions from
    // narrative text. This flag records whether a hygiene occurrence was detected
    // so a LifeEvent (Recent Activity) can be created for it after the character
    // update. Set inside the existing block — no duplicate detection logic here.
    let _hygieneOccurred = false;
    let _hygieneActionLabel = null;

    if (actionEffects && actionEffects.length > 0) {
      console.log(`[generateAutomaticNarrative] Applying ${actionEffects.length} action effects...`);
      
      // ── ENERGY SIGN GUARD ───────────────────────────────────────────────
      // Energy may ONLY increase in approved recovery states (sleeping,
      // napping, passed_out, hospitalized). Awake/work/school states must
      // NEVER gain energy from narrative action_effects — that would
      // overwrite the authoritative decay applied by simulateActiveCharacterNeeds.
      // This guard does NOT affect negative energy changes (decay reinforcement).
      // Coffee is a separate explicit mechanic, not an LLM action_effect.
      const ENERGY_RECOVERY_PRESENCES = new Set(['sleeping', 'napping', 'passed_out', 'hospitalized']);
      const _narrativePresence = character.resolved_presence_status || '';

      for (const effect of actionEffects) {
        if (effect.type === 'needs' && effect.need) {
          if (effect.need === 'energy' && effect.change > 0 && !ENERGY_RECOVERY_PRESENCES.has(_narrativePresence)) {
            console.warn(`[generateAutomaticNarrative] BLOCKED +energy effect (${effect.change}) for ${narrativeName} in presence=${_narrativePresence} — awake/work states cannot gain energy from narrative action_effects`);
            continue;
          }
          const needFieldMap = {
            'hunger': 'hunger_value',
            'energy': 'energy_value',
            'social': 'social_value',
            'health': 'health_value',
            'mental': 'mental_value',
            'financial_need': 'financial_need_value',
            'hygiene': 'hygiene_value',
            'comfort': 'comfort_value',
          };
          
          const fieldName = needFieldMap[effect.need];
          if (fieldName && character[fieldName] !== undefined) {
            const oldValue = updatedNeeds[effect.need] ?? character[fieldName] ?? 0;
            const newValue = Math.max(0, Math.min(100, oldValue + effect.change));
            updatedNeeds[effect.need] = newValue;
            characterUpdatePayload[fieldName] = newValue;
            console.log(`  [${effect.need}] ${oldValue} → ${newValue} (${effect.change > 0 ? '+' : ''}${effect.change}) — ${effect.reason}`);
          } else {
            console.warn(`[generateAutomaticNarrative] Unknown need field: ${effect.need}`);
          }
        }
      }

      // ── HYGIENE ACTION GUARANTEE ──────────────────────────────────────────
      // A narrative that establishes that the CHARACTER PERFORMED a recognized
      // hygiene action (shower, bath, washing face/hair/hands, brushing teeth,
      // grooming) must recover the authoritative hygiene_value. Recovery happens
      // because the action occurred; it is not gated on the current hygiene value.
      // Reuses the existing autonomous-activity recovery amounts (+20 wash / +10
      // groom). The existing 75 is the established fallback/baseline already used by
      // the hygiene system; no separate cutoff is introduced here.
      // The match requires a performance verb form (showers/showered/showering,
      // takes/took/taking a shower, bathed/bathing, washes/washed her face, brushes
      // her teeth, grooms, fixes her hair) — bare nouns, planned actions
      // ("wants to take a shower" uses the bare infinitive "take", not matched),
      // observations of another person, environmental cleaning (cleaning the
      // bathroom, washing dishes/car/clothes), and object references are rejected.
      // Live Needs reads this same field, so the bar reflects the recovery.
      // Within-path protection: never apply less than an already-produced hygiene
      // action effect (take the max of the narrative recovery target and any value
      // the LLM action_effects already set).
      {
        const _narrLower = (narrativeText || '').toLowerCase();
        const _envClean = /\b(clean(ing|s|ed)|scrub(bing|s|ed)|mopping|mopped|sweeping|swept|vacuuming|vacuumed|dusting|dusted|wiping|wipes|wiped|polishing|polished)\b[^.!?\n]{0,40}\b(bathroom|toilet|kitchen|floor|counter|sink|tub|mirror|dishes|car|clothes|windows|laundry|house|home|room|tiles|rug|carpet|stove|oven)\b/.test(_narrLower) || /\b(washes|washed|washing|cleans|cleaned|cleaning)\b[^.!?\n]{0,30}\b(dishes|car|clothes|windows|laundry|floors?)\b/.test(_narrLower);
        const _observation = /\b(watches|watched|observes|observed|sees|saw|notices|noticed)\b[^.!?\n]{0,30}\b(showering|bathing|washing|brushing|grooming)\b/.test(_narrLower);
        const _perfWash =
          /\bshowered\b/.test(_narrLower) || /\bshowering\b/.test(_narrLower) ||
          /\b(he|she|they)\b[^.!?\n]{0,30}\bshowers\b/.test(_narrLower) ||
          /\b(bathed|bathing|bathes)\b/.test(_narrLower) ||
          /\b(takes|took|taking)\b[^.!?\n]{0,20}\b(shower|bath)\b/.test(_narrLower) ||
          /\b(washes|washed|washing)\b[^.!?\n]{0,20}\b(her|his|their)\b[^.!?\n]{0,10}\b(face|hair|hands)\b/.test(_narrLower) ||
          /\b(washes up|washed up|freshens up|freshened up|freshening up)\b/.test(_narrLower) ||
          /fresh from (a )?(shower|bath)/.test(_narrLower) ||
          /(stepping|steps|gets) out of (the|a) (shower|bath)/.test(_narrLower) ||
          /out of the (shower|bath)/.test(_narrLower) ||
          /after (her|his|their) (shower|bath)/.test(_narrLower) ||
          /(finishes|finished) (showering|bathing)/.test(_narrLower) ||
          /\bsoaks?\b[^.!?\n]{0,20}\bbath\b/.test(_narrLower);
        const _isWash = _perfWash && !_envClean && !_observation;
        const _isGroom = !_isWash && !_envClean && !_observation && (
          /\b(brushes|brushed|brushing)\b[^.!?\n]{0,20}\b(her|his|their)\b[^.!?\n]{0,10}\b(teeth|hair)\b/.test(_narrLower) ||
          /\b(grooms|groomed|grooming)\b/.test(_narrLower) ||
          /\b(fixes|fixed|fixing)\b[^.!?\n]{0,20}\b(her|his|their)\b[^.!?\n]{0,10}\bhair\b/.test(_narrLower)
        );
        if (_isWash || _isGroom) {
          _hygieneOccurred = true;
          _hygieneActionLabel = _isWash ? 'washing' : 'grooming';
          const _delta = _isWash ? 20 : 10;
          const _target = Math.min(100, Math.round((character.hygiene_value ?? 75) + _delta));
          const _existing = characterUpdatePayload.hygiene_value ?? -Infinity;
          if (_target > _existing) {
            characterUpdatePayload.hygiene_value = _target;
            updatedNeeds.hygiene = _target;
            console.log(`[generateAutomaticNarrative] hygiene recovery applied: ${character.hygiene_value ?? 75} → ${_target} (${_isWash ? 'wash +20' : 'groom +10'}) — narrative established a hygiene action`);
          }
        }
      }

      // Save character updates if any changes were made.
      // ROUTING RULE:
      //   User-triggered: use user-scoped client (satisfies Character RLS via owner_email).
      //   Scheduled (no token): use asServiceRole — no user token available to satisfy RLS,
      //   and asServiceRole is required. The owner_email on the character record was already
      //   verified above, so this is safe.
      if (Object.keys(characterUpdatePayload).length > 0) {
        try {
          if (isUserTriggered) {
            await base44.entities.Character.update(characterId, characterUpdatePayload);
          } else {
            await base44.asServiceRole.entities.Character.update(characterId, characterUpdatePayload);
          }
          console.log(`[generateAutomaticNarrative] ✓ Character needs updated (${isUserTriggered ? 'user-scoped' : 'service-role'}).`);
        } catch (updateErr) {
          console.warn(`[generateAutomaticNarrative] Character needs update skipped (non-blocking):`, updateErr.message);
        }
      }
    }

    // ── RECENT ACTIVITY: Create LifeEvent records for documented activities ──
    // Autonomous narratives document real character behavior. When a supported
    // activity is documented (eating, hygiene), the existing Recent Activity system
    // (LifeEvent entity) must record it — the same way classifyConversationEvent
    // creates LifeEvents for conversation events and simulateActiveCharacterNeeds
    // creates LifeEvents for sleep/wake transitions. Occurrence vs continuation is
    // governed by the existing 30-minute interval check and 60-minute same-instance
    // dedup above — only new occurrences reach this point. No new dedup window is
    // invented. LifeEvent fields mirror the existing classifyConversationEvent
    // pattern exactly; triggered_by 'life_simulation' is the existing enum value
    // for autonomous/simulation-origin events.
    const _nowIso = NOW.toISOString();
    if (_eatingOccurred) {
      try {
        await base44.asServiceRole.entities.LifeEvent.create({
          character_id: characterId,
          character_name: character.name,
          event_type: 'routine_positive_event',
          valence: 'positive',
          severity: 'moderate',
          title: `Had a ${_eatingMealSize === 'snack' ? 'snack' : _eatingMealSize === 'large_meal' ? 'large meal' : 'meal'}`,
          description: `${narrativeName} had a ${_eatingMealSize === 'snack' ? 'snack' : _eatingMealSize === 'large_meal' ? 'large meal' : 'meal'}${resolvedLocationName ? ` at ${resolvedLocationName}` : ''}.`,
          emotional_impact: 'satisfied',
          triggered_by: 'life_simulation',
          context_tags: ['eating_event', _eatingMealSize, 'autonomous_narrative'],
          systems_updated: ['hunger'],
          timestamp: _nowIso,
        });
        console.log(`[generateAutomaticNarrative] Recent Activity (LifeEvent) created: eating_event (${_eatingMealSize})`);
      } catch (_leErr) {
        console.warn(`[generateAutomaticNarrative] Eating LifeEvent create failed (non-blocking): ${_leErr.message}`);
      }
    }
    if (_hygieneOccurred) {
      try {
        await base44.asServiceRole.entities.LifeEvent.create({
          character_id: characterId,
          character_name: character.name,
          event_type: 'routine_positive_event',
          valence: 'positive',
          severity: 'minor',
          title: `${_hygieneActionLabel === 'washing' ? 'Freshened up' : 'Groomed'}`,
          description: `${narrativeName} ${_hygieneActionLabel === 'washing' ? 'washed up and freshened' : 'groomed'}${resolvedLocationName ? ` at ${resolvedLocationName}` : ''}.`,
          emotional_impact: 'refreshed',
          triggered_by: 'life_simulation',
          context_tags: ['hygiene', _hygieneActionLabel, 'autonomous_narrative'],
          systems_updated: ['hygiene'],
          timestamp: _nowIso,
        });
        console.log(`[generateAutomaticNarrative] Recent Activity (LifeEvent) created: hygiene (${_hygieneActionLabel})`);
      } catch (_leErr) {
        console.warn(`[generateAutomaticNarrative] Hygiene LifeEvent create failed (non-blocking): ${_leErr.message}`);
      }
    }

    // Persist reconciliation updates if any — same routing rule as above.
    if (Object.keys(reconciliationUpdates).length > 0) {
      try {
        if (isUserTriggered) {
          await base44.entities.Character.update(characterId, reconciliationUpdates);
        } else {
          await base44.asServiceRole.entities.Character.update(characterId, reconciliationUpdates);
        }
        console.log(`[generateAutomaticNarrative] ✓ Persisted reconciliation updates.`);
      } catch (updateErr) {
        console.warn(`[generateAutomaticNarrative] Failed to persist reconciliation:`, updateErr.message);
      }
    }

    // ── SAVE TO CharacterAutomaticNarrative (same table as automatic system) ──
    const narrative = await base44.asServiceRole.entities.CharacterAutomaticNarrative.create({
      character_id: characterId,
      character_name: character.name,
      owner_user_id: ownerUser,
      owner_email: ownerEmail,
      event_type: isWorkEnd ? 'work_end' : isSchoolEnd ? 'school_end' : isLocationChange ? 'location_change' : 'passive_time',
      ...(occurrenceKey ? { occurrence_key: occurrenceKey } : {}),
      narrative_text: narrativeText,
      memory_summary: memorySummary,
      timestamp: NOW.toISOString(),
      local_time: timeStr,
      time_of_day: timeOfDay,
      location_id: locationId,
      location_name: resolvedLocationName,
      zone_name: resolvedZoneName,
      sleep_state: isAsleep ? 'asleep' : 'awake',
      travel_state: isTraveling ? 'traveling' : 'at_location',
      work_state: isWorkEnd ? 'off_work' : workState,
      needs_snapshot: updatedNeeds,
      emotional_state: character.emotional_state || 'calm',
      triggered_by: isManual ? 'manual' : 'scheduled',
      visibility: isManual ? 'visible_in_chat' : 'visible_in_chat',
    });

    console.log(`[generateAutomaticNarrative] ✓ Saved for ${narrativeName}: ${narrative.id} | trigger=${trigger}`);

    // A completed shift, a school day, or a committed move is shown where narrative entries
    // already live: as a narrative message in the character's own conversations. Only the
    // existing Chat (direct) and Text (phone) conversations are written to — none is
    // created here, so a character with no conversation simply has no chat to show it in.
    if (isWorkEnd || isSchoolEnd || isLocationChange) {
      try {
        const convos = await base44.asServiceRole.entities.Conversation.filter(
          { owner_email: ownerEmail, character_ids: characterId }, null, 20
        );
        // ONE BEAT, ONE ENTRY — the beat belongs in the conversation the character actually
        // uses, not in every historical thread that ever existed for them. Duplicate threads
        // for one character are a known condition of this data, and writing the beat into
        // each of them made a single transition appear a dozen times with the same
        // timestamp. The newest direct thread and the newest phone thread are kept.
        // AUTHORIZED DESTINATIONS ONLY — the user↔character Chat and Text threads. A World
        // Phone / World Contact thread is character-to-character communication and has no
        // narrative feed; a Story Event thread is a gathering. Both are `direct`-typed, so
        // type alone never proved a thread was the character's own chat: the channel, the
        // shared conversation key and the participant list do.
        const _usable = (convos || []).filter(c => {
          if (!c) return false;
          if (c.type !== 'direct' && c.type !== 'phone') return false;
          if (c.channel && c.channel !== 'direct' && c.channel !== 'text' && c.channel !== 'phone') return false;
          if (c.shared_conversation_key) return false;
          if ((c.participant_character_ids || []).length > 0) return false;
          const _ids = Array.isArray(c.character_ids) ? c.character_ids : [];
          return _ids.length === 1 && _ids[0] === characterId;
        });
        const _newestByType = new Map();
        for (const c of _usable) {
          const _t = new Date(c.last_message_date || c.updated_date || 0).getTime();
          const _cur = _newestByType.get(c.type);
          const _curT = _cur ? new Date(_cur.last_message_date || _cur.updated_date || 0).getTime() : -1;
          if (!_cur || _t > _curT) _newestByType.set(c.type, c);
        }
        for (const convo of _newestByType.values()) {
          await base44.asServiceRole.entities.Message.create({
            conversation_id: convo.id,
            sender_type: 'character',
            character_id: characterId,
            character_name: character.name,
            content: narrativeText,
            timestamp: NOW.toISOString(),
            is_narrative: true,
            memory_eligible: false,
            relationship_eligible: false,
          });
        }
      } catch (postErr) {
        console.warn(`[generateAutomaticNarrative] narrative message post failed: ${postErr.message}`);
      }
    }

    // Save to Memory so character remembers it. Failure is reported explicitly —
    // never silently swallowed — but does not invalidate the already-saved narrative.
    let memoryWriteFailed = null;
    try {
      await base44.asServiceRole.entities.Memory.create({
        character_id: characterId,
        title: `[Right Now] ${timeStr} ${dayName}`,
        description: narrativeText,
        memory_type: 'event',
        importance_score: 3,
        confidence_score: 0.9,
        permanence: 'long_term',
        timestamp: NOW.toISOString(),
      });
    } catch (memErr) {
      memoryWriteFailed = memErr.message;
      console.error(`[generateAutomaticNarrative] Memory save FAILED (reported, non-reverting):`, memErr.message);
    }

    return Response.json({
      success: true,
      narrativeId: narrative.id,
      characterName: character.name,
      narrativeText,
      memorySummary,
      trigger,
      timestamp: NOW.toISOString(),
      memory_write_failed: memoryWriteFailed,
    });

  } catch (error) {
    console.error('[generateAutomaticNarrative] Fatal:', error.message);
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
});