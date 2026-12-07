/**
 * workplaceLivingSpaces — which living spaces belong to a business inside a property.
 *
 * A hotel inside a property is its own establishment, and its rooms and suites are real
 * residences of that property: people sleep there, and each one carries occupants, spaces,
 * pictures and a description like any other living space. The association between a room
 * and the hotel it belongs to is kept on the place itself, in the same per-space map the
 * residence's own assignments already use (`resident_housing_context`), beside its sleeping
 * space, its district reference and its assignment lock:
 *
 *   workplace_ref:<unitId>   workplace_id
 *
 * It is a designation only. It never moves, renames, creates or removes a residence, and it
 * never changes what the property or the business is. A living space with no designation
 * belongs to the property itself, exactly as before.
 */

const clean = (value) => (typeof value === "string" ? value.trim() : "");

export const workplaceRefKey = (unitId) => `workplace_ref:${unitId}`;

/** The business this living space belongs to, or "" when it is the property's own. */
export function readWorkplaceRef(context, unitId) {
  if (!unitId) return "";
  return clean((context || {})[workplaceRefKey(unitId)]);
}

/** The same map with this living space's business set, changed or removed. */
export function writeWorkplaceRef(context, unitId, workplaceId) {
  if (!unitId) return { ...(context || {}) };
  const next = { ...(context || {}) };
  const value = clean(workplaceId);
  if (value) next[workplaceRefKey(unitId)] = value;
  else delete next[workplaceRefKey(unitId)];
  return next;
}

/** True when this living space belongs to a business inside the property. */
export function isWorkplaceLivingSpace(context, unit) {
  return Boolean(readWorkplaceRef(context, unit?.unit_id));
}

/** The living spaces of one business, in their existing order. */
export function livingSpacesOfWorkplace(units, context, workplaceId) {
  if (!workplaceId) return [];
  return (units || []).filter(u => readWorkplaceRef(context, u.unit_id) === workplaceId);
}

/** The same map with every living space of one business released back to the property. */
export function releaseWorkplaceLivingSpaces(context, units, workplaceId) {
  if (!workplaceId) return { ...(context || {}) };
  let next = { ...(context || {}) };
  (units || []).forEach(u => {
    if (readWorkplaceRef(next, u.unit_id) === workplaceId) next = writeWorkplaceRef(next, u.unit_id, "");
  });
  return next;
}