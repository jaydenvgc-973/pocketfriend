import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * createNPCCharacter
 *
 * Creates a fully-hydrated NPC fictitious character owned by the calling user.
 * ALL required fields are populated — no orphan or incomplete records.
 *
 * Required fields in body:
 *   - name: string
 *   - relationship_type: string (e.g. "Friend", "Coworker")
 *   - speaking_character_id: string (the character who mentioned this person)
 *
 * Optional:
 *   - context: string (dialogue context)
 *   - age: number
 *   - gender: string
 *   - occupation: string
 *   - personality_summary: string
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const {
      name,
      relationship_type,
      speaking_character_id,
      context,
      age,
      gender,
      occupation,
      personality_summary,
    } = body;

    // ── SCENE SPAWN ───────────────────────────────────────────────────────────
    // A person who walks into the scene the user is in. Created through this same
    // function and the same character record — the only difference is the lifecycle
    // designation: a 24-hour lifespan until the user makes them permanent in Contacts.
    if (body.spawn_mode === 'scene') {
      return await spawnSceneNpc(base44, user, body);
    }

    if (!name || !relationship_type || !speaking_character_id) {
      return Response.json({ error: 'name, relationship_type, and speaking_character_id are required' }, { status: 400 });
    }

    // ── STEP 1: Ensure user has their own VGC Towers ──────────────────────────
    const vgcRes = await base44.functions.invoke('ensureUserVGCTowers', {});
    const vgcTowersId = vgcRes?.data?.vgc_towers_id;
    if (!vgcTowersId) {
      return Response.json({ error: 'Could not find or create VGC Towers for this user' }, { status: 500 });
    }

    // ── STEP 2: Check if NPC with this name already exists for this user ─────
    // owner_email is the sole ownership source of truth — created_by is permanently forbidden
    const existingByOwner = await base44.asServiceRole.entities.Character.filter({ owner_email: user.email, name });
    const existing = existingByOwner.filter(c => c.status !== 'deleted');

    if (existing.length > 0) {
      const existingNPC = existing[0];
      // Link the relationship to the speaking character
      await _linkRelationship(base44, speaking_character_id, existingNPC, relationship_type, context);
      return Response.json({
        success: true,
        npc_id: existingNPC.id,
        already_existed: true,
        message: `Linked existing NPC "${name}" to character`,
      });
    }

    // ── STEP 3: Create the fully-hydrated NPC ────────────────────────────────
    const now = new Date().toISOString();

    const npcData = {
      // Identity
      name,
      primary_name: name,
      display_name: name,

      // Ownership — CRITICAL: must be user-scoped, never orphaned
      owner_email: user.email.toLowerCase(),
      owner_user_id: user.id,
      data_scope: 'private_user',
      created_by_role: 'user',
      visibility_scope: 'shared_npc',

      // Classification
      character_type: 'npc_fictitious',
      status: 'active',

      // Residence — always VGC Towers for NPCs
      current_home_location_id: vgcTowersId,
      resolved_current_location_id: vgcTowersId,
      resolved_current_location_name: 'VGC Towers',
      resolved_location_type: 'home',
      resolved_presence_status: 'home',
      resolved_source_reason: 'npc_created',
      resolved_last_updated_at: now,
      location_status: 'home',

      // Travel eligibility fields — fully populated
      travel_status: 'not_traveling',
      travel_destination_location_id: null,
      location_visibility_state: 'visible',
      presence_state: 'home',

      // Optional profile
      age: age || null,
      gender: gender || null,
      occupation: occupation || null,
      personality_summary: personality_summary || null,

      // Flags
      is_test_character: false,
      diagnostic_only: false,
      exclude_from_homepage: true,  // NPCs don't appear on the home character cards
      exclude_from_roster: false,   // But they DO appear in NPC lists
      is_protected: false,
      needs_initialized: false,

      // Timestamps
      last_location_update_time: now,
    };

    const newNPC = await base44.entities.Character.create(npcData);

    // ── STEP 4: Add NPC to VGC Towers resident lists ─────────────────────────
    try {
      const vgcLoc = await base44.entities.LocationReference.filter({ id: vgcTowersId }).then(r => r[0]);
      if (vgcLoc) {
        const residentIds = Array.from(new Set([...(vgcLoc.resident_character_ids || []), newNPC.id]));
        const residentNames = Array.from(new Set([...(vgcLoc.resident_character_names || []), name]));
        await base44.entities.LocationReference.update(vgcTowersId, {
          resident_character_ids: residentIds,
          resident_character_names: residentNames,
        });
      }
    } catch (residentErr) {
      console.error('[createNPCCharacter] Failed to add to VGC residents:', residentErr.message);
    }

    // ── STEP 5: Link relationship to the speaking character ───────────────────
    await _linkRelationship(base44, speaking_character_id, newNPC, relationship_type, context);

    console.log(`[createNPCCharacter] Created NPC "${name}" (${newNPC.id}) homed at VGC Towers (${vgcTowersId}) for user ${user.email}`);

    return Response.json({
      success: true,
      npc_id: newNPC.id,
      vgc_towers_id: vgcTowersId,
      already_existed: false,
    });
  } catch (error) {
    console.error('[createNPCCharacter]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});

// ── HELPER: Link relationship to the speaking character ──────────────────────
async function _linkRelationship(base44, speakingCharId, npc, relationshipType, context) {
  try {
    const speakingChar = await base44.asServiceRole.entities.Character.filter({ id: speakingCharId }).then(r => r[0]);
    if (!speakingChar) return;

    const existing = (speakingChar.fictional_relationships || []).find(
      r => r.person_name?.toLowerCase() === npc.name.toLowerCase() || r.related_character_id === npc.id
    );
    if (existing) return;

    const newRel = {
      person_name: npc.name,
      related_character_id: npc.id,
      relationship_type: relationshipType,
      description: context || '',
      history_summary: context || '',
      current_status: 'active',
      emotional_impact: 'neutral',
      last_interaction_summary: '',
      avatar_url: null,
      current_location_id: npc.current_home_location_id || null,
      user_respect_level: 50,
      friendship_level: 50,
      romantic_level: 0,
      attraction_level: 0,
      chosen_family_level: 0,
    };

    await base44.asServiceRole.entities.Character.update(speakingCharId, {
      fictional_relationships: [...(speakingChar.fictional_relationships || []), newRel],
    });
  } catch (err) {
    console.error('[createNPCCharacter] Failed to link relationship:', err.message);
  }
}

// ── SCENE SPAWN: one recognizable person, present in the scene they walked into ──
// Identity (name, appearance, personality, background) comes from the app's existing
// LLM integration and the avatar from its existing image generation. The record is a
// normal npc_fictitious character: same profile, same conversations, same World Phone,
// same Contacts. is_temporary_npc only starts a 24-hour lifespan.
/**
 * An image URL is only an avatar if it is a real, reachable image file. A stand-in file, a
 * simulated test result or a broken link is treated exactly like having no portrait at all.
 */
const usableImageUrl = async (url) => {
  if (!url || /placeholder/i.test(String(url))) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const type = String(res.headers.get('content-type') || '');
    if (type && !type.startsWith('image/')) return null;
    const bytes = await res.arrayBuffer();
    return bytes.byteLength > 512 ? url : null;
  } catch (_) {
    return null;
  }
};

const SPAWN_IDENTITY_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    age: { type: 'number' },
    gender: { type: 'string' },
    occupation: { type: 'string' },
    archetype: { type: 'string' },
    personality_summary: { type: 'string' },
    communication_style: { type: 'string' },
    appearance_description: { type: 'string' },
    background_story: { type: 'string' },
    current_situation: { type: 'string' },
  },
  required: ['name', 'age', 'gender', 'occupation', 'personality_summary', 'appearance_description'],
};

async function spawnSceneNpc(base44, user, body) {
  const { location_id, location_name, zone_name, scene_context, existing_names = [] } = body;
  if (!location_id) return Response.json({ error: 'location_id is required' }, { status: 400 });

  const location = await base44.asServiceRole.entities.LocationReference
    .filter({ id: location_id }).then((r) => r[0]).catch(() => null);
  const placeName = location?.name || location_name || 'this place';
  const where = zone_name ? `${placeName} — ${zone_name}` : placeName;

  // ── OPEN-ENDED GENERATION ───────────────────────────────────────────────────
  // The individual is generated from the place and the moment, never assembled from
  // predetermined attribute lists. The only thing the generation is told about the world is
  // who already exists in it, so a new person is never a copy of one who is already here.

  // ── WHO ALREADY EXISTS HERE ────────────────────────────────────────────────
  // The people already in this world are read from the records themselves. They are given to
  // the generation so a new individual is measured against them and cannot be a variation of
  // someone who already exists — the repetition this generation had fallen into.
  const ownerEmail = String(user.email || '').toLowerCase();
  const recentSpawns = await base44.asServiceRole.entities.Character
    .filter({ owner_email: ownerEmail, is_temporary_npc: true }, '-created_date', 20)
    .catch((err) => { console.error('[createNPCCharacter] Recent spawns unavailable:', err?.message); return []; });
  const ownCharacters = await base44.asServiceRole.entities.Character
    .filter({ owner_email: ownerEmail }, '-created_date', 60)
    .catch((err) => { console.error('[createNPCCharacter] Own characters unavailable:', err?.message); return []; });

  const existingPeople = [...new Map(
    [...(recentSpawns || []), ...(ownCharacters || [])]
      .filter((c) => c?.name)
      .map((c) => [c.name, c])
  ).values()].slice(0, 14);

  const existingList = existingPeople
    .map((c) => `${c.name}${c.age ? `, ${c.age}` : ''}${c.gender ? `, ${c.gender}` : ''}${c.occupation ? `, ${c.occupation}` : ''}`)
    .join('; ') || 'none';

  const avoidNames = [...new Set([
    ...(existing_names || []),
    ...existingPeople.map((c) => c.name),
  ])].filter(Boolean).slice(0, 60).join(', ') || 'none';

  const identity = await base44.asServiceRole.integrations.Core.InvokeLLM({
    prompt: `Create ONE ordinary person who is physically present at ${where} right now.
They are someone passing through — a customer, a worker off shift, a visitor, a neighbor — not a celebrity and not a stereotype.

${scene_context ? `What is happening around them: ${scene_context}\n` : ''}
PEOPLE WHO ALREADY EXIST IN THIS WORLD: ${existingList}

Create someone who is unmistakably a different individual from every person above. A different name (never a surname already used above), a different age, a different occupation (never the same job as anyone above), and a different temperament. If the people above are mostly one gender, this person is not that gender. This person must not read as a variation, colleague or relative of anyone above.

Being here does not make them staff: do not assume this person works at, studies at, manages or lives in ${placeName} unless what is happening around them shows it. They may be here for any reason a real person would be.

Rules:
- Full name: a believable everyday American first and last name. Never reuse any of these names: ${avoidNames}.
- Age: an adult between 21 and 70 that fits the place.
- gender: "male", "female", or "non-binary".
- occupation: a specific real job (e.g. "line cook", "pharmacy technician"), not "worker".
- archetype: two or three words (e.g. "quietly observant local").
- personality_summary: 2-3 sentences about who this person actually is.
- communication_style: how they talk, one sentence.
- appearance_description: precise physical description for a photo — height/build, skin tone, hair, eyes, clothing they would be wearing at ${placeName} right now. Never mention camera, art style or lighting.
- background_story: 3-4 sentences of real life history.
- current_situation: one sentence about what brought them here today.
Do not base them on any existing named person.`,
    model: 'claude-sonnet-5',
    response_json_schema: SPAWN_IDENTITY_SCHEMA,
  });

  if (!identity?.name) throw new Error('NPC identity generation returned no name');

  // Avatar — the app's existing image generation, from the generated appearance.
  // The portrait is part of creating this person, not an optional extra: a spawned NPC
  // nobody can picture is an unfinished spawn. It is retried, and if it still cannot be
  // made, no one is created — an avatarless person is never saved.
  let avatarUrl = null;
  for (let attempt = 0; attempt < 2 && !avatarUrl; attempt += 1) {
    try {
      const imageRes = await base44.asServiceRole.integrations.Core.GenerateImage({
        prompt: `Photorealistic candid portrait photograph of a real person, head and shoulders: ${identity.appearance_description}. Natural available light, neutral background, sharp focus on the face, no text, no watermark, no illustration, no stylized filter.`,
      });
      avatarUrl = await usableImageUrl(imageRes?.url);
    } catch (imgErr) {
      console.error(`[createNPCCharacter] Avatar generation attempt ${attempt + 1} failed:`, imgErr.message);
    }
  }
  if (!avatarUrl) {
    return Response.json({
      success: false,
      error: 'This person\'s portrait could not be created, so no one was spawned. Nothing was saved.',
      reason: 'avatar_required',
    }, { status: 502 });
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const genderValue = ['male', 'female', 'non-binary'].includes(String(identity.gender || '').toLowerCase())
    ? String(identity.gender).toLowerCase()
    : 'other';

  const npcData = {
    name: identity.name,
    primary_name: identity.name,
    display_name: identity.name,
    full_name: identity.name,

    owner_email: user.email.toLowerCase(),
    owner_user_id: user.id,
    data_scope: 'private_user',
    created_by_role: 'user',
    visibility_scope: 'shared_npc',

    character_type: 'npc_fictitious',
    status: 'active',
    life_status: 'alive',

    age: identity.age || null,
    gender: genderValue,
    occupation: identity.occupation || null,
    archetype: identity.archetype || null,
    personality_summary: identity.personality_summary || null,
    communication_style: identity.communication_style || null,
    background_story: identity.background_story || null,
    profile_summary: identity.personality_summary || null,
    current_situation: identity.current_situation || null,
    appearance_notes: identity.appearance_description || null,
    avatar_description_text: identity.appearance_description || null,
    avatar_generation_prompt: identity.appearance_description || null,
    avatar_url: avatarUrl,
    image_avatar_url: avatarUrl,
    reference_image_urls: avatarUrl ? [avatarUrl] : [],

    // Present where they were introduced — a visitor, not a resident of the property.
    resolved_current_location_id: location_id,
    resolved_current_location_name: placeName,
    resolved_location_type: 'visit',
    resolved_presence_status: 'visiting',
    resolved_source_reason: 'invited_to_scene',
    resolved_last_updated_at: now.toISOString(),
    location_status: 'at_location',
    location_visibility_state: 'in_scene',
    travel_status: 'not_traveling',
    presence_state: 'social_visit',
    last_location_update_time: now.toISOString(),

    // Lifecycle — 24 hours unless the user makes them permanent.
    is_temporary_npc: true,
    temporary_npc_spawned_at: now.toISOString(),
    temporary_npc_expires_at: expiresAt,

    is_test_character: false,
    diagnostic_only: false,
    exclude_from_homepage: true,
    exclude_from_roster: false,
    is_protected: false,
    is_active_character: false,
    created_by_user: true,
    needs_initialized: true,
    hunger_value: 70,
    energy_value: 75,
    social_value: 65,
    health_value: 80,
    mental_value: 70,
    financial_need_value: 60,
    hygiene_value: 75,
    comfort_value: 70,

    // A newly spawned stranger has not met the user. Familiarity comes only from an actual
    // introduction or a real interaction — never from being spawned into their scene.
    user_respect_level: 30,
    friendship_level: 5,
    trust_level: 5,
    romantic_level: 0,
    attraction_level: 0,
    chosen_family_level: 0,
  };

  const npc = await base44.asServiceRole.entities.Character.create(npcData);

  // Their own phone number/plan exists for every character through the existing
  // billing pipeline; nothing is created here beyond the character record itself.

  console.log(`[createNPCCharacter] Spawned temporary NPC "${npc.name}" (${npc.id}) at ${placeName} for ${user.email}, expires ${expiresAt}`);

  return Response.json({ success: true, npc, expires_at: expiresAt, already_existed: false });
}