import { useCallback, useRef } from 'react';
import { base44 } from '@/api/base44Client';

/**
 * useSceneRelationshipMoment
 *
 * A moment two people actually shared in a Scene is what moves their relationship. This
 * hands the moment to the existing relationship meters (fictional_relationships, the same
 * entries profiles, the world list and scene prompts already read) so they advance from
 * what really happened rather than from a stored opinion.
 *
 * It never guesses: fewer than two real people means nothing to advance, and one moment is
 * never sent twice while the previous one is still being judged.
 */
export function useSceneRelationshipMoment({ locationName, locationId }) {
  const busy = useRef(false);

  return useCallback(({ people, summary }) => {
    const ids = [...new Set(
      (people || [])
        .filter((p) => p?.id && !p.isUser && p.id !== 'user' && !p.isNpc
          && !String(p.id).startsWith('npc_')
          && !String(p.id).startsWith('npc_family_'))
        .map((p) => p.id)
    )];
    if (ids.length < 2 || !summary || busy.current) return;

    busy.current = true;
    base44.functions
      .invoke('progressSceneRelationships', {
        character_ids: ids,
        summary,
        location_name: locationName || null,
        // The place the moment happened in: what makes the interaction a real one.
        location_id: locationId || null,
        source: 'scene',
        // One moment is one event. The identity is derived by the service from what the moment
        // actually is (its people, its place, its content) — never from a processing timestamp,
        // so re-sending the same moment after a failure is recognised as the same moment and
        // cannot be credited a second time.
      })
      .catch(() => {})
      .finally(() => { busy.current = false; });
  }, [locationName, locationId]);
}