/**
 * instantImageSpace — the specific space a character occupies right now, inside a property.
 *
 * A property keeps its own zones, but a person is never "the building": while at work they are
 * in ONE business inside it, and otherwise in ONE residence inside it. That space already exists
 * on the record (workplaces[] / residential_units[] / environments[]) with its own room names and,
 * where the user supplied them, its own photographs. It is read, never inferred from a name.
 *
 * Read-only. It never writes, creates or guesses a space.
 */

const norm = (value) => String(value || '').trim().toLowerCase();

export function resolveInstantSpace(locRecord, character, presenceStatus) {
  if (!locRecord || !character?.id) return null;
  const status = presenceStatus || character.resolved_presence_status || null;

  // ── AT WORK: the business inside the property that actually employs this character ──
  if (status === 'at_work') {
    const workplace = (locRecord.workplaces || []).find(w =>
      (w.worker_character_ids || []).includes(character.id)
    );
    if (workplace) {
      return {
        kind: 'workplace',
        name: workplace.name || null,
        zones: (workplace.zone_names || []).filter(Boolean),
        images: (workplace.zone_images || []).map(z => z?.url).filter(Boolean),
      };
    }
  }

  // ── OTHERWISE: the residence inside the property this character occupies ──
  const unit = (locRecord.residential_units || []).find(u =>
    (u.occupant_character_ids || []).includes(character.id)
  );
  const env = unit
    ? null
    : (locRecord.environments || []).find(e =>
        e?.type === 'residential' && (e.occupant_character_ids || []).includes(character.id)
      );
  const space = unit || env;
  if (!space) return null;

  return {
    kind: 'residence',
    name: space.unit_name || space.name || null,
    zones: (space.zone_names || []).filter(Boolean),
    images: (space.zone_images || []).map(z => z?.url).filter(Boolean),
  };
}

/**
 * The room inside that space the prompt itself names, longest name first so "Bedroom 2"
 * beats "Bedroom". Returns null when the prompt names no room of this space.
 */
export function matchSpaceZone(space, promptLower) {
  const zones = (space?.zones || []).filter(Boolean);
  if (!zones.length) return null;
  const prompt = String(promptLower || '');
  const sorted = [...zones].sort((a, b) => b.length - a.length);
  return sorted.find(z => {
    const zn = norm(z);
    if (!zn || zn.length < 3) return false;
    const escaped = zn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(prompt);
  }) || null;
}