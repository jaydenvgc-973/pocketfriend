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

    const { items } = await base44.asServiceRole.entities.Character.filter(
      { id: { $in: ids } },
      { limit: ids.length }
    );

    const people = (items || [])
      .filter((c) => c && !['deleted', 'soft_deleted', 'merged'].includes(c.status))
      .map((c) => ({
        id: c.id,
        name: c.display_name || c.name || null,
        avatar_url: c.avatar_url || c.image_avatar_url || null,
        owner_email: c.owner_email || null,
      }));

    return Response.json({ people });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});