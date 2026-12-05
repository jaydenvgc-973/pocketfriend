import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * ensureStarterOutfits — every wardrobe starts with two outfits.
 *
 * A person (the account holder or one of their characters) who owns NOTHING has nothing to
 * wear, so every outfit-resolving pathway — Scene, Instant Image, the profile closet — has no
 * clothing to describe. This gives that person exactly two starting outfits, in the same
 * record shape the closets already use, so every existing reader keeps working untouched.
 *
 * STRICT ELIGIBILITY. This function only ever acts on a wardrobe that is completely empty.
 * A closet with even one entry — an outfit, a piece, a purchase, a favourite — is never read
 * for content and never written to, so no populated Character Closet or User Closet can be
 * modified, reordered or replaced by this operation.
 *
 * Run it as the owner (their own account only) or as an admin (every account).
 */

const STARTER_OUTFITS = [
  {
    label: "Everyday Casual",
    category: "daily_casual",
    top: "Fitted cotton t-shirt",
    bottom: "Straight-leg jeans",
    shoes: "White low-top sneakers",
    outerwear: "",
    accessories: "Simple wristwatch",
    hair_state: "Worn down, casually styled",
    full_description:
      "A relaxed everyday look: a fitted cotton t-shirt, straight-leg jeans and white low-top sneakers, with a simple wristwatch and hair worn down.",
  },
  {
    label: "Sleepwear",
    category: "sleepwear",
    top: "Soft cotton sleep shirt",
    bottom: "Loose lounge shorts",
    shoes: "Barefoot",
    outerwear: "",
    accessories: "",
    hair_state: "Loose and unstyled",
    full_description:
      "Rest wear: a soft cotton sleep shirt and loose lounge shorts, barefoot, hair loose and unstyled.",
  },
];

/** True only when the wardrobe holds nothing at all. */
function closetIsEmpty(list) {
  if (!Array.isArray(list)) return true;
  return list.every((entry) => !entry || (!entry.outfit_id && !entry.piece_id && !entry.label));
}

function starterEntries() {
  const now = new Date().toISOString();
  return STARTER_OUTFITS.map((outfit, index) => ({
    outfit_id: `starter_${outfit.category}_${crypto.randomUUID()}`,
    type: "outfit",
    label: outfit.label,
    category: outfit.category,
    rotation_number: index + 1,
    top: outfit.top,
    bottom: outfit.bottom,
    shoes: outfit.shoes,
    outerwear: outfit.outerwear,
    accessories: outfit.accessories,
    hair_state: outfit.hair_state,
    full_description: outfit.full_description,
    image_url: "",
    is_favorite: false,
    created_at: now,
    source: "starter_outfit",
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

    // ── ACCOUNT HOLDERS ────────────────────────────────────────────────────────
    const allSettings = await db.entities.UserSettings.list('-created_date', 500);
    const settings = isAdmin ? allSettings : allSettings.filter((s) => s?.owner_email === user.email);

    const usersToFill = settings.filter((s) => closetIsEmpty(s.user_closet));

    // ── CHARACTERS ─────────────────────────────────────────────────────────────
    const allCharacters = await db.entities.Character.list('-created_date', 1000);
    const characters = (isAdmin ? allCharacters : allCharacters.filter((c) => c?.owner_email === user.email))
      .filter((c) =>
        c &&
        c.owner_email &&
        !['deleted', 'merged', 'soft_deleted'].includes(c.status) &&
        c.life_status !== 'deceased' &&
        c.character_type === 'active_created_character' &&
        closetIsEmpty(c.character_closet)
      );

    if (dryRun) {
      return Response.json({
        dry_run: true,
        users_with_empty_closet: usersToFill.map((s) => s.owner_email),
        characters_with_empty_closet: characters.map((c) => ({ id: c.id, name: c.display_name || c.name })),
      });
    }

    const filledUsers = [];
    const filledCharacters = [];
    const failures = [];

    for (const s of usersToFill) {
      try {
        // The user's own wardrobe shape (no character-only `type` field).
        const entries = starterEntries().map(({ type, ...rest }) => rest);
        await db.entities.UserSettings.update(s.id, { user_closet: entries });
        filledUsers.push(s.owner_email);
      } catch (err) {
        failures.push({ type: 'user', owner_email: s.owner_email, error: err?.message || String(err) });
      }
    }

    for (const c of characters) {
      try {
        await db.entities.Character.update(c.id, { character_closet: starterEntries() });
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
      skipped_populated: {
        users: settings.length - usersToFill.length,
        characters: (isAdmin ? allCharacters : allCharacters.filter((c) => c?.owner_email === user.email)).length - characters.length,
      },
      failures,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});