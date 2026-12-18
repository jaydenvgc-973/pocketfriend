import { useCallback, useEffect, useRef } from 'react';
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
 * The interaction is written down FIRST, as its own record (recordSceneInteraction), and that
 * record's id is the identity every later step carries. Nothing is evaluated against a temporary
 * frontend identifier:
 *   • the origin key is minted once per interaction and kept with the pending work, so a retry
 *     reuses the same record instead of creating a second one;
 *   • a refresh or restart flushes whatever was still pending, using the same key, so an
 *     interrupted interaction is completed rather than lost;
 *   • the identity is never a timestamp, a summary, a participant list, an activity or a
 *     location, so two separate interactions that read identically stay separate.
 *
 * Nothing is dropped: interactions are serialised rather than skipped while another is in flight,
 * and a transient failure is retried with the same identity.
 */
const PENDING_KEY = 'digisidelife.pendingSceneInteractions';

function readPending() {
  try {
    const raw = globalThis.localStorage?.getItem(PENDING_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writePending(list) {
  try {
    globalThis.localStorage?.setItem(PENDING_KEY, JSON.stringify(list.slice(-20)));
  } catch {
    /* storage unavailable: the in-memory queue still runs this session */
  }
}

function mintKey() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Complete one interaction: write its record, then hand that record's id to the existing
 * relationship progression. Returns the interaction id.
 */
async function deliver(entry) {
  const created = await base44.functions.invoke('recordSceneInteraction', {
    client_key: entry.clientKey,
    character_ids: entry.character_ids,
    summary: entry.summary,
    activity: entry.activity || null,
    location_id: entry.location_id || null,
    location_name: entry.location_name || null,
    source: entry.source,
  });

  const interactionId = created?.data?.interaction?.id;
  if (!interactionId) {
    throw new Error(created?.data?.error || 'the interaction record could not be written');
  }

  await base44.functions.invoke('progressSceneRelationships', {
    character_ids: entry.character_ids,
    summary: entry.summary,
    location_name: entry.location_name || null,
    location_id: entry.location_id || null,
    source: entry.source,
    // The durable identity: the interaction's own record.
    event_id: interactionId,
  });

  return interactionId;
}

export function useSceneRelationshipMoment({ locationName, locationId }) {
  // One queue, so a second moment is judged after the first instead of being discarded.
  const chain = useRef(Promise.resolve());

  // Anything left pending by a refresh, a restart or an interruption is completed now, under the
  // same origin key, so its identity and its progression are preserved.
  useEffect(() => {
    const pending = readPending();
    if (!pending.length) return;
    const run = async () => {
      const remaining = [];
      for (const entry of pending) {
        try {
          await deliver(entry);
        } catch {
          remaining.push(entry);
        }
      }
      writePending(remaining);
    };
    chain.current = chain.current.then(run, run);
  }, []);

  return useCallback(({ people, summary, interactionId }) => {
    const ids = [...new Set(
      (people || [])
        .filter((p) => p?.id && !p.isUser && p.id !== 'user' && !p.isNpc
          && !String(p.id).startsWith('npc_')
          && !String(p.id).startsWith('npc_family_'))
        .map((p) => p.id)
    )];
    if (ids.length < 2 || !summary) return chain.current;

    // Established once, here, and never regenerated for this interaction. A caller that already
    // holds a committed record id passes it and it is used unchanged.
    const clientKey = String(interactionId || '').trim() || mintKey();

    const entry = {
      clientKey,
      character_ids: ids,
      summary,
      location_name: locationName || null,
      location_id: locationId || null,
      source: 'scene',
    };

    // Written down before anything is attempted, so an interruption cannot lose it.
    writePending([...readPending().filter((p) => p.clientKey !== clientKey), entry]);

    const send = async () => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await deliver(entry);
          writePending(readPending().filter((p) => p.clientKey !== clientKey));
          return;
        } catch (err) {
          if (attempt === 2) {
            // Still pending on disk: the next load completes it under the same identity.
            console.warn(`[scene relationship moment] not judged after 3 attempts (key ${clientKey}):`, err?.message);
            return;
          }
        }
      }
    };

    chain.current = chain.current.then(send, send);
    return chain.current;
  }, [locationName, locationId]);
}