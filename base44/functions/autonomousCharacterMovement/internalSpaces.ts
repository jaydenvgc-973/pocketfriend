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