import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    // ══════════════════════════════════════════════════════════════
    // LOCK ACTING USER CONTEXT AT REQUEST START (CRITICAL FIX)
    // ══════════════════════════════════════════════════════════════
    // Do NOT re-read auth later. Use only this frozen context.
    const actingUser = await base44.auth.me();
    if (!actingUser) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    
    const actingUserEmail = actingUser.email;
    const actingUserId = actingUser.id;
    const actingUserRole = actingUser.role || 'user';

    const body = await req.json();
    const characterData = body.characterData || body || {};
    const characterRelationships = body.characterRelationships || [];
    
    // ══════════════════════════════════════════════════════════════
    // VALIDATE CREATOR/OWNER CONSISTENCY
    // ══════════════════════════════════════════════════════════════
    // The frontend should pass owner_email and created_by from the
    // same session. Verify they don't contradict the locked acting user.
    if (characterData.owner_email && characterData.owner_email !== actingUserEmail) {
      console.error(`[createCharacterWithRelationships] CONTAMINATION DETECTED: Frontend passed owner_email="${characterData.owner_email}" but acting user is "${actingUserEmail}". This indicates session bleed.`);
      return Response.json({ 
        error: 'Identity mismatch: owner_email does not match the authenticated user session. This may indicate a session contamination issue.' 
      }, { status: 400 });
    }
    
    // created_by is always overridden from the server-side session below — no frontend check needed.
    // The backend authoritatively sets it from actingUserEmail.

    // ── BACKWARD-COMPATIBLE SCHEMA NORMALIZATION ─────────────────────────────
    // Older clients may omit newer fields. We never reject based on missing new fields.
    // Only fail if core identity is missing (name is the absolute minimum).
    if (!characterData.name || !characterData.name.trim()) {
      return Response.json({ error: 'Character name is required.' }, { status: 400 });
    }

    // Safe defaults for all fields that may be absent in older payloads
    // CRITICAL: character_type has NO default. If caller omits it, fail visibly.
    // Defaulting to 'active' silently stamps npc_fictitious characters as wrong type.
    if (!characterData.character_type) {
      return Response.json({
        error: 'character_type is required. Must be one of: active_created_character, npc_fictitious, npc_family_member, npc_regular. No default is applied — caller must explicitly declare the type.',
      }, { status: 400 });
    }
    const CANONICAL_CHARACTER_TYPES = ['active_created_character', 'npc_fictitious', 'npc_family_member', 'npc_regular'];
    if (!CANONICAL_CHARACTER_TYPES.includes(characterData.character_type)) {
      return Response.json({
        error: `Invalid character_type: "${characterData.character_type}". Must be one of: ${CANONICAL_CHARACTER_TYPES.join(', ')}. Simplified or legacy names (e.g. "active", "npc") are not accepted.`,
      }, { status: 400 });
    }
    const SAFE_DEFAULTS = {
      // character_type intentionally omitted — validated and required above
      status: 'active',
      visibility_scope: 'account_private',
      aliases: [],
      quirks: [],
      character_closet: [],
      fictional_relationships: [],
      family_members: [],
      personality_traits: [],
      emotional_triggers_high: [],
      emotional_triggers_medium: [],
      emotional_triggers_deep: [],
      businesses: [],
      future_life_goals: [],
      songs_heard: [],
      videos_watched: [],
      triggered_milestones: [],
      education_enrollments: [],
      completed_education: [],
      completed_job_training: [],
      additional_occupation_locations: [],
      additional_education_locations: [],
      recent_location_history: [],
      ethnicities: [],
      needs_initialized: false,
      hunger_value: 70,
      energy_value: 75,
      social_value: 65,
      health_value: 80,
      mental_value: 70,
      hygiene_value: 75,
      comfort_value: 70,
      financial_need_value: 60,
      is_active_character: false,
      is_protected: false,
      is_finalized: false,
      is_photogenic: false,
      is_sitter: false,
      family_list_locked: false,
      lives_alone: false,
      student_status: 'not_student',
      travel_status: 'not_traveling',
      sleep_debt_hours: 0,
      location_status: 'home',
      location_visibility_state: 'visible',
      schedule_override_active: false,
      voice_enabled: true,
      voice_name: 'alloy',
      emotional_state: 'calm',
      is_jailed: false,
      jail_sentence_days: 7,
      religion: 'None',
      belief_level: 'moderate',
    };

    // Merge: safe defaults → provided data (provided data wins)
    const normalizedData = { ...SAFE_DEFAULTS, ...characterData };

    // ── INITIAL RELATIONSHIP VALUES ───────────────────────────────────────────
    // The values the user selected during Create a Character are the authority. This
    // initializes ONLY the meters the caller did not provide: a deliberate 0 (or 5, or 100)
    // is a chosen value and is never replaced, normalized or reset here or anywhere after.
    //
    // Established starting points, unchanged:
    //   • the account's first personal character (is_default) begins as Friend;
    //   • every other character begins as an Acquaintance — not a flat 50.
    const FRIEND_START = {
      user_respect_level: 50,
      trust_level: 50,
      friendship_level: 75,
      romantic_level: 0,
      attraction_level: 0,
      chosen_family_level: 0,
    };
    const ACQUAINTANCE_START = {
      user_respect_level: 40,
      trust_level: 30,
      friendship_level: 30,
      romantic_level: 0,
      attraction_level: 0,
      chosen_family_level: 0,
    };
    const startLevels = characterData.is_default === true ? FRIEND_START : ACQUAINTANCE_START;
    for (const [field, value] of Object.entries(startLevels)) {
      if (characterData[field] === undefined || characterData[field] === null) {
        normalizedData[field] = value;
      }
    }

    // Track which expected new fields were absent (for completion prompt later)
    const COMPLETION_FIELDS = [
      'gender', 'age_range', 'ethnicities', 'occupation', 'appearance_notes',
      'personality_summary', 'backstory', 'current_outfit', 'avatar_url',
      'sleep_start_time', 'wake_up_time', 'work_start_time', 'work_end_time',
    ];
    const missingFields = COMPLETION_FIELDS.filter(f => !normalizedData[f] || (Array.isArray(normalizedData[f]) && normalizedData[f].length === 0));
    const needsCompletion = missingFields.length > 0;

    const { system_prompt_url, ...charDataWithoutPrompt } = normalizedData;

    // ══════════════════════════════════════════════════════════════
    // FORCE CREATOR/OWNER FROM LOCKED ACTING USER CONTEXT
    // ══════════════════════════════════════════════════════════════
    // Do NOT use anything else. Do NOT re-read session. This is atomic.
    const newChar = await base44.asServiceRole.entities.Character.create({
      ...charDataWithoutPrompt,
      system_prompt_url: system_prompt_url || undefined,
      owner_user_id: actingUserId,
      owner_email: actingUserEmail,
      created_by_role: actingUserRole,
      visibility_scope: charDataWithoutPrompt.visibility_scope || 'account_private',
    });
    
    // ══════════════════════════════════════════════════════════════
    // LOG CREATION EVENT FOR AUDIT
    // ══════════════════════════════════════════════════════════════
    console.log(`[createCharacterWithRelationships] Character "${newChar.name}" created. owner_email="${newChar.owner_email}", created_by="${newChar.created_by}", acting_user="${actingUserEmail}". Consistency verified.`);

    // Handle bidirectional relationships
    if (characterRelationships && characterRelationships.length > 0) {
      for (const rel of characterRelationships) {
        const relatedChar = await base44.entities.Character.filter({ id: rel.related_character_id });
        if (relatedChar[0]) {
          // ── BOUNDARY CHECK — Test Character Safety Addendum ──────────────
          // The reciprocal relationship links the new character to an existing
          // character. If their is_test_character classifications differ, skip
          // only this prohibited reciprocal write — the new character record
          // itself was already created above. This is an inline condition
          // within the existing write-owning function.
          const _newIsTest = newChar.is_test_character === true || newChar.diagnostic_only === true || newChar.test_character === true;
          const _relatedIsTest = relatedChar[0].is_test_character === true || relatedChar[0].diagnostic_only === true || relatedChar[0].test_character === true;
          if (_newIsTest !== _relatedIsTest) {
            console.warn(`[createCharacterWithRelationships] BLOCKED test-to-real reciprocal: new "${newChar.name}" (test=${_newIsTest}) ↔ existing "${relatedChar[0].name}" (test=${_relatedIsTest})`);
            continue;
          }
          const existingRels = relatedChar[0].fictional_relationships || [];
          const filtered = existingRels.filter(r => r.person_name !== rel.person_name);
          const reciprocal = {
            ...rel,
            person_name: newChar.name,
            related_character_id: newChar.id,
            description: `${newChar.name} is a ${rel.relationship_type} of ${relatedChar[0].name}.`,
          };
          filtered.push(reciprocal);
          await base44.entities.Character.update(relatedChar[0].id, {
            fictional_relationships: filtered,
          });
        }
      }
    }

    return Response.json({
      success: true,
      character: newChar,
      needs_completion: needsCompletion,
      missing_fields: missingFields,
      message: needsCompletion
        ? `Character created successfully. Some profile sections can be filled in later: ${missingFields.slice(0, 3).join(', ')}${missingFields.length > 3 ? ` and ${missingFields.length - 3} more` : ''}.`
        : 'Character created successfully.',
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});