import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

/**
 * Generates the image for ONE zone of a real-location destination that has no usable photo.
 *
 * The existing image-generation capability is used as it is. The place's exact name, location,
 * category, gathered description, facilities, layout and architectural style guide the picture,
 * and the images already collected for that same zone are passed as visual references.
 *
 * The result is stored as generated — never presented as a photo of the real place.
 */

const CATEGORY_VISUAL: Record<string, string> = {
  home: 'residential home',
  food_drink: 'restaurant',
  gym: 'gym and fitness centre',
  social: 'entertainment venue',
  outdoor: 'public outdoor space',
  medical: 'medical facility',
  grocery: 'grocery store',
  education: 'school building',
  business: 'office building',
  religion: 'place of worship',
  hotel: 'hotel',
  public: 'public building',
  transportation: 'transit building',
  generic: 'building',
};

function buildPrompt(place: any, zone: any, zoneCount: number) {
  const visual = CATEGORY_VISUAL[place.app_location_category] || 'building';
  const layout = place.layout_details || {};
  const facts = [
    place.place_description ? `What this place is: ${String(place.place_description).slice(0, 320)}` : '',
    (place.facilities || []).length ? `Facilities: ${(place.facilities || []).join(', ')}.` : '',
    layout.bedrooms ? `${layout.bedrooms} bedroom(s), ${layout.bathrooms || 0} bathroom(s).` : '',
    place.architectural_style ? `Architectural style: ${place.architectural_style}.` : '',
  ].filter(Boolean).join(' ');

  if (zoneCount === 0) {
    return `A realistic photograph of the exterior of "${place.place_name}", a ${visual} at ${place.formatted_address || place.city || ''}. ${facts} Street-level view, natural daylight, everyday photography, clear signage with the place name where the place has one. Photorealistic, no prominent people.`;
  }
  return `A realistic interior photograph of the ${zone.zone_name} of "${place.place_name}", a ${visual} at ${place.formatted_address || place.city || ''}. ${zone.zone_description || ''} ${facts} Photorealistic, natural lighting, everyday photography, no prominent people.`;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { placeKey, zoneName } = await req.json();
    if (!placeKey || !zoneName) return Response.json({ error: 'placeKey and zoneName required' }, { status: 400 });

    const found = await base44.entities.VerifiedRealLocation.filter({ place_key: placeKey });
    if (!found.length) return Response.json({ error: 'That place is not saved yet.' }, { status: 404 });
    const place = found[0];

    const zones = Array.isArray(place.zones) ? place.zones : [];
    const index = zones.findIndex((z: any) => z.zone_name === zoneName);
    if (index === -1) return Response.json({ error: 'That zone does not exist on this place.' }, { status: 404 });

    const zone = zones[index];
    // Only zones that still lack a usable real photo are generated.
    if ((zone.image_urls || []).length > 0) {
      return Response.json({ status: 'skipped', reason: 'zone already has an image', zone: { zone_name: zone.zone_name, image_urls: zone.image_urls } });
    }

    const references = (place.photos || [])
      .filter((p: any) => p.zone_name === zone.zone_name && p.url)
      .map((p: any) => p.url)
      .slice(0, 4);

    const res = await base44.integrations.Core.GenerateImage({
      prompt: buildPrompt(place, zone, index),
      existing_image_urls: references.length > 0 ? references : undefined,
    });
    const url = res?.url;
    if (!url) return Response.json({ error: 'Image generation returned nothing.' }, { status: 502 });

    const image = {
      url,
      source: 'generated',
      creator: 'Pocketfriend image generation',
      license: 'generated',
      is_generated: true,
    };

    const nextZones = zones.map((z: any, i: number) => (i === index
      ? { ...z, image_urls: [...(z.image_urls || []), url], images: [...(z.images || []), image] }
      : z));

    const isExterior = index === 0;
    await base44.entities.VerifiedRealLocation.update(place.id, {
      zones: nextZones,
      ...(isExterior && !place.image_url ? { image_url: url } : {}),
    });

    return Response.json({
      status: 'generated',
      zone: { zone_name: zone.zone_name, image_urls: nextZones[index].image_urls, is_generated: true },
    });
  } catch (error) {
    console.error('[generateRealLocationZoneImage]', error?.message);
    return Response.json({ error: error?.message || 'Could not generate that image.' }, { status: 500 });
  }
});