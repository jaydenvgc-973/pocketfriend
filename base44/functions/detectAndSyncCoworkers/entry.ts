import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

/**
 * detectAndSyncCoworkers — who actually works where, read from the assignments themselves.
 *
 * Employment is never inferred from a World's name or from where someone lives. It is read
 * from the two places the app actually records it:
 *
 *   • the location's own assignments — its worker roster, and the worker roster of each
 *     business operating inside it, read across accounts, and
 *   • the person's own employment records — occupation_location_id plus EVERY additional
 *     employment location, including the business name each link stores.
 *
 * A person may hold several jobs at once. Each one is read, and their co-workers are the
 * people assigned to the same establishment — never everyone who happens to share an
 * address. When an employment link names a business that operates inside a property, that
 * business is the establishment. When the link names the property itself, the property's
 * assigned workers are the establishment.
 *
 * READ-ONLY WITH RESPECT TO EMPLOYMENT. No occupation, roster, shift, title, schedule or
 * assignment is ever written here. Only relationship designations are written, and an
 * existing family, friend, romantic or other real designation is never altered.
 */

const COWORKER_LABEL = /^co[\s-]?worker$/i;
// An empty or plain "Contact" designation is a placeholder — it names no relationship of
// its own, so a verified assignment completes it. Anything else is left untouched.
const PLACEHOLDER_LABEL = /^(contact)?$/i;
const CLASSMATE_LABEL = /^classmate$/i;
const norm = (v) => String(v || '').trim().toLowerCase();

const workplacesOf = (location) =>
  (Array.isArray(location?.workplaces) ? location.workplaces : []).filter((w) => w?.workplace_id || w?.name);

const wpKey = (locationId, workplaceId) => `wp:${locationId}:${workplaceId}`;
const locKey = (locationId) => `loc:${locationId}`;

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const sr = base44.asServiceRole;

    const characters = await sr.entities.Character.filter({ status: 'active' }, null, 2000).catch(() => []);
    const byId = new Map(characters.map((c) => [c.id, c]));

    // Every location is read, not only the ones a character happens to name: a location
    // that assigns someone is an employer whether or not that person's own record repeats
    // it, and an employer on another account is still this person's employer.
    const locations = await sr.entities.LocationReference.filter({}, '-created_date', 2000).catch(() => []);
    const locationById = new Map(locations.map((l) => [l.id, l]));
    const locationByName = new Map();
    for (const l of locations) {
      const k = norm(l.name);
      if (k && !locationByName.has(k)) locationByName.set(k, l);
    }

    // ── Establishments, with the people the location actually assigns to each ──
    const establishments = new Map();
    const ensure = (key, info) => {
      if (!establishments.has(key)) establishments.set(key, { key, ...info, members: new Set() });
      return establishments.get(key);
    };

    for (const l of locations) {
      const wps = workplacesOf(l);
      const workplaceMembers = new Set();
      for (const w of wps) {
        const e = ensure(wpKey(l.id, w.workplace_id || w.name), {
          kind: 'workplace',
          locationId: l.id,
          locationName: l.name || null,
          workplaceId: w.workplace_id || null,
          workplaceName: w.name || null,
        });
        for (const id of (w.worker_character_ids || [])) {
          if (!id) continue;
          e.members.add(id);
          workplaceMembers.add(id);
        }
      }
      // The location's own assignment list: its worker roster plus everyone its businesses
      // employ. This is what a person employed by the location itself works alongside.
      const locationEntry = ensure(locKey(l.id), {
        kind: 'location',
        locationId: l.id,
        locationName: l.name || null,
        workplaceId: null,
        workplaceName: null,
      });
      for (const id of (l.worker_character_ids || [])) if (id) locationEntry.members.add(id);
      for (const id of workplaceMembers) locationEntry.members.add(id);
    }

    // ── Each person's establishments, from their own records and from the rosters ──
    const employmentOf = (c) => {
      const keys = new Set();

      const links = [];
      if (c.occupation_location_id || c.occupation_location_name) {
        links.push({ location_id: c.occupation_location_id || null, location_name: c.occupation_location_name || null });
      }
      for (const a of (Array.isArray(c.additional_occupation_locations) ? c.additional_occupation_locations : [])) {
        if (a?.location_id || a?.location_name) {
          links.push({ location_id: a.location_id || null, location_name: a.location_name || null });
        }
      }

      for (const link of links) {
        const location = (link.location_id ? locationById.get(link.location_id) : null)
          || (link.location_name ? locationByName.get(norm(link.location_name)) : null)
          || null;
        if (!location) continue;
        const wps = workplacesOf(location);
        // The business inside the property that already assigns this person.
        const claimed = wps.find((w) => (w.worker_character_ids || []).includes(c.id));
        if (claimed) {
          keys.add(wpKey(location.id, claimed.workplace_id || claimed.name));
          continue;
        }
        // The business the employment link itself names, even if the roster has not been
        // updated to list them: the link is the assignment.
        const named = wps.find((w) => norm(w.name) === norm(link.location_name));
        if (named) {
          keys.add(wpKey(location.id, named.workplace_id || named.name));
          continue;
        }
        // The link names the location itself.
        keys.add(locKey(location.id));
      }

      // Assignments recorded on a location, even where the person's own record does not
      // name it: the roster is the assignment.
      for (const l of locations) {
        const wp = workplacesOf(l).find((w) => (w.worker_character_ids || []).includes(c.id));
        if (wp) {
          keys.add(wpKey(l.id, wp.workplace_id || wp.name));
          continue;
        }
        if ((l.worker_character_ids || []).includes(c.id)) keys.add(locKey(l.id));
      }

      return keys;
    };

    const employments = new Map();
    for (const c of characters) employments.set(c.id, employmentOf(c));

    const coworkersOf = (c) => {
      const out = new Map();
      for (const key of employments.get(c.id) || []) {
        const e = establishments.get(key);
        if (!e) continue;
        for (const id of e.members) {
          if (id === c.id || !byId.has(id)) continue;
          if (!out.has(id)) out.set(id, e);
        }
      }
      return out;
    };

    const coworkersByChar = new Map();
    for (const c of characters) coworkersByChar.set(c.id, coworkersOf(c));

    // ── Classmates: one group per institution actually attended ─────────────
    const schoolGroups = new Map();
    for (const c of characters) {
      if (c.is_test_character === true || c.diagnostic_only === true) continue;
      const schoolId = c.education_location_id || c.current_school_location_id;
      if (!schoolId) continue;
      if (c.student_status && c.student_status !== 'enrolled') continue;
      if (!schoolGroups.has(schoolId)) schoolGroups.set(schoolId, new Set());
      schoolGroups.get(schoolId).add(c.id);
    }

    // ── One write per character, only when something actually changed ───────
    const now = () => new Date().toISOString();
    let coworkerDesignations = 0;
    let classmateDesignations = 0;
    let corrections = 0;
    let charactersWritten = 0;
    const correctionReport = [];

    for (const c of characters) {
      if (c.is_test_character === true || c.diagnostic_only === true) continue;
      const relationships = [...(c.fictional_relationships || [])];
      const index = new Map();
      relationships.forEach((r, i) => { if (r?.related_character_id) index.set(r.related_character_id, i); });
      let touched = false;

      // Co-workers — the people assigned to the same establishment.
      for (const [targetId, est] of coworkersByChar.get(c.id)) {
        const target = byId.get(targetId);
        if (!target) continue;
        const i = index.get(targetId);
        const place = est.workplaceName || est.locationName || 'the same place';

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
            ...(est.workplaceId ? { shared_workplace_ids: [est.workplaceId], work_location_id: est.locationId, work_location_name: place } : {}),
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
        if (est.workplaceId) {
          const before = relationships[i]?.shared_workplace_ids || [];
          if (!before.includes(est.workplaceId)) {
            relationships[i] = {
              ...relationships[i],
              shared_workplace_ids: [...before, est.workplaceId],
              work_location_id: est.locationId,
              work_location_name: place,
            };
            touched = true;
          }
        }
      }

      // A Co-worker designation the assignments do not support is corrected to Contact.
      // Only the designation changes — meters, history and memories stay exactly as they are.
      for (let i = 0; i < relationships.length; i += 1) {
        const r = relationships[i];
        if (!COWORKER_LABEL.test(String(r?.relationship_type || ''))) continue;
        const targetId = r?.related_character_id;
        if (!targetId || !byId.has(targetId)) continue;
        if (coworkersByChar.get(c.id).has(targetId)) continue;
        relationships[i] = { ...r, relationship_type: 'Contact', updated_at: now() };
        corrections += 1;
        touched = true;
      }

      // Classmates — everyone actually enrolled at the same institution.
      for (const [schoolId, members] of schoolGroups.entries()) {
        if (!members.has(c.id)) continue;
        const location = locationById.get(schoolId) || null;
        for (const targetId of members) {
          if (targetId === c.id) continue;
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
      await sr.entities.Character.update(c.id, { fictional_relationships: relationships });
      c.fictional_relationships = relationships;
      charactersWritten += 1;
      if (corrections > 0) correctionReport.push({ character: c.name });
    }

    const multiEmployer = [...employments.values()].filter((keys) => keys.size > 1).length;

    return Response.json({
      success: true,
      locations_scanned: locations.length,
      establishments: establishments.size,
      institutions: schoolGroups.size,
      coworker_designations: coworkerDesignations,
      classmate_designations: classmateDesignations,
      coworker_designations_corrected: corrections,
      characters_written: charactersWritten,
      employees_checked: characters.length,
      multi_employer_characters: multiEmployer,
    });
  } catch (error) {
    console.error('[detectAndSyncCoworkers]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});