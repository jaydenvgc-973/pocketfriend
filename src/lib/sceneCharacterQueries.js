/**
 * sceneCharacterQueries — every character source the Scenes page reads.
 *
 * A movement, an arrival or a committed presence change is only visible if the lists the
 * page actually reads are refreshed. The Scenes page builds its people from these queries,
 * so they are refreshed together: refreshing a differently-named key left the page holding
 * the version it read before the person moved, and a character who had left still appeared
 * at their residence until the page was exited and reopened.
 */
export const SCENE_CHARACTER_QUERY_KEYS = [
  ["characters"],
  ["activeCharacters"],
  ["npcCharacters"],
  ["npcFictitiousRls"],
  ["npcFamilyMembers"],
  ["npcFamilyMembersByOwner"],
  ["sceneNpcRegular"],
];

/** Mark every character source stale, so the next read is the authoritative record. */
export function invalidateSceneCharacters(queryClient) {
  if (!queryClient?.invalidateQueries) return;
  SCENE_CHARACTER_QUERY_KEYS.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
}