import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * moveCharacterWithinSpace
 *
 * ONE PERSON STEPS INTO A DIFFERENT ROOM OF THE PLACE THEY ARE ALREADY STANDING IN.
 *
 * This is not a journey and not a new presence state. It records only the space the person is
 * physically in — the same three fields an internal move has always written — and nothing else:
 *
 *   • the committed location, its classification and its reason are left exactly as they are;
 *   • pending scheduled relocations, future obligations, existing commitments, travel fields and
 *     stay locks are never touched;
 *   • no presence classification is assigned here. Existing presence rules remain authoritative.
 *
 * It also refuses to move anyone who is not actually here: a person whose committed presence is
 * somewhere else, or who is on their way somewhere, is never pulled back by this call. Their own
 * departure stands.
 *
 * The roster read is the same user-scoped basis the app's movement writer already uses, so no
 * new permission is introduced.
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { characterId, locationId, spaceId } = body || {};
    if (!characterId || !locationId) {
      return Response.json({ error: 'characterId and locationId are required' }, { status: 400 });
    }

    const roster = await base44.entities.Character.list(null, 500);
    const character = (roster || []).find((c) => c.id === characterId) || null;
    if (!character) return Response.json({ error: 'Character not found' }, { status: 404 });

    // A dead character is not placed anywhere.
    if (character.life_status === 'deceased' || character.status === 'deceased') {
      return Response.json({ moved: false, reason: 'deceased' });
    }

    // ONLY SOMEONE WHO IS HERE IS BROUGHT ALONG. Their committed presence is the authority: a
    // person who has gone somewhere else, or is travelling, keeps their own departure.
    const committed = character.resolved_current_location_id || null;
    const traveling = !!character.travel_status && character.travel_status !== 'not_traveling';
    if (!committed || committed !== locationId || traveling) {
      return Response.json({ moved: false, reason: 'not_present' });
    }

    const locations = await base44.entities.LocationReference.list(null, 500);
    const location = (locations || []).find((l) => l.id === locationId) || null;
    if (!location) return Response.json({ error: 'Location not found' }, { status: 404 });

    // The space's own name, read from the records Places already keeps. An identifier with no
    // name is kept verbatim rather than renamed or dropped.
    const space = spaceId ? String(spaceId) : null;
    let spaceName = null;
    if (space) {
      if (space.startsWith('zone:')) spaceName = space.slice('zone:'.length) || null;
      else if (space.startsWith('workspace:')) spaceName = (location.workplaces || []).find((w) => w.workplace_id === space.slice('workspace:'.length))?.name || null;
      else if (space.startsWith('communal:')) spaceName = (location.environments || []).find((e) => e.id === space.slice('communal:'.length))?.name || null;
      else spaceName = (location.residential_units || []).find((u) => u.unit_id === space)?.unit_name || null;
    }

    // The only write: where this person is standing inside the place they are already in.
    await base44.entities.Character.update(character.id, {
      presence_space_id: space,
      presence_space_name: space ? spaceName : null,
      presence_space_location_id: space ? location.id : null,
    });

    // Read back for evidence. The write is committed either way; a lagging read never cancels it.
    const verified = await base44.entities.Character.get(character.id).catch(() => null);
    return Response.json({
      moved: true,
      character_id: character.id,
      character_name: character.name,
      location_id: location.id,
      space_id: space,
      space_name: spaceName,
      write_confirmed: (verified?.presence_space_id || null) === space,
    });
  } catch (error) {
    if (error.status === 429) {
      const { headers } = error.originalError?.response ?? error.response ?? error;
      return Response.json({ error: error.message }, { status: 429, headers: { 'Retry-After': headers?.get?.('retry-after') ?? '60' } });
    }
    return Response.json({ error: error.message }, { status: 500 });
  }
});