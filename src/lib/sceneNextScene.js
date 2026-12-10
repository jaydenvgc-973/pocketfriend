/**
 * sceneNextScene.js — what a confirmed Next Scene (or a confirmed ride) actually does.
 *
 * It moves only the chosen people, through the app's existing presence call, records the
 * scene being left, and opens the destination scene. A ride is the same transition taken
 * inside a vehicle, so the destination scene is told which car it opened in and whose.
 */
export async function runNextSceneTransition(payload, deps) {
  const { destination, zoneName, unitId, environmentId, spaceLabel, travelerIds, mode, stayWithMeIds } = payload || {};
  const { base44, queryClient, currentUser, observeMode, nextSceneParticipants, setMessages, navigate, completeScene } = deps;
  if (!destination?.id) return;
  // A chosen workspace or on-site residence is a space of this same property: the
  // property stays the destination, and the space is what the scene opens in.
  const placeName = spaceLabel || destination.name;
  // STAY WITH ME — the people the user asked to come along travel even if the traveler
  // list no longer carries them, and they stay selected at the destination. It is the
  // user's own instruction, per character; nobody is added because they were here.
  const chosenIds = [...new Set([...(travelerIds || []), ...(stayWithMeIds || [])])];
  const travelers = nextSceneParticipants.filter((p) => chosenIds.includes(p.id));
  const moving = mode === "watch" ? [] : travelers;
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
  if (moving.length > 0 && arrived.length === 0) {
    setMessages((prev) => [...prev, { id: `next_scene_err_${Date.now()}`, sender: "narrative", content: `Nobody could get to ${placeName}. The scene stays here.`, timestamp: new Date().toISOString() }]);
    return;
  }
  queryClient.invalidateQueries({ queryKey: ["characters", currentUser?.email] });
  const refusedNote = refused.length > 0 ? ` ${refused.map((r) => r.name).join(", ")} ${refused.length === 1 ? "stays" : "stay"} behind.` : "";
  // Sending them ahead from a scene you are in leaves you here — nobody moves you. A
  // journey the account holder is following (a transportation sequence) is different: the
  // scene opens where the travellers actually are, and the account holder watches it.
  if (mode === "send" && !observeMode && !payload?.follow) {
    if (moving.length > 0) setMessages((prev) => [...prev, { id: `next_scene_${Date.now()}`, sender: "narrative", content: `${arrived.map((t) => t.name).join(", ")} head to ${placeName}.${refusedNote}`, timestamp: new Date().toISOString() }]);
    return;
  }
  // The scene being left is recorded before the next one begins.
  completeScene(placeName);
  const params = new URLSearchParams({ locationId: destination.id });
  const ids = arrived.map((t) => t.id).join(",");
  if (ids) params.set("characterIds", ids);
  // A person who actually arrived under Stay With Me keeps that instruction in the new
  // scene, so continued movement together survives the transition.
  const arrivedStayIds = (stayWithMeIds || []).filter((id) => arrived.some((t) => t.id === id));
  if (arrivedStayIds.length > 0) params.set("stayWithMe", arrivedStayIds.join(","));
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
  }
  if (observeMode || mode === "watch" || (payload?.follow && mode === "send")) params.set("observe", "1");
  // A journey keeps the place it set out from; an ordinary scene records where it just left.
  if (leftFrom && !journey?.transport?.id) params.set("from", leftFrom);
  // Marks this as a scene of its own even when it happens to share the same place and
  // cast — a confirmed transition always starts the destination scene.
  params.set("started", String(Date.now()));
  navigate(`/scene?${params.toString()}`);
}