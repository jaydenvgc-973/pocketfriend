/**
 * sceneUserPerson.js — the account holder as a person of the current scene.
 *
 * Wherever someone who is here can be chosen — who does it, who it is aimed at — the user
 * is one of those people, shown with their own current avatar so their row is never a bare
 * initial. Watching a scene means being absent, so an observer is never added.
 */
export function sceneUserPerson(currentUser, displayName, observeMode) {
  if (observeMode || !currentUser?.id) return null;
  const avatar = currentUser?.generated_avatar_urls?.[0] || currentUser?.avatar_url || null;
  return {
    id: currentUser.id,
    name: displayName,
    avatar_url: avatar,
    image_avatar_url: avatar,
    isUser: true,
    is_adult: true,
  };
}