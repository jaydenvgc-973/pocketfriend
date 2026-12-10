/**
 * internalSpaces — the specific space inside a place that an autonomous move is going to.
 *
 * Inside a World the property, the businesses operating inside it and its Communal / Public
 * Spaces all share the World's own location id. A move that names only the location has not
 * arrived anywhere specific, so this reads the spaces Places already keeps and chooses the
 * one the person's own Life Needs point at.
 *
 * Nothing is created, reassigned or inferred into an assignment. A private residence is
 * never chosen: visiting someone's apartment needs an invitation, not a need.
 */
export function chooseInternalSpace(char, location, vals) {
  if (!location) return null;
  const workplaces = Array.isArray(location.workplaces) ? location.workplaces : [];
  const communal = (location.environments || []).filter((e) => e?.id && e.type === 'community');
  const hunger = vals?.hunger ?? 100;
  const social = vals?.social ?? 100;
  const energy = vals?.energy ?? 100;
  const pickWorkplace = (pattern) => workplaces.find((w) => pattern.test(
    `${w.business_category || ''} ${w.business_type || ''} ${w.name || ''}`.toLowerCase()
  ));
  if (hunger < 45) {
    const food = pickWorkplace(/food_drink|restaurant|cafe|café|bar|diner|kitchen|bakery|grill|pizz|taqueria/);
    if (food?.workplace_id) return { spaceId: `workspace:${food.workplace_id}`, spaceName: food.name || null };
  }
  if (social < 45) {
    const socialPlace = pickWorkplace(/bar|club|lounge|social|entertainment|music|arcade/);
    if (socialPlace?.workplace_id) return { spaceId: `workspace:${socialPlace.workplace_id}`, spaceName: socialPlace.name || null };
  }
  if (communal.length > 0) {
    // An ordinary outing goes somewhere public inside the place — never a private home.
    const space = energy < 60 ? communal[0] : communal[0];
    return { spaceId: `communal:${space.id}`, spaceName: space.name || null };
  }
  return null;
}

/**
 * What a lived-in place can actually offer a need, read from the businesses and public
 * spaces it already contains.
 *
 * A World's own category is generic, so scoring it by that category alone said a World had
 * nothing to eat in, nothing to do and nobody to see — even when it holds a restaurant, a
 * bar and a beach. That is why its residents never went anywhere inside it. This is scoring
 * only: it never creates, assigns or moves anything.
 */
export function worldSpaceScore(location, vals) {
  if (!location) return 0;
  const venueTypes = location.venue_types || [];
  const isLivedIn = venueTypes.includes('world')
    || venueTypes.includes('shared_residence')
    || ['city', 'town', 'village', 'neighborhood', 'district', 'slum', 'state', 'country', 'campus']
      .includes(location.parent_location_type || '');
  if (!isLivedIn) return 0;
  const workplaces = Array.isArray(location.workplaces) ? location.workplaces : [];
  const communal = (location.environments || []).filter((e) => e?.id && e.type === 'community');
  const has = (pattern) => workplaces.some((w) => pattern.test(
    `${w.business_category || ''} ${w.business_type || ''} ${w.name || ''}`.toLowerCase()
  ));
  const hunger = vals?.hunger ?? 100;
  const social = vals?.social ?? 100;
  const mental = vals?.mental ?? 100;
  let bonus = 0;
  if (hunger < 50 && has(/food_drink|restaurant|cafe|café|bar|diner|kitchen|bakery|grill|pizz|taqueria/)) bonus += 3;
  if (social < 50 && has(/bar|club|lounge|social|entertainment|music|arcade/)) bonus += 3;
  if ((mental < 55 || hunger < 70) && communal.length > 0) bonus += 1;
  return bonus;
}