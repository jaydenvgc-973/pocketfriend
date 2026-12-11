import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    // Only authenticated users can create
    if (!user || !user.email) {
      return Response.json({ error: 'Unauthorized: User must be authenticated' }, { status: 401 });
    }

    const { characterData } = await req.json();

    if (!characterData?.name?.trim()) {
      return Response.json({ error: 'Character name is required' }, { status: 400 });
    }

    // PROSPECTIVE RELATIONSHIP INITIALIZATION
    // The authoritative distinction is the character's DEFAULT-CHARACTER designation, not how
    // many records exist. The user's initial default character keeps the established Friend
    // relationship; every other character begins as an Acquaintance and becomes a friend only
    // through real interaction. This decides the values written on the character being created
    // right now — no existing record is read for its values, changed or recalculated, and no
    // backfill is performed.
    const settingsList = await base44.entities.UserSettings
      .filter({ owner_email: user.email.toLowerCase() })
      .catch(() => []);
    const designatedDefaultId = settingsList?.[0]?.default_character_id || null;

    // Designated default (this creation carries is_default), or the account's very first
    // character while no default exists yet — that first one IS the initial default character.
    const isDesignatedDefault = characterData?.is_default === true;
    const existingCharacters = await base44.entities.Character.filter(
      { owner_email: user.email.toLowerCase() },
      '-created_date',
      1
    );
    const accountHasNoCharacter = !existingCharacters || existingCharacters.length === 0;
    const startsAsFriend = isDesignatedDefault || (accountHasNoCharacter && !designatedDefaultId);

    // STRICT: owner_email and owner_user_id always come from the authenticated session.
    // Never trust or use caller-supplied ownership fields.
    const dataToCreate = {
      ...characterData,
      owner_email: user.email.toLowerCase(),
      owner_user_id: user.id,
      // owner_email and owner_user_id are the only ownership fields — created_by is permanently forbidden
      ...(startsAsFriend ? {} : {
        friendship_level: 30,
        trust_level: 30,
        user_respect_level: 40,
        romantic_level: 0,
        attraction_level: 0,
        chosen_family_level: 0,
      }),
    };

    const character = await base44.entities.Character.create(dataToCreate);

    return Response.json({ success: true, character });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});