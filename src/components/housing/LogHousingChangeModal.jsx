import { useState, useEffect, useMemo } from "react";
import useSharedResidencyOccupancies from "@/hooks/useSharedResidencyOccupancies";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { X, Home, Check, ChevronRight, ChevronLeft, MapPin, Users, Clock, Moon, AlertTriangle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";
import StoryEventSuggestionFlow from "@/components/chat/StoryEventSuggestionFlow";
import HousingMovePicker from "@/components/housing/HousingMovePicker";
import { useNavigate } from "react-router-dom";

const REASON_OPTIONS = [
  { value: "voluntary_move", label: "Voluntary move" },
  { value: "eviction", label: "Eviction" },
  { value: "could_not_afford", label: "Could not afford rent" },
  { value: "safety_concern", label: "Safety concern" },
  { value: "family_conflict", label: "Family conflict" },
  { value: "relationship_change", label: "Relationship change" },
  { value: "job_change", label: "Job change" },
  { value: "shelter_placement", label: "Shelter placement" },
  { value: "hotel_placement", label: "Hotel placement" },
  { value: "released_from_incarceration", label: "Released from incarceration/detention" },
  { value: "lost_housing", label: "Lost housing" },
  { value: "temporary_displacement", label: "Temporary displacement" },
  { value: "entered_homelessness", label: "Entered homelessness" },
  { value: "household_move", label: "Household move" },
  { value: "moving_in_with_someone", label: "Moving in with someone" },
  { value: "moving_out_from_someone", label: "Moving out from someone" },
  { value: "breakup_separation", label: "Breakup/separation" },
  { value: "unknown_reason", label: "Unknown reason" },
  { value: "other", label: "Other" },
];

const RELATIONSHIP_IMPACT_REASONS = new Set([
  "relationship_change", "family_conflict", "safety_concern",
  "moving_in_with_someone", "moving_out_from_someone", "breakup_separation",
]);

const TIMING_OPTIONS = [
  { value: "immediate", label: "Move immediately", desc: "Live presence changes now" },
  { value: "next_travel_cycle", label: "Move during next travel cycle", desc: "Queued for next autonomous movement" },
  { value: "on_wake", label: "Move when they wake up", desc: "Execute on next wake event" },
  { value: "housing_only", label: "Update housing only", desc: "Do not change live presence yet" },
];

// The existing Scenes participation choices, offered when the move itself opens a scene.
// The move happens either way — this only decides where the user is while it does.
const PARTICIPATION_OPTIONS = [
  { value: "travel", label: "Travel with them", desc: "You go along and take part in the scene there." },
  { value: "watch", label: "Watch", desc: "They move. You observe without being there." },
  { value: "send", label: "Send without me", desc: "They move alone. You stay exactly where you are." },
];

const SLEEP_OPTIONS = [
  { value: "wake_and_relocate", label: "Wake and relocate immediately" },
  { value: "relocate_on_wake", label: "Keep sleeping, relocate when they wake up" },
  { value: "housing_only", label: "Update housing only, preserve sleep location" },
];

const CATEGORY_EMOJIS = {
  home: "🏠", hotel: "🏨", shelter: "🏥", workplace: "🏢",
  gym: "💪", social: "🎉", outdoor: "🌳", food_drink: "🍽️",
  medical: "🏥", education: "📚", grocery: "🛒", religion: "⛪",
  government: "🏛️", public: "🌍", business: "💼", school: "🎓",
  community: "🤝", generic: "📍",
};

// Special sentinel values
const SPECIAL_LOCS = [
  { value: "__none__",     name: "No Location / None",          category: "generic",  emoji: "🚫", desc: "Clear home fields, set no_fixed_residence", isSpecial: true },
  { value: "__homeless__", name: "Homeless / No fixed residence", category: "public", emoji: "🏕️", desc: "is_homeless = true, no home assigned",        isSpecial: true },
  { value: "__unknown__",  name: "Unknown",                      category: "generic",  emoji: "❓", desc: "Housing unknown / rabbit hole",              isSpecial: true },
];

function deriveHousingStatus(loc) {
  if (!loc) return "unknown";
  if (loc.value === "__none__")     return "no_fixed_residence";
  if (loc.value === "__homeless__") return "homeless";
  if (loc.value === "__unknown__")  return "unknown";
  const cat = loc.category;
  if (cat === "shelter") return "sheltered";
  if (cat === "hotel")   return "hotel_placement";
  if (cat === "home")    return "stable_home";
  return "housed";
}

function deriveHousingContext(loc) {
  if (!loc) return null;
  if (loc.value === "__none__")     return "no_fixed_residence";
  if (loc.value === "__homeless__") return "homeless_unsheltered";
  if (loc.value === "__unknown__")  return "unknown_housing";
  const cat = loc.category;
  if (cat === "shelter") return "temporary_shelter";
  if (cat === "hotel")   return "temporary_shelter";
  return "stable_home";
}

export default function LogHousingChangeModal({ character, currentUser, onClose, onSaved, queryClient }) {
  const [step, setStep] = useState(1);
  const [locations, setLocations] = useState([]);
  const [loadingLocations, setLoadingLocations] = useState(true);
  const [allCharacters, setAllCharacters] = useState([]);
  const [loadingCharacters, setLoadingCharacters] = useState(true);

  // Who actually lives where — the same sources Places already displays: the property's
  // stored resident names, the account's characters, and the server-resolved occupancy of
  // designated shared residences (which carries residents from other accounts).
  const [userWorldName, setUserWorldName] = useState(null);
  const sharedOccupancies = useSharedResidencyOccupancies(locations);
  const residentNames = useMemo(() => {
    const map = new Map();
    for (const c of allCharacters) if (c?.id && c?.name) map.set(c.id, c.name);
    if (character?.id && character?.name) map.set(character.id, character.name);
    for (const loc of locations) {
      (loc.residents || []).forEach((r) => { if (r?.character_id && r?.character_name) map.set(r.character_id, r.character_name); });
    }
    Object.values(sharedOccupancies || {}).forEach((occ) => {
      (occ?.residents || []).forEach((r) => { if (r?.id && r?.name) map.set(r.id, r.name); });
    });
    return map;
  }, [allCharacters, character?.id, character?.name, locations, sharedOccupancies]);

  // A user is shown by their established World name, never as "User", "You" or an email.
  const residentName = (id) =>
    residentNames.get(id) ||
    (id === currentUser?.id ? (userWorldName || currentUser.world_name || null) : null);
  const [locationSearch, setLocationSearch] = useState("");

  const navigate = useNavigate();
  const [selectedLocation, setSelectedLocation] = useState(null);
  // Housing circumstances are chosen on their own, never derived from the location.
  const [housingClassification, setHousingClassification] = useState(
    character?.is_homeless || character?.housing_context === "homeless_unsheltered"
      ? "unhoused"
      : character?.housing_context === "temporary_shelter"
        ? "unstable"
        : "stable"
  );
  const [reasonForMove, setReasonForMove] = useState("");
  const [otherReason, setOtherReason] = useState("");
  const [breakupCharacterId, setBreakupCharacterId] = useState(null);
  const [movingCharacterIds, setMovingCharacterIds] = useState([]);
  const [presenceTiming, setPresenceTiming] = useState("housing_only");
  const [sleepHandling, setSleepHandling] = useState("relocate_on_wake");
  const [moveParticipation, setMoveParticipation] = useState("travel");
  const [applyRelationshipImpact, setApplyRelationshipImpact] = useState(false);
  const [notes, setNotes] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [storySuggestion, setStorySuggestion] = useState(null);

  const ownerEmail = currentUser?.email || character?.owner_email;

  useEffect(() => {
    const load = async () => {
      try {
        const [locRes, charRes, settingsRes] = await Promise.all([
          base44.functions.invoke("fetchAllLocationsForUser", {}),
          base44.entities.Character.filter({ owner_email: ownerEmail, status: "active" }),
          base44.entities.UserSettings.filter({ owner_email: ownerEmail }).catch(() => []),
        ]);
        setLocations(locRes?.data?.locations || []);
        setAllCharacters((charRes || []).filter(c => c.id !== character.id));
        // The account holder's established World name — never their account name.
        setUserWorldName(settingsRes?.[0]?.fictional_world_name || null);
      } catch {
        setLocations([]);
        setAllCharacters([]);
      } finally {
        setLoadingLocations(false);
        setLoadingCharacters(false);
      }
    };
    load();
  }, [ownerEmail, character.id]);

  const isCharacterAsleep = (c) => {
    const s = c?.resolved_presence_status;
    return s === "sleeping" || s === "napping";
  };

  const anySelectedAsleep = [character, ...allCharacters.filter(c => movingCharacterIds.includes(c.id))]
    .some(isCharacterAsleep);

  const showSleepOptions = anySelectedAsleep && presenceTiming === "immediate";
  // A move that happens now opens the new living space as a scene, so the user is asked
  // whether they go with them, watch, or send them alone.
  const opensSceneHere = presenceTiming === "immediate" && !!selectedLocation?.locationId;
  const showRelationshipOption = RELATIONSHIP_IMPACT_REASONS.has(reasonForMove);

  // Sort: residential first, then rest; filter by search
  const searchLower = locationSearch.toLowerCase();
  const residentialCats = new Set(["home", "hotel", "shelter"]);
  const filteredLocations = locations
    .filter(loc => !searchLower || loc.name.toLowerCase().includes(searchLower) || (loc.category || "").includes(searchLower))
    .sort((a, b) => {
      const ar = residentialCats.has(a.category) ? 0 : 1;
      const br = residentialCats.has(b.category) ? 0 : 1;
      return ar - br;
    });

  const toggleMovingChar = (id) =>
    setMovingCharacterIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const canAdvance = () => {
    if (step === 1) return !!selectedLocation && !!housingClassification;
    if (step === 2) return !!reasonForMove && (reasonForMove !== "other" || otherReason.trim().length > 0);
    return true;
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveError(null);

    const isNone     = selectedLocation?.value === "__none__";
    const isNoFixed  = selectedLocation?.value === "__homeless__";
    const isUnknown  = selectedLocation?.value === "__unknown__";
    // The exact dwelling is what gets assigned — never the parent property in its place.
    const realLocId  = (isNone || isNoFixed || isUnknown) ? null : (selectedLocation?.locationId || null);
    const realLocName = isNone ? null : isNoFixed ? "No fixed residence" : isUnknown ? null : selectedLocation?.name;
    // Unhoused with no place assigned is the only case that clears the home fields.
    const isHomeless = housingClassification === "unhoused" && !realLocId;

    const payload = {
      primaryCharacterId: character.id,
      movingCharacterIds: [character.id, ...movingCharacterIds],
      moveToLocationId: realLocId,
      moveToLocationName: realLocName,
      moveToLocationType: (isNone || isNoFixed || isUnknown) ? null : selectedLocation?.category || null,
      moveToUnitId: selectedLocation?.unitId || null,
      moveToUnitName: selectedLocation?.unitName || null,
      housingClassification,
      housingStatus: housingClassification === "unhoused" ? "homeless" : housingClassification === "unstable" ? "temporary" : "stable_home",
      housingContext: housingClassification === "unhoused" ? "homeless_unsheltered" : housingClassification === "unstable" ? "temporary_shelter" : "stable_home",
      isHomeless,
      isUnknown,
      isNoLocation: isNone,
      reasonForMove,
      otherReasonNote: reasonForMove === "other" ? otherReason.trim() : null,
      breakupCharacterId: reasonForMove === "breakup_separation" ? (breakupCharacterId || null) : null,
      breakupCharacterName: reasonForMove === "breakup_separation" && breakupCharacterId
        ? (allCharacters.find(c => c.id === breakupCharacterId)?.name || null)
        : null,
      presenceTransitionTiming: presenceTiming,
      sleepStateHandling: showSleepOptions ? sleepHandling : null,
      updateLivePresenceNow: presenceTiming === "immediate",
      applyRelationshipImpact: showRelationshipOption ? applyRelationshipImpact : false,
      previousHomeLocationId: character.current_home_location_id || null,
      previousHomeLocationName: character.resolved_current_location_name || null,
      previousHousingStatus: character.housing_context || null,
      ownerEmail,
      notes: notes.trim() || null,
    };

    try {
      await base44.functions.invoke("logHousingChange", payload);
      if (queryClient) {
        queryClient.invalidateQueries({ queryKey: ["character", character.id] });
        queryClient.invalidateQueries({ queryKey: ["characters"] });
        queryClient.invalidateQueries({ queryKey: ["characters", ownerEmail] });
        for (const cid of movingCharacterIds) {
          queryClient.invalidateQueries({ queryKey: ["character", cid] });
        }
        queryClient.invalidateQueries({ queryKey: ["locations"] });
        queryClient.invalidateQueries({ queryKey: ["allLocationsForUser"] });
        queryClient.invalidateQueries({ queryKey: ["lifeEvents"] });
        queryClient.invalidateQueries({ queryKey: ["memories"] });
        queryClient.invalidateQueries({ queryKey: ["relationships"] });
      }
      const _moveToName = isNone ? null : isNoFixed ? "No fixed residence" : isUnknown ? null : selectedLocation?.name;

      // A completed immediate move to a real place opens the new living space as a scene,
      // with the characters who actually moved. The user decides whether they travel with
      // them, watch, or send them alone — and sending them alone still moves them.
      if (presenceTiming === "immediate" && realLocId) {
        const movedIds = [character.id, ...movingCharacterIds];
        onSaved?.();
        // Sent without the user: the move has already happened and no scene opens for them.
        if (moveParticipation === "send") return;
        const params = new URLSearchParams({
          locationId: realLocId,
          characterIds: movedIds.join(","),
          started: String(Date.now()),
        });
        if (selectedLocation?.unitId) params.set("unitId", selectedLocation.unitId);
        if (moveParticipation === "watch") params.set("observe", "1");
        navigate(`/scene?${params.toString()}`);
        return;
      }

      setStorySuggestion({
        title: 'Housing change',
        description: _moveToName ? `${character.name} moved to ${_moveToName}.` : `${character.name} had a housing change.`,
        characterName: character.name,
        prefill: {
          initialTitle: 'Moving day',
          initialPlot: _moveToName ? `${character.name} moved to ${_moveToName}.` : `${character.name} had a housing change.`,
          initialParticipantIds: [character.id, ...movingCharacterIds],
          initialFocusIds: [character.id],
        },
      });
    } catch (err) {
      setSaveError(err?.response?.data?.error || err?.message || "Failed to save housing change.");
    } finally {
      setIsSaving(false);
    }
  };

  const stepTitles = ["Move To", "Reason", "Who Else", "Timing", "Confirm"];

  return createPortal(
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[60] flex items-end sm:items-center justify-center p-4"
        onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        <motion.div
          initial={{ scale: 0.95, opacity: 0, y: 20 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 20 }}
          className="bg-card border border-border rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        >
          {/* Header */}
          <div className="flex items-center gap-3 px-5 pt-5 pb-3 border-b border-border flex-shrink-0">
            <div className="w-9 h-9 rounded-xl bg-blue-500/10 flex items-center justify-center flex-shrink-0">
              <Home className="w-4 h-4 text-blue-400" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-semibold text-foreground">Log Housing Change</h3>
              <p className="text-xs text-muted-foreground">{character.name}</p>
            </div>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Step progress */}
          <div className="flex gap-1 px-5 pt-3 pb-1 flex-shrink-0">
            {stepTitles.map((t, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-0.5">
                <div className={`h-1 w-full rounded-full transition-colors ${i + 1 <= step ? "bg-primary" : "bg-border"}`} />
                <span className={`text-[9px] transition-colors ${i + 1 === step ? "text-primary" : "text-muted-foreground/50"}`}>{t}</span>
              </div>
            ))}
          </div>

          {/* Scrollable body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">

            {/* ── STEP 1: Housing circumstances + destination ── */}
            {step === 1 && (
              <HousingMovePicker
                locations={locations}
                residentName={residentName}
                classification={housingClassification}
                onClassificationChange={setHousingClassification}
                selection={selectedLocation}
                onSelectionChange={setSelectedLocation}
                loading={loadingLocations}
              />
            )}

            {/* ── STEP 2: Reason ── */}
            {step === 2 && (
              <div className="space-y-3">
                <p className="text-sm font-semibold text-foreground">Why are they moving?</p>
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {REASON_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setReasonForMove(opt.value)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl text-sm border transition-colors ${
                        reasonForMove === opt.value
                          ? "bg-primary/10 border-primary/30 text-foreground"
                          : "bg-secondary border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {reasonForMove === "other" && (
                  <input
                    autoFocus
                    type="text"
                    value={otherReason}
                    onChange={(e) => setOtherReason(e.target.value)}
                    placeholder="Describe the reason..."
                    className="w-full px-3 py-2 rounded-xl bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                )}
                {reasonForMove === "breakup_separation" && (
                  <div className="space-y-2 border-t border-border pt-3">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Who did they break up with?</p>
                    <p className="text-[11px] text-muted-foreground">Select the person this separation is from (optional).</p>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      <button
                        onClick={() => setBreakupCharacterId(null)}
                        className={`w-full text-left px-3 py-2.5 rounded-xl text-sm border transition-colors ${
                          breakupCharacterId === null
                            ? "bg-primary/10 border-primary/30 text-foreground"
                            : "bg-secondary border-transparent text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Not specified / Unknown
                      </button>
                      {allCharacters.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => setBreakupCharacterId(prev => prev === c.id ? null : c.id)}
                          className={`w-full text-left px-3 py-2.5 rounded-xl text-sm border transition-colors flex items-center gap-2.5 ${
                            breakupCharacterId === c.id
                              ? "bg-rose-500/10 border-rose-500/30 text-foreground"
                              : "bg-secondary border-transparent text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {c.avatar_url ? (
                            <img src={c.avatar_url} alt="" className="w-6 h-6 rounded-full object-cover flex-shrink-0" />
                          ) : (
                            <div className="w-6 h-6 rounded-full bg-secondary border border-border flex items-center justify-center text-xs flex-shrink-0">
                              {c.name?.[0] || "?"}
                            </div>
                          )}
                          <span className="flex-1 font-medium truncate">{c.name}</span>
                          {breakupCharacterId === c.id && <Check className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {showRelationshipOption && (
                  <button
                    onClick={() => setApplyRelationshipImpact(v => !v)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl text-sm border transition-colors flex items-center gap-2 ${
                      applyRelationshipImpact
                        ? "bg-amber-500/10 border-amber-500/30 text-foreground"
                        : "bg-secondary border-transparent text-muted-foreground"
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                    <span className="flex-1">Apply relationship impact (trust, respect, bond changes)</span>
                    {applyRelationshipImpact && <Check className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />}
                  </button>
                )}
              </div>
            )}

            {/* ── STEP 3: Who Else ── */}
            {step === 3 && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-400" />
                  <p className="text-sm font-semibold text-foreground">Who else is moving with them?</p>
                </div>
                <p className="text-xs text-muted-foreground">Leave empty if moving alone. Each selected character receives the same housing update.</p>
                {loadingCharacters ? (
                  <div className="flex items-center justify-center py-6">
                    <div className="w-5 h-5 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
                  </div>
                ) : allCharacters.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic text-center py-4">No other characters on this account.</p>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                    {allCharacters.map((c) => {
                      const isSelected = movingCharacterIds.includes(c.id);
                      const asleep = isCharacterAsleep(c);
                      return (
                        <button
                          key={c.id}
                          onClick={() => toggleMovingChar(c.id)}
                          className={`w-full text-left px-3 py-2.5 rounded-xl text-sm border transition-colors flex items-center gap-2.5 ${
                            isSelected
                              ? "bg-primary/10 border-primary/30 text-foreground"
                              : "bg-secondary border-transparent text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {c.avatar_url ? (
                            <img src={c.avatar_url} alt="" className="w-7 h-7 rounded-full object-cover flex-shrink-0" />
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-secondary border border-border flex items-center justify-center text-xs flex-shrink-0">
                              {c.name?.[0] || "?"}
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="font-medium truncate">{c.name}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {asleep ? "🌙 Sleeping" : c.resolved_current_location_name || "Location unknown"}
                            </p>
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
                {movingCharacterIds.length > 0 && (
                  <p className="text-xs text-primary font-medium">
                    {movingCharacterIds.length} additional character{movingCharacterIds.length > 1 ? "s" : ""} will move with {character.name}.
                  </p>
                )}
              </div>
            )}

            {/* ── STEP 4: Timing ── */}
            {step === 4 && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-blue-400" />
                  <p className="text-sm font-semibold text-foreground">When should their physical location change?</p>
                </div>
                <div className="space-y-1.5">
                  {TIMING_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setPresenceTiming(opt.value)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl text-sm border transition-colors ${
                        presenceTiming === opt.value
                          ? "bg-primary/10 border-primary/30 text-foreground"
                          : "bg-secondary border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <p className="font-medium">{opt.label}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">{opt.desc}</p>
                    </button>
                  ))}
                </div>

                {opensSceneHere && (
                  <div className="space-y-2 border-t border-border pt-3">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">You</p>
                    <p className="text-[11px] text-muted-foreground">Their move does not move you.</p>
                    <div className="space-y-1.5">
                      {PARTICIPATION_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          onClick={() => setMoveParticipation(opt.value)}
                          className={`w-full text-left px-3 py-2.5 rounded-xl text-sm border transition-colors ${
                            moveParticipation === opt.value
                              ? "bg-primary/10 border-primary/30 text-foreground"
                              : "bg-secondary border-transparent text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <p className="font-medium">{opt.label}</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">{opt.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {showSleepOptions && (
                  <div className="space-y-2 border-t border-border pt-3">
                    <div className="flex items-center gap-1.5">
                      <Moon className="w-3.5 h-3.5 text-indigo-400" />
                      <p className="text-xs font-semibold text-indigo-400">One or more characters is sleeping</p>
                    </div>
                    <div className="space-y-1.5">
                      {SLEEP_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          onClick={() => setSleepHandling(opt.value)}
                          className={`w-full text-left px-3 py-2.5 rounded-xl text-xs border transition-colors ${
                            sleepHandling === opt.value
                              ? "bg-indigo-500/10 border-indigo-500/30 text-foreground"
                              : "bg-secondary border-transparent text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border-t border-border pt-3">
                  <p className="text-xs text-muted-foreground mb-1.5">Notes (optional)</p>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Add context..."
                    rows={2}
                    className="w-full px-3 py-2 rounded-xl bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-none"
                  />
                </div>
              </div>
            )}

            {/* ── STEP 5: Confirm ── */}
            {step === 5 && (
              <div className="space-y-3">
                <p className="text-sm font-semibold text-foreground">Confirm housing change</p>
                <div className="rounded-xl bg-secondary border border-border p-4 space-y-2.5 text-xs">
                  <Row label="Primary character" value={character.name} />
                  <Row label="Moving to" value={selectedLocation?.name || "—"} />
                  <Row
                    label="Housing circumstances"
                    value={
                      housingClassification === "unhoused" ? "Unhoused / Homeless"
                        : housingClassification === "unstable" ? "Unstably Housed"
                          : "Stably Housed"
                    }
                  />
                  <Row label="Reason" value={REASON_OPTIONS.find(r => r.value === reasonForMove)?.label || reasonForMove} />
                  {reasonForMove === "other" && otherReason && <Row label="Note" value={otherReason} />}
                  {reasonForMove === "breakup_separation" && breakupCharacterId && (
                    <Row label="Broke up with" value={allCharacters.find(c => c.id === breakupCharacterId)?.name || "Unknown"} highlight />
                  )}
                  <Row label="Also moving" value={movingCharacterIds.length > 0 ? `${movingCharacterIds.length} other character(s)` : "No one else"} />
                  <Row label="Presence timing" value={TIMING_OPTIONS.find(t => t.value === presenceTiming)?.label || presenceTiming} />
                  {showSleepOptions && <Row label="Sleep handling" value={SLEEP_OPTIONS.find(s => s.value === sleepHandling)?.label || sleepHandling} />}
                  {opensSceneHere && <Row label="You" value={PARTICIPATION_OPTIONS.find(p => p.value === moveParticipation)?.label || moveParticipation} />}
                  {applyRelationshipImpact && <Row label="Relationship impact" value="Will be applied" highlight />}
                  {notes && <Row label="Notes" value={notes} />}
                </div>
                {saveError && (
                  <div className="px-3 py-2 rounded-lg bg-destructive/10 border border-destructive/20 text-xs text-destructive">
                    {saveError}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 pb-5 pt-3 border-t border-border flex gap-2 flex-shrink-0">
            {step > 1 ? (
              <Button variant="outline" size="sm" onClick={() => setStep(s => s - 1)} className="rounded-xl gap-1 text-xs">
                <ChevronLeft className="w-3.5 h-3.5" /> Back
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={onClose} className="rounded-xl text-xs">Cancel</Button>
            )}
            <div className="flex-1" />
            {step < 5 ? (
              <Button
                size="sm"
                onClick={() => setStep(s => s + 1)}
                disabled={!canAdvance()}
                className="rounded-xl gap-1 text-xs"
              >
                Next <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={handleSave}
                disabled={isSaving}
                className="rounded-xl gap-1.5 text-xs min-w-[110px]"
              >
                <Check className="w-3.5 h-3.5" />
                {isSaving ? "Saving..." : "Confirm Move"}
              </Button>
            )}
          </div>
        </motion.div>
      </motion.div>
      {storySuggestion && (
        <StoryEventSuggestionFlow
          character={character}
          suggestion={storySuggestion}
          onDone={() => { setStorySuggestion(null); onSaved?.(); }}
        />
      )}
    </AnimatePresence>,
    document.body
  );
}

function Row({ label, value, highlight }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground flex-shrink-0">{label}</span>
      <span className={`text-right font-medium ${highlight ? "text-amber-400" : "text-foreground"}`}>{value}</span>
    </div>
  );
}