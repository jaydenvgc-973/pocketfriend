/**
 * sceneNextScene.js — what a confirmed Next Scene (or a confirmed ride) actually does.
 *
 * It moves only the chosen people, through the app's existing presence call, records the
 * scene being left, and opens the destination scene. A ride is the same transition taken
 * inside a vehicle, so the destination scene is told which car it opened in and whose.
 */
import { invalidateSceneCharacters } from "@/lib/sceneCharacterQueries";

export async function runNextSceneTransition(payload, deps) {
  const { destination, zoneName, unitId, environmentId, spaceLabel, travelerIds, mode } = payload || {};
  const { base44, queryClient, observeMode, nextSceneParticipants, setMessages, navigate, completeScene } = deps;
  if (!destination?.id) return false;
  // A chosen workspace or on-site residence is a space of this same property: the
  // property stays the destination, and the space is what the scene opens in.
  const placeName = spaceLabel || destination.name;
  // The people selected for this scene are the people who travel; nobody is added because
  // they happened to be here.
  const chosenIds = [...new Set(travelerIds || [])];
  const travelers = nextSceneParticipants.filter((p) => chosenIds.includes(p.id));
  // A JOURNEY THAT SET OUT WITH CONFIRMED PASSENGERS CANNOT COMPLETE WITHOUT THEM. The
  // arrival carries who the journey was initiated with; when any of them can no longer be
  // resolved, the journey has NOT arrived. The scene never opens at a destination they did
  // not reach, nobody is substituted in their place, and the journey is left exactly as it
  // is so the same legitimate completion can still be made.
  //
  // This applies only to a payload that names the journey's own passengers. An ordinary
  // transition — the account holder alone, an observation of a place, a scene that moves
  // nobody — carries none, and behaves exactly as it always has.
  const expectedIds = [...new Set(payload?.expectedTravelerIds || [])];
  const unresolved = expectedIds.filter((id) => !travelers.some((t) => t.id === id));
  if (unresolved.length > 0) {
    // Presence is re-read, so the journey can be completed once the passengers resolve again.
    invalidateSceneCharacters(queryClient);
    setMessages((prev) => [...prev, {
      id: `next_scene_unresolved_${Date.now()}`, sender: "narrative",
      content: `${placeName} cannot be reached: the passengers who set out could not be confirmed. Nobody has arrived, and the journey stays as it is.`,
      timestamp: new Date().toISOString(),
    }]);
    return false;
  }
  // A journey the account holder is following is not a scene they are standing in: the
  // PASSENGERS travel and the account holder only watches them. "Watch the destination" —
  // the mode that moves nobody — is the one case that keeps everyone where they are.
  const followingJourney = !!payload?.transportRide?.transport?.id;
  const moving = mode === "watch" && !followingJourney ? [] : travelers;
  // The place they are leaving, read from the people who are actually in it before they
  // move. The next scene is told it, so nobody behaves as though they were still there.
  const leftFrom = [...new Set(moving.map((p) => String(p?.resolved_current_location_name || "").trim()).filter(Boolean))][0] || null;
  // Each chosen person moves through the same teleportation call the app already
  // uses to place a character at a location. Whoever it refuses stays exactly where
  // they are — and is never shown in the new scene as if they had traveled.
  const results = await Promise.all(moving.map(async (p) => {
    try {
      // The space actually entered travels with the move, so a person who lives inside
      // this World is recorded as being in that space, not sent back to their residence.
      const spaceId = unitId || (zoneName ? `zone:${zoneName}` : null);
      const res = await base44.functions.invoke('updateCharacterLocation', { characterId: p.id, locationId: destination.id, locationName: destination.name, presenceStatus: 'visiting', locationType: 'visit', sourceReason: 'next_scene', spaceId });
      const data = res?.data || res;
      return { ...p, moved: data?.success !== false };
    } catch {
      return { ...p, moved: false };
    }
  }));
  const arrived = results.filter((r) => r.moved);
  const refused = results.filter((r) => !r.moved);
  // A journey whose passengers could not actually be delivered has NOT arrived: the scene
  // never opens at a destination nobody reached, and the journey is left as it is.
  if (moving.length > 0 && arrived.length === 0) {
    setMessages((prev) => [...prev, { id: `next_scene_err_${Date.now()}`, sender: "narrative", content: `Nobody could get to ${placeName}. The scene stays here.`, timestamp: new Date().toISOString() }]);
    return false;
  }
  invalidateSceneCharacters(queryClient);
  const refusedNote = refused.length > 0 ? ` ${refused.map((r) => r.name).join(", ")} ${refused.length === 1 ? "stays" : "stay"} behind.` : "";
  // Sending them ahead from a scene you are in leaves you here — nobody moves you. A
  // journey the account holder is following (a transportation sequence) is different: the
  // scene opens where the travellers actually are, and the account holder watches it.
  if (mode === "send" && !observeMode && !payload?.follow) {
    if (moving.length > 0) setMessages((prev) => [...prev, { id: `next_scene_${Date.now()}`, sender: "narrative", content: `${arrived.map((t) => t.name).join(", ")} head to ${placeName}.${refusedNote}`, timestamp: new Date().toISOString() }]);
    return true;
  }
  // The scene being left is recorded before the next one begins.
  completeScene(placeName);
  const params = new URLSearchParams({ locationId: destination.id });
  const ids = arrived.map((t) => t.id).join(",");
  if (ids) params.set("characterIds", ids);
  if (zoneName) params.set("zoneName", zoneName);
  if (unitId) params.set("unitId", unitId);
  // The residence environment is carried so its own access rules apply — a property's
  // business hours never close the living space inside it.
  if (environmentId) params.set("environmentId", environmentId);
  // A transportation sequence carries its own state: the method, the stage the travellers
  // are actually in, and the destination they set out for. The arrival scene reads it, so
  // the journey continues where it physically is instead of being restarted or skipped.
  const journey = payload?.transportRide;
  if (journey?.transport?.id) {
    params.set("transport", journey.transport.id);
    params.set("stage", String(journey.stageIndex || 0));
    if (journey.destination?.id) {
      params.set("destId", journey.destination.id);
      params.set("destName", journey.destination.name || "");
    }
    if (journey.hubName) params.set("hubName", journey.hubName);
    if (journey.originName) params.set("from", journey.originName);
    // THE JOURNEY KEEPS WHAT WAS ACTUALLY CHOSEN. The destination's internal space, its
    // room, its environment and the passengers who set out travel with the journey, so the
    // leg through the terminal cannot replace them with a generic view of the parent place.
    if (journey.travelerIds?.length) params.set("riders", journey.travelerIds.join(","));
    if (journey.unitId) params.set("destUnit", journey.unitId);
    if (journey.zoneName) params.set("destZone", journey.zoneName);
    if (journey.environmentId) params.set("destEnv", journey.environmentId);
    if (journey.spaceLabel) params.set("destSpace", journey.spaceLabel);
  }
  if (observeMode || mode === "watch" || (payload?.follow && mode === "send")) params.set("observe", "1");
  // A journey keeps the place it set out from; an ordinary scene records where it just left.
  if (leftFrom && !journey?.transport?.id) params.set("from", leftFrom);
  // Marks this as a scene of its own even when it happens to share the same place and
  // cast — a confirmed transition always starts the destination scene.
  params.set("started", String(Date.now()));
  navigate(`/scene?${params.toString()}`);
  return true;
}