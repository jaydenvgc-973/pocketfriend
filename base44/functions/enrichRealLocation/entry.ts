import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

/**
 * Enriches one selected real place into a destination.
 *
 * SOURCES, each for its own purpose (a source that returns nothing is skipped, never replaced):
 *  - Official website / official municipal page → what this exact place is
 *  - Wikipedia / Wikidata (matched by the place's own coordinates) → description when the
 *    official pages carry none
 *  - Wikimedia Commons + Openverse → openly licensed photos, with source, creator, license
 *  - KartaView / Mapillary → street-level exterior views, with attribution
 *
 * The place's own details build its zones. Every photo is attached to the zone it depicts —
 * several photos of the same area all belong to that same zone. Facts no source established
 * are left empty; nothing is presented as a verified fact when it was only inferred.
 */

const UA = { 'User-Agent': 'Pocketfriend/1.0 (real-location enrichment)', Accept: 'application/json' };

async function getJson(url: string, headers: Record<string, string> = UA, ms = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getText(url: string, ms = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA['User-Agent'], Accept: 'text/html' }, signal: controller.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function clean(value: string): string {
  return String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ').trim();
}

/** The description a place's own website or official page states about itself. */
function descriptionFromHtml(html: string): string {
  const meta = html.match(/<meta[^>]+(?:property|name)=["'](?:og:description|description)["'][^>]+content=["']([^"']{40,600})["']/i)
    || html.match(/<meta[^>]+content=["']([^"']{40,600})["'][^>]+(?:property|name)=["'](?:og:description|description)["']/i);
  if (meta) return clean(meta[1]);
  const paragraphs = [...html.matchAll(/<p[^>]*>([\s\S]{40,600}?)<\/p>/gi)].map((m) => clean(m[1])).filter((p) => p.length > 60);
  return paragraphs.slice(0, 2).join(' ').slice(0, 600);
}

/**
 * Does a candidate title actually name this place? Proximity alone never establishes that a
 * page or a photo is about the selected place — a neighbouring building must not be presented
 * as this place's description or photo.
 */
function namesThePlace(title: string, placeName: string): boolean {
  const norm = (v: string) => String(v || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const titleNorm = norm(title);
  const placeNorm = norm(placeName);
  if (!titleNorm || !placeNorm) return false;
  if (titleNorm.includes(placeNorm) || placeNorm.includes(titleNorm)) return true;
  const significant = placeNorm.split(' ').filter((w) => w.length >= 4 && !['the', 'and', 'restaurant', 'store', 'shop'].includes(w));
  if (significant.length === 0) return false;
  const hits = significant.filter((w) => titleNorm.includes(w)).length;
  return hits / significant.length >= 0.6;
}

/** Is this place's own city or region named here? Keeps another branch's photos out. */
function namesTheLocality(title: string, city: string, region: string): boolean {
  const text = String(title || '').toLowerCase();
  const cityNorm = String(city || '').trim().toLowerCase();
  const regionNorm = String(region || '').trim().toLowerCase();
  if (cityNorm && cityNorm.length > 2 && text.includes(cityNorm)) return true;
  if (regionNorm && regionNorm.length > 2 && text.includes(regionNorm)) return true;
  return false;
}

/** Wikipedia entry matched to this exact place by its coordinates, never by name alone. */
async function wikipediaFor(latitude: number, longitude: number, placeName: string) {
  const geo = await getJson(`https://en.wikipedia.org/w/api.php?action=query&format=json&list=geosearch&gscoord=${latitude}%7C${longitude}&gsradius=200&gslimit=5`);
  const hits = geo?.query?.geosearch || [];
  if (hits.length === 0) return null;
  const nameNorm = placeName.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const ordered = [...hits].sort((a: any, b: any) => {
    const aMatch = nameNorm && String(a.title).toLowerCase().replace(/[^a-z0-9 ]/g, '').includes(nameNorm) ? 1 : 0;
    const bMatch = nameNorm && String(b.title).toLowerCase().replace(/[^a-z0-9 ]/g, '').includes(nameNorm) ? 1 : 0;
    if (aMatch !== bMatch) return bMatch - aMatch;
    return (a.dist || 0) - (b.dist || 0);
  });
  const title = ordered[0]?.title;
  if (!title) return null;
  // The entry must be about this place, not merely beside it.
  if (!namesThePlace(title, placeName)) return null;
  const summary = await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
  const extract = clean(summary?.extract || '');
  if (extract.length < 80) return null;
  return {
    description: extract.slice(0, 900),
    url: summary?.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
    wikidata_id: summary?.wikibase_item || '',
  };
}

/** Openly licensed photos, each keeping the source, creator and license it came with. */
async function commonsPhotos(placeName: string, latitude: number, longitude: number, city: string, region: string) {
  const props = 'prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=1400';
  const queries = [
    // Photos taken at this exact place — proximity is what establishes it.
    { url: `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=geosearch&ggscoord=${latitude}%7C${longitude}&ggsradius=400&ggslimit=20&ggsnamespace=6&${props}`, proximity: true },
    // Photos identified by the place's own name and its own city or region.
    { url: `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrsearch=${encodeURIComponent(placeName)}&gsrnamespace=6&gsrlimit=12&${props}`, proximity: false },
  ];
  const out: any[] = [];
  const seen = new Set<string>();
  for (const query of queries) {
    const data = await getJson(query.url);
    const pages = data?.query?.pages ? Object.values(data.query.pages) as any[] : [];
    for (const page of pages) {
      const info = page?.imageinfo?.[0];
      const src = info?.thumburl || info?.url;
      if (!src || seen.has(src)) continue;
      if (!/\.(jpe?g|png|webp)$/i.test(src.split('?')[0])) continue;
      const meta = info?.extmetadata || {};
      const title = clean(page.title || '').replace(/^File:/, '').replace(/\.[a-z]+$/i, '');
      // A photo is only of this place when it is identified as this place — and a name match
      // alone could belong to another branch, so a name-based result must also name this
      // place's own city or region.
      if (!namesThePlace(title, placeName)) continue;
      if (!query.proximity && !namesTheLocality(title, city, region)) continue;
      seen.add(src);
      out.push({
        url: src,
        title,
        source: 'Wikimedia Commons',
        creator: clean(meta?.Artist?.value || ''),
        license: clean(meta?.LicenseShortName?.value || ''),
        license_url: meta?.LicenseUrl?.value || '',
        page_url: info?.descriptionurl || '',
        is_generated: false,
      });
    }
    if (out.length >= 12) break;
  }
  return out;
}

async function openversePhotos(placeName: string, city: string, region: string) {
  const data = await getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(placeName)}&page_size=20`);
  const results = Array.isArray(data?.results) ? data.results : [];
  return results
    .filter((r: any) => r?.url && /\.(jpe?g|png|webp)$/i.test(String(r.url).split('?')[0]))
    .filter((r: any) => namesThePlace(r?.title || '', placeName) && namesTheLocality(r?.title || '', city, region))
    .slice(0, 12)
    .map((r: any) => ({
      url: r.url,
      title: clean(r.title || ''),
      source: 'Openverse',
      creator: clean(r.creator || ''),
      license: String(r.license || '').toUpperCase(),
      license_url: r.license_url || '',
      page_url: r.foreign_landing_url || '',
      is_generated: false,
    }));
}

/** Street-level exterior views, with the attribution each source requires. */
async function streetViews(latitude: number, longitude: number) {
  const out: any[] = [];
  const kartaview = await getJson(`https://api.openstreetcam.org/2.0/photo/?lat=${latitude}&lng=${longitude}&itemsPerPage=5`);
  const items = kartaview?.currentPageItems || kartaview?.result?.data || [];
  for (const item of items.slice(0, 5)) {
    const url = item?.fileurl || item?.fileUrl || item?.url;
    if (!url) continue;
    out.push({
      url,
      zone_name: 'Exterior',
      source: 'KartaView',
      creator: item?.username || '',
      license: 'CC BY-SA',
      page_url: item?.id ? `https://kartaview.org/details/${item.id}` : '',
    });
  }
  // Mapillary requires an authorized access token. Without one its views are simply not
  // available, and the street-level source that does answer is used on its own.
  return out;
}

// ── ZONES BUILT FROM THE PLACE'S OWN DETAILS ─────────────────────────────────
const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };

function roomCount(text: string, word: string): number {
  const digit = new RegExp(`(\\d+)\\s*(?:${word}s?|\\-${word})`, 'i').exec(text);
  if (digit) return Math.min(Number(digit[1]), 8);
  const spoken = new RegExp(`\\b(one|two|three|four|five|six|seven|eight)\\s+(?:${word}s?)`, 'i').exec(text);
  if (spoken) return WORD_NUMBERS[spoken[1].toLowerCase()] || 0;
  return 0;
}

const STYLES = ['victorian', 'colonial', 'craftsman', 'ranch', 'mid-century', 'modern', 'contemporary', 'tudor', 'cape cod', 'farmhouse', 'brownstone', 'art deco', 'gothic', 'brick', 'log cabin', 'mediterranean'];

function layoutFrom(description: string) {
  const text = String(description || '').toLowerCase();
  const bedrooms = roomCount(text, 'bedroom') || roomCount(text, 'bed');
  const bathrooms = roomCount(text, 'bathroom') || roomCount(text, 'bath');
  const rooms = ['kitchen', 'living room', 'dining room', 'basement', 'garage', 'attic', 'office', 'patio', 'balcony', 'backyard', 'laundry room', 'family room', 'study']
    .filter((room) => text.includes(room));
  const style = STYLES.find((s) => text.includes(s)) || '';
  return { bedrooms, bathrooms, rooms, architectural_style: style };
}

function zonesFor(category: string, businessType: string, layout: any, facilities: string[]) {
  const exterior = { zone_name: 'Exterior', zone_description: 'The outside of the place — its front, entrance and street view.' };
  const list: Array<{ zone_name: string; zone_description: string }> = [exterior];

  if (category === 'home') {
    list.push(
      { zone_name: 'Living Room', zone_description: 'The main shared living space.' },
      { zone_name: 'Kitchen', zone_description: 'Where meals are prepared.' },
    );
    const bedrooms = Math.max(layout?.bedrooms || 0, 1);
    for (let i = 1; i <= Math.min(bedrooms, 4); i += 1) {
      list.push({ zone_name: `Bedroom ${i}`, zone_description: 'A private bedroom.' });
    }
    const bathrooms = Math.max(layout?.bathrooms || 0, 1);
    for (let i = 1; i <= Math.min(bathrooms, 3); i += 1) {
      list.push({ zone_name: bathrooms > 1 ? `Bathroom ${i}` : 'Bathroom', zone_description: 'A bathroom.' });
    }
    if ((layout?.rooms || []).includes('basement')) list.push({ zone_name: 'Basement', zone_description: 'The lower level of the home.' });
    if ((layout?.rooms || []).includes('backyard')) list.push({ zone_name: 'Backyard', zone_description: 'The outdoor space behind the home.' });
    if ((layout?.rooms || []).includes('garage')) list.push({ zone_name: 'Garage', zone_description: 'The attached garage.' });
    return list;
  }

  if (businessType === 'bowling_alley') {
    return [...list,
      { zone_name: 'Bowling Lanes', zone_description: 'The lanes, approaches and pins.' },
      { zone_name: 'Seating Area', zone_description: 'Where people sit between games.' },
      { zone_name: 'Bar Area', zone_description: 'Drinks and snacks.' },
    ];
  }
  if (businessType === 'pool_hall') {
    return [...list,
      { zone_name: 'Pool Table Area', zone_description: 'The pool tables and cues.' },
      { zone_name: 'Bar Area', zone_description: 'Drinks and seating.' },
    ];
  }

  // A shop is a shop: a sales floor, somewhere to try things on and a checkout — never a grocery
  // aisle, and never an office reception.
  const APPAREL_TYPES = new Set(['clothing_store', 'shoe_store', 'sneaker_store', 'accessories_store', 'thrift_store']);
  const RETAIL_TYPES = new Set(['clothing_store', 'shoe_store', 'sneaker_store', 'accessories_store', 'thrift_store',
    'bookstore', 'record_store', 'electronics_store', 'home_goods_store', 'pet_store', 'mall']);
  if (RETAIL_TYPES.has(businessType)) {
    return [...list,
      { zone_name: 'Sales Floor', zone_description: 'The shop floor where the goods are displayed.' },
      APPAREL_TYPES.has(businessType)
        ? { zone_name: 'Fitting Rooms', zone_description: 'Where customers try things on.' }
        : { zone_name: 'Stockroom', zone_description: 'Where stock is kept.' },
      { zone_name: 'Checkout', zone_description: 'The register and counter.' },
    ];
  }

  const templates: Record<string, Array<{ zone_name: string; zone_description: string }>> = {
    food_drink: [
      { zone_name: 'Main Dining Area', zone_description: 'Where people sit to eat.' },
      { zone_name: 'Bar Area', zone_description: 'The bar and its seating.' },
      { zone_name: 'Counter / Cashier', zone_description: 'Where orders are placed and collected.' },
    ],
    gym: [
      { zone_name: 'Workout Floor', zone_description: 'The main exercise area.' },
      { zone_name: 'Locker Room', zone_description: 'Changing rooms and restrooms.' },
    ],
    social: [
      { zone_name: 'Main Floor', zone_description: 'The main social space.' },
      { zone_name: 'Bar Area', zone_description: 'Drinks and seating.' },
    ],
    outdoor: [
      { zone_name: 'Main Path', zone_description: 'The main walk through the space.' },
      { zone_name: 'Open Grounds', zone_description: 'The primary outdoor area.' },
    ],
    medical: [
      { zone_name: 'Waiting Area', zone_description: 'Reception and waiting.' },
      { zone_name: 'Patient Room', zone_description: 'The examination area.' },
    ],
    grocery: [
      { zone_name: 'Main Floor', zone_description: 'The shopping aisles.' },
      { zone_name: 'Checkout', zone_description: 'The cashier area.' },
    ],
    education: [
      { zone_name: 'Main Hallway', zone_description: 'The central corridor.' },
      { zone_name: 'Classroom', zone_description: 'A classroom.' },
    ],
    business: [
      { zone_name: 'Reception', zone_description: 'The front desk.' },
      { zone_name: 'Main Office', zone_description: 'The primary workspace.' },
    ],
    religion: [{ zone_name: 'Main Sanctuary', zone_description: 'The worship area.' }],
    hotel: [
      { zone_name: 'Lobby', zone_description: 'The reception and lobby.' },
      { zone_name: 'Guest Room', zone_description: 'A guest room.' },
    ],
    public: [{ zone_name: 'Main Area', zone_description: 'The primary public space.' }],
    generic: [{ zone_name: 'Main Area', zone_description: 'The primary space.' }],
  };
  const extra = templates[category] || templates.generic;
  list.push(...extra);
  if (facilities.includes('restroom')) list.push({ zone_name: 'Bathroom', zone_description: 'Restroom facilities.' });
  return list;
}

const ZONE_KEYWORDS: Array<{ zone: string; words: string[] }> = [
  { zone: 'Exterior', words: ['exterior', 'facade', 'front', 'street', 'entrance', 'outside', 'building', 'sign', 'storefront', 'view'] },
  { zone: 'Living Room', words: ['living', 'lounge', 'parlor', 'sitting room'] },
  { zone: 'Kitchen', words: ['kitchen', 'cook', 'stove'] },
  { zone: 'Bathroom', words: ['bathroom', 'bath', 'restroom', 'toilet', 'washroom'] },
  { zone: 'Bedroom', words: ['bedroom', 'bed ', 'sleeping'] },
  { zone: 'Basement', words: ['basement', 'cellar'] },
  { zone: 'Garage', words: ['garage', 'carport'] },
  { zone: 'Backyard', words: ['backyard', 'garden', 'patio', 'yard'] },
  { zone: 'Main Dining Area', words: ['dining', 'diner', 'table', 'restaurant', 'eatery'] },
  { zone: 'Bar Area', words: ['bar', 'pub', 'counter', 'tap', 'cocktail'] },
  { zone: 'Bowling Lanes', words: ['bowling', 'lane', 'pin', 'alley'] },
  { zone: 'Pool Table Area', words: ['pool table', 'billiard', 'snooker', 'cue'] },
  { zone: 'Workout Floor', words: ['gym', 'workout', 'weight', 'fitness', 'treadmill'] },
  { zone: 'Locker Room', words: ['locker', 'changing'] },
  { zone: 'Lobby', words: ['lobby', 'reception', 'front desk'] },
  { zone: 'Main Sanctuary', words: ['sanctuary', 'altar', 'church', 'chapel', 'worship'] },
  { zone: 'Main Floor', words: ['floor', 'hall', 'interior', 'inside'] },
  { zone: 'Main Path', words: ['path', 'trail', 'walk', 'entrance'] },
  { zone: 'Open Grounds', words: ['park', 'lawn', 'grass', 'field', 'meadow', 'lake', 'pond'] },
  { zone: 'Classroom', words: ['classroom', 'lecture', 'desk'] },
  { zone: 'Checkout', words: ['checkout', 'cashier', 'register'] },
  { zone: 'Guest Room', words: ['guest room', 'suite', 'room'] },
];

function zoneForImage(zoneNames: string[], title: string, fallback: string): string {
  const text = String(title || '').toLowerCase();
  for (const entry of ZONE_KEYWORDS) {
    if (!entry.words.some((word) => text.includes(word))) continue;
    if (entry.zone === 'Bedroom') {
      const match = zoneNames.find((z) => z.toLowerCase().startsWith('bedroom'));
      if (match) return match;
    }
    if (entry.zone === 'Bathroom') {
      const match = zoneNames.find((z) => z.toLowerCase().startsWith('bathroom'));
      if (match) return match;
    }
    if (zoneNames.includes(entry.zone)) return entry.zone;
  }
  return fallback;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { placeKey, categoryOverride, businessTypeOverride } = await req.json();
    if (!placeKey) return Response.json({ error: 'placeKey required' }, { status: 400 });

    const found = await base44.entities.VerifiedRealLocation.filter({ place_key: placeKey });
    if (!found.length) return Response.json({ error: 'That place is not saved yet.' }, { status: 404 });
    const place = found[0];

    // The type the user corrected wins over the mapped one: what the person says the place is
    // is the place's type, and the areas it contains are built from that corrected type.
    const typeCorrected = !!categoryOverride;
    const notes: string[] = [];
    const tags = place.source_tags || {};
    const category = typeCorrected ? String(categoryOverride) : (place.app_location_category || 'generic');
    const businessType = typeCorrected ? String(businessTypeOverride || '') : (place.business_type || '');
    const previousZones: any[] = Array.isArray(place.zones) ? place.zones : [];

    // 1. The place's own official page, then Wikipedia matched by coordinates.
    let description = '';
    let descriptionSource = 'none';
    let descriptionUrl = '';
    let wikidataId = place.wikidata_id || '';
    let wikipediaUrl = place.wikipedia_url || '';

    const website = place.official_website || tags.website || '';
    if (website && /^https?:\/\//i.test(website)) {
      const html = await getText(website);
      const text = html ? descriptionFromHtml(html) : '';
      if (text.length > 60) {
        description = text;
        descriptionSource = /\.(gov|us|state|city)\b/i.test(website) || /municipal|government/i.test(website) ? 'municipal_page' : 'official_website';
        descriptionUrl = website;
      } else {
        notes.push('official website returned no description');
      }
    } else {
      notes.push('no official website for this place');
    }

    if (!description) {
      const wiki = await wikipediaFor(place.latitude, place.longitude, place.place_name);
      if (wiki) {
        description = wiki.description;
        descriptionSource = 'wikipedia';
        descriptionUrl = wiki.url;
        wikipediaUrl = wiki.url;
        wikidataId = wikidataId || wiki.wikidata_id;
      } else {
        notes.push('no matching Wikipedia entry within 200 m');
      }
    }

    // 2. Facilities the place itself states.
    const facilities: string[] = [];
    if (String(tags.outdoor_seating).toLowerCase() === 'yes') facilities.push('outdoor seating');
    if (String(tags.wheelchair).toLowerCase() === 'yes') facilities.push('wheelchair accessible');
    if (/restroom|toilet/i.test(description)) facilities.push('restroom');
    if (/parking/i.test(description)) facilities.push('parking');
    if (/wifi|wi-fi/i.test(description)) facilities.push('wifi');

    // 3. Layout and architectural style, only when the place's own description states them.
    const layout = layoutFrom(description);

    // 4. Openly licensed photos and street-level views.
    const [commons, openverse, street] = await Promise.all([
      commonsPhotos(place.place_name, place.latitude, place.longitude, place.city || '', place.state || ''),
      openversePhotos(place.place_name, place.city || '', place.state || ''),
      streetViews(place.latitude, place.longitude),
    ]);
    if (commons.length === 0) notes.push('no Wikimedia Commons photos');
    if (openverse.length === 0) notes.push('no Openverse photos');
    if (street.length === 0) notes.push('no KartaView/Mapillary street views');

    const photos = [...commons, ...openverse];
    const seenUrls = new Set<string>();
    const uniquePhotos = photos.filter((p) => {
      if (!p.url || seenUrls.has(p.url)) return false;
      seenUrls.add(p.url);
      return true;
    });

    // 5. Zones from the place's own details, then every photo attached to the zone it depicts.
    const zones = zonesFor(category, businessType, layout, facilities).map((zone) => {
      // Every image already collected or created for this same area stays with it.
      const prior = previousZones.find((z) => z.zone_name === zone.zone_name);
      const priorUrls: string[] = Array.isArray(prior?.image_urls) ? prior.image_urls.filter(Boolean) : [];
      const priorImages: any[] = Array.isArray(prior?.images) && prior.images.length > 0
        ? prior.images
        : priorUrls.map((url: string) => ({ url, zone_name: zone.zone_name, is_generated: true }));
      return {
        ...zone,
        image_urls: [...new Set(priorUrls)] as string[],
        images: priorImages as any[],
      };
    });
    const zoneNames = zones.map((z) => z.zone_name);
    const mainZone = zoneNames[1] || zoneNames[0];
    const pushToZone = (zoneName: string, image: any) => {
      const zone = zones.find((z) => z.zone_name === zoneName) || zones[0];
      if (!zone) return;
      if (zone.image_urls.includes(image.url)) return;
      // Every image keeps the zone it depicts, so several photos of one area stay together
      // on that same zone instead of creating a second zone to hold them.
      const assigned = { ...image, zone_name: zone.zone_name };
      zone.image_urls.push(assigned.url);
      zone.images.push(assigned);
    };

    for (const photo of uniquePhotos) {
      pushToZone(zoneForImage(zoneNames, `${photo.title} ${photo.source}`, mainZone), photo);
    }
    for (const view of street) pushToZone('Exterior', view);

    const exteriorPhotos = zones[0]?.image_urls || [];
    // Only a photo that actually depicts this place becomes its image. When no source had one,
    // the exterior is created by the existing generation step instead of reusing an old picture.
    const primaryImage = exteriorPhotos[0] || uniquePhotos[0]?.url || null;

    const updated = await base44.entities.VerifiedRealLocation.update(place.id, {
      app_location_category: category,
      business_type: businessType,
      category_source: typeCorrected ? 'user_confirmed' : (place.category_source || 'osm'),
      place_description: description || '',
      description_source: descriptionSource,
      description_source_url: descriptionUrl,
      wikipedia_url: wikipediaUrl,
      wikidata_id: wikidataId,
      official_website: website || '',
      facilities,
      layout_details: layout,
      architectural_style: layout.architectural_style || '',
      photos: zones.flatMap((z) => z.images),
      street_views: street,
      zones,
      image_url: primaryImage,
      enrichment_status: description || uniquePhotos.length > 0 ? 'complete' : 'partial',
      enrichment_notes: notes,
    });

    return Response.json({
      status: 'enriched',
      place: {
        id: updated.id,
        place_key: updated.place_key,
        name: updated.place_name,
        address: updated.formatted_address,
        city: updated.city || '',
        country: updated.country || '',
        category: updated.app_location_category,
        business_type: updated.business_type || '',
        category_source: updated.category_source || 'osm',
        linked_location_reference_id: updated.linked_location_reference_id || null,
        description: updated.place_description || '',
        description_source: updated.description_source || 'none',
        description_source_url: updated.description_source_url || '',
        facilities: updated.facilities || [],
        layout: updated.layout_details || {},
        architectural_style: updated.architectural_style || '',
        image_url: updated.image_url || null,
        photos: updated.photos || [],
        street_views: updated.street_views || [],
        zones: (updated.zones || []).map((z: any) => ({
          zone_name: z.zone_name,
          zone_description: z.zone_description,
          image_count: (z.image_urls || []).length,
          image_urls: z.image_urls || [],
        })),
        enrichment_notes: updated.enrichment_notes || [],
      },
    });
  } catch (error) {
    console.error('[enrichRealLocation]', error?.message);
    return Response.json({ error: error?.message || 'Could not gather this place.' }, { status: 500 });
  }
});