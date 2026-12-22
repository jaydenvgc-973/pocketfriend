import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * commitSpaceDecoration — saving a finished design into the actual space.
 *
 * This is the authoritative save. It is not enough that the design experience hid the button:
 * the authority is checked here, against the place itself, before anything is written.
 *
 * A character living in a shared residence does not make that place theirs. The authority is
 * the one Places already applies — the account that owns the record, the account that created
 * it, and an administrator.
 *
 * The space must be one the place actually has: a residence, a room of a residence, a business
 * inside the property, a communal space, a room of the property itself, or the place as a
 * whole. An unrelated or invented space identifier is refused, so a decoration can never be
 * filed against a room that does not exist in this property.
 */

function allowedSpaceIds(location) {
  const ids = new Set(['location']);
  (location.residential_units || []).forEach((unit) => {
    if (!unit?.unit_id) return;
    ids.add(unit.unit_id);
    (unit.zone_names || []).filter(Boolean).forEach((zone) => ids.add(`${unit.unit_id}::zone:${zone}`));
  });
  (location.environments || []).forEach((env) => {
    if (env?.id) ids.add(`communal:${env.id}`);
  });
  (location.workplaces || []).forEach((w) => {
    if (!w?.workplace_id) return;
    ids.add(`workspace:${w.workplace_id}`);
    (w.zone_names || []).filter(Boolean).forEach((zone) => ids.add(`${w.workplace_id}::zone:${zone}`));
  });
  (location.zones || []).forEach((z) => {
    if (z?.zone_name) ids.add(`zone:${z.zone_name}`);
  });
  return ids;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { location_id, space_id, space_name, layers, style, palette, purpose, summary, is_shared_space } = body || {};
    if (!location_id || !space_id) return Response.json({ error: 'location_id and space_id required' }, { status: 400 });
    if (!Array.isArray(layers)) return Response.json({ error: 'layers required' }, { status: 400 });

    const location = await base44.asServiceRole.entities.LocationReference.get(location_id).catch(() => null);
    if (!location) return Response.json({ error: 'Location not found' }, { status: 404 });

    const authorized = user.role === 'admin'
      || (location.owner_email && location.owner_email === user.email)
      || (location.created_by && location.created_by === user.email);
    if (!authorized) {
      return Response.json({
        error: 'Only the account that owns this place can change its decoration.',
        denied_reason: 'residential_occupancy_is_not_ownership',
      }, { status: 403 });
    }

    if (!allowedSpaceIds(location).has(space_id)) {
      return Response.json({
        error: 'That room does not belong to this place.',
        denied_reason: 'space_not_part_of_location',
      }, { status: 400 });
    }

    const payload = {
      location_id,
      location_name: location.name || null,
      space_id,
      space_name: space_name || space_id,
      owner_email: location.owner_email || location.created_by || user.email,
      is_shared_space: !!is_shared_space,
      style: style || null,
      palette: Array.isArray(palette) ? palette : [],
      purpose: purpose || null,
      layers,
      summary: summary || null,
      updated_by_email: user.email,
      committed_at: new Date().toISOString(),
    };

    const existing = await base44.asServiceRole.entities.SpaceDecoration.filter(
      { location_id, space_id }, null, 5
    );
    const record = existing.find((r) => r.space_id === space_id) || null;

    const saved = record
      ? await base44.asServiceRole.entities.SpaceDecoration.update(record.id, payload)
      : await base44.asServiceRole.entities.SpaceDecoration.create(payload);

    return Response.json({ success: true, decoration: saved });
  } catch (error) {
    console.error('[commitSpaceDecoration]', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});