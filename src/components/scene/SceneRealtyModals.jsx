import React from "react";
import RealtorTourModal from "@/components/scene/RealtorTourModal";
import MoveInPopup from "@/components/travel/MoveInPopup";
import RealEstateListingsModal from "@/components/realestate/RealEstateListingsModal";

/**
 * SceneRealtyModals — the residence and real-estate dialogs a scene can open.
 *
 * It renders the established Property Tour and Move Confirmation exactly as the residence
 * options already used them, and adds VGC Realty's listings view, which is connected to
 * those same functions: a tour of the chosen residence, travel to it through the existing
 * scene transition, and the existing Move Confirmation for an eligible move-in.
 *
 * The realtor is the account's own character, created through the temporary-NPC lifecycle
 * and reused while they are still present. Once they exist they join the scene like any
 * other person here — Who's Here, conversation, and the scene's pictures.
 */
export default function SceneRealtyModals({ v = {} }) {
  const {
    showTourModal, setShowTourModal,
    location, realtor, addRealtor,
    realtyMode, setRealtyMode,
    locationsData = [], currentUser = null, characters = [], broughtCharacters = [],
    handleMoveIn, isMoveInLoading = false,
    showMoveInPopup, setShowMoveInPopup,
    isSharedLocation = false, isGatewayHouse = false,
    nextSceneParticipants = [], handleNextSceneConfirm,
    queryClient, base44, setMessages,
  } = v;

  const addNarrative = (content) => setMessages?.((prev) => [
    ...prev,
    { id: `${Date.now()}_realty`, sender: "narrative", content, timestamp: new Date().toISOString() },
  ]);

  // The property the characters travel to is opened through the same scene transition the
  // Next Scene and Take a Ride already use — the chosen residence is the space it opens in.
  const handleTravel = (listing) => {
    setRealtyMode?.(null);
    const travelerIds = (nextSceneParticipants || []).map((p) => p.id).filter(Boolean);
    handleNextSceneConfirm?.({
      destination: listing.location,
      unitId: listing.unit?.unit_id || null,
      travelerIds,
      mode: "go",
    });
  };

  // The existing move-in function, with the chosen residence as the destination.
  const handleMoveIntoListing = async ({ listing, moversToMove, npcMovers, newHomeName, destinationUnitId }) => {
    try {
      const res = await base44.functions.invoke("moveCharactersToNewHome", {
        sourceHomeId: broughtCharacters[0]?.current_home_location_id || null,
        destinationHomeId: listing.location.id,
        moversToMove,
        npcMovers,
        newHomeName,
        destinationUnitId,
      });
      const failures = (res?.data?.per_character_results || []).filter((r) => r.status === "failed");
      queryClient?.invalidateQueries({ queryKey: ["locationReferences", currentUser?.email] });
      queryClient?.invalidateQueries({ queryKey: ["characters", currentUser?.email] });
      addNarrative(failures.length > 0
        ? failures.map((f) => f.error).filter(Boolean).join(" ") || "That move could not be completed."
        : `Move-in complete. ${newHomeName || listing.name} is now home.`);
    } catch (err) {
      console.error("Move-in failed:", err);
      addNarrative("That move could not be completed.");
    }
  };

  return (
    <>
      {showTourModal && (
        <RealtorTourModal
          isOpen={showTourModal}
          location={location}
          realtor={realtor}
          realtorLocationId={location?.id || null}
          realtorLocationName={location?.name || null}
          onRealtorReady={addRealtor}
          onClose={() => setShowTourModal(false)}
        />
      )}
      {showMoveInPopup && (!isSharedLocation || isGatewayHouse) && (
        <MoveInPopup
          isOpen={showMoveInPopup}
          character={broughtCharacters[0]}
          sourceHome={locationsData.find((l) => l.id === broughtCharacters[0]?.current_home_location_id)}
          destinationHome={location}
          allCharacters={characters}
          broughtCharacters={broughtCharacters}
          onApprove={handleMoveIn}
          onClose={() => setShowMoveInPopup(false)}
          isLoading={isMoveInLoading}
        />
      )}
      <RealEstateListingsModal
        open={!!realtyMode}
        mode={realtyMode || "browse"}
        locations={locationsData}
        currentUser={currentUser}
        characters={characters}
        broughtCharacters={broughtCharacters}
        realty={location}
        realtor={realtor}
        onRealtorReady={addRealtor}
        onClose={() => setRealtyMode(null)}
        onTravel={handleTravel}
        onMoveIn={handleMoveIntoListing}
      />
    </>
  );
}