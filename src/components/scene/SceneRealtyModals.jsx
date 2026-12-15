import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import RealtorTourModal from "@/components/scene/RealtorTourModal";
import MoveInPopup from "@/components/travel/MoveInPopup";
import RealEstateListingsModal from "@/components/realestate/RealEstateListingsModal";

// A tour is taken at the property: the character travels there through the existing scene
// transition, and the existing Property Tour opens once they have arrived. The chosen
// residence is remembered for that arrival only.
const PENDING_TOUR_KEY = "scene_pending_tour";

const readPendingTour = () => {
  try { return JSON.parse(sessionStorage.getItem(PENDING_TOUR_KEY) || "null"); } catch { return null; }
};
const clearPendingTour = () => { try { sessionStorage.removeItem(PENDING_TOUR_KEY); } catch { /* ignore */ } };

/**
 * SceneRealtyModals — the residence and real-estate dialogs a scene can open.
 *
 * It renders the established Property Tour and Move Confirmation exactly as the residence
 * options already used them, and connects VGC Realty's listing view to those same functions:
 * viewing shows the real residences, touring travels the character to the chosen one and
 * opens the existing tour on arrival, and moving in runs the existing Move Confirmation.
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
    queryClient, setMessages,
  } = v;

  // The tour that opens because the character has just arrived at the chosen residence.
  const [arrivalTour, setArrivalTour] = useState(null);

  const addNarrative = (content) => setMessages?.((prev) => [
    ...prev,
    { id: `${Date.now()}_realty`, sender: "narrative", content, timestamp: new Date().toISOString() },
  ]);

  // Arriving at the property a tour was chosen for opens that property's tour.
  useEffect(() => {
    const pending = readPendingTour();
    if (!pending || !location?.id || pending.locationId !== location.id) return;
    clearPendingTour();
    const unit = pending.unitId
      ? (location.residential_units || []).find((u) => u.unit_id === pending.unitId) || null
      : null;
    setArrivalTour({ unit });
  }, [location?.id]);

  // "Talk to the realtor" is the existing character interaction: the active realtor joins
  // the scene and takes part like anyone else here.
  useEffect(() => {
    if (realtyMode !== "realtor") return;
    let cancelled = false;
    setRealtyMode?.(null);
    (async () => {
      if (realtor?.id) return;
      try {
        const res = await base44.functions.invoke("ensureRealtor", {
          location_id: location?.id || null,
          location_name: location?.name || "VGC Realty",
          realty_name: location?.name || "VGC Realty",
        });
        const person = res?.data?.realtor;
        if (!cancelled && person?.id) addRealtor?.(person);
      } catch (err) {
        console.warn("[SceneRealtyModals] realtor unavailable:", err?.message);
      }
    })();
    return () => { cancelled = true; };
  }, [realtyMode]);

  const travelerIds = (nextSceneParticipants || []).map((p) => p.id).filter(Boolean);

  // The property the characters travel to is opened through the same scene transition the
  // Next Scene and Take a Ride already use — the chosen residence is the space it opens in.
  const handleTravel = (listing) => {
    setRealtyMode?.(null);
    handleNextSceneConfirm?.({
      destination: listing.location,
      unitId: listing.unit?.unit_id || null,
      travelerIds,
      mode: "go",
    });
  };

  // Touring is the same travel, with the tour waiting for them at the property.
  const handleTour = (listing) => {
    try {
      sessionStorage.setItem(PENDING_TOUR_KEY, JSON.stringify({
        locationId: listing.location.id,
        unitId: listing.unit?.unit_id || null,
      }));
    } catch { /* the tour simply opens at the property without the marker */ }
    handleTravel(listing);
  };

  // The existing move-in function, with the chosen residence — and its own unit — as the
  // destination. Only an approved move changes anyone's home.
  const handleMoveIntoListing = async ({ listing, moversToMove, npcMovers, newHomeName, destinationUnitId }) => {
    try {
      const res = await base44.functions.invoke("moveCharactersToNewHome", {
        sourceHomeId: broughtCharacters[0]?.current_home_location_id || null,
        destinationHomeId: listing.location.id,
        moversToMove,
        npcMovers,
        newHomeName,
        destinationUnitId: destinationUnitId || listing.unit?.unit_id || null,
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

  const tourOpen = showTourModal || !!arrivalTour;

  return (
    <>
      {tourOpen && (
        <RealtorTourModal
          isOpen={tourOpen}
          location={location}
          unit={arrivalTour?.unit || null}
          realtor={realtor}
          realtorLocationId={location?.id || null}
          realtorLocationName={location?.name || null}
          onRealtorReady={addRealtor}
          onClose={() => { setShowTourModal?.(false); setArrivalTour(null); }}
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
        open={!!realtyMode && realtyMode !== "realtor"}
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
        onTour={handleTour}
        onMoveIn={handleMoveIntoListing}
        canTravel={travelerIds.length > 0}
      />
    </>
  );
}