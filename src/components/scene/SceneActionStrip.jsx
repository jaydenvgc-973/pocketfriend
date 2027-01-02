import React, { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { ArrestControl, NextSceneControl, ArriveAtDestinationControl, SendMoneyControl, ReceiveMoneyControl, OpenPhoneControl, RideControl, RadioControl } from "@/components/scene/SceneStripTransitionControls";
import { isInCarActivity } from "@/lib/sceneRide";
import usePurchasedMeal from "@/hooks/usePurchasedMeal";
import { REAL_ESTATE_ACTIVITY_IDS } from "@/lib/actionGenerator";
import { isInterviewParticipation } from "@/lib/interviewStoryEvent";
import SceneInterviewStoryEvent from "@/components/scene/SceneInterviewStoryEvent";
import {
  DIRECTED_SCENE_ACTIONS,
  stripActions,
  buildActivitySections,
  generalStripKey,
  GENERAL_STRIP_ORDER,
  LIFE_NEED_LABELS,
  needForAction,
} from "@/lib/sceneStripConfig";

// The canonical Character field behind each established need. The glow reads the same
// meters the Life Needs display reads — no second set of values.
const NEED_FIELDS = {
  hunger: "hunger_value",
  energy: "energy_value",
  social: "social_value",
  health: "health_value",
  mental: "mental_value",
  financial: "financial_need_value",
  hygiene: "hygiene_value",
  comfort: "comfort_value",
};

// Which selected characters have an active glow condition, per activity. Kept for the session
// (never stored) so leaving Scenes and coming back re-evaluates from real current values
// instead of falsely clearing a condition that is still active.
const glowActivation = new Map(); // activityKey → Map(characterId → active)

// Check In and Check Out are real accommodation events, not narrative beats: they open the
// hotel's own room list in this same scene, whether the user is taking part or watching.
const ACCOMMODATION_ACTIVITY_IDS = ["hotel_checkin", "hotel_checkout", "hotel_room"];

// The three activity folders, with their established colours. Each control is always in
// reach: opening one only reveals that folder's own activities in the same horizontal strip.
const CATEGORY_FOLDERS = [
  {
    key: "place",
    label: "This Location",
    emoji: "📍",
    openClass: "bg-[#2563EB] border-[#2563EB] text-white",
    closedClass: "bg-[#2563EB]/10 border-[#2563EB]/40 text-[#2563EB]",
  },
  {
    key: "needs",
    label: "Life Needs",
    emoji: "❤️",
    openClass: "bg-[#EAB308] border-[#EAB308] text-[#171717]",
    closedClass: "bg-[#EAB308]/10 border-[#EAB308]/40 text-[#EAB308]",
  },
  {
    key: "general",
    label: "General",
    emoji: "⚙️",
    openClass: "bg-[#16A34A] border-[#16A34A] text-white",
    closedClass: "bg-[#16A34A]/10 border-[#16A34A]/40 text-[#16A34A]",
  },
];

/**
 * SceneActionStrip — the scene's activity strip.
 *
 * ORGANIZATION (the only thing this file decides):
 *   1. This Location — the venue's own activities, whatever their Life Need effect.
 *   2. Life Needs    — the everyday activities grouped under the eight established needs.
 *   3. General       — the general interactions in their established order, with Arrest.
 * Open Phone is the strip's first card and Change Clothes follows it, both outside the
 * folders. Each group is a folder card inside that same horizontal strip: selecting it
 * reveals its activities inline, selecting it again hides them, and opening another
 * folder closes it. Next Scene is pinned at the right end of the strip, outside the folders. Nothing is
 * removed: every activity
 * appears exactly once, and no effect, price, availability rule or pipeline changes here —
 * the buttons call the same handlers Scene always passed them.
 */
export default function SceneActionStrip({
  actions,
  traitCrimeActions,
  courtCase,
  // The activities this proceeding has actually reached — guidance only, never a gate.
  courtRecommendedIds = [],
  // Pause Court Case — the user deliberately saves this proceeding for a later visit.
  onPauseCourtCase = null,
  getCourtActionAuthority,
  courtActors,
  activeZone,
  recipientTargets,
  observeMode,
  observeActors,
  activityActors,
  eligibleForAction,
  isGovernmentActionId,
  handleGovernmentAction,
  startCourtAction,
  CRIME_ACTIVITY_IDS,
  handleCrimeAction,
  setActorAction,
  setRecipientAction,
  handleZoneChange,
  setActiveZone,
  handleObserveAction,
  handleAction,
  directedAvailable,
  handleDirectedSelect,
  directedPickableTargets,
  governmentVenueType,
  setShowVenueSetup,
  // This store visit's stated purpose, and the control that reopens it. Only offered inside
  // a retail destination, in the same strip as everything else.
  onOpenShoppingPreferences = null,
  cityHallPlan,
  setShowChangeClothesModal,
  // Watch Party is the SAME existing media playback the top-of-Scenes button opens —
  // this is a second way in, never a second player.
  onOpenWatchParty = null,
  characterInviter,
  setShowInviteModal,
  // Someone new walks into this scene. They are a real character from the moment they
  // arrive, with a 24-hour lifespan until the user makes them permanent in Contacts.
  onSpawnNpc,
  location,
  arrestTargets,
  setArrestPicker,
  setShowNextScene,
  actionCooldown,
  onOpenMoney,
  onOpenPhone,
  onOpenRadio,
  onTakeARide,
  // The scene is currently inside a car. The strip keeps working, but only with what a
  // person can actually do in a car: no venue business, no kitchen, bathroom or bedroom,
  // and no second ride. The ride concludes through Arrive at Destination.
  inRide = false,
  onArriveAtDestination,
  rideDestinationName = null,
  // The four character commands. Each one asks WHO from the people who are here, then
  // runs the existing sleep / presence / workplace functionality for exactly those people.
  onCharacterCommand = null,
  // Joining a scene the user is only watching: the one control that puts their own
  // presence into it. Offered only while they are not part of the scene.
  onJoinScene = null,
  canJoinScene = false,
  // Stay Overnight — explicit permission for someone here to sleep at this exact
  // dwelling tonight. Uses the existing stay-lock fields only.
  onStayOvernight = null,
  // The characters currently selected for participation. Only they influence the glow.
  selectedCharacters = [],
  // Employment and education — the two established pipelines this strip connects to.
  // Each handler is offered only where the place actually supports it: applying at a
  // business, reviewing its applications as its owner, enrolling at an institution.
  onApplyForJob = null,
  onReviewJobApplications = null,
  onEnrollInSchool = null,
  // VGC Realty's own activities are functions, not moments: each one opens the existing
  // listing, tour or move-in interface. Handled here, before any narrative path, so
  // selecting it never produces a description of the thing instead of the thing.
  onRealtyAction = null,
}) {
  const baseList = stripActions(courtCase
    ? actions.filter((a) => !getCourtActionAuthority(a.id) || courtActors(courtCase, a.id).length > 0)
    : [...actions, ...traitCrimeActions]);
  // In the car, an activity that would send the scene into a room (a suggested zone) keeps
  // its own meaning but no longer moves anyone: the car is the whole environment.
  const list = inRide
    ? baseList.filter(isInCarActivity).map((a) => ({ ...a, suggested_zone_name: null }))
    : baseList;

  const { place, needs, general } = buildActivitySections(list);
  const generalByKey = new Map(general.map((a) => [generalStripKey(a), a]));

  const generalItems = GENERAL_STRIP_ORDER.flatMap((key) => {
    const directed = DIRECTED_SCENE_ACTIONS.find((d) => d.id === key);
    if (directed) return directedPickableTargets.length > 0 ? [{ directed }] : [];
    const action = generalByKey.get(key);
    return action ? [action] : [];
  });

  // One folder at a time. Opening a folder closes the previous one, so switching folders
  // never means scrolling past another folder's activities. `null` means untouched, which
  // shows the venue's own activities first.
  const stripRef = useRef(null);
  const [openFolder, setOpenFolder] = useState(null);
  // Participate in Interview opens the app's existing Story Event tool over this scene.
  const [interviewOpen, setInterviewOpen] = useState(false);
  // Which Participate in Interview activity opened the tool. It is recorded on the Story
  // Event, so an interview is recognised by its originating activity afterwards.
  const [interviewActivityId, setInterviewActivityId] = useState(null);
  // Prepared food that has been bought and is still waiting to be eaten.
  const purchasedMeal = usePurchasedMeal();
  const defaultFolder = place.length > 0 ? "place" : needs.length > 0 ? "needs" : "general";
  const activeFolder = openFolder === null ? defaultFolder : openFolder;
  const folderIsOpen = (key) => activeFolder === key;
  const toggleFolder = (key) => {
    setOpenFolder(folderIsOpen(key) ? "" : key);
    stripRef.current?.scrollTo({ left: 0, behavior: "smooth" });
  };

  // Go to Sleep and Wake Up sit together in Life Needs; Go Home and Go to Work sit together
  // in General. Same card as every activity in the strip, same selector — they are part of
  // the strip, not a separate toolbar.
  const CHARACTER_COMMANDS = {
    needs: [
      { type: "sleep", label: "Go to Sleep", emoji: "😴" },
      { type: "wake", label: "Wake Up", emoji: "☀️" },
    ],
    general: [
      { type: "home", label: "Go Home", emoji: "🏠" },
      { type: "work", label: "Go to Work", emoji: "💼" },
      // Ending a workday is the other half of going to work: it takes someone off the
      // clock without moving them and without starting a new shift.
      { type: "endwork", label: "End Workday", emoji: "🕔" },
    ],
  };

  const renderCommand = (cmd) => (
    <button
      key={`command_${cmd.type}`}
      onClick={() => onCharacterCommand?.(cmd.type)}
      disabled={actionCooldown}
      title={cmd.label}
      className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${actionCooldown ? "opacity-40 cursor-not-allowed" : "bg-secondary border-border hover:border-primary/30"}`}
    >
      <span className="text-base leading-none">{cmd.emoji}</span>
      <span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">{cmd.label}</span>
    </button>
  );

  const renderFolder = (folder) => {
    const open = folderIsOpen(folder.key);
    return (
      <button
        key={`folder_${folder.key}`}
        onClick={() => toggleFolder(folder.key)}
        aria-expanded={open}
        title={open ? `Hide ${folder.label} activities` : `Show ${folder.label} activities`}
        className={`flex flex-col items-center justify-center gap-0.5 p-1 md:gap-1 md:p-2 rounded-xl border transition-all text-center flex-shrink-0 snap-center ${open ? folder.openClass : folder.closedClass}`}
      >
        <span className="text-base leading-none">{folder.emoji}</span>
        <span className="flex items-center gap-0.5 text-[9px] font-bold leading-tight whitespace-nowrap">
          {folder.label}
          <ChevronDown className={`w-3 h-3 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
    );
  };

  // One folder followed immediately by its own activities, so a folder's cards sit to the
  // right of that folder and before the next one. Collapsed hides only its activities.
  const renderSection = (folder) => {
    const open = folderIsOpen(folder.key);
    const items = folder.key === "place"
      ? place
      : folder.key === "needs"
        ? needs.map(({ action, need }) => ({ ...action, need_tag: need }))
        : generalItems;
    return (
      <React.Fragment key={`section_${folder.key}`}>
        {renderFolder(folder)}
        {/* Send Money and Receive Money lead the General folder, ahead of Flirt With. They
            open the one established financial interaction with who pays and who is paid
            chosen first. Open Phone sits at the start of the strip, outside every folder. */}
        {open && folder.key === "general" && (
          <React.Fragment>
            <SendMoneyControl onClick={() => onOpenMoney?.("send")} disabled={actionCooldown} />
            <ReceiveMoneyControl onClick={() => onOpenMoney?.("receive")} disabled={actionCooldown} />
            {/* Invite Character sits third, before the friendship interactions. In a
                character-only scene the invitation comes from the character who is here.
                Nobody is invited into a moving car: the ride's seats were chosen already. */}
            {characterInviter && !inRide && (
              <button onClick={() => setShowInviteModal(true)} title={`${characterInviter.name} invites someone to ${location.name}`} className="flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center bg-secondary border-border hover:border-primary/30">
                <span className="text-base leading-none">🙋</span>
                <span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">Invite Character</span>
              </button>
            )}
            {/* Someone who isn't on anyone's list — they just walk in. Same scene, same
                presence rules, same communication: only their lifespan differs. */}
            {onSpawnNpc && !inRide && (
              <button onClick={onSpawnNpc} title={`Someone new walks into ${location.name}`} className="flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center bg-secondary border-border hover:border-primary/30">
                <span className="text-base leading-none">👤</span>
                <span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">Spawn NPC</span>
              </button>
            )}
          </React.Fragment>
        )}
        {/* Go Home and Go to Work sit with the general activities. A moving car is not a
            reason to send anyone home, so they are not offered mid-ride. */}
        {open && folder.key === "general" && !inRide && CHARACTER_COMMANDS.general.map(renderCommand)}
        {/* Go to Sleep and Wake Up lead the Life Needs activities. */}
        {open && folder.key === "needs" && CHARACTER_COMMANDS.needs.map(renderCommand)}
        {/* Stay Overnight sits with sleep: permission for tonight, never a housing change. */}
        {open && folder.key === "needs" && onStayOvernight && !inRide && (
          <button
            onClick={onStayOvernight}
            disabled={actionCooldown}
            title="Allow someone here to sleep at this dwelling tonight"
            className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${actionCooldown ? "opacity-40 cursor-not-allowed" : "bg-secondary border-border hover:border-primary/30"}`}
          >
            <span className="text-base leading-none">🛏️</span>
            <span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">Stay Overnight</span>
          </button>
        )}
        {open && items.map(renderItem)}
        {/* Arrest is the last general activity, after Call the Cops. A car is not a venue:
            custody is not something this scene can carry out. */}
        {open && folder.key === "general" && !inRide && (
          <ArrestControl
            onArrest={() => setArrestPicker({ id: "arrest", label: "Arrest", emoji: "🚔" })}
            arrestDisabled={arrestTargets.length === 0 || actionCooldown}
          />
        )}
        {open && folder.key !== "general" && items.length === 0 && (CHARACTER_COMMANDS[folder.key] || []).length === 0 && (
          <span className="flex items-center justify-center px-2 text-[9px] text-muted-foreground/60 whitespace-nowrap flex-shrink-0">
            No {folder.label} activities here
          </span>
        )}
      </React.Fragment>
    );
  };

  // Needs-based recommendation ONLY. A selected character whose own meter reaches 50 or
  // below has an active condition; it holds while the meter stays between 50 and 80 and
  // clears at 80 or above. It never selects, enables, disables or triggers anything, and it
  // never influences what a character may do on their own.
  const activityGlows = (action) => {
    const field = NEED_FIELDS[needForAction(action)];
    if (!field) return false;
    const key = action.scene_instance_id || action.id;
    const state = glowActivation.get(key) || new Map();
    for (const person of selectedCharacters) {
      const value = person?.[field];
      if (typeof value !== "number") continue;
      if (value <= 50) state.set(person.id, true);
      else if (value >= 80) state.set(person.id, false);
    }
    glowActivation.set(key, state);
    return selectedCharacters.some((p) => p?.id && state.get(p.id) === true);
  };

  const renderItem = (action) => {
    // Flirt With / Kiss / Argue With / Fight With / Moonwink — a moment between two chosen
    // people. Same selector Scene has always used for them.
    if (action.directed) {
      const directed = action.directed;
      const canPair = directedAvailable(directed);
      // Nothing is selectable without an eligible pair — an adults-only activity included.
      // An underage participant, a prohibited family pairing or someone asleep leaves the
      // activity grayed out BEFORE it can be chosen, exactly as Kiss and Flirt With behave,
      // so the user is never allowed to pick it and then be rejected.
      const blocked = actionCooldown || !canPair;
      return (
        <button key={directed.id} onClick={() => handleDirectedSelect(directed)} disabled={blocked} title={canPair ? `${directed.label} — choose who` : directed.adults_only ? "Not available for the people here" : "No one else is here to choose"} className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${blocked ? "opacity-40 cursor-not-allowed" : "bg-secondary border-border hover:border-primary/30"}`}>
          <span className="text-base leading-none">{directed.emoji}</span>
          <span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">{directed.label}</span>
        </button>
      );
    }

    const needsZone = action.suggested_zone_name && activeZone !== action.suggested_zone_name;
    // An activity that acts on a chosen character needs someone here to involve.
    const needsCharacter = action.requires_selected_character === true && recipientTargets.length === 0;
    // An adults-only activity needs an adult here to take part.
    const needsAdult = action.adults_only === true && observeMode && eligibleForAction(observeActors, action).length === 0;
    // A real-estate activity is a function of the office itself, so staffing never disables
    // it, and it opens its own interface rather than playing out as a moment.
    const isRealty = !!onRealtyAction && REAL_ESTATE_ACTIVITY_IDS.includes(action.id);
    const isDisabled = !isRealty && (action.disabled || actionCooldown || needsCharacter || needsAdult);
    // A glow is only ever added to an activity that is already available here. In an active
    // court case the next steps of the proceeding glow too, so the user can see where the
    // case has got to — every other courtroom activity stays available exactly as before.
    const glow = !isDisabled && (activityGlows(action)
      || (!!courtCase && courtRecommendedIds.includes(action.id)));
    return (
      <button key={action.scene_instance_id || action.id} onClick={() => { if (isDisabled) return; if (isInterviewParticipation(action)) { setInterviewActivityId(action.id); setInterviewOpen(true); return; } if (isRealty) { onRealtyAction(action.id); return; } if (ACCOMMODATION_ACTIVITY_IDS.includes(action.id)) { handleAction(action); return; } if (isGovernmentActionId(action.id)) { handleGovernmentAction(action); return; } if (courtCase && getCourtActionAuthority(action.id)) { startCourtAction(action); return; } if (CRIME_ACTIVITY_IDS.includes(action.id)) { const pool = observeMode ? observeActors : activityActors; if (pool.length > 1) { setActorAction({ action, mode: "activity" }); return; } handleCrimeAction(action, pool.length === 1 ? [pool[0]] : null); return; } if (action.requires_selected_character) { setRecipientAction(action); return; } if (action.requires_actor && !observeMode) { const eligibleActors = eligibleForAction(activityActors, action); if (eligibleActors.length > 1) { if (needsZone) handleZoneChange(action.suggested_zone_name, false); setActorAction({ action, mode: "activity" }); return; } if (needsZone) { handleZoneChange(action.suggested_zone_name, false); setTimeout(() => handleAction(action, eligibleActors.length === 1 ? eligibleActors : null), 400); } else handleAction(action, eligibleActors.length === 1 ? eligibleActors : null); return; } if (observeMode) { if (needsZone) { setActiveZone(action.suggested_zone_name); setTimeout(() => handleObserveAction(action), 400); return; } handleObserveAction(action); return; } if (needsZone) { handleZoneChange(action.suggested_zone_name, false); setTimeout(() => handleAction(action), 400); } else handleAction(action); }} disabled={isDisabled} title={action.disabledReason || (needsAdult ? "Only for adults — no adult is here" : needsCharacter ? "No one here to involve" : action.requires_selected_character ? `${action.label} — choose who` : needsZone ? `Go to ${action.suggested_zone_name}` : undefined)} className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${isDisabled ? "opacity-40 cursor-not-allowed" : action.type === "negative" ? "bg-destructive/10 border-destructive/30 hover:bg-destructive/20" : action.cost > 0 ? "bg-green-500/10 border-green-500/30 hover:bg-green-500/20" : needsZone ? "bg-primary/5 border-primary/20 hover:border-primary/40" : "bg-secondary border-border hover:border-primary/30"}${glow ? " ring-2 ring-primary/60 shadow-[0_0_10px_hsl(var(--primary)/0.5)]" : ""}`}>
        <span className="text-base leading-none">{action.emoji}</span>
        <span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">{action.label}</span>
        {action.need_tag && <span className="text-[8px] text-muted-foreground/70 leading-none">{LIFE_NEED_LABELS[action.need_tag]}</span>}
        {action.cost > 0 && <span className="text-[9px] text-green-500">${action.cost}</span>}{action.no_staff_warning && <span className="text-[8px] text-amber-500 leading-tight">no staff</span>}
      </button>
    );
  };

  // CONTEXTUAL EAT — prepared food bought through the Buy modal is actually available to
  // consume, so Eat becomes available on this strip even when the location does not offer it.
  // It uses the ordinary activity and narrative pathway, costs nothing, and disappears the
  // moment that food has been eaten. An Eat the location already offers is left untouched.
  const eatAlreadyOffered = [...place, ...needs.map(({ action }) => action), ...generalItems]
    .some((a) => a?.id === "eat");
  const showContextualEat = !!purchasedMeal && !eatAlreadyOffered;

  const startContextualEat = () => {
    if (!purchasedMeal || actionCooldown) return;
    const eatAction = {
      id: "eat",
      label: "Eat",
      emoji: "🍽️",
      cost: 0,
      requires_actor: true,
      // The purchase itself identifies the meal, so eating it is never a second charge and
      // never a second Hunger benefit.
      meal_event_id: purchasedMeal.meal_event_id,
    };
    if (observeMode) { handleObserveAction(eatAction); return; }
    const eligibleActors = eligibleForAction(activityActors, eatAction);
    if (eligibleActors.length > 1) { setActorAction({ action: eatAction, mode: "activity" }); return; }
    handleAction(eatAction, eligibleActors.length === 1 ? eligibleActors : null);
  };

  return (
    <div className="px-2 sm:px-3 py-1.5 sm:py-2 border-t border-border bg-card/50 flex-shrink-0 overflow-hidden">
      {/* ONE horizontal strip: the folder cards sit inside it beside the activity cards they
          open, and Next Scene stays pinned at its right end. */}
      <div className="flex items-stretch gap-1 sm:gap-1.5">
        {/* A fixed strip height: opening or closing a folder only adds or removes cards in
            this one row, it never resizes the strip or the cards already in it. */}
        <div ref={stripRef} className="flex items-stretch gap-1 sm:gap-1.5 overflow-x-auto snap-x snap-mandatory scrollbar-hide flex-1 min-w-0 min-h-[56px] md:min-h-[78px]">
          {/* Join leads the strip while the user is watching without presence: pressing it
              puts them into the scene they are looking at. */}
          {canJoinScene && (
            <button
              onClick={() => onJoinScene?.()}
              disabled={actionCooldown}
              title="Join this scene"
              className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${actionCooldown ? "opacity-40 cursor-not-allowed" : "bg-primary/15 border-primary/50 hover:bg-primary/25"}`}
            >
              <span className="text-base leading-none">🚶</span>
              <span className="w-full text-[9px] text-primary font-semibold leading-tight whitespace-normal break-words text-center">Join</span>
            </button>
          )}
          {/* Open Phone is the strip's first option: outside every folder, always reachable,
              and opening the phone changes nothing about the scene. */}
          <OpenPhoneControl onClick={() => onOpenPhone?.()} />
          {/* DiGi Radio plays above the scene: opening it, or minimizing it again, never
              interrupts the conversation. */}
          <RadioControl onClick={() => onOpenRadio?.()} />
          {/* Changing clothes and taking a second ride are not things done in a moving car. */}
          {!inRide && (
            <button onClick={() => setShowChangeClothesModal(true)} disabled={actionCooldown} className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${actionCooldown ? "opacity-40 cursor-not-allowed" : "bg-secondary border-border hover:border-primary/30"}`} title={observeMode ? "Change their clothes" : "Change your outfit"}><span className="text-base leading-none">👕</span><span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">Change Clothes</span></button>
          )}
          {/* The meal that was actually bought is available to eat. Eat appears here even when
              this location does not ordinarily offer it, and vanishes once it has been eaten. */}
          {showContextualEat && (
            <button
              onClick={startContextualEat}
              disabled={actionCooldown}
              title={`Eat ${purchasedMeal.label} — already paid for`}
              className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${actionCooldown ? "opacity-40 cursor-not-allowed" : "bg-primary/10 border-primary/40 hover:border-primary/60"}`}
            >
              <span className="text-base leading-none">🍽️</span>
              <span className="w-full text-[9px] text-primary font-medium leading-tight whitespace-normal break-words text-center">Eat</span>
            </button>
          )}
          {/* Applying for work at this business, reviewing its applications as its owner,
              and enrolling at this institution. Each opens its own pop-up and hands the
              information to the existing employment or education pathway. */}
          {!inRide && onApplyForJob && (
            <button onClick={onApplyForJob} disabled={actionCooldown} title="Apply for a Job" className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${actionCooldown ? "opacity-40 cursor-not-allowed" : "bg-secondary border-border hover:border-primary/30"}`}>
              <span className="text-base leading-none">💼</span>
              <span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">Apply for a Job</span>
            </button>
          )}
          {!inRide && onReviewJobApplications && (
            <button onClick={onReviewJobApplications} disabled={actionCooldown} title="Job Applications" className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${actionCooldown ? "opacity-40 cursor-not-allowed" : "bg-primary/10 border-primary/40 hover:border-primary/60"}`}>
              <span className="text-base leading-none">📋</span>
              <span className="w-full text-[9px] text-primary font-medium leading-tight whitespace-normal break-words text-center">Job Applications</span>
            </button>
          )}
          {!inRide && onEnrollInSchool && (
            <button onClick={onEnrollInSchool} disabled={actionCooldown} title="Enroll in School" className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${actionCooldown ? "opacity-40 cursor-not-allowed" : "bg-secondary border-border hover:border-primary/30"}`}>
              <span className="text-base leading-none">🎓</span>
              <span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">Enroll in School</span>
            </button>
          )}
          {/* Watch Party — the same established playback the top of Scenes opens, offered
              here as its own option beside Watch TV. It plays actual media; Watch TV does
              not, so the two are never the same button. */}
          <button
            onClick={() => onOpenWatchParty?.()}
            disabled={actionCooldown || !onOpenWatchParty}
            title="Watch Party — watch something together"
            className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${(actionCooldown || !onOpenWatchParty) ? "opacity-40 cursor-not-allowed" : "bg-secondary border-border hover:border-primary/30"}`}
          >
            <span className="text-base leading-none">🍿</span>
            <span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">Watch Party</span>
          </button>
          {/* Take a Ride is the third strip option, outside every folder: it moves the scene
              into the chosen owner's vehicle, so it is never one of the room's activities. */}
          {!inRide && <RideControl onClick={() => onTakeARide?.()} disabled={actionCooldown} />}
          {/* The setup is always reachable: cancelling it only leaves the venue unpopulated, and
              once a case is under way it reopens that same case so its roles can be filled or
              changed. Beginning the proceeding stays with Begin Court Case inside the setup. */}
          {governmentVenueType && !cityHallPlan && !inRide && (
            <button onClick={() => setShowVenueSetup(true)} className="flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center bg-primary/10 border-primary/40 hover:border-primary/60" title={governmentVenueType === "courthouse" ? (courtCase ? "Review this case and change who holds each role" : "Set up the court case and who is in the room") : "Set up what you are here for and who is with you"}>
              <span className="text-base leading-none">{governmentVenueType === "courthouse" ? "⚖️" : "🏛️"}</span>
              <span className="w-full text-[9px] text-primary font-medium leading-tight whitespace-normal break-words text-center">{governmentVenueType === "courthouse" ? (courtCase ? "Court Case" : "Begin Court Case") : "Begin City Hall Visit"}</span>
            </button>
          )}
          {/* Pause Court Case — the case is saved only when the user chooses this. */}
          {courtCase && onPauseCourtCase && !inRide && (
            <button onClick={() => onPauseCourtCase()} disabled={actionCooldown} title="Pause this case — it is saved and can be continued on a later visit" className={`flex flex-col items-center justify-center gap-0.5 p-1 w-[54px] min-w-[54px] md:gap-1 md:p-1.5 md:w-[78px] md:min-w-[78px] rounded-xl border transition-all text-center flex-shrink-0 snap-center ${actionCooldown ? "opacity-40 cursor-not-allowed" : "bg-secondary border-border hover:border-primary/30"}`}>
              <span className="text-base leading-none">⏸️</span>
              <span className="w-full text-[9px] text-foreground font-medium leading-tight whitespace-normal break-words text-center">Pause Court Case</span>
            </button>
          )}

          {/* Each folder expands its own activities immediately to its right, before the next
              folder: This Location → its activities → Life Needs → its activities → General →
              its activities. Next Scene is the scene control pinned outside every folder. */}
          {CATEGORY_FOLDERS.filter((f) => !inRide || f.key !== "place").map(renderSection)}
        </div>
        {/* A ride ends in exactly one way: arriving at the destination already chosen for it.
            Outside the car this is the established Next Scene control. */}
        {inRide
          ? <ArriveAtDestinationControl destinationName={rideDestinationName} onArrive={onArriveAtDestination} />
          : <NextSceneControl onNextScene={() => setShowNextScene(true)} />}
      </div>
      {/* Participate in Interview — the same Story Event creation tool Moments uses, opened
          here over the scene. The scene itself is untouched: nobody moves and nothing else
          about the strip changes. */}
      <SceneInterviewStoryEvent
        open={interviewOpen}
        onClose={() => setInterviewOpen(false)}
        people={selectedCharacters}
        location={location}
        activityId={interviewActivityId}
      />
    </div>
  );
}