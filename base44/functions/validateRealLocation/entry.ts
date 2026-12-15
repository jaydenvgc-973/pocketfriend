import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

/**
 * Worldwide real-place search and place identity.
 *
 * SOURCE: Photon (OpenStreetMap data) — the place search and identity source.
 * The user may search by name with a city, neighborhood, region, country, postal code or a
 * full address. No US state is ever required.
 *
 * Every place keeps the source's own identity: 'osm:<type>:<id>' when OpenStreetMap supplies
 * one, otherwise its normalized address plus coordinates. Two branches of the same business
 * therefore remain two different places, and a name + city match can never resolve to a
 * different physical location.
 */

const OSM_CATEGORY_MAP: Record<string, string> = {
  // food & drink
  bar: 'food_drink', pub: 'food_drink', restaurant: 'food_drink', cafe: 'food_drink',
  coffee: 'food_drink', fast_food: 'food_drink', food_court: 'food_drink', ice_cream: 'food_drink',
  bakery: 'food_drink', deli: 'food_drink', brewery: 'food_drink', winery: 'food_drink',
  // social / entertainment
  nightclub: 'social', casino: 'social', cinema: 'social', theatre: 'social', arts_centre: 'social',
  community_centre: 'social', bowling_alley: 'social', pool_hall: 'social', billiards: 'social',
  amusement_arcade: 'social', gambling: 'social', music_venue: 'social', events_venue: 'social',
  // gym
  gym: 'gym', fitness_centre: 'gym', sports_centre: 'gym', yoga: 'gym', dance: 'gym',
  swimming_pool: 'gym', martial_arts: 'gym',
  // outdoor
  park: 'outdoor', garden: 'outdoor', nature_reserve: 'outdoor', beach: 'outdoor',
  playground: 'outdoor', stadium: 'outdoor', pitch: 'outdoor', track: 'outdoor',
  golf_course: 'outdoor', viewpoint: 'outdoor', forest: 'outdoor', water_park: 'outdoor',
  // medical
  hospital: 'medical', clinic: 'medical', pharmacy: 'medical', doctors: 'medical',
  dentist: 'medical', veterinary: 'medical',
  // grocery
  supermarket: 'grocery', convenience: 'grocery', marketplace: 'grocery', greengrocer: 'grocery',
  butcher: 'grocery', deli_food: 'grocery',
  // education
  school: 'education', college: 'education', university: 'education', library: 'education',
  kindergarten: 'education',
  // business — a shop is retail, never assumed to be a grocery store
  bank: 'business', office: 'business', coworking_space: 'business', company: 'business',
  clothes: 'business', clothing: 'business', fashion: 'business', shoes: 'business',
  bags: 'business', jewelry: 'business', gift: 'business', books: 'business',
  electronics: 'business', furniture: 'business', toys: 'business', sports: 'business',
  music: 'business', department_store: 'business', mall: 'business', variety_store: 'business',
  // religion
  place_of_worship: 'religion', church: 'religion', mosque: 'religion', synagogue: 'religion',
  temple: 'religion', shrine: 'religion',
  // public
  post_office: 'public', police: 'public', fire_station: 'public', townhall: 'public',
  courthouse: 'public', museum: 'public', monument: 'public', memorial: 'public', attraction: 'public',
  // residential
  house: 'home', apartments: 'home', residential: 'home', dwelling: 'home', detached: 'home',
  terrace: 'home', condominium: 'home', townhouse: 'home', bungalow: 'home',
  // hotel
  hotel: 'hotel', hostel: 'hotel', motel: 'hotel', guest_house: 'hotel',
  // transportation
  bus_station: 'transportation', train_station: 'transportation', airport: 'transportation',
};

/** The venue type the existing activity options already understand. */
const BUSINESS_TYPE_MAP: Record<string, string> = {
  bowling_alley: 'bowling_alley',
  pool_hall: 'pool_hall',
  billiards: 'pool_hall',
  bar: 'bar', pub: 'bar', tavern: 'bar', nightclub: 'nightclub',
  restaurant: 'restaurant', fast_food: 'fast_food_restaurant', cafe: 'cafe', coffee: 'cafe',
  bakery: 'bakery', deli: 'deli', ice_cream: 'ice_cream_shop',
  gym: 'gym', fitness_centre: 'gym', yoga: 'yoga_studio', dance: 'dance_studio',
  swimming_pool: 'swimming_pool', sports_centre: 'sports_centre',
  supermarket: 'supermarket', convenience: 'convenience_store', grocery: 'grocery_store',
  pharmacy: 'pharmacy', clinic: 'clinic', hospital: 'hospital', dentist: 'dentist',
  school: 'school', university: 'university', college: 'college', library: 'library',
  cinema: 'cinema', theatre: 'theatre', casino: 'casino', amusement_arcade: 'arcade',
  place_of_worship: 'place_of_worship', bank: 'bank', office: 'office',
  hotel: 'hotel', hostel: 'hostel', museum: 'museum',
  clothes: 'clothing_store', clothing: 'clothing_store', fashion: 'clothing_store',
  shoes: 'shoe_store', bags: 'accessories_store', jewelry: 'accessories_store',
  books: 'bookstore', electronics: 'electronics_store', furniture: 'home_goods_store',
  department_store: 'mall', mall: 'mall',
};

function normalizeText(value: string | undefined | null): string {
  return String(value || '')
    .trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function categoryOf(props: any): string {
  const value = String(props?.osm_value || props?.type || '').toLowerCase();
  const key = String(props?.osm_key || '').toLowerCase();
  if (OSM_CATEGORY_MAP[value]) return OSM_CATEGORY_MAP[value];
  // Any other kind of shop is retail, not food.
  if (key === 'shop') return 'business';
  if (key === 'tourism' && value === 'hotel') return 'hotel';
  return 'generic';
}

function businessTypeOf(props: any): string {
  const value = String(props?.osm_value || props?.type || '').toLowerCase();
  return BUSINESS_TYPE_MAP[value] || '';
}

function formatAddress(props: any): string {
  const street = props?.housenumber && props?.street ? `${props.housenumber} ${props.street}` : props?.street;
  const locality = props?.city || props?.town || props?.village || props?.district || props?.locality;
  return [street, locality, props?.state, props?.postcode, props?.country].filter(Boolean).join(', ');
}

function placeKeyOf(props: any, latitude: number, longitude: number, address: string): string {
  if (props?.osm_id && props?.osm_type) return `osm:${props.osm_type}:${props.osm_id}`;
  return `addr:${normalizeText(address)}@${latitude.toFixed(5)},${longitude.toFixed(5)}`;
}

function toCandidate(feature: any) {
  const props = feature?.properties || {};
  const [longitude, latitude] = feature?.geometry?.coordinates || [];
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  const address = formatAddress(props);
  const name = props.name || props.street || '';
  if (!name) return null;
  return {
    place_key: placeKeyOf(props, latitude, longitude, address),
    name,
    address,
    city: props.city || props.town || props.village || props.district || '',
    region: props.state || '',
    country: props.country || '',
    postal_code: props.postcode || '',
    latitude,
    longitude,
    category: categoryOf(props),
    business_type: businessTypeOf(props),
    osm_type: props.osm_value || props.type || '',
    osm_category: props.osm_key || '',
    osm_place_id: props.osm_id ? String(props.osm_id) : '',
    hours: props.opening_hours || null,
    website: props.website || props['contact:website'] || null,
    source_tags: {
      website: props.website || props['contact:website'] || '',
      phone: props.phone || props['contact:phone'] || '',
      opening_hours: props.opening_hours || '',
      outdoor_seating: props.outdoor_seating || '',
      wheelchair: props.wheelchair || '',
      cuisine: props.cuisine || '',
      building: props.building || '',
    },
  };
}

async function photonSearch(query: string) {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=15&lang=en`;
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Pocketfriend/1.0' } });
  if (!res.ok) throw new Error('Place search is unavailable right now. Please try again.');
  const data = await res.json();
  return Array.isArray(data?.features) ? data.features : [];
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const query = String(body?.query || '').trim();
    const confirmPlaceKey = body?.confirmPlaceKey ? String(body.confirmPlaceKey) : null;

    // ── The user selected one exact place from the results ────────────────────
    if (confirmPlaceKey) {
      const existing = await base44.entities.VerifiedRealLocation.filter({ place_key: confirmPlaceKey });
      if (existing.length > 0) {
        const saved = existing[0];
        return Response.json({
          status: 'verified',
          place: {
            id: saved.id,
            place_key: saved.place_key,
            name: saved.place_name,
            address: saved.formatted_address,
            city: saved.city || '',
            region: saved.state || '',
            country: saved.country || '',
            latitude: saved.latitude,
            longitude: saved.longitude,
            category: saved.app_location_category,
            business_type: saved.business_type || '',
            hours: saved.operating_hours_raw || null,
            image_url: saved.image_url || null,
            linked_location_reference_id: saved.linked_location_reference_id || null,
            enriched: !!saved.place_description || (saved.zones || []).length > 0,
          },
        });
      }

      const candidate = body?.candidate;
      if (!candidate?.place_key || !candidate?.name) {
        return Response.json({ error: 'That place could not be confirmed. Please search again.' }, { status: 400 });
      }

      const saved = await base44.entities.VerifiedRealLocation.create({
        place_name: candidate.name,
        place_key: candidate.place_key,
        search_key: normalizeText(`${candidate.name} ${candidate.city || ''} ${candidate.region || ''}`),
        formatted_address: candidate.address || '',
        city: candidate.city || '',
        state: candidate.region || '',
        country: candidate.country || '',
        postal_code: candidate.postal_code || '',
        latitude: candidate.latitude,
        longitude: candidate.longitude,
        osm_category: candidate.osm_category || '',
        osm_type: candidate.osm_type || '',
        osm_place_id: candidate.osm_place_id || '',
        source_tags: candidate.source_tags || {},
        app_location_category: candidate.category || 'generic',
        category_source: 'osm',
        business_type: candidate.business_type || '',
        official_website: candidate.website || '',
        operating_hours_raw: candidate.hours || null,
        source_provider: 'photon',
        verified: true,
        enrichment_status: 'not_started',
      });

      return Response.json({
        status: 'verified',
        place: {
          id: saved.id,
          place_key: saved.place_key,
          name: saved.place_name,
          address: saved.formatted_address,
          city: saved.city,
          region: saved.state,
          country: saved.country,
          latitude: saved.latitude,
          longitude: saved.longitude,
          category: saved.app_location_category,
          business_type: saved.business_type || '',
          hours: saved.operating_hours_raw || null,
          image_url: null,
          linked_location_reference_id: null,
          enriched: false,
        },
      });
    }

    // ── Search worldwide by whatever the user typed ───────────────────────────
    if (!query) return Response.json({ error: 'Enter a place to search for.' }, { status: 400 });

    const features = await photonSearch(query);
    const seen = new Set<string>();
    const candidates: any[] = [];
    for (const feature of features) {
      const candidate = toCandidate(feature);
      if (!candidate) continue;
      if (seen.has(candidate.place_key)) continue;
      seen.add(candidate.place_key);
      candidates.push(candidate);
    }

    if (candidates.length === 0) {
      return Response.json({
        status: 'not_found',
        message: `No place matched "${query}". Try adding a city, region, country or postal code.`,
      });
    }

    // A place this account already saved is offered as its existing destination.
    const keys = candidates.map((c) => c.place_key);
    const saved = await base44.entities.VerifiedRealLocation.filter({ place_key: { $in: keys } });
    const savedByKey = new Map(saved.map((s: any) => [s.place_key, s]));

    return Response.json({
      status: 'results',
      candidates: candidates.map((c) => {
        const existing: any = savedByKey.get(c.place_key);
        return {
          ...c,
          saved_location_id: existing?.id || null,
          linked_location_reference_id: existing?.linked_location_reference_id || null,
        };
      }),
    });
  } catch (error) {
    console.error('[validateRealLocation]', error?.message);
    return Response.json({ error: error?.message || 'Place search failed.' }, { status: 500 });
  }
});