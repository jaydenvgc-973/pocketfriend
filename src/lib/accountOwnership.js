/**
 * accountOwnership — whether a character belongs to the signed-in account.
 *
 * Reads the existing authoritative ownership fields only (owner_email, then owner_user_id,
 * then the legacy created_by the rest of the app already falls back to). It never uses a
 * character's name, the scene participant list, a relationship, or the account that opened
 * a scene. Presence and interpersonal familiarity establish nothing here.
 */
export function isOwnedByAccount(character, currentUser) {
  if (!character || !currentUser) return false;
  const email = String(currentUser.email || "").toLowerCase();
  const userId = String(currentUser.id || "");
  const ownerEmail = String(character.owner_email || "").toLowerCase();
  const ownerUserId = String(character.owner_user_id || "");
  if (ownerEmail) return !!email && ownerEmail === email;
  if (ownerUserId) return !!userId && ownerUserId === userId;
  const createdBy = String(character.created_by || "").toLowerCase();
  return !!email && createdBy === email;
}