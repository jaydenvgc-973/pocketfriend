// ═══════════════════════════════════════════════════════════════════════════
// PRESENCE SPACE AUTHORITY — where a person physically is, and what that means
// ═══════════════════════════════════════════════════════════════════════════
// Two rules that belong together, both about the SAME committed presence record:
//
//   1. The place a committed presence names is loaded by ID when the lists the caller
//      happened to read did not include it. An incomplete list is never evidence that a
//      place does not exist — treating it as absence let the default home base replace a
//      movement that had already been legitimately committed.
//
//   2. Living in a World does not make every internal place inside it their home. A
//      resident of a World standing in a clinic, restaurant or business inside that same
//      World is VISITING it. Their residence is where they are out from, and their
//      residential assignment is never changed by being there.
//
// Neither rule moves anybody: they only make the resolution read the identity the record
// already carries. Nothing here invents a place, a household or a destination.

/**
 * Whether a recorded presence space is the person's OWN residence inside this property.
 *
 * Spaces use the app's existing identifiers: a residential unit's unit_id, a business's
 * 'workspace:<workplace_id>', a communal space's 'communal:<environment_id>', or a room of
 * the property itself. A business or a communal space they do not live in is not their
 * residence, and neither is another household's unit.
 */
export function isOwnResidenceSpace(location, spaceId, characterId) {
  if (!spaceId) return true;
  const id = String(spaceId);

  // A BUSINESS IS NEVER A RESIDENCE, and that is established by the identifier alone.
  // It must never depend on the place record having loaded: a read that did not complete
  // is not evidence that a clinic is somebody's home.
  if (id.startsWith('workspace:')) return false;

  // Everything below needs the place record to distinguish their own residence from
  // another household's space. Without it nothing is claimed either way.
  if (!location) return true;

  if (id.startsWith('communal:')) {
    const envId = id.slice('communal:'.length);
    const env = (location.environments || []).find((e) => String(e?.id) === envId);
    if (!env) return false;
    return env.type === 'residential' && (env.occupant_character_ids || []).includes(characterId);
  }

  const unit = (location.residential_units || []).find((u) => String(u?.unit_id) === id);
  if (unit) return (unit.occupant_character_ids || []).includes(characterId);

  return true;
}

/**
 * WHERE A PERSON PHYSICALLY IS OUTRANKS A STATUS LABEL.
 *
 * A recorded presence space is the app's own statement of the exact place someone is
 * standing in, written by the movement that put them there and released only by the next
 * real movement. A status label can be rewritten by other legitimate pathways; the space
 * identity cannot be invented. So the committed location and its space decide the
 * resolution, and a label that says "home" while the record places them in a business, a
 * communal space or another household's unit does not send them home.
 *
 * Returns the corrected resolution, or null when nothing here applies: no recorded space,
 * a space belonging to a different place, a rest/work/school/confinement state (those are
 * resolved earlier and are never touched here), or their own residence, where they really
 * are home.
 *
 * The parent location is never changed — only the presence status and its type — so a
 * World stays the parent, the internal space stays where they physically are, and their
 * residence remains where they are out from.
 */
export function resolveInternalSpaceVisit({ character, locationMap }) {
  const homeId = character?.current_home_location_id || character?.home_location_id || null;
  const locId = character?.resolved_current_location_id || null;
  if (!homeId || !locId || locId === 'rabbit_hole') return null;

  const spaceId = character?.presence_space_id || null;
  const spaceLocId = character?.presence_space_location_id || null;
  if (!spaceId || spaceLocId !== locId) return null;

  // Only a placement that could legitimately be a visit is corrected here. A committed
  // work, school, rest, medical or custody state is never rewritten by this rule.
  const status = String(character.resolved_presence_status || '');
  if (status && status !== 'visiting' && status !== 'home') return null;

  const location = locationMap?.[locId] || null;
  // A business is recognised from its own identifier, so it resolves even when the place
  // record could not be read. Any other space needs that record to say whether it is their
  // residence, and without it nothing is asserted.
  const isWorkspace = String(spaceId).startsWith('workspace:');
  if (!isWorkspace && !location) return null;

  const atHomeLocation = locId === homeId;
  if (atHomeLocation && isOwnResidenceSpace(location, spaceId, character.id)) return null;

  return {
    resolved_current_location_id: locId,
    resolved_current_location_name: location?.name || character.resolved_current_location_name || 'Visiting',
    resolved_location_type: 'visit',
    resolved_presence_status: 'visiting',
    resolved_source_reason: character.resolved_source_reason || 'internal_space_visit',
  };
}

/**
 * THE PLACE THE CHARACTER IS ALREADY IN.
 *
 * Loads by ID any location a committed presence already names that the caller's lists did
 * not include — the resolved location itself and the location its recorded space belongs
 * to. Reachability is the same rule a requested destination follows: a place shared with
 * this account, or its own record. A place private to another account stays out.
 */
export async function loadCommittedPresenceLocations({ base44, character, locationMap, ownerEmail }) {
  const missing = [...new Set(
    [character?.resolved_current_location_id, character?.presence_space_location_id]
      .filter((v) => v && v !== 'rabbit_hole' && !locationMap[v])
  )];
  for (const locId of missing) {
    try {
      const rows = await base44.asServiceRole.entities.LocationReference.filter({ id: locId });
      const row = rows?.[0] || null;
      if (row && (row.scope === 'shared' || row.owner_email === ownerEmail)) {
        locationMap[locId] = row;
      }
    } catch (_) {
      // A read that cannot complete is not evidence the place is absent. The stored
      // name remains the fallback, exactly as before.
    }
  }
  return locationMap;
}