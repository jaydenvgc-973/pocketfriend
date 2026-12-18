import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * recordSceneInteraction
 *
 * Gives an interaction that happened in a Scene an authoritative record BEFORE any relationship
 * evaluation relies on it, and returns that record's id.
 *
 * Why this exists: a scene activity-strip moment used to be identified by an identifier minted in
 * the browser, which did not survive a restart. The relationship evaluation then had to trust a
 * temporary frontend identifier — exactly what must never be relied on. Now the interaction is
 * written down first, and its own record id is the identity that every later step carries.
 *
 * ONE INTERACTION, ONE RECORD. The originator mints a `client_key` once for the interaction and
 * sends it on every retry. The key is looked up before anything is written, so a retry reuses the
 * existing record instead of creating a second one. The record is never derived from the summary,
 * the participants, the activity or the location, so two separate interactions that read
 * identically stay separate.
 *
 * This writes only the interaction record. It does not judge anything, does not touch a
 * relationship and does not create a narrative.
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) {
      return Response.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const clientKey = String(body?.client_key || '').trim();
    const summary = String(body?.summary || '').trim();
    const ids = Array.isArray(body?.character_ids)
      ? [...new Set(body.character_ids.filter(Boolean).map(String))]
      : [];

    if (!clientKey) {
      return Response.json({ success: false, error: 'The interaction carries no origin key.' }, { status: 400 });
    }
    if (!summary || ids.length < 2) {
      return Response.json({ success: false, error: 'An interaction needs what happened and at least two people.' }, { status: 400 });
    }

    const db = base44.asServiceRole;

    // Already written for this origin key: return it. This is what makes a retry safe.
    const existing = await db.entities.SceneInteraction
      .filter({ client_key: clientKey, owner_email: user.email }, 'created_date', 1)
      .catch(() => []);
    if (Array.isArray(existing) && existing[0]) {
      return Response.json({ success: true, created: false, interaction: existing[0] });
    }

    const names = [];
    for (const id of ids.slice(0, 6)) {
      const found = await db.entities.Character.filter({ id }, null, 1).catch(() => []);
      if (found?.[0]) names.push(found[0].name || '');
    }

    const interaction = await db.entities.SceneInteraction.create({
      owner_email: user.email,
      client_key: clientKey,
      interaction_source: String(body?.source || 'scene').trim() || 'scene',
      location_id: String(body?.location_id || '').trim() || undefined,
      location_name: String(body?.location_name || '').trim() || undefined,
      activity: String(body?.activity || '').trim() || undefined,
      summary,
      participant_character_ids: ids,
      participant_names: names.filter(Boolean),
      occurred_at: new Date().toISOString(),
    });

    return Response.json({ success: true, created: true, interaction });
  } catch (error) {
    console.error('[recordSceneInteraction]', error?.message);
    return Response.json({ success: false, error: error?.message }, { status: 500 });
  }
});