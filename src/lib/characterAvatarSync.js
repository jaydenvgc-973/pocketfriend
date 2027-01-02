/**
 * CHARACTER AVATAR SYNCHRONIZATION
 *
 * The avatar established on the character profile is authoritative.
 *
 * The Character entity keeps two avatar fields — `avatar_url` and `image_avatar_url` — and
 * the image-generation pipelines read both of them as the person's likeness. When only one
 * of them was written, the other kept an older picture, and that older picture was supplied
 * to generation alongside the current one (a temporary NPC's original avatar outliving the
 * avatar the user later set on the profile).
 *
 * Every profile avatar save writes both fields through this one payload, so the two can no
 * longer drift apart. No new field, entity or storage is introduced: the existing fields are
 * kept and stay synchronized.
 */

export function characterAvatarFields(avatarUrl) {
  if (!avatarUrl || typeof avatarUrl !== 'string') return {};
  return { avatar_url: avatarUrl, image_avatar_url: avatarUrl };
}

/** The authoritative avatar of a character record: the profile avatar first. */
export function authoritativeAvatarUrl(character) {
  return character?.avatar_url || character?.image_avatar_url || null;
}