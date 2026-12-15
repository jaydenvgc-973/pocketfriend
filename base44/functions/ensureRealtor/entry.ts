import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

/**
 * ensureRealtor — the account's realtor for VGC Realty.
 *
 * It reuses the account's existing realtor while that person is still present (a permanent
 * realtor, or a temporary one inside their 24-hour lifespan). Only when there is none does
 * it create one — through the same temporary-NPC lifecycle Spawn NPC already uses:
 * is_temporary_npc with a 24-hour expiration, a real character record with a face, an
 * outfit and a profile, and the existing Make Permanent option in NPC Connect.
 *
 * Identity is stable for the account: the same name, the same generated face and the same
 * outfit every time this realtor is reused, so the realtor is recognized as the same person
 * throughout their presence. If the user has changed that character's occupation, they are
 * no longer the realtor and a new one is provided.
 *
 * Ownership: the realtor belongs to the visiting account. A shared VGC Realty never makes
 * two accounts share one realtor.
 */

const REALTOR_NAMES = [
  'Dana Whitfield', 'Marcus Bell', 'Renee Alvarado', 'Trevor Nash',
  'Simone Carver', 'Elliot Reyes', 'Paula Vance', 'Grant Holloway',
];

const REALTOR_OCCUPATION = 'Real Estate Agent';

function isRealtorOccupation(value) {
  return /realtor|real estate|realty/i.test(String(value || ''));
}

function nameForAccount(email) {
  const key = String(email || '').toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) % 100000;
  return REALTOR_NAMES[hash % REALTOR_NAMES.length];
}

const REALTOR_OUTFIT = {
  outfit_id: 'realtor_work_outfit',
  label: 'Realtor suit',
  category: 'work',
  top: 'A tailored navy blazer over a crisp white button-down shirt',
  bottom: 'Matching navy dress trousers',
  shoes: 'Polished black leather dress shoes',
  accessories: 'A slim leather-strap wristwatch and a name badge on a lanyard',
  hair_state: 'Neatly styled',
  full_description: 'A tailored navy blazer over a crisp white button-down shirt, matching navy dress trousers, polished black leather dress shoes, a slim leather-strap wristwatch and a name badge on a lanyard.',
  is_favorite: true,
  created_at: new Date().toISOString(),
};

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const locationId = body.location_id || null;
    const locationName = body.location_name || 'VGC Realty';
    const realtyName = body.realty_name || 'VGC Realty';

    const ownerEmail = String(user.email || '').toLowerCase();
    const now = new Date();

    // ── 1. An existing realtor on this account is reused ─────────────────────
    const owned = await base44.asServiceRole.entities.Character.filter(
      { owner_email: ownerEmail, status: 'active' },
      '-created_date',
      200
    ).catch(() => []);

    const alive = (owned || []).filter(
      (c) => c && !['deceased', 'deleted', 'soft_deleted', 'merged'].includes(c.status)
        && c.life_status !== 'deceased'
    );

    const candidate = alive.find((c) => {
      if (!isRealtorOccupation(c.occupation)) return false;
      if (c.is_temporary_npc) {
        const expires = c.temporary_npc_expires_at ? Date.parse(c.temporary_npc_expires_at) : NaN;
        if (!Number.isNaN(expires) && expires <= now.getTime()) return false;
      }
      return true;
    });

    if (candidate) {
      // They are already the account's realtor — the same name, face and outfit.
      if (locationId && candidate.resolved_current_location_id !== locationId
        && !candidate.is_temporary_npc) {
        // A permanent realtor who has gone elsewhere stays where they are; the tour still
        // runs with them present as the account's realtor.
      }
      return Response.json({
        success: true,
        reused: true,
        realtor: candidate,
        expires_at: candidate.temporary_npc_expires_at || null,
        is_temporary: !!candidate.is_temporary_npc,
      });
    }

    // ── 2. No realtor yet: create one with the established temporary NPC lifecycle ──
    const name = nameForAccount(ownerEmail);

    let avatarUrl = null;
    try {
      const image = await base44.asServiceRole.integrations.Core.GenerateImage({
        prompt: `Photorealistic candid portrait photograph of a professional real estate agent, head and shoulders: a person in their thirties or forties wearing ${REALTOR_OUTFIT.full_description}. Warm, approachable, confident expression, natural indoor light, neutral office background, sharp focus on the face, no text, no watermark, no illustration.`,
      });
      avatarUrl = image?.url || null;
    } catch (imgErr) {
      console.error('[ensureRealtor] avatar generation failed:', imgErr.message);
    }

    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    const realtor = await base44.asServiceRole.entities.Character.create({
      name,
      primary_name: name,
      display_name: name,
      full_name: name,

      owner_email: ownerEmail,
      owner_user_id: user.id,
      data_scope: 'private_user',
      created_by_role: 'user',
      visibility_scope: 'shared_npc',

      character_type: 'npc_fictitious',
      status: 'active',
      life_status: 'alive',

      age: 41,
      gender: 'non-binary',
      occupation: REALTOR_OCCUPATION,
      archetype: 'patient property specialist',
      personality_summary: `A real estate agent who shows apartments and homes for ${realtyName}. Knows every property they have shown room by room, answers questions plainly, and never oversells a place. Warm, unhurried, and honest about what a property actually has.`,
      communication_style: 'Calm, specific and reassuring. Describes rooms in concrete detail and answers what was asked without a sales pitch.',
      background_story: `Has worked in residential real estate long enough to know what people actually need from a home. Joined ${realtyName} to represent its rentals and listings.`,
      current_situation: `Working at ${realtyName}, showing available apartments and homes to prospective residents.`,
      profile_summary: `Realtor at ${realtyName}. Shows available apartments and homes, tours them room by room, and helps people move in.`,

      appearance_notes: `Professional real estate agent wearing ${REALTOR_OUTFIT.full_description}.`,
      avatar_description_text: `Professional real estate agent wearing ${REALTOR_OUTFIT.full_description}.`,
      avatar_generation_prompt: `Professional real estate agent wearing ${REALTOR_OUTFIT.full_description}.`,
      avatar_url: avatarUrl,
      image_avatar_url: avatarUrl,
      reference_image_urls: avatarUrl ? [avatarUrl] : [],

      // One persistent outfit for the whole presence — the existing outfit resolver reads
      // current_outfit when rotation is off, and the outfit is in their own closet.
      character_closet: [REALTOR_OUTFIT],
      current_outfit: { ...REALTOR_OUTFIT },
      outfit_rotation_enabled: false,

      resolved_current_location_id: locationId,
      resolved_current_location_name: locationName,
      resolved_location_type: 'visit',
      resolved_presence_status: 'at_work',
      resolved_source_reason: 'realtor_assigned',
      resolved_last_updated_at: now.toISOString(),
      current_home_location_id: locationId,
      location_status: 'at_location',
      location_visibility_state: 'visible',
      travel_status: 'not_traveling',
      presence_state: 'home',
      last_location_update_time: now.toISOString(),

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

      user_respect_level: 50,
      friendship_level: 30,
      trust_level: 40,
      romantic_level: 0,
      attraction_level: 0,
      chosen_family_level: 0,
    });

    console.log(`[ensureRealtor] created realtor "${name}" (${realtor.id}) for ${ownerEmail}, expires ${expiresAt}`);

    return Response.json({
      success: true,
      reused: false,
      realtor,
      expires_at: expiresAt,
      is_temporary: true,
    });
  } catch (error) {
    console.error('[ensureRealtor]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});