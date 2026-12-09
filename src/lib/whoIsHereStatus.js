/**
 * whoIsHereStatus — what a person in Who's Here is ACTUALLY doing and where.
 *
 * A dwelling assignment says where someone lives. It never says they are there. This reads
 * the same authoritative presence the Homepage character card and the Travel location card
 * already display (`getCharacterLivePresence`) and turns it into one honest line:
 *
 *   With you · Sleeping        — physically here, in this scene, and what they are doing
 *   Here now                   — physically here while the user is only watching
 *   At home · S1, Isla Maravelle
 *   Working · The Maravelle Grand Resort, Isla Maravelle
 *   Out · Coral Bay Beach
 *
 * Nothing is invented: when the records do not support an activity or a place, only what
 * they do support is shown.
 */
import { getCharacterLivePresence } from '@/lib/locationResolutionEngine';

/** The place, without a verb the row already states. */
function placeOf(label) {
  return String(label || '').replace(/^Visiting\s+/i, '').trim() || null;
}

export function whoIsHereStatus({ person, record = null, locationMap = {}, inThisSpace = false, userPresent = true }) {
  const subject = record || person;
  if (!subject?.id) return null;
  const live = getCharacterLivePresence(subject, locationMap);

  // Physically here, in the space this scene occupies.
  if (inThisSpace) {
    // What they are doing, when it is something other than simply being home.
    const activity = live.status === 'home' || live.status === 'visiting' || live.status === 'at_location'
      ? null
      : live.label;
    return {
      state: 'here',
      label: userPresent ? 'With you' : 'Here now',
      detail: activity || null,
    };
  }

  switch (live.status) {
    case 'at_work':
      return { state: 'out', label: 'Working', detail: live.sublabel || null };
    case 'at_school':
      return { state: 'out', label: 'At school', detail: live.sublabel || null };
    case 'sleeping':
      return { state: 'out', label: 'Sleeping', detail: live.sublabel || null };
    case 'napping':
      return { state: 'out', label: 'Napping', detail: live.sublabel || null };
    case 'resting':
      return { state: 'out', label: 'Resting', detail: live.sublabel || null };
    case 'hospitalized':
      return { state: 'out', label: 'Hospitalized', detail: live.sublabel || null };
    case 'incarcerated':
      return { state: 'out', label: 'Incarcerated', detail: live.sublabel || null };
    case 'house_arrest':
      return { state: 'out', label: 'House arrest', detail: live.sublabel || null };
    case 'home':
      return { state: 'home', label: 'At home', detail: live.sublabel || null };
    case 'visiting':
    case 'at_location':
      return { state: 'out', label: 'Out', detail: placeOf(live.label) || live.sublabel || null };
    default:
      return { state: 'out', label: live.label || 'Out', detail: live.sublabel || null };
  }
}