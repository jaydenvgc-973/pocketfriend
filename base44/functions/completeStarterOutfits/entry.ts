import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * completeStarterOutfits — finishes the automatic starter outfits.
 *
 * A starter outfit record is only a placeholder until it holds the person's REAL clothing:
 * the garments their own finalized avatar already shows, plus a second look, each itemized
 * as individual pieces and each depicted by a generated photograph of THAT person wearing it.
 *
 * Identity authority is the person's finalized profile avatar — never a generic person and
 * never another person's appearance. If no avatar exists, the owner is skipped and reported;
 * nothing is invented.
 *
 * Scope is limited to records created by ensureStarterOutfits (source === 'starter_outfit').
 * Every other outfit, piece, image, rotation number and closet is left exactly as it is.
 * Completed records are never touched again, so this is safe to re-run.
 */

const STARTER_SOURCE = 'starter_outfit';

const PIECE_TYPES = ['top', 'bottom', 'shoes', 'outerwear', 'dress', 'accessories', 'hat', 'bag'];

const PIECES_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      label: { type: 'string' },
      piece_type: { type: 'string', enum: PIECE_TYPES },
      description: { type: 'string' },
    },
    required: ['label', 'piece_type'],
  },
};

const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    wear_category: { type: 'string', enum: ['daily_casual', 'sleepwear'] },
    top: { type: 'string' },
    bottom: { type: 'string' },
    shoes: { type: 'string' },
    outerwear: { type: 'string' },
    accessories: { type: 'string' },
    hair_state: { type: 'string' },
    full_description: { type: 'string' },
    pieces: PIECES_SCHEMA,
  },
  required: ['wear_category', 'full_description', 'pieces'],
};

const LOOK_SCHEMA = {
  type: 'object',
  properties: {
    top: { type: 'string' },
    bottom: { type: 'string' },
    shoes: { type: 'string' },
    outerwear: { type: 'string' },
    accessories: { type: 'string' },
    hair_state: { type: 'string' },
    full_description: { type: 'string' },
    pieces: PIECES_SCHEMA,
  },
  required: ['full_description', 'pieces'],
};

/**
 * A starter outfit is identified by the id it was issued with. The account holder's closet
 * schema only stores its declared fields, so the `source` marker is not persisted there —
 * the issued `starter_…` outfit id is, and it is unique to this operation.
 */
function isStarter(entry) {
  if (!entry || entry.type === 'piece') return false;
  if (entry.source === STARTER_SOURCE) return true;
  return String(entry.outfit_id || '').startsWith('starter_');
}

/** A starter outfit is complete once its generated photograph of the person exists. */
function needsCompletion(entry) {
  return isStarter(entry) && !String(entry.image_url || '').trim();
}

function outfitDescription(entry) {
  const parts = [entry.top, entry.bottom, entry.shoes, entry.outerwear, entry.accessories]
    .filter((p) => typeof p === 'string' && p.trim())
    .map((p) => p.trim());
  return parts.length ? parts.join(', ') : String(entry.full_description || '').trim();
}

/** The individual's finalized avatar — the only visual identity authority. */
async function resolveAvatar(db, ownerKind, ownerId, ownerEmail) {
  if (ownerKind === 'character') {
    const c = await db.entities.Character.get(ownerId).catch(() => null);
    return c?.avatar_url || c?.image_avatar_url || null;
  }
  const users = await db.entities.User.filter({ email: ownerEmail }, null, 1).catch(() => []);
  const u = users?.[0] || null;
  return u?.generated_avatar_urls?.[0] || u?.avatar_url || null;
}

/** A photograph of this exact person wearing this exact outfit. */
async function generateOutfitImage(db, name, entry, avatarUrl) {
  const description = outfitDescription(entry);
  if (!description) throw new Error('Outfit has no clothing description to photograph.');

  const prompt = [
    `Photorealistic head-to-toe fashion photograph of ${name} wearing: ${description}.`,
    `${name} is the exact person in the reference photograph — same face, facial features, skin tone, hair and body. Their identity must not change.`,
    `Do not copy the reference photograph's pose or background. Where the reference photograph already shows one of these garments, reproduce that garment exactly; every other garment is exactly as described.`,
    `Full body visible from head to toe, standing pose, plain neutral studio backdrop, soft even lighting, editorial fashion photography, sharp focus, no text, no watermark.`,
  ].join(' ');

  const result = await db.integrations.Core.GenerateImage({
    prompt,
    existing_image_urls: [avatarUrl],
  });
  if (!result?.url) throw new Error('The outfit image could not be generated.');
  return result.url;
}

/** Turn an analysed look into the closet's own outfit fields. */
function lookFields(look) {
  return {
    top: look?.top || '',
    bottom: look?.bottom || '',
    shoes: look?.shoes || '',
    outerwear: look?.outerwear || '',
    accessories: look?.accessories || '',
    hair_state: look?.hair_state || '',
    full_description: look?.full_description || '',
  };
}

function piecesFor(ownerKind, outfitId, look) {
  const now = new Date().toISOString();
  return (look?.pieces || [])
    .filter((p) => p && p.label)
    .map((p) => ({
      piece_id: `starter_piece_${crypto.randomUUID()}`,
      outfit_id: outfitId,
      type: 'piece',
      label: p.label,
      piece_type: PIECE_TYPES.includes(p.piece_type) ? p.piece_type : 'accessories',
      description: p.description || '',
      image_url: '',
      is_favorite: false,
      is_always_wear: false,
      created_at: now,
      source: STARTER_SOURCE,
      owner_kind: ownerKind,
    }));
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const isAdmin = user.role === 'admin';
    const limit = Math.max(1, Math.min(Number(body?.limit) || 2, 60));
    // A caller may name the exact people it wants finished (a creation path names the one
    // person it just created); otherwise everyone still pending is eligible.
    const requested = Array.isArray(body?.owner_ids)
      ? body.owner_ids.filter(Boolean)
      : (body?.owner_id ? [body.owner_id] : null);
    const inScope = (id) => !requested || requested.includes(id);
    const db = base44.asServiceRole;

    // ── WHO STILL HAS AN UNFINISHED STARTER OUTFIT ────────────────────────────
    const allCharacters = await db.entities.Character.list('-created_date', 1000);
    const characters = (isAdmin ? allCharacters : allCharacters.filter((c) => c?.owner_email === user.email))
      .filter((c) => (c.character_closet || []).some((o) => needsCompletion(o)))
      .filter((c) => inScope(c.id));

    const allSettings = await db.entities.UserSettings.list('-created_date', 500);
    const settings = (isAdmin ? allSettings : allSettings.filter((s) => s?.owner_email === user.email))
      .filter((s) => (s.user_closet || []).some((o) => needsCompletion(o)))
      .filter((s) => inScope(s.owner_user_id || s.owner_email));

    const queue = [
      ...characters.map((c) => ({
        ownerKind: 'character',
        record: c,
        id: c.id,
        email: c.owner_email,
        name: c.display_name || c.name || 'this character',
      })),
      ...settings.map((s) => ({
        ownerKind: 'user',
        record: s,
        id: s.owner_user_id || s.owner_email,
        email: s.owner_email,
        name: s.owner_email,
      })),
    ].slice(0, limit);

    const completed = [];
    const skipped = [];

    for (const job of queue) {
      const closet = job.ownerKind === 'character' ? job.record.character_closet || [] : job.record.user_closet || [];
      const pending = closet.filter((o) => needsCompletion(o));
      if (!pending.length) continue;

      const avatarUrl = await resolveAvatar(db, job.ownerKind, job.record.id, job.email);
      if (!avatarUrl) {
        skipped.push({ owner: job.name, reason: 'No finalized profile avatar — an outfit image has to show the real person.' });
        await db.entities.StarterOutfitIssuance.create({
          owner_kind: job.ownerKind,
          owner_id: job.id,
          owner_email: job.email,
          owner_name: job.name,
          issued_at: new Date().toISOString(),
          last_error: 'No finalized profile avatar on file.',
        }).catch(() => {});
        continue;
      }

      // ── WHAT THEY ARE ALREADY WEARING ─────────────────────────────────────
      const analysis = await db.integrations.Core.InvokeLLM({
        prompt: `This is the finalized profile avatar of ${job.name}. Describe exactly the clothing they are wearing in it, so it can be registered as a real outfit in their closet.

Rules:
- Describe ONLY garments, footwear, accessories and hair that are actually visible. Never invent a garment the photograph does not show, and never describe their body, face, age or figure.
- Itemize every visible garment as its own piece with its own piece_type (top, bottom, shoes, outerwear, dress, accessories, hat, bag).
- full_description is one or two sentences a stylist would use: name each visible garment with its colour, material and fit.
- wear_category: "sleepwear" only when they are wearing nightwear (pajamas, nightgown, robe, sleep shirt, lounge/sleep shorts). Otherwise "daily_casual".
- If a garment is genuinely absent (no visible shoes), leave that field empty rather than inventing one.`,
        file_urls: [avatarUrl],
        response_json_schema: ANALYSIS_SCHEMA,
      });

      const avatarLook = typeof analysis === 'string' ? JSON.parse(analysis) : analysis;
      const avatarCategory = avatarLook?.wear_category === 'sleepwear' ? 'sleepwear' : 'daily_casual';

      const updatedCloset = [...closet];
      const newPieces = [];
      let completedHere = 0;

      for (const starter of pending) {
        const isAvatarOutfit = starter.category === avatarCategory;

        // The avatar's own clothing is the authority for its category. The other category is a
        // second, complementary look for THIS person — never a copy of the first, never generic.
        let look = avatarLook;
        if (!isAvatarOutfit) {
          look = await db.integrations.Core.InvokeLLM({
            prompt: `Write the second starter outfit for ${job.name}, whose established look is already registered as their ${avatarCategory === 'sleepwear' ? 'sleepwear' : 'everyday casual'} outfit.

Established appearance from their own avatar: ${avatarLook?.full_description || ''}

Requirements:
- This is their ${starter.category === 'sleepwear' ? 'sleepwear' : 'everyday casual'} outfit, so it must be a complete, plausible look of that kind for this specific person.
- It must NOT repeat the garments already registered (${[avatarLook?.top, avatarLook?.bottom, avatarLook?.shoes].filter(Boolean).join(', ')}), and must suit their established style.
- Include footwear unless the look genuinely has none (sleepwear may be barefoot — say so).
- Itemize every garment as its own piece with its own piece_type.
- full_description is one or two sentences naming each garment with colour, material and fit.
- Never describe their body, face, age or figure.`,
            response_json_schema: LOOK_SCHEMA,
          });
        }

        const fields = lookFields(look);
        const imageUrl = await generateOutfitImage(db, job.name, { ...starter, ...fields }, avatarUrl);

        const index = updatedCloset.findIndex((o) => o.outfit_id === starter.outfit_id);
        if (index === -1) continue;

        updatedCloset[index] = {
          ...updatedCloset[index],
          ...fields,
          image_url: imageUrl,
          starter_completed_at: new Date().toISOString(),
          starter_avatar_category: avatarCategory,
        };

        // Pieces belong to this outfit only, and are never duplicated on a re-run.
        const existingLabels = new Set(
          [...closet, ...newPieces]
            .filter((p) => p?.type === 'piece' && p.outfit_id === starter.outfit_id)
            .map((p) => String(p.label || '').toLowerCase())
        );
        for (const piece of piecesFor(job.ownerKind, starter.outfit_id, look)) {
          if (existingLabels.has(String(piece.label).toLowerCase())) continue;
          existingLabels.add(String(piece.label).toLowerCase());
          newPieces.push(piece);
        }
        completedHere += 1;
      }

      // ── ONE WRITE PER PERSON, EVERYTHING ELSE PRESERVED ───────────────────
      if (job.ownerKind === 'character') {
        await db.entities.Character.update(job.record.id, {
          character_closet: [...updatedCloset, ...newPieces],
        });
      } else {
        await db.entities.UserSettings.update(job.record.id, {
          user_closet: updatedCloset,
          user_closet_pieces: [...(job.record.user_closet_pieces || []), ...newPieces],
        });
      }

      const issuance = await db.entities.StarterOutfitIssuance.filter(
        { owner_kind: job.ownerKind, owner_id: job.id },
        null,
        1
      ).catch(() => []);
      if (issuance?.[0]) {
        const stillPending = updatedCloset.some((o) => needsCompletion(o));
        await db.entities.StarterOutfitIssuance.update(issuance[0].id, {
          completed_at: stillPending ? null : new Date().toISOString(),
          last_error: '',
        }).catch(() => {});
      }

      completed.push({ owner: job.name, outfits_completed: completedHere, pieces_added: newPieces.length });
    }

    return Response.json({
      processed: completed.length,
      remaining_candidates: Math.max(0, characters.length + settings.length - queue.length),
      completed,
      skipped,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});