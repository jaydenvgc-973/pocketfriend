import { useEffect, useMemo, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { applySceneActionNeeds, applySceneNarrativeNeeds, applySceneNeedEvent } from "@/lib/sceneNeedsEffects";
import { EATING_ACTION_IDS } from "@/lib/sceneActionConfig";

/**
 * useSceneNeeds — the Life Needs side of Scenes.
 *
 *  • A selected character's own avatar opens a LIVE read-only view of their needs: the open
 *    panel updates in place from the authoritative record instead of waiting for the scene
 *    to end.
 *  • A completed activity applies its established effect at once, to the people who actually
 *    performed or experienced it.
 *  • A narrative that records a completed act (a meal that was actually eaten, a shower that
 *    was actually taken) applies the same effect, once — never twice for the same event.
 *
 * Nothing here decides a need's value: the established rules do. This only makes sure the
 * effect is applied at the moment it happened, while the user is still in Scenes.
 */
export default function useSceneNeeds({
  queryClient,
  currentUser,
  characters = [],
  people = [],
  messages = [],
  locationName = null,
}) {
  const [needsCharacter, setNeedsCharacter] = useState(null);
  const mountedAtRef = useRef(Date.now());
  const seenRef = useRef(new Set());

  // The panel is a live view: the freshest record of the same person wins, so a need that
  // changed a second ago is already shown.
  const needsCharacterLive = useMemo(() => {
    if (!needsCharacter?.id) return null;
    const live = (characters || []).find((c) => c.id === needsCharacter.id);
    return live ? { ...needsCharacter, ...live } : needsCharacter;
  }, [needsCharacter, characters]);

  const openCharacterNeeds = async (c) => {
    if (!c?.id) return;
    // The authoritative record only — the scene's own copy may predate a change.
    const fresh = await base44.entities.Character.get(c.id).catch(() => null);
    if (fresh) setNeedsCharacter(fresh);
  };

  /** A completed activity: everyone who performed or experienced it is credited now. */
  const applyActionNeeds = (action, actors = []) =>
    applySceneActionNeeds({
      action,
      people: actors,
      locationName,
      queryClient,
      ownerEmail: currentUser?.email,
    });

  /**
   * A completed food purchase: the buyer has actually bought and eaten that meal, so the
   * established Hunger effect applies to them now — once, through the one canonical eating
   * writer. A non-food purchase moves nothing.
   */
  const applyPurchasedMeal = (purchase) => {
    const actionId = purchase?.actionId || null;
    if (!actionId || !EATING_ACTION_IDS.includes(actionId)) return Promise.resolve([]);
    const person = purchase?.recipient?.kind === "character" ? purchase.recipient : null;
    if (!person?.id) return Promise.resolve([]);
    return applySceneNeedEvent({
      person,
      action: { id: actionId, label: purchase.itemLabel || null },
      // The purchase itself is this meal's identity.
      mealEventId: purchase.eventId || null,
      locationName,
      queryClient,
      ownerEmail: currentUser?.email,
    });
  };

  // A narrative that establishes something as having happened moves the bars it describes.
  // Only what this visit says is read: the scene's existing transcript is history, not news.
  useEffect(() => {
    const list = Array.isArray(messages) ? messages : [];
    const fresh = list.filter((m) => m && m.id && !seenRef.current.has(m.id));
    if (fresh.length === 0) return;
    fresh.forEach((m) => seenRef.current.add(m.id));

    const narrations = fresh.filter((m) => {
      if (!(m.sender === "narrative" || m.is_narrative === true)) return false;
      if (!String(m.content || "").trim()) return false;
      const at = new Date(m.timestamp || 0).getTime();
      return Number.isFinite(at) && at >= mountedAtRef.current - 5000;
    });
    if (narrations.length === 0 || !(people || []).length) return;

    narrations.forEach((m) => applySceneNarrativeNeeds({
      text: m.content,
      people,
      locationName,
      queryClient,
      ownerEmail: currentUser?.email,
      // The message that recorded the event is the event's identity — never its wording.
      eventId: m.id,
    }));
  }, [messages]);

  const closeCharacterNeeds = () => setNeedsCharacter(null);

  return { needsCharacter: needsCharacterLive, openCharacterNeeds, closeCharacterNeeds, applyActionNeeds, applyPurchasedMeal };
}