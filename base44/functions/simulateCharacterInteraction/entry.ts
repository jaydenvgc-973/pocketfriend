import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

// Determines attraction speed multiplier based on orientation + gender compatibility
function getAttractionMultiplier(characterOrientation, characterGender, targetGender) {
  const orientation = (characterOrientation || 'not specified').toLowerCase();
  const charGender = (characterGender || '').toLowerCase();
  const tgtGender = (targetGender || '').toLowerCase();

  const isSameGender = charGender && tgtGender && charGender === tgtGender;
  const isOppositeGender =
    (charGender === 'male' && tgtGender === 'female') ||
    (charGender === 'female' && tgtGender === 'male');
  const isNonBinary =
    tgtGender === 'non-binary' || tgtGender === 'other' || tgtGender === 'non_binary';

  if (orientation === 'straight') {
    if (isNonBinary) return 0.95; // small influence only
    if (isSameGender) return 0.95; // small influence only
    return 1.0;
  }
  if (orientation === 'gay' || orientation === 'lesbian') {
    if (isOppositeGender) return 0.95; // small influence only
    if (isNonBinary) return 0.95;
    return 1.0;
  }
  // bisexual, pansexual, queer, prefer not to say — full speed
  return 1.0;
}

// Eligibility, never an outcome. A consideration requires ALL of: Social Pull at or
// above 85, the relationship's own recorded romantic development (romantic_level above
// 0 — it exists only because the actual interaction produced it), and a genuinely
// significant interaction (the scene produced an emotional milestone). Exceptionally
// high Social Pull on its own establishes nothing about attraction. Every branch can
// return null, which means the character keeps their established orientation.
const ORIENTATION_SHIFT_MIN_PULL = 85;
function checkOrientationShift(currentOrientation, attractionLevel, characterGender, targetGender, romanticLevel, emotionalMilestone) {
  const orientation = (currentOrientation || '').toLowerCase();
  const charGender = (characterGender || '').toLowerCase();
  const tgtGender = (targetGender || '').toLowerCase();

  if (attractionLevel < ORIENTATION_SHIFT_MIN_PULL) return null;
  if (!(typeof romanticLevel === 'number' && romanticLevel > 0)) return null;
  if (!emotionalMilestone) return null;

  const isSameGender = charGender && tgtGender && charGender === tgtGender;
  const isNonBinary = tgtGender === 'non-binary' || tgtGender === 'other' || tgtGender === 'non_binary';
  const isOppositeGender =
    (charGender === 'male' && tgtGender === 'female') ||
    (charGender === 'female' && tgtGender === 'male');

  if (orientation === 'straight') {
    if (isNonBinary) return Math.random() > 0.6 ? 'pansexual' : null;
    if (isSameGender) return Math.random() > 0.5 ? 'bisexual' : null;
  }
  if (orientation === 'gay' || orientation === 'lesbian') {
    if (isOppositeGender) return Math.random() > 0.6 ? 'bisexual' : null;
  }
  return null;
}

// Milestone definitions
const MILESTONES = [
  { field: 'friendship_level', threshold: 25, label: 'budding friendship' },
  { field: 'friendship_level', threshold: 50, label: 'genuine friendship' },
  { field: 'friendship_level', threshold: 75, label: 'deep friendship' },
  { field: 'romantic_level', threshold: 25, label: 'romantic spark' },
  { field: 'romantic_level', threshold: 50, label: 'romantic feelings' },
  { field: 'romantic_level', threshold: 75, label: 'deep romantic bond' },
  { field: 'attraction_level', threshold: 30, label: 'noticeable attraction' },
  { field: 'attraction_level', threshold: 60, label: 'strong attraction' },
];

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);

  // Trace object — records each completed step for diagnostics on failure
  const trace = {
    auth_loaded: false,
    payload_received: false,
    character_ids_received: [],
    character_lookup_started: false,
    character_lookup_results: [],
    ownership_verified: false,
    type_verified: false,
    prompt_built: false,
    ai_response_started: false,
    ai_response_completed: false,
    character_write_started: false,
    character_write_completed: false,
    memory_write_started: false,
    memory_write_completed: false,
  };

  // ── STAGE: auth ────────────────────────────────────────────────────────────
  let user;
  try {
    user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized', stage: 'auth', trace }, { status: 401 });
    trace.auth_loaded = true;
  } catch (authErr) {
    return Response.json({ error: authErr?.message || String(authErr), stage: 'auth', trace }, { status: 500 });
  }

  // ── STAGE: payload ─────────────────────────────────────────────────────────
  let character_ids, userPrompt, user_participant;
  try {
    const body = await req.json();
    character_ids = body.character_ids;
    userPrompt = body.userPrompt;
    user_participant = body.user_participant;
    const totalParticipants = character_ids.length + (user_participant ? 1 : 0);
    if (totalParticipants < 2) {
      return Response.json({ error: 'At least 2 participants required (characters and/or user)', stage: 'payload', trace }, { status: 400 });
    }
    trace.payload_received = true;
    trace.character_ids_received = character_ids;
  } catch (payloadErr) {
    return Response.json({ error: payloadErr?.message || String(payloadErr), stage: 'payload', trace }, { status: 400 });
  }

  const SUPPORTED_TYPES = ['active_created_character', 'npc_fictitious', 'npc_family_member', 'npc_regular'];

  // ── STAGE: character_lookup ────────────────────────────────────────────────
  // Root cause of prior 404s: Character.get(id) via asServiceRole fails for valid characters
  // owned by a user — the method does not reliably bypass RLS for all record types.
  //
  // The proven working pattern used by Home, Chat, fetchNPCsForUser, and every other
  // character resolver in the app is: filter({ owner_email }) then look up by id in-memory.
  // This is the same source-of-truth query. We fetch all owned characters once, then
  // resolve each requested id from that set. No ID transformation occurs.
  trace.character_lookup_started = true;

  // CRITICAL ROOT CAUSE (confirmed via runtime logs):
  // asServiceRole.entities.Character.filter({ owner_email }) returns only NPC types for this
  // account — active_created_character records are invisible to it. The user-scoped
  // base44.entities.Character (RLS path) returns ALL character types the authenticated user
  // owns, including active_created_character. This is the single correct fetch path.
  // A second asServiceRole fetch causes rate-limit 429s and is unnecessary.
  let allOwnedChars = [];
  try {
    allOwnedChars = await base44.entities.Character.filter(
      { owner_email: user.email },
      '-created_date',
      300
    );

    // Exclude hard-deleted records
    allOwnedChars = allOwnedChars.filter(c => c.status !== 'deleted' && c.status !== 'soft_deleted');

    trace.character_lookup_results.push({
      stage: 'owner_fetch',
      total_owned: allOwnedChars.length,
      owner_email_used: user.email,
      types_found: [...new Set(allOwnedChars.map(c => c.character_type))],
    });
  } catch (fetchErr) {
    const fetchMsg = fetchErr?.message || String(fetchErr);
    // RATE LIMIT: hard stop — do not continue downstream, do not generate fallbacks
    if (fetchMsg.toLowerCase().includes('rate limit') || fetchMsg.includes('429')) {
      return Response.json({
        status: 'rate_limited',
        reason: 'rate_limit',
        detail: 'Character data could not be loaded due to rate limiting. No simulation was run. Please wait 30 seconds and try again.',
        retry_after_seconds: 30,
        stage: 'character_fetch_all_owned',
        trace
      }, { status: 429 });
    }
    return Response.json({
      status: 'failed',
      error: `Failed to fetch owned characters for user ${user.email}: ${fetchMsg}`,
      stage: 'character_fetch_all_owned',
      current_user_email: user.email,
      trace
    }, { status: 500 });
  }

  // Build a lookup map from the fetched set — O(1) per requested id
  const ownedById = {};
  for (const c of allOwnedChars) {
    ownedById[c.id] = c;
  }

  const characters = [];
  for (const id of character_ids) {
    const char = ownedById[id] || null;

    trace.character_lookup_results.push({
      id,
      found: !!char,
      name: char?.name || null,
      owner_email: char?.owner_email || null,
      character_type: char?.character_type || null,
      in_owned_set: !!char,
    });

    if (!char) {
      // Character id submitted by the frontend was not found in the owner's character set.
      // This means either: stale frontend cache, wrong id, or the character was deleted.
      // Report all owned ids so the caller can cross-check.
      return Response.json({
        error: `Character id "${id}" was not found among ${allOwnedChars.length} characters owned by ${user.email}. The selected card may be showing a stale id. Reload the Home page and try again.`,
        stage: 'character_fetch',
        character_id: id,
        total_owned_characters: allOwnedChars.length,
        owned_character_ids: allOwnedChars.map(c => ({ id: c.id, name: c.name, type: c.character_type })),
        current_user_email: user.email,
        trace
      }, { status: 404 });
    }

    // owner_email is guaranteed equal because we fetched by owner_email — but verify explicitly
    if (char.owner_email !== user.email) {
      return Response.json({
        error: `Ownership mismatch for "${char.name}" (id=${id}): owner_email=${char.owner_email}, expected=${user.email}`,
        stage: 'ownership_verification',
        character_id: id,
        expected_owner: user.email,
        trace
      }, { status: 403 });
    }
    trace.ownership_verified = true;

    if (!SUPPORTED_TYPES.includes(char.character_type)) {
      return Response.json({
        error: `Unsupported character type for "${char.name}" (${char.character_type}). Supported: ${SUPPORTED_TYPES.join(', ')}`,
        stage: 'type_eligibility',
        character_id: id,
        trace
      }, { status: 400 });
    }
    trace.type_verified = true;

    characters.push(char);
  }

  const getRelationshipContext = (fromChar, toChar) => {
    const rel = (fromChar.fictional_relationships || []).find(r => r.related_character_id === toChar.id);
    if (rel) {
      const levels = `Friendship: ${rel.friendship_level ?? 'unknown'}, Attraction: ${rel.attraction_level ?? 'unknown'}, Romantic: ${rel.romantic_level ?? 'unknown'}`;
      return `${fromChar.name} views ${toChar.name} as a ${rel.relationship_type}. ${rel.description || ''} Current status: ${rel.current_status || 'unknown'}. Levels — ${levels}.`;
    }
    return `${fromChar.name} and ${toChar.name} haven't established a formal relationship yet.`;
  };

  const characterProfiles = characters.map(char => ({
    id: char.id,
    name: char.name,
    gender: char.gender || 'unknown',
    sexual_orientation: char.sexual_orientation || 'not specified',
    personality: char.personality_summary || '',
    traits: (char.personality_traits || []).join(', '),
    emotionalState: char.emotional_state || 'calm',
    currentSituation: char.current_life_event || char.current_situation || '',
    archetype: char.archetype || 'unknown',
    emotional_baggage: char.emotional_baggage || '',
    emotional_triggers_deep: (char.emotional_triggers_deep || []).join(', '),
  }));

  // Add user participant to profiles if present
  if (user_participant) {
    characterProfiles.unshift({
      id: '__user__',
      name: user_participant.display_name,
      gender: 'variable',
      sexual_orientation: 'unknown',
      personality: 'The player (you) — your personality emerges through interaction.',
      traits: 'player-character',
      emotionalState: 'present',
      currentSituation: 'Participating in this interaction',
      archetype: 'Player',
      emotional_baggage: '',
      emotional_triggers_deep: '',
    });
  }

  const interactionContext = characters.length === 2
    ? `${getRelationshipContext(characters[0], characters[1])}\n${getRelationshipContext(characters[1], characters[0])}`
    : characters.map((char, i) => {
        const others = characters.filter((_, j) => j !== i);
        return others.map(other => getRelationshipContext(char, other)).join('\n');
      }).join('\n');

  const nowISO = new Date().toISOString();
  const nowDisplay = new Date().toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'full', timeStyle: 'short' });

  const userDirection = userPrompt
    ? `\n\nCURRENT SITUATION — THIS IS ALREADY HAPPENING RIGHT NOW:\n"${userPrompt}"\nThis is not a suggestion or a direction — it is an established fact. This event is actively occurring or has just occurred. The characters are in the middle of this situation. They are aware of it, affected by it, and must react to it directly. The entire scene, dialogue, and outcome must flow FROM this event. Do not introduce a separate scenario — build entirely on top of this one.\n`
    : '';

  const TIME_CONTEXT = `CURRENT DATE & TIME: ${nowDisplay} (${nowISO})\nWhen the user's prompt or the scene references a specific time (e.g. "1:00 PM", "tonight at 8", "tomorrow morning"), resolve that to an exact ISO 8601 UTC datetime and include it in the scheduled_events output array.\n`;

  const WORLD_CONTEXT = `WORLD CONTEXT (the real world these characters live in):
The average American sleeps ~9 hours, spends ~5 hours on leisure (TV, socializing, gaming), works 3.5–8 hours, and checks their phone ~58 times/day. About 24% work remotely. ~1 in 5 Americans has an STI at any given time; ages 15–24 account for half of new STIs. The U.S. incarcerates over 2 million people; racial disparities are significant; innocent Black people are 7x more likely to be wrongly convicted. Religion often serves as a coping mechanism under systemic stress. Youth join gangs due to poverty, instability, and the pull of belonging and protection. The homelessness-jail cycle deepens instability. 74% of high school seniors aspire to college but only ~61% enroll — cost is the #1 barrier.`.trim();

  const aiPrompt = `Simulate a realistic interaction between these characters. Pay close attention to their sexual orientations and genders when determining how attraction develops.

════════════════════════════════════
SIMULATION LEXICAL DISCIPLINE AND MEANING PRESERVATION — MANDATORY
════════════════════════════════════
The scene_summary, outcome, emotional_shifts, last_interaction_summary, emotional_impact, and updated_status fields will be stored permanently as Memory records and on Character.fictional_relationships and Character.transient_encounters. Characters will read and learn from this text in future interactions.

1. BANNED TERMS — Never use "chaos" or "chaotic" in scene_summary, outcome, dialogue, emotional_shifts, or any stored field.
   Do not describe busy, emotional, energetic, or multi-person interactions with these terms.
   Use specific accurate language: lively, layered, tense, warm, complex, fast-moving, emotionally charged, intense.

2. RESTRICTED TERM — Do not use "heavy" as vague emotional shorthand for important, emotional, stressful, meaningful, or difficult.
   Literal physical weight only. For emotional significance, describe the specific reality.

3. VALENCE ACCURACY — Classify from what actually happened in the interaction.
   Joyful, supportive, affectionate, or celebratory interactions must produce positive emotional_shifts and last_interaction_summary language.
   Genuinely conflicted, painful, or unresolved interactions may produce negative language when the facts support it.
   Do not balance a positive interaction with negative framing.

4. IDENTITY PROTECTION — One interaction does not define a character permanently.
   A playful or emotionally layered scene does not make a character chaotic. A difficult moment does not make a character toxic.
   Do not promote situational descriptors into identity labels in last_interaction_summary or emotional_impact.

5. REINFORCEMENT FAIRNESS — Memory text is learned from. Positive interactions must preserve positive reinforcement.
   Negative interactions must preserve accurate negative reinforcement. Complex interactions preserve their actual complexity.
════════════════════════════════════



${TIME_CONTEXT}
${WORLD_CONTEXT}


${characterProfiles.map(p => `
NAME: ${p.name}
Gender: ${p.gender}
Sexual Orientation: ${p.sexual_orientation}
Personality: ${p.personality}
Core traits: ${p.traits}
Emotional state: ${p.emotionalState}
Current life: ${p.currentSituation}
Archetype: ${p.archetype}
Emotional baggage: ${p.emotional_baggage}
Deep emotional triggers: ${p.emotional_triggers_deep}
`).join('\n')}

RELATIONSHIP CONTEXT:
${interactionContext}${userDirection}

Generate a natural conversation/interaction scene that:
 1. Begins DIRECTLY inside the current situation described above (if provided) — do not re-introduce or recap it, just start in it
 2. Reflects their actual personalities and relationship dynamic
 3. Includes realistic dialogue with distinct voices for each character
 4. Shows their emotional state and how they currently feel about each other
 5. References something specific from their current situations or past history if known
 6. Results in some outcome — does the interaction bring them closer, create tension, resolve something?
 7. The scene_summary must describe the current situation as the backdrop, not as a future or hypothetical event

NON-PHYSICAL ATTRACTION TRAIT DETECTION — for each character, detect if the OTHER character demonstrated:
- KINDNESS: genuine warmth, empathy, or unprompted care
- HUMOR: wit, playful banter, making the other laugh
- INTEGRITY: honesty, moral backbone, standing by values under pressure
- VULNERABILITY: emotional openness, admitting something difficult, sharing fear/insecurity
- INTELLECTUAL GROWTH: sharing learned insights, engaging with meaningful ideas, stimulating the other intellectually

Use detected traits to update attraction_level_change for each character. Apply more weight to traits that align with that character's specific archetype and personality. Apply ZERO or minimal weight to traits that don't match the character's attraction profile.

SEXUAL ORIENTATION ATTRACTION RULES — CRITICAL:
- Sexual orientation has only a SMALL influence on how drawn a character becomes to another person. It is not a barrier to connection. The system applies this, not you.
- "straight" character toward a same-gender or non-binary person: the system multiplies a positive attraction delta by 0.95 — a 5% reduction.
- "gay" or "lesbian" character toward an opposite-gender or non-binary person: the system multiplies a positive attraction delta by 0.95 — a 5% reduction.
- "bisexual", "pansexual", "queer", "prefer not to say" — no reduction for any gender.
- These multipliers apply to positive attraction changes only. Negative changes are unaffected.
- Report attraction_level_change BEFORE the multiplier is applied.

For each character, provide their updated relationship levels toward EACH other character (the changes should reflect the above rules).

Return a JSON object with:
{
  "scene_summary": "brief description of what happened and the setting",
  "dialogue": [
    { "speaker": "character_name", "text": "dialogue" }
  ],
  "outcome": "what changed or was revealed",
  "emotional_shifts": { "character_name": "how their emotional state changed" },
  "emotional_milestone": "<brief description if a significant emotional moment occurred, or null>",
  "shared_secret": "<brief description if a secret was revealed, or null>",
  "relationship_updates": {
    "character_name": {
      "other_character_id": "other_character_id",
      "last_interaction_summary": "specific summary",
      "updated_status": "current status after interaction",
      "emotional_impact": "how this interaction affected them",
      "friendship_level_change": <number -10 to +10>,
      "attraction_level_change": <number -10 to +10, BEFORE orientation multiplier — the system will apply it>,
      "romantic_level_change": <number -10 to +10>,
      "detected_traits": ["kindness"|"humor"|"integrity"|"vulnerability"|"intellectual_growth"]
    }
  },
  "scheduled_events": [
    {
      "description": "Natural language description of what will happen, e.g. 'Tiffany picks up Tamara at her apartment'",
      "trigger_time": "<ISO 8601 UTC datetime when this event should occur>",
      "character_names": ["name1", "name2"]
    }
  ]
}`;

  trace.prompt_built = true;

  // ── STAGE: ai_response ─────────────────────────────────────────────────────
  let response;
  try {
    trace.ai_response_started = true;
    response = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: aiPrompt,
      response_json_schema: {
        type: 'object',
        properties: {
          scene_summary: { type: 'string' },
          dialogue: {
            type: 'array',
            items: { type: 'object', properties: { speaker: { type: 'string' }, text: { type: 'string' } }, required: ['speaker', 'text'] }
          },
          outcome: { type: 'string' },
          emotional_shifts: { type: 'object', properties: {} },
          emotional_milestone: { type: 'string' },
          shared_secret: { type: 'string' },
          relationship_updates: { type: 'object', properties: {} },
          scheduled_events: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                description: { type: 'string' },
                trigger_time: { type: 'string' },
                character_names: { type: 'array', items: { type: 'string' } }
              },
              required: ['description', 'trigger_time', 'character_names']
            }
          }
        }
      },
      model: 'gpt_5_mini'
    });
    trace.ai_response_completed = true;
  } catch (aiErr) {
    return Response.json({
      error: aiErr?.message || String(aiErr),
      stage: 'ai_response',
      character_ids,
      character_names: characters.map(c => c.name),
      trace
    }, { status: 500 });
  }

  // ── STAGE: character_write + memory_write ──────────────────────────────────
  try {
    trace.character_write_started = true;
    for (const character of characters) {
      const updates = response.relationship_updates?.[character.name];
      if (!updates) continue;

      const otherCharId = updates.other_character_id;
      const otherChar = characters.find(c => c.id === otherCharId);
      if (!otherChar) continue;

      const multiplier = getAttractionMultiplier(
        character.sexual_orientation,
        character.gender,
        otherChar.gender
      );

      const rawAttractionDelta = updates.attraction_level_change || 0;
      const adjustedAttractionDelta = rawAttractionDelta > 0
        ? rawAttractionDelta * multiplier
        : rawAttractionDelta;

      const updatedRelationships = (character.fictional_relationships || []).map(rel => {
        if (rel.related_character_id === otherCharId) {
          const currentFriendship = rel.friendship_level ?? 50;
          const currentAttraction = rel.attraction_level ?? 0;
          const currentRomantic = rel.romantic_level ?? 0;
          return {
            ...rel,
            last_interaction_summary: updates.last_interaction_summary,
            current_status: updates.updated_status,
            emotional_impact: updates.emotional_impact,
            friendship_level: Math.min(100, Math.max(0, currentFriendship + (updates.friendship_level_change || 0))),
            attraction_level: Math.min(100, Math.max(0, Math.round(currentAttraction + adjustedAttractionDelta))),
            romantic_level: Math.min(100, Math.max(0, currentRomantic + (updates.romantic_level_change || 0))),
          };
        }
        return rel;
      });

      if (!updatedRelationships.some(r => r.related_character_id === otherCharId)) {
        const newAttraction = Math.min(100, Math.max(0, Math.round(adjustedAttractionDelta)));
        updatedRelationships.push({
          person_name: otherChar.name,
          related_character_id: otherCharId,
          relationship_type: 'acquaintance',
          description: response.scene_summary,
          current_status: updates.updated_status,
          emotional_impact: updates.emotional_impact,
          last_interaction_summary: updates.last_interaction_summary,
          history_summary: 'Recently had their first significant interaction',
          friendship_level: Math.max(0, updates.friendship_level_change || 0),
          attraction_level: Math.max(0, newAttraction),
          romantic_level: Math.max(0, updates.romantic_level_change || 0),
        });
      }

      const thisRel = updatedRelationships.find(r => r.related_character_id === otherCharId);
      const orientationShift = checkOrientationShift(
        character.sexual_orientation,
        thisRel?.attraction_level ?? 0,
        character.gender,
        otherChar.gender,
        thisRel?.romantic_level ?? 0,
        response.emotional_milestone,
      );

      const characterUpdatePayload = {
        transient_encounters: [...(character.transient_encounters || []), {
          description: `Interaction with ${otherChar.name}: ${response.scene_summary}`,
          context: 'character interaction simulation',
          emotional_reaction: response.emotional_shifts?.[character.name] || 'neutral',
          date: new Date().toISOString()
        }],
        fictional_relationships: updatedRelationships,
        emotional_state: response.emotional_shifts?.[character.name]?.split(' ')[0] || character.emotional_state,
      };
      if (orientationShift) characterUpdatePayload.sexual_orientation = orientationShift;

      await base44.entities.Character.update(character.id, characterUpdatePayload);
    }
    trace.character_write_completed = true;
  } catch (writeErr) {
    return Response.json({
      error: writeErr?.message || String(writeErr),
      stage: 'character_write',
      character_ids,
      character_names: characters.map(c => c.name),
      trace
    }, { status: 500 });
  }

  // ── STAGE: memory_write ────────────────────────────────────────────────────
  try {
    trace.memory_write_started = true;
    for (const character of characters) {
      const updates = response.relationship_updates?.[character.name];
      if (!updates) continue;
      const otherChar = characters.find(c => c.id === updates.other_character_id);
      if (!otherChar) continue;

      const dialogueText = (response.dialogue || []).map(d => `${d.speaker}: ${d.text}`).join('\n');
      const situationPrefix = userPrompt ? `Situation: ${userPrompt}\n\n` : '';
      const memoryPromises = [
        base44.entities.Memory.create({
          character_id: character.id,
          title: `Interaction with ${otherChar.name}`,
          description: `${situationPrefix}Scene: ${response.scene_summary}\n\nDialogue:\n${dialogueText}\n\nOutcome: ${response.outcome}`,
          emotional_impact: response.emotional_shifts?.[character.name] || 'neutral',
          timestamp: new Date().toISOString(),
          source_context: 'character interaction simulation'
        })
      ];
      if (response.emotional_milestone) {
        memoryPromises.push(base44.entities.Memory.create({
          character_id: character.id,
          title: `Emotional milestone with ${otherChar.name}`,
          description: response.emotional_milestone,
          emotional_impact: 'meaningful',
          timestamp: new Date().toISOString(),
          source_context: 'inter-character interaction',
        }));
      }
      if (response.shared_secret) {
        memoryPromises.push(base44.entities.Memory.create({
          character_id: character.id,
          title: `Secret revealed involving ${otherChar.name}`,
          description: response.shared_secret,
          emotional_impact: 'significant',
          timestamp: new Date().toISOString(),
          source_context: 'inter-character interaction - confidential',
        }));
      }
      await Promise.all(memoryPromises);
    }
    trace.memory_write_completed = true;
  } catch (memErr) {
    // Memory write failure is non-fatal — simulation already succeeded; log and continue
    console.error('[simulateCharacterInteraction] memory_write failed:', memErr?.message);
  }

  // ── STAGE: scheduled_events ────────────────────────────────────────────────
  const scheduledEventRecords = [];
  if (response.scheduled_events?.length > 0) {
    for (const ev of response.scheduled_events) {
      if (!ev.trigger_time || !ev.description) continue;
      const involvedIds = characters.filter(c => (ev.character_names || []).includes(c.name)).map(c => c.id);
      const involvedNames = characters.filter(c => (ev.character_names || []).includes(c.name)).map(c => c.name);
      if (involvedIds.length === 0) continue;
      try {
        const record = await base44.entities.ScheduledEvent.create({
          character_ids: involvedIds,
          character_names: involvedNames,
          description: ev.description,
          trigger_time: ev.trigger_time,
          status: 'pending',
          type: 'narrative',
          source: 'simulation',
          primary_character_id: involvedIds[0]
        });
        scheduledEventRecords.push(record);
      } catch (evErr) {
        console.error('[simulateCharacterInteraction] scheduled_event create failed:', evErr?.message);
      }
    }
  }

  return Response.json({
    success: true,
    interaction: {
      characters: characterProfiles.map(p => p.name),
      scene_summary: response.scene_summary,
      dialogue: response.dialogue,
      outcome: response.outcome,
      timestamp: new Date().toISOString(),
      scheduled_events: scheduledEventRecords
    }
  });
});