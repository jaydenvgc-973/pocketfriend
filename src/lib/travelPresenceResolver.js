/**
 * UNIFIED TRAVEL PRESENCE RESOLVER
 *
 * Single source of truth for all character presence on the Travel page.
 * Handles: active_created_character, npc_fictitious, npc_family_member, internal family entities
 *
 * CANONICAL AUTHORITY RULE (2026-05-22):
 * Travel page, Travel map, and "who's coming" list MUST all use the exact same
 * presence resolution logic as the Homepage CharacterCard.
 *
 * Source of truth: resolveCharacterLocation() from locationResolutionEngine.js
 * This engine applies: sleep enforcement → work schedule → pre-sleep window →
 * home contradiction guard → housing resolver.
 *
 * The old behavior (reading resolved_current_location_id directly from DB) is
 * DEPRECATED for presence display. DB fields may be stale (e.g. a character the
 * DB still has at a bar who is now sleeping at home). The engine recomputes the
 * canonical state every render cycle, matching the Homepage exactly.
 */
import { resolveCharacterLocation } from '@/lib/locationResolutionEngine';


/**
 * Resolve all user-scoped presence entities for the Travel page.
 * 
 * @param {Object} params
 * @param {Object} params.currentUser - authenticated user
 * @param {Object} params.userSettings - UserSettings record (for user live presence)
 * @param {Array} params.activeCharacters - active_created_character records
 * @param {Array} params.npcFictitious - npc_fictitious records (from backend + RLS queries)
 * @param {Array} params.npcFamilyMembers - npc_family_member records
 * @param {Array} params.allCharacters - all characters in user scope
 * @param {Array} params.locations - location reference records
 * 
 * @returns {Array} normalized presence entities ready for map, popup, counts
 */
export function resolveTravelPresenceEntities({
  currentUser,
  userSettings = null,
  activeCharacters = [],
  npcFictitious = [],
  npcFamilyMembers = [],
  npcRegular = [],
  allCharacters = [],
  locations = [],
  sharedLocationEmployees = [],
  sharedLocationVisitors = [],
}) {
  const locationMap = Object.fromEntries(locations.map(l => [l.id, l]));
  const normalized = [];
  const seenIds = new Set();

  // DEBUG LOGGING
  const debugLog = (msg) => {
    console.log(`[travelPresenceResolver] ${msg}`);
  };

  debugLog(`Starting resolution: user=${currentUser?.id}, active=${activeCharacters.length}, npc_fict=${npcFictitious.length}, npc_fam=${npcFamilyMembers.length}, shared_emps=${sharedLocationEmployees.length}, shared_visitors=${sharedLocationVisitors.length}, locs=${locations.length}`);

  // 0. Include USER as a presence entity when they are not Away
  // Source of truth: UserSettings.user_presence_status + user_current_location_id
  if (currentUser && userSettings) {
    const userPresenceStatus = userSettings.user_presence_status || 'away';
    const userLocationId = userSettings.user_current_location_id || null;
    const userLocationName = userSettings.user_current_location_name || null;
    // Do NOT gate on locationMap[userLocationId] — locations may not be fully loaded yet
    // or the specific location may not be in the local array. Trust UserSettings fields directly.
    console.log("[travelPresenceResolver] user presence check →", {
      user_presence_status: userPresenceStatus,
      user_current_location_id: userLocationId,
      user_current_location_name: userLocationName,
      settingsId: userSettings?.id,
    });
    const isUserPresent = userPresenceStatus === 'present' && !!userLocationId;

    if (isUserPresent) {
      const displayName = userSettings.fictional_world_name || currentUser.full_name || 'You';
      const avatarUrl = currentUser.generated_avatar_urls?.[0] || currentUser.avatar_url || null;
      normalized.push({
        id: `user_${currentUser.id}`,
        display_name: displayName,
        name: displayName,
        character_type: 'user',
        avatar_url: avatarUrl,
        initials: displayName.charAt(0).toUpperCase(),
        resolved_current_location_id: userLocationId,
        resolved_current_location_name: userLocationName || locationMap[userLocationId]?.name || null,
        resolved_presence_status: 'present',
        residence_location_id: null,
        is_home_resident: false,
        is_currently_present: true,
        is_home: false,
        is_away: false,
        is_user: true,
        source_type: 'user_presence',
        effective_presence_type: 'user',
        // Ownership, carried for display only: the map graphic shows the signed-in
        // account's own avatars. Presence itself is never decided by this.
        owner_email: currentUser.email || null,
        owner_user_id: currentUser.id || null,
      });
      debugLog(`+ user: ${displayName} → ${userLocationName || locationMap[userLocationId]?.name}`);
    } else {
      debugLog(`user is Away or has no location — excluded from map`);
    }
  }

  // 1. Include explicit npc_family_member Character records
  npcFamilyMembers.forEach(char => {
    if (seenIds.has(char.id)) return;
    seenIds.add(char.id);
    const normalized_entity = {
      ...normalizeCharacterToPresenceEntity(char, locationMap),
      source_type: 'character_record',
      effective_presence_type: 'npc_family_member',
    };
    debugLog(`+ npc_family_member: ${char.name} (${char.id}) → ${normalized_entity.resolved_current_location_name || '[no location]'}`);
    normalized.push(normalized_entity);
  });

  // 2. Include npc_fictitious records (normal world NPCs)
  npcFictitious.forEach(char => {
    if (seenIds.has(char.id)) return;
    seenIds.add(char.id);
    const normalized_entity = {
      ...normalizeCharacterToPresenceEntity(char, locationMap),
      source_type: 'character_record',
      effective_presence_type: 'npc_fictitious',
    };
    debugLog(`+ npc_fictitious: ${char.name} (${char.id}) → ${normalized_entity.resolved_current_location_name || '[no location]'}`);
    normalized.push(normalized_entity);
  });

  // 2b. Assigned child-care caregivers (npc_regular records assigned by the existing
  // child-supervision system). A caregiver supervising a child at a residence is a
  // legitimate member of that household, not a random residential NPC. It resolves
  // through the same authoritative presence engine as every other Character record,
  // so it stays present at the home regardless of who is viewing the scene.
  npcRegular.forEach(char => {
    if (seenIds.has(char.id)) return;
    seenIds.add(char.id);
    const normalized_entity = {
      ...normalizeCharacterToPresenceEntity(char, locationMap),
      source_type: 'character_record',
      effective_presence_type: 'npc_regular',
    };
    debugLog(`+ npc_regular: ${char.name} (${char.id}) → ${normalized_entity.resolved_current_location_name || '[no location]'}`);
    normalized.push(normalized_entity);
  });

  // 3. Include active_created_character records
  activeCharacters.forEach(char => {
    if (seenIds.has(char.id)) return;
    seenIds.add(char.id);
    const normalized_entity = {
      ...normalizeCharacterToPresenceEntity(char, locationMap),
      source_type: 'character_record',
      effective_presence_type: 'active_created_character',
    };
    debugLog(`+ active_created: ${char.name} (${char.id}) → ${normalized_entity.resolved_current_location_name || '[no location]'}`);
    normalized.push(normalized_entity);
  });

  // 4. Internal family members from family_members[] arrays are metadata only
  // They should not be included as world-presence entities automatically.
  // They only appear on the world if they're explicit Character records (npc_family_member type).
  debugLog(`SKIPPING internal family synthesis: ${allCharacters.length} parent characters checked, 0 internal family entities created`);

  // 5. Include admin-owned shared-location employees (cross-account visibility)
  // These are admin-owned characters employed at admin-owned Shared locations.
  // They are the canonical admin records — not copies, not NPCs. Ownership is
  // preserved completely. They become visible to this user only through legitimate
  // shared-location presence: the presence resolver (resolveCharacterLocation)
  // determines if they are currently at_work/present at the shared location, and
  // getPresenceAtLocation only shows them if resolved_current_location_id matches.
  // If the employee has gone home or is not on shift, they do NOT appear here.
  sharedLocationEmployees.forEach(char => {
    if (seenIds.has(char.id)) return;
    seenIds.add(char.id);
    const normalized_entity = {
      ...normalizeCharacterToPresenceEntity(char, locationMap),
      source_type: 'shared_location_employee',
      effective_presence_type: char.character_type || 'active_created_character',
      is_shared_location_employee: true,
    };
    debugLog(`+ shared_location_employee: ${char.name} (${char.id}) → ${normalized_entity.resolved_current_location_name || '[no location]'}`);
    normalized.push(normalized_entity);
  });

  // 6. Include cross-account visitors at shared locations
  // These are characters from OTHER accounts whose resolved_current_location_id
  // matches a shared location. They are NOT workers — they are visiting or
  // temporarily present. The shared location is the cross-account visibility
  // boundary. Ownership is preserved completely; these are the canonical records
  // made visible through legitimate shared-location presence.
  sharedLocationVisitors.forEach(char => {
    if (seenIds.has(char.id)) return;
    seenIds.add(char.id);
    const normalized_entity = {
      ...normalizeCharacterToPresenceEntity(char, locationMap),
      source_type: 'shared_location_visitor',
      effective_presence_type: char.character_type || 'active_created_character',
      is_shared_location_visitor: true,
    };
    debugLog(`+ shared_location_visitor: ${char.name} (${char.id}) → ${normalized_entity.resolved_current_location_name || '[no location]'}`);
    normalized.push(normalized_entity);
  });

  debugLog(`FINAL: ${normalized.length} presence entities resolved, ${normalized.filter(e => e.is_currently_present).length} present now`);
  return normalized;
}

/**
 * Normalize a Character record into a presence entity shape.
 *
 * CANONICAL AUTHORITY: uses resolveCharacterLocation() — the same engine as the
 * Homepage CharacterCard. Applies sleep enforcement, work schedule, pre-sleep
 * return window, and home contradiction guard so Travel and Home are always in sync.
 *
 * Previously this read resolved_current_location_id directly from the DB record,
 * which caused divergence when the DB was stale (e.g. character at a bar in DB
 * but sleeping at home per schedule). That direct-read path is REMOVED.
 */
function normalizeCharacterToPresenceEntity(char, locationMap) {
  const homeLocId = char.current_home_location_id || char.home_location_id || null;

  // ── CANONICAL RESOLUTION — same engine as Homepage ───────────────────────
  const canonical = resolveCharacterLocation(char, locationMap);

  const resolvedLocId   = canonical.resolved_current_location_id || null;
  const resolvedLocName = canonical.resolved_current_location_name ||
                          (resolvedLocId ? locationMap[resolvedLocId]?.name : null) || null;
  const resolvedStatus  = canonical.resolved_presence_status || 'away';

  // Character is "currently present" if the resolver gave them a real location
  // OR they are at a rabbit hole (custom off-screen destination). The placeholder
  // ID "rabbit_hole" is a valid canonical location ID.
  // Sleeping characters get their home location — they ARE present (at home, asleep).
  // Only truly locationless characters (no home, no schedule, no visit) are absent.
  const isRabbitHole = resolvedLocId === 'rabbit_hole' ||
    canonical.resolved_location_type === 'rabbit_hole' ||
    resolvedStatus === 'rabbit_hole' ||
    char.is_rabbit_hole === true;
  const isCurrentlyPresent = !!resolvedLocId || isRabbitHole;

  // passed_out is mechanically distinct from sleeping — it is involuntary forced recovery.
  // Include it here so the travel map shows passed-out characters at their home (not as missing).
  const isSleeping = resolvedStatus === 'sleeping' || resolvedStatus === 'napping';
  const isPassedOut = resolvedStatus === 'passed_out';
  // ON SHIFT is a presence of its own. A character working inside the property they also
  // live in is at work, not at home — the property being residential never overrides the
  // shift that put them there.
  const isAtWork = resolvedStatus === 'at_work';

  console.log(`[travelPresenceResolver:normalize] ${char.name} → loc="${resolvedLocName}" status="${resolvedStatus}" sleeping=${isSleeping} source="${canonical.resolved_source_reason}"`);

  return {
    id: char.id,
    display_name: char.display_name || char.primary_name || char.full_name || char.name || 'Unknown',
    name: char.name || 'Unknown',
    character_type: char.character_type,
    avatar_url: char.avatar_url || char.image_avatar_url,
    initials: resolveInitials(char),
    personality_summary: char.personality_summary,
    emotional_state: char.emotional_state,

    resolved_current_location_id: resolvedLocId,
    resolved_current_location_name: resolvedLocName,
    resolved_presence_status: resolvedStatus,
    // The authoritative location as the resolver computed it. Display fields may be
    // overridden by a caller that wants to show someone differently, but presence is
    // never decided from an override — only from these two fields.
    authoritative_location_id: resolvedLocId,
    authoritative_presence_status: resolvedStatus,
    resolved_source_reason: canonical.resolved_source_reason,
    // The space inside the place — their residence, guest room, suite or establishment — and
    // the circumstance they are there in, so every surface names them the same way.
    resolved_space_name: canonical.resolved_space_name || resolvedLocName,
    resolved_space_unit_id: canonical.resolved_space_unit_id || null,
    resolved_circumstance: canonical.resolved_circumstance || null,
    residence_location_id: homeLocId,

    // Ownership, carried for display only. The established ownership field is
    // owner_email; a record that predates it keeps created_by. Neither ever decides
    // presence, location or eligibility — only which avatars the map graphic draws.
    owner_email: char.owner_email || char.created_by || null,
    owner_user_id: char.owner_user_id || char.created_by_id || null,

    is_home_resident: !!homeLocId,
    is_currently_present: isCurrentlyPresent,
    is_home: !isRabbitHole && !isAtWork && isCurrentlyPresent && !!homeLocId && resolvedLocId === homeLocId,
    is_at_work: isAtWork,
    is_away: isRabbitHole || (isCurrentlyPresent && !!homeLocId && !!resolvedLocId && resolvedLocId !== homeLocId),
    is_sleeping: isSleeping,
    is_passed_out: isPassedOut,
  };
}


/**
 * Resolve initials for display when avatar is missing.
 */
function resolveInitials(char) {
  const name = char.display_name || char.primary_name || char.full_name || char.name || '';
  return name.split(' ').map(p => p[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
}

/**
 * Get all presence entities currently at a specific location.
 * Returns array of { display_name, avatar_url, initials, resolved_presence_status, is_home_resident, ... }
 */
export function getPresenceAtLocation(location, presenceEntities = []) {
  if (!location) return [];
  
  const here = presenceEntities.filter(entity => {
    // PRESENCE IS DECIDED BY THE CHARACTER'S OWN AUTHORITATIVE LOCATION, NEVER BY A
    // DISPLAY COPY. A caller that keeps someone on screen after they left (an old scene
    // list, a stale participant copy) does not make them physically here: the resolver's
    // authoritative location is what counts.
    const authoritative = entity.authoritative_location_id !== undefined
      ? entity.authoritative_location_id
      : entity.resolved_current_location_id;
    if (authoritative !== location.id) return false;
    if (entity.authoritative_location_id === undefined && !entity.is_currently_present) return false;
    // Where a person genuinely lives is never second-guessed: a resident of this place is
    // here, exactly like a visitor who arrived. Presence is decided by the record alone.
    return true;
  });
  
  console.log(
    `[getPresenceAtLocation] "${location.name}":`,
    `total=${presenceEntities.length} |`,
    `present=${here.length} |`,
    `present: ${here.map(e => `${e.display_name}(is_present:${e.is_currently_present},loc:${e.resolved_current_location_id})`).join(', ')}`
  );
  
  return here;
}

/**
 * Check if a location appears empty (no residents or current occupants).
 */
export function isLocationEmpty(location, presenceEntities = []) {
  return getPresenceAtLocation(location, presenceEntities).length === 0;
}

/**
 * Return should this character be shown as a presence on the world map?
 */
export function shouldCharacterAppearOnMap(entity, location = null) {
  // Must have resolved location (be somewhere in the world)
  if (!entity.resolved_current_location_id) return false;
  // Rabbit hole characters are off-screen — never show on the map
  if (entity.resolved_current_location_id === 'rabbit_hole') return false;
  
  // If location is specified, only show if they're there
  if (location && entity.resolved_current_location_id !== location.id) return false;
  
  // Show if present
  return entity.is_currently_present;
}