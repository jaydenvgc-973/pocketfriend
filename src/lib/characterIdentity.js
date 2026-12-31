/**
 * characterIdentity.js
 *
 * The established identity of a person in this world, read from their own Character record.
 *
 * Gender is never inferred. It comes from Character.gender alone, and a name, nickname, alias,
 * stage name, initials, appearance or occupation never stands in for it. Only an explicitly
 * established male or female record carries a pronoun set: a nonconforming, other or unrecorded
 * gender has no pronouns assigned to it, so generated writing refers to that person by name and
 * phrases each sentence so no pronoun is needed.
 *
 * Age comes from Character.age, or is worked out from the recorded birthday in the app's own
 * time (America/New_York).
 *
 * Used wherever third-person content about a person is generated.
 */

const EASTERN = "America/New_York";

const PRONOUN_SETS = {
  male: { subject: "he", object: "him", possessive: "his" },
  female: { subject: "she", object: "her", possessive: "her" },
};

function easternParts(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: EASTERN,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const read = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: read("year"), month: read("month"), day: read("day") };
}

/** The person's age from their own record, or worked out from their recorded birthday. */
export function characterAge(character, now = new Date()) {
  const recorded = Number(character?.age);
  if (Number.isFinite(recorded) && recorded > 0) return recorded;

  const birthday = String(character?.birthday || "").slice(0, 10);
  let year = null;
  let month = null;
  let day = null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(birthday)) {
    const [y, m, d] = birthday.split("-").map(Number);
    year = y; month = m; day = d;
  } else if (Number(character?.birth_year) > 0) {
    year = Number(character.birth_year);
  }

  if (!year) return null;

  const today = easternParts(now);
  let age = today.year - year;
  if (month && (today.month < month || (today.month === month && today.day < day))) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

/**
 * The pronoun set this person's own record establishes, or null when it establishes none.
 * Null is never replaced by a guessed set.
 */
export function characterPronouns(character) {
  const gender = String(character?.gender || "").trim().toLowerCase();
  return PRONOUN_SETS[gender] || null;
}

/**
 * What a generator needs to write about this person correctly, in one line.
 * { gender, age, pronouns, line }
 */
export function describeCharacterIdentity(character) {
  const gender = String(character?.gender || "").trim().toLowerCase();
  const age = characterAge(character);
  const pronouns = characterPronouns(character);

  const name = String(character?.name || "This person").trim();
  const idPart = character?.id ? ` (id: ${character.id})` : "";
  const pronounsText = pronouns
    ? `${pronouns.subject}/${pronouns.object}/${pronouns.possessive}`
    : "not established — refer to them by name only, assigning none";

  return {
    gender: gender || null,
    age,
    pronouns,
    line: `- ${name}${idPart} — gender: ${gender || "not established"}; age: ${age != null ? age : "not established"}; pronouns: ${pronounsText}`,
  };
}