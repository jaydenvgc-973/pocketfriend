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
  // The specific space the scene is standing in (a suite, a business, a communal space) and
  // its name. A person left behind stays in THAT space — inside a World every space shares
  // the World's id, so the space is the only record of where they actually are.
  sceneSpaceId = null,
  sceneSpaceName = null,
}) {
  const ownerEmail = currentUser?.email;

  // A resident of this property is at home inside their OWN residence; anyone else here is
  // visiting. The property matching their home is not enough on its own: a World resident
  // standing on the rooftop is not "at home" because the rooftop shares the World's id.
  const residencePresenceStatus = (char) => {
    const homeId = char?.current_home_location_id;
    if (!homeId || homeId !== location?.id) return "visiting";
    if (!sceneSpaceId) return "home";
    const ownUnit = (location?.residential_units || [])
      .find((u) => (u.occupant_character_ids || []).includes(char.id))?.unit_id || null;
    return ownUnit && ownUnit === sceneSpaceId ? "home" : "visiting";
  };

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
  //
  // ── A STAY HERE IS A VISIT, NOT CONFINEMENT ───────────────────────────────
  // Choosing to leave someone at this place means they stay when the account holder goes.
  // It does not suspend their own life: their visit, their activity, their needs, their
  // obligations and their eventual departure keep applying. A stay lock used to be written
  // here, and because nothing ever released it they could remain for days — unable to go
  // home to sleep or to continue their own day. Their committed presence is what keeps them
  // here now, and Stay Overnight remains the separate, explicit overnight commitment.
  const handleLeaveCharactersBehind = async () => {
    setShowLeaveModal(false);
    await Promise.all([
      ...(observeMode ? [] : broughtCharacters.map((char) =>
        base44.functions.invoke("enforceCharacterLocationPresence", {
          character_id: char.id, owner_email: ownerEmail,
          requested_presence_status: residencePresenceStatus(char),
          requested_location_id: location.id, requested_location_name: location.name,
          requested_source_reason: "user_stay_decision", requested_authority: "SceneExit",
          // The space they were actually in is committed with them, so leaving them here
          // keeps them on the rooftop, in the suite, in the business — not back in the
          // residence the World's shared id would otherwise imply.
          requested_space_id: sceneSpaceId || null,
          requested_space_name: sceneSpaceName || null,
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