import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

/**
 * Creates the LocationReference destination from an enriched VerifiedRealLocation.
 *
 * The destination carries everything the current Scenes data path already reads: its zones
 * (with every collected image of that zone), its category, and — for a business — the
 * workplace record whose existing venue type selects the activity options that fit the place.
 * Scenes itself is untouched.
 *
 * Identity is the exact physical place: 'real:<place_key>'. Two branches of the same business
 * therefore become two destinations, and selecting the same place again reopens the saved one.
 */

function normalizeLocName(value: any) {
  return String(value || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

const OUTDOOR_CATEGORIES = new Set(['outdoor']);

const ACTIVITY_CATEGORIES = new Set(['food_drink', 'gym', 'social', 'grocery', 'medical', 'business', 'education', 'hotel']);

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { verifiedLocationId, refreshType } = await req.json();
    if (!verifiedLocationId) return Response.json({ error: 'verifiedLocationId required' }, { status: 400 });

    const found = await base44.entities.VerifiedRealLocation.filter({ id: verifiedLocationId });
    if (!found.length) return Response.json({ error: 'Verified location not found' }, { status: 404 });
    const vl = found[0];

    // A destination this place already created is reopened as it is — unless the user corrected
    // the place's type, in which case the saved destination takes the corrected type too.
    const alreadyLinked = !!vl.linked_location_reference_id;

    const identityKey = vl.place_key ? `real:${vl.place_key}` : `real:osm:${vl.osm_place_id || normalizeLocName(vl.place_name)}`;
    const category = vl.app_location_category || 'generic';
    const businessType = vl.business_type || '';

    // ── The same physical place reopens its saved destination ────────────────
    const allLocations = await base44.asServiceRole.entities.LocationReference.list('-created_date', 800);
    const byIdentity = alreadyLinked ? null : allLocations.find((l: any) => l.canonical_location_key === identityKey);
    if (byIdentity) {
      await base44.entities.VerifiedRealLocation.update(vl.id, { linked_location_reference_id: byIdentity.id });
      return Response.json({ location_reference_id: byIdentity.id, created: false, reused: true });
    }

    // A destination saved before identities existed is reused only when it is the same place:
    // the same name AND the same city. A same-name branch in another city stays separate.
    const legacyMatch = alreadyLinked ? null : allLocations.find((l: any) =>
      l.is_real_world
      && normalizeLocName(l.name) === normalizeLocName(vl.place_name)
      && normalizeLocName(l.city) === normalizeLocName(vl.city));
    if (legacyMatch) {
      await base44.asServiceRole.entities.LocationReference.update(legacyMatch.id, { canonical_location_key: identityKey });
      await base44.entities.VerifiedRealLocation.update(vl.id, { linked_location_reference_id: legacyMatch.id });
      return Response.json({ location_reference_id: legacyMatch.id, created: false, reused: true });
    }

    // ── Zones: every zone keeps all of its own images ────────────────────────
    const sourceZones = Array.isArray(vl.zones) && vl.zones.length > 0 ? vl.zones : [];
    const zones = sourceZones.length > 0
      ? sourceZones.map((zone: any, index: number) => ({
        zone_name: zone.zone_name,
        zone_description: zone.zone_description || '',
        image_urls: Array.isArray(zone.image_urls) ? zone.image_urls.filter(Boolean) : [],
        is_primary_category: index === 0,
      }))
      : [
        { zone_name: 'Exterior', zone_description: 'The outside of the place.', image_urls: vl.image_url ? [vl.image_url] : [], is_primary_category: true },
        { zone_name: 'Main Area', zone_description: 'The primary space.', image_urls: [], is_primary_category: false },
      ];

    const allImageUrls = [...new Set([
      ...zones.flatMap((z: any) => z.image_urls),
      ...(vl.image_url ? [vl.image_url] : []),
    ])].filter(Boolean);

    const interiorZones = zones.filter((z: any) => z.zone_name !== 'Exterior').map((z: any) => z.zone_name);
    const physicalSetting = OUTDOOR_CATEGORIES.has(category) ? 'outdoor' : 'indoor';

    // ── The workplace that makes the place's own activities available ────────
    // Its business type is an existing venue type the activity options already understand,
    // so a pool hall offers pool, a bowling alley offers bowling, a restaurant offers food.
    const workplaces = businessType && ACTIVITY_CATEGORIES.has(category)
      ? [{
        workplace_id: `real-${vl.id}`,
        name: vl.place_name,
        description: vl.place_description || '',
        city: vl.city || '',
        business_types: [{ category, type: businessType }],
        business_category: category,
        business_type: businessType,
        physical_setting: physicalSetting,
        zone_names: interiorZones.length > 0 ? interiorZones : zones.map((z: any) => z.zone_name),
        zone_images: zones
          .filter((z: any) => z.zone_name !== 'Exterior')
          .flatMap((z: any) => (z.image_urls || []).map((url: string) => ({ zone_name: z.zone_name, url }))),
        worker_character_ids: [],
        operating_hours: [],
      }]
      : [];

    // ── Already created: reopen it, or apply the corrected type to it ────────
    if (alreadyLinked) {
      if (!refreshType) {
        return Response.json({ location_reference_id: vl.linked_location_reference_id, created: false });
      }
      await base44.entities.LocationReference.update(vl.linked_location_reference_id, {
        category,
        physical_setting: physicalSetting,
        zones,
        workplaces,
        image_urls: allImageUrls,
        keywords: [vl.place_name, vl.city, vl.country, businessType].filter(Boolean).map((k: any) => String(k).toLowerCase()),
      });
      return Response.json({
        location_reference_id: vl.linked_location_reference_id,
        created: false,
        updated: true,
        zone_count: zones.length,
      });
    }

    const locRef = await base44.entities.LocationReference.create({
      name: vl.place_name,
      location_type: 'global',
      category,
      description: vl.place_description || vl.formatted_address || '',
      physical_setting: physicalSetting,
      is_user_created: true,
      is_real_world: true,
      'geo-mode': 'real_world',
      latitude: vl.latitude,
      longitude: vl.longitude,
      city: vl.city || '',
      anchor_city: vl.city || '',
      anchor_state: vl.state || '',
      keywords: [vl.place_name, vl.city, vl.country, businessType].filter(Boolean).map((k: any) => String(k).toLowerCase()),
      image_urls: allImageUrls,
      zones,
      workplaces,
      canonical_location_key: identityKey,
      owner_email: user.email,
      owner_user_id: user.id,
      created_by_role: user.role || 'user',
    });

    await base44.entities.VerifiedRealLocation.update(vl.id, { linked_location_reference_id: locRef.id });

    return Response.json({
      location_reference_id: locRef.id,
      created: true,
      zone_count: zones.length,
      image_count: allImageUrls.length,
    });
  } catch (error) {
    console.error('[createLocationFromVerified]', error?.message);
    return Response.json({ error: error?.message || 'Could not create this destination.' }, { status: 500 });
  }
});