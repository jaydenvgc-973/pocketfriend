import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * resolvePlaceTimeZone — the clock that governs a place, resolved on the server.
 *
 * A World is read by its own World Time. A standalone place is read by ITS OWNER's
 * Application Time, including when a different account is visiting it. With no
 * configuration the answer is Eastern Time, the app's default and fallback.
 *
 * Only the zone is returned — no account record or private setting is exposed.
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const locationId = String(body?.location_id || '');
    if (!locationId) return Response.json({ time_zone: null });

    const location = await base44.asServiceRole.entities.LocationReference.get(locationId).catch(() => null);
    if (!location) return Response.json({ time_zone: null });

    const worldRows = await base44.asServiceRole.entities.TimeZoneSetting
      .filter({ scope: 'world', world_location_id: locationId })
      .catch(() => []);
    if (worldRows?.[0]?.time_zone) return Response.json({ time_zone: worldRows[0].time_zone, source: 'world' });

    if (location.time_zone) return Response.json({ time_zone: location.time_zone, source: 'location' });

    const owner = String(location.owner_email || '').trim();
    if (!owner) return Response.json({ time_zone: null, source: 'none' });

    let rows = await base44.asServiceRole.entities.TimeZoneSetting
      .filter({ scope: 'account', owner_email: owner })
      .catch(() => []);
    if (!rows?.[0]) {
      rows = await base44.asServiceRole.entities.TimeZoneSetting
        .filter({ scope: 'account', owner_email: owner.toLowerCase() })
        .catch(() => []);
    }
    return Response.json({ time_zone: rows?.[0]?.time_zone || null, source: rows?.[0] ? 'owner_account' : 'none' });
  } catch (error) {
    return Response.json({ error: error.message, time_zone: null }, { status: 500 });
  }
});