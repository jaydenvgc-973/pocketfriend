import { base44 } from '@/api/base44Client';

/**
 * savedDecoration — the room a place actually has.
 *
 * Once an authorized person saves a design into a space, that design IS the room. Scene
 * imagery is composed to show the room that exists, so it may not quietly redesign it,
 * replace its furniture or fall back to a generic version of the same kind of room.
 *
 * This only reads. Nothing here creates or changes a decoration.
 */

const ZONE_PREFIX = 'zone:';

export async function loadSavedDecoration(locationId, zoneName) {
  if (!locationId) return null;
  try {
    const records = await base44.entities.SpaceDecoration.filter({ location_id: locationId }, '-committed_at', 10);
    if (!records || records.length === 0) return null;
    if (zoneName) {
      const exact = records.find((r) => r.space_id === `${ZONE_PREFIX}${zoneName}` || r.space_name === zoneName);
      if (exact) return exact;
    }
    // A property with a single decorated space uses it; several undecorated-for-this-room
    // spaces are not guessed at, so the room keeps its own reference imagery.
    return records.length === 1 ? records[0] : null;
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