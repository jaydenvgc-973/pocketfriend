/**
 * instantImagePresenceAuthority
 *
 * Instant Image is the character's CURRENT moment. Current resolved presence is the only
 * authority for WHERE that moment is. A narrative can add context to that moment — what
 * they are doing, which room, who is with them — but it can never move it.
 *
 * A narrative that asserts a different place than the character's presence is not "older
 * context": it describes a moment that has already passed, so it is excluded from the
 * request entirely (not ranked lower, not weighted down). That decision is made from the
 * PLACE the narrative asserts — never from how much time has passed, and never by
 * generating or requiring a new narrative first.
 */

const norm = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

function mentions(text, term) {
  if (!text || !term) return false;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(text);
}

// Presence states that mean the character is definitively somewhere other than home.
const AWAY_FROM_HOME = [
  'at_work', 'at_school', 'visiting', 'traveling', 'under_supervision',
  'temporary_housing', 'incarcerated', 'house_arrest', 'confined', 'hospitalized',
  'rabbit_hole',
];

export function buildInstantImagePresenceAuthority({ character, presenceStatus = null }) {
  const locationId = character?.resolved_current_location_id || null;
  const locationName = character?.resolved_current_location_name || null;
  const status = presenceStatus || character?.resolved_presence_status || null;

  // Every place this moment is NOT at. Only places the character is actually tied to are
  // listed, and only when they are not where the character is right now — so a character
  // who IS at work keeps work narratives, and one who is home does not.
  const conflictTerms = [];

  const workId = character?.occupation_location_id || character?.current_work_location_id || null;
  if (status !== 'at_work') {
    if (workId && workId !== locationId) conflictTerms.push(norm(character?.occupation_location_name));
    conflictTerms.push('at work', 'at the office', 'at the workplace', 'at their desk', 'on the clock');
  }

  const schoolId = character?.education_location_id || character?.current_school_location_id || null;
  if (status !== 'at_school') {
    if (schoolId && schoolId !== locationId) conflictTerms.push(norm(character?.education_location_name));
    conflictTerms.push('at school', 'in class', 'in the classroom', 'on campus', 'in a lecture');
  }

  if (AWAY_FROM_HOME.includes(status)) {
    conflictTerms.push('at home', 'back home', 'in their living room', 'in the bedroom at home');
  }

  const terms = conflictTerms.filter(term => term && term.length >= 3);

  return {
    locationId,
    locationName,
    presenceStatus: status,
    conflictTerms: terms,
    /**
     * The narratives that belong to the current moment, newest first. A narrative that
     * asserts a place the character is not at is dropped. An empty result is a valid
     * answer: the moment is built from presence, current activity and current state.
     */
    applicableNarratives(list) {
      const kept = [];
      let excludedCount = 0;
      for (const text of list || []) {
        const lowered = norm(text);
        if (!lowered) continue;
        if (terms.some(term => mentions(lowered, term))) {
          excludedCount += 1;
          continue;
        }
        kept.push(text);
      }
      return Object.assign(kept, { excludedCount });
    },
  };
}