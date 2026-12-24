/**
 * The account holder's avatar — one authority for the whole app.
 *
 * The avatar selected for the profile is the account's first generated avatar
 * (`generated_avatar_urls[0]`), which is what Profile, Home, Scenes, Chat, Text, Travel and
 * Settings all show. `selected_avatar_url` and `user_avatar_url` are stale legacy fields that
 * nothing writes any more: they must never be read, because a stale picture would then stand
 * in for the avatar the user actually selected.
 *
 * Use this everywhere a user avatar is needed, so no page can drift to another source.
 */
export function resolveUserAvatar(user) {
  if (!user) return null;
  return user.generated_avatar_urls?.[0] || user.avatar_url || null;
}