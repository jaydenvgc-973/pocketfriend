/**
 * familyDesignations — the two Family designations that are not family titles.
 *
 * "Other" means the specific relationship is known, but its title is not one of the
 * standard family options. "Unknown Connection" means a family connection exists, but
 * the exact nature of that relationship has not been established.
 *
 * Neither is a word a person says out loud, so nothing here ever turns either one into
 * a family title in a character's mouth. The existence of the connection is what the
 * user recorded; what the character actually knows stays with the character's own
 * memories and established history.
 */

export const UNKNOWN_CONNECTION = "unknown connection";

const norm = (type) => String(type || "").trim().toLowerCase();

/** True for the two designations that must never be spoken as a family title. */
export function isUndeterminedFamilyDesignation(type) {
  const t = norm(type);
  return t === UNKNOWN_CONNECTION || t === "other";
}

/** What the Family list shows for a designation. */
export function familyDesignationLabel(type) {
  const t = norm(type);
  if (t === UNKNOWN_CONNECTION) return "Unknown Connection";
  if (t === "other") return "Other";
  return type;
}

/** How the connection reads inside a facts list — a phrase, never a title. */
export function familyDesignationPhrase(type) {
  const t = norm(type);
  if (t === UNKNOWN_CONNECTION) return "family connection (exact relationship not established)";
  if (t === "other") return "family member (relationship known)";
  return type;
}

/** How the connection is written into records — a description, never a title. */
export function familyConnectionDescription(ownerName, personName, type) {
  const t = norm(type);
  if (t === UNKNOWN_CONNECTION) {
    return `${personName} is family to ${ownerName}. The exact family connection between them has not been established.`;
  }
  if (t === "other") {
    return `${personName} is a family member of ${ownerName}. The relationship is known; its title is simply not one of the standard family options.`;
  }
  return `${personName} is ${ownerName}'s ${type}.`;
}

/**
 * The line a character's own prompt uses for one family member. Returns null when the
 * designation is a normal title (the caller keeps its existing familiar-term wording).
 */
export function familyMemberPromptLine(name, type) {
  const t = norm(type);
  if (t === UNKNOWN_CONNECTION) {
    return `${name} — the family connection between you has not been established, and you do not know how you are related. Never call them a family title and never call them "my unknown connection". Do not announce that you are family unless your own memories and history already establish it; if the connection comes up, speak only of not knowing the exact relationship.`;
  }
  if (t === "other") {
    return `${name} — a family member of yours. The relationship itself is known to you, even though its title is not one of the usual ones. Never call them "my other" or a family title that is not established; refer to them by name or describe the relationship in your own words.`;
  }
  return null;
}