import React, { useState, useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";
import PullToRefresh from "@/components/native/PullToRefresh";
import { useNavigate, Link } from "react-router-dom";
import { ArrowLeft, MapPin, Users, Navigation, Plus, Wrench, Map, Eye } from "lucide-react";
import LivePresenceMap from "@/components/travel/LivePresenceMap";
import { ensureLocationsMapped } from "@/lib/mapCoordinates";
import FixLocationsButton from "@/components/home/FixLocationsButton";
import { toDisplay12h } from "@/lib/timeFormat";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import BottomNav from "@/components/BottomNav";
import TravelLocationGrid from "@/components/travel/TravelLocationGrid";
import DestinationTravelModal from "@/components/travel/DestinationTravelModal";
import CheckedInReminderModal from "@/components/travel/CheckedInReminderModal";
import { isDestinationLocation, isVacationEligibleForDestination, destinationOf } from "@/lib/destinationTransport";
import { findStayForPerson, findSpaceForPerson } from "@/lib/hotelStay";
import TravelCharacterSelector from "@/components/travel/TravelCharacterSelector";
import { sortWorldsByName, withoutWorlds } from "@/lib/worlds";
import CharacterAvailabilityPopup from "@/components/travel/CharacterAvailabilityPopup";
import BusyCharacterPopup from "@/components/travel/BusyCharacterPopup";
import WakeUpModal from "@/components/travel/WakeUpModal";
import RealLocationModal from "@/components/travel/RealLocationModal";
import EnvironmentSelectorModal, { getLocationEnvironments, isEnvironmentAccessibleNow } from "@/components/location/EnvironmentSelectorModal";
import GatheringRoomCard from "@/components/travel/GatheringRoomCard";
import WorldDestinationCard from "@/components/travel/WorldDestinationCard";
import { getCharacterTravelAvailability, isCharacterHome } from "@/lib/travelAvailability";
import { isLocationActiveNow, isCharacterAtWork } from "@/lib/workScheduleUtils";
import { isCharacterAsleep } from "@/lib/sleepUtils";
import { canCharacterTravelToLocation } from "@/lib/characterEditableListResolver";
import { resolveTravelPresenceEntities, getPresenceAtLocation, isLocationEmpty } from "@/lib/travelPresenceResolver";
import { useUserPresence } from "@/hooks/useUserPresence";
import { useUserSettings } from "@/hooks/useUserSettings";
import { useOwnedCharacters } from "@/hooks/useOwnedCharacters";
import { usePageContext } from "@/hooks/usePageContext";
import { useStableLocationReferences } from "@/hooks/useStableLocationReferences";
import useSharedResidencyOccupancies from "@/hooks/useSharedResidencyOccupancies";
import ApartmentSwitcher from "@/components/scene/ApartmentSwitcher";
import ResidentPresenceList from "@/components/travel/ResidentPresenceList";
import { resolveInstitutionalStatus } from "@/lib/institutionalStatus";
import { getAssignableUnits, getResidentialUnits, getActiveUnitOccupantIds, getUnitZoneName, isStudentHousingSpace } from "@/lib/residentialUnits";
import { getWorkplaceSpaces, getWorkplaceById, getWorkplaceZoneName } from "@/lib/locationWorkspaces";
import { communalSpaces, getCommunalSpaceZoneName, isCommunalSpaceId } from "@/lib/communalSpaces";
import { spaceCity } from "@/lib/residentialCity";


export default function Travel() {
  // Opens at the top on every navigation to this page. Mount-only — interaction and
  // content updates while the user stays here never reset the position.
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedLocation, setSelectedLocation] = useState(null);
  // A Destination is not an ordinary trip: this explains the two established ways to reach
  // one. It is informational and never changes anything.
  const [showDestinationModal, setShowDestinationModal] = useState(false);
  // The user's own active hotel stay, read from the real accommodation records.
  const [checkedInReminder, setCheckedInReminder] = useState(null);
  const popupRef = useRef(null);
  const [hasRunDistribution, setHasRunDistribution] = useState(false);
  const [selectedCharacterIds, setSelectedCharacterIds] = useState([]);
  // The user travels by default, but may stay behind. Selection is preparation only —
  // changing it never moves anyone and never writes a location.
  const [userIncluded, setUserIncluded] = useState(true);
  const [convincedCharacterIds, setConvincedCharacterIds] = useState([]);
  const [unavailablePopup, setUnavailablePopup] = useState(null);
  const [busyPopup, setBusyPopup] = useState(null);
  const [isTraveling, setIsTraveling] = useState(false);
  const [isConvincing, setIsConvincing] = useState(false);
  const [wakeUpModal, setWakeUpModal] = useState(null);
  const [isWakingUp, setIsWakingUp] = useState(false);
  const [showRealLocationModal, setShowRealLocationModal] = useState(false);
  const [showEnvironmentModal, setShowEnvironmentModal] = useState(false);
  const [pendingEnvironmentLocation, setPendingEnvironmentLocation] = useState(null);
  const [selectedEnvironment, setSelectedEnvironment] = useState(null);
  // The apartment being visited inside a multi-dwelling residence. It travels with the
  // visit so Scenes opens on that unit's household — never the whole building.
  const [selectedUnitId, setSelectedUnitId] = useState(null);
  const [showDebug, setShowDebug] = useState(false);

  // The spaces inside the chosen facility, straight from Places (residential_units):
  // apartments in a residence, patient rooms in a hospital or clinic, cells in a prison
  // or jail. Choosing one carries it into Scenes. Every other location is unchanged.
  const selectedUnits = getAssignableUnits(selectedLocation);
  // The businesses configured inside this property (Places > Workplaces). Each one is a
  // destination of its own, listed after the apartments in the same dropdown.
  const selectedWorkplaces = getWorkplaceSpaces(selectedLocation);
  // The Communal / Public Spaces configured inside this property or World (Places >
  // Environments, type Communal / Public). Each is a place of its own to visit.
  const selectedCommunalSpaces = communalSpaces(selectedLocation);
  // The apartment / room / workplace belongs to the property: choosing another
  // destination releases it.
  useEffect(() => { setSelectedUnitId(null); }, [selectedLocation?.id]);

  /**
   * The zone that identifies the chosen space. A workspace opens in one of its OWN zones
   * — never an apartment or another business's room. Every other space keeps the
   * existing rule (a patient room / cell keeps the facility's own zone, all else null).
   */
  const getSelectedSpaceZoneName = (loc) => {
    if (!selectedUnitId) return null;
    if (isCommunalSpaceId(selectedUnitId)) {
      return getCommunalSpaceZoneName(loc, communalSpaces(loc).find((s) => s.spaceId === selectedUnitId)) || null;
    }
    return getWorkplaceZoneName(loc, getWorkplaceById(loc, selectedUnitId)) || getUnitZoneName(loc, selectedUnitId);
  };
  const [distributeResult, setDistributeResult] = useState(null);
  const [isDistributing, setIsDistributing] = useState(false);
  const [showMap, setShowMap] = useState(false);

  const { data: currentUser = {} } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  // Use the same hook as Home — single object shape, shared cache key ["userSettings", email]
  // This eliminates the array/object shape mismatch that caused writeToCache to produce an object
  // while Travel tried to read it as an array, resulting in safeSettings = null.
  const { settings: settingsObj } = useUserSettings();

  // Single shared character source — same cache keys as Home, never flickers
  const {
    activeCreated: activeCharacters,
    npcFictitious: npcCharacters,
    npcFamilyMembers,
    npcRegular,
    travelCompanions,
    sharedLocationEmployees,
    sharedLocationVisitors,
    isInitialLoading: isLoadingActive,
    isRefreshing: isLoadingNpc,
  } = useOwnedCharacters(currentUser);

  // Shared stable location hook — same LKG rules and cache key as Home
  const { locationsData } = useStableLocationReferences(currentUser?.email);

  // Shared residence (Gateway House) residency — its residents span accounts, so
  // names are resolved on the server rather than from this account's characters.
  const sharedOccupancyById = useSharedResidencyOccupancies(locationsData);

  // Gathering Rooms — globally shared cross-account social spaces
  const { data: gatheringRooms = [] } = useQuery({
    queryKey: ["gatheringRooms"],
    queryFn: async () => {
      return await base44.entities.GatheringRoom.filter(
        { is_active: true },
        "sort_order", 20
      );
    },
  });

  // ── Global active session for this user (ONE at most) ──────────────────────
  // Single source of truth for "which room is the user in" across all Travel cards.
  // A user may have at most ONE active Gathering Room session globally.
  // Each card derives "You're in this room" from this query, NOT from per-room queries.
  const { data: myActiveGatheringRoomSession } = useQuery({
    queryKey: ["myActiveGatheringRoomSession", currentUser?.email],
    queryFn: async () => {
      if (!currentUser?.email) return null;
      const sessions = await base44.entities.GatheringRoomSession.filter(
        { owner_email: currentUser.email, status: "active" },
        "-started_at", 10
      );
      const now = Date.now();
      const trulyActive = sessions.filter(s =>
        s.status === "active" && new Date(s.expires_at).getTime() > now
      );
      return trulyActive[0] || null;
    },
    enabled: !!currentUser?.email,
  });

  // ── Realtime subscription for room availability changes ──────────────────────
  // Travel subscribes to the PUBLIC GatheringRoom entity — NOT to raw sessions or
  // participants. When the backend updates a room's current_occupancy (after
  // admission, exit, or expiration), this subscription fires and refetches:
  //   - the room list (for sanitized occupancy: room.current_occupancy)
  //   - the user's OWN active session (for "You're in this room")
  // No cross-account session or participant data is exposed to the browser.
  useEffect(() => {
    const unsub = base44.entities.GatheringRoom.subscribe(() => {
      queryClient.invalidateQueries({ queryKey: ["gatheringRooms"] });
      queryClient.invalidateQueries({ queryKey: ["myActiveGatheringRoomSession"] });
    });
    return () => unsub();
  }, [queryClient]);

  const locationMap = Object.fromEntries(locationsData.map(l => [l.id, l]));
  // settingsObj is the single UserSettings record (object shape) from useUserSettings
  // It shares the same React Query cache key as Home, so writeToCache patches propagate here instantly.
  const safeSettings = settingsObj?.id ? settingsObj : null;
  const settings = settingsObj || {};

  // The account holder's own hotel stay, read from the real registry — the exact room they
  // checked in to. Presence is listed under that room, never as an anonymous "other".
  const userHotelStay = useMemo(
    () => findStayForPerson(locationsData, currentUser?.id),
    [locationsData, currentUser?.id]
  );

  // useUserPresence: gives optimistic-aware presence (survives cache staleness and optimistic UI)
  const { userPresence } = useUserPresence(currentUser, safeSettings, safeSettings?.id);

  // Travel page is foreground — background simulation must yield while user is here
  usePageContext({ page: 'travel' });

  // ALL character records for internal family scanning (parent character lookup)
  const allCharactersForFamilyScan = [...activeCharacters, ...npcCharacters, ...npcFamilyMembers];

  const verifiedTravelCompanions = travelCompanions;

  // Build a synthetic userSettings object that merges server data with optimistic presence
  // so resolveTravelPresenceEntities always sees the current user location (not stale DB value)
  console.log("[Travel] userPresence →", { isAway: userPresence.isAway, locationId: userPresence.locationId, locationName: userPresence.locationName, safeSettingsId: safeSettings?.id, rawDBStatus: safeSettings?.user_presence_status, rawDBLocId: safeSettings?.user_current_location_id });
  const mergedUserSettingsForResolver = safeSettings ? {
    ...safeSettings,
    user_presence_status: userPresence.isAway ? 'away' : 'present',
    user_current_location_id: userPresence.isAway ? null : userPresence.locationId,
    user_current_location_name: userPresence.isAway ? null : userPresence.locationName,
  } : null;

  // UNIFIED PRESENCE RESOLVER — single source of truth for map, popup, counts
  // Includes: active_created, npc_fictitious, npc_family_member, internal family, + user when present
  const allPresenceEntities = useMemo(() => resolveTravelPresenceEntities({
    currentUser,
    userSettings: mergedUserSettingsForResolver,
    activeCharacters,
    npcFictitious: npcCharacters,
    npcFamilyMembers,
    // Regular NPCs are world characters with real presence. Their type must never be
    // the reason they are missing from the map or a location card.
    npcRegular,
    allCharacters: allCharactersForFamilyScan,
    sharedLocationEmployees,
    sharedLocationVisitors,
    locations: locationsData,
  }), [
    currentUser?.id,
    safeSettings?.id,
    userPresence.isAway,
    userPresence.locationId,
    userPresence.locationName,
    activeCharacters.length,
    npcCharacters.length,
    npcFamilyMembers.length,
    npcRegular.length,
    sharedLocationEmployees.length,
    sharedLocationVisitors.length,
    locationsData.length,
  ]);

  // mapCharacters: UNIFIED PRESENCE ENTITIES (normalized, with home fallback applied)
  // Fed directly to LivePresenceMap — ensures map matches popup/counts exactly
  const mapCharacters = allPresenceEntities;

  // VGC Towers residents (for travel-away count)
  const vgcTowers = locationsData.find(l => l.name === 'VGC Towers');
  const vgcTowersResidents = allPresenceEntities.filter(e =>
    (e.character_type === 'npc_fictitious' || e.character_type === 'npc_family_member') &&
    e.residence_location_id === vgcTowers?.id
  );

  // ensureLocationsMapped is deferred to when the user opens the map.
  // Map coordinate assignment is NOT required for page display — the location grid
  // and character selector render from locationsData directly without coordinates.
  // Coordinates are only needed for LivePresenceMap pin rendering.
  // Called inside the showMap toggle handler below.

  // Clear environment selection when location is deselected
  useEffect(() => {
    if (!selectedLocation) setSelectedEnvironment(null);
  }, [selectedLocation]);

  // Close popup on outside click/tap or Escape key
  useEffect(() => {
    if (!selectedLocation) return;
    // The room/unit menu and any dialog are rendered in a portal, so they sit outside the
    // card in the DOM even though they belong to it. A tap there is the card's own
    // interaction — it must choose the room, never dismiss the card.
    const isInsideFloatingLayer = (target) => {
      if (!(target instanceof Element)) return false;
      return !!target.closest('[data-floating-menu], [role="dialog"], [role="alertdialog"]');
    };
    const handlePointerDown = (e) => {
      if (isInsideFloatingLayer(e.target)) return;
      if (popupRef.current && !popupRef.current.contains(e.target)) {
        setSelectedLocation(null);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setSelectedLocation(null);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedLocation]);

  // completeStuckTravelUserScoped and distributeVGCTowersNPCs removed from mount.
  // The visible Travel page (location grid, character selector, presence map) does NOT
  // require stuck travel repair or NPC distribution before the user acts.
  // - completeStuckTravelUserScoped: repair work — must be user-triggered from the debug panel
  // - distributeVGCTowersNPCs: world simulation maintenance — already in debug panel as manual action


  const displayName = settings.fictional_world_name || currentUser?.full_name || "You";

  const formatOperatingHours = (location) => {
    const hours = location?.operating_hours;
    if (!hours || hours.length === 0) return null;
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const fmt = (t) => toDisplay12h(t);
    const unique = hours.map(w => `${fmt(w.open_time)} – ${fmt(w.close_time)}`);
    const first = unique[0];
    const allSame = unique.every(u => u === first);
    if (allSame) return first;
    return hours.map(w => `${w.day_of_week != null ? dayNames[w.day_of_week] + " " : ""}${fmt(w.open_time)} – ${fmt(w.close_time)}`).join(", ");
  };

  const checkHomeAccess = (location) => {
    if (!location || location.category !== "home") {
      return { canVisit: true, blockedBy: null, homeResidents: [] };
    }
    
    // Use unified presence resolver (allPresenceEntities) — consistent with map + popup
    const presentHere = getPresenceAtLocation(location, allPresenceEntities);
    const homeResidents = presentHere.map(e => ({ name: e.display_name }));
    
    const userHasKey = (settings.home_key_holders || []).some(k => k.location_id === location.id);
    const hasAssignedResidents = (location.resident_character_ids || []).length > 0 ||
      (location.resident_family_members || []).length > 0;
    const canVisit = homeResidents.length > 0 || hasAssignedResidents || userHasKey;
    
    if (!hasAssignedResidents && homeResidents.length === 0) {
      return { canVisit: true, blockedBy: null, homeResidents: [] };
    }
    
    return {
      canVisit,
      blockedBy: !canVisit ? { name: location.name } : null,
      homeResidents,
    };
  };

  const toggleCharacter = (charId) => {
    const char = verifiedTravelCompanions.find(c => c.id === charId);
    if (!char) return;
    
    // Check age-based travel restrictions
    if (selectedLocation) {
      const travelAllowed = canCharacterTravelToLocation(char, selectedLocation, new Date());
      if (!travelAllowed.allowed) {
        setUnavailablePopup([{
          character: char,
          reason: { iconType: "error", message: travelAllowed.reason, color: "text-destructive" },
          availableAt: "Cannot travel to this location",
        }]);
        return;
      }
    }
    
    if (isCharacterAsleep(char)) {
      setWakeUpModal({ character: char, pendingCharacterId: charId });
      return;
    }
    const availability = getCharacterTravelAvailability(char, locationMap);
    if (!availability.available) {
      if (availability.isBusy) {
        setBusyPopup({ character: char, reason: availability.reason, charId });
        return;
      }
      setUnavailablePopup([{ character: char, reason: availability.reason, availableAt: availability.availableAt }]);
      return;
    }
    setSelectedCharacterIds(prev =>
      prev.includes(charId) ? prev.filter(id => id !== charId) : [...prev, charId]
    );
  };

  const handleConvinceCharacter = async () => {
    if (!busyPopup?.charId) return;
    setIsConvincing(true);
    try {
      const char = travelCompanions.find(c => c.id === busyPopup.charId);
      if (!char) return;
      const convinceRes = await base44.integrations.Core.InvokeLLM({
        prompt: `You are ${char.name}. You are currently busy: ${busyPopup.reason}.
The user is trying to convince you to come with them anyway. Based on your personality (${char.personality_summary || "friendly"}), would you agree to reschedule or join them?

Respond naturally in 1-2 sentences. Either agree reluctantly ("okay fine, let me just...") or politely decline with a reason.`,
      });
      const response = convinceRes?.trim() || "Sorry, I really can't leave right now.";
      const agreed = Math.random() > 0.5;
      if (agreed) {
        setSelectedCharacterIds(prev => prev.includes(busyPopup.charId) ? prev : [...prev, busyPopup.charId]);
        setConvincedCharacterIds(prev => prev.includes(busyPopup.charId) ? prev : [...prev, busyPopup.charId]);
        setBusyPopup(null);
      } else {
        setUnavailablePopup([{
          character: char,
          reason: { iconType: "info", message: response, color: "text-muted-foreground" },
          availableAt: "Maybe ask them later",
        }]);
        setBusyPopup(null);
      }
    } catch (err) {
      console.error('Convince failed:', err);
      setBusyPopup(null);
    } finally {
      setIsConvincing(false);
    }
  };

  const handleWakeUp = async () => {
    if (!wakeUpModal?.pendingCharacterId) return;
    setIsWakingUp(true);
    try {
      const char = travelCompanions.find(c => c.id === wakeUpModal.pendingCharacterId);
      if (!char) return;

      // ── CANONICAL NAP/SLEEP TERMINATION (One Truth) ──────────────────────────
      // Route the manual wake through the existing canonical nap-ending mechanism
      // (scheduleNap action='wake' → enforceCharacterLocationPresence). This commits
      // resolved_presence_status='home', writes last_wake_time, releases the stay lock,
      // clears pending_alarm_time, and writes the nap_end/sleep_end SleepTransition +
      // LifeEvent + Memory — the single committed truth every consumer reads. The
      // authority preserves the character's current location if it is a valid home; it
      // does NOT force the character home merely because the nap ended. Clearing
      // pending_alarm_time supersedes the remaining timed-nap duration so its original
      // expiration (processScheduledCharacterAlarms) cannot later reassert napping.
      const wasSleeping = char.resolved_presence_status === 'sleeping';
      const wasNapping = char.resolved_presence_status === 'napping';
      if (wasSleeping || wasNapping) {
        let canonicalWakeOk = false;
        let canonicalWakeErr = null;
        try {
          const canonicalRes = await base44.functions.invoke('scheduleNap', {
            characterId: char.id,
            action: 'wake',
            sleepMode: wasSleeping,
          });
          canonicalWakeOk = !!canonicalRes?.data?.success;
          canonicalWakeErr = canonicalRes?.data?.error || null;
        } catch (invokeErr) {
          canonicalWakeErr = invokeErr?.message || 'invoke_failed';
        }
        // wake_not_committed = authority did not commit (e.g., character already awake
        // via a concurrent path). Treat as non-fatal — the character is already awake,
        // so proceed with the dialogue. Only hard failures abort.
        if (!canonicalWakeOk && canonicalWakeErr !== 'wake_not_committed') {
          console.error('[handleWakeUp] canonical wake failed:', canonicalWakeErr);
          setUnavailablePopup([{
            character: wakeUpModal.character,
            reason: { iconType: 'error', message: 'Failed to wake them up', color: 'text-destructive' },
            availableAt: 'Try again',
          }]);
          return;
        }
        // Invalidate the shared character cache so Travel, Character Card, and Home
        // re-read the committed awake state immediately instead of the stale napping state.
        queryClient.invalidateQueries({ queryKey: ['characters', currentUser?.email] });
        queryClient.invalidateQueries({ queryKey: ['character', char.id] });
      }

      // ── ENERGY FINALIZATION (supplementary, noncanonical) ────────────────────
      // Partial energy recovery based on elapsed rest time. The canonical wake above
      // already committed presence/last_wake_time/alarm; this is a best-effort bar update.
      // Sleep recovery rate: +12/hr. Never exceed 100. Never lower than current.
      // Only for active_created_character and npc_world_service (same scope as needs sim).
      const isEligible = (
        char.character_type === 'active_created_character' ||
        char.character_type === 'npc_world_service' ||
        (!char.character_type && char.status === 'active')
      );
      if (isEligible && char.last_sleep_start) {
        const hoursSlept = (Date.now() - new Date(char.last_sleep_start).getTime()) / 3600000;
        const SLEEP_RECOVERY_PER_HOUR = 12;
        const currentEnergy = char.energy_value ?? 75;
        const recoveredEnergy = Math.min(100, currentEnergy + SLEEP_RECOVERY_PER_HOUR * hoursSlept);
        const finalizedEnergy = Math.max(currentEnergy, Math.round(recoveredEnergy));
        // Write the finalized energy value before generating the wake response
        await base44.entities.Character.update(char.id, {
          energy_value: finalizedEnergy,
          sleep_interrupted_at: new Date().toISOString(),
        }).catch(e => console.warn('[handleWakeUp] energy finalize write failed:', e.message));
      }

      const wakeRes = await base44.functions.invoke('generateWakeUpResponse', {
        characterId: char.id,
        characterData: char,
      });
      if (!wakeRes?.data?.success) throw new Error('Failed to generate wake response');
      const { outcome, moodModifier, prepTimeMs } = wakeRes.data;
      const wakeResponse = wakeRes.data.wakeResponse;
      sessionStorage.setItem(`char_wake_${char.id}`, JSON.stringify({ woken: true, moodModifier, timestamp: Date.now() }));
      setUnavailablePopup([{
        character: char,
        reason: {
          iconType: 'info',
          message: wakeResponse,
          color: outcome === 'refused' ? 'text-amber-400' : 'text-foreground',
        },
        availableAt: outcome === 'refused' ? 'They declined' : `Getting ready... (${Math.ceil(prepTimeMs / 1000)}s)`,
      }]);
      if (outcome !== 'refused') {
        await new Promise(r => setTimeout(r, prepTimeMs));
        setSelectedCharacterIds(prev => prev.includes(char.id) ? prev : [...prev, char.id]);
        setUnavailablePopup(null);
      }
    } catch (err) {
      console.error('Wake-up failed:', err);
      setUnavailablePopup([{
        character: wakeUpModal.character,
        reason: { iconType: 'error', message: 'Failed to wake them up', color: 'text-destructive' },
        availableAt: 'Try again',
      }]);
    } finally {
      setIsWakingUp(false);
      setWakeUpModal(null);
    }
  };

  const handleLeaveAsleep = () => setWakeUpModal(null);

  const handleRealLocationConfirm = async (locationData) => {
    setIsTraveling(true);
    try {
      const res = await base44.functions.invoke('createLocationFromVerified', {
        verifiedLocationId: locationData.verifiedLocationId,
      });
      const locationReferenceId = res?.data?.location_reference_id;
      if (!locationReferenceId) throw new Error('Failed to create location');
      // Invalidate the location cache so the Scene page refetches with the newly
      // created location included immediately — no stale "Location not found" flash.
      queryClient.invalidateQueries({ queryKey: ['locationReferences', currentUser?.email] });
      const params = new URLSearchParams({ locationId: locationReferenceId, characterIds: selectedCharacterIds.join(",") });
      const origins = originParamFor(selectedCharacterIds);
      if (origins) params.set("originLocations", origins);
      navigate(`/scene?${params.toString()}`);
    } catch (err) {
      console.error('Real location travel failed:', err);
      setUnavailablePopup([{
        character: { id: "real_location", name: locationData.name, avatar_url: null },
        reason: { iconType: "out", message: `Couldn't load ${locationData.name}. Try again.`, color: "text-destructive" },
        availableAt: null,
      }]);
    } finally {
      setIsTraveling(false);
    }
  };

  /**
   * Destination eligibility. A Destination is not ordinary travel: each selected character
   * must have Vacation Mode on AND that exact Destination in their own vacation
   * configuration. Evaluated per character — one eligible person never covers the others.
   */
  // Someone already standing inside that Destination needs no arrangement to be there: they
  // are there. Their own presence is the proof, and it never blocks their way back in.
  const isCharacterInsideDestination = (char, destination) => {
    if (!char || !destination) return false;
    const here = locationsData.find((l) => l.id === char.resolved_current_location_id);
    if (!here) return false;
    if (here.id === destination.id) return true;
    return destinationOf(here, locationsData)?.id === destination.id;
  };

  const hasDestinationIneligibleCharacter = (destination) => {
    if (!isDestinationLocation(destination)) return false;
    return selectedCharacterIds.some((id) => {
      const char = verifiedTravelCompanions.find((c) => c.id === id);
      if (!char) return false;
      if (isCharacterInsideDestination(char, destination)) return false;
      return !isVacationEligibleForDestination(char, destination);
    });
  };

  // The Destination the account holder's own presence is already inside, if any. Being
  // there is what makes entering it a walk, not a journey.
  const userPresenceDestination = (() => {
    if (userPresence.isAway || !userPresence.locationId) return null;
    const here = locationsData.find((l) => l.id === userPresence.locationId) || { id: userPresence.locationId };
    return destinationOf(here, locationsData);
  })();

  const handleTravel = async () => {
    // Going with companions (or alone) means the user is one of the travellers. If they
    // have deselected themselves, this option cannot carry them along.
    if (!selectedLocation || !userIncluded) return;
    // The account holder's own presence is already inside this Destination: entering it is
    // not travel. Nothing stands between them and the place they are already at — no plane,
    // no Vacation Mode arrangement for themselves, no closing time on the Destination itself.
    const selectedDestination = destinationOf(selectedLocation, locationsData);
    const alreadyAtDestination = userPresence.locationId === selectedLocation.id
      || (!!selectedDestination && userPresenceDestination?.id === selectedDestination.id);
    const enteringDestinationItself = alreadyAtDestination && selectedLocation.id === selectedDestination.id;
    // A guest who is checked in somewhere departs through Plane or Next Scene. Selecting a
    // place outside that Destination is not a departure, so presence is not changed — the
    // real circumstances are explained instead. Inside the Destination nothing is blocked.
    const userStay = findStayForPerson(locationsData, currentUser?.id);
    const stayDestination = userStay?.destination;
    if (!alreadyAtDestination && stayDestination?.location_type === 'destination') {
      const targetDestination = selectedLocation.id === stayDestination.id
        ? stayDestination
        : destinationOf(selectedLocation, locationsData);
      if ((targetDestination?.id || null) !== stayDestination.id) {
        setCheckedInReminder(userStay);
        return;
      }
    }
    // A Destination is not ordinary travel: every selected character must already be
    // configured for it through their own Vacation Mode. Nothing is changed for them here.
    if (hasDestinationIneligibleCharacter(selectedLocation)) { setShowDestinationModal(true); return; }
    const isOpen = isLocationActiveNow(selectedLocation);
    // The SELECTED environment is authoritative: an accessible residential (or
    // explicitly non-business-hours) environment is not blocked by the property's
    // business hours. Same rule the environment-selection modal uses.
    const selectedEnvAccessible = !!selectedEnvironment && isEnvironmentAccessibleNow(selectedEnvironment, isOpen);
    // A chosen dorm room or apartment is where a student lives — never closed by school hours.
    if (!enteringDestinationItself && isOpen === false && !selectedEnvAccessible && !isStudentHousingSpace(selectedLocation, selectedUnitId)) {
      const hoursStr = formatOperatingHours(selectedLocation);
      setUnavailablePopup([{
        character: { id: "closed", name: selectedLocation.name, avatar_url: null },
        reason: { iconType: "out", message: `${selectedLocation.name} is closed right now.`, color: "text-amber-400" },
        availableAt: hoursStr ? `Hours: ${hoursStr}` : "Check back later",
      }]);
      return;
    }
    // NOTE: Removed "no one home" block — locations with listed residents are always visitable
    const unavailable = selectedCharacterIds
      .filter(id => !convincedCharacterIds.includes(id))
      .map(id => {
        const char = verifiedTravelCompanions.find(c => c.id === id);
        if (!char) return null;
        const avail = getCharacterTravelAvailability(char, locationMap);
        return avail.available ? null : { character: char, reason: avail.reason, availableAt: avail.availableAt };
      })
      .filter(Boolean);
    if (unavailable.length > 0) { setUnavailablePopup(unavailable); return; }
    setIsTraveling(true);
    const params = new URLSearchParams({ locationId: selectedLocation.id, characterIds: selectedCharacterIds.join(",") });
    const origins = originParamFor(selectedCharacterIds);
    if (origins) params.set("originLocations", origins);
    // Pass the first zone assigned to this environment so Scene starts in the correct zone
    // A patient room or cell identifies WHICH space inside the facility: Scenes opens on
    // that facility's own Patient Room / Cell zone. Every other visit keeps its
    // environment's zone exactly as before.
    const unitZone = getSelectedSpaceZoneName(selectedLocation);
    const envZone = unitZone || selectedEnvironment?.zone_names?.[0] || null;
    if (envZone) params.set("zoneName", envZone);
    // Carry the selected environment itself so the arrival gate validates the
    // environment the user chose, not the property's business hours.
    if (selectedEnvironment?.id) params.set("environmentId", selectedEnvironment.id);
    if (selectedUnitId) params.set("unitId", selectedUnitId);
    navigate(`/scene?${params.toString()}`);
  };

  /**
   * SEND WITHOUT GOING
   *
   * The selected characters travel to the chosen location on their own. The user
   * does not relocate: their authoritative location and presence are untouched.
   * The scene opens in observe mode, where the characters interact with each other.
   */
  const handleSendCharacters = async () => {
    if (!selectedLocation || selectedCharacterIds.length < 1) return;
    // Sending characters to a Destination uses the same eligibility rule as going yourself.
    if (hasDestinationIneligibleCharacter(selectedLocation)) { setShowDestinationModal(true); return; }
    const isOpen = isLocationActiveNow(selectedLocation);
    const selectedEnvAccessible = !!selectedEnvironment && isEnvironmentAccessibleNow(selectedEnvironment, isOpen);
    if (isOpen === false && !selectedEnvAccessible && !isStudentHousingSpace(selectedLocation, selectedUnitId)) {
      const hoursStr = formatOperatingHours(selectedLocation);
      setUnavailablePopup([{
        character: { id: "closed", name: selectedLocation.name, avatar_url: null },
        reason: { iconType: "out", message: `${selectedLocation.name} is closed right now.`, color: "text-amber-400" },
        availableAt: hoursStr ? `Hours: ${hoursStr}` : "Check back later",
      }]);
      return;
    }
    const unavailable = selectedCharacterIds
      .filter(id => !convincedCharacterIds.includes(id))
      .map(id => {
        const char = verifiedTravelCompanions.find(c => c.id === id);
        if (!char) return null;
        const avail = getCharacterTravelAvailability(char, locationMap);
        return avail.available ? null : { character: char, reason: avail.reason, availableAt: avail.availableAt };
      })
      .filter(Boolean);
    if (unavailable.length > 0) { setUnavailablePopup(unavailable); return; }
    setIsTraveling(true);
    const params = new URLSearchParams({ locationId: selectedLocation.id, characterIds: selectedCharacterIds.join(","), observe: "1" });
    // Each traveler's own location before the trip travels with them, exactly as it does
    // when the account holder goes along — so returning them later sends each person back
    // where they actually came from, not all of them to one place.
    const origins = originParamFor(selectedCharacterIds);
    if (origins) params.set("originLocations", origins);
    // A patient room or cell identifies WHICH space inside the facility: Scenes opens on
    // that facility's own Patient Room / Cell zone. Every other visit keeps its
    // environment's zone exactly as before.
    const unitZone = getSelectedSpaceZoneName(selectedLocation);
    const envZone = unitZone || selectedEnvironment?.zone_names?.[0] || null;
    if (envZone) params.set("zoneName", envZone);
    if (selectedEnvironment?.id) params.set("environmentId", selectedEnvironment.id);
    if (selectedUnitId) params.set("unitId", selectedUnitId);
    navigate(`/scene?${params.toString()}`);
  };

  /**
   * WATCH WITHOUT SENDING ANYONE
   *
   * Opens the location's scene with nobody sent ahead. The people already there are
   * the scene. Nothing moves: not the user, not a character. Opening it is a viewing
   * act, so hours and travel availability never gate it.
   */
  const handleObserveLocation = () => {
    if (!selectedLocation) return;
    const params = new URLSearchParams({ locationId: selectedLocation.id, observe: "1" });
    // A patient room or cell identifies WHICH space inside the facility: Scenes opens on
    // that facility's own Patient Room / Cell zone. Every other visit keeps its
    // environment's zone exactly as before.
    const unitZone = getSelectedSpaceZoneName(selectedLocation);
    const envZone = unitZone || selectedEnvironment?.zone_names?.[0] || null;
    if (envZone) params.set("zoneName", envZone);
    if (selectedEnvironment?.id) params.set("environmentId", selectedEnvironment.id);
    if (selectedUnitId) params.set("unitId", selectedUnitId);
    navigate(`/scene?${params.toString()}`);
  };

  const handleSoloTravel = async (locationId) => {
    const location = locationsData.find(l => l.id === locationId);
    if (!location) return;

    // Already standing inside this Destination: entering it is not travel, so its own
    // closing time is not something that can keep the account holder out of it.
    const insideItsDestination = location.id === userPresenceDestination?.id;
    const isOpen = isLocationActiveNow(location);
    if (!insideItsDestination && isOpen === false && !isStudentHousingSpace(location, selectedUnitId)) {
      const hoursStr = formatOperatingHours(location);
      setUnavailablePopup([{
        character: { id: "closed", name: location.name, avatar_url: null },
        reason: { iconType: "out", message: `${location.name} is closed right now.`, color: "text-amber-400" },
        availableAt: hoursStr ? `Hours: ${hoursStr}` : "Check back later",
      }]);
      return;
    }
    setIsTraveling(true);
    const params = new URLSearchParams({ locationId });
    // A chosen apartment, patient room, cell or workplace travels with a solo visit to
    // that property — the destination is that space, never the property as a whole.
    if (selectedUnitId && (getResidentialUnits(location).some((u) => u.unit_id === selectedUnitId) || getWorkplaceById(location, selectedUnitId) || isCommunalSpaceId(selectedUnitId))) params.set("unitId", selectedUnitId);
    const unitZone = getSelectedSpaceZoneName(location);
    if (unitZone) params.set("zoneName", unitZone);
    navigate(`/scene?${params.toString()}`);
  };

  // Where each companion actually was before this trip. Leaving together returns them to
  // that place; nobody is sent home merely because they came along.
  const originParamFor = (ids) => (ids || [])
    .map((id) => {
      const char = verifiedTravelCompanions.find((c) => c.id === id);
      const origin = char?.resolved_current_location_id || char?.current_home_location_id;
      return origin ? `${id}:${origin}` : null;
    })
    .filter(Boolean)
    .join(",");

  const travelLabel = selectedCharacterIds.length === 0
    ? "Go alone"
    : `Go with ${selectedCharacterIds.length} character${selectedCharacterIds.length > 1 ? "s" : ""}`;

  // Location hours check
  const isLocationOpen = (location) => {
    if (!location?.operating_hours || location.operating_hours.length === 0) return null;
    const nowET = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
    const dayOfWeek = nowET.getDay();
    const currentMinutes = nowET.getHours() * 60 + nowET.getMinutes();
    const isInWindow = (open, close) => {
      const o = (open || '').split(':').map(Number);
      const c = (close || '').split(':').map(Number);
      const oMin = o[0] * 60 + (o[1] || 0), cMin = c[0] * 60 + (c[1] || 0);
      if (oMin == null || cMin == null) return false;
      return oMin <= cMin ? currentMinutes >= oMin && currentMinutes <= cMin : currentMinutes >= oMin || currentMinutes <= cMin;
    };
    const daySpecific = location.operating_hours.filter(h => h.day_of_week != null);
    const dayAgnostic = location.operating_hours.filter(h => h.day_of_week == null);
    const todayEntries = daySpecific.filter(h => h.day_of_week === dayOfWeek);
    if (todayEntries.length > 0) return todayEntries.some(h => isInWindow(h.open_time, h.close_time));
    if (daySpecific.length > 0 && todayEntries.length === 0) return false;
    if (dayAgnostic.length > 0) return dayAgnostic.some(h => isInWindow(h.open_time, h.close_time));
    return null;
  };

  // A World is an expansive environment, so it is offered as its own destination
  // section rather than mixed in with the ordinary places.
  const travelWorlds = sortWorldsByName(locationsData);

  const sortedLocations = withoutWorlds([...locationsData])
    .sort((a, b) => {
      const aHasImages = (a.zones || []).some(z => z.image_urls?.length > 0);
      const bHasImages = (b.zones || []).some(z => z.image_urls?.length > 0);
      if (aHasImages !== bHasImages) return bHasImages ? 1 : -1;
      return (a.name || "").localeCompare(b.name || "");
    });

  // Choosing a destination is the same for an ordinary place and a World: a property
  // with environments asks which one first, everything else is selected directly.
  /**
   * A Destination explains itself the moment it becomes the chosen target — the Destination
   * itself or a place inside it. Informational only: reading or dismissing it changes nothing.
   */
  const announceDestination = (loc) => {
    const destination = destinationOf(loc, locationsData);
    if (!destination) return;
    // The account holder is already inside this Destination: entering it is not travel, so
    // there is nothing to arrange and nothing to explain.
    if (userPresenceDestination?.id === destination.id) return;
    setShowDestinationModal(true);
  };

  const handleSelectDestination = (loc) => {
    const envs = getLocationEnvironments(loc);
    if (envs.length > 0) {
      setPendingEnvironmentLocation(loc);
      setSelectedEnvironment(null);
      setShowEnvironmentModal(true);
    } else {
      setSelectedLocation(loc);
      announceDestination(loc);
    }
  };

  return (
    <PullToRefresh onRefresh={() => queryClient.invalidateQueries()}>
    <div className="min-h-screen bg-background pt-16 pb-28">
      <div className="fixed top-0 left-0 right-0 z-50 bg-background/80 backdrop-blur-xl border-b border-border px-4 py-3 flex items-center gap-3">
        <Link to="/home" className="text-muted-foreground hover:text-foreground flex-shrink-0">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        {/* The header's own text gives way instead of the page: min-w-0 lets this column
            shrink, and the single-line subtitle keeps the header compact on a phone. */}
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold text-foreground truncate">Travel</h1>
          <p className="text-xs text-muted-foreground truncate">Choose a place, then who's coming</p>
        </div>
        <FixLocationsButton currentUserEmail={currentUser?.email} />
        <button
          onClick={() => {
            const opening = !showMap;
            setShowMap(opening);
            // Ensure map coordinates are saved only when user opens the map.
            // ensureLocationsMapped writes coordinates to the DB — map pins need them,
            // but the location grid and selector do NOT. Deferred to here by design.
            if (opening && locationsData.length && currentUser?.email) {
              const saveLocation = async (locationId, updates) => {
                await base44.entities.LocationReference.update(locationId, updates);
                queryClient.invalidateQueries({ queryKey: ['locationReferences', currentUser.email] });
              };
              ensureLocationsMapped(locationsData, saveLocation).catch(() => {});
            }
          }}
          className={`p-2 rounded-lg transition-colors ${showMap ? "text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground hover:bg-secondary"}`}
          title="Live Presence Map"
        >
          <Map className="w-5 h-5" />
        </button>
        <button
          onClick={() => setShowDebug(!showDebug)}
          className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          title="Debug Travel Issues"
        >
          <Wrench className="w-5 h-5" />
        </button>
      </div>

      <div className="max-w-lg mx-auto px-4 py-4 space-y-6 relative z-10">

        {/* Live Presence Map */}
        <AnimatePresence>
          {showMap && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="space-y-2 pb-2">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Live World Map</p>
                {/* LOADING GATE: render map only when ALL character data is loaded — never render partial world */}
                {(isLoadingActive || isLoadingNpc) ? (
                  <div className="flex items-center justify-center h-[420px] rounded-[18px] bg-card border border-border">
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-6 h-6 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
                      <p className="text-xs text-muted-foreground">Loading world state...</p>
                    </div>
                  </div>
                ) : (
                  <LivePresenceMap
                    locations={locationsData}
                    characters={mapCharacters}
                    currentUser={currentUser}
                    allCharacters={[...activeCharacters, ...npcCharacters, ...npcFamilyMembers]}
                    onLocationClick={(locationId) => {
                      const loc = locationsData.find(l => l.id === locationId);
                      if (loc) handleSelectDestination(loc);
                    }}
                    onLocationPanelGoHere={handleSoloTravel}
                  />
                )}
                <p className="text-[10px] text-muted-foreground text-center">Tap a location to select it · Character pins show real-time presence</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div>
          <div className="flex items-center gap-2 mb-3">
            <Users className="w-4 h-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Who's coming?</p>
          </div>
          <TravelCharacterSelector
            characters={verifiedTravelCompanions}
            currentUser={currentUser}
            displayName={displayName}
            selectedIds={selectedCharacterIds}
            locationMap={locationMap}
            onToggle={toggleCharacter}
            presenceEntities={allPresenceEntities}
            userSelected={userIncluded}
            onToggleUser={() => setUserIncluded((prev) => !prev)}
          />
        </div>

        {/* Gathering Rooms — globally shared cross-account social spaces */}
        {gatheringRooms.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Users className="w-4 h-4 text-primary" />
              <p className="text-xs font-medium text-primary uppercase tracking-wider">Gathering Rooms</p>
              <span className="text-[10px] text-muted-foreground">Shared social spaces</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {gatheringRooms.map(room => (
                <GatheringRoomCard
                  key={room.id}
                  room={room}
                  currentUser={currentUser}
                  selectedCharacterIds={selectedCharacterIds}
                  myActiveSession={myActiveGatheringRoomSession}
                />
              ))}
            </div>
          </div>
        )}

        {/* Worlds — each expansive environment is a destination of its own */}
        {travelWorlds.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-primary" />
              <p className="text-xs font-medium text-primary uppercase tracking-wider">Worlds</p>
              <span className="text-[10px] text-muted-foreground">{travelWorlds.length}</span>
            </div>
            {/* Wide rectangular cards, each showing its World Cover Image — the same
                picture the Places page shows, fixed until the admin changes it. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {travelWorlds.map((world) => (
                <WorldDestinationCard
                  key={world.id}
                  world={world}
                  isSelected={selectedLocation?.id === world.id}
                  onSelect={handleSelectDestination}
                  presenceEntities={allPresenceEntities}
                  sharedOccupancyById={sharedOccupancyById}
                />
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">Search or select location:</p>
          <input
            type="text"
            placeholder="Type location name..."
            className="w-full px-4 py-2 rounded-xl bg-secondary border border-border focus:outline-none focus:ring-2 focus:ring-primary/50 text-foreground text-sm"
            onFocus={(e) => e.target.style.borderColor = 'var(--primary)'}
            onBlur={(e) => e.target.style.borderColor = 'var(--border)'}
            onInput={(e) => {
              const searchTerm = e.target.value.toLowerCase();
              if (searchTerm) {
                const filtered = sortedLocations.filter(l => l.name.toLowerCase().includes(searchTerm));
                if (filtered.length > 0) setSelectedLocation(filtered[0]);
              }
            }}
          />
        </div>

        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Where are you going?</p>
          <TravelLocationGrid
            locations={sortedLocations}
            selectedLocation={selectedLocation}
            onSelect={handleSelectDestination}
            characters={mapCharacters}
            presenceEntities={allPresenceEntities}
            sharedOccupancyById={sharedOccupancyById}
          />
          <Button onClick={() => setShowRealLocationModal(true)} variant="outline" size="sm" className="w-full rounded-xl gap-2">
            <Plus className="w-4 h-4" />
            Visit a Real Location
          </Button>
        </div>

        <AnimatePresence>
          {selectedLocation && (
            <motion.div
              ref={popupRef}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="sticky bottom-24 pb-2"
            >
              <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                    <MapPin className="w-5 h-5 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-foreground">{selectedLocation.name}</p>
                    {(() => {
                      // The City of the exact place chosen — the selected space's own value
                      // inside a World, otherwise the location's single saved City.
                      const chosenCity = spaceCity(selectedLocation, selectedUnitId || selectedEnvironment?.id || null);
                      return chosenCity ? <p className="text-xs font-normal text-muted-foreground truncate">{chosenCity}</p> : null;
                    })()}
                    {selectedEnvironment ? (
                      <button
                        onClick={() => { setPendingEnvironmentLocation(selectedLocation); setShowEnvironmentModal(true); }}
                        className="flex items-center gap-1 text-xs text-primary hover:underline"
                      >
                        <span>{selectedEnvironment.type === 'residential' ? '🏠' : '🏢'}</span>
                        <span>{selectedEnvironment.name}</span>
                        <span className="text-muted-foreground">· change</span>
                      </button>
                    ) : (
                      <p className="text-xs text-muted-foreground capitalize">
                        {selectedCharacterIds.length === 0 ? "Going alone" : `${selectedCharacterIds.length + 1} people`}
                      </p>
                    )}
                    {(selectedUnits.length > 0 || selectedWorkplaces.length > 0 || selectedCommunalSpaces.length > 0) && (
                      <div className="mt-1">
                        <ApartmentSwitcher
                          units={selectedUnits}
                          workspaces={selectedWorkplaces}
                          communalSpaces={selectedCommunalSpaces}
                          activeUnitId={selectedUnitId}
                          onSelect={setSelectedUnitId}
                          location={selectedLocation}
                          allowNone
                          direction="up"
                        />
                      </div>
                    )}
                  </div>
                  <button onClick={() => setSelectedLocation(null)} className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg transition-colors">
                    <span className="text-base leading-none">✕</span>
                  </button>
                </div>
                {(() => {
                  const homeAccess = checkHomeAccess(selectedLocation);
                  const isHome = selectedLocation.category === "home";
                  const isClosed = isLocationActiveNow(selectedLocation) === false;

                  // For mixed-use locations: an accessible selected environment bypasses business closing.
                  const selectedEnvAccessible = !!selectedEnvironment && isEnvironmentAccessibleNow(selectedEnvironment, false);
                  if (isClosed && !selectedEnvAccessible && !isStudentHousingSpace(selectedLocation, selectedUnitId)) {
                    // Check if explicitly configured mixed-use — if so, allow re-selection of environment
                    const envs = getLocationEnvironments(selectedLocation);
                    if (envs.length > 0) {
                      return (
                        <div className="space-y-2">
                          <p className="text-xs text-amber-400">Business Operations are currently closed.</p>
                          <button
                            onClick={() => { setPendingEnvironmentLocation(selectedLocation); setShowEnvironmentModal(true); }}
                            className="w-full py-2 rounded-xl border border-primary/40 text-xs text-primary hover:bg-primary/10 transition-colors"
                          >
                            Choose a different environment →
                          </button>
                        </div>
                      );
                    }
                    return (
                      <div className="text-center py-1">
                        <p className="text-xs text-amber-400">{selectedLocation.name} is currently closed.</p>
                      </div>
                    );
                  }

                  // UNIFIED: Use presence entities + location record resident_family_members as fallback
                  const presentHere = getPresenceAtLocation(selectedLocation, allPresenceEntities);
                  const lines = [];
                  const seenNames = new Set();
                  // The character records, by id, so a person's own authoritative status is read
                  // rather than a display copy of it.
                  const characterById = {};
                  allCharactersForFamilyScan.forEach((c) => { if (c?.id) characterById[c.id] = c; });

                  // Build resident ID set from all resident fields on the location
                  const residentIdSet = new Set([
                    ...(selectedLocation.resident_character_ids || []),
                    ...(selectedLocation.residents || []).map(r => r.character_id).filter(Boolean),
                  ]);

                  // From unified presence entities — characters physically AT this location right now
                  presentHere.forEach(entity => {
                    const name = entity.display_name;
                    if (seenNames.has(name?.toLowerCase())) return;
                    seenNames.add(name?.toLowerCase());

                    const isResidentHere = entity.residence_location_id === selectedLocation.id ||
                      residentIdSet.has(entity.id);

                    // The account holder checked in to a room here: they are a guest of that
                    // room, so they are listed under it — never as an anonymous "other" and
                    // never as a resident without an apartment. The room comes from the real
                    // stay registry: an active stay first, otherwise the room they occupy
                    // while their presence is still at this place.
                    const userSpace = (entity.is_user === true || entity.effective_presence_type === 'user')
                      ? (userHotelStay?.location_id === selectedLocation.id
                          ? { unit_id: userHotelStay.unit_id, unit_name: userHotelStay.unit_name, active: true }
                          : findSpaceForPerson(locationsData, currentUser?.id, selectedLocation.id))
                      : null;
                    const guestUnitId = userSpace?.unit_id || null;

                    let status = entity.resolved_presence_status || (isHome ? 'home' : 'here');
                    // Resident physically here — never label as "visiting"
                    if (isResidentHere && status === 'visiting') status = 'home';

                    // What this person authoritatively IS here — a patient under care, or someone
                    // in custody. Read from their own status, never from the fact that they are
                    // standing in a facility, so staff and visitors are never labelled.
                    const institutional = resolveInstitutionalStatus(
                      characterById[entity.id] || null,
                      selectedLocation,
                      entity.authoritative_presence_status || entity.resolved_presence_status
                    );

                    let color = (isHome || isResidentHere) ? 'text-green-400' : 'text-blue-400';
                    if (status === 'visiting') { color = 'text-amber-400'; }
                    if (status === 'home' || status === 'sleeping' || status === 'napping') {
                      color = status === 'home' ? 'text-green-400' : 'text-blue-400';
                      status = status === 'sleeping' || status === 'napping' ? 'sleeping' : 'home';
                    }
                    // ON SHIFT is shown as working whatever produced it — a plain schedule,
                    // the work authority's shift lock, or a shift at a workplace inside a
                    // larger property. One rule, no source-string exceptions.
                    if (status === 'at_work') {
                      status = 'working';
                      color = 'text-purple-400';
                    }
                    if (guestUnitId && userSpace?.active) { status = 'checked in'; color = 'text-emerald-400'; }
                    else if (guestUnitId) { status = 'staying'; color = 'text-cyan-400'; }
                    // The circumstance they are actually in: a vacationing guest is
                    // vacationing, not "home", wherever they are staying.
                    if (entity.resolved_circumstance?.kind === 'vacationing') { status = 'vacationing'; color = 'text-sky-400'; }
                    else if (entity.resolved_circumstance?.kind === 'staying' && !guestUnitId) { status = 'staying'; color = 'text-cyan-400'; }
                    // An active institutional status outranks every accommodation wording: the
                    // room or cell someone occupies never turns a patient or an inmate into a guest.
                    if (institutional) {
                      status = institutional;
                      color = institutional === 'incarcerated' ? 'text-orange-400' : 'text-rose-400';
                    }
                    // The specific space they occupy — their suite, room or residence — so
                    // they are listed under it rather than under the property in general.
                    const spaceUnitId = entity.resolved_space_unit_id && !String(entity.resolved_space_unit_id).startsWith('workspace:')
                      ? entity.resolved_space_unit_id : null;
                    lines.push({
                      name, status, color, id: entity.id, unitId: guestUnitId || spaceUnitId,
                      // The account holder's own line carries their exact room, so it is never
                      // listed as an anonymous "other" standing in the general space.
                      isUser: entity.is_user === true,
                      spaceName: userSpace?.unit_name || null,
                    });
                  });

                  // RESIDENTS WHO ARE AWAY: show residents not physically here as "out"
                  // This covers VGC Towers NPCs who were distributed to other locations
                  allPresenceEntities.forEach(entity => {
                    if (!residentIdSet.has(entity.id) && entity.residence_location_id !== selectedLocation.id) return;
                    if (entity.resolved_current_location_id === selectedLocation.id) return; // already shown above
                    const name = entity.display_name;
                    if (!name || seenNames.has(name?.toLowerCase())) return;
                    seenNames.add(name.toLowerCase());
                    lines.push({ name, status: 'out', color: 'text-amber-400', id: entity.id });
                  });

                  // LOCATION RECORD FALLBACK: resident_family_members listed on this location.
                  // RULE: Only show if source_character_id is a confirmed resident of THIS location.
                  // Never infer from name matching or family relationship alone.
                  (selectedLocation.resident_family_members || []).forEach(fam => {
                    if (!fam.name) return;
                    if (seenNames.has(fam.name.toLowerCase())) return;

                    // Gate: the source character that owns this family entry must live HERE.
                    // If source_character_id is set, verify they are actually a resident of this location.
                    if (fam.source_character_id) {
                      const sourceChar = allCharactersForFamilyScan.find(c => c.id === fam.source_character_id);
                      if (!sourceChar) return; // source character not loaded — skip
                      const sourceHomesHere = sourceChar.current_home_location_id === selectedLocation.id;
                      const sourceInResidents = residentIdSet.has(sourceChar.id);
                      if (!sourceHomesHere && !sourceInResidents) {
                        // Source character lives somewhere else — this family member belongs to THAT home, not this one
                        console.log(`[Travel Popup] SUPPRESSED family member "${fam.name}" — source char ${sourceChar.name} lives at ${sourceChar.current_home_location_id}, not ${selectedLocation.id}`);
                        return;
                      }
                    } else {
                      // No source_character_id — cannot verify ownership — skip to prevent bleed-over
                      return;
                    }

                    seenNames.add(fam.name.toLowerCase());
                    lines.push({ name: fam.name, status: 'home', color: 'text-green-400' });
                  });

                  // resident_character_ids fallback for NPCs/family not caught above
                  (selectedLocation.resident_character_ids || []).forEach(resId => {
                    const resChar = allCharactersForFamilyScan.find(c => c.id === resId);
                    if (!resChar) return;
                    const name = resChar.display_name || resChar.name;
                    if (!name || seenNames.has(name.toLowerCase())) return;
                    if (resChar.character_type === 'active_created_character') return;
                    seenNames.add(name.toLowerCase());
                    lines.push({ name, status: 'home', color: 'text-green-400', id: resId });
                  });

                  // PATIENTS / INMATES ASSIGNED TO A ROOM OR CELL
                  // A hospital or correctional facility keeps its people in the unit
                  // assignments Places already defines, so each assigned person is listed
                  // under their own room or cell before they are chosen for a visit.
                  // A stay that has ended is no longer an assignment, so a discharged
                  // patient or released inmate is not listed as an occupant.
                  selectedUnits.forEach(unit => getActiveUnitOccupantIds(selectedLocation, unit, allCharactersForFamilyScan).forEach(occId => {
                    const occ = allCharactersForFamilyScan.find(c => c.id === occId);
                    if (!occ) return;
                    const name = occ.display_name || occ.name;
                    if (!name || seenNames.has(name.toLowerCase())) return;
                    seenNames.add(name.toLowerCase());
                    const institutional = resolveInstitutionalStatus(occ, selectedLocation);
                    const status = institutional || occ.resolved_presence_status || 'present';
                    lines.push({
                      name,
                      status,
                      color: institutional
                        ? (institutional === 'incarcerated' ? 'text-orange-400' : 'text-rose-400')
                        : 'text-muted-foreground',
                      id: occ.id,
                    });
                  }));

                  console.log(`[Travel Popup] ${selectedLocation.name}: ${lines.length} residents shown`, lines.map(l => l.name));

                  // Residents grouped by apartment (when this property has units), compact
                  // and scrollable so the panel never grows with the household size.
                  const presenceSummary = (
                    <ResidentPresenceList lines={lines} units={selectedUnits} residentIds={[...residentIdSet]} location={selectedLocation} />
                  );

                  // VGC Towers: show how many residents are out
                  let vgcTowersNote = null;
                  if (isHome && vgcTowers && selectedLocation.id === vgcTowers.id && vgcTowersResidents.length > 0) {
                    const residentsAway = vgcTowersResidents.filter(r => r.is_away).length;
                    if (residentsAway > 0) {
                      vgcTowersNote = (
                        <p className="text-xs text-amber-400 mt-2">
                          {residentsAway} resident{residentsAway > 1 ? 's' : ''} out traveling
                        </p>
                      );
                    }
                  }

                  // REMOVED: false "Nobody's home" block — if residents exist from location record, always allow travel

                  return (
                    <>
                      {presenceSummary}
                      {vgcTowersNote}
                      <Button onClick={handleTravel} disabled={isTraveling || !userIncluded} className="w-full h-12 rounded-xl gap-2">
                        <Navigation className="w-4 h-4" />
                        {travelLabel}
                      </Button>
                      {!userIncluded && (
                        <p className="text-[10px] text-muted-foreground text-center leading-tight">
                          You're staying behind. Select yourself above to go with them.
                        </p>
                      )}
                      {selectedCharacterIds.length >= 1 && (
                        <>
                          <Button onClick={handleSendCharacters} disabled={isTraveling} variant="outline" className="w-full h-10 rounded-xl gap-2 mt-2">
                            <Eye className="w-4 h-4" />
                            Send them without going
                          </Button>
                          <p className="text-[10px] text-muted-foreground text-center leading-tight">
                            They go on their own and interact with whoever is there. You stay where you are and watch from outside.
                          </p>
                        </>
                      )}
                    </>
                  );
                })()}
                <button
                  onClick={handleObserveLocation}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border border-border text-xs text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Just watch who's there
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {locationsData.length === 0 && (
          <div className="text-center py-12 space-y-3">
            <MapPin className="w-12 h-12 text-muted-foreground/30 mx-auto" />
            <p className="text-sm font-medium text-foreground">No locations yet</p>
            <p className="text-xs text-muted-foreground">Add locations in the Places tab first.</p>
            <Link to="/locations">
              <Button variant="outline" size="sm" className="rounded-xl mt-2">Go to Places</Button>
            </Link>
          </div>
        )}
      </div>

      <AnimatePresence>
        {unavailablePopup && (
          <CharacterAvailabilityPopup
            unavailable={unavailablePopup}
            onClose={() => setUnavailablePopup(null)}
          />
        )}
      </AnimatePresence>

      <BusyCharacterPopup
        isOpen={!!busyPopup}
        character={busyPopup?.character}
        busyReason={busyPopup?.reason}
        onConvince={handleConvinceCharacter}
        onClose={() => setBusyPopup(null)}
        isProcessing={isConvincing}
      />

      <WakeUpModal
        isOpen={!!wakeUpModal}
        onClose={handleLeaveAsleep}
        character={wakeUpModal?.character}
        wakeTime={wakeUpModal?.character?.wake_up_time}
        onLeaveAsleep={handleLeaveAsleep}
        onWakeUp={handleWakeUp}
        isProcessing={isWakingUp}
      />

      <RealLocationModal
        isOpen={showRealLocationModal}
        onClose={() => setShowRealLocationModal(false)}
        onConfirm={(locationData) => {
          setShowRealLocationModal(false);
          handleRealLocationConfirm(locationData);
        }}
      />

      <EnvironmentSelectorModal
        location={pendingEnvironmentLocation}
        isOpen={showEnvironmentModal}
        isLocationOpenNow={pendingEnvironmentLocation ? isLocationOpen(pendingEnvironmentLocation) : null}
        onClose={() => {
          setShowEnvironmentModal(false);
          setPendingEnvironmentLocation(null);
        }}
        onSelect={(env) => {
          setSelectedEnvironment(env);
          setSelectedLocation(pendingEnvironmentLocation);
          announceDestination(pendingEnvironmentLocation);
          setPendingEnvironmentLocation(null);
          setShowEnvironmentModal(false);
        }}
      />

      {/* A Destination is reached through Vacation Mode or through Scenes by plane.
          Informational only: nothing changes when it is opened or dismissed. */}
      <DestinationTravelModal open={showDestinationModal} onClose={() => setShowDestinationModal(false)} />

      {/* A checked-in guest cannot enter a place outside their Destination with their own
          presence. Informational only: dismissing it changes nothing. */}
      <CheckedInReminderModal stay={checkedInReminder} onClose={() => setCheckedInReminder(null)} />

      <BottomNav />

      <AnimatePresence>
        {showDebug && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="fixed bottom-24 right-4 w-80 max-h-96 bg-card border border-border rounded-xl shadow-lg overflow-y-auto z-30 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Debug Info</h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={async () => {
                    setIsDistributing(true);
                    setDistributeResult(null);
                    try {
                      const res = await base44.functions.invoke('distributeVGCTowersNPCs', {});
                      setDistributeResult(res?.data || { error: 'No response' });
                      // Use shared query keys — same as Home
                      await queryClient.invalidateQueries({ queryKey: ['characters', currentUser?.email] });
                      await queryClient.invalidateQueries({ queryKey: ['npc-characters', currentUser?.id] });
                    } catch (e) {
                      setDistributeResult({ error: e.message });
                    } finally {
                      setIsDistributing(false);
                    }
                  }}
                  disabled={isDistributing}
                  className="text-xs px-2 py-1 rounded bg-primary/20 text-primary hover:bg-primary/30 transition-colors disabled:opacity-50"
                >
                  {isDistributing ? 'Running...' : 'Distribute NPCs'}
                </button>
                <button onClick={() => setShowDebug(false)} className="text-muted-foreground hover:text-foreground">✕</button>
              </div>
            </div>

            {distributeResult && (
              <div className={`text-[10px] rounded-lg p-2 space-y-1 ${distributeResult.error ? 'bg-destructive/10 border border-destructive/30' : 'bg-green-500/10 border border-green-500/30'}`}>
                {distributeResult.error ? (
                  <p className="text-destructive font-medium">Error: {distributeResult.error}</p>
                ) : (
                  <>
                    <p className="text-green-400 font-semibold">✓ {distributeResult.distributed}/{distributeResult.totalVGCResidents} NPCs moved — UI refreshed</p>
                    {distributeResult.finalNPCStates?.map((s, i) => (
                      <p key={i} className={`truncate ${s.flag === 'NOWHERE_FIX' ? 'text-amber-400' : 'text-muted-foreground'}`}>
                        • {s.name} → <span className="text-blue-400">{s.location}</span>
                      </p>
                    ))}
                    {distributeResult.ineligible?.length > 0 && (
                      <p className="text-amber-400 mt-1">Ineligible: {distributeResult.ineligible.map(x => `${x.name} (${x.reason})`).join(', ')}</p>
                    )}
                  </>
                )}
              </div>
            )}
            <div className="space-y-1 text-xs">
              <p className="font-medium text-muted-foreground">Locations: {locationsData.length}</p>
              {locationsData.map(l => (
                <div key={l.id} className="text-[10px] text-muted-foreground/70 truncate">• {l.name} (id: {l.id.slice(0, 8)})</div>
              ))}
            </div>
            <div className="space-y-1 text-xs border-t border-border pt-2">
              <p className="font-medium text-muted-foreground">Active Characters: {activeCharacters.length}</p>
              {[...activeCharacters].sort((a, b) => (a.display_name || a.name || '').localeCompare(b.display_name || b.name || '')).map(c => {
                const presenceEntity = allPresenceEntities.find(e => e.id === c.id);
                return (
                  <div key={c.id} className="text-[10px] space-y-0.5 border-b border-border/30 pb-1">
                    <span className="text-foreground/80 font-medium">{c.name}</span>
                    <div className="text-muted-foreground/70 pl-2">
                      <span className="text-blue-400">canonical: </span>{presenceEntity?.resolved_current_location_name || 'unresolved'}
                      {' '}(<span className={presenceEntity?.is_sleeping ? 'text-blue-300' : 'text-green-400'}>{presenceEntity?.resolved_presence_status || '?'}</span>)
                      <span className="text-muted-foreground/50"> src: {presenceEntity?.resolved_source_reason || '?'}</span>
                    </div>
                    <div className="text-muted-foreground/50 pl-2">db: {c.resolved_current_location_name || 'none'} / {c.resolved_presence_status || '?'}</div>
                  </div>
                );
              })}
            </div>
            <div className="space-y-1 text-xs border-t border-border pt-2">
              <p className="font-medium text-muted-foreground">NPC Fictitious: {npcCharacters.length} · Family: {npcFamilyMembers.length}</p>
              {[...npcCharacters, ...npcFamilyMembers].sort((a, b) => (a.display_name || a.name || '').localeCompare(b.display_name || b.name || '')).map(c => (
                <div key={c.id} className="text-[10px]">
                  <span className={c.character_type === 'npc_family_member' ? 'text-purple-400/70' : 'text-muted-foreground/70'}>• {c.name} ({c.character_type}):</span>
                  {c.resolved_current_location_name ? (
                    <span className="text-blue-400"> {c.resolved_current_location_name}</span>
                  ) : c.current_home_location_id ? (
                    <span className="text-amber-400"> home ({locationMap[c.current_home_location_id]?.name || c.current_home_location_id.slice(0, 8)})</span>
                  ) : (
                    <span className="text-red-400"> [NO LOCATION]</span>
                  )}
                </div>
              ))}
              {npcCharacters.length === 0 && npcFamilyMembers.length === 0 && (
                <p className="text-[10px] text-muted-foreground/50">No NPC or family characters found</p>
              )}
            </div>
            <div className="space-y-1 text-xs border-t border-border pt-2">
              <p className="font-medium text-muted-foreground">User Presence State:</p>
              <div className="text-[10px] bg-secondary/50 rounded p-1.5 space-y-0.5">
                <p className={userPresence.isAway ? 'text-amber-400' : 'text-green-400'}>
                  status: {userPresence.isAway ? 'away' : 'present'}
                </p>
                <p className="text-muted-foreground/70">locationId: {userPresence.locationId || '[none]'}</p>
                <p className="text-muted-foreground/70">locationName: {userPresence.locationName || '[none]'}</p>
                <p className="text-muted-foreground/70">settingsId: {safeSettings?.id || '[null — not loaded]'}</p>
                <p className={allPresenceEntities.some(e => e.effective_presence_type === 'user') ? 'text-green-400' : 'text-red-400'}>
                  user in entities: {allPresenceEntities.some(e => e.effective_presence_type === 'user') ? 'YES' : 'NO'}
                </p>
              </div>
            </div>
            <div className="space-y-1 text-xs border-t border-border pt-2">
              <p className="font-medium text-muted-foreground">Unified Presence: {allPresenceEntities.length} total · {allPresenceEntities.filter(e => e.is_currently_present).length} present</p>
              {allPresenceEntities.filter(e => e.effective_presence_type === 'npc_family_member').map(e => (
                <div key={e.id} className="text-[10px]">
                  <span className="text-purple-400/70">• {e.display_name} (family):</span>
                  <span className={e.is_currently_present ? 'text-green-400' : 'text-red-400'}> {e.resolved_current_location_name || '[no location]'}</span>
                  {e.source_type === 'internal_family' && <span className="text-muted-foreground/50"> [internal]</span>}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </PullToRefresh>
  );
}