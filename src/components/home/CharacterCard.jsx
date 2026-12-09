import { useState, useEffect, useRef, useCallback } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { MessageCircle, Phone, Trash2, Pencil, X, MapPin, MoreVertical, Sparkles, ImagePlus, BarChart2, User, Moon, Coffee, Briefcase, BookOpen, Home, Gamepad2, Dumbbell, Wine, Music, ShoppingBag, AlertTriangle, DollarSign, Compass, Lock, Sun, Hotel } from "lucide-react";
// Note: Sparkles is reused for prayer icon
import { getCharacterLivePresence } from "@/lib/locationResolutionEngine";
import { getCharacterSleepState } from "@/lib/characterSleepState";
import { useActiveCharacter } from "@/lib/ActiveCharacterContext";
import CharacterAvatar from "@/components/chat/CharacterAvatar";
import EditCharacterNameDialog from "@/components/home/EditCharacterNameDialog";
import CharacterStatusPopup from "@/components/character/CharacterStatusPopup";
import CharacterMovementStatus from "@/components/home/CharacterMovementStatus";
import CharacterTeleportPicker from "@/components/home/CharacterTeleportPicker";
import { base44 } from "@/api/base44Client";
import { useQueryClient } from "@tanstack/react-query";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const stateLabels = {
  calm: "calm",
  irritated: "irritated",
  defensive: "defensive",
  reflective: "reflective",
  "closed-off": "closed off",
  flirtatious: "flirtatious",
  bored: "bored",
  "burnt out": "burnt out",
  joyful: "joyful",
  anxious: "anxious",
  sad: "sad",
  excited: "excited",
  overwhelmed: "overwhelmed",
  content: "content",
  frustrated: "frustrated"
};

const stateDots = {
  calm: "bg-emerald-400",
  irritated: "bg-orange-400",
  defensive: "bg-red-400",
  reflective: "bg-blue-400",
  "closed-off": "bg-zinc-500",
  flirtatious: "bg-pink-500",
  bored: "bg-slate-500",
  "burnt out": "bg-orange-600",
  joyful: "bg-yellow-500",
  anxious: "bg-purple-500",
  sad: "bg-blue-600",
  excited: "bg-amber-400",
  overwhelmed: "bg-rose-500",
  content: "bg-teal-400",
  frustrated: "bg-red-600"
};



export default function CharacterCard({ character, onDelete, onMoveAway, locationMap = {}, financialRecord = null, isFinancialLoading = false, unreadCounts = null }) {
  // OWNERSHIP GUARD: owner_email is the sole ownership source of truth.
  // If missing, log visibly so data integrity issues surface rather than silently fail.
  if (!character.owner_email) {
    console.error(`[CharacterCard] MISSING owner_email on character id=${character.id} name="${character.name}". Cache invalidation and ownership scoping will be incorrect.`);
  }

  const state = character.emotional_state || "calm";
  const [showPhoto, setShowPhoto] = useState(false);
  const [showEditName, setShowEditName] = useState(false);
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [isGeneratingAvatar, setIsGeneratingAvatar] = useState(false);
  const [showStatusPopup, setShowStatusPopup] = useState(false);
  // Unread counts are now computed once at Home level (useHomeUnreadCounts) and passed as props.
  // CharacterCard no longer runs its own Conversation.filter or Message.filter queries.
  const unreadChat = unreadCounts?.red_chat ?? 0;
  const unreadPhone = unreadCounts?.red_text ?? 0;
  const unreadWorldPhone = unreadCounts?.green ?? 0;
  const isMovedAway = character.status === "moved_away";
  const isDefault = character.is_default;
  const queryClient = useQueryClient();
  const { activeCharacter, setActiveCharacter } = useActiveCharacter();

  // financialRecord is passed as a prop from Home — no self-fetching, no cache reads.
  // PROTECTED-DATA ASSERTIONS: active_created_character MUST have financial records.
  // CRITICAL: Assertions execute before any render. Missing data = failure.
  const isActiveCreated = character.character_type === 'active_created_character';
  
  if (isActiveCreated) {
    // ASSERTION 1: Financial record exists
    if (!financialRecord) {
      console.error(`[CharacterCard PROTECTED-DATA ASSERTION] FAILED: Missing financialRecord for active_created_character`, {
        character_id: character.id,
        character_name: character.name,
        owner_email: character.owner_email,
        source: 'useOwnedCharacters financialIndex',
        audit: 'Financial integrity failure — record not found in index'
      });
      // Record audit entry for protected-data failure
      base44.analytics.track({
        eventName: 'protected_data_assertion_failed',
        properties: {
          assertion_type: 'missing_financial_record',
          character_id: character.id,
          character_name: character.name,
          character_type: character.character_type,
          owner_email: character.owner_email,
          severity: 'critical'
        }
      }).catch(() => {});
    }
  }
  
  const balance = financialRecord?.current_balance;

  // ARCHITECTURE NOTE: CharacterCard no longer runs any independent queries.
  // All unread badge data comes from the shared useHomeUnreadCounts hook (Home level).
  // When a thread is read, Home dispatches 'home:refresh_unread' after the settle window,
  // which invalidates the shared React Query cache and recomputes all badges at once.
  // This eliminates the N-per-card Conversation.filter + N×M Message.filter storm.



  const generateAvatar = async () => {
    setIsGeneratingAvatar(true);
    const ethnicityPart = character.ethnicities?.length > 0
      ? `${character.ethnicities.join(" and ")} descent, clearly reflecting their cultural background`
      : "";
    const prompt = `Portrait photo of a real person. ${character.age_range || "adult"}${ethnicityPart ? ", " + ethnicityPart : ""}. Gender: ${character.gender || "person"}. ${character.personality_traits?.join(", ") || ""} energy. ${character.archetype ? character.archetype + " personality." : ""} Natural lighting, realistic, photographic, candid feel. Not a model, a real everyday person.`;
    const result = await base44.integrations.Core.GenerateImage({ prompt });
    await base44.entities.Character.update(character.id, { avatar_url: result.url });
    queryClient.invalidateQueries({ queryKey: ["characters", character.owner_email] });
    setIsGeneratingAvatar(false);
    setShowAvatarModal(false);
  };

  return (
    <>
      <AnimatePresence>
        {showPhoto && character.avatar_url && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90"
            onClick={() => setShowPhoto(false)}
          >
            <button className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors" onClick={() => setShowPhoto(false)}>
              <X className="w-5 h-5" />
            </button>
            <motion.img
              initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.85, opacity: 0 }}
              src={character.avatar_url} alt={character.name}
              className="max-w-full max-h-full w-screen h-screen object-contain"
              onClick={e => e.stopPropagation()}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showEditName && (
          <EditCharacterNameDialog character={character} onClose={() => setShowEditName(false)} />
        )}
      </AnimatePresence>

      {showStatusPopup && (
        <CharacterStatusPopup character={character} onClose={() => setShowStatusPopup(false)} />
      )}

      <AnimatePresence>
        {showAvatarModal && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
            onClick={() => !isGeneratingAvatar && setShowAvatarModal(false)}
          >
            <motion.div
              initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }}
              onClick={e => e.stopPropagation()}
              className="w-full max-w-lg bg-card border border-border rounded-t-2xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">Add avatar for {character.name}</h3>
                {!isGeneratingAvatar && (
                  <button onClick={() => setShowAvatarModal(false)} className="text-muted-foreground hover:text-foreground">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">AI will generate an avatar based on {character.name}'s personality, archetype, and backstory.</p>
              <button
                onClick={generateAvatar}
                disabled={isGeneratingAvatar}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                {isGeneratingAvatar ? "Generating..." : "Generate AI Avatar"}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div whileTap={{ scale: 0.99 }} className={`bg-card border border-border rounded-2xl p-4 ${isMovedAway ? "opacity-60" : ""}`}>
        <div className="flex items-start gap-3">
          <div className={character.avatar_url ? "cursor-pointer" : ""} onClick={() => character.avatar_url && setShowPhoto(true)}>
            <CharacterAvatar character={character} size="lg" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-foreground">{character.name}</h3>
                {isMovedAway && (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground bg-secondary px-2 py-0.5 rounded-full">
                    <MapPin className="w-3 h-3" /> moved away
                  </span>
                )}
              </div>
              {!isMovedAway && (() => {
                const presence = getCharacterLivePresence(character, locationMap);

                // STRICT HOME VALIDATION: Character can only show "home" if they have a valid home location
                const hasValidHome = !!(character.current_home_location_id || character.home_location_id || character.temporary_housing_location_id);
                const shouldShowHome = presence.status === 'home' && hasValidHome;

                // ── AUTHORITATIVE STATE PRIORITY ORDER ────────────────────────────────
                // 1. Verified blocking states: hospitalized, jailed, house_arrest
                // 2. Verified school attendance (at_school presence/activity)
                // 3. Verified work attendance (at_work presence/activity)
                // 4. Verified sleep state — ONLY after school/work are ruled out
                // 5. Current location / presence
                //
                // STALE CACHE RULE: resolved_presence_status is authoritative ONLY when it
                // agrees with the character's current schedule. If the character is at school
                // or work (verified by schedule), sleep/exhaustion labels must NOT override.
                // Sleep state is evaluated last among high-priority states so that school and
                // work always win over a stale sleeping flag in resolved_presence_status.

                const canonicalPresence = character.resolved_presence_status || '';

                // BLOCKING STATE: hospitalized/jailed/house_arrest — always wins.
                // These are authority-committed crisis states the live resolver preserves.
                const isBlockingState = character.is_jailed ||
                  character.house_arrest_active ||
                  canonicalPresence === 'hospitalized' ||
                  canonicalPresence === 'incarcerated';

                // SCHEDULE-VERIFIED states come from the LIVE resolver only (One Truth).
                // The stale DB resolved_presence_status is NOT authoritative for work/school —
                // the resolver recomputes from the actual schedule. A stale 'at_work' left by an
                // automation that hasn't run work-end must NOT show "at work" off-shift, and a
                // stale 'sleeping' must NOT show "asleep" when the character is actually on shift.
                const isVerifiedAtSchool = presence.status === 'at_school' ||
                  (character.student_status === 'enrolled' && character.education_location_id &&
                    presence.status === 'at_location' &&
                    character.resolved_current_location_id === character.education_location_id);

                const isVerifiedAtWork = presence.status === 'at_work';

                // ── SLEEP DETECTION: live-resolver-first ──────────────────────────
                // presence (from getCharacterLivePresence → resolveCharacterLocation) is the
                // schedule-anchored truth. getCharacterSleepState cross-validates the DB sleep
                // state with the same obligation guard so both agree.
                const sleepState = getCharacterSleepState(character, locationMap);

                const liveIsSleeping = presence.status === 'sleeping' || presence.status === 'napping';
                const canonicalIsSleeping = !isVerifiedAtSchool && !isVerifiedAtWork && liveIsSleeping;

                const derivedAsleep = canonicalIsSleeping ||
                  (!isVerifiedAtSchool && !isVerifiedAtWork && sleepState.isSleeping);
                const isNapping = !isVerifiedAtSchool && !isVerifiedAtWork &&
                  (presence.status === 'napping' || sleepState.isNapping);

                // RESTING: awake state — relaxing but NOT asleep.
                // Never grouped with sleeping/napping. Uses location icon, not sleep icon.
                const isResting = !isVerifiedAtSchool && !isVerifiedAtWork &&
                  presence.status === 'resting' && sleepState.displayLabel === 'resting';

                let IconComponent = null;
                let color = 'text-muted-foreground';
                let label = presence.label;

                // ── SLEEP/REST: the space the rest is actually happening in ────
                // presence.sublabel is the live resolver's own name for that space — the
                // residence, guest room or suite, together with the establishment and place
                // it sits in. The stored resolved_current_location_name is only a fallback:
                // it lags a committed change, and reading it first is what produced
                // "Sleeping at <the permanent residence>" while the character was staying
                // somewhere else entirely.
                const restSpaceName = presence.sublabel
                  || character.resolved_current_location_name
                  || locationMap[character.current_home_location_id]?.name
                  || null;
                const locationSuffix = restSpaceName ? ` at ${restSpaceName}` : '';

                // SLEEP: actual sleep states — Moon icon, blue/amber color
                if (derivedAsleep || isNapping || (!isVerifiedAtSchool && !isVerifiedAtWork && presence.isSleeping)) {
                  IconComponent = Moon;
                  color = sleepState.confidence >= 0.8 ? 'text-blue-300' : 'text-amber-300';
                  label = `${isNapping ? 'Napping' : 'Sleeping'}${locationSuffix}`;
                // RESTING: awake relaxing — Coffee icon, not a sleep state
                } else if (isResting) {
                  IconComponent = Coffee;
                  color = 'text-amber-400';
                  label = `Resting${locationSuffix}`;
                } else if (presence.status === 'at_work') {
                  IconComponent = Briefcase;
                  color = 'text-blue-400';
                  // The establishment and the place it sits in — the same shape as Home,
                  // Hospitalized and Incarcerated.
                  label = presence.sublabel ? `Working at ${presence.sublabel}` : 'Working';
                } else if (presence.status === 'at_school') {
                  IconComponent = BookOpen;
                  color = 'text-amber-400';
                } else if (presence.status === 'hospitalized') {
                  // A patient is in the hospital they are in — never "home at" it.
                  IconComponent = AlertTriangle;
                  color = 'text-red-400';
                  label = `Hospitalized${presence.sublabel ? ` at ${presence.sublabel}` : ''}`;
                } else if (presence.status === 'incarcerated') {
                  IconComponent = Lock;
                  color = 'text-red-400';
                  label = `Incarcerated${presence.sublabel ? ` at ${presence.sublabel}` : ''}`;
                } else if (presence.status === 'house_arrest') {
                  IconComponent = Lock;
                  color = 'text-amber-400';
                  label = `House arrest${presence.sublabel ? ` at ${presence.sublabel}` : ''}`;
                } else if (shouldShowHome && presence.circumstance?.kind === 'vacationing') {
                  // Away on Vacation Mode: they are vacationing where they are staying, and
                  // that place is named — never called home.
                  IconComponent = Sun;
                  color = 'text-sky-400';
                  label = presence.sublabel ? `Vacationing at ${presence.sublabel}` : 'Vacationing';
                } else if (shouldShowHome && presence.circumstance?.kind === 'staying') {
                  // Staying in a hotel or another residence without Vacation Mode.
                  IconComponent = Hotel;
                  color = 'text-cyan-400';
                  label = presence.sublabel ? `Staying at ${presence.sublabel}` : 'Staying elsewhere';
                } else if (shouldShowHome) {
                  IconComponent = Home;
                  color = 'text-pink-400';
                  // The card names the place they are home in right now — the residence the
                  // resolver names, never a hospital, a school or a whole city.
                  label = presence.sublabel ? `Home at ${presence.sublabel}` : 'At home';
                } else if (presence.status === 'home' && !hasValidHome) {
                  // No valid home — show Away
                  IconComponent = MapPin;
                  color = 'text-muted-foreground';
                  label = 'Away';
                } else if (presence.status === 'rabbit_hole') {
                  IconComponent = Compass;
                  color = 'text-violet-400';
                } else if (presence.status === 'health_critical') {
                  IconComponent = AlertTriangle;
                  color = 'text-red-400';
                } else if (presence.status === 'visiting' || presence.status === 'at_location') {
                  const loc = locationMap[character.resolved_current_location_id];
                  const category = loc?.category;
                  if (category === 'gym') { IconComponent = Dumbbell; color = 'text-cyan-400'; }
                  else if (category === 'food_drink') { IconComponent = Wine; color = 'text-amber-400'; }
                  else if (category === 'home') { IconComponent = Home; color = 'text-pink-400'; }
                  else if (category === 'school' || category === 'education') { IconComponent = BookOpen; color = 'text-amber-400'; }
                  else { IconComponent = MapPin; color = 'text-blue-400'; }
                }

                return (
                  <CharacterTeleportPicker
                    character={character}
                    currentLabel={label}
                    currentColor={color}
                    IconComponent={IconComponent}
                    onTeleported={() => queryClient.invalidateQueries({ queryKey: ["character", character.id] })}
                  />
                );
              })()}
            </div>
            <div className="flex items-center gap-2 mt-1">
              <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${stateDots[state] || "bg-zinc-500"}`} />
              <span className="text-xs text-muted-foreground capitalize">{stateLabels[state] || state}</span>
              {/* Balance display: neutral loading state while fetching, real value when ready */}
              {balance !== undefined && balance !== null ? (
                <span className="ml-auto flex items-center gap-0.5 text-xs text-green-400 font-medium">
                  <DollarSign className="w-3 h-3" />{Number(balance).toLocaleString()}
                </span>
              ) : isActiveCreated ? (
                isFinancialLoading ? (
                  <span className="ml-auto flex items-center gap-0.5 text-xs text-muted-foreground/50 font-medium">
                    <DollarSign className="w-3 h-3" />--
                  </span>
                ) : (
                  <span className="ml-auto text-xs text-muted-foreground/40">$ --</span>
                )
              ) : null}
            </div>

          </div>
        </div>

        {isMovedAway ? (
           <div className="mt-4 flex gap-2">
             {onMoveAway && (
               <button onClick={() => onMoveAway()} className="flex-1 px-3 py-2 rounded-xl bg-primary/10 text-primary text-xs font-medium hover:bg-primary/20 transition-colors">
                 They can move back
               </button>
             )}
             {!onMoveAway && (
               <div className="flex-1 px-3 py-2 rounded-xl bg-secondary text-xs text-muted-foreground text-center">
                 They moved on. Still out there somewhere.
               </div>
             )}
           </div>
         ) : (
          <div className="flex items-center gap-2 mt-4">
            <Link to={`/chat/${character.id}`} className="flex-1 relative">
              <button className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-primary/10 text-primary text-sm font-medium hover:bg-primary/20 transition-colors">
                <MessageCircle className="w-4 h-4" /> Chat
              </button>
              <AnimatePresence>
                {unreadChat > 0 && (
                  <motion.span
                    key="chat-badge"
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.8, opacity: 0 }}
                    className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-bold rounded-full border-2 border-background flex items-center justify-center">
                    {unreadChat > 9 ? "9+" : unreadChat}
                  </motion.span>
                )}
              </AnimatePresence>
              {/* Green badge: World Phone / World Contact unread messages */}
              <AnimatePresence>
                {unreadWorldPhone > 0 && (
                  <motion.span
                    key="world-phone-badge"
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.8, opacity: 0 }}
                    title="Unread World Phone / World Contact messages"
                    className="absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 bg-green-500 text-white text-[10px] font-bold rounded-full border-2 border-background flex items-center justify-center">
                    {unreadWorldPhone > 9 ? "9+" : unreadWorldPhone}
                  </motion.span>
                )}
              </AnimatePresence>
            </Link>
            <Link to={`/text/${character.id}`} className="flex-1 relative">
              <button className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-secondary text-secondary-foreground text-sm font-medium hover:bg-secondary/80 transition-colors">
                <Phone className="w-4 h-4" /> Text
              </button>
              <AnimatePresence>
                {unreadPhone > 0 && (
                  <motion.span
                    key="phone-badge"
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.8, opacity: 0 }}
                    className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-bold rounded-full border-2 border-background flex items-center justify-center">
                    {unreadPhone > 9 ? "9+" : unreadPhone}
                  </motion.span>
                )}
              </AnimatePresence>
            </Link>
            <button
              onClick={(e) => { e.stopPropagation(); setShowStatusPopup(true); }}
              className="p-2 rounded-xl bg-secondary text-muted-foreground hover:text-foreground transition-colors"
              title="View relationship status"
            >
              <BarChart2 className="w-4 h-4" />
            </button>
            {character.is_default ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="p-2 rounded-xl bg-secondary text-muted-foreground hover:text-foreground transition-colors">
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem asChild>
                    <Link to={`/profile/${character.id}`} className="flex items-center gap-2 text-muted-foreground">
                      <User className="w-4 h-4" /> View Profile
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setShowEditName(true)} className="gap-2 text-muted-foreground">
                    <Pencil className="w-4 h-4" /> Edit name
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to="/edit-default" className="flex items-center gap-2 text-muted-foreground">
                      <Pencil className="w-4 h-4" /> Edit photos
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setActiveCharacter(activeCharacter?.id === character.id ? null : character)}
                    className="gap-2 text-muted-foreground"
                  >
                    <Gamepad2 className="w-4 h-4" />
                    {activeCharacter?.id === character.id ? "Stop playing as" : "Play as"} {character.name}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (onDelete || onMoveAway) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="p-2 rounded-xl bg-secondary text-muted-foreground hover:text-foreground transition-colors">
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem asChild>
                    <Link to={`/profile/${character.id}`} className="flex items-center gap-2 text-muted-foreground">
                      <User className="w-4 h-4" /> View Profile
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setShowEditName(true)} className="gap-2 text-muted-foreground">
                    <Pencil className="w-4 h-4" /> Edit name
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setActiveCharacter(activeCharacter?.id === character.id ? null : character)}
                    className="gap-2 text-muted-foreground"
                  >
                    <Gamepad2 className="w-4 h-4" />
                    {activeCharacter?.id === character.id ? "Stop playing as" : "Play as"} {character.name}
                  </DropdownMenuItem>
                  {!character.avatar_url && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setShowAvatarModal(true)} className="gap-2 text-muted-foreground">
                        <ImagePlus className="w-4 h-4" /> Add avatar
                      </DropdownMenuItem>
                    </>
                  )}
                  {onMoveAway && <DropdownMenuSeparator />}
                  {onMoveAway && (
                    <DropdownMenuItem onClick={() => onMoveAway(character.id)} className="gap-2 text-muted-foreground">
                      <MapPin className="w-4 h-4" /> They moved away
                    </DropdownMenuItem>
                  )}
                  {onDelete && onMoveAway && <DropdownMenuSeparator />}
                  {onDelete && (
                    <DropdownMenuItem onClick={() => onDelete(character.id)} className="gap-2 text-destructive focus:text-destructive">
                      <Trash2 className="w-4 h-4" /> Delete character
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
        {!isMovedAway && !isDefault && (
          <CharacterMovementStatus character={character} userEmail={character.owner_email} />
        )}
      </motion.div>
    </>
  );
}