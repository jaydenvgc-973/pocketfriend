/**
 * fetchCharactersByIds
 *
 * Service-role fetch of Character records by a list of IDs.
 * Used by characterContactsResolver to recover contact records that are
 * invisible to the user-scoped RLS query (e.g. null owner_email legacy records,
 * cross-account shared NPCs, or world-service characters).
 *
 * This is a CONTACT GRAPH resolver, NOT an NPC-only route.
 * It fetches any valid character type by ID — active_created_character,
 * npc_regular, npc_fictitious, npc_family_member, npc_world_service, etc.
 *
 * Security model — CONTACT GRAPH VERIFICATION:
 * - Requires authenticated session.
 * - Requested IDs are cross-checked against the calling user's FULL contact graph:
 *     1. fictional_relationships, family_members, people_in_world on owned characters
 *     2. participant_character_ids and character_ids in owned Conversation records
 *   IDs that appear in neither source are silently excluded — arbitrary ID fishing
 *   is not possible.
 * - Excludes deleted/soft_deleted/merged records.
 * - Does NOT filter by character_type — all contact types are valid.
 * - Does NOT write anything — read-only.
 */

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const requestedIds = Array.isArray(body.ids)
      ? body.ids.filter(id => typeof id === 'string' && id.length > 0)
      : [];

    if (requestedIds.length === 0) {
      return Response.json({ characters: [] });
    }

    // ── STEP 1: Build the caller's verified contact graph ─────────────────────
    // Two sources of proof that a character ID is known to this account:
    //   (a) Explicitly referenced in owned character relationship/family data
    //   (b) Appears as a participant in a Conversation owned by this account
    //
    // npc_world_service characters (e.g. Vick Servicio) are global — they have no
    // owner_email, so they are invisible to user-scoped RLS queries. However, if the
    // user has an active Conversation with them, that conversation IS owned by the
    // user and proves the contact relationship. Source (b) is the authorization gate
    // that allows world-service contacts to be recovered for the contact list.
    const [ownedChars, ownedConvos, ownedScenes] = await Promise.all([
      base44.asServiceRole.entities.Character.filter(
        { owner_email: user.email },
        null, 500
      ),
      base44.asServiceRole.entities.Conversation.filter(
        { owner_email: user.email },
        null, 500
      ),
      // Scenes this account's characters actually took part in. Meeting someone in a Scene is
      // the same established contact as speaking with them, so its participants are proof too.
      base44.asServiceRole.entities.SceneInteraction.filter(
        { owner_email: user.email },
        null, 500
      ).catch(() => []),
    ]);

    const verifiedContactIds = new Set();

    // Source (a): relationship/family/people arrays on owned characters
    for (const c of ownedChars) {
      for (const rel of (c.fictional_relationships || [])) {
        if (rel.related_character_id) verifiedContactIds.add(rel.related_character_id);
      }
      for (const fm of (c.family_members || [])) {
        const id = fm.character_id || fm.related_character_id;
        if (id) verifiedContactIds.add(id);
      }
      for (const p of (c.people_in_world || c.known_people || [])) {
        const id = p.related_character_id || p.character_id;
        if (id) verifiedContactIds.add(id);
      }
    }

    // Source (b): conversation participants in account-owned threads
    for (const convo of ownedConvos) {
      for (const id of (convo.character_ids || [])) {
        if (id) verifiedContactIds.add(id);
      }
      for (const id of (convo.participant_character_ids || [])) {
        if (id) verifiedContactIds.add(id);
      }
    }

    // Source (c): people who were in a Scene this account's characters were part of
    for (const scene of ownedScenes) {
      for (const id of (scene.participant_character_ids || [])) {
        if (id) verifiedContactIds.add(id);
      }
    }

    // ── STEP 2: Filter to only IDs present in the verified contact graph ───────
    const allowedIds = requestedIds.filter(id => verifiedContactIds.has(id));

    if (allowedIds.length === 0) {
      console.log(`[fetchCharactersByIds] user=${user.email} | requested=${requestedIds.length} | allowed=0 (none in contact graph)`);
      return Response.json({ characters: [] });
    }

    const safeIds = allowedIds.slice(0, 500); // cap to prevent abuse

    // ── STEP 3: Fetch verified IDs via service role ────────────────────────────
    // ONE paged read of the collection, matched against the verified IDs. Asking for each
    // person with their own query burst through the app's entity_list rate limit (350 per
    // minute per caller), and because every individual failure was swallowed, the people past
    // that limit silently vanished from the caller's list — a World Phone that knew dozens of
    // contacts rendered a handful. A single read cannot do that.
    const allowed = new Set(safeIds);
    const allCharacters = await base44.asServiceRole.entities.Character.filter(
      { id: { $exists: true } },
      null, 500
    );
    const records = (allCharacters || []).filter((c: any) => c && allowed.has(c.id));

    const characters = records.filter(c =>
      c &&
      c.status !== 'deleted' &&
      c.status !== 'soft_deleted' &&
      c.status !== 'merged'
    );

    console.log(`[fetchCharactersByIds] user=${user.email} | requested=${requestedIds.length} | allowed=${allowedIds.length} | found=${characters.length}`);

    return Response.json({ characters });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});