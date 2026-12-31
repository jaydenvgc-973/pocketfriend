import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * syncCharacterAliases
 *
 * A character's other names live in two existing places: the CharacterAlias records and the
 * Character.aliases list the identity system reads. This keeps them the same.
 *
 * - `character_id` given: that character only.
 * - no `character_id`: every character that has alias records, and administrators only.
 *
 * What is already on the character is preserved exactly as it is, and an alias is never added
 * twice. A removal made through the alias editor removes the name from both places, so this
 * sync only ever fills in what is missing: it never brings a deliberately removed alias back.
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user?.email) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const characterId = body?.character_id || null;
    const isAdmin = user.role === 'admin';

    if (!characterId && !isAdmin) {
      return Response.json({ error: 'character_id required' }, { status: 400 });
    }

    const aliasText = (entry) => (typeof entry === 'string'
      ? entry
      : entry?.text || entry?.alias || entry?.name || '').trim();
    const normalize = (value) => String(value || '').trim().toLowerCase();

    let characters = [];
    if (characterId) {
      characters = await base44.entities.Character.filter({ id: characterId }).catch(() => []);
    } else {
      characters = await base44.asServiceRole.entities.Character.list('-updated_date', 500);
    }
    characters = Array.isArray(characters) ? characters : (characters?.items || []);

    const synced = [];
    const unchanged = [];

    for (const character of characters) {
      if (!character?.id) continue;

      const rows = await base44.asServiceRole.entities.CharacterAlias
        .filter({ character_id: character.id })
        .catch(() => []);
      const aliasNames = (Array.isArray(rows) ? rows : [])
        .map((row) => String(row?.alias_name || '').trim())
        .filter(Boolean);

      if (aliasNames.length === 0) continue;

      const existing = Array.isArray(character.aliases) ? character.aliases : [];
      const known = new Set(existing.map((entry) => normalize(aliasText(entry))).filter(Boolean));

      const additions = [];
      for (const name of aliasNames) {
        const key = normalize(name);
        if (!key || known.has(key)) continue;
        known.add(key);
        additions.push({ text: name, source: 'character_alias' });
      }

      if (additions.length === 0) {
        unchanged.push({ character_id: character.id, name: character.name });
        continue;
      }

      await base44.asServiceRole.entities.Character.update(character.id, {
        aliases: [...existing, ...additions],
      });

      synced.push({
        character_id: character.id,
        name: character.name,
        added: additions.map((entry) => entry.text),
      });
    }

    return Response.json({
      success: true,
      characters_with_aliases_synced: synced.length,
      characters_already_in_sync: unchanged.length,
      synced,
    });
  } catch (error) {
    console.error('[syncCharacterAliases]', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});