import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// ── GATHERING ROOM SCENE IMAGE GENERATOR ──────────────────────────────────────
// Generates a dynamic scene image reflecting the Gathering Room and its CURRENT
// valid active occupants. Uses each occupant's actual avatar/reference image as
// a visual identity reference via GenerateImage's existing_image_urls parameter,
// preserving likeness — the generated scene depicts the actual people in the room,
// not generic substitutes.
//
// CRITICAL RULES:
// - The scene cast is the currently valid active Gathering Room participants.
// - Each occupant's actual avatar_url is passed as a reference image.
// - Participant types (user/character/AI/NPC) are NEVER included in the prompt.
// - The image generator receives only: display names (for scene context), reference
//   images (for likeness), and the room atmosphere description.
// - No participant-type metadata is exposed to the generator or inferable from the result.

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();
    const gatheringRoomId = body.gathering_room_id;

    if (!gatheringRoomId) {
      return Response.json({ error: 'Missing gathering_room_id' }, { status: 400 });
    }

    const now = new Date();

    // ── 1. LOAD ROOM ──
    const rooms = await base44.asServiceRole.entities.GatheringRoom.filter(
      { id: gatheringRoomId }, null, 1
    );
    const room = rooms[0];
    if (!room) return Response.json({ error: 'Room not found' }, { status: 404 });

    // ── 1.5. COOLDOWN: 5-minute minimum between automatic image refreshes ──────
    // Event-driven: generateGatheringRoomScene is called from admitToGatheringRoom
    // on participant entry. This cooldown prevents generation spam when multiple
    // participants arrive within 5 minutes. The first qualifying entry generates;
    // subsequent entries within the cooldown are skipped. After 5 minutes elapse,
    // the next qualifying participant-entry event may refresh the image.
    // No polling — this check only runs when the function is invoked.
    const FIVE_MIN_MS = 5 * 60 * 1000;
    if (room.scene_image_updated_at) {
      const lastUpdateMs = new Date(room.scene_image_updated_at).getTime();
      if (now.getTime() - lastUpdateMs < FIVE_MIN_MS) {
        return Response.json({
          success: true,
          skipped: true,
          reason: 'cooldown',
          scene_image_url: room.scene_image_url,
        });
      }
    }

    // ── 2. LOAD VALID ACTIVE PARTICIPANTS (same validity rule as occupancy) ──
    const sessions = await base44.asServiceRole.entities.GatheringRoomSession.filter(
      { gathering_room_id: gatheringRoomId, status: 'active' },
      'started_at', 50
    );
    const validSessionIds = new Set(
      sessions
        .filter(s => new Date(s.expires_at).getTime() > now.getTime())
        .map(s => s.id)
    );

    const allParticipants = await base44.asServiceRole.entities.GatheringRoomParticipant.filter(
      { gathering_room_id: gatheringRoomId },
      'joined_at', 50
    );
    const validParticipants = allParticipants.filter(p => validSessionIds.has(p.session_id));

    // ── 3. RE-RESOLVE USER AVATARS FROM USER ENTITY ──
    // User-type participants may have null avatar_url if created before the avatar fix.
    // Re-resolve from the User entity (same source as getGatheringRoomParticipants).
    const userParticipantIds = validParticipants
      .filter(p => p.participant_type === 'user')
      .map(p => p.participant_id);

    const userAvatarMap = {};
    // Each participating user's OWN established world name, resolved from their own settings
    // record. Never the initiating account holder's name, and never a collective "the user".
    const userWorldNameMap = {};
    for (const uid of userParticipantIds) {
      try {
        const users = await base44.asServiceRole.entities.User.filter({ id: uid }, null, 1);
        const u = users[0];
        if (u) {
          const avatar = u.generated_avatar_urls?.[0] || u.reference_image_urls?.[0] || null;
          if (avatar) userAvatarMap[uid] = avatar;
          if (u.email) {
            const settings = await base44.asServiceRole.entities.UserSettings
              .filter({ owner_email: u.email }, null, 1)
              .catch(() => []);
            const worldName = settings?.[0]?.fictional_world_name?.trim();
            if (worldName) userWorldNameMap[uid] = worldName;
          }
        }
      } catch (_) {}
    }

    // ── 4. BUILD SANITIZED CAST ──
    // Each cast member is just: name + reference image. No type, no ownership.
    const cast = validParticipants.map(p => {
      let avatarUrl = p.avatar_url;
      let displayName = p.participant_name;
      if (p.participant_type === 'user') {
        if (userAvatarMap[p.participant_id]) avatarUrl = userAvatarMap[p.participant_id];
        // The user's own world name identifies them; the participant name is only a fallback.
        if (userWorldNameMap[p.participant_id]) displayName = userWorldNameMap[p.participant_id];
      }
      return {
        name: displayName,
        participant_id: p.participant_id,
        participant_type: p.participant_type,
        reference_image: avatarUrl,
      };
    }).filter(c => c.reference_image); // only include members with a usable reference image

    const occupantCount = cast.length;

    // ── 5. BUILD SCENE PROMPT ──
    // Describe the room atmosphere and the number of people. Do NOT include names
    // or type labels in the prompt text. The reference images handle likeness.
    const vibeWords = {
      quiet: 'calm, quiet, peaceful atmosphere with soft lighting',
      social: 'warm, social, inviting atmosphere with ambient lighting',
      energetic: 'lively, energetic atmosphere with vibrant lighting',
      mixed: 'mixed atmosphere with varied lighting zones',
    };
    const vibeDesc = vibeWords[room.vibe] || vibeWords.social;

    let prompt = `A wide-angle interior scene of "${room.name}", a shared social gathering space. `;
    if (room.description) {
      prompt += `${room.description}. `;
    }
    prompt += `${vibeDesc}. `;

    if (occupantCount > 0) {
      prompt += `The space has ${occupantCount} ${occupantCount === 1 ? 'person' : 'people'} present, `;
      prompt += `naturally gathered and engaged in casual social interaction. `;
      // ── INDIVIDUAL IDENTITY BINDING ──
      // Every depicted person — each user and each character — is bound to their OWN
      // established name and unique identifier, and to their OWN reference photograph.
      // Two people who share a first name, a skin tone or similar features are never
      // interchangeable: the identifier decides whose face, build and clothing these are,
      // not the name alone and not the order of the cast.
      prompt += `IDENTITY BINDING — each subject below is a different person, in this exact reference order:\n`;
      cast.forEach((c, i) => {
        prompt += `Subject ${i + 1} — "${c.name}" (ID: ${c.participant_id}): Image ${i + 1} is this person's own reference photograph. `;
        prompt += `ID ${c.participant_id} is the only authority for this subject's face, hair, skin tone, build and clothing. `;
        prompt += `Do not give this subject another subject's face, body, hair, skin tone or clothing. `;
        prompt += `Do not swap, blend or average identities between subjects.\n`;
      });
      prompt += `Every person present is one of the subjects above, matching their own reference photograph. `;
      prompt += `Do not substitute or invent different people. `;
      prompt += `A shared name, similar skin tone or similar features never makes two subjects interchangeable. `;
      prompt += `The people shown are relaxed and socializing together in this shared space. `;
    } else {
      prompt += `The space is currently empty, with seating and social areas ready for guests. `;
    }

    prompt += `Any background or ambient patrons visible in the scene should reflect a naturally diverse public social venue — a believable mix of skin tones, racial and ethnic appearances, hairstyles, body types, genders, and adult ages. Do not default to a single racial or ethnic appearance for background figures. The primary participants must match their reference photos exactly; this diversity instruction applies to ambient background figures only. `;
    prompt += `Photorealistic, cinematic composition, warm color palette, no text overlays, no captions.`;

    // ── 6. GENERATE IMAGE WITH REFERENCE IMAGES FOR LIKENESS ──
    // Pass each occupant's actual avatar as an existing_image_url so the generator
    // preserves their likeness. This is the same identity-preservation mechanism
    // used for established character imagery.
    const referenceImages = cast.map(c => c.reference_image);

    const generateParams = { prompt };
    if (referenceImages.length > 0) {
      generateParams.existing_image_urls = referenceImages;
    }

    const result = await base44.asServiceRole.integrations.Core.GenerateImage(generateParams);

    const imageUrl = result?.url || result?.file_url || null;
    if (!imageUrl) {
      return Response.json({ error: 'Image generation returned no URL' }, { status: 500 });
    }

    // ── 7. UPDATE ROOM SCENE IMAGE ──
    await base44.asServiceRole.entities.GatheringRoom.update(gatheringRoomId, {
      scene_image_url: imageUrl,
      scene_image_updated_at: now.toISOString(),
    });

    return Response.json({
      success: true,
      scene_image_url: imageUrl,
      occupant_count: occupantCount,
      cast_count: cast.length,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});