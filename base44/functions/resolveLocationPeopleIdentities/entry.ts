import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * resolveLocationPeopleIdentities
 *
 * Resolves the identities of people already associated with a location — its employees,
 * residents, patients, students, members and unit occupants — so a shared place shows the
 * actual name and avatar of each person instead of "Unknown character".
 *
 * Character reads are owner-scoped, so an employee who belongs to another account is
 * invisible to the viewing account's normal query. This function reads those records with
 * the service role, but ONLY for ids the location itself already references: the
 * association recorded on the place is the authorization, so nothing else is reachable and
 * no unrelated private character can be looked up.
 *
 * Read-only. It writes nothing and changes no ownership, employment or residency.
 */

function associatedIds(location) {
  const ids = new Set();
  const add = (id) => { if (typeof id === 'string' && id) ids.add(id); };

  (location.worker_character_ids || []).forEach(add);
  (location.resident_character_ids || []).forEach(add);
  (location.residents || []).forEach((r) => add(r?.character_id));
  (location.inmates || []).forEach((i) => add(i?.character_id));
  (location.enrolled_students || []).forEach((s) => add(s?.character_id));
  (location.religious_members || []).forEach((m) => add(m?.character_id));
  (location.gym_members || []).forEach(add);
  (location.workplaces || []).forEach((w) => (w.worker_character_ids || []).forEach(add));
  (location.residential_units || []).forEach((u) => (u.occupant_character_ids || []).forEach(add));
  (location.environments || []).forEach((e) => (e.occupant_character_ids || []).forEach(add));

  return ids;
}

/** A character record id, as opposed to a local placeholder key an assignment may store. */
function isRecordId(id) {
  return typeof id === 'string' && /^[0-9a-f]{24}$/i.test(id);
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const locationId = body.location_id;
    const requestedIds = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === 'string' && id) : [];
    if (!locationId) return Response.json({ error: 'location_id is required' }, { status: 400 });
    if (requestedIds.length === 0) return Response.json({ people: [] });

    const location = await base44.asServiceRole.entities.LocationReference
      .get(locationId)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!location) return Response.json({ error: 'Not found' }, { status: 404 });

    // The location must already be reachable by this account: its owner, the admin, or a
    // place shared across accounts.
    const isOwner = location.owner_email && location.owner_email === user.email;
    // A place this account created is reachable by it under the same rule the location record
    // itself uses, so its existing assignments resolve here too instead of being refused.
    const isCreator = location.created_by && location.created_by === user.email;
    const isAdmin = user.role === 'admin';
    // A designated shared residence is cross-account by definition, so everyone who can
    // see it resolves the people it already lists.
    const isShared = location.scope === 'shared'
      || (location.venue_types || []).includes('shared_residence');
    if (!isOwner && !isCreator && !isAdmin && !isShared) {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    const allowed = associatedIds(location);
    const ids = [...new Set(requestedIds)].filter((id) => allowed.has(id));
    if (ids.length === 0) return Response.json({ people: [] });

    // AN ASSIGNMENT REFERENCE IS NOT ALWAYS A CHARACTER RECORD.
    // Some employment and staff assignments store a local placeholder key instead of a
    // character record id. Handing those to a record query makes the whole lookup fail
    // with "id is not a valid record ID" — which is how real employees of another account
    // silently vanished from a shared place. Record-shaped ids are queried; the rest are
    // reported back as unresolved references, never discarded and never merged together.
    const recordIds = ids.filter(isRecordId);
    const unresolved = ids.filter((id) => !isRecordId(id));

    const people = [];
    // Batched so one rejected batch cannot hide every other person the place lists.
    for (let i = 0; i < recordIds.length; i += 50) {
      const chunk = recordIds.slice(i, i + 50);
      try {
        const { items } = await base44.asServiceRole.entities.Character.filter(
          { id: { $in: chunk } },
          { limit: chunk.length }
        );
        (items || []).forEach((c) => {
          if (!c || ['deleted', 'soft_deleted', 'merged'].includes(c.status)) return;
          people.push({
            id: c.id,
            name: c.display_name || c.name || null,
            avatar_url: c.avatar_url || c.image_avatar_url || null,
            owner_email: c.owner_email || null,
            // The character type and the established working/presence information this
            // person's own record already carries, so the caller evaluates the existing
            // employment and availability rules instead of guessing from a missing field.
            character_type: c.character_type || null,
            life_status: c.life_status || 'alive',
            status: c.status || 'active',
            is_jailed: c.is_jailed === true,
            vacation_mode: c.vacation_mode === true,
            resolved_presence_status: c.resolved_presence_status || null,
            resolved_current_location_id: c.resolved_current_location_id || null,
            work_start_time: c.work_start_time || null,
            work_end_time: c.work_end_time || null,
            work_days: Array.isArray(c.work_days) ? c.work_days : [],
          });
        });
      } catch (_) {
        chunk.forEach((id) => unresolved.push(id));
      }
    }

    return Response.json({ people, unresolved });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});