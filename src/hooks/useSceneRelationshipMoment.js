import { useCallback, useRef } from 'react';
import { base44 } from '@/api/base44Client';

/**
 * useSceneRelationshipMoment
 *
 * A moment two people actually shared in a Scene is what moves their relationship. This hands the
 * moment to the existing relationship meters (fictional_relationships, the same entries profiles,
 * the world list and scene prompts already read) so they advance from what really happened rather
 * than from a stored opinion.
 *
 * IDENTITY OF THE INTERACTION
 * The identity is established HERE, once, at the moment the interaction originates, and it is
 * preserved for every retry of that same interaction. It is:
 *   • not a processing timestamp,
 *   • not derived from the summary, the participants or the location,
 * so two separate interactions that happen to be described identically still receive separate
 * identities, and reprocessing one interaction after its summary was regenerated keeps the same
 * identity. A caller that already holds a persistent identity for the interaction (a committed
 * record id) passes it as `interactionId` and it is used unchanged.
 *
 * Nothing is dropped: interactions are serialised rather than skipped while another is in flight,
 * and a transient failure is retried with the same identity. A moment that cannot be judged at all
 * is reported in the console instead of vanishing.
 */
function mintInteractionId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function useSceneRelationshipMoment({ locationName, locationId }) {
  // One queue, so a second moment is judged after the first instead of being discarded.
  const chain = useRef(Promise.resolve());

  return useCallback(({ people, summary, interactionId }) => {
    const ids = [...new Set(
      (people || [])
        .filter((p) => p?.id && !p.isUser && p.id !== 'user' && !p.isNpc
          && !String(p.id).startsWith('npc_')
          && !String(p.id).startsWith('npc_family_'))
        .map((p) => p.id)
    )];
    if (ids.length < 2 || !summary) return chain.current;

    // Established once, here, and never regenerated for this interaction.
    const eventId = String(interactionId || '').trim() || mintInteractionId();

    const payload = {
      character_ids: ids,
      summary,
      location_name: locationName || null,
      // The place the moment happened in: what makes the interaction a real one.
      location_id: locationId || null,
      source: 'scene',
      event_id: eventId,
    };

    const send = async () => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await base44.functions.invoke('progressSceneRelationships', payload);
          return;
        } catch (err) {
          if (attempt === 2) {
            console.warn(`[scene relationship moment] not judged after 3 attempts (id ${eventId}):`, err?.message);
            return;
          }
        }
      }
    };

    chain.current = chain.current.then(send, send);
    return chain.current;
  }, [locationName, locationId]);
}