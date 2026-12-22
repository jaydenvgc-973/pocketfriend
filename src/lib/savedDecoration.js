import { base44 } from '@/api/base44Client';

/**
 * savedDecoration — the room a place actually has.
 *
 * Once an authorized person saves a design into a space, that design IS that space. Scene
 * imagery is composed to show the room that exists, so it may not quietly redesign it,
 * replace its furniture or fall back to a generic version of the same kind of room.
 *
 * A decoration belongs to the exact space it was saved for. A decorated living room is not
 * the bedroom: an undecorated room keeps its own appearance rather than borrowing another
 * room's furniture merely because that room is the only one decorated in the property.
 *
 * This only reads. Nothing here creates or changes a decoration.
 */

const ZONE_PREFIX = 'zone:';
export const LOCATION_SPACE = 'location';

/** The room name a space id refers to, or null for a unit, a business or the place itself. */
export function zoneNameFromSpaceId(spaceId) {
  if (!spaceId) return null;
  if (spaceId.startsWith(ZONE_PREFIX)) return spaceId.slice(ZONE_PREFIX.length);
  const marker = spaceId.indexOf(`::${ZONE_PREFIX}`);
  if (marker >= 0) return spaceId.slice(marker + ZONE_PREFIX.length + 2);
  return null;
}

/**
 * The decoration saved for one exact space. No guessing and no fallback to another room:
 * an exact space id, or nothing.
 */
export async function decorationForSpace(locationId, spaceId) {
  if (!locationId || !spaceId) return null;
  try {
    const records = await base44.entities.SpaceDecoration.filter({ location_id: locationId }, '-committed_at', 20);
    return (records || []).find((r) => r.space_id === spaceId) || null;
  } catch {
    return null;
  }
}

/**
 * The decoration that governs a room while scene imagery is composed.
 *
 * With a room name, only that room's own decoration applies. Two different rooms of one
 * property may both be called "Living Room"; when that is ambiguous the room is left alone
 * rather than given another room's furniture. With no room name, the place's own
 * location-level decoration applies.
 */
export async function loadSavedDecoration(locationId, zoneName) {
  if (!locationId) return null;
  try {
    const records = await base44.entities.SpaceDecoration.filter({ location_id: locationId }, '-committed_at', 20);
    if (!records || records.length === 0) return null;

    if (!zoneName) {
      return records.find((r) => r.space_id === LOCATION_SPACE) || null;
    }

    // The room is identified by the space id itself, so a room saved as part of a residence
    // ("<unit>::zone:Living Room") is found by the same name a scene reports ("Living Room").
    const named = records.filter((r) => zoneNameFromSpaceId(r.space_id) === zoneName);
    return named.length === 1 ? named[0] : null;
  } catch {
    return null;
  }
}

/**
 * The instruction that keeps a picture of this room faithful to the room that exists.
 * Empty when the space has no saved decoration — an undecorated room is not constrained.
 */
export function buildSavedDecorationNote(decoration) {
  if (!decoration || !Array.isArray(decoration.layers) || decoration.layers.length === 0) return '';

  const counts = {};
  decoration.layers.forEach((l) => {
    const type = String(l.item_type || '').replace(/_/g, ' ');
    if (!type) return;
    counts[type] = (counts[type] || 0) + 1;
  });
  const furniture = Object.entries(counts)
    .map(([type, count]) => (count > 1 ? `${count} ${type}s` : type))
    .join(', ');
  const colors = (decoration.palette || []).filter(Boolean).slice(0, 4).join(', ');

  return `THIS ROOM IS ALREADY DECORATED — keep it exactly as it is. Its furnishings are: ${furniture}.${colors ? ` Its finishes are: ${colors}.` : ''}${decoration.style ? ` Its direction is ${String(decoration.style).replace(/_/g, ' ')}.` : ''} These pieces stay where they are: do not add, remove, replace, restyle or rearrange the room's furniture, and never render a generic version of this kind of room in its place.`;
}