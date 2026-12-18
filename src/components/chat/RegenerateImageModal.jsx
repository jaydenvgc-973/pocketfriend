import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { resolveAvatar } from "@/lib/avatarRegistry";
import { motion, AnimatePresence } from "framer-motion";
import { X, AlertTriangle, UserX, ThumbsDown, Loader2, PenLine, MapPin, Users, Check, RefreshCw, AlertCircle, Compass } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { sortCharactersByManageListHierarchy } from "@/lib/characterListSorting";
import { registerForegroundTask, FOREGROUND_TASKS } from "@/lib/foregroundPriority";
import { validateZoneImages } from "@/lib/imageFormatValidator";
import { resolveKnownCrossAccountCharacters } from "@/lib/knownCrossAccountCharacters";
import { loadCrossAccountContacts } from "@/lib/imageShareCharacters";

function getInitial(name) { return name?.[0]?.toUpperCase() || '?'; }

const REASONS = [
  {
    id: "flawed",
    icon: AlertTriangle,
    label: "Image is flawed",
    description: "Major failure — body morphing, wrong room layout, furniture glitches, texture errors, or both environment and character corrupted. Full maximum-fidelity re-render.",
    color: "text-amber-400",
    bg: "bg-amber-500/10 border-amber-500/30 hover:border-amber-500/60",
  },
  {
    id: "no_avatar",
    icon: UserX,
    label: "Doesn't look like them",
    description: "Same scene, stronger character likeness. Zone from original image is preserved.",
    color: "text-blue-400",
    bg: "bg-blue-500/10 border-blue-500/30 hover:border-blue-500/60",
  },
  {
    id: "wrong_location",
    icon: MapPin,
    label: "Location is incorrect",
    description: "Pick the correct location and zone to use as the background",
    color: "text-emerald-400",
    bg: "bg-emerald-500/10 border-emerald-500/30 hover:border-emerald-500/60",
  },
  {
    id: "characters_and_location",
    icon: Users,
    label: "Characters & Location both wrong",
    description: "Fix who's in the image AND change the location/zone",
    color: "text-violet-400",
    bg: "bg-violet-500/10 border-violet-500/30 hover:border-violet-500/60",
  },
  {
    id: "dont_like",
    icon: ThumbsDown,
    label: "Don't like it",
    description: "Edit the original scene prompt and regenerate",
    color: "text-muted-foreground",
    bg: "bg-secondary border-border hover:border-primary/40",
  },
  {
    id: "custom_prompt",
    icon: PenLine,
    label: "Use my own prompt",
    description: "Write a fully custom prompt",
    color: "text-primary",
    bg: "bg-primary/10 border-primary/30 hover:border-primary/60",
  },
];

/**
 * parseMediaGridSubjects
 *
 * Parses bracket-tagged subject roles from a Media Grid prompt.
 * Only names explicitly tagged as [user] or [character] are valid image subjects.
 * All other names from surrounding app data (relationships, history, etc.) are ignored.
 *
 * Returns:
 *   { userSubjects: string[], characterSubjects: string[], allTaggedNames: Set<string> }
 *
 * Example prompt: "[user] Jayden and [character] Ethan at Central Park"
 *   → userSubjects: ["Jayden"]
 *   → characterSubjects: ["Ethan"]
 *   → allTaggedNames: Set { "jayden", "ethan" }
 */
function parseMediaGridSubjects(prompt) {
  if (!prompt) return { userSubjects: [], characterSubjects: [], allTaggedNames: new Set() };

  const userSubjects = [];
  const characterSubjects = [];

  // Match [user] <Name> — capture the word(s) after the tag up to "and", comma, "at", or end
  const userPattern = /\[user\]\s+([A-Za-z][A-Za-z\s'-]{0,30}?)(?=\s+and\b|\s*,|\s+at\b|\s+in\b|$)/gi;
  let m;
  while ((m = userPattern.exec(prompt)) !== null) {
    const name = m[1].trim();
    if (name) userSubjects.push(name);
  }

  // Match [character] <Name>
  const charPattern = /\[character\]\s+([A-Za-z][A-Za-z\s'-]{0,30}?)(?=\s+and\b|\s*,|\s+at\b|\s+in\b|$)/gi;
  while ((m = charPattern.exec(prompt)) !== null) {
    const name = m[1].trim();
    if (name) characterSubjects.push(name);
  }

  const allTaggedNames = new Set([
    ...userSubjects.map(n => n.toLowerCase()),
    ...characterSubjects.map(n => n.toLowerCase()),
  ]);

  return { userSubjects, characterSubjects, allTaggedNames };
}

export default function RegenerateImageModal({ isOpen, onClose, onSelect, isRegenerating, error, originalPrompt, generationContext, isCorruptedContext = false }) {
  const [editPrompt, setEditPrompt] = useState("");
  const [showPromptInput, setShowPromptInput] = useState(false);
  const [promptMode, setPromptMode] = useState(null); // 'dont_like' | 'custom_prompt'
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [locations, setLocations] = useState([]);
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [selectedZone, setSelectedZone] = useState(null);
  const [loadingLocations, setLoadingLocations] = useState(false);

  // Subject picker for "Doesn't look like them" / combined flow
  const [showSubjectPicker, setShowSubjectPicker] = useState(false);
  const [allCharacters, setAllCharacters] = useState([]);
  const [loadingCharacters, setLoadingCharacters] = useState(false);
  const [rosterLoadStatus, setRosterLoadStatus] = useState('idle'); // 'idle'|'loading'|'fresh'|'error'
  // Characters belonging to OTHER accounts, known through the existing contact graph.
  // Same eligible set the Media Grid generator offers — shown below your own characters.
  const [crossAccountCharacters, setCrossAccountCharacters] = useState([]);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState([]);
  const [userEmail, setUserEmail] = useState(null);
  // Ref so openSubjectPicker always has the email even if state hasn't propagated yet
  const userEmailRef = useRef(null);
  // Diagnostics for the failure panel
  const [rosterDiagnostics, setRosterDiagnostics] = useState(null);
  // User settings — fetched when subject picker opens to get avatar + reference images
  const [userSettings, setUserSettings] = useState(null);
  // Combined mode: after subject picker, continue to location picker
  const [combinedMode, setCombinedMode] = useState(false);
  // Pending subject selection from combined flow — held until location is confirmed
  const [pendingSubjectSelection, setPendingSubjectSelection] = useState(null);
  // Rabbit hole / custom off-screen location input
  const [rabbitHoleMode, setRabbitHoleMode] = useState(false);
  const [customLocationName, setCustomLocationName] = useState("");

  // ── PROMPT-DERIVED IDENTITY ────────────────────────────────────────────────
  // Parse [CHARACTER] Name or [CHARACTER] FirstName from prompt as authoritative subject identity.
  // This is a first-class identity source — survives roster failure.
  // Returns { name: string|null, token: string|null }
  const parsedPromptIdentity = (() => {
    const src = originalPrompt || generationContext?.scene_prompt || generationContext?.prompt || '';
    if (!src) return { name: null, token: null, participants: [] };
    // Every person the prompt itself declares, from its Name Reference Key:
    //   "Ethan" = Ethan Thompson (Character ID: 69c0…) — use their visual identity references
    // This is what the image actually depicts, so it is read first and it names ALL of them —
    // never one of them. A character and the user together are two subjects, not one.
    const participants = [...src.matchAll(/"([^"]+)"\s*=\s*([^()\n]+?)\s*\((?:[A-Za-z ]{0,12})ID:\s*([a-f0-9]{16,})\)/gi)]
      .map(mt => ({ alias: mt[1].trim(), name: mt[2].trim(), id: mt[3] }));
    // Match [CHARACTER] Name — capture multi-word name up to comma/period/end
    const m = src.match(/^\[CHARACTER\]\s+([A-Za-z][A-Za-z\s'-]{1,40}?)(?:\s*[,.]|$|\s+(?:sitting|standing|lying|in |at |on |with |looking|wearing|shirtless|groggy|smiling|holding|walking|running|leaning|facing|near|by ))/i);
    if (m) return { name: m[1].trim(), token: '[CHARACTER]', participants };
    // Fallback: any [CHARACTER] at start of prompt
    const m2 = src.match(/^\[CHARACTER\]\s+(\S+(?:\s+\S+)?)/i);
    if (m2) return { name: m2[1].trim(), token: '[CHARACTER]', participants };
    return { name: null, token: null, participants };
  })();

  useEffect(() => {
    base44.auth.me().then(u => {
      if (u?.email) {
        userEmailRef.current = u.email;
        setUserEmail(u.email);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setShowPromptInput(false);
      setEditPrompt("");
      setPromptMode(null);
      setShowLocationPicker(false);
      setSelectedLocation(null);
      setSelectedZone(null);
      setShowSubjectPicker(false);
      setSelectedSubjectIds([]);
      setCrossAccountCharacters([]);
      setRosterDiagnostics(null);
      setCombinedMode(false);
      setPendingSubjectSelection(null);
      setRabbitHoleMode(false);
      setCustomLocationName("");
    }
  }, [isOpen]);

  // Re-sync editPrompt if originalPrompt changes while modal is open in dont_like mode
  useEffect(() => {
    if (isOpen && promptMode === "dont_like") {
      setEditPrompt(originalPrompt || "");
    }
  }, [originalPrompt, promptMode, isOpen]);

  // Pre-select subjects from generation_context AND from bracket-tagged prompt roles.
  // [user] subjects → always pre-select __user__ (never search Character records)
  // [character] subjects → match by ID from context first, then by name in roster
  const applyPreSelection = (roster) => {
    const ctx = generationContext || {};
    const preSelected = new Set();

    // ── Step 1: Parse bracket-tagged roles from the source prompt ────────────
    const { userSubjects, characterSubjects } = parseMediaGridSubjects(originalPrompt || '');

    // [user] tagged → always maps to __user__, never Character lookup
    if (userSubjects.length > 0) {
      preSelected.add('__user__');
    }

    // [character] tagged → resolve by name in roster
    characterSubjects.forEach(name => {
      const nameLower = name.toLowerCase();
      const match = roster.find(r =>
        !r.is_user &&
        (r.name?.toLowerCase() === nameLower ||
         r.name?.toLowerCase().startsWith(nameLower) ||
         nameLower.startsWith(r.name?.toLowerCase() || '~~~'))
      );
      if (match) preSelected.add(match.id);
    });

    // ── Step 2: Also apply generation_context IDs as fallback ────────────────
    if (ctx.subjects?.length > 0) {
      ctx.subjects.forEach(s => {
        if (s.subject_type === 'user' || s.subject_id === '__user__') {
          preSelected.add('__user__');
        } else if (s.subject_id) {
          // Only pre-select if the ID exists in the account-scoped roster
          const entry = roster.find(r => r.id === s.subject_id);
          if (entry) preSelected.add(entry.id);
        }
      });
    } else if (ctx.character_id && characterSubjects.length === 0) {
      // Legacy single-character context — only apply if ID is in the account-scoped roster
      const entry = roster.find(r => r.id === ctx.character_id);
      if (entry) preSelected.add(entry.id);
    }
    if (ctx.subject_type === 'user' || ctx.isUserSubject) {
      preSelected.add('__user__');
    }

    setSelectedSubjectIds(preSelected.size > 0 ? Array.from(preSelected) : []);
  };

  // Load character list for subject picker.
  // SOURCE OF TRUTH: Direct account-scoped Character.filter({ owner_email: email }) query only.
  // No unified roster. No cache seeding from any external source. No cross-account fallback.
  // The user entry is built from UserSettings (owner_email-scoped) only.
  const openSubjectPicker = () => {
    setShowSubjectPicker(true);
    setRosterDiagnostics(null);

    const email = userEmailRef.current || userEmail;

    if (!email) {
      setRosterLoadStatus('error');
      setRosterDiagnostics({ email: null, error: 'email_not_resolved' });
      return;
    }

    setLoadingCharacters(true);
    setRosterLoadStatus('loading');

    // Register foreground task — background systems yield while user is picking subjects
    const releaseForeground = registerForegroundTask(FOREGROUND_TASKS.MEDIA_GRID, 'high');

    // Fetch user entity (for avatar/reference images), user settings (for world name), and characters in parallel.
    // User entity is the authoritative source for reference images; UserSettings holds the world name.
    Promise.all([
      base44.auth.me().catch(() => null),
      base44.entities.UserSettings.filter({ owner_email: email }).catch(() => []),
      base44.entities.Character.filter(
        { owner_email: email },
        '-created_date',
        200
      ).catch(() => []),
    ]).then(([userEntity, settingsList, chars]) => {
      const settings = settingsList?.[0] || null;
      setUserSettings(settings);

      // Filter to live characters only — never show deleted/merged
      const liveChars = chars.filter(c =>
        c.status !== 'deleted' && c.status !== 'soft_deleted' && c.status !== 'merged'
      );

      // Build user entry — AVATAR AUTHORITY: the current avatar is the only identity
      // reference. Uploaded reference photos exist to create it and are never sent.
      const userGenAvatars = (userEntity?.generated_avatar_urls || []).filter(Boolean);
      let userAvatarUrl = userGenAvatars[0] || userEntity?.avatar_url || null;
      let userAvatarSource = 'placeholder';
      if (userGenAvatars[0]) userAvatarSource = 'user_entity_generated_avatar';
      else if (userEntity?.avatar_url) userAvatarSource = 'user_profile_avatar';
      else if (settings?.generated_avatar_urls?.[0]) {
        userAvatarUrl = settings.generated_avatar_urls[0];
        userAvatarSource = 'user_settings_fallback';
      }
      console.log(`[RegenerateModal] user_picker_avatar_source=${userAvatarSource} has_url=${!!userAvatarUrl}`);

      const userWorldName = settings?.fictional_world_name || email.split('@')[0] || 'Me';
      const userEntry = {
        id: '__user__',
        canonical_person_id: '__user__',
        name: userWorldName,
        world_name: userWorldName,
        avatar_url: userAvatarUrl,
        reference_image_urls: userAvatarUrl ? [userAvatarUrl] : [],
        is_user: true,
        owner_email: email,
      };

      // ORDER ONLY: user entry stays first, then canonical ManageCharacterList hierarchy
      // (active_created → npc_fictitious → npc_family → untyped/test → moved_away),
      // alphabetical within each group. Roster composition (liveChars) unchanged.
      const roster = [userEntry, ...sortCharactersByManageListHierarchy(liveChars)];

      setAllCharacters(roster);
      setRosterLoadStatus('fresh');
      applyPreSelection(roster);

      // ── CROSS-ACCOUNT CHARACTERS ───────────────────────────────────────────
      // The same eligible set the Media Grid generator offers: characters on other
      // accounts already known to this image's character through the existing
      // contact graph. Loaded separately so the account-scoped roster is unchanged.
      const originId = generationContext?.character_id ||
        (generationContext?.subjects || []).find(s => s.subject_type !== 'user' && s.subject_id)?.subject_id ||
        null;
      if (originId || liveChars.length > 0) {
        Promise.resolve(
          originId
            ? base44.entities.Character.get(originId).catch(() => null)
            : null
        )
          .then(origin => {
            if (origin) {
              return resolveKnownCrossAccountCharacters({
                originCharacter: origin,
                user: { email, id: userEntity?.id },
              });
            }
            // Origin character is on another account (not readable here) — use the
            // same contact graph across this account's own characters.
            return loadCrossAccountContacts({
              characterRecords: liveChars,
              ownerEmail: email,
              excludeIds: liveChars.map(c => c.id),
            });
          })
          .then(list => {
            if (!list || list.length === 0) return;
            setCrossAccountCharacters(list);
            // Pre-select a cross-account subject already recorded on this image
            const ctxIds = (generationContext?.subjects || []).map(s => s.subject_id).filter(Boolean);
            const preCross = list.filter(c => ctxIds.includes(c.id)).map(c => c.id);
            if (preCross.length > 0) {
              setSelectedSubjectIds(prev => [...new Set([...prev, ...preCross])]);
            }
          })
          .catch(() => {});
      }

      setRosterDiagnostics({
        email,
        characterCount: liveChars.length,
        source: 'direct_account_query',
        loadedAt: new Date().toISOString(),
      });
    }).catch(err => {
      console.error('[RegenerateModal] Character load failed:', err?.message);
      setRosterLoadStatus('error');
      setRosterDiagnostics({ email, error: err?.message });
    }).finally(() => {
      setLoadingCharacters(false);
      releaseForeground();
    });
  };

  const handleRosterRetry = () => {
    setAllCharacters([]);
    setRosterLoadStatus('idle');
    openSubjectPicker();
  };

  const toggleSubject = (id) => {
    setSelectedSubjectIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleConfirmSubjectPicker = () => {
    const hasUser = selectedSubjectIds.includes('__user__');
    const charIds = selectedSubjectIds.filter(id => id !== '__user__');

    // AVATAR AUTHORITY: the picker's avatar is the only identity reference sent.
    // Reference photos and stored original-generation refs are never used.
    let userRefImages = [];
    if (hasUser) {
      const userEntry = allCharacters.find(c => c.is_user);
      userRefImages = [userEntry?.avatar_url].filter(Boolean).slice(0, 1);
    }

    const userName = allCharacters.find(c => c.is_user)?.world_name ||
      allCharacters.find(c => c.is_user)?.name ||
      null;

    const subjectPayload = {
      intendedSubjectIds: charIds,
      includeUser: hasUser,
      userRefImages: hasUser ? userRefImages : null,
      userName: hasUser ? userName : null,
    };

    if (combinedMode) {
      // Combined flow: stash subject selection, move to location picker
      setPendingSubjectSelection(subjectPayload);
      setShowSubjectPicker(false);
      setShowLocationPicker(true);
      setLoadingLocations(true);
      const tryFetch = () => base44.functions.invoke('fetchAllLocationsForUser', {}).then(res => {
        const locs = res?.data?.locations || res?.locations || [];
        setLocations(locs);
      });
      tryFetch().catch(err => {
        const is429 = err?.message?.includes('429') || err?.message?.includes('rate limit');
        if (is429) return new Promise(r => setTimeout(r, 3000)).then(tryFetch).catch(() => setLocations([]));
        setLocations([]);
      }).finally(() => setLoadingLocations(false));
    } else {
      // "Doesn't look like them" — use zone from original generation_context automatically
      // so the scene background is preserved when only character likeness is the issue.
      const ctxLocationId = generationContext?.location_id || generationContext?.locationId || null;
      const ctxZoneName = generationContext?.zone_name || generationContext?.zoneName || null;
      const ctxLocationImages = generationContext?.location_reference_images ||
        generationContext?.locationReferenceImages || null;
      const ctxLocationName = generationContext?.location_name || generationContext?.locationName || null;

      console.log(`[RegenerateModal] no_avatar — preserving zone from ctx: location=${ctxLocationId} zone=${ctxZoneName} refs=${ctxLocationImages?.length ?? 0}`);

      onSelect('no_avatar', null, ctxLocationId, ctxZoneName, ctxLocationImages, ctxLocationName, subjectPayload);
      setShowSubjectPicker(false);
    }
  };

  const handleSelect = (id) => {
   if (id === "no_avatar") {
     setCombinedMode(false);
     openSubjectPicker();
     return;
   }
   if (id === "characters_and_location") {
     setCombinedMode(true);
     openSubjectPicker();
     return;
   }
   if (id === "wrong_location") {
     setShowLocationPicker(true);
     setLoadingLocations(true);
     const tryFetch = () => base44.functions.invoke('fetchAllLocationsForUser', {}).then(res => {
       const locs = res?.data?.locations || res?.locations || [];
       console.log(`[RegenerateModal] Fetched ${locs.length} locations`);
       setLocations(locs);
     });
     tryFetch().catch(err => {
       console.error(`[RegenerateModal] fetchAllLocationsForUser error:`, err?.message);
       const is429 = err?.message?.includes('429') || err?.message?.includes('Rate limit') || err?.message?.includes('rate limit');
       if (is429) {
         // Retry once after 3s — same transient rate-limit pattern as chat load
         return new Promise(r => setTimeout(r, 3000)).then(tryFetch).catch(() => setLocations([]));
       }
       setLocations([]);
     }).finally(() => setLoadingLocations(false));
     return;
   }
    if (id === "dont_like") {
      setPromptMode("dont_like");
      setEditPrompt(originalPrompt || "");
      setShowPromptInput(true);
      return;
    }
    if (id === "custom_prompt") {
      setPromptMode("custom_prompt");
      setEditPrompt("");
      setShowPromptInput(true);
      return;
    }
    onSelect(id, null);
  };

  const handleSubmit = () => {
    if (!editPrompt.trim()) return;
    onSelect(promptMode, editPrompt.trim());
    setEditPrompt("");
    setShowPromptInput(false);
    setPromptMode(null);
  };

  const handleRabbitHoleConfirm = () => {
    if (!customLocationName.trim()) return;
    if (combinedMode && pendingSubjectSelection) {
      onSelect('no_avatar', null, null, null, [], customLocationName.trim(), pendingSubjectSelection);
    } else {
      onSelect('wrong_location', null, null, null, [], customLocationName.trim());
    }
    setRabbitHoleMode(false);
    setCustomLocationName("");
    setCombinedMode(false);
    setPendingSubjectSelection(null);
  };

  const handleClose = () => {
    setShowPromptInput(false);
    setEditPrompt("");
    setPromptMode(null);
    setShowLocationPicker(false);
    setSelectedLocation(null);
    setSelectedZone(null);
    onClose();
  };

  const handleLocationConfirm = () => {
    if (!selectedLocation) return;
    const zoneName = selectedZone?.zone_name || null;
    const zoneImages = selectedZone?.image_urls?.length > 0
      ? selectedZone.image_urls
      : selectedLocation.zones?.find(z => z.image_urls?.length > 0)?.image_urls
        || selectedLocation.image_urls
        || [];
    console.log(`[RegenerateModal] LocationConfirm: location="${selectedLocation.name}" (${selectedLocation.id}) | zone="${zoneName}" | directImages=${zoneImages.length} | combinedMode=${combinedMode}`);

    if (combinedMode && pendingSubjectSelection) {
      // Combined flow: fire with both subject and location data
      onSelect('no_avatar', null, selectedLocation.id, zoneName, zoneImages, selectedLocation.name, pendingSubjectSelection);
      setCombinedMode(false);
      setPendingSubjectSelection(null);
    } else {
      onSelect('wrong_location', null, selectedLocation.id, zoneName, zoneImages, selectedLocation.name);
    }
  };

  const promptTitle = promptMode === "dont_like"
    ? "Edit the original prompt"
    : "Describe what you want";

  const promptPlaceholder = promptMode === "dont_like"
    ? "Edit the scene description above..."
    : "e.g. 'at the beach, golden hour, smiling'";

  return createPortal(
  <AnimatePresence>
    {isOpen && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/60 z-[60] flex items-end justify-center p-4"
        onClick={handleClose}
      >
        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 40, opacity: 0 }}
          onClick={e => e.stopPropagation()}
          className="w-full max-w-sm bg-card border border-border rounded-3xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <h3 className="text-sm font-semibold text-foreground">
              {showSubjectPicker
                ? combinedMode ? "Step 1: Who was in it?" : "Who was supposed to be in it?"
                : showLocationPicker && combinedMode ? "Step 2: Correct the location"
                : showPromptInput ? promptTitle
                : "Why regenerate?"}
            </h3>
            <button onClick={handleClose} className="p-1 hover:bg-secondary rounded-lg transition-colors">
              <X className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>

          {showSubjectPicker ? (
            <div className="p-4 space-y-3">
              <p className="text-xs text-muted-foreground">Select who the image was supposed to show. The system will regenerate with that person's appearance locked.</p>
              {loadingCharacters ? (
                <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
              ) : rosterLoadStatus === 'error' ? (
                <>
                  {/* Current chat character fallback — always usable even when full roster fails */}
                  {(() => {
                    // Resolve the best available character name:
                    // Priority: ctx.character_name → ctx.subjects[0].subject_name → prompt-derived [CHARACTER] Name
                    // If no real name is resolvable, do NOT show a "Character" generic placeholder
                    // that would allow generation with unknown identity → Caucasian default.
                    const resolvedName =
                      generationContext?.character_name ||
                      (generationContext?.subjects?.find(s => s.subject_type !== 'user')?.subject_name) ||
                      parsedPromptIdentity.name ||
                      null;
                    const resolvedId = generationContext?.character_id || null;
                    const identityConfident = !!(resolvedName && resolvedId);

                    if (!resolvedId && !resolvedName) return null;

                    return (
                      <div className="rounded-xl border border-border bg-card p-2 mb-2">
                        <p className="text-[10px] text-muted-foreground px-1 mb-1">
                          {identityConfident
                            ? 'Character from this image (roster load failed):'
                            : 'Character identity (from prompt — roster unavailable):'}
                        </p>
                        {!identityConfident && (
                          <div className="mb-1.5 px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[10px] text-amber-400">
                            ⚠️ Character ID missing. Load the roster before regenerating to ensure identity lock.
                          </div>
                        )}
                        {resolvedId && (
                          <button
                            onClick={() => toggleSubject(resolvedId)}
                            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm transition-colors ${selectedSubjectIds.includes(resolvedId) ? 'bg-primary/10 text-primary border border-primary/30' : 'text-foreground hover:bg-secondary'}`}
                          >
                            {selectedSubjectIds.includes(resolvedId) && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                            <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center text-[10px] font-bold text-primary flex-shrink-0">
                              {(resolvedName || '?')[0].toUpperCase()}
                            </div>
                            <span className="font-medium">{resolvedName || 'Unknown character'}</span>
                            {!resolvedName && (
                              <span className="text-[10px] text-amber-400 ml-1">(name unknown)</span>
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })()}
                  <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive space-y-1.5">
                    <p className="font-medium">Character list failed to load.</p>
                    <p className="text-destructive/70">Could not fetch your characters. This is a load failure — not an empty account.</p>
                  <button onClick={handleRosterRetry} className="mt-1 flex items-center gap-1.5 px-3 py-1 rounded-lg bg-destructive/10 hover:bg-destructive/20 text-destructive font-medium transition-colors">
                    <RefreshCw className="w-3 h-3" /> Retry
                  </button>
                  {rosterDiagnostics && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[10px] text-destructive/60 hover:text-destructive/80">Show diagnostics</summary>
                      <div className="mt-1.5 space-y-0.5 font-mono text-[9px] text-destructive/70 bg-destructive/5 rounded-lg p-2">
                       <p>owner_email: {rosterDiagnostics.email ?? '—'}</p>
                       <p>source: {rosterDiagnostics.source ?? 'direct_account_query'}</p>
                       <p>character_count: {rosterDiagnostics.characterCount ?? 'failed'}</p>
                       {rosterDiagnostics.error && <p>error: {rosterDiagnostics.error}</p>}
                      </div>
                    </details>
                  )}
                </div>
                </>
              ) : (
                <>
                  {rosterLoadStatus === 'user_only' && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[10px] text-amber-400 flex items-center justify-between gap-2 mb-1">
                      <span>Character list may be incomplete — only your profile loaded.</span>
                      <button onClick={handleRosterRetry} className="flex items-center gap-1 text-amber-400 hover:text-amber-300 font-medium flex-shrink-0">
                        <RefreshCw className="w-3 h-3" /> Retry
                      </button>
                    </div>
                  )}

                  <div className="max-h-56 overflow-y-auto space-y-1">
                    {/* User entry — always shown first, shows avatar + world name like other characters */}
                    {(() => {
                      const userRosterEntry = allCharacters.find(c => c.is_user);
                      const userWorldName = userSettings?.fictional_world_name ||
                        userRosterEntry?.world_name ||
                        userRosterEntry?.name ||
                        parseMediaGridSubjects(originalPrompt || '').userSubjects[0] ||
                        'Me';
                      const userFirstName = userWorldName.split(/\s+/)[0];
                      const userAvatarUrl = userRosterEntry?.avatar_url || null;
                      const isUserSelected = selectedSubjectIds.includes('__user__');
                      return (
                        <button
                          onClick={() => toggleSubject('__user__')}
                          className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border transition-all text-sm text-left ${isUserSelected ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-secondary/40 text-foreground hover:border-primary/40'}`}
                        >
                          {isUserSelected && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                          {userAvatarUrl ? (
                            <img src={userAvatarUrl} alt={userFirstName} className="w-6 h-6 rounded-full object-cover flex-shrink-0" onError={e => { e.target.style.display = 'none'; }} />
                          ) : (
                            <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center text-[10px] font-bold text-primary flex-shrink-0">{userFirstName[0]?.toUpperCase() || 'Y'}</div>
                          )}
                          <span className="font-medium">{userFirstName}</span>
                          <span className="text-[10px] text-muted-foreground ml-auto">(You)</span>
                        </button>
                      );
                    })()}
                    {/* Characters — active first (desc by created_date), then inactive.
                        Order is set at load time from direct account-scoped query. Do NOT re-sort. */}
                    {[...allCharacters.filter(c => !c.is_user)]
                      .map(char => {
                        const pickerId = char.id;
                        const isSelected = selectedSubjectIds.includes(pickerId);
                        return (
                          <button
                            key={pickerId}
                            onClick={() => toggleSubject(pickerId)}
                            className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border transition-all text-sm text-left ${
                              isSelected
                                ? 'border-primary bg-primary/10 text-primary'
                                : 'border-border bg-secondary/40 text-foreground hover:border-primary/40'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                            {resolveAvatar(char) ? (
                              <img src={resolveAvatar(char)} alt={char.name} className="w-6 h-6 rounded-full object-cover flex-shrink-0" onError={e => { e.target.style.display = 'none'; }} />
                            ) : (
                              <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center text-[10px] font-bold text-primary flex-shrink-0">{getInitial(char.name)}</div>
                            )}
                            <span className="font-medium truncate">{char.name}</span>
                          </button>
                        );
                      })}
                    {allCharacters.filter(c => !c.is_user).length === 0 && rosterLoadStatus !== 'loading' && rosterLoadStatus !== 'error' && (
                      <p className="text-xs text-muted-foreground text-center py-3 italic">No characters on this account</p>
                    )}

                    {/* Cross-account characters — same organization as Media Grid: */}
                    {/* your characters first, other accounts last, clearly distinguishable. */}
                    {crossAccountCharacters.length > 0 && (
                      <>
                        <div className="flex items-center gap-1.5 pt-2 pb-1 px-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-purple-300">Other accounts</span>
                        </div>
                        {crossAccountCharacters.map(char => {
                          const isSelected = selectedSubjectIds.includes(char.id);
                          return (
                            <button
                              key={char.id}
                              onClick={() => toggleSubject(char.id)}
                              className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border transition-all text-sm text-left ${
                                isSelected
                                  ? 'border-primary bg-primary/10 text-primary'
                                  : 'border-dashed border-border bg-secondary/30 text-foreground hover:border-primary/40'
                              }`}
                            >
                              {isSelected && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                              {resolveAvatar(char) ? (
                                <img src={resolveAvatar(char)} alt={char.name} className="w-6 h-6 rounded-full object-cover flex-shrink-0" onError={e => { e.target.style.display = 'none'; }} />
                              ) : (
                                <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center text-[10px] font-bold text-primary flex-shrink-0">{getInitial(char.name)}</div>
                              )}
                              <span className="font-medium truncate">{char.name}</span>
                              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30 flex-shrink-0 ml-auto">Other account</span>
                            </button>
                          );
                        })}
                      </>
                    )}
                  </div>
                </>
              )}
              {(() => {
                // IDENTITY LOCK GATE: Block Regenerate when roster failed AND none of the
                // selected subjects can be verified as a real named character.
                // This prevents "Character" (unknown) placeholder from triggering generation
                // with no identity = Caucasian default substitution.
                const rosterFailed = rosterLoadStatus === 'error';
                const hasVerifiedSubject = selectedSubjectIds.some(id => {
                  if (id === '__user__') return true; // user persona is always valid
                  // Check if this ID has a known name from roster OR from context/prompt
                  const rosterEntry = allCharacters.find(c => c.id === id);
                  if (rosterEntry?.name) return true;
                  // Fallback: check context
                  const ctxName = generationContext?.character_name ||
                    generationContext?.subjects?.find(s => s.subject_id === id)?.subject_name ||
                    parsedPromptIdentity.name;
                  return !!(ctxName && ctxName.trim().length > 0);
                });
                const blocked = rosterFailed && !hasVerifiedSubject;
                return (
                  <div className="space-y-2">
                    {blocked && (
                      <div className="px-2 py-1.5 rounded-xl bg-destructive/10 border border-destructive/30 text-[10px] text-destructive">
                        Character identity could not be confirmed. Retry loading the roster first — the app will not generate a replacement person.
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        onClick={() => { setShowSubjectPicker(false); setSelectedSubjectIds([]); setCombinedMode(false); setPendingSubjectSelection(null); }}
                        className="flex-1 py-2.5 rounded-2xl border border-border text-sm text-muted-foreground hover:text-foreground transition-colors"
                      >
                        Back
                      </button>
                      <button
                        onClick={handleConfirmSubjectPicker}
                        disabled={selectedSubjectIds.length === 0 || isRegenerating || blocked}
                        className="flex-1 py-2.5 rounded-2xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                      >
                        {isRegenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                        Regenerate
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : showLocationPicker ? (
            <div className="p-4 space-y-3">
              {!selectedLocation ? (
                <>
                  <p className="text-xs text-muted-foreground">Select the correct location:</p>
                  {loadingLocations ? (
                    <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
                  ) : (
                    <div className="max-h-56 overflow-y-auto space-y-1.5">
                      {locations.map(loc => (
                        <button
                          key={loc.id}
                          onClick={() => { setSelectedLocation(loc); setSelectedZone(null); }}
                          className="w-full text-left px-3 py-2.5 rounded-xl border border-border bg-secondary/40 hover:border-primary/50 hover:bg-primary/5 transition-all"
                        >
                          <p className="text-sm font-medium text-foreground">{loc.name}</p>
                          {loc.zones?.length > 0 && <p className="text-[10px] text-muted-foreground">{loc.zones.length} zone{loc.zones.length > 1 ? 's' : ''}</p>}
                        </button>
                      ))}
                      {locations.length === 0 && <p className="text-xs text-muted-foreground italic text-center py-3">No locations found</p>}
                    </div>
                  )}
                  {!rabbitHoleMode ? (
                    <button
                      onClick={() => setRabbitHoleMode(true)}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-border bg-secondary/40 hover:border-primary/50 hover:bg-primary/5 transition-all text-left"
                    >
                      <Compass className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                      <div>
                        <p className="text-sm font-medium text-foreground">Custom off-screen location</p>
                        <p className="text-xs text-muted-foreground">Type a location name not in your places</p>
                      </div>
                    </button>
                  ) : (
                    <div className="space-y-2 px-1">
                      <p className="text-xs text-muted-foreground">Enter the location name:</p>
                      <input
                        autoFocus
                        value={customLocationName}
                        onChange={e => setCustomLocationName(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && customLocationName.trim()) handleRabbitHoleConfirm(); }}
                        placeholder="e.g. 'the old warehouse', 'rooftop bar downtown'"
                        className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:ring-1 focus:ring-primary"
                      />
                      <div className="flex gap-2">
                        <button onClick={() => { setRabbitHoleMode(false); setCustomLocationName(""); }} className="flex-1 py-2 rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground">Back</button>
                        <button onClick={handleRabbitHoleConfirm} disabled={!customLocationName.trim() || isRegenerating} className="flex-1 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 flex items-center justify-center gap-2">
                          {isRegenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Compass className="w-4 h-4" />}
                          Use this location
                        </button>
                      </div>
                    </div>
                  )}
                  {!rabbitHoleMode && (
                    <button onClick={() => setShowLocationPicker(false)} className="text-xs text-muted-foreground hover:text-foreground">← Back</button>
                  )}
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setSelectedLocation(null)} className="text-xs text-muted-foreground hover:text-foreground">←</button>
                    <p className="text-sm font-semibold text-foreground">{selectedLocation.name}</p>
                  </div>
                  {selectedLocation.zones?.filter(z => z.image_urls?.length > 0).length > 0 ? (
                    <>
                      <p className="text-xs text-muted-foreground">Select a zone (optional):</p>
                      <div className="space-y-1.5 max-h-44 overflow-y-auto">
                        <button
                          onClick={() => setSelectedZone(null)}
                          className={`w-full text-left px-3 py-2 rounded-xl border transition-all text-sm ${
                            !selectedZone ? 'border-primary bg-primary/10 text-primary font-medium' : 'border-border bg-secondary/40 text-foreground hover:border-primary/40'
                          }`}
                        >
                          Any zone (auto-detect)
                        </button>
                        {selectedLocation.zones.filter(z => z.image_urls?.length > 0).map(zone => {
                          const validation = validateZoneImages(zone);
                          const hasIssue = validation.diagnostic !== null;
                          return (
                            <div key={zone.zone_name} className="space-y-1">
                              <button
                                onClick={() => setSelectedZone(zone)}
                                className={`w-full text-left px-3 py-2 rounded-xl border transition-all text-sm ${
                                  selectedZone?.zone_name === zone.zone_name ? 'border-primary bg-primary/10 text-primary font-medium' : 'border-border bg-secondary/40 text-foreground hover:border-primary/40'
                                }`}
                              >
                                <div className="flex items-center gap-1.5">
                                  <span>{zone.zone_name}</span>
                                  {hasIssue && <AlertCircle className="w-3 h-3 text-amber-400" />}
                                </div>
                              </button>
                              {hasIssue && (
                                <div className="ml-3 px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[10px] text-amber-400">
                                  <p className="font-medium">⚠️ Unsupported image format</p>
                                  <p className="text-amber-400/70">{validation.diagnostic.message}</p>
                                  <p className="text-amber-400/60 mt-0.5">Has {validation.supported.length} supported photo(s) available</p>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">No zones — will use location images directly.</p>
                  )}
                  <button
                    onClick={handleLocationConfirm}
                    disabled={isRegenerating}
                    className="w-full py-2.5 rounded-2xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isRegenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <MapPin className="w-4 h-4" />}
                    Regenerate with this location
                  </button>
                </>
              )}
            </div>
          ) : showPromptInput ? (
              <div className="p-4 space-y-3">
                {promptMode === "dont_like" && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] text-muted-foreground/60">Original prompt pre-loaded below. Every word is treated as a mandatory visual requirement — edit to adjust the scene.</p>
                    {(() => {
                      // Resolve locked subject name using full priority chain:
                      // 1. ctx.subjects names  2. ctx.character_name  3. prompt [CHARACTER] token
                      const subjectNames = (generationContext?.subjects || [])
                        .map(s => s.subject_name).filter(Boolean);
                      // The prompt's own participant key names EVERYONE the image depicts, so it
                      // is shown first: a character and the user together read as both of them,
                      // never as one. Stored metadata is only a fallback for prompts without one.
                      const participantNames = (parsedPromptIdentity.participants || [])
                        .map(p => p.name).filter(Boolean);
                      const ctxSubjectDisplay =
                        participantNames.length > 0
                          ? participantNames.join(' + ')
                          : subjectNames.length > 0
                            ? subjectNames.join(' + ')
                            : generationContext?.character_name ||
                              parsedPromptIdentity.name ||
                              null;
                      const hasId = !!(generationContext?.character_id || generationContext?.subjects?.length > 0 || participantNames.length > 0);

                      // CROSS-CHECK: The prompt is the actual visual description — the source
                      // of truth for what the image shows. If the [CHARACTER] name parsed
                      // from the prompt does NOT match the stored subjects names, the stored
                      // metadata was wrong (e.g. a short alias matched as a substring of a
                      // character's last name, causing the user to be locked as subject when
                      // the prompt actually describes the character). In that case, show the
                      // prompt-derived name — it reflects what the image actually depicts.
                      const promptName = parsedPromptIdentity.name || null;
                      const promptNameLower = promptName?.toLowerCase() || '';
                      const ctxNamesMatchPrompt = !promptName || subjectNames.some(n =>
                        n.toLowerCase() === promptNameLower ||
                        n.toLowerCase().includes(promptNameLower) ||
                        promptNameLower.includes(n.toLowerCase())
                      );
                      const mismatchDetected = !participantNames.length && !ctxNamesMatchPrompt && promptName;

                      const resolvedSubjectDisplay = mismatchDetected
                        ? promptName
                        : ctxSubjectDisplay;
                      const identitySource = mismatchDetected ? 'prompt_token_corrected'
                        : participantNames.length > 0 ? 'prompt_participants'
                        : subjectNames.length > 0 ? 'subjects_bundle'
                        : generationContext?.character_name ? 'ctx_character_name'
                        : parsedPromptIdentity.name ? 'prompt_token'
                        : 'unresolved';
                      if (!resolvedSubjectDisplay && !hasId) return null;
                      return (
                        <div className="space-y-1">
                          <div className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border ${
                            mismatchDetected
                              ? 'bg-amber-500/10 border-amber-500/30'
                              : identitySource === 'unresolved'
                                ? 'bg-amber-500/10 border-amber-500/20'
                                : 'bg-blue-500/10 border-blue-500/20'
                          }`}>
                            <span className={`text-[10px] font-medium ${mismatchDetected ? 'text-amber-400' : identitySource === 'unresolved' ? 'text-amber-400' : 'text-blue-400'}`}>
                              Subject locked:
                            </span>
                            <span className={`text-[10px] ${mismatchDetected ? 'text-amber-300' : identitySource === 'unresolved' ? 'text-amber-300' : 'text-blue-300'}`}>
                              {resolvedSubjectDisplay || 'ID only (name unknown — load roster for full lock)'}
                            </span>
                            {mismatchDetected && (
                              <span className="text-[9px] text-amber-400/60 ml-auto">(corrected from prompt)</span>
                            )}
                            {!mismatchDetected && identitySource === 'prompt_token' && (
                              <span className="text-[9px] text-blue-400/60 ml-auto">(from prompt)</span>
                            )}
                            {!mismatchDetected && identitySource === 'prompt_participants' && (
                              <span className="text-[9px] text-blue-400/60 ml-auto">({participantNames.length} in scene)</span>
                            )}
                          </div>
                          {mismatchDetected && (
                            <p className="text-[9px] text-amber-400/70 px-1 leading-tight">
                              Stored subject metadata didn't match the prompt. The prompt describes <span className="font-medium">{promptName}</span> — using that as the subject.
                              The old metadata had: {subjectNames.join(', ') || 'none'}.
                            </p>
                          )}
                          {!mismatchDetected && identitySource === 'unresolved' && (
                            <p className="text-[9px] text-amber-400/70 px-1">
                              Character name could not be resolved. The backend will attempt name resolution from the prompt before generating.
                            </p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}
                <textarea
                  value={editPrompt}
                  onChange={e => setEditPrompt(e.target.value)}
                  placeholder={promptPlaceholder}
                  rows={4}
                  autoFocus
                  className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground/50 resize-none focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => { setShowPromptInput(false); setEditPrompt(""); setPromptMode(null); }}
                    className="flex-1 py-2.5 rounded-2xl border border-border text-sm text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Back
                  </button>
                  <button
                    onClick={handleSubmit}
                    disabled={!editPrompt.trim() || isRegenerating}
                    className="flex-1 py-2.5 rounded-2xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isRegenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    Generate
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="p-4 space-y-2">
                  {REASONS.map((r) => {
                    const Icon = r.icon;
                    return (
                      <button
                        key={r.id}
                        onClick={() => handleSelect(r.id)}
                        disabled={isRegenerating}
                        className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl border transition-all text-left disabled:opacity-50 ${r.bg}`}
                      >
                        <Icon className={`w-5 h-5 flex-shrink-0 ${r.color}`} />
                        <div>
                          <p className="text-sm font-medium text-foreground">{r.label}</p>
                          <p className="text-xs text-muted-foreground">{r.description}</p>
                        </div>
                        {isRegenerating && <Loader2 className="w-4 h-4 ml-auto animate-spin text-muted-foreground" />}
                      </button>
                    );
                  })}
                </div>
                {isCorruptedContext && (
                  <div className="mx-4 mb-2 px-3 py-2 rounded-xl border border-amber-500/30 bg-amber-500/5">
                    <p className="text-xs text-amber-400 font-semibold">⚠️ Identity metadata corrupted</p>
                    <p className="text-[10px] text-amber-400/70 mt-0.5 leading-snug">
                      This was a multi-person image but the identity bundle is missing. Most options below will produce a single-character result. Use "Generate Fresh Instead" via Media Grid for a safe re-generation.
                    </p>
                  </div>
                )}
                {error && (
                  <p className="text-xs text-destructive text-center px-4 pb-2">{error}</p>
                )}
                <p className="text-[10px] text-muted-foreground/50 text-center pb-4">Your feedback helps generate a better image</p>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}