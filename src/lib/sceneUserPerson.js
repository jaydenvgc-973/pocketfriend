/**
 * sceneUserPerson.js — the account holder as a person of the current scene.
 *
 * Wherever someone who is here can be chosen — who does it, who it is aimed at — the user
 * is one of those people, shown with their own current avatar so their row is never a bare
 * initial. Watching a scene means being absent, so an observer is never added.
 */
export function sceneUserPerson(currentUser, displayName, observeMode) {
  if (observeMode || !currentUser?.id) return null;
  // The current avatar, in the order the app already stores it. Only when none exists does
  // the selector fall back to an initial.
  const avatar = currentUser?.generated_avatar_urls?.[0]
    || currentUser?.avatar_url
    || currentUser?.image_avatar_url
    || currentUser?.profile_image_url
    || null;
  return {
    id: currentUser.id,
    name: displayName,
    avatar_url: avatar,
    image_avatar_url: avatar,
    isUser: true,
    is_adult: true,
  };
}