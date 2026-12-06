const ZODIAC_DATE_RANGES = {
  "aries": { start: [3, 21], end: [4, 19] },
  "taurus": { start: [4, 20], end: [5, 20] },
  "gemini": { start: [5, 21], end: [6, 20] },
  "cancer": { start: [6, 21], end: [7, 22] },
  "leo": { start: [7, 23], end: [8, 22] },
  "virgo": { start: [8, 23], end: [9, 22] },
  "libra": { start: [9, 23], end: [10, 22] },
  "scorpio": { start: [10, 23], end: [11, 21] },
  "sagittarius": { start: [11, 22], end: [12, 21] },
  "capricorn": { start: [12, 22], end: [1, 19] },
  "aquarius": { start: [1, 20], end: [2, 18] },
  "pisces": { start: [2, 19], end: [3, 20] }
};

// The Create Character age ranges, with the exact age each one stands for when a birthday
// has to be generated from a range instead of a saved numeric age.
const AGE_RANGE_TO_AGE = {
  "early 20s": 22,
  "mid 20s": 25,
  "late 20s": 28,
  "early 30s": 32,
  "mid 30s": 35,
  "late 30s": 38,
  "40s+": 45
};

/**
 * The numeric age an age range stands for. Older records carry loose labels ("40s",
 * "middle aged") as well as the Create Character ranges, so those are read too. A label
 * that names no age at all ("adult") returns null — it is never guessed.
 */
export function ageFromRange(ageRange) {
  const key = String(ageRange || '').trim().toLowerCase();
  if (!key) return null;
  if (AGE_RANGE_TO_AGE[key] !== undefined) return AGE_RANGE_TO_AGE[key];
  if (/^(40s|40s\+|forties|middle[\s-]?aged)$/.test(key)) return 45;
  if (/^(50s|50s\+|fifties)$/.test(key)) return 55;
  if (/^(60s|60s\+|sixties)$/.test(key)) return 65;
  const m = key.match(/^(early|mid|late)\s*(20|30|40|50|60)s$/);
  if (m) return Number(m[2]) + (m[1] === 'early' ? 2 : m[1] === 'mid' ? 5 : 8);
  return null;
}

/**
 * The age to use for a birthday: the saved exact age when there is one, otherwise the
 * age the range stands for. A saved numeric age is never replaced by a range.
 */
export function resolveAgeYears(age, ageRange) {
  const numeric = typeof age === 'number'
    ? age
    : (typeof age === 'string' && age.trim() !== '' ? Number(age) : NaN);
  if (Number.isFinite(numeric) && numeric >= 0) return Math.floor(numeric);
  return ageFromRange(ageRange);
}

/**
 * A birthday that belongs to the given zodiac sign AND produces the given age today.
 *
 * The date sits inside the sign's own range, and the birth year is chosen so the
 * character's current age is exactly the age asked for (a birthday later in the year than
 * today belongs to the previous year).
 *
 * @param {{zodiacSign?: string, age?: number|string|null, ageRange?: string|null}} args
 * @returns {string|null} YYYY-MM-DD, or null when there is not enough information
 */
export function calculateBirthdateForAge({ zodiacSign = null, age = null, ageRange = null } = {}) {
  if (!zodiacSign) return null;
  const years = resolveAgeYears(age, ageRange);
  if (years === null) return null;

  const range = ZODIAC_DATE_RANGES[String(zodiacSign).toLowerCase()];
  if (!range) return null;

  // A date safely inside the sign: a few days after the sign begins. It never crosses into
  // the next month (the earliest a sign starts is the 19th), so the sign always matches.
  const [month, startDay] = range.start;
  const day = Math.min(startDay + 5, 28);

  const today = new Date();
  const todayMonth = today.getMonth() + 1;
  const todayDay = today.getDate();
  let birthYear = today.getFullYear() - years;
  if (month > todayMonth || (month === todayMonth && day > todayDay)) birthYear -= 1;

  return `${birthYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Kept for existing callers: a birthday for a zodiac sign within an age range.
 */
export function calculateBirthdateFromZodiac(zodiacSign, ageRange) {
  return calculateBirthdateForAge({ zodiacSign, ageRange });
}

/** The zodiac sign a recorded birthday falls in. */
export function zodiacSignFromDate(dateString) {
  if (!dateString) return null;
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return null;
  const month = date.getMonth() + 1;
  const day = date.getDate();

  if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) return "aries";
  if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) return "taurus";
  if ((month === 5 && day >= 21) || (month === 6 && day <= 20)) return "gemini";
  if ((month === 6 && day >= 21) || (month === 7 && day <= 22)) return "cancer";
  if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) return "leo";
  if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) return "virgo";
  if ((month === 9 && day >= 23) || (month === 10 && day <= 22)) return "libra";
  if ((month === 10 && day >= 23) || (month === 11 && day <= 21)) return "scorpio";
  if ((month === 11 && day >= 22) || (month === 12 && day <= 21)) return "sagittarius";
  if ((month === 12 && day >= 22) || (month === 1 && day <= 19)) return "capricorn";
  if ((month === 1 && day >= 20) || (month === 2 && day <= 18)) return "aquarius";
  return "pisces";
}

/** The age a recorded birthday produces today. */
export function ageFromBirthday(dateString) {
  if (!dateString) return null;
  const birth = new Date(dateString);
  if (isNaN(birth.getTime())) return null;
  const today = new Date();
  let years = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) years--;
  return years >= 0 ? years : null;
}