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

/**
 * Venue staff are people of the PLACE, not characters living a life. They have no sleep,
 * no hunger and no energy to restore; their availability is the place's operating
 * conditions and their role. They are never described as Sleeping.
 *
 * The Spawn NPC activity is a different thing: those are temporary CHARACTERS with their
 * own record, so they keep ordinary character status.
 */
const isVenueStaff = (subject) => {
  if (!subject) return false;
  if (subject.hasRecord === true) return false;
  const id = String(subject.id || "");
  if (subject.isNpc === true && (subject.npcType === "staff" || subject.role)) return true;
  if (id.startsWith("npc_") && subject.npcType !== "customer") return true;
  return false;
};

export function whoIsHereStatus({ person, record = null, locationMap = {}, inThisSpace = false, userPresent = true }) {
  const subject = record || person;
  if (!subject?.id) return null;

  if (isVenueStaff(subject)) {
    return {
      state: inThisSpace ? 'here' : 'out',
      label: inThisSpace ? (userPresent ? 'With you' : 'Here now') : 'On duty',
      detail: subject.role || subject.name || null,
    };
  }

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