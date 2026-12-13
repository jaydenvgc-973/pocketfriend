/**
 * accountOwnership — whether a character belongs to the signed-in account.
 *
 * Three outcomes, never two:
 *
 *   "owned"    — the record states this account owns it (owner_email, owner_user_id), or it
 *                is one of this account's own loaded character records.
 *   "other"    — the record states a different account owns it. That is the only violation.
 *   "unknown"  — the record carries no authoritative ownership statement at all.
 *
 * "unknown" is NOT ownership. A character created by the app's own service account on a
 * user's behalf carries no ownership statement in created_by: that says nothing about who
 * owns the character, and it certainly does not say the current account does. Callers that
 * need ownership resolve it from the authoritative record; callers that cannot are told the
 * answer is unknown rather than being given a false yes.
 */

const isServiceAccount = (value) => {
  const v = String(value || "").toLowerCase();
  if (!v) return false;
  return v.startsWith("service_")
    || v.startsWith("service+")
    || v.includes("@no-reply.base44.com")
    || v.includes("service+bc");
};

/**
 * @returns {"owned"|"other"|"unknown"}
 */
export function resolveOwnership(character, currentUser, ownedCharacterIds = null) {
  if (!character) return "unknown";
  if (ownedCharacterIds && typeof ownedCharacterIds.has === "function" && ownedCharacterIds.has(character.id)) {
    return "owned";
  }
  if (!currentUser) return "unknown";
  const email = String(currentUser.email || "").toLowerCase();
  const userId = String(currentUser.id || "");

  const ownerEmail = String(character.owner_email || "").toLowerCase();
  const ownerUserId = String(character.owner_user_id || "");
  if (ownerEmail) return email && ownerEmail === email ? "owned" : "other";
  if (ownerUserId) return userId && ownerUserId === userId ? "owned" : "other";

  // created_by is a legacy hint only. It can confirm ownership when it names this account
  // directly; a service account, or no value at all, establishes nothing either way.
  const createdBy = String(character.created_by || "").toLowerCase();
  if (createdBy && !isServiceAccount(createdBy)) {
    return email && createdBy === email ? "owned" : "unknown";
  }
  return "unknown";
}

/**
 * True only when ownership is established for this account. An unresolved record is never
 * treated as owned.
 */
export function isOwnedByAccount(character, currentUser, ownedCharacterIds = null) {
  return resolveOwnership(character, currentUser, ownedCharacterIds) === "owned";
}

/** True only when a different account is recorded as the owner. */
export function isOwnedByAnotherAccount(character, currentUser, ownedCharacterIds = null) {
  return resolveOwnership(character, currentUser, ownedCharacterIds) === "other";
}

/** True when the record states no ownership at all. */
export function hasUnknownOwnership(character, currentUser, ownedCharacterIds = null) {
  return resolveOwnership(character, currentUser, ownedCharacterIds) === "unknown";
}