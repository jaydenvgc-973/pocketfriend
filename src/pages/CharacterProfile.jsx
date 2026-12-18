import React, { useState, useCallback, useEffect, useRef, useMemo } from "react";
import ImageLightbox from "@/components/ui/ImageLightbox";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { ArrowLeft, Cake, BookOpen, BookMarked, Users, User, Ghost, Zap, Wrench, Briefcase, GraduationCap, MapPin, Camera, ZoomIn, Heart, Settings, Clock, X, BarChart3, Home as HomeIcon, Shirt, AlertCircle, MessageCircle, Activity, Globe, Plane, Baby, Skull, Car, Star } from "lucide-react";
import CharacterFavoritesSection from "@/components/character/CharacterFavoritesSection";
import BelongingsPanel from "@/components/property/BelongingsPanel";
import CollapsibleProfileSection from "@/components/character/CollapsibleProfileSection";
import { useNavigate } from "react-router-dom";
import CharacterAvatar from "@/components/chat/CharacterAvatar";
import { loadLinkedCharacterRecords, characterAvatarUrl } from "@/lib/linkedCharacterRecords";
import { resolveAvatar } from "@/lib/avatarRegistry";
import BottomNav from "@/components/BottomNav";
import FamilyEditor from "@/components/character/FamilyEditor";
import CharacterFeelingsCard from "@/components/character/CharacterFeelingsCard";
import CharacterFinancialSummary from "@/components/character/CharacterFinancialSummary";
import { registerForegroundTask, FOREGROUND_TASKS } from "@/lib/foregroundPriority";
import { lfcRead } from "@/lib/localFirstCache";
import { Loader2 } from "lucide-react";
import { buildDuplicatePayload } from "@/lib/duplicateCharacter";
import { EditableTextField, EditableSelectField, EditableEthnicityField, NonEditableField } from "@/components/character/ProfileFieldEditor";
import { format } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import { calculateBirthdateForAge } from "@/lib/zodiacUtils";
import { getReciprocalRole, getRelationshipLabel } from "@/lib/relationshipUtils";
import { resolveEmployerIdentity } from "@/lib/employerIdentity";
import ProfileTroubleshootingPanel from "@/components/character/ProfileTroubleshootingPanel";
import NPCPromotionModal from "@/components/character/NPCPromotionModal";
import NPCPhotoEditor from "@/components/character/NPCPhotoEditor";
import CharacterAliasEditor from "@/components/character/CharacterAliasEditor.jsx";
import AppearanceAgeField from "@/components/character/AppearanceAgeField.jsx";
import AppearanceLockEditor from "@/components/character/AppearanceLockEditor.jsx";
import CharacterEditSettingsPanel from "@/components/character/CharacterEditSettingsPanel.jsx";
import TestCharacterToggle from "@/components/character/TestCharacterToggle.jsx";
import CharacterDeathModal from "@/components/character/CharacterDeathModal.jsx";
import { isDeletionCompleted } from "@/lib/characterDeletionState";
import HomeLocationField from "@/components/character/HomeLocationField.jsx";
import HousingStatusField from "@/components/character/HousingStatusField.jsx";
import CharacterExpenseManager from "@/components/finance/CharacterExpenseManager";
import MonthlyStatementPanel from "@/components/finance/MonthlyStatementPanel";
import CharacterNeedsPanel from "@/components/character/CharacterNeedsPanel";
import ManualNeedsEditor from "@/components/character/ManualNeedsEditor";
import CharacterWorkScheduleEditor from "@/components/character/CharacterWorkScheduleEditor";
import CharacterBusinessesPanel from "@/components/character/CharacterBusinessesPanel";
import LifeJournal from "@/components/character/LifeJournal";
import PregnancyPanel from "@/components/character/PregnancyPanel";
import CharacterQuirksPanel from "@/components/character/CharacterQuirksPanel";
import CharacterClosetPanel from "@/components/character/CharacterClosetPanel";
import AddPeopleInTheirWorldPanel from "@/components/character/AddPeopleInTheirWorldPanel";
import { relationshipDesignation } from "@/lib/relationshipDesignation";
import RelationshipTensionCard from "@/components/character/RelationshipTensionCard";
import CharacterEducationSection from "@/components/character/CharacterEducationSection";
import CharacterReligionSection from "@/components/character/CharacterReligionSection";
import CharacterDashboard from "@/components/character/CharacterDashboard";
import PublicRelationsSection from "@/components/character/PublicRelationsSection";
import HybridNeedsLockPanel from "@/components/character/HybridNeedsLockPanel";
import VacationModeToggle from "@/components/character/VacationModeToggle";
import NovelLibrary from "@/components/novels/NovelLibrary";

const ZODIAC_SIGNS = {
  "aries": { symbol: "♈", dates: "Mar 21 - Apr 19", emoji: "🐑" },
  "taurus": { symbol: "♉", dates: "Apr 20 - May 20", emoji: "🐂" },
  "gemini": { symbol: "♊", dates: "May 21 - Jun 20", emoji: "👯" },
  "cancer": { symbol: "♋", dates: "Jun 21 - Jul 22", emoji: "🦀" },
  "leo": { symbol: "♌", dates: "Jul 23 - Aug 22", emoji: "🦁" },
  "virgo": { symbol: "♍", dates: "Aug 23 - Sep 22", emoji: "👩‍🌾" },
  "libra": { symbol: "♎", dates: "Sep 23 - Oct 22", emoji: "⚖️" },
  "scorpio": { symbol: "♏", dates: "Oct 23 - Nov 21", emoji: "🦂" },
  "sagittarius": { symbol: "♐", dates: "Nov 22 - Dec 21", emoji: "🏹" },
  "capricorn": { symbol: "♑", dates: "Dec 22 - Jan 19", emoji: "🐐" },
  "aquarius": { symbol: "♒", dates: "Jan 20 - Feb 18", emoji: "🏺" },
  "pisces": { symbol: "♓", dates: "Feb 19 - Mar 20", emoji: "🐠" }
};

function calculateAge(dateString) {
  if (!dateString) return null;
  const today = new Date();
  const birth = new Date(dateString);
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age;
}

function getZodiacSign(dateString) {
  if (!dateString) return null;
  const date = new Date(dateString);
  const month = date.getMonth() + 1;
  const day = date.getDate();

  if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) return "aries";
  if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) return "taurus";
  if ((month === 5 && day >= 21) || (month === 6 && day <= 20)) return "gemini";
  if ((month === 6 && day >= 21) || (month === 7 && day <= 22)) return "cancer";
  if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) return "leo";
  if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) return "virgo";
  if ((month === 9 && day >= 23) || (month === 10 && day <= 22)) return "libra";
  if ((month === 10 && day >= 23) || (month === 11 && day <= 21)) return "scorpio";
  if ((month === 11 && day >= 22) || (month === 12 && day <= 21)) return "sagittarius";
  if ((month === 12 && day >= 22) || (month === 1 && day <= 19)) return "capricorn";
  if ((month === 1 && day >= 20) || (month === 2 && day <= 18)) return "aquarius";
  if ((month === 2 && day >= 19) || (month === 3 && day <= 20)) return "pisces";
  return null;
}

function NicknameForUserField({ character }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(character.nickname_for_user || "");
  React.useEffect(() => { setValue(character.nickname_for_user || ""); }, [character.nickname_for_user]);

  const mutation = useMutation({
    mutationFn: (nickname) => base44.entities.Character.update(character.id, { nickname_for_user: nickname }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["character", character.id] }),
  });

  return (
    <div className="bg-card border border-border rounded-2xl p-4 space-y-2">
      <p className="text-xs text-muted-foreground uppercase tracking-wider">What They Call You</p>
      <p className="text-xs text-muted-foreground">Override the global name — give this character a unique name for you.</p>
      <input
        type="text"
        placeholder="Leave blank to use your world name"
        value={value}
        onChange={e => setValue(e.target.value)}
        onBlur={() => mutation.mutate(value)}
        className="w-full h-11 px-3 rounded-xl bg-secondary border border-border text-foreground text-sm placeholder:text-muted-foreground outline-none focus:ring-1 focus:ring-primary/50"
      />
    </div>
  );
}

const NPC_DRAFT_KEY = "create_character_draft";

export default function CharacterProfile() {
  const { characterId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isSavingZodiac, setIsSavingZodiac] = useState(false);
  const [showTroubleshooting, setShowTroubleshooting] = useState(false);
  const [showEditSettings, setShowEditSettings] = useState(false);
  const [showDeathModal, setShowDeathModal] = useState(false);
  const [promotingNPC, setPromotingNPC] = useState(null);
  const [editingNPCPhoto, setEditingNPCPhoto] = useState(null);
  const [lightboxSrc, setLightboxSrc] = useState(null);
  // True only when the enlarged photo is this profile's own avatar, so Change Photo
  // appears beneath that photo alone.
  const [lightboxForAvatar, setLightboxForAvatar] = useState(false);
  const [showOutfitSharer, setShowOutfitSharer] = useState(false);
  // Duplicating copies the person, never their lived experience: no memories,
  // conversations, relationship history, presence or finances come across.
  const [duplicating, setDuplicating] = useState(false);
  const [expandedMemory, setExpandedMemory] = useState(null);
  // Timeout guard: after 12s of spinning, escape to a retry-able error state.
  // This prevents infinite spinner when 429s or network errors block the query.
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  const timeoutRef = useRef(null);
  
  // Register a HIGH-priority foreground task for the duration of the profile load.
  // This signals background systems (archive, simulations, narratives) to yield.
  useEffect(() => {
    const release = registerForegroundTask(FOREGROUND_TASKS.PROFILE_LOAD, 'high');
    // Hold foreground priority for up to 8s — covers the full character + financial load.
    // Released automatically when character resolves (see clearTimeout below).
    const timer = setTimeout(release, 8000);
    return () => {
      clearTimeout(timer);
      release();
    };
  }, [characterId]);

  // Escape-hatch timer: if the character query hasn't resolved in 5s (e.g. 429 storm),
  // break out of the infinite spinner and show a retry button instead.
  // 5s is the safety net — a valid cached character should render in <1s.
  useEffect(() => {
    setLoadTimedOut(false);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setLoadTimedOut(true), 5000);
    return () => { if (timeoutRef.current) clearTimeout(timeoutRef.current); };
  }, [characterId]);

  // currentUser MUST be declared first — the character queryFn closure captures it.
  // On cold/direct URL loads, currentUser resolves asynchronously. The character query
  // runs immediately (enabled: !!characterId) and the closure reads currentUser at call time.
  // If currentUser is declared after, the closure always captures undefined on first run.
  const { data: currentUser = null } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
    staleTime: 300000,
  });

  const { data: character, isLoading, isError, refetch } = useQuery({
    queryKey: ["character", characterId],
    // Seed from the characters-list cache immediately — same pattern Chat uses.
    // When navigating from Home → Profile, the list is already in cache so this
    // resolves instantly with no spinner and no network request.
    initialData: () => {
      if (!characterId || !currentUser?.email) return undefined;
      const rqCache = queryClient.getQueryData(["characters", currentUser.email]);
      if (Array.isArray(rqCache)) {
        const found = rqCache.find(c => c.id === characterId);
        if (found) return found;
      }
      // Fallback: check localFirstCache (same key Chat uses)
      const lfc = lfcRead(currentUser.email, 'characters');
      if (lfc?.data) {
        const found = lfc.data.find(c => c.id === characterId);
        if (found) return found;
      }
      return undefined;
    },
    initialDataUpdatedAt: () => {
      if (!currentUser?.email) return undefined;
      const lfc = lfcRead(currentUser.email, 'characters');
      return lfc?.loaded_at ?? undefined;
    },
    queryFn: async () => {
      const chars = await base44.entities.Character.filter({ id: characterId });
      if (chars[0]) {
        const { system_prompt, ...char } = chars[0];
        return char;
      }
      return null;
    },
    enabled: !!characterId,
    staleTime: 60 * 1000,
    retry: 3,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
  });

  const { data: allCharacters = [] } = useQuery({
    queryKey: ["characters", currentUser?.email || ""],
    queryFn: async () => {
      if (!currentUser?.email) return [];
      const [owned, worldService] = await Promise.all([
        base44.entities.Character.filter({ owner_email: currentUser.email }).catch(() => []),
        // Fetch npc_world_service characters (e.g. Vick Servicio) separately — they have a
        // different owner_email and would be missing from the owner-scoped query.
        base44.entities.Character.filter({ is_world_service: true }).catch(() => []),
      ]);
      const seen = new Set();
      return [...owned, ...worldService]
        .filter(c => { if (seen.has(c.id)) return false; seen.add(c.id); return true; })
        .map(({ system_prompt, ...char }) => char);
    },
    enabled: !!currentUser?.email,
    staleTime: 120000,
  });

  // People this character's own relationships and family point at, including characters
  // from other accounts. Another account's record is invisible to a user-scoped query, so
  // without these the person is shown with initials — or dropped from the list entirely —
  // even though their avatar already exists. Retrieved through the established verified
  // contact-graph pathway: only IDs this character already references, never a global search.
  const missingLinkedIds = useMemo(() => {
    const known = new Set(allCharacters.map((c) => c.id));
    const ids = [
      ...(character?.fictional_relationships || []),
      ...(character?.family_members || []),
    ]
      .map((entry) => entry.related_character_id || entry.character_id)
      .filter((id) => id && !known.has(id));
    return [...new Set(ids)];
  }, [character?.fictional_relationships, character?.family_members, allCharacters]);

  const { data: linkedRecords = [] } = useQuery({
    queryKey: ["profileLinkedCharacters", missingLinkedIds.join(",")],
    queryFn: () => loadLinkedCharacterRecords(missingLinkedIds),
    enabled: missingLinkedIds.length > 0,
    staleTime: 120000,
  });

  // Display lookup only. Pickers and edit surfaces keep using allCharacters, so nobody
  // gains a way to reach a character their own records do not already reference.
  const avatarLookupCharacters = useMemo(
    () => [...allCharacters, ...linkedRecords].filter(
      (c, i, arr) => arr.findIndex((x) => x.id === c.id) === i
    ),
    [allCharacters, linkedRecords]
  );

  const { data: userSettings = [] } = useQuery({
    queryKey: ["userSettings", currentUser?.email || ""],
    queryFn: async () => {
      if (!currentUser?.email) return [];
      return base44.entities.UserSettings.filter({ owner_email: currentUser.email });
    },
    enabled: !!currentUser?.email,
    staleTime: 180000,
  });

  // Canonical financial fetch — same queryKey and shape as CharacterCard.
  // Runs as soon as characterId is available. character_id is the authoritative filter.
  const { data: characterFinancial = null, isLoading: isFinancialLoading } = useQuery({
    queryKey: ['characterFinancial', characterId],
    queryFn: () => base44.entities.CharacterFinancial.filter({ character_id: characterId })
      .then(r => r[0] || null),
    enabled: !!characterId && !!character, // wait for character to load first, prevents burst
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  const { data: workLocations = [] } = useQuery({
    queryKey: ['workLocations', characterId, character?.occupation_location_id, (character?.additional_occupation_locations || []).map(l => l.location_id).join(',')],
    queryFn: async () => {
      if (!character) return [];

      const seen = new Set();
      const combined = [];

      const addLoc = (loc) => {
        if (!loc || seen.has(loc.id)) return;
        // A student roster entry is an enrollment, not an income source.
        const studentTitle = /^student\b/i.test(String(loc.worker_job_titles?.[characterId] || '').trim());
        if (studentTitle && !locationIds.has(loc.id)) return;
        seen.add(loc.id);
        combined.push(loc);
      };

      // SOURCE 1: Character-side occupation fields (fastest, most common)
      const locationIds = new Set();
      if (character.occupation_location_id) locationIds.add(character.occupation_location_id);
      (character.additional_occupation_locations || []).forEach(l => {
        if (l.location_id) locationIds.add(l.location_id);
      });

      for (const id of locationIds) {
        const result = await base44.entities.LocationReference.filter({ id }).then(r => r[0]).catch(() => null);
        if (result) addLoc(result);
      }

      // SOURCE 2: Location-side worker_character_ids array (contains characterId).
      // CRITICAL FIX: the correct "array contains value" syntax passes the scalar value,
      // NOT wrapped in an array. { worker_character_ids: [characterId] } means
      // "field equals exactly this array" — it will never match a location with multiple
      // workers. The correct form passes the characterId scalar so the filter tests
      // whether the array field contains that value.
      const byWorkerList = await base44.entities.LocationReference.filter({ worker_character_ids: characterId }).catch(() => []);
      byWorkerList.forEach(loc => addLoc(loc));

      // SOURCE 3: Scan owner-email-matched and shared-scope locations for characterId in
      // worker_job_titles / worker_shifts / worker_pay_rates object keys.
      // Run the owner-email query first, then follow with shared/account_global in parallel.
      const scanLocs = [];
      if (character.owner_email) {
        const ownerLocs = await base44.entities.LocationReference.filter({ owner_email: character.owner_email }).catch(() => []);
        ownerLocs.forEach(l => { if (!seen.has(l.id)) scanLocs.push(l); });
      }
      // shared + account_global — merged into one parallel batch (was 3 separate requests above)
      const [sharedLocs, accountGlobalLocs] = await Promise.all([
        base44.entities.LocationReference.filter({ scope: 'shared' }).catch(() => []),
        base44.entities.LocationReference.filter({ scope: 'account_global' }).catch(() => []),
      ]);
      const scanSeenIds = new Set(scanLocs.map(l => l.id));
      [...sharedLocs, ...accountGlobalLocs].forEach(l => {
        if (!seen.has(l.id) && !scanSeenIds.has(l.id)) {
          scanSeenIds.add(l.id);
          scanLocs.push(l);
        }
      });

      scanLocs.forEach(loc => {
        if (seen.has(loc.id)) return;
        const inJobTitles = loc.worker_job_titles && Object.prototype.hasOwnProperty.call(loc.worker_job_titles, characterId);
        const inShifts = loc.worker_shifts && Object.prototype.hasOwnProperty.call(loc.worker_shifts, characterId);
        const inPayRates = loc.worker_pay_rates && Object.prototype.hasOwnProperty.call(loc.worker_pay_rates, characterId);
        if (inJobTitles || inShifts || inPayRates) {
          addLoc(loc);
        }
      });

      return combined;
    },
    enabled: !!characterId && !!character,
    staleTime: 2 * 60 * 1000, // 2 minutes — prevents re-bursting rate limit on every profile open
  });

  const getWorkLocationName = (locationId) => {
    if (!locationId) return null;
    const found = workLocations.find(l => l.id === locationId);
    return found?.name || null;
  };

  const getWorkShift = (locationId) => {
    if (!locationId) return null;
    const found = workLocations.find(l => l.id === locationId);
    if (!found) return null;
    const shift = found.worker_shifts?.[characterId];
    if (!shift?.start || !shift?.end) return null;
    const fmt = (t) => {
      const [h, m] = t.split(':').map(Number);
      const period = h >= 12 ? 'pm' : 'am';
      return `${h % 12 || 12}:${String(m).padStart(2, '0')}${period}`;
    };
    const DAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
    const days = shift.days?.map(d => DAY_LABELS[d]).join('/') || '';
    return `${fmt(shift.start)}–${fmt(shift.end)}${days ? ' · ' + days : ''}`;
  };

  const getReciprocal = () => {
    const settings = userSettings[0];
    if (!settings?.user_relatives || !character?.id) return null;
    const assignedRole = settings.user_relatives[character.id];
    if (!assignedRole) return null;
    return getReciprocalRole(assignedRole, settings.user_gender);
  };

  const zodiacSign = character?.birthday ? getZodiacSign(character.birthday) : (character?.zodiac_sign || null);
  const zodiacData = zodiacSign ? ZODIAC_SIGNS[zodiacSign] : null;
  // A recorded birthday gives the current age. Without one — or with one that cannot be read
  // as a date — the character's saved age is their age: an existing character never needs a
  // birthday to have an age. When neither an exact age nor a readable birthday exists, the age
  // the character was created with (their age range) is what they have, and it is shown in this
  // same place. Nothing is invented and an appearance age is never presented as their age.
  const birthdayAge = character?.birthday ? calculateAge(character.birthday) : null;
  const savedAge = Number.isFinite(Number(character?.age)) && character?.age !== '' && character?.age !== null && character?.age !== undefined
    ? Math.floor(Number(character.age))
    : null;
  const age = Number.isFinite(birthdayAge) ? birthdayAge : savedAge;
  const ageLabel = age !== null ? `${age} years old` : (character?.age_range || null);

  const handleConvertNPC = useCallback((rel) => {
    setPromotingNPC({ rel, sourceCharacter: character });
  }, [character]);

  const handleNPCPromotionComplete = useCallback((avatarUrl) => {
    if (!promotingNPC) return;
    const { rel } = promotingNPC;
    const finalAvatarUrl = rel.photo_url || avatarUrl || null;
    const draft = {
      step: 0,
      avatarUrl: finalAvatarUrl,
      referenceUrls: finalAvatarUrl ? [finalAvatarUrl] : [],
      data: {
        first_name: rel.person_name?.split(" ")[0] || rel.person_name || "",
        middle_name: "",
        last_name: rel.person_name?.split(" ").slice(1).join(" ") || "",
        gender: "", age_range: "", ethnicities: [], living_situation: "",
        city: character?.city || "", state: character?.state || "",
        vibes: [], background: rel.description || rel.history_summary || "",
        archetype: "", social_energy: "", sexual_orientation: "",
        personality_override: rel.emotional_impact || "",
        situation_override: rel.current_status || "",
        memories: [],
        job_title: "", workplace_type: "", work_environment: "",
        occupation_description: "", criminal_record: "", zodiac_sign: "",
        frequented_places: [],
        known_character_relationships: character ? [{ character_id: character.id, relationship_type: rel.relationship_type || "Friend" }] : [],
        family_members: [],
        birthday: "",
        user_respect_level: rel.user_respect_level ?? 50,
        friendship_level: rel.friendship_level ?? 75,
        romantic_level: rel.romantic_level ?? 0,
        attraction_level: rel.attraction_level ?? 0,
        chosen_family_level: rel.chosen_family_level ?? 0,
        _npc_source_character_id: character?.id,
        _npc_source_rel: rel,
        _preserved_history: rel.history_summary || "",
        _preserved_last_interaction: rel.last_interaction_summary || "",
        _preserved_current_status: rel.current_status || "",
      }
    };
    localStorage.setItem(NPC_DRAFT_KEY, JSON.stringify(draft));
    setPromotingNPC(null);
    navigate("/create");
  }, [promotingNPC, character, navigate]);

  const handleZodiacSelect = async (sign) => {
    if (!character || character.is_default) return;
    
    setIsSavingZodiac(true);
    try {
      // The sign is always recorded. A birthday is only generated when the character's own
      // saved age (or their age range) can support one.
      const birthdate = calculateBirthdateForAge({ zodiacSign: sign, age: character.age, ageRange: character.age_range });
      const update = { zodiac_sign: sign };
      if (birthdate && !character.birthday) update.birthday = birthdate;
      await base44.entities.Character.update(character.id, update);
      refetch();
    } catch (error) {
      console.error("Failed to set zodiac and birthdate:", error);
    } finally {
      setIsSavingZodiac(false);
    }
  };

  // Patch ["character", characterId] when backend writes sleep/presence/needs state.
  // Profile uses a separate singular query key not covered by useOwnedCharacters.
  // This ensures the profile display reflects backend truth without waiting for 60s staleTime.
  useEffect(() => {
    if (!characterId) return;
    const unsubscribe = base44.entities.Character.subscribe((event) => {
      if (event.type === 'update' && event.data?.id === characterId) {
        queryClient.setQueryData(['character', characterId], (prev) =>
          prev ? { ...prev, ...event.data } : prev
        );
      }
    });
    return unsubscribe;
  }, [characterId, queryClient]);

  // Clear the escape-hatch timeout the moment the character query settles.
  // Fast path: if character is already in React Query cache (navigated from Home/Chat),
  // this fires immediately — no spinner at all, no timeout needed.
  useEffect(() => {
    if (character !== undefined || isError) {
      setLoadTimedOut(false);
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    }
  }, [character, isError]);

  // Show spinner while the character query is in flight — but escape after timeout.
  if ((isLoading || character === undefined) && !loadTimedOut && !isError) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
      </div>
    );
  }

  // Timed out or errored — show a retry state instead of spinning forever.
  if (isError || (loadTimedOut && character === undefined)) {
    return (
      <div className="min-h-screen bg-background">
        <div className="sticky top-0 bg-background/80 backdrop-blur-xl border-b border-border px-4 py-3 flex items-center gap-3">
          <Link to="/home" className="text-muted-foreground hover:text-foreground"><ArrowLeft className="w-5 h-5" /></Link>
          <h2 className="text-sm font-semibold">Profile</h2>
        </div>
        <div className="flex flex-col items-center justify-center gap-4 pt-24 px-6 text-center">
          <p className="text-sm text-muted-foreground">Could not load this profile right now. This is usually a temporary network issue.</p>
          <button
            onClick={() => { setLoadTimedOut(false); refetch(); }}
            className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            Try Again
          </button>
          <Link to="/home" className="text-xs text-muted-foreground underline underline-offset-2">Back to Home</Link>
        </div>
      </div>
    );
  }

  if (!character) {
    return (
      <div className="min-h-screen bg-background">
        <div className="sticky top-0 bg-background/80 backdrop-blur-xl border-b border-border px-4 py-3 flex items-center gap-3">
          <Link to="/home" className="text-muted-foreground hover:text-foreground"><ArrowLeft className="w-5 h-5" /></Link>
          <h2 className="text-sm font-semibold">Character Not Found</h2>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="sticky top-0 z-[1000] bg-background/80 backdrop-blur-xl border-b border-border px-4 py-3 flex items-center gap-3 pointer-events-auto">
        <Link to="/home" className="text-muted-foreground hover:text-foreground pointer-events-auto cursor-pointer"><ArrowLeft className="w-5 h-5" /></Link>
        <h2 className="text-sm font-semibold flex-1">{character.name}</h2>
        {character.life_status !== "deceased" && (
          <Link
            to={`/chat/${characterId}`}
            className="p-2 rounded-xl bg-secondary text-muted-foreground hover:text-foreground transition-colors"
            title="Open chat"
          >
            <MessageCircle className="w-4 h-4" />
          </Link>
        )}
        <button
          onClick={() => setShowEditSettings(true)}
          className="p-2 rounded-xl bg-secondary text-muted-foreground hover:text-foreground transition-colors"
          title="Edit profile fields"
        >
          <Settings className="w-4 h-4" />
        </button>
        <button
          onClick={() => setShowTroubleshooting(true)}
          className="p-2 rounded-xl bg-secondary text-muted-foreground hover:text-foreground transition-colors"
          title="Profile troubleshooting"
        >
          <Wrench className="w-4 h-4" />
        </button>
      </div>

      <ProfileTroubleshootingPanel
        isOpen={showTroubleshooting}
        onClose={() => setShowTroubleshooting(false)}
        characterId={characterId}
        characterName={character.name}
      />
      <CharacterEditSettingsPanel
        isOpen={showEditSettings}
        onClose={() => setShowEditSettings(false)}
        character={character}
        allCharacters={allCharacters}
        avatarLookupCharacters={avatarLookupCharacters}
        currentUser={currentUser}
      />
      <CharacterDeathModal
        isOpen={showDeathModal}
        character={character}
        onClose={() => setShowDeathModal(false)}
        onDeceased={() => {
          queryClient.invalidateQueries({ queryKey: ["character", character.id] });
          queryClient.invalidateQueries({ queryKey: ["characters", currentUser?.email] });
          setShowDeathModal(false);
        }}
      />

      <div className="max-w-lg mx-auto px-0 py-0 flex flex-col h-full">
        <ImageLightbox
          src={lightboxSrc}
          alt={character.name}
          onClose={() => { setLightboxSrc(null); setLightboxForAvatar(false); }}
          footer={lightboxForAvatar ? (
            <button
              onClick={() => navigate(`/edit-character-photos?characterId=${character.id}`)}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              <Camera className="w-4 h-4" /> Change Photo
            </button>
          ) : null}
        />

        <TestCharacterToggle character={character} />

        {character.life_status === "deceased" && (
          <div className="mx-4 mt-4 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 space-y-1">
            <p className="text-sm font-semibold text-destructive flex items-center gap-2">
              <Skull className="w-4 h-4" /> Deceased
            </p>
            <p className="text-xs text-foreground">{character.death_cause}</p>
            {character.death_circumstances && (
              <p className="text-xs text-muted-foreground">{character.death_circumstances}</p>
            )}
            <p className="text-[11px] text-muted-foreground">
              {isDeletionCompleted(character)
                ? "Record removed."
                : character.death_deletion_scheduled_at && new Date(character.death_deletion_scheduled_at) > new Date()
                  ? `Record removal: ${new Date(character.death_deletion_scheduled_at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })} Eastern`
                  : character.death_deletion_mode === "immediate" || character.death_deletion_scheduled_at
                    ? "Deletion has not completed. The record still exists — you can remove it manually from Settings → Manage Characters."
                    : "Record removal scheduled."}
            </p>
          </div>
        )}

        {/* ══ LOCKED TOP PROFILE AREA ══ */}
          <div className="px-6 py-6 space-y-6 border-b border-border">
            {/* Avatar, Name, Bio in one row */}
            <div className="flex gap-4 items-start">
              <button onClick={() => { if (!character.avatar_url) return; setLightboxForAvatar(true); setLightboxSrc(character.avatar_url); }} className={character.avatar_url ? "cursor-pointer flex-shrink-0" : "cursor-default flex-shrink-0"}>
                <CharacterAvatar character={character} size="lg" />
              </button>
              <div className="flex-1 min-w-0">
                <h1 className="text-2xl font-semibold text-foreground">{character.name}</h1>
                <p className="text-[10px] text-muted-foreground/70 truncate font-mono">{character.id}</p>
                {character.profile_summary && (
                  <p className="text-sm text-muted-foreground mt-1 leading-relaxed">{character.profile_summary}</p>
                )}
              </div>
            </div>

            {/* Financial Summary — passes pre-fetched data from React Query cache. */}
            <CharacterFinancialSummary
              characterId={characterId}
              characterName={character?.name || ''}
              financial={characterFinancial}
              isLoading={isFinancialLoading}
            />

            {/* Narrative Biography */}
             {(character.backstory || character.background_story) && (
              <div className="bg-card border border-border rounded-2xl p-4 space-y-4">
                {character.backstory && (
                  <div>
                    <p className="text-xs text-primary font-semibold uppercase tracking-wider mb-2">Backstory</p>
                    <p className="text-sm text-muted-foreground leading-relaxed">{character.backstory}</p>
                  </div>
                )}
                {character.background_story && (
                  <div className={character.backstory ? 'pt-3 border-t border-border' : ''}>
                    <p className="text-xs text-primary font-semibold uppercase tracking-wider mb-2">Background</p>
                    <p className="text-sm text-muted-foreground leading-relaxed">{character.background_story}</p>
                  </div>
                )}
              </div>
             )}

            {/* Your Connection card — left: metrics, right: In Their Own Words (feelings) */}
            <div className="bg-card border border-border rounded-2xl p-4">
              <div className="flex items-center justify-between mb-4">
                <p className="text-xs text-primary font-semibold uppercase tracking-wider">Your Connection</p>
                {(() => {
                  const reciprocal = getReciprocal();
                  const settings = userSettings[0];
                  const assignedRole = settings?.user_relatives?.[character?.id];
                  return reciprocal ? (
                    <div className="flex items-center gap-1 text-xs text-pink-400">
                      <Heart className="w-3 h-3 fill-current" />
                      <span className="capitalize text-[10px]">{getRelationshipLabel(assignedRole)} ↔ {getRelationshipLabel(reciprocal)}</span>
                    </div>
                  ) : null;
                })()}
              </div>
              <div className="grid grid-cols-2 gap-4">
                {/* Left: relationship bars */}
                <div className="space-y-3">
                  {[
                    { label: "Respect", value: character.user_respect_level ?? 50 },
                    { label: "Trust", value: character.trust_level ?? 50 },
                    { label: "Friendship", value: character.friendship_level ?? 75 },
                    { label: "Romantic", value: character.romantic_level ?? 0 },
                    { label: "Social Pull", value: character.attraction_level ?? 0 },
                    { label: "Chosen Family", value: character.chosen_family_level ?? 0 },
                    { label: "Jealousy", value: Math.round(((character.relational_jealousy ?? 0) + (character.envy_jealousy ?? 0)) / 2), sublabel: `relational ${character.relational_jealousy ?? 0}% · envy ${character.envy_jealousy ?? 0}%` }
                  ].map(({ label, value, sublabel }) => (
                    <div key={label}>
                      <div className="flex justify-between mb-1">
                        <span className="text-xs font-medium text-foreground">{label}</span>
                        <span className="text-xs text-muted-foreground">{value}%</span>
                      </div>
                      {sublabel && <p className="text-[10px] text-muted-foreground/60 mb-1">{sublabel}</p>}
                      <div className="h-2 bg-secondary rounded-full overflow-hidden">
                        <div className="h-full bg-primary transition-all" style={{ width: `${value}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                {/* Right: In Their Own Words */}
                <div className="border-l border-border pl-4">
                  <p className="text-xs text-primary font-semibold uppercase tracking-wider mb-3">In Their Own Words</p>
                  <CharacterFeelingsCard character={character} onRespectCorrected={refetch} />
                </div>
              </div>
            </div>

            {/* Row 2: Main Identity / Profile Information */}
            <div className="bg-card border border-border rounded-2xl p-4">
              <div className="flex items-center gap-2 mb-4">
                <User className="w-4 h-4 text-primary" />
                <p className="text-xs text-primary font-semibold uppercase tracking-wider">Main Identity</p>
              </div>

              {/* Age is a field of Main Identity itself, beside the other identity facts: the
                  exact age when it is known (a recorded birthday or the character's saved age),
                  the recorded age range when that is all the record holds, and an honest dash
                  when the record carries no age at all. */}
              <div className="mb-4 text-xs">
                <p className="text-muted-foreground uppercase tracking-wider mb-1">Age</p>
                <p className="text-foreground font-medium">{ageLabel || "—"}</p>
              </div>

              <div className="grid grid-cols-5 gap-4 text-xs">
                <div>
                  <p className="text-muted-foreground uppercase tracking-wider mb-1">City</p>
                  <p className="text-foreground font-medium">{character.city || "—"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground uppercase tracking-wider mb-1">State</p>
                  <p className="text-foreground font-medium">{character.state || "—"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground uppercase tracking-wider mb-1">Gender</p>
                  <p className="text-foreground font-medium">{character.gender || "—"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground uppercase tracking-wider mb-1">Ethnicity</p>
                  <p className="text-foreground font-medium">{(character.ethnicities || []).join(", ") || "—"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground uppercase tracking-wider mb-1">Orientation</p>
                  <p className="text-foreground font-medium">{character.sexual_orientation || "—"}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 pt-4 border-t border-border text-xs">
                <div className="space-y-3">
                  <div>
                    <p className="text-muted-foreground uppercase tracking-wider mb-1">Birthday & Zodiac</p>
                    {character.birthday ? (
                      <div className="flex items-center gap-2">
                        <span className="text-foreground font-medium">{format(new Date(character.birthday), "MMM d")}</span>
                        {zodiacData && <span className="text-lg">{zodiacData.emoji}</span>}
                      </div>
                    ) : (
                      <p className="text-muted-foreground italic">Not set</p>
                    )}
                  </div>
                  <HousingStatusField character={character} />
                </div>
                <div>
                  <HomeLocationField character={character} currentUser={currentUser} />
                </div>
              </div>
            </div>
          </div>

        {/* ══ SCROLLABLE COLLAPSIBLE GROUPS ══ */}
        <div className="flex-1 overflow-y-auto">
          {/* ══ GROUP 1: HOW THEY ARE DOING / WHAT SHAPED THEM ══ */}
        <div className="bg-card border-b border-border">
          <div className="px-4 py-2 bg-secondary/30">
            <p className="text-[10px] font-bold uppercase tracking-widest text-primary">How They Are Doing / What Shaped Them</p>
          </div>

          <CollapsibleProfileSection icon={Activity} title="Dashboard">
            <CharacterDashboard character={character} allCharacters={allCharacters} />
          </CollapsibleProfileSection>

          {character.life_status !== "deceased" && (
            <CollapsibleProfileSection icon={BarChart3} title="Life Needs">
              <CharacterNeedsPanel character={character} onRefresh={() => refetch()} />
              <ManualNeedsEditor character={character} />
              <HybridNeedsLockPanel character={character} />
            </CollapsibleProfileSection>
          )}

          <CollapsibleProfileSection icon={BookOpen} title="Life Journal">
            <LifeJournal characterId={characterId} character={character} />
          </CollapsibleProfileSection>

          {character.life_status !== "deceased" && (
            <CollapsibleProfileSection icon={Skull} title="End of Life">
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  End this character's life. You choose the cause and what happens to the character record afterward.
                </p>
                <button
                  onClick={() => setShowDeathModal(true)}
                  className="w-full py-2.5 rounded-xl border border-destructive/40 text-destructive text-sm font-medium hover:bg-destructive/10 transition-colors"
                >
                  Character Death
                </button>
              </div>
            </CollapsibleProfileSection>
          )}

          <CollapsibleProfileSection icon={Baby} title="Pregnancy & Birth">
            <PregnancyPanel character={character} onUpdated={() => refetch()} />
          </CollapsibleProfileSection>

          {/* The car and pet this character actually owns. A scene reads these records —
              nothing is ever assigned automatically. */}
          <CollapsibleProfileSection icon={Car} title="Property / Belongings">
            <BelongingsPanel ownerType="character" ownerId={character.id} ownerEmail={character.owner_email || currentUser?.email} ownerName={character.name} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={AlertCircle} title="What They've Been Through">
            {(() => {
              const memories = character.memories || [];
              const categoryMeta = {
                challenges: { label: "Challenges", color: "text-rose-400", bg: "bg-rose-500/10", border: "border-rose-500/20" },
                positive: { label: "Positive Experiences", color: "text-emerald-400", bg: "bg-emerald-500/10", border: "border-emerald-500/20" },
                growth: { label: "Growth & Resilience", color: "text-blue-400", bg: "bg-blue-500/10", border: "border-blue-500/20" },
              };
              const categorized = { challenges: [], positive: [], growth: [], uncategorized: [] };
              memories.forEach(m => {
                const cat = m.category && categorized[m.category] !== undefined ? m.category : 'uncategorized';
                categorized[cat].push(m);
              });
              const hasAnyCategory = categorized.challenges.length > 0 || categorized.positive.length > 0 || categorized.growth.length > 0;
              return (
                <div className="space-y-4">
                  {memories.length === 0 && (
                    <p className="text-xs text-muted-foreground italic">
                      No experiences recorded yet. Experiences are added through the Edit Emotions &amp; Experiences page or as major life events occur.
                    </p>
                  )}
                  {hasAnyCategory && (
                    <div className="space-y-3">
                      {['challenges', 'positive', 'growth'].map(cat => {
                        const mems = categorized[cat];
                        if (mems.length === 0) return null;
                        const meta = categoryMeta[cat];
                        return (
                          <div key={cat}>
                            <p className={`text-[10px] font-bold uppercase tracking-widest ${meta.color} mb-1.5`}>{meta.label}</p>
                            <div className="flex flex-wrap gap-1.5">
                              {mems.map((m, i) => {
                                const key = `${cat}-${i}`;
                                const isExpanded = expandedMemory === key;
                                const hasDetails = m.description || m.emotional_impact || m.lesson_learned;
                                return (
                                  <div key={i} className="w-full">
                                    <button
                                      onClick={() => hasDetails && setExpandedMemory(isExpanded ? null : key)}
                                      className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${meta.bg} ${meta.color} ${meta.border} ${hasDetails ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                                    >
                                      {m.title}{hasDetails ? ' ›' : ''}
                                    </button>
                                    {isExpanded && hasDetails && (
                                      <div className={`mt-1.5 mb-1 ml-1 p-3 rounded-xl border text-xs space-y-1 ${meta.bg} ${meta.border}`}>
                                        {m.description && <p className="text-foreground/80 leading-relaxed">{m.description}</p>}
                                        {m.emotional_impact && <p className={`${meta.color} mt-1`}><span className="font-medium">Impact: </span>{m.emotional_impact}</p>}
                                        {m.lesson_learned && <p className="text-muted-foreground mt-1"><span className="font-medium">Lesson: </span>{m.lesson_learned}</p>}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {categorized.uncategorized.length > 0 && (
                    <div className={`space-y-3 ${hasAnyCategory ? 'pt-3 border-t border-border' : ''}`}>
                      {hasAnyCategory && <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">Key Memories</p>}
                      {categorized.uncategorized.map((memory, idx) => (
                        <div key={idx} className="pb-3 border-b border-border last:border-b-0">
                          <p className="text-sm font-medium text-foreground">{memory.title}</p>
                          {memory.description && <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{memory.description}</p>}
                          {memory.emotional_impact && <p className="text-xs text-muted-foreground/70 mt-2"><span className="font-medium">Impact:</span> {memory.emotional_impact}</p>}
                          {memory.lesson_learned && <p className="text-xs text-muted-foreground/70 mt-1"><span className="font-medium">Lesson:</span> {memory.lesson_learned}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={GraduationCap} title="Education">
            <CharacterEducationSection character={character} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={AlertCircle} title="Criminal Record">
            <div className="bg-card border border-border rounded-2xl p-4">
              <p className="text-xs text-muted-foreground uppercase tracking-wider mb-3">Criminal Record</p>
              <p className="text-sm text-foreground">{character.criminal_record || "No criminal record"}</p>
            </div>
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={Star} title="Favorites">
            <CharacterFavoritesSection character={character} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={Heart} title="Religion & Faith">
            <CharacterReligionSection character={character} />
          </CollapsibleProfileSection>
        </div>

        {/* ══ GROUP 2: HOW THEY COMMUNICATE ══ */}
        <div className="bg-card border-b border-border">
          <div className="px-4 py-2 bg-secondary/30">
            <p className="text-[10px] font-bold uppercase tracking-widest text-primary">How They Communicate</p>
          </div>

          {character.personality_traits && character.personality_traits.length > 0 && (
            <CollapsibleProfileSection icon={Zap} title="Vibes">
              <div className="flex flex-wrap gap-2">
                {character.personality_traits.map(trait => (
                  <span key={trait} className="px-3 py-1.5 rounded-full bg-primary/10 text-primary text-xs font-medium">
                    {trait}
                  </span>
                ))}
              </div>
            </CollapsibleProfileSection>
          )}

          {character.communication_style && (
            <CollapsibleProfileSection icon={BookOpen} title="How They Talk">
              <p className="text-sm text-foreground leading-relaxed">{character.communication_style}</p>
            </CollapsibleProfileSection>
          )}

          <CollapsibleProfileSection icon={Zap} title="Traits & Quirks">
            <CharacterQuirksPanel character={character} />
          </CollapsibleProfileSection>
        </div>

        {/* ══ GROUP 3: HOW THEIR LIFE FUNCTIONS ══ */}
        <div className="bg-card border-b border-border">
          <div className="px-4 py-2 bg-secondary/30">
            <p className="text-[10px] font-bold uppercase tracking-widest text-primary">How Their Life Functions</p>
          </div>

          <CollapsibleProfileSection icon={Plane} title="Vacation Mode" status={character?.vacation_mode === true ? "On" : "Off"}>
            <VacationModeToggle character={character} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={Briefcase} title="Income Sources">
            <div className="space-y-2">
              {(() => {
                // Build rabbit hole (custom non-physical) jobs from the character's own fields.
                // Physical locations are rendered from `workLocations` below.
                const rhJobs = [];
                // Primary rabbit hole
                if (!character?.occupation_location_id && character?.occupation_location_name && character?.work_details?.is_rabbit_hole) {
                  const wd = character.work_details;
                  let shift = null;
                  if (character.work_start_time && character.work_end_time) {
                    const fmt = (t) => {
                      const [h, m] = t.split(':').map(Number);
                      const period = h >= 12 ? 'pm' : 'am';
                      return `${h % 12 || 12}:${String(m).padStart(2, '0')}${period}`;
                    };
                    const DAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
                    const days = (character.work_days || []).map(d => DAY_LABELS[d]).join('/');
                    shift = `${fmt(character.work_start_time)}–${fmt(character.work_end_time)}${days ? ' · ' + days : ''}`;
                  }
                  rhJobs.push({
                    key: 'rh-primary',
                    name: character.occupation_location_name,
                    jobTitle: wd.job_title || character?.occupation || null,
                    payRate: wd.pay_rate,
                    payType: wd.pay_type,
                    shift,
                  });
                }
                // Additional occupation locations that are rabbit holes
                (character?.additional_occupation_locations || []).forEach((job, idx) => {
                  if (job.is_rabbit_hole && !job.location_id && job.location_name) {
                    rhJobs.push({
                      key: `rh-job-${idx}`,
                      name: job.location_name,
                      jobTitle: job.job_title || null,
                      payRate: job.pay_rate,
                      payType: job.pay_type,
                      shift: null,
                    });
                  }
                });

                const hasNothing = workLocations.length === 0 && rhJobs.length === 0;

                return (
                  <>
                    {hasNothing && (
                      <div className="space-y-2">
                        <p className="text-xs text-muted-foreground italic">No work locations linked yet.</p>
                        <button
                          onClick={async () => {
                            await base44.functions.invoke('syncEmploymentAssignments', {}).catch(() => {});
                            queryClient.invalidateQueries({ queryKey: ['workLocations', characterId] });
                            queryClient.invalidateQueries({ queryKey: ['characters', currentUser?.email] });
                          }}
                          className="text-xs text-primary/70 hover:text-primary underline underline-offset-2 transition-colors"
                        >
                          Sync employment data
                        </button>
                      </div>
                    )}
                    {rhJobs.map((job) => (
                      <div key={job.key} className="flex items-center justify-between text-xs pb-2 border-b border-border last:border-b-0">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <Briefcase className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                          <div className="min-w-0">
                            <span className="text-foreground font-medium truncate block">{job.name}</span>
                            {job.jobTitle && <span className="text-muted-foreground/70 truncate block">{job.jobTitle}</span>}
                            {job.shift && <span className="text-muted-foreground/50 truncate block">{job.shift}</span>}
                          </div>
                        </div>
                        {job.payRate != null && (
                          <div className="text-right flex-shrink-0 ml-2 font-semibold text-green-300">
                            ${Number(job.payRate).toFixed(2)} {job.payType === 'hourly' ? '/hr' : job.payType === 'annual' || job.payType === 'salary' ? '/yr' : job.payType === 'monthly' ? '/mo' : job.payType === 'weekly' ? '/wk' : job.payType ? `/${job.payType}` : ''}
                          </div>
                        )}
                      </div>
                    ))}
                    {workLocations.map((loc) => {
                      const payRate = loc.worker_pay_rates?.[characterId];
                      const payType = loc.worker_pay_type?.[characterId];
                      // The income source is the actual employer — the configured business inside
                      // the property when one already employs this character, otherwise the
                      // location itself. The physical location is secondary information.
                      const employer = resolveEmployerIdentity(loc, characterId);
                      // Fallback: if location has no worker_job_titles entry for this character,
                      // use the character's own occupation field (set when occupation_location_id is assigned).
                      // This covers the case where a character is linked to a location via occupation_location_id
                      // but the location was never updated with worker dict entries.
                      const jobTitle = loc.worker_job_titles?.[characterId] || character?.occupation || null;
                      const shift = getWorkShift(loc.id);
                      return (
                        <div key={loc.id} className="flex items-center justify-between text-xs pb-2 border-b border-border last:border-b-0">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <Briefcase className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />
                            <div className="min-w-0">
                              <span className="text-foreground font-medium truncate block">{employer?.employer_name || loc.name}</span>
                              {jobTitle && <span className="text-muted-foreground/70 truncate block">{jobTitle}</span>}
                              {employer?.shows_location && <span className="text-muted-foreground/40 truncate block">Location: {employer.location_name}</span>}
                              {shift && <span className="text-muted-foreground/50 truncate block">{shift}</span>}
                            </div>
                          </div>
                          {payRate != null && (
                            <div className="text-right flex-shrink-0 ml-2 font-semibold text-green-300">
                              ${Number(payRate).toFixed(2)} {payType === 'hourly' ? '/hr' : payType === 'annual' || payType === 'salary' ? '/yr' : payType === 'monthly' ? '/mo' : payType === 'weekly' ? '/wk' : payType ? `/${payType}` : ''}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </>
                );
              })()}
            </div>
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={HomeIcon} title="Businesses / Properties">
            <CharacterBusinessesPanel characterId={characterId} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={BarChart3} title="Monthly Expenses">
            <CharacterExpenseManager characterId={characterId} readOnly={false} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={BarChart3} title="Monthly Statement">
            <MonthlyStatementPanel characterId={characterId} />
          </CollapsibleProfileSection>
        </div>

        {/* ══ GROUP 4: HOW THEY PRESENT THEMSELVES ══ */}
        <div className="bg-card border-b border-border">
          <div className="px-4 py-2 bg-secondary/30">
            <p className="text-[10px] font-bold uppercase tracking-widest text-primary">How They Present Themselves</p>
          </div>

          <CollapsibleProfileSection icon={Shirt} title="Appearance Lock">
            <AppearanceLockEditor character={character} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={Camera} title="Appearance (Image Generation)">
            <AppearanceAgeField character={character} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={Shirt} title="Character Closet">
            <CharacterClosetPanel character={character} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={User} title="What They Call You">
            <NicknameForUserField character={character} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={BookOpen} title="Aliases / Also Known As">
            <CharacterAliasEditor character={character} />
          </CollapsibleProfileSection>
        </div>

        {/* ══ GROUP 5: EMOTIONAL & SOCIAL WORLD ══ */}
        <div className="bg-card border-b border-border">
          <div className="px-4 py-2 bg-secondary/30">
            <p className="text-[10px] font-bold uppercase tracking-widest text-primary">Emotional & Social World</p>
          </div>

          {(character.personality_summary || character.emotional_baggage || character.current_situation || character.upset_reaction || character.emotional_triggers_high?.length > 0 || character.emotional_triggers_medium?.length > 0 || character.emotional_triggers_deep?.length > 0) && (
            <CollapsibleProfileSection icon={Heart} title="Emotional Profile">
              <div className="space-y-4">
                {character.personality_summary && (
                  <div>
                    <p className="text-xs font-medium text-foreground mb-1">Personality Summary</p>
                    <p className="text-sm text-muted-foreground leading-relaxed">{character.personality_summary}</p>
                  </div>
                )}
                {character.current_situation && (
                  <div className={character.personality_summary ? 'pt-3 border-t border-border' : ''}>
                    <p className="text-xs font-medium text-foreground mb-1">Current Situation</p>
                    <p className="text-sm text-muted-foreground leading-relaxed">{character.current_situation}</p>
                  </div>
                )}
                {character.emotional_baggage && (
                  <div className={character.personality_summary || character.current_situation ? 'pt-3 border-t border-border' : ''}>
                    <p className="text-xs font-medium text-foreground mb-1">What They Carry</p>
                    <p className="text-sm text-muted-foreground leading-relaxed">{character.emotional_baggage}</p>
                  </div>
                )}
                {character.upset_reaction && (
                  <div className={character.personality_summary || character.current_situation || character.emotional_baggage ? 'pt-3 border-t border-border' : ''}>
                    <p className="text-xs font-medium text-foreground mb-1">When They're Upset</p>
                    <p className="text-sm text-muted-foreground leading-relaxed">{character.upset_reaction}</p>
                  </div>
                )}
                {character.emotional_triggers_high?.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-rose-400 mb-1.5">High Triggers</p>
                    <div className="flex flex-wrap gap-1.5">
                      {character.emotional_triggers_high.map((t, i) => (
                        <span key={i} className="px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-400 text-xs border border-rose-500/20">{t}</span>
                      ))}
                    </div>
                  </div>
                )}
                {character.emotional_triggers_medium?.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-amber-400 mb-1.5">Medium Triggers</p>
                    <div className="flex flex-wrap gap-1.5">
                      {character.emotional_triggers_medium.map((t, i) => (
                        <span key={i} className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400 text-xs border border-amber-500/20">{t}</span>
                      ))}
                    </div>
                  </div>
                )}
                {character.emotional_triggers_deep?.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-blue-400 mb-1.5">Deep Triggers</p>
                    <div className="flex flex-wrap gap-1.5">
                      {character.emotional_triggers_deep.map((t, i) => (
                        <span key={i} className="px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-400 text-xs border border-blue-500/20">{t}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </CollapsibleProfileSection>
          )}

          <CollapsibleProfileSection icon={Users} title="Family">
            <FamilyEditor character={character} readOnly={false} allCharacters={allCharacters} avatarLookupCharacters={avatarLookupCharacters} currentUser={currentUser} userSettings={userSettings[0]} />
          </CollapsibleProfileSection>

          {character.family_history && (
            <CollapsibleProfileSection icon={BookOpen} title="Family History">
              <p className="text-sm text-muted-foreground leading-relaxed">{character.family_history}</p>
            </CollapsibleProfileSection>
          )}

          <CollapsibleProfileSection icon={Users} title="Characters They Know">
            <div className="space-y-4">
              {(character.fictional_relationships || [])
                .filter(r => {
                  if (!r.related_character_id) return false;
                  const lc = avatarLookupCharacters.find(c => c.id === r.related_character_id);
                  if (!lc) return false;
                  // Show ONLY active playable characters in this high-intensity metrics list
                  return lc.character_type === "active_created_character";
                })
                .map((rel, idx) => {
                  const linkedChar = avatarLookupCharacters.find(c => c.id === rel.related_character_id);
                  return (
                    <div key={idx} className="pb-4 border-b border-border last:border-b-0">
                      <div className="flex items-center gap-3 mb-3">
                        {linkedChar && (
                          <CharacterAvatar
                            character={{ ...linkedChar, avatar_url: resolveAvatar(linkedChar) }}
                            size="md"
                          />
                        )}
                        <div>
                          <p className="text-sm font-medium text-foreground">{rel.person_name}</p>
                          <p className="text-xs text-primary font-medium capitalize">{relationshipDesignation(rel)}</p>
                        </div>
                      </div>
                      {rel.description && (
                        <p className="text-xs text-muted-foreground mb-3 leading-relaxed">{rel.description}</p>
                      )}
                      <div className="space-y-2">
                        {[
                          { label: "Respect", value: rel.user_respect_level ?? 50 },
                          { label: "Friendship", value: rel.friendship_level ?? 75 },
                          { label: "Romantic", value: rel.romantic_level ?? 0 },
                          { label: "Social Pull", value: rel.attraction_level ?? 0 },
                          { label: "Chosen Family", value: rel.chosen_family_level ?? 0 }
                        ].map(({ label, value }) => (
                          <div key={label}>
                            <div className="flex justify-between mb-1">
                              <span className="text-xs font-medium text-foreground">{label}</span>
                              <span className="text-xs text-muted-foreground">{value}%</span>
                            </div>
                            <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
                              <div className="h-full bg-primary transition-all" style={{ width: `${value}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
            </div>
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={Ghost} title="People In Their World">
            <div className="space-y-4">
              <AddPeopleInTheirWorldPanel character={character} onSuccess={() => refetch()} />

              {(() => {
                // Live user avatar — canonical source is User Profile + UserSettings, NOT the cached entry.
                // rel.avatar_url / rel.photo_url on user-participant entries are display caches only.
                const liveUserAvatarUrl =
                  currentUser?.generated_avatar_urls?.[0]
                  || currentUser?.avatar_url
                  || null;
                const ownFamilyNames = new Set((character.family_members || []).map(m => m.name?.toLowerCase()));
                const worldRels = (character.fictional_relationships || []).filter(r => {
                  if (ownFamilyNames.has(r.person_name?.toLowerCase())) return false;
                  // User-participant entries: participant_type:"user" with null related_character_id — always show
                  if (r.participant_type === 'user' || r._is_user) return true;
                  if (!r.related_character_id) return true;
                  const linked = avatarLookupCharacters.find(c => c.id === r.related_character_id);
                  if (!linked) return true;
                  // Only active playable characters go in "Characters They Know" — everyone else (including npc_world_service) stays here
                  return linked.character_type !== "active_created_character";
                });
                const seen = new Set();
                const deduped = worldRels.filter(r => {
                  const key = r.person_name?.toLowerCase();
                  if (seen.has(key)) return false;
                  seen.add(key);
                  return true;
                });
                return deduped.length > 0 ? (
                  <div className="space-y-5">
                    {deduped.map((rel, idx) => {
                      // USER-PARTICIPANT: resolve avatar from live User Profile, not the cached entry.
                      const isUserParticipant = rel.participant_type === 'user' || rel._is_user === true;
                      // The entry's own stored avatar first, then the linked character's
                      // established avatar — including a character on another account.
                      const displayAvatarUrl = isUserParticipant
                        ? liveUserAvatarUrl
                        : (rel.avatar_url
                          || rel.photo_url
                          || characterAvatarUrl(avatarLookupCharacters.find(c => c.id === rel.related_character_id))
                          || resolveAvatar(rel)
                          || null);
                      return (
                      <div key={idx} className="pb-5 border-b border-border last:border-b-0 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            onClick={() => { if (!displayAvatarUrl) return; setLightboxForAvatar(false); setLightboxSrc(displayAvatarUrl); }}
                            className={displayAvatarUrl ? "cursor-pointer" : "cursor-default"}
                          >
                            <div className="flex items-center gap-3">
                              {displayAvatarUrl ? (
                                <div className="relative group">
                                  <img src={displayAvatarUrl} alt={rel.person_name} className="w-10 h-10 rounded-full object-cover flex-shrink-0" />
                                  <div className="absolute inset-0 rounded-full bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                    <ZoomIn className="w-4 h-4 text-white" />
                                  </div>
                                </div>
                              ) : (
                                <div className="w-10 h-10 rounded-full bg-primary/15 flex items-center justify-center flex-shrink-0">
                                  <span className="text-xs font-semibold text-primary">{rel.person_name?.[0]?.toUpperCase() || "?"}</span>
                                </div>
                              )}
                              <div>
                                <p className="text-sm font-semibold text-foreground">{rel.person_name}</p>
                                <p className="text-xs text-primary font-medium capitalize">
                                  {relationshipDesignation(rel)}
                                  {isUserParticipant && <span className="ml-1.5 text-pink-400 text-[10px] border border-pink-400/30 rounded px-1 py-0.5">You</span>}
                                </p>
                              </div>
                            </div>
                          </button>
                        </div>
                        {rel.description && (
                          <div>
                            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Who they are</p>
                            <p className="text-xs text-foreground leading-relaxed">{rel.description}</p>
                          </div>
                        )}
                      </div>
                    );
                    })}
                  </div>
                ) : null;
              })()}

              {(() => {
                const groupKeywords = ['class', 'group', 'people', 'team', 'meeting', 'event', 'program', 'session', 'training', 'workshop'];
                const filtered = (character.transient_encounters || []).filter(enc => {
                  const desc = (enc.description || '').toLowerCase();
                  const ctx = (enc.context || '').toLowerCase();
                  return !groupKeywords.some(kw => desc.includes(kw) || ctx.includes(kw));
                });
                return filtered.length > 0 ? (
                  <div className="space-y-3 pt-4 border-t border-border">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Chance Encounters</p>
                    <div className="space-y-3">
                      {filtered.slice(0, 3).map((enc, idx) => (
                        <div key={idx} className="pb-2 border-b border-border/50 last:border-b-0">
                          <p className="text-xs text-foreground">{enc.description}</p>
                          {enc.context && (
                            <p className="text-xs text-muted-foreground/70">at {enc.context}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null;
              })()}
            </div>
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={Globe} title="Public Relations">
            <PublicRelationsSection character={character} />
          </CollapsibleProfileSection>

          <CollapsibleProfileSection icon={BookMarked} title="Novels">
            <NovelLibrary
              character={character}
              characters={allCharacters}
              currentUser={currentUser}
              worldName={userSettings[0]?.fictional_world_name || currentUser?.full_name || ""}
            />
          </CollapsibleProfileSection>
        </div>
        </div>
      </div>



      {/* Outfit Sharing Modal */}
      <AnimatePresence>
        {showOutfitSharer && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-black/40 flex items-end"
            onClick={() => setShowOutfitSharer(false)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              className="w-full bg-card border-t border-border rounded-t-2xl max-h-96 overflow-y-auto p-6"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold text-foreground">Pick an outfit to share</h3>
                <button onClick={() => setShowOutfitSharer(false)} className="text-muted-foreground hover:text-foreground">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {!userSettings[0]?.user_closet || userSettings[0].user_closet.length === 0 ? (
                <p className="text-sm text-muted-foreground italic">No outfits in your closet yet.</p>
              ) : (
                <div className="space-y-2">
                  {userSettings[0].user_closet
                    .filter(item => item.type === "outfit" || (item.outfit_id && !item.piece_id))
                    .map((outfit, idx) => (
                      <button
                        key={outfit.outfit_id || idx}
                        onClick={async () => {
                          try {
                            await base44.entities.Message.create({
                              conversation_id: "shared",
                              sender_type: "user",
                              content: `Check out this outfit: ${outfit.label}`,
                              timestamp: new Date().toISOString(),
                            });
                            await base44.entities.Character.update(character.id, {
                              fictional_relationships: (character.fictional_relationships || []).map(r =>
                                r.person_name === character.name
                                  ? { ...r, _shared_outfit: outfit }
                                  : r
                              ),
                            });
                            setShowOutfitSharer(false);
                          } catch (e) {
                            console.error("Share failed:", e);
                          }
                        }}
                        className="w-full p-3 rounded-lg bg-secondary hover:bg-secondary/80 transition-colors text-left"
                      >
                        <p className="text-sm font-medium text-foreground">{outfit.label}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{outfit.category}</p>
                      </button>
                    ))}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Duplicate Character — the copy is a new, independently editable character with
          its own name; the original record is never modified. */}
      <div className="px-4 pb-6">
        <button
          onClick={async () => {
            if (!character || duplicating) return;
            setDuplicating(true);
            try {
              const me = await base44.auth.me();
              const roster = await base44.entities.Character.filter({ owner_email: me.email }, null, 200).catch(() => []);
              const payload = buildDuplicatePayload(character, {
                ownerEmail: me.email,
                existingNames: (roster || []).map((c) => c.name),
              });
              const created = await base44.entities.Character.create(payload);
              queryClient.invalidateQueries({ queryKey: ["character"] });
              navigate(`/profile/${created.id}`);
            } catch (err) {
              console.error("Duplicate character failed:", err);
              setDuplicating(false);
            }
          }}
          disabled={duplicating || !character}
          className="w-full flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-3 text-sm font-medium text-foreground hover:bg-secondary disabled:opacity-60 transition-colors"
        >
          {duplicating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4 text-primary" />}
          {duplicating ? "Duplicating…" : "Duplicate Character"}
        </button>
      </div>

      <BottomNav />

      {promotingNPC && character && (
        <NPCPromotionModal
          npcData={promotingNPC.rel}
          sourceCharacter={promotingNPC.sourceCharacter}
          onComplete={handleNPCPromotionComplete}
          onCancel={() => setPromotingNPC(null)}
        />
      )}
    </div>
  );
}