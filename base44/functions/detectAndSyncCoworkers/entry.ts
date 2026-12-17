import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

/**
 * detectAndSyncCoworkers — who actually works where.
 *
 * A World (or a standalone property) that contains several businesses is not itself a
 * shared workplace: its people share an address, not an employer. Employment is the
 * establishment that actually claims the person — the workplace inside the property whose
 * worker roster contains them, or the standalone location's own roster when it has no
 * workplaces. Grouping by a location id alone labeled everyone in a World as co-workers,
 * which is the defect this corrects.
 *
 * Classmates follow their actual enrollment: two people studying at the same institution
 * are classmates without having to share a program or a classroom.
 *
 * Nothing here invents familiarity, a friendship or a shared experience, and nothing here
 * erases what already exists: a pairing that is not a co-worker relationship keeps its
 * meters, history and description — only an inaccurate Co-worker designation is corrected.
 */

const MAX_EMPLOYEES = 6;
const COWORKER_LABEL = /^co[\s-]?worker$/i;

const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));

function claimsAtWorkplace(location, characterId) {
  if (!Array.isArray(location?.workplaces)) return null;
  return location.workplaces.find(
    (w) => w?.workplace_id && w?.name && (w.worker_character_ids || []).includes(characterId)
  ) || null;
}

function claimsAtLocation(location, characterId) {
  if (!location) return false;
  if (location.worker_shifts?.[characterId]) return true;
  if ((location.worker_character_ids || []).includes(characterId)) return true;
  return false;
}

/** The one establishment that actually employs this person, or null. */
function employerFor(character, locationById) {
  const ids = [character.occupation_location_id, character.current_work_location_id].filter(Boolean);
  for (const id of ids) {
    const location = locationById.get(id);
    if (!location) continue;
    const workplace = claimsAtWorkplace(location, character.id);
    if (workplace) {
      return {
        key: `${location.id}::${workplace.workplace_id}`,
        locationId: location.id,
        locationName: location.name,
        workplaceId: workplace.workplace_id,
        workplaceName: workplace.name,
      };
    }
    // A property that keeps its employment in its businesses never employs anyone itself.
    const hasWorkplaces = Array.isArray(location.workplaces) && location.workplaces.some((w) => w?.workplace_id);
    if (hasWorkplaces) continue;
    if (claimsAtLocation(location, character.id)) {
      return {
        key: `${location.id}::__location__`,
        locationId: location.id,
        locationName: location.name,
        workplaceId: null,
        workplaceName: null,
      };
    }
  }
  return null;
}

const relationOf = (character, targetId) =>
  (character.fictional_relationships || []).find((r) => r?.related_character_id === targetId) || null;

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const characters = await base44.asServiceRole.entities.Character.filter(
      { status: 'active' }, null, 2000
    ).catch(() => []);

    const locationIds = [...new Set(characters.flatMap((c) => [
      c.occupation_location_id, c.current_work_location_id,
    ]).filter(Boolean))];

    const locationById = new Map();
    for (let i = 0; i < locationIds.length; i += 6) {
      const batch = locationIds.slice(i, i + 6);
      const found = await Promise.allSettled(batch.map((id) =>
        base44.asServiceRole.entities.LocationReference.filter({ id }, null, 1)
      ));
      found.forEach((res) => {
        if (res.status === 'fulfilled' && res.value?.[0]) {
          locationById.set(res.value[0].id, res.value[0]);
        }
      });
    }

    const employer = new Map();
    characters.forEach((c) => employer.set(c.id, employerFor(c, locationById)));

    // ── Groups: one per actual establishment ────────────────────────────────
    const groups = new Map();
    characters.forEach((c) => {
      const job = employer.get(c.id);
      if (!job) return;
      if (c.is_test_character === true || c.diagnostic_only === true) return;
      if (!groups.has(job.key)) groups.set(job.key, { job, people: [] });
      groups.get(job.key).people.push(c);
    });

    // ── Classmates: one group per institution actually attended ─────────────
    const schoolGroups = new Map();
    characters.forEach((c) => {
      const schoolId = c.education_location_id || c.current_school_location_id;
      if (!schoolId) return;
      if (c.student_status && c.student_status !== 'enrolled') return;
      if (c.is_test_character === true || c.diagnostic_only === true) return;
      if (!schoolGroups.has(schoolId)) schoolGroups.set(schoolId, []);
      schoolGroups.get(schoolId).push(c);
    });

    let coworkerPairs = 0;
    let classmatePairs = 0;
    const corrections = [];

    // One working copy of every relationship array for this run. Each write updates the
    // copy, so an addition made for one pairing is never discarded by the next pairing.
    const relsById = new Map(characters.map((c) => [c.id, [...(c.fictional_relationships || [])]]));

    // ── Write coworker / classmate designations on both sides of each pair ──
    const writeRelationship = async (source, target, { type, job, seed }) => {
      const relationships = [...(relsById.get(source.id) || [])];
      const index = relationships.findIndex((r) => r?.related_character_id === target.id);
      const existing = index === -1 ? null : relationships[index];
      const now = new Date().toISOString();

      if (existing) {
        const patch = { ...existing };
        let changed = false;
        // An existing relationship keeps its own designation unless it is only an
        // employment designation that this establishment now actually supports.
        const current = String(existing.relationship_type || '');
        const employmentOnly = current === '' || COWORKER_LABEL.test(current) || /^classmate$/i.test(current);
        if (employmentOnly && !COWORKER_LABEL.test(type === 'classmate' ? current : '') && current.toLowerCase() !== type.toLowerCase()) {
          patch.relationship_type = type;
          changed = true;
        }
        if (job?.workplaceId && !(patch.shared_workplace_ids || []).includes(job.workplaceId)) {
          patch.shared_workplace_ids = [...(patch.shared_workplace_ids || []), job.workplaceId];
          patch.work_location_id = job.locationId;
          patch.work_location_name = job.workplaceName || job.locationName;
          changed = true;
        }
        if (!changed) return false;
        relationships[index] = { ...patch, updated_at: now };
      } else {
        relationships.push({
          related_character_id: target.id,
          person_name: target.name,
          relationship_type: type,
          description: type === 'Classmate'
            ? `We are both students at ${job?.locationName || 'the same school'}.`
            : `We work together at ${job?.workplaceName || job?.locationName || 'the same place'}.`,
          friendship_level: seed.friendship_level,
          trust_level: seed.trust_level,
          respect_level: seed.respect_level,
          attraction_level: 0,
          tension_level: 0,
          romantic_level: 0,
          chosen_family_level: 0,
          ...(job?.workplaceId ? { shared_workplace_ids: [job.workplaceId], work_location_id: job.locationId, work_location_name: job.workplaceName } : {}),
          avatar_url: target.avatar_url || null,
          created_at: now,
        });
      }
      await base44.asServiceRole.entities.Character.update(source.id, { fictional_relationships: relationships });
      relsById.set(source.id, relationships);
      return true;
    };

    for (const { job, people } of groups.values()) {
      if (people.length < 2) continue;
      const roster = people.slice(0, MAX_EMPLOYEES + 1);
      for (let i = 0; i < roster.length; i += 1) {
        for (let j = i + 1; j < roster.length; j += 1) {
          const a = roster[i];
          const b = roster[j];
          const daysA = new Set(a.work_days || []);
          const sharesDay = (b.work_days || []).some((d) => daysA.has(d));
          if (!sharesDay) continue;
          await writeRelationship(a, b, { type: 'Co-worker', job, seed: { friendship_level: 35, trust_level: 35, respect_level: 50 } });
          await writeRelationship(b, a, { type: 'Co-worker', job, seed: { friendship_level: 35, trust_level: 35, respect_level: 50 } });
          coworkerPairs += 1;
        }
      }
    }

    for (const [schoolId, people] of schoolGroups.entries()) {
      if (people.length < 2) continue;
      const roster = people.slice(0, 12);
      const location = locationById.get(schoolId) || null;
      const job = { locationId: schoolId, locationName: location?.name || 'the same school', workplaceId: null };
      for (let i = 0; i < roster.length; i += 1) {
        for (let j = i + 1; j < roster.length; j += 1) {
          const a = roster[i];
          const b = roster[j];
          const created = await writeRelationship(a, b, { type: 'Classmate', job, seed: { friendship_level: 35, trust_level: 35, respect_level: 50 } });
          const createdBack = await writeRelationship(b, a, { type: 'Classmate', job, seed: { friendship_level: 35, trust_level: 35, respect_level: 50 } });
          if (created || createdBack) classmatePairs += 1;
        }
      }
    }

    // ── Correct an inaccurate Co-worker designation ─────────────────────────
    // Only the designation changes. Meters, history, description and memories stay.
    for (const source of characters) {
      const relationships = [...(relsById.get(source.id) || [])];
      const wrong = relationships.filter((r) => {
        if (!COWORKER_LABEL.test(String(r?.relationship_type || ''))) return false;
        const target = r?.related_character_id ? characters.find((c) => c.id === r.related_character_id) : null;
        if (!target) return false;
        const jobA = employer.get(source.id);
        const jobB = employer.get(target.id);
        if (jobA && jobB) return jobA.key !== jobB.key;
        return true;
      });
      if (wrong.length === 0) continue;
      const wrongIds = new Set(wrong.map((r) => r.related_character_id));
      const patched = relationships.map((r) => (
        wrongIds.has(r?.related_character_id)
          ? { ...r, relationship_type: 'Contact', updated_at: new Date().toISOString() }
          : r
      ));
      await base44.asServiceRole.entities.Character.update(source.id, { fictional_relationships: patched });
      relsById.set(source.id, patched);
      corrections.push({ character: source.name, corrected: wrong.length });
    }

    return Response.json({
      success: true,
      establishments: groups.size,
      institutions: schoolGroups.size,
      coworker_pairs: coworkerPairs,
      classmate_pairs: classmatePairs,
      coworker_designations_corrected: corrections,
      employees_checked: num(characters.length, 0),
      max_employees_per_workspace: MAX_EMPLOYEES,
      clamp_check: clamp(100),
    });
  } catch (error) {
    console.error('[detectAndSyncCoworkers]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});