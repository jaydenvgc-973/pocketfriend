/**
 * useSceneExitActions
 *
 * The four ways out of an open scene: leaving with the characters, leaving them behind,
 * staying here, and opening the phone's Media Gallery. Extracted verbatim from pages/Scene
 * so that page stays maintainable — the behaviour, the presence calls, the journal entry and
 * the exit memories are exactly the ones Scene already used.
 *
 * Nothing here decides where anyone is: every move is committed by the existing presence
 * authority (enforceCharacterLocationPresence), and the scene's own completion writes the
 * Life Journal entry and the exit memory.
 */

import { base44 } from "@/api/base44Client";

export function useSceneExitActions({
  setShowLeaveModal,
  setShowPhone,
  broughtCharacters = [],
  travelOrigins = {},
  currentUser,
  location,
  locationMap = {},
  observeMode = false,
  isSharedResidence = false,
  setUserAway,
  exitMemoryArgs,
  writeJournal,
  writeSceneExitMemories,
  releaseGovernmentAttendance,
  queryClient,
  navigate,
  exitDestinationRef,
}) {
  const ownerEmail = currentUser?.email;

  // A resident of this property is at home inside the residence; anyone else here is
  // visiting. Only someone whose OWN home is this place is 'home'.
  const residencePresenceStatus = (char) => (
    char?.current_home_location_id && char.current_home_location_id === location?.id ? "home" : "visiting"
  );

  const handleLeaveWithCharacters = async () => {
    setShowLeaveModal(false);
    await Promise.all([
      ...broughtCharacters.map((char) => {
        // A companion goes back where they came from — the place they were before this
        // trip — not necessarily home. Someone who was at work, at school or at a
        // friend's place returns there; only a companion with no recorded origin goes home.
        const originId = travelOrigins[char.id];
        if (originId) {
          return base44.functions.invoke("enforceCharacterLocationPresence", {
            character_id: char.id, owner_email: ownerEmail,
            requested_presence_status: originId === char.current_home_location_id ? "home" : "visiting",
            requested_location_id: originId,
            requested_location_name: locationMap[originId]?.name || null,
            requested_source_reason: "returned_from_trip_with_user", requested_authority: "SceneExit",
          }).catch(() => {});
        }
        return base44.functions.invoke("enforceCharacterLocationPresence", {
          character_id: char.id, owner_email: ownerEmail,
          requested_presence_status: "home",
          requested_source_reason: "returned_home_with_user", requested_authority: "SceneExit",
        }).catch(() => {});
      }),
      writeSceneExitMemories(exitMemoryArgs("left_together")).catch(() => {}),
      writeJournal("left_together"),
    ]);
    // A government proceeding or ceremony ends with the scene: the participants are
    // released to their own schedules instead of staying anchored to the venue.
    releaseGovernmentAttendance?.();
    // Watching a scene the account holder was never physically here, so there is no
    // presence of theirs to clear: their own location stays exactly as it is.
    if (isSharedResidence && !observeMode) setUserAway().catch(() => {});
    queryClient.invalidateQueries({ queryKey: ["characters", ownerEmail] });
    navigate(exitDestinationRef.current || "/travel");
  };

  // Leave Them There. When the characters were sent without the account holder, the exit
  // is only the page closing: nobody is "left behind" by them, so no stay lock is written.
  // Each traveled character's committed location, unit, zone and presence status stay
  // exactly as the presence authority recorded them, and their schedules, needs, operating
  // hours and return-home behaviour keep applying as normal. The place is not made their
  // residence and no overnight stay is authorized.
  const handleLeaveCharactersBehind = async () => {
    setShowLeaveModal(false);
    await Promise.all([
      ...(observeMode ? [] : broughtCharacters.map((char) =>
        base44.functions.invoke("enforceCharacterLocationPresence", {
          character_id: char.id, owner_email: ownerEmail,
          requested_presence_status: residencePresenceStatus(char),
          requested_location_id: location.id, requested_location_name: location.name,
          requested_source_reason: "user_stay_decision", requested_authority: "SceneExit",
          requested_stay_lock: true, presence_stay_lock_reason: "user_scene_stay",
          presence_stay_lock_authority: "SceneExit", presence_stay_lock_release_condition: "scene_end",
          presence_stay_lock_created_by: "user",
        }).catch(() => {})
      )),
      writeSceneExitMemories(exitMemoryArgs("stayed_behind")).catch(() => {}),
      writeJournal("stayed_behind"),
    ]);
    releaseGovernmentAttendance?.();
    if (isSharedResidence && !observeMode) setUserAway().catch(() => {});
    queryClient.invalidateQueries({ queryKey: ["characters", ownerEmail] });
    navigate(exitDestinationRef.current || "/travel");
  };

  // Stay Here — the Scenes page closes, the world does not move. The scene is completed
  // through the same journal/memory process, but nobody leaves the place: the user's
  // authoritative presence and every character's location are left exactly as they are.
  const handleStayHere = async () => {
    setShowLeaveModal(false);
    await Promise.all([
      writeSceneExitMemories(exitMemoryArgs("stayed_here")).catch(() => {}),
      writeJournal("stayed_here"),
    ]);
    queryClient.invalidateQueries({ queryKey: ["characters", ownerEmail] });
    navigate(exitDestinationRef.current || "/travel");
  };

  // The phone's Media Gallery is a Scenes exit like any other: the same exit choices, the
  // same journal and memories — only the page that opens afterwards is the Gallery. The
  // question is asked whenever there are people who traveled here, whether or not the
  // account holder came with them; a scene opened only to watch who is already there has
  // nobody to ask about, so it is completed and the Gallery opens.
  const openMediaGalleryFromPhone = async () => {
    setShowPhone(false);
    exitDestinationRef.current = "/media-gallery";
    if (!observeMode || broughtCharacters.length > 0) { setShowLeaveModal(true); return; }
    await Promise.all([
      // The scene is completed before the page changes. A failed write is a failure of the
      // write, never of the exit: the Gallery still opens.
      writeSceneExitMemories(exitMemoryArgs("stayed_here")).catch(() => {}),
      writeJournal("stayed_here"),
    ]);
    queryClient.invalidateQueries({ queryKey: ["characters", ownerEmail] });
    navigate("/media-gallery");
  };

  return { handleLeaveWithCharacters, handleLeaveCharactersBehind, handleStayHere, openMediaGalleryFromPhone };
}