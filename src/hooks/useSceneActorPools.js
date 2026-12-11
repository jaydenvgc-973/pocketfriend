import { useMemo } from "react";
import { isInfantCharacter } from "@/lib/characterAgeStage";
import { sceneUserPerson } from "@/lib/sceneUserPerson";

/**
 * useSceneActorPools — WHO CAN BE CHOSEN as a person of this scene.
 *
 * The account holder is a person here like anyone else: they are offered wherever someone
 * who is here can be chosen — who does it, who it is aimed at — and always with their own
 * current avatar, never a bare initial. Watching is not presence, so an observer is never
 * added.
 */
export function useSceneActorPools({ observeMode, currentUser, displayName, selectedPeopleHere }) {
  const userScenePerson = useMemo(
    () => sceneUserPerson(currentUser, displayName, observeMode),
    [observeMode, currentUser?.id, currentUser?.generated_avatar_urls, currentUser?.avatar_url, displayName]
  );

  // The selected scene cast only: a coworker on shift, a resident or a background person of
  // the venue is here but not part of the scene, so they are never offered as the one doing it.
  const userPresentActors = useMemo(
    () => selectedPeopleHere.filter((c) => c?.id
      && !c.isUser
      && c.id !== currentUser?.id
      && c.isNpc !== true
      && !String(c.id).startsWith("npc_")
      && !isInfantCharacter(c)),
    [selectedPeopleHere.map((c) => c.id).join(','), currentUser?.id]
  );

  const activityActors = useMemo(() => {
    if (!userScenePerson) return userPresentActors;
    if (userPresentActors.some((c) => c.id === userScenePerson.id)) return userPresentActors;
    return [...userPresentActors, userScenePerson];
  }, [userScenePerson, userPresentActors.map((c) => c.id).join(',')]);

  return { userScenePerson, userPresentActors, activityActors };
}