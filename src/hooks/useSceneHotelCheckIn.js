import { useMemo, useState } from "react";
import {
  hotelWorkplaceFor,
  hotelRoomsWithAvailability,
  buildCheckInPlan,
  checkInLine,
  findActiveStay,
} from "@/lib/hotelStay";
import { isOwnedByAccount } from "@/lib/accountOwnership";

/**
 * useSceneHotelCheckIn — the existing Check In and Check Out activities, connected to the
 * hotel's real accommodations.
 *
 * WHO MAY CHECK IN: everyone actually taking part in this scene — the characters present at
 * this place and the ones selected into it — plus the user whenever their own presence is
 * here. Presence decides who is selectable, never an avatar and never a profile.
 *
 * Checking in establishes an actual stay in the exact room chosen, configures each
 * character's existing Vacation Mode (destination, that room as the Vacation Home, and the
 * established one-day-later vacation duration), and records the user's own stay without
 * giving them character Life Needs. Checking out releases only the people who actually
 * check out, and only their own stay.
 */
export default function useSceneHotelCheckIn({
  base44,
  queryClient,
  currentUser,
  location,
  locationsData = [],
  characters = [],
  activityActors = [],
  // Everyone taking part in this scene, exactly as the scene itself resolves them —
  // including whoever traveled here, whose own record may not have caught up yet.
  guests = [],
  // The people the user actually brought to this scene. They are here because the user
  // traveled with them, whatever their own record still says.
  traveledWithChars = [],
  // Everyone the app's own presence resolution places at this place right now — the exact
  // list Who's Here reads. A vacationing character lives at their vacation home even
  // before their stored location catches up, and this is where that shows.
  presentHere = [],
  // The people SELECTED on this page — the observe cast while watching, the chosen
  // characters while taking part. They are in this scene because the user put them in it,
  // whether or not their own record has caught up with the travel yet.
  selectedCast = [],
  // The account holder's own presence at this place, as the scene resolves it.
  userPresentHere = false,
  // The place the account holder's own record says they are standing in. Presence is
  // present here when either this or the resolved entity above places them at this place.
  userPresenceLocationId = null,
  // The name the account holder goes by in this world — the same name the scene shows.
  userDisplayName = null,
  activeZone = null,
  setMessages,
}) {
  const [show, setShow] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const hotelWorkplace = useMemo(
    () => hotelWorkplaceFor(location, activeZone),
    [location?.id, (location?.workplaces || []).map((w) => w.workplace_id).join(","), activeZone]
  );

  /**
   * Everyone who may check in. A character standing in this hotel is selectable whether or
   * not they were picked in Who's Here; the people selected into the scene are selectable;
   * and the user is selectable only while their own presence is at this place.
   */
  // The account's own character records, by id — the existing ownership authority. A
  // character belonging to another account is never a check-in candidate, however present
  // they are in this scene.
  const ownedById = useMemo(() => {
    const map = new Map();
    (characters || []).forEach((c) => { if (c?.id) map.set(c.id, c); });
    return map;
  }, [(characters || []).map((c) => `${c.id}:${c.owner_email || ""}`).join(",")]);

  const candidates = useMemo(() => {
    const seen = new Set();
    const list = [];
    const push = (id, name, isUser) => {
      if (!id || seen.has(id)) return;
      // Only the account holder and their own characters may check in here.
      if (!isUser && !isOwnedByAccount(ownedById.get(id), currentUser)) return;
      seen.add(id);
      list.push({ id, name: name || "Guest", isUser: !!isUser });
    };
    // Whoever the user traveled here with comes first: they are in this scene by the user's
    // own action, so they are always selectable — even while their stored location lags.
    (traveledWithChars || []).forEach((p) => {
      if (!p?.id) return;
      if (p.isUser || p.id === currentUser?.id) return;
      push(p.id, p.name || p.display_name, false);
    });
    // The cast chosen on this page: whoever the user selected is in this scene.
    (selectedCast || []).forEach((p) => {
      if (!p?.id) return;
      if (p.isUser || p.id === currentUser?.id) return;
      push(p.id, p.name || p.display_name, false);
    });
    // Everyone in this scene: the characters present here and the ones selected into it.
    (guests || []).forEach((p) => {
      if (!p?.id) return;
      if (p.isUser || p.id === currentUser?.id) return;
      push(p.id, p.name || p.display_name, false);
    });
    // Selected into this scene.
    (activityActors || []).forEach((p) => {
      if (!p?.id) return;
      if (p.isUser || p.id === currentUser?.id) return;
      push(p.id, p.name || p.display_name, false);
    });
    // Everyone the presence resolution places here right now — the same people Who's Here
    // lists, including a vacationing character at their vacation home whose stored location
    // has not been rewritten yet.
    (presentHere || []).forEach((e) => {
      if (!e?.id) return;
      if (e.is_user === true || String(e.id).startsWith("user_")) return;
      if (String(e.id).startsWith("npc_")) return;
      push(e.id, e.display_name || e.name, false);
    });
    // Present here, by their own authoritative record. Where someone genuinely lives is
    // never second-guessed: a resident of this place is here, exactly like a visitor.
    (characters || []).forEach((c) => {
      if (!c?.id) return;
      if (c.life_status === "deceased") return;
      if (["deleted", "soft_deleted", "merged", "moved_away"].includes(c.status)) return;
      if (c.character_type === "npc_world_service") return;
      if (c.resolved_current_location_id !== location?.id) return;
      push(c.id, c.name || c.display_name, false);
    });
    // The account holder is a guest whenever their own presence is this place — either the
    // resolved presence entity or their own record placing them here.
    const userIsHere = userPresentHere || (!!location?.id && userPresenceLocationId === location.id);
    if (userIsHere && currentUser?.id) push(currentUser.id, userDisplayName || currentUser.full_name || "You", true);
    return list;
  }, [
    (traveledWithChars || []).map((p) => p.id).join(","),
    (selectedCast || []).map((p) => p.id).join(","),
    (guests || []).map((p) => p.id).join(","),
    (activityActors || []).map((p) => p.id).join(","),
    (presentHere || []).map((e) => e.id).join(","),
    (characters || []).map((c) => `${c.id}:${c.resolved_current_location_id || ""}`).join(","),
    location?.id,
    userPresentHere,
    userPresenceLocationId,
    userDisplayName,
    currentUser?.id,
    currentUser?.full_name,
    ownedById,
  ]);

  /**
   * Everyone who may actually check out here: the account holder when they hold an active
   * accommodation at this property, and characters belonging to their own account who hold
   * one. Another account's guest is never listed, and nobody is pre-selected.
   */
  const checkoutCandidates = useMemo(() => {
    if (!location || !hotelWorkplace) return [];
    const rooms = hotelRoomsWithAvailability(location, hotelWorkplace);
    const list = [];
    rooms.forEach(({ unit, guests: staying }) => {
      (staying || []).forEach((stay) => {
        if (!stay?.id) return;
        const isUser = stay.kind === "user" && stay.id === currentUser?.id;
        const isOwnCharacter = stay.kind === "character" && isOwnedByAccount(ownedById.get(stay.id), currentUser);
        if (!isUser && !isOwnCharacter) return;
        list.push({
          id: stay.id,
          name: isUser ? "You" : (stay.name || ownedById.get(stay.id)?.name || "Guest"),
          isUser,
          unit_name: unit.unit_name,
        });
      });
    });
    return list;
  }, [location, hotelWorkplace, currentUser?.id, ownedById]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["locations"] });
    queryClient.invalidateQueries({ queryKey: ["character"] });
    queryClient.invalidateQueries({ queryKey: ["characters", currentUser?.email] });
    queryClient.invalidateQueries({ queryKey: ["userSettings", currentUser?.email] });
  };

  const openCheckIn = async () => {
    setError(null);
    // A place with no hotel has no guest rooms to offer. It is answered plainly instead of
    // opening nothing at all.
    if (!hotelWorkplace) {
      setMessages?.((prev) => [...prev, {
        id: `${Date.now()}_checkin_nohotel`,
        sender: "narrative",
        content: `${location?.name || "This place"} has no hotel with guest rooms.`,
        timestamp: new Date().toISOString(),
      }]);
      return;
    }
    setShow(true);
    // The modal reads the property's real registry. A stay whose own check-out instant has
    // passed is already not an active stay, so it never occupies a room.
    refresh();
  };

  const close = () => {
    if (saving) return;
    setShow(false);
    setError(null);
  };

  /**
   * Go to room — the room the people in this scene actually hold. The choice is theirs: the
   * user and the characters they have selected, read from the stay registry. Another guest
   * staying in a different room of the same hotel is never walked into.
   */
  const goToRoom = (people = null) => {
    if (!hotelWorkplace) return null;
    const chosen = Array.isArray(people) ? people.filter((p) => p?.id) : [];
    const pool = chosen.length > 0 ? chosen : candidates;
    for (const person of pool) {
      const stay = findActiveStay(location, hotelWorkplace, person.id);
      if (stay) return stay;
    }
    setMessages?.((prev) => [...prev, {
      id: `${Date.now()}_goroom_none`,
      sender: "narrative",
      content: chosen.length > 0
        ? "The people you have selected are not checked in to a room here."
        : "No one in this scene is checked in to a room here.",
      timestamp: new Date().toISOString(),
    }]);
    return null;
  };

  const confirm = async ({ unit, nights, participants, privateRemainder = false }) => {
    if (!hotelWorkplace || !unit) return;
    setSaving(true);
    setError(null);
    try {
      // THE STAY IS SAVED NOW, ON THE SERVER, AGAINST THE PROPERTY'S FRESH RECORD.
      // The room, its remaining space and each guest's existing stay are verified there, and
      // only this stay is merged in — a copy loaded before someone else's check-in can never
      // overwrite it. Nothing about this waits for the scene to end.
      const res = await base44.functions.invoke("hotelStayRegistry", {
        action: "checkin",
        locationId: location.id,
        workplaceId: hotelWorkplace.workplace_id,
        unitId: unit.unit_id,
        nights,
        guests: participants.map((p) => ({
          id: p.id,
          kind: p.isUser ? "user" : "character",
          name: p.isUser ? "You" : p.name,
        })),
      });
      const saved = res?.data || res;
      // A refused or failed save is shown as a failure. The check-in narrative is written
      // only once the stay actually exists.
      if (!saved || saved.success !== true) {
        setError(saved?.message || "Could not check in. The stay was not saved.");
        refresh();
        return;
      }

      const plan = buildCheckInPlan({
        location,
        workplace: hotelWorkplace,
        unit,
        nights,
        participants,
        allLocations: locationsData,
      });
      // The server's own instants are the stay's instants.
      const checkOutAt = saved.checkOutAt || plan.checkOutAt;

      // Each character keeps their own existing Vacation Mode record — activated, with the
      // destination and the exact room, and the established one-day-later duration. Every
      // character checking in is activated from their OWN fresh record, so a vacation
      // location they already chose is never lost, and one guest's record never prevents
      // the others from being switched on.
      const notActivated = [];
      for (const id of plan.characterIds) {
        try {
          const record = await base44.entities.Character.get(id);
          // THIS VACATION'S OWN AUTHORIZATION — never an accumulation.
          // Each activation of Vacation Mode is one specific vacation with its own chosen
          // destinations. A place this character vacationed at before is not authorized for
          // this one, and their permanent residence is never added on their behalf: only the
          // destination and the Vacation Home the check-in actually establishes are written.
          const permanentHomeIds = [record?.current_home_location_id, record?.home_location_id].filter(Boolean);
          const nowIso = new Date().toISOString();
          const thisVacationIds = [...new Set([plan.vacation.destinationId, plan.vacation.homeLocationId].filter(Boolean))]
            // The permanent residence is written only when it IS the place being stayed in.
            .filter((locId) => !permanentHomeIds.includes(locId) || locId === plan.vacation.homeLocationId);
          await base44.entities.Character.update(id, {
            vacation_mode: true,
            vacation_location_ids: thisVacationIds,
            vacation_home_location_id: plan.vacation.homeLocationId,
            vacation_home_unit_id: plan.vacation.unitId,
            // The stay IS their presence: while they are checked in, the hotel is where they
            // are. Their committed location follows the check-in, so nothing in the app keeps
            // reporting the address they left.
            resolved_current_location_id: location.id,
            resolved_current_location_name: location.name || "",
            resolved_location_type: "home",
            resolved_presence_status: "home",
            resolved_source_reason: "hotel_check_in",
            resolved_last_updated_at: nowIso,
            location_status: "at_location",
            last_location_update_time: nowIso,
          });
        } catch {
          notActivated.push(String(participants.find((p) => p.id === id)?.name || "a guest").trim());
        }
      }

      // The user's own stay and presence — command-driven, no Life Needs, no automation.
      if (plan.userStay && currentUser?.email) {
        const patch = {
          user_hotel_stay: { ...plan.userStay, check_out_at: checkOutAt },
          user_current_location_id: location.id,
          user_current_location_name: location.name,
          user_presence_status: "present",
          user_presence_updated_at: new Date().toISOString(),
        };
        const rows = await base44.entities.UserSettings.filter({ owner_email: currentUser.email });
        if (rows[0]) await base44.entities.UserSettings.update(rows[0].id, patch);
        else await base44.entities.UserSettings.create({ owner_email: currentUser.email, owner_user_id: currentUser.id, ...patch });
      }

      const names = participants.map((p) => (p.isUser ? "You" : p.name)).filter(Boolean);
      setMessages?.((prev) => [...prev, {
        id: `${Date.now()}_checkin`,
        sender: "narrative",
        content: `${checkInLine(plan, names)} ${nights} ${nights === 1 ? "night" : "nights"}, until ${new Date(checkOutAt).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}.${notActivated.length ? ` Vacation Mode could not be switched on for ${notActivated.join(", ")}.` : ""}`,
        timestamp: new Date().toISOString(),
      }]);

      // The booking account's privacy choice is made with the check-in itself: reserving the
      // remaining space, or leaving it open, is recorded in the same request. Turning it off
      // later is the same choice reversed through this account's own reservation.
      if (typeof privateRemainder === "boolean") {
        const result = await base44.functions.invoke("hotelStayRegistry", {
          action: "setPrivacy",
          locationId: location.id,
          unitId: unit.unit_id,
          enabled: privateRemainder,
        }).catch((err) => ({ data: { success: false, message: err?.message } }));
        if (result?.data?.success === false) {
          setMessages?.((prev) => [...prev, {
            id: `${Date.now()}_privacy_failed`,
            sender: "narrative",
            content: `The room's privacy could not be changed: ${result.data.message || "the hotel refused the change."}`,
            timestamp: new Date().toISOString(),
          }]);
        }
      }
      refresh();
      setShow(false);
    } catch (e) {
      setError(e?.message || "Could not check in.");
    } finally {
      setSaving(false);
    }
  };

  /**
   * Check Out opens the selection first. Only the individuals the user picks lose their own
   * accommodation — never everyone in the room, the travel party or the hotel.
   */
  const openCheckOut = () => {
    setError(null);
    if (!hotelWorkplace) {
      setMessages?.((prev) => [...prev, {
        id: `${Date.now()}_checkout_nohotel`,
        sender: "narrative",
        content: `${location?.name || "This place"} has no hotel with guest rooms.`,
        timestamp: new Date().toISOString(),
      }]);
      return;
    }
    if (checkoutCandidates.length === 0) {
      setMessages?.((prev) => [...prev, {
        id: `${Date.now()}_checkout_none`,
        sender: "narrative",
        content: "No one here is checked in to this hotel.",
        timestamp: new Date().toISOString(),
      }]);
      return;
    }
    refresh();
    setShowCheckout(true);
  };

  const closeCheckout = () => {
    if (saving) return;
    setShowCheckout(false);
    setError(null);
  };

  /** Check Out — only the explicitly selected people lose their own accommodation. */
  const checkOut = async (selected = []) => {
    if (!location) return;
    const ids = (Array.isArray(selected) ? selected : []).filter((p) => p?.id).map((p) => p.id);
    if (ids.length === 0) return;
    setSaving(true);
    setError(null);
    // Released on the server against the property's fresh record: only these people's own
    // stays end, and a stay written after this page loaded is never lost.
    const res = await base44.functions.invoke("hotelStayRegistry", {
      action: "checkout",
      locationId: location.id,
      guestIds: ids,
    });
    const result = res?.data || res;
    // A refused check-out is shown as a refusal — never reported as success.
    if (result?.success === false) {
      setError(result.message || "Could not check out. Nothing was changed.");
      setSaving(false);
      return;
    }
    const released = result?.released || [];
    if (released.length === 0) {
      setError("Those selected are not checked in to this hotel.");
      setSaving(false);
      return;
    }
    const userReleased = released.some((s) => s.kind === "user");
    if (userReleased && currentUser?.email) {
      const rows = await base44.entities.UserSettings.filter({ owner_email: currentUser.email });
      if (rows[0]) await base44.entities.UserSettings.update(rows[0].id, { user_hotel_stay: null });
    }
    const names = released.map((s) => (s.kind === "user" ? "You" : s.name)).filter(Boolean);
    setMessages?.((prev) => [...prev, {
      id: `${Date.now()}_checkout`,
      sender: "narrative",
      content: `${names.join(", ")} checked out.`,
      timestamp: new Date().toISOString(),
    }]);
    refresh();
    setShowCheckout(false);
    setSaving(false);
  };

  return {
    show,
    openCheckIn,
    close,
    confirm,
    checkOut,
    openCheckOut,
    closeCheckout,
    showCheckout,
    checkoutCandidates,
    goToRoom,
    saving,
    error,
    hotelWorkplace,
    candidates,
  };
}