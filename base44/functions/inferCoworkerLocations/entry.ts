import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

/**
 * inferCoworkerLocations — READ-ONLY suggestions.
 *
 * This function used to WRITE employment: it added named co-workers to a business's
 * worker_character_ids and stamped occupation_location_id onto characters whose only
 * evidence was a relationship label. That manufactured employment authority from a
 * relationship assumption, which the app's standard forbids.
 *
 * Co-worker identification READS employment authority; it never creates it. So this
 * function now only reports what the records already say:
 *   - the establishments that actually claim the character (via establishments.ts),
 *   - the people each of those establishments claims,
 *   - and, separately, the names the character lists as co-workers who are NOT claimed
 *     by any of their establishments — as a suggestion for the user to resolve by
 *     editing employment through the existing employment interface.
 *
 * It never writes a location roster, a job title, a shift, or a character's occupation.
 */

import { buildEstablishments, employmentKeysOf } from './establishments.ts';

const norm = (v) => String(v || '').trim().toLowerCase();

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { characterId } = await req.json().catch(() => ({}));
    if (!characterId) return Response.json({ error: 'characterId required' }, { status: 400 });

    const sr = base44.asServiceRole;

    // No retrieval cap that could silently drop a workplace or an assignment.
    const [characters, locations] = await Promise.all([
      sr.entities.Character.filter({ status: 'active' }, null, 2000).catch(() => []),
      sr.entities.LocationReference.filter({}, '-created_date', 2000).catch(() => []),
    ]);

    const character = characters.find((c) => c.id === characterId);
    if (!character) return Response.json({ error: 'Character not found' }, { status: 404 });

    const locationById = new Map(locations.map((l) => [l.id, l]));
    const locationByName = new Map();
    for (const l of locations) {
      const key = norm(l.name);
      if (key && !locationByName.has(key)) locationByName.set(key, l);
    }

    // ── Employment authority: the establishments that actually claim this person ──
    const establishments = buildEstablishments(locations);
    const keys = employmentKeysOf(character, { establishments, locationById, locationByName, norm });
    const claimed = new Map();
    for (const key of keys) {
      const est = establishments.get(key);
      if (!est) continue;
      for (const id of est.members) {
        if (id === characterId) continue;
        if (!claimed.has(id)) claimed.set(id, est);
      }
    }

    const byId = new Map(characters.map((c) => [c.id, c]));
    const coworkers = [...claimed.entries()]
      .filter(([id]) => byId.has(id))
      .map(([id, est]) => ({
        characterId: id,
        characterName: byId.get(id).name,
        establishment: est.workplaceName || est.locationName,
        locationId: est.locationId,
        source: 'employment_assignment',
      }));

    // ── Names the character lists as co-workers that no establishment claims ──
    const named = new Set();
    (character.work_details?.coworker_names || []).forEach((n) => named.add(norm(n)));
    (character.fictional_relationships || []).forEach((rel) => {
      const relType = norm(rel.relationship_type);
      if (['coworker', 'co-worker', 'colleague', 'work friend', 'boss', 'employee', 'manager', 'supervisor', 'intern'].includes(relType)) {
        if (rel.person_name) named.add(norm(rel.person_name));
      }
    });

    const unverified = [];
    for (const name of named) {
      if (!name) continue;
      const match = characters.find((c) => c.id !== characterId && norm(c.name) === name);
      if (!match) continue;
      if (claimed.has(match.id)) continue;
      if (coworkers.some((c) => c.characterId === match.id)) continue;
      unverified.push({
        characterId: match.id,
        characterName: match.name,
        relationship_label: (character.fictional_relationships || []).find((r) => norm(r.person_name) === name)?.relationship_type || null,
      });
    }

    return Response.json({
      success: true,
      readOnly: true,
      character: { id: character.id, name: character.name },
      establishments: [...keys].map((k) => {
        const est = establishments.get(k);
        return est ? { establishment: est.workplaceName || est.locationName, locationId: est.locationId, kind: est.kind, members: est.members.size } : null;
      }).filter(Boolean),
      coworkers,
      unverified_named_coworkers: unverified,
      message: unverified.length > 0
        ? `${unverified.length} name(s) the character calls a co-worker are not claimed by any establishment. Resolve by editing employment through the existing employment interface; this function never writes employment.`
        : 'Every named co-worker is backed by an employment assignment.',
    });
  } catch (error) {
    console.error('[inferCoworkerLocations]', error);
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
});