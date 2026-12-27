/**
 * THE ONE WRITER FOR AN AUTONOMOUS MOVE.
 *
 * active_created_character autonomous travel does NOT use TravelSession records, transit
 * phases, ETAs, or cross-function arrival completion. Characters move immediately: write the
 * destination, then begin need fulfilment and dwell.
 *
 * The write goes through the sole canonical writer — enforceCharacterLocationPresence — and
 * the AUTHORITY'S OWN ANSWER decides whether a move happened. A refused, redirected, deferred
 * or failed commit is not a move: reporting one would claim a presence the character does not
 * have, and every arrival-dependent consequence (activity, benefits, purchases) would be built
 * on a place they never reached.
 *
 * Returns true only when the authority accepted the requested arrival.
 */
export async function writeCharacterToDestination(base44, char, destLocationId, destLocationName, {
  resolvedPresenceStatus = 'visiting',
  resolvedLocationType = 'visit',
  resolvedSourceReason = 'autonomous_needs',
  nowET,
  spaceId = null,
  spaceName = null,
  requestedLocationName = null,
}) {
  // Route through the sole canonical writer — do NOT write canonical fields directly.
  try {
    const authority = await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', {
      character_id: char.id,
      owner_email: char.owner_email,
      requested_presence_status: resolvedPresenceStatus,
      requested_location_id: destLocationId,
      // A rabbit hole has no built record to read a name from, so the destination name the
      // move established travels with it — presence, cards, narratives and imagery keep it.
      requested_location_name: requestedLocationName || null,
      requested_location_type: resolvedLocationType,
      requested_source_reason: resolvedSourceReason,
      requested_relocation: true,
      requested_timestamp: nowET.toISOString(),
      // The exact space entered travels with the move, so an outing inside a World is a
      // real arrival in the business or public space instead of a status change on the
      // World's shared id. Without one the authority releases the previous place's space.
      requested_space_id: spaceId || null,
      requested_space_name: spaceName || null,
      // A move that names no space is a move to the place itself — a residence, a school,
      // a standalone venue — so the space it left is released rather than carried along.
      requested_clear_space: !spaceId,
    });
    const disposition = authority?.data?.disposition || null;
    if (disposition !== 'accepted') {
      console.warn(`[autonomousMovement] ${char.name} → ${destLocationName}: NOT committed — authority answered "${disposition || 'no answer'}"`);
      return false;
    }
  } catch (invokeErr) {
    console.warn(`[autonomousMovement] Authority invoke failed for ${char.name} → ${destLocationName}: ${invokeErr.message}`);
    return false;
  }
  // Clear noncanonical travel fields (this caller owns these — not canonical presence)
  try {
    await base44.asServiceRole.entities.Character.update(char.id, {
      travel_status: 'not_traveling',
      travel_destination_location_id: null,
      traveling_to_location_id: null,
      traveling_to_location_name: null,
    });
  } catch { /* non-fatal */ }
  return true;
}