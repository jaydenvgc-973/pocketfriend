import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';
import { buildEstablishments, employmentKeysOf, workplacesOf } from './establishments.ts';

/**
 * detectAndSyncCoworkers — who actually works where, decided by ONE global standard.
 *
 * The standard lives in ./establishments.ts and is not character-specific and not
 * location-specific: a business inside a property is an establishment, a location with no
 * businesses employs in its own right, and a property's union roster is never an employer
 * and never evidence that two people share a workplace.
 *
 * Every location on every account is read, and every active character is resolved against
 * that one rule. Nothing is special-cased. A person may hold several jobs at once; each one
 * is read, and their co-workers are the people claimed by the SAME establishment.
 *
 * READ-ONLY WITH RESPECT TO EMPLOYMENT. No occupation, roster, shift, title, schedule or
 * assignment is ever written here. Only relationship designations are written, and an
 * existing family, friend, romantic or other real designation is never altered.
 */

const COWORKER_LABEL = /^co[\s-]?worker$/i;
// An empty or plain "Contact" designation is a placeholder — it names no relationship of
// its own, so a verified assignment completes it. Anything else is left untouched.
const PLACEHOLDER_LABEL = /^(contact)?$/i;
const norm = (v) => String(v || '').trim().toLowerCase();

/**
 * Only a disposable fixture — a record a test run created for itself — is left out of factual
 * co-worker identification. A testing-ELIGIBILITY flag is not a reason to omit a legitimate
 * character: someone genuinely on a business's roster shares that workplace, whatever their
 * testing designation. Excluding them silently under-reported real co-workers.
 */
const isDisposableFixture = (c) => c?.is_disposable === true || !!c?.test_fixture_origin;

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const sr = base44.asServiceRole;

    const characters = await sr.entities.Character.filter({ status: 'active' }, null, 2000).catch(() => []);
    const byId = new Map(characters.map((c) => [c.id, c]));

    // Every location is read, not only the ones a character happens to name: an employer on
    // another account is still this person's employer.
    const locations = await sr.entities.LocationReference.filter({}, '-created_date', 2000).catch(() => []);
    const locationById = new Map(locations.map((l) => [l.id, l]));
    const locationByName = new Map();
    for (const l of locations) {
      const key = norm(l.name);
      if (key && !locationByName.has(key)) locationByName.set(key, l);
    }

    // ── The establishments the records define, and the people each one claims ──
    const establishments = buildEstablishments(locations);

    const employmentKeys = new Map();
    for (const character of characters) {
      employmentKeys.set(character.id, employmentKeysOf(character, { establishments, locationById, locationByName, norm }));
    }

    // A person whose own link names a business joins that business's establishment, so a
    // claim stored on the person's record is honoured the same way a roster claim is.
    for (const character of characters) {
      for (const key of employmentKeys.get(character.id) || []) {
        establishments.get(key)?.members.add(character.id);
      }
    }

    const coworkersOf = (character) => {
      const out = new Map();
      for (const key of employmentKeys.get(character.id) || []) {
        const establishment = establishments.get(key);
        if (!establishment) continue;
        for (const id of establishment.members) {
          if (id === character.id || !byId.has(id)) continue;
          if (!out.has(id)) out.set(id, establishment);
        }
      }
      return out;
    };

    const coworkersByChar = new Map();
    for (const character of characters) coworkersByChar.set(character.id, coworkersOf(character));

    // ── Classmates: one group per institution actually attended ─────────────
    const schoolGroups = new Map();
    for (const character of characters) {
      if (isDisposableFixture(character)) continue;
      const schoolId = character.education_location_id || character.current_school_location_id;
      if (!schoolId) continue;
      if (character.student_status && character.student_status !== 'enrolled') continue;
      if (!schoolGroups.has(schoolId)) schoolGroups.set(schoolId, new Set());
      schoolGroups.get(schoolId).add(character.id);
    }

    // ── One write per character, only when something actually changed ───────
    const now = () => new Date().toISOString();
    let coworkerDesignations = 0;
    let classmateDesignations = 0;
    let corrections = 0;
    let charactersWritten = 0;
    const correctedNames = [];

    for (const character of characters) {
      if (isDisposableFixture(character)) continue;
      const relationships = [...(character.fictional_relationships || [])];
      const index = new Map();
      relationships.forEach((r, i) => { if (r?.related_character_id) index.set(r.related_character_id, i); });
      let touched = false;

      // Co-workers — the people claimed by the same establishment.
      for (const [targetId, establishment] of coworkersByChar.get(character.id)) {
        const target = byId.get(targetId);
        if (!target) continue;
        const i = index.get(targetId);
        const place = establishment.workplaceName || establishment.locationName || 'the same place';

        if (i === undefined) {
          relationships.push({
            related_character_id: target.id,
            person_name: target.name,
            relationship_type: 'Co-worker',
            description: `We work together at ${place}.`,
            friendship_level: 35,
            trust_level: 35,
            respect_level: 50,
            attraction_level: 0,
            tension_level: 0,
            romantic_level: 0,
            chosen_family_level: 0,
            ...(establishment.workplaceId
              ? { shared_workplace_ids: [establishment.workplaceId], work_location_id: establishment.locationId, work_location_name: place }
              : {}),
            avatar_url: target.avatar_url || null,
            created_at: now(),
          });
          index.set(target.id, relationships.length - 1);
          coworkerDesignations += 1;
          touched = true;
          continue;
        }

        const existing = relationships[i];
        const current = String(existing?.relationship_type || '');
        if (PLACEHOLDER_LABEL.test(current)) {
          relationships[i] = { ...existing, relationship_type: 'Co-worker', updated_at: now() };
          coworkerDesignations += 1;
          touched = true;
        }
        if (establishment.workplaceId) {
          const before = relationships[i]?.shared_workplace_ids || [];
          if (!before.includes(establishment.workplaceId)) {
            relationships[i] = {
              ...relationships[i],
              shared_workplace_ids: [...before, establishment.workplaceId],
              work_location_id: establishment.locationId,
              work_location_name: place,
            };
            touched = true;
          }
        }
      }

      // A Co-worker designation the standard does not support is corrected to Contact.
      // Only the designation changes — meters, history and memories stay exactly as they are.
      for (let i = 0; i < relationships.length; i += 1) {
        const r = relationships[i];
        if (!COWORKER_LABEL.test(String(r?.relationship_type || ''))) continue;
        const targetId = r?.related_character_id;
        if (!targetId || !byId.has(targetId)) continue;
        if (coworkersByChar.get(character.id).has(targetId)) continue;
        relationships[i] = { ...r, relationship_type: 'Contact', updated_at: now() };
        corrections += 1;
        touched = true;
        correctedNames.push(`${character.name} → ${byId.get(targetId).name}`);
      }

      // Classmates — everyone actually enrolled at the same institution.
      for (const [schoolId, members] of schoolGroups.entries()) {
        if (!members.has(character.id)) continue;
        const location = locationById.get(schoolId) || null;
        for (const targetId of members) {
          if (targetId === character.id) continue;
          const target = byId.get(targetId);
          if (!target) continue;
          const i = index.get(targetId);
          if (i === undefined) {
            relationships.push({
              related_character_id: target.id,
              person_name: target.name,
              relationship_type: 'Classmate',
              description: `We are both students at ${location?.name || 'the same school'}.`,
              friendship_level: 35,
              trust_level: 35,
              respect_level: 50,
              attraction_level: 0,
              tension_level: 0,
              romantic_level: 0,
              chosen_family_level: 0,
              avatar_url: target.avatar_url || null,
              created_at: now(),
            });
            index.set(target.id, relationships.length - 1);
            classmateDesignations += 1;
            touched = true;
            continue;
          }
          const current = String(relationships[i]?.relationship_type || '');
          if (PLACEHOLDER_LABEL.test(current)) {
            relationships[i] = { ...relationships[i], relationship_type: 'Classmate', updated_at: now() };
            classmateDesignations += 1;
            touched = true;
          }
        }
      }

      if (!touched) continue;
      await sr.entities.Character.update(character.id, { fictional_relationships: relationships });
      character.fictional_relationships = relationships;
      charactersWritten += 1;
    }

    const byKind = { workplace: 0, location: 0 };
    for (const establishment of establishments.values()) byKind[establishment.kind] += 1;

    const withCoworkers = [...coworkersByChar.values()].filter((m) => m.size > 0).length;

    return Response.json({
      success: true,
      standard: 'business inside a property is the establishment; a property is never an employer; a location with no workplaces employs in its own right',
      locations_scanned: locations.length,
      establishments_workplaces: byKind.workplace,
      establishments_standalone: byKind.location,
      institutions: schoolGroups.size,
      characters_with_coworkers: withCoworkers,
      coworker_designations: coworkerDesignations,
      coworker_designations_corrected: corrections,
      classmate_designations: classmateDesignations,
      characters_written: charactersWritten,
      characters_checked: characters.length,
      corrected_sample: correctedNames.slice(0, 40),
    });
  } catch (error) {
    console.error('[detectAndSyncCoworkers]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});