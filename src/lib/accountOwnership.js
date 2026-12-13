/**
 * accountOwnership — whether a character belongs to the signed-in account.
 *
 * Reads the existing authoritative ownership fields only: owner_email, then owner_user_id.
 * `created_by` is a legacy fallback and is deliberately treated with care, because many
 * records were created by the app's own service account on a user's behalf — a service
 * account in created_by is evidence of nothing about who owns the character, so it is
 * never a reason to refuse.
 *
 * A character whose ownership cannot be established is never declared another account's:
 * only a recorded owner that genuinely differs is a violation. Names, scene participation,
 * relationships and the account that opened a scene establish nothing here.
 */

const isServiceAccount = (value) => {
  const v = String(value || "").toLowerCase();
  if (!v) return false;
  return v.startsWith("service_")
    || v.startsWith("service+")
    || v.includes("@no-reply.base44.com")
    || v.includes("service+bc");
};

export function isOwnedByAccount(character, currentUser, ownedCharacterIds = null) {
  if (!character) return false;
  // The account's own loaded character records are authoritative in their own right.
  if (ownedCharacterIds && typeof ownedCharacterIds.has === "function" && ownedCharacterIds.has(character.id)) {
    return true;
  }
  if (!currentUser) return false;
  const email = String(currentUser.email || "").toLowerCase();
  const userId = String(currentUser.id || "");
  const ownerEmail = String(character.owner_email || "").toLowerCase();
  const ownerUserId = String(character.owner_user_id || "");
  if (ownerEmail) return !!email && ownerEmail === email;
  if (ownerUserId) return !!userId && ownerUserId === userId;
  const createdBy = String(character.created_by || "").toLowerCase();
  // Created by the app on someone's behalf — not an ownership statement.
  if (!createdBy || isServiceAccount(createdBy)) return true;
  return !!email && createdBy === email;
}