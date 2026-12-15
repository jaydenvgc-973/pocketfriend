/**
 * coPresence.ts — the co-presence block of the canonical context.
 *
 * Extracted unchanged from buildCanonicalCharacterContext so the presence rules live in
 * one readable place. It answers two questions for the speaking character:
 *   1. is the account holder physically here with them, and
 *   2. who else is physically here right now.
 *
 * Presence is read from the authoritative fields the app already commits:
 *   User   → UserSettings.user_current_location_id / user_presence_status
 *   Char   → Character.resolved_current_location_id / resolved_presence_status
 *   Others → Character.resolved_current_location_id
 *
 * Two rules decide who counts as being together:
 *   · A shared place — including a designated shared residence such as Gateway House — is
 *     cross-account: a character belonging to another account is visible there.
 *   · The recorded space decides, not the building. Two people in different apartments of
 *     the same property are not in the same room, and someone inside an apartment is not
 *     with someone in the shared lounge. When both are in the same space, they are.
 */
import { familyDesignationPhrase } from './promptBlocks.ts';

export async function resolveCoPresenceBlock({
  base44,
  character,
  characterId,
  resolvedEmail,
  userCurrentLocationId,
  userCurrentLocationName,
  userPresenceStatus,
}) {
  const logEntries = [];
  let coPresence = null;

  try {
    const charLocationId = character.resolved_current_location_id || null;
    const charLocationName = character.resolved_current_location_name || null;

    // Overrides that block co-presence even if location IDs match
    const charOverrides = [];
    if (character.is_jailed) charOverrides.push('character_incarcerated');
    if (character.house_arrest_active) charOverrides.push('character_house_arrest');
    // TRANSIT REMOVED: a stale travel_status must NOT flag the character as
    // traveling in chat context. Presence is governed by resolved_presence_status.

    const userOverrides = [];
    if (userPresenceStatus === 'away') userOverrides.push('user_away');

    const allOverrides = [...charOverrides, ...userOverrides];

    // EARLY EXIT: if either location ID is missing, skip all co-presence resolution.
    const presenceMissing = !charLocationId && !userCurrentLocationId;

    // Co-presence: user is present if location IDs match AND no blocking overrides
    const locationIdsMatch = !!(charLocationId && userCurrentLocationId && charLocationId === userCurrentLocationId);
    const userPresentHere = locationIdsMatch && charOverrides.length === 0 && userPresenceStatus !== 'away';

    // The space this character is actually standing in, for this place only.
    const speakingSpace = character.presence_space_location_id === charLocationId
      ? (character.presence_space_id || null) : null;

    let charactersPresentHere = [];
    if (charLocationId && !character.is_jailed) {
      try {
        // A shared place is cross-account by definition: its shared residence designation
        // is the same one every other shared-residency reader already uses.
        let isAtSharedLocation = false;
        try {
          const locRec = await base44.asServiceRole.entities.LocationReference.filter({ id: charLocationId }, null, 1).catch(() => []);
          const loc = locRec?.[0];
          isAtSharedLocation = !!(loc && (loc.scope === 'shared'
            || loc.location_type === 'shared'
            || (loc.venue_types || []).includes('shared_residence')
            || loc.canonical_location_key === 'gateway_house'));
        } catch (_) {}

        // Source 1: owner-scoped characters (only if user present — avoids 429 storms)
        let ownerScopedChars = [];
        if (userPresentHere) {
          ownerScopedChars = await base44.asServiceRole.entities.Character.filter(
            { owner_email: resolvedEmail, status: 'active' }, null, 40
          ).catch(() => []);
        }
        // Source 2: cross-account characters at a shared location
        let crossAccountChars = [];
        if (isAtSharedLocation) {
          crossAccountChars = await base44.asServiceRole.entities.Character.filter(
            { resolved_current_location_id: charLocationId, status: 'active' }, null, 40
          ).catch(() => []);
        }
        // Merge and dedupe by ID
        const allCharsMap = new Map();
        for (const c of [...ownerScopedChars, ...crossAccountChars]) {
          if (c && c.id && !allCharsMap.has(c.id)) allCharsMap.set(c.id, c);
        }
        const otherChars = [...allCharsMap.values()];

        // Build a lookup set of character IDs the speaking character already knows
        const knownCharacterIds = new Set(
          (character.fictional_relationships || [])
            .filter(r => r.related_character_id)
            .map(r => r.related_character_id)
        );
        (character.family_members || []).forEach(m => {
          if (m.character_id) knownCharacterIds.add(m.character_id);
        });

        // Build a lookup set of IDs seen in transient_encounters
        const encounteredCharacterIds = new Set(
          (character.transient_encounters || [])
            .filter(e => e.related_character_id)
            .map(e => e.related_character_id)
        );

        charactersPresentHere = otherChars
          .filter(c => {
            if (c.id === characterId) return false; // skip self
            if (!c.resolved_current_location_id) return false;
            if (c.resolved_current_location_id !== charLocationId) return false;
            // Separate residences are separate households, and a residence is not the
            // shared lounge. Only the space a movement actually recorded decides.
            const otherSpace = c.presence_space_location_id === charLocationId
              ? (c.presence_space_id || null) : null;
            if ((speakingSpace || null) !== (otherSpace || null)) return false;
            // Exclude sleeping, passed_out, traveling, incarcerated characters
            const ps = c.resolved_presence_status;
            if (ps === 'sleeping' || ps === 'napping' || ps === 'passed_out') return false;
            if (c.is_jailed) return false;
            if (c.travel_status && c.travel_status !== 'not_traveling') return false;
            return true;
          })
          .map(c => {
            const isKnown = knownCharacterIds.has(c.id);
            const hasPriorEncounter = encounteredCharacterIds.has(c.id);
            const knownRel = isKnown
              ? (character.fictional_relationships || []).find(r => r.related_character_id === c.id)
              : null;

            let awarenessLevel = 'stranger';
            let relationshipSummary = null;

            if (isKnown && knownRel) {
              awarenessLevel = 'known';
              const relType = familyDesignationPhrase(knownRel.relationship_type || 'acquaintance');
              const parts = [relType];
              if (knownRel.description) parts.push(knownRel.description.substring(0, 80));
              if (knownRel.last_interaction_summary) parts.push(`last: ${knownRel.last_interaction_summary.substring(0, 60)}`);
              relationshipSummary = parts.join(' | ');
            } else if (hasPriorEncounter) {
              awarenessLevel = 'prior_encounter';
              const enc = (character.transient_encounters || []).find(e => e.related_character_id === c.id);
              relationshipSummary = enc?.description ? enc.description.substring(0, 80) : 'brief prior encounter';
            }

            return {
              id: c.id,
              name: c.name || '(unnamed)',
              presenceStatus: c.resolved_presence_status || 'at_location',
              source: 'resolved_current_location_id',
              awarenessLevel,
              relationshipSummary,
            };
          });
      } catch (coPresenceErr) {
        logEntries.push({ step: 'co_presence_others', status: 'error', error: coPresenceErr.message });
      }
    }

    coPresence = {
      userPresentHere,
      userLocationId: userCurrentLocationId,
      userLocationName: userCurrentLocationName,
      speakingCharacterLocationId: charLocationId,
      speakingCharacterLocationName: charLocationName,
      locationMatchResult: locationIdsMatch,
      charactersPresentHere,
      overridesApplied: allOverrides,
      presenceMissing,
      source: 'live_presence_resolver',
      checkedAt: new Date().toISOString(),
    };

    logEntries.push({
      step: 'co_presence',
      userPresentHere,
      locationIdsMatch,
      userLocationId: userCurrentLocationId,
      charLocationId,
      charactersPresentHereCount: charactersPresentHere.length,
      overridesApplied: allOverrides,
      presenceMissing,
    });

    console.log(
      `[buildCanonicalCharacterContext] co_presence` +
      ` | character=${character.name}` +
      ` | charLocation=${charLocationId || 'none'}` +
      ` | userLocation=${userCurrentLocationId || 'none'}` +
      ` | match=${locationIdsMatch}` +
      ` | userPresentHere=${userPresentHere}` +
      ` | otherCharsPresent=${charactersPresentHere.length}` +
      ` | overrides=${allOverrides.join(',') || 'none'}`
    );
  } catch (coPresenceErr) {
    logEntries.push({ step: 'co_presence', status: 'error', error: coPresenceErr.message });
    console.warn(`[buildCanonicalCharacterContext] co_presence resolver failed (non-blocking): ${coPresenceErr.message}`);
  }

  return { coPresence, logEntries };
}