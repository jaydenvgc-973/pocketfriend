import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * ensureStarterOutfits — every wardrobe starts with two outfits.
 *
 * A person (the account holder or one of their characters) who owns NOTHING has nothing to
 * wear, so every outfit-resolving pathway — Scene, Instant Image, the profile closet — has no
 * clothing to describe. This gives that person exactly two outfit records, in the same record
 * shape the closets already use, so every existing reader keeps working untouched.
 *
 * The clothing itself is NOT invented here. completeStarterOutfits reads the person's own
 * finalized avatar and fills each record with the clothing they are actually wearing plus
 * their generated outfit images, so no generic clothing is ever assigned.
 *
 * STRICT ELIGIBILITY — this only ever acts on a wardrobe that is completely empty, and only
 * once per person: the StarterOutfitIssuance record is written at issuance, so a person who
 * deliberately deletes their starter outfits is never issued another pair.
 */

const STARTER_CATEGORIES = [
  { category: 'daily_casual', label: 'Everyday Casual' },
  { category: 'sleepwear', label: 'Sleepwear' },
];

/** True only when the wardrobe holds nothing at all. */
function closetIsEmpty(list) {
  if (!Array.isArray(list)) return true;
  return list.every((entry) => !entry || (!entry.outfit_id && !entry.piece_id && !entry.label));
}

function starterEntries() {
  const now = new Date().toISOString();
  return STARTER_CATEGORIES.map((starter, index) => ({
    outfit_id: `starter_${starter.category}_${crypto.randomUUID()}`,
    type: 'outfit',
    label: starter.label,
    category: starter.category,
    rotation_number: index + 1,
    top: '',
    bottom: '',
    shoes: '',
    outerwear: '',
    accessories: '',
    hair_state: '',
    full_description: '',
    image_url: '',
    is_favorite: false,
    created_at: now,
    source: 'starter_outfit',
  }));
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const dryRun = body?.dry_run === true;
    const isAdmin = user.role === 'admin';
    const db = base44.asServiceRole;

    // A creation path issues for the one person it just created; no caller names a person
    // outside the account it is allowed to act on.
    const requested = Array.isArray(body?.owner_ids)
      ? body.owner_ids.filter(Boolean)
      : (body?.owner_id ? [body.owner_id] : null);

    const issued = await db.entities.StarterOutfitIssuance.list('-created_date', 2000);
    const issuedKeys = new Set(issued.map((r) => `${r.owner_kind}:${r.owner_id}`));

    // ── ACCOUNT HOLDERS ────────────────────────────────────────────────────────
    const allSettings = await db.entities.UserSettings.list('-created_date', 500);
    const settings = isAdmin ? allSettings : allSettings.filter((s) => s?.owner_email === user.email);
    const usersToFill = settings.filter(
      (s) => closetIsEmpty(s.user_closet) &&
        !issuedKeys.has(`user:${s.owner_user_id || s.owner_email}`) &&
        (!requested || requested.includes(s.owner_user_id || s.owner_email))
    );

    // ── CHARACTERS ─────────────────────────────────────────────────────────────
    const allCharacters = await db.entities.Character.list('-created_date', 1000);
    const scopedCharacters = isAdmin ? allCharacters : allCharacters.filter((c) => c?.owner_email === user.email);
    const charactersToFill = scopedCharacters.filter((c) =>
      c &&
      c.owner_email &&
      !['deleted', 'merged', 'soft_deleted'].includes(c.status) &&
      c.life_status !== 'deceased' &&
      c.character_type === 'active_created_character' &&
      closetIsEmpty(c.character_closet) &&
      !issuedKeys.has(`character:${c.id}`) &&
      (!requested || requested.includes(c.id))
    );

    if (dryRun) {
      return Response.json({
        dry_run: true,
        users_with_empty_closet: usersToFill.map((s) => s.owner_email),
        characters_with_empty_closet: charactersToFill.map((c) => ({ id: c.id, name: c.display_name || c.name })),
      });
    }

    const now = new Date().toISOString();
    const filledUsers = [];
    const filledCharacters = [];
    const failures = [];

    for (const s of usersToFill) {
      try {
        const entries = starterEntries().map(({ type, ...rest }) => rest);
        await db.entities.UserSettings.update(s.id, { user_closet: entries });
        await db.entities.StarterOutfitIssuance.create({
          owner_kind: 'user',
          owner_id: s.owner_user_id || s.owner_email,
          owner_email: s.owner_email,
          owner_name: s.owner_email,
          issued_at: now,
        });
        filledUsers.push(s.owner_email);
      } catch (err) {
        failures.push({ type: 'user', owner_email: s.owner_email, error: err?.message || String(err) });
      }
    }

    for (const c of charactersToFill) {
      try {
        await db.entities.Character.update(c.id, { character_closet: starterEntries() });
        await db.entities.StarterOutfitIssuance.create({
          owner_kind: 'character',
          owner_id: c.id,
          owner_email: c.owner_email,
          owner_name: c.display_name || c.name,
          issued_at: now,
        });
        filledCharacters.push({ id: c.id, name: c.display_name || c.name });
      } catch (err) {
        failures.push({ type: 'character', id: c.id, error: err?.message || String(err) });
      }
    }

    return Response.json({
      scope: isAdmin ? 'all_accounts' : 'own_account',
      users_filled: filledUsers.length,
      characters_filled: filledCharacters.length,
      users: filledUsers,
      characters: filledCharacters,
      failures,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});