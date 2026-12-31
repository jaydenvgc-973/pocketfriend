/**
 * CHARACTER AGE SYSTEM
 * 
 * Rules:
 * - Age < 5: DO NOT leave home, MUST have sitter if no guardian
 * - Age < 15: CANNOT be alone, MUST have sitter present
 * - Age < 21: CANNOT visit bars, nightclubs
 * - Age unknown + npc_fictitious/npc_family → assume ADULT
 * - Age unknown + active_created → assume ADULT (no restriction)
 */

/**
 * Calculate character age from birthday or age field.
 *
 * STRICT RULES — no loose coercion:
 *   - age === 0 is a valid numeric age (zero years old). Do NOT collapse it with null/missing.
 *   - age === "" (empty string) is treated as MISSING, not as 0.
 *   - age === null / undefined / missing field is treated as MISSING.
 *   - Number("") is never used.
 *   - if (!age) is never used (would incorrectly treat 0 as falsy).
 *
 * Returns: number (0 or greater) if age is known, or null if genuinely unknown.
 */
export function getCharacterAge(character) {
  if (!character) return null;

  const rawAge = character.age;

  // Missing / blank / null age is NOT the end of the answer: a recorded birthday below
  // establishes the age just as well, so these fall through to the birthday calculation
  // instead of stopping here. (This branch used to return null first, which made the
  // birthday below unreachable and reported every birthday-only character as unknown.)

  // Numeric age (including 0) — trust it directly
  if (typeof rawAge === 'number' && Number.isFinite(rawAge) && rawAge >= 0) {
    return Math.floor(rawAge);
  }

  // String that looks like a valid non-negative integer — parse strictly
  if (typeof rawAge === 'string') {
    const parsed = parseInt(rawAge, 10);
    if (!isNaN(parsed) && parsed >= 0 && String(parsed) === rawAge.trim()) {
      return parsed;
    }
    // Malformed string (e.g. "abc", "0.5") → no usable numeric age; fall through to
    // the birthday rather than declaring the character's age unknown.
  }

  // Calculate from birthday if age field is absent/unparseable
  if (character.birthday) {
    const today = new Date();
    const birth = new Date(character.birthday);
    if (!isNaN(birth.getTime())) {
      let age = today.getFullYear() - birth.getFullYear();
      const monthDiff = today.getMonth() - birth.getMonth();
      if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
        age--;
      }
      return age >= 0 ? age : null;
    }
  }

  return null;
}

/**
 * ADULTHOOD — the application's established rule, read through the same age authority.
 *
 * A known age decides it: adultAge or older is an adult, below it is not. A recorded
 * birthday establishes the same thing, because getCharacterAge derives the age from it.
 *
 * When no age can be determined the character is an ADULT. That is how the rest of the
 * app already treats them — canCharacterTravel, requiresSitter and the age communication
 * rules all assume adult for an unknown age, because most NPCs are created without a
 * birthdate. An empty age field is never proof of a minor.
 *
 * The single exception is an explicitly established minor identity: a developmental stage
 * recorded on the character (age_range such as "child", "toddler", "teenager") keeps them
 * a minor even when no numeric age or birthday exists. Missing age data never overrides
 * an established minor.
 */
const MINOR_STAGE_WORDS = ['infant', 'baby', 'toddler', 'child', 'kid', 'teen', 'adolescent', 'minor', 'juvenile'];

export function isAdultCharacter(character, adultAge = 18) {
  if (!character) return false;

  const age = getCharacterAge(character);
  if (age !== null) return age >= adultAge;

  // No numeric age and no usable birthday — fall back to the established stage.
  const stage = typeof character.age_range === 'string' ? character.age_range.toLowerCase() : '';
  if (stage && MINOR_STAGE_WORDS.some((word) => stage.includes(word))) return false;

  return true;
}

/**
 * Check if character can travel independently
 * Returns { canTravel: boolean, reason: string | null }
 */
export function canCharacterTravel(character) {
  const age = getCharacterAge(character);
  
  // If age is unknown and character type suggests adult → allow
  if (age === null) {
    if (character.character_type === 'npc_fictitious' || character.character_type === 'npc_family_member') {
      // Assume adult for NPCs without age
      return { canTravel: true, reason: null };
    }
    // Active characters without age are allowed (assume adult)
    return { canTravel: true, reason: null };
  }
  
  // Age < 5: cannot leave home
  if (age < 5) {
    return { canTravel: false, reason: 'Too young to travel (under 5)' };
  }
  
  return { canTravel: true, reason: null };
}

/**
 * Check if character requires a sitter when alone
 * Returns { requiresSitter: boolean, reason: string | null }
 */
export function requiresSitter(character) {
  const age = getCharacterAge(character);
  
  // If age unknown → assume adult → no sitter needed
  if (age === null) {
    return { requiresSitter: false, reason: null };
  }
  
  // Age < 15: requires sitter if alone
  if (age < 15) {
    return { requiresSitter: true, reason: `Child (age ${age}) requires supervision` };
  }
  
  return { requiresSitter: false, reason: null };
}

/**
 * Check if character can visit a specific location type
 * Returns { canVisit: boolean, reason: string | null }
 */
export function canVisitLocation(character, locationCategory) {
  const age = getCharacterAge(character);
  
  // Age < 21: cannot visit bars/nightclubs
  const restricted21Categories = ['social', 'food_drink'];
  
  if (age !== null && age < 21 && restricted21Categories.includes(locationCategory)) {
    // Check subtype for more specific restrictions
    if (locationCategory === 'social' || locationCategory === 'food_drink') {
      const subtype = character.subtype || character.category_subtype || '';
      const barLike = ['bar', 'nightclub', 'club', 'lounge', 'dive_bar', 'cocktail_bar', 'dance_club'];
      if (typeof subtype === 'string' && barLike.some(b => subtype.toLowerCase().includes(b))) {
        return { canVisit: false, reason: `Too young (${age}) to visit bars/clubs (21+)` };
      }
      if (Array.isArray(subtype) && subtype.some(s => barLike.some(b => s.toLowerCase().includes(b)))) {
        return { canVisit: false, reason: `Too young (${age}) to visit bars/clubs (21+)` };
      }
    }
  }
  
  return { canVisit: true, reason: null };
}

/**
 * Check if character can be at home location
 * All ages can be at home
 */
export function canBeAtHome(character) {
  return { canBeAtHome: true, reason: null };
}

/**
 * Determine effective supervision status
 * Returns { supervised: boolean, sitterNeeded: boolean, sitterPresent: boolean, message: string }
 */
export function getSupervisionStatus(character, otherCharactersAtLocation = []) {
  const { requiresSitter: needsSitter } = requiresSitter(character);
  
  if (!needsSitter) {
    return { supervised: true, sitterNeeded: false, sitterPresent: false, message: null };
  }
  
  // Check for potential supervisors (adults, family members, or hired sitters)
  const adults = otherCharactersAtLocation.filter(c => {
    const otherAge = getCharacterAge(c);
    // Adult if age >= 15 OR age is unknown (assume adult)
    return otherAge === null || otherAge >= 15;
  });
  
  const supervised = adults.length > 0;
  
  return {
    supervised,
    sitterNeeded: true,
    sitterPresent: supervised,
    message: supervised 
      ? `${character.name || 'Character'} is supervised by ${adults.map(a => a.name).join(', ')}`
      : `${character.name || 'Character'} needs a sitter`
  };
}

/**
 * Get all characters who could potentially be supervisors for a child
 */
export function getPotentialSupervisors(childCharacter, otherCharacters = []) {
  const childAge = getCharacterAge(childCharacter);
  
  if (childAge === null || childAge >= 15) {
    return []; // No supervision needed
  }
  
  // Adults (age >= 15 or unknown age) can supervise
  return otherCharacters.filter(c => {
    const age = getCharacterAge(c);
    return age === null || age >= 15;
  });
}

// ── CHRONOLOGICAL PROFILE FIELDS ─────────────────────────────────────────────
// A recorded birthday establishes two things that belong on the character record itself:
// the birth year, and the current chronological age. Writing them where the birthday is
// written keeps the record accurate for every reader, instead of each surface working the
// age out separately. `appearance_age` is a different thing entirely and is never touched
// here.
//
// The app's own time is America/New_York, so a birthday rolls over at midnight Eastern.

const EASTERN = 'America/New_York';

function easternDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);
  const read = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: read('year'), month: read('month'), day: read('day') };
}

/** A recorded birthday as its own year / month / day, read without any timezone shift. */
export function parseBirthday(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim();
  const match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return { year, month, day };
    return null;
  }
  const parsed = new Date(text);
  if (isNaN(parsed.getTime())) return null;
  return { year: parsed.getUTCFullYear(), month: parsed.getUTCMonth() + 1, day: parsed.getUTCDate() };
}

/**
 * The birth year and current age a birthday establishes, ready to write onto the character.
 * Returns {} when there is no readable birthday — nothing is ever invented from an age range.
 */
export function chronologicalProfileFields(birthday, now = new Date()) {
  const born = parseBirthday(birthday);
  if (!born) return {};
  const today = easternDateParts(now);
  let age = today.year - born.year;
  if (today.month < born.month || (today.month === born.month && today.day < born.day)) age -= 1;
  if (age < 0) return { birth_year: born.year };
  return { birth_year: born.year, age };
}