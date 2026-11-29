// Religion context for the canonical character prompt.
// Extracted from entry.ts unchanged so the context builder stays within file limits.

export function resolveWorshipPlaceType(religion, locationType) {
  // Returns the natural-language word for the place of worship based on religion + location type.
  const rel = (religion || '').toLowerCase();
  if (rel.includes('christian') || rel.includes('catholic') || rel.includes('protestant') || rel.includes('baptist') || rel.includes('methodist') || rel.includes('evangelical') || rel.includes('mormon') || rel.includes('latter-day') || rel.includes('coptic') || rel.includes('orthodox')) return 'church';
  if (rel.includes('islam') || rel.includes('muslim') || rel.includes('sunni') || rel.includes('shia') || rel.includes('sufi')) return 'mosque';
  if (rel.includes('jewish') || rel.includes('judaism') || rel.includes('reform') || rel.includes('orthodox jewish') || rel.includes('conservative jewish')) return 'synagogue';
  if (rel.includes('hindu') || rel.includes('hinduism')) return 'mandir';
  if (rel.includes('buddhis')) return 'temple';
  if (rel.includes('sikh')) return 'gurdwara';
  // Fallback: use location subtype/category if available
  if (locationType === 'religion') return 'place of worship';
  return 'place of worship';
}

export function buildReligionBlock(character, worshipLocation = null) {
  const religion = (character.religion || '').trim();
  const hasReligion = religion && religion !== 'None' && religion.toLowerCase() !== 'none';

  // Resolve worship location name — prefer live-queried location over stored field
  const locationName = worshipLocation?.name || character.religious_location_name || null;

  // If neither religion nor worship location exists, nothing to inject
  if (!hasReligion && !locationName) return '';

  // Derive place type from religion first, then from location name/denomination
  let placeType = hasReligion ? resolveWorshipPlaceType(religion) : null;
  if (!placeType && locationName) {
    // Infer from location name
    const nameLower = (locationName + ' ' + (worshipLocation?.religion_denomination || '')).toLowerCase();
    if (nameLower.includes('church') || nameLower.includes('chapel') || nameLower.includes('cathedral') || nameLower.includes('baptist') || nameLower.includes('christian') || nameLower.includes('catholic') || nameLower.includes('methodist') || nameLower.includes('evangelical') || nameLower.includes('parish') || nameLower.includes('ministry')) placeType = 'church';
    else if (nameLower.includes('mosque') || nameLower.includes('masjid') || nameLower.includes('islamic')) placeType = 'mosque';
    else if (nameLower.includes('synagogue') || nameLower.includes('jewish') || nameLower.includes('temple') && nameLower.includes('jewish')) placeType = 'synagogue';
    else if (nameLower.includes('mandir') || nameLower.includes('hindu')) placeType = 'mandir';
    else if (nameLower.includes('temple') || nameLower.includes('buddhist') || nameLower.includes('monastery') || nameLower.includes('stupa')) placeType = 'temple';
    else if (nameLower.includes('gurdwara') || nameLower.includes('sikh')) placeType = 'gurdwara';
    else placeType = 'place of worship';
  }
  if (!placeType) placeType = 'place of worship';

  let block = '';

  if (hasReligion) {
    const levelDesc = {
      devout: 'deeply devout',
      moderate: 'moderately practicing',
      in_name_only: 'in name only — cultural identity, not active practice',
    }[character.belief_level] || 'practicing';
    block += `\nRELIGION: ${religion} (${levelDesc}). Faith shapes values, reactions to moral weight, community, guilt, comfort, and identity. Let this show naturally — do not lecture or recite scripture unless asked.`;
  }

  if (locationName) {
    const placeLabel = placeType !== 'place of worship' ? ` (your ${placeType})` : '';
    if (hasReligion) {
      block += `\nYou attend ${locationName}${placeLabel}. When referring to it, say "${locationName}" — not "religious location."`;
    } else {
      // Character attends without a set religion — exploring, family, community, volunteer, etc.
      block += `\nWORSHIP LOCATION: You are connected to ${locationName}${placeLabel}. You attend or are involved there even if you don't formally identify with a religion. Reference it naturally when relevant — do not claim a religion you don't have.`;
    }
  }

  return block ? `\n${block.trim()}\n` : '';
}