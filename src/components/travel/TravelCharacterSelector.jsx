import { Check, User } from "lucide-react";
import { resolveAvatar } from "@/lib/avatarRegistry";
import { getCharacterTravelAvailability } from "@/lib/travelAvailability";
import { getCharacterSleepState } from "@/lib/characterSleepState";
import { Moon, Briefcase, BookOpen, AlertTriangle, Sparkles, Coffee } from "lucide-react";

const STATUS_ICONS = {
  sleep: Moon,
  work: Briefcase,
  school: BookOpen,
  hospital: AlertTriangle,
  prayer: Sparkles,
  rest: Coffee,
};

/**
 * Build a canonical deduplication key for a character — especially NPC family members
 * who can appear under multiple parent family_members[] lists.
 *
 * Priority chain (per spec):
 *   1. real Character.id (strongest — stable DB identity)
 *   2. linked_character_id or npc_fictitious_character_id if present
 *   3. stable_family_member_id if present on the record
 *   4. normalized name + household_id (derived from current_home_location_id shared by parents)
 *   5. normalized name only (last resort)
 *
 * The key is type-scoped so "Leo Parker (npc_family_member)" never collides with
 * an unrelated "Leo Parker (active_created_character)".
 */
function buildCanonicalFamilyKey(char) {
  const type = char.character_type || 'unknown';
  const normName = (char.name || '').trim().toLowerCase().replace(/\s+/g, ' ');

  // Priority 1: real DB id — unique, always wins
  // (used as map key directly — this function builds the collision-detection key for synthesis)

  // Priority 2: explicit linked id (family NPC linked to a Character record)
  if (char.linked_character_id) return `${type}::linked::${char.linked_character_id}`;
  if (char.npc_fictitious_character_id) return `${type}::linked::${char.npc_fictitious_character_id}`;

  // Priority 3: stable family member id from family list metadata
  if (char.stable_family_member_id) return `${type}::fam::${char.stable_family_member_id}`;

  // Priority 4: normalized name + shared home (household key)
  // Two parents listing the same child will share the same home_location_id → same key
  if (char.current_home_location_id) {
    return `${type}::household::${char.current_home_location_id}::${normName}`;
  }

  // Priority 5: normalized name only (last resort safety net)
  return `${type}::name::${normName}`;
}

// A group shows at most this many cards before it scrolls inside itself. It is a
// maximum, never a minimum: a group with two characters occupies two cards' height.
const MAX_VISIBLE_CARDS = 5;

/**
 * ScrollableGroup — one existing character group with its own vertical scrolling.
 *
 * The list only becomes a scroll area when it holds more than MAX_VISIBLE_CARDS, so
 * short groups keep their natural height and the page below stays close by. The scroll
 * area is not a trap: reaching its end keeps passing the gesture on to the page.
 */
function ScrollableGroup({ label, items, renderCard, spacingClass = "pt-2" }) {
  if (items.length === 0) return null;
  const scrolls = items.length > MAX_VISIBLE_CARDS;
  return (
    <>
      <p className={`text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-1 ${spacingClass}`}>{label}</p>
      <div className={`space-y-2 ${scrolls ? "max-h-[23rem] overflow-y-auto pr-0.5" : ""}`}>
        {items.map(renderCard)}
      </div>
    </>
  );
}

export default function TravelCharacterSelector({ characters, currentUser, displayName, selectedIds, locationMap, onToggle, presenceEntities = [], userSelected = true, onToggleUser }) {
  const avatarUrl = currentUser?.generated_avatar_urls?.[0] || currentUser?.avatar_url || null;

  // ── CANONICAL DEDUPLICATION ─────────────────────────────────────────────────
  // Two-pass dedup:
  //   Pass 1: by DB id (fastest, handles exact duplicates from merged query results)
  //   Pass 2: by canonical family key (handles same person synthesized from two parent lists)
  //           Uses the priority chain: linked_id > stable_id > household+name > name-only
  //
  // When a duplicate is found, the FIRST occurrence wins (it came from the stronger
  // source because travelCompanions is ordered: activeCreated → npcFictitious → npcFamilyMembers).
  const deduped = (() => {
    const seenIds = new Set();
    const seenCanonicalKeys = new Set();
    const result = [];

    for (const c of characters) {
      // Pass 1: hard id dedup
      if (seenIds.has(c.id)) {
        console.warn(`[TravelCharacterSelector] Deduped exact duplicate id: ${c.name} (id=${c.id})`);
        continue;
      }
      seenIds.add(c.id);

      // Pass 2: canonical family key dedup (same person via two parent lists)
      const canonKey = buildCanonicalFamilyKey(c);
      if (seenCanonicalKeys.has(canonKey)) {
        console.warn(`[TravelCharacterSelector] Deduped same-person via canonical key: ${c.name} (id=${c.id}, key=${canonKey})`);
        continue;
      }
      seenCanonicalKeys.add(canonKey);
      result.push(c);
    }

    console.log(`[TravelCharacterSelector] deduped: ${characters.length} input → ${result.length} output`);
    return result;
  })();

  // Build a presence entity lookup map for fast hydration:
  //   Primary: by character DB id
  //   Secondary: by normalized display name (for synthesized family members without id match)
  const presenceById = Object.fromEntries(presenceEntities.map(e => [e.id, e]));
  const presenceByNormName = Object.fromEntries(
    presenceEntities.map(e => [(e.display_name || e.name || '').trim().toLowerCase(), e])
  );

  const activeCreatedChars = deduped
    .filter(c => c.character_type === 'active_created_character')
    // A deceased character cannot travel, so they are not offered as travel company.
    .filter(c => c.life_status !== 'deceased' && c.status !== 'deceased')
    .sort((a, b) => (a.display_name || a.name || '').localeCompare(b.display_name || b.name || ''));

  const npcFictitiousChars = deduped
    .filter(c => c.character_type === 'npc_fictitious')
    .sort((a, b) => (a.display_name || a.name || '').localeCompare(b.display_name || b.name || ''));

  const npcFamilyChars = deduped
    .filter(c => c.character_type === 'npc_family_member')
    .sort((a, b) => (a.display_name || a.name || '').localeCompare(b.display_name || b.name || ''));

  const renderCharCard = (char) => {
    let availability = { available: true, reason: null, availableAt: null };
    try { availability = getCharacterTravelAvailability(char, locationMap); } catch (e) {}
    const isSelected = selectedIds.includes(char.id);
    const isAvailable = availability.available;
    const StatusIcon = STATUS_ICONS[availability.reason?.iconType];

    // ── PRESENCE HYDRATION ──────────────────────────────────────────────────────
    // Source priority:
    //   1. presenceEntities matched by DB id (strongest — exact record match)
    //   2. presenceEntities matched by normalized display name (synthesized family members)
    //   3. raw character fields (fallback — may be stale)
    //   4. home_id presence (character has home → show "At home" not "Unresolved")
    const charNormName = (char.display_name || char.name || '').trim().toLowerCase();
    const presenceEntity = presenceById[char.id] || presenceByNormName[charNormName] || null;
    const resolvedLocName = presenceEntity?.resolved_current_location_name || char.resolved_current_location_name;
    const resolvedStatus = presenceEntity?.resolved_presence_status || char.resolved_presence_status;
    const isHome = presenceEntity?.is_home ?? (resolvedStatus === 'home' || resolvedStatus === 'sleeping' || resolvedStatus === 'napping');
    const hasHomeId = !!(char.current_home_location_id || presenceEntity?.residence_location_id);

    // ── AUTHORITATIVE SLEEP/REST STATE: use getCharacterSleepState ────────────
    // Replaces the simplistic isSleepingCanonical lump with distinct
    // sleeping / napping / resting classification for all character types.
    const sleepState = getCharacterSleepState(char, locationMap);
    const isSleeping  = sleepState.isSleeping;
    const isNapping   = sleepState.isNapping;
    const isResting   = sleepState.displayLabel === 'resting';
    const homeLocName = char.current_home_location_id && locationMap[char.current_home_location_id]
      ? locationMap[char.current_home_location_id].name
      : 'Home';

    // In the new instant-relocation system, 'traveling' is a stale/legacy status.
    // Treat it the same as any other non-home presence: show the resolved location name.
    const isStaleTravel = resolvedStatus === 'traveling';

    let currentLocationLabel = null;
    let sleepRestTag = null;
    if (isSleeping) {
      const stateLabel = isNapping ? 'Napping' : 'Sleeping';
      const locName = char.resolved_current_location_name || homeLocName;
      currentLocationLabel = `${stateLabel} at ${locName}`;
      sleepRestTag = stateLabel;
    // RESTING: awake state — show location with resting note, but no sleep badge
    } else if (isResting) {
      const locName = char.resolved_current_location_name || homeLocName;
      currentLocationLabel = `Resting at ${locName}`;
      // No sleepRestTag — resting is awake, not a sleep state
    } else if (resolvedLocName && !isHome && !isStaleTravel) {
      currentLocationLabel = `Currently at ${resolvedLocName}`;
    } else if (isStaleTravel && resolvedLocName) {
      currentLocationLabel = `Currently at ${resolvedLocName}`;
    } else if (isHome || hasHomeId) {
      currentLocationLabel = 'At home';
    }

    // Sleeping/napping characters are never selectable — hard block
    const isUnavailable = isSleeping || isNapping || !isAvailable;

    return (
      <button
        key={char.id}
        onClick={(isSleeping || isNapping) ? undefined : () => onToggle(char.id)}
        disabled={isSleeping || isNapping}
        className={`w-full flex items-center gap-3 p-3 rounded-xl border transition-all text-left ${
          (isSleeping || isNapping) ? "bg-card border-border opacity-60 cursor-not-allowed"
          : isSelected ? "bg-primary/10 border-primary/40"
          : isAvailable ? "bg-card border-border hover:border-primary/30"
          : "bg-card border-border opacity-70"
        }`}
      >
        <div className={`relative w-10 h-10 rounded-full flex-shrink-0 overflow-hidden ${isUnavailable ? "grayscale opacity-60" : ""}`}>
          {resolveAvatar(char)
            ? <img src={resolveAvatar(char)} alt={char.name} className="w-full h-full object-cover" />
            : <div className="w-full h-full bg-primary/20 flex items-center justify-center"><span className="text-sm font-bold text-primary">{char.name?.[0]}</span></div>
          }
        </div>
        <div className="flex-1 min-w-0">
          <p className={`text-sm font-semibold ${isUnavailable ? "text-muted-foreground" : "text-foreground"}`}>{char.name}</p>
          <div className="flex items-center gap-1 mt-0.5">
            {(isSleeping || isNapping) ? (
              <p className="text-xs text-muted-foreground">{currentLocationLabel}</p>
            ) : isResting ? (
              <p className="text-xs text-muted-foreground">{currentLocationLabel}</p>
            ) : !isAvailable && StatusIcon ? (
              <>
                <StatusIcon className={`w-3 h-3 ${availability.reason?.color}`} />
                <p className={`text-xs ${availability.reason?.color}`}>
                  {availability.reason?.message?.replace(`${char.name} `, "").replace("can't join", "unavailable").split(".")[0]}
                </p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">{currentLocationLabel || "Available"}</p>
            )}
          </div>
          {!isSleeping && !isNapping && !isAvailable && availability.availableAt && (
            <p className="text-[10px] text-muted-foreground/70 mt-0.5">{availability.availableAt}</p>
          )}
        </div>
        {isSleeping || isNapping ? (
          <div className="px-2 py-1 rounded-full bg-secondary border border-border flex-shrink-0">
            <span className="text-[10px] text-muted-foreground font-medium">{sleepRestTag}</span>
          </div>
        ) : isAvailable ? (
          <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors ${isSelected ? "bg-primary border-primary" : "border-border"}`}>
            {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
          </div>
        ) : (
          <div className="px-2 py-1 rounded-full bg-secondary border border-border flex-shrink-0">
            <span className="text-[10px] text-muted-foreground font-medium">Busy</span>
          </div>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-2">
      {/* User card — selected by default, but the user may choose to stay behind */}
      <button
        onClick={onToggleUser}
        className={`w-full flex items-center gap-3 p-3 rounded-xl border transition-all text-left ${
          userSelected ? "bg-primary/10 border-primary/40" : "bg-card border-border hover:border-primary/30"
        }`}
      >
        <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center overflow-hidden flex-shrink-0">
          {avatarUrl
            ? <img src={avatarUrl} alt={displayName} className="w-full h-full object-cover" />
            : <User className="w-5 h-5 text-primary" />
          }
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-foreground">{displayName}</p>
          <p className="text-xs text-muted-foreground">You</p>
        </div>
        <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors ${userSelected ? "bg-primary border-primary" : "border-border"}`}>
          {userSelected && <Check className="w-3.5 h-3.5 text-white" />}
        </div>
      </button>

      {/* Active created characters — its own scroll area */}
      <ScrollableGroup label="Characters" items={activeCreatedChars} renderCard={renderCharCard} spacingClass="pt-1" />

      {/* NPC Fictitious — shown only if they exist, its own scroll area */}
      <ScrollableGroup label="NPCs" items={npcFictitiousChars} renderCard={renderCharCard} />

      {/* NPC Family Members — shown only if they exist, its own scroll area */}
      <ScrollableGroup label="Family" items={npcFamilyChars} renderCard={renderCharCard} />

      {activeCreatedChars.length === 0 && npcFictitiousChars.length === 0 && npcFamilyChars.length === 0 && (
        <p className="text-xs text-muted-foreground text-center py-4">No characters available</p>
      )}
    </div>
  );
}