/**
 * realEstateListings — the residential spaces VGC Realty may show to THIS account.
 *
 * VGC Realty is a shared business, but sharing the office never shares the homes. A
 * listing is included only when the account may actually assign it as a home — its own
 * residences, and the established shared residences (Gateway House, or a property its
 * owner designated as shared). Another account's private residence is never listed, even
 * when it is empty.
 *
 * Each individual residence inside a property is its own listing: an apartment in a
 * building is not the building. Occupancy comes from the residence's own resident
 * assignments — someone being at work or asleep does not empty it — and the lock is the
 * residence's own Residence Assignment Lock.
 */
import { canAssignAsHome } from '@/lib/residentialEligibility';
import { getResidentialUnits } from '@/lib/residentialUnits';
import { isResidenceLocked } from '@/lib/residenceAssignmentLock';

/**
 * A place a realtor actually shows: a home, or a residential building whose apartments are
 * configured. A jail's cells, a hospital's patient rooms, a hotel's rooms and a school's
 * dorm rooms keep their own established housing pathways — they are not homes on the market,
 * and an outdoor living space is not an apartment.
 */
const SHOWABLE_CATEGORIES = new Set(['home', 'generic']);

export function isResidentialProperty(location) {
  if (!location) return false;
  if (location.is_confinement_facility) return false;
  if (!SHOWABLE_CATEGORIES.has(String(location.category || '').toLowerCase())) return false;
  return true;
}

/** A residence someone could move into — never an unhoused living space. */
const isShowableUnit = (unit) => unit?.unit_id && unit.living_space_kind !== 'unhoused_living_space';

/**
 * Every residence this account may move into.
 * Each entry: { id, location, unit, name, propertyName, occupantIds, locked }.
 */
export function buildRealEstateListings({ locations = [], currentUser = null } = {}) {
  const listings = [];

  for (const location of locations || []) {
    if (!isResidentialProperty(location)) continue;
    if (!canAssignAsHome(location, currentUser)) continue;

    const units = getResidentialUnits(location).filter(isShowableUnit);

    // A property that is not itself a home is listed only through the residences inside it.
    if (units.length === 0 && String(location.category || '').toLowerCase() !== 'home') continue;

    if (units.length > 0) {
      for (const unit of units) {
        listings.push({
          id: `${location.id}:${unit.unit_id}`,
          location,
          unit,
          name: unit.unit_name,
          propertyName: location.name,
          occupantIds: unit.occupant_character_ids || [],
          locked: isResidenceLocked(location.resident_housing_context, unit.unit_id),
        });
      }
      continue;
    }

    listings.push({
      id: location.id,
      location,
      unit: null,
      name: location.name,
      propertyName: location.name,
      occupantIds: location.resident_character_ids || [],
      locked: false,
    });
  }

  return listings.sort((a, b) =>
    `${a.propertyName} ${a.name}`.localeCompare(`${b.propertyName} ${b.name}`));
}

/** What a listing is, in one line: its property, and the residence inside it when it has one. */
export function listingLabel(listing) {
  if (!listing) return '';
  return listing.unit ? `${listing.propertyName} · ${listing.name}` : listing.name;
}

/**
 * The zones a tour of this listing walks through, with the images and descriptions that
 * belong to the residence itself. A unit keeps its own rooms and its own pictures; the
 * property's zones are used only for a property without configured residences.
 */
export function listingTourZones(listing) {
  const location = listing?.location;
  const unit = listing?.unit;
  const propertyZones = Array.isArray(location?.zones) ? location.zones : [];
  const imageOf = (zoneName) => {
    const propertyZone = propertyZones.find(
      (z) => String(z.zone_name || '').toLowerCase() === String(zoneName || '').toLowerCase());
    return propertyZone?.image_urls || [];
  };

  if (unit) {
    const unitImages = Array.isArray(unit.zone_images) ? unit.zone_images : [];
    const unitDescriptions = Array.isArray(unit.zone_descriptions) ? unit.zone_descriptions : [];
    const names = [...new Set([...(unit.zone_names || []), unit.zone_name].filter(Boolean))];
    return names.map((zoneName) => ({
      zone_name: zoneName,
      zone_description:
        unitDescriptions.find((d) => d.zone_name === zoneName)?.description
        || unit.description
        || '',
      image_urls: unitImages.filter((img) => img.zone_name === zoneName).map((img) => img.url)
        .concat(imageOf(zoneName)),
    }));
  }

  return propertyZones.map((zone) => ({
    zone_name: zone.zone_name,
    zone_description: zone.zone_description || '',
    image_urls: zone.image_urls || [],
  }));
}