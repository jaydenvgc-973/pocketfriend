/**
 * resolveUserOutfitContext — THE SINGLE OUTFIT AUTHORITY FOR USER IMAGE GENERATION.
 *
 * Mirrors resolveCharacterOutfitContext for the user (who has no uniforms).
 *
 * AUTHORITY ORDER:
 *   ROTATION ON:
 *     1. Today's Special Occasion (StoryEvent with user_participant.user_id, keyword match)
 *     2. today_category_outfit_overrides (date-scoped per-category override, ET-aware)
 *     3. Day-stable closet rotation by resolved category chain
 *   ROTATION OFF:
 *     1. manual_category_selections (persistent per-category selection)
 *     2. user_current_outfit (legacy manual field)
 *     3. Day-stable rotation fallback
 *
 * TIMEZONE: All date comparisons use America/New_York (Eastern Time).
 *           UTC is forbidden as an application time reference.
 */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// ── FALLBACK CHAINS ────────────────────────────────────────────────────────────
const FALLBACK_CHAINS: Record<string, string[]> = {
  sleepwear: ['sleepwear', 'lounge', 'daily_casual'],
  bath: ['bath', 'sleepwear', 'lounge'],
  swimwear: ['swimwear', 'gym', 'daily_casual'],
  gym: ['gym', 'outdoor', 'daily_casual'],
  // The established sequences: Employment → Daily Casual, Formal → Daily Casual,
  // Special Occasion → Daily Casual, Church → Formal → Daily Casual. Formal never stands in
  // for an employment outfit, and an employment outfit never stands in for Formal.
  work: ['work', 'daily_casual'],
  formal: ['formal', 'daily_casual'],
  church: ['church', 'formal', 'daily_casual'],
  nightlife: ['nightlife', 'date_night', 'daily_casual'],
  date_night: ['date_night', 'nightlife', 'daily_casual'],
  school: ['school', 'daily_casual'],
  lounge: ['lounge', 'daily_casual'],
  outdoor: ['outdoor', 'daily_casual'],
  special: ['special', 'daily_casual'],
  // Performing on stage — the performance outfit, then Daily Casual. Never reached by
  // ordinary daily rotation: on_stage belongs to no rotation group.
  on_stage: ['on_stage', 'daily_casual'],
  daily_casual: ['daily_casual', 'outdoor', 'lounge'],
};

/**
 * The clothing this person actually owns, chosen for the circumstance when the chain has
 * nothing in it.
 *
 * Reached ONLY when the intended outfit and its fallback genuinely do not exist — never
 * because a retrieval failed (settings are re-read and reported as unavailable instead).
 * What they own is still theirs to wear: at a bar a workout outfit is a better answer than
 * pyjamas, at work pyjamas are not an answer at all, and someone who owns one outfit wears
 * that one. On Stage Appearance is never picked here: it is worn for a performance, not for
 * a day. The pick is day-stable, so a new picture or a room change never dresses them
 * differently.
 */
function pickOwnedOutfitForContext(outfits: any[], targetCategory: string, stableIndex: number) {
  const pool = (outfits || []).filter((o: any) => o?.outfit_id && o.category !== 'on_stage');
  if (!pool.length) return null;

  const leastAppropriate = ['sleepwear', 'bath', 'swimwear'];
  const homeContext = targetCategory === 'lounge' || targetCategory === 'sleepwear' || targetCategory === 'bath';
  const workContext = targetCategory === 'work' || targetCategory === 'school';

  let candidates = homeContext ? pool : pool.filter((o: any) => !leastAppropriate.includes(o.category));
  if (workContext) candidates = candidates.filter((o: any) => !['sleepwear', 'bath'].includes(o.category));
  if (!candidates.length) candidates = pool;
  if (candidates.length === 1) return candidates[0];

  const preference = workContext
    ? ['daily_casual', 'outdoor', 'work', 'school', 'lounge', 'gym', 'nightlife', 'date_night', 'special', 'formal', 'church']
    : ['daily_casual', 'outdoor', 'lounge', 'nightlife', 'date_night', 'special', 'work', 'school', 'formal', 'church', 'gym'];
  for (const cat of preference) {
    const inCat = candidates.filter((o: any) => o.category === cat);
    if (inCat.length > 0) return inCat[stableIndex % inCat.length];
  }
  return candidates[stableIndex % candidates.length];
}

const OCCASION_KEYWORDS: Array<[RegExp, string]> = [
  [/\b(wedding|bridesmaid|groomsman|wedding guest|rehearsal dinner|funeral|memorial|viewing|wake|burial|celebration of life|gala|black tie|fundraiser|charity ball|red carpet|awards?|premiere|graduation|commencement|ceremony|prom)\b/i, 'formal'],
  [/\b(date night|romantic|anniversary|candlelit|valentine)\b/i, 'date_night'],
  [/\b(club|nightclub|party|birthday party|bar hop|night out)\b/i, 'nightlife'],
  [/\b(church|worship|mass|baptism|communion|service|bible study)\b/i, 'church'],
];

// ── CATEGORY RESOLVER ─────────────────────────────────────────────────────────
// Copied from resolveCharacterOutfitContext — gives the user closet the SAME
// contextual category resolution as the character closet (gym→gym, workplace→work,
// religion→church, home→lounge, etc.).
function resolveTargetCategory(character: any, locationCategory: string | null): string {
  const presence = character?.resolved_presence_status || character?.location_status || '';
  const activity = (character?.current_activity || '').toLowerCase();

  if (/bath|shower|grooming/.test(activity)) return 'bath';
  if (presence === 'sleeping' || presence === 'napping' || presence === 'passed_out') return 'sleepwear';
  if (/\b(sleep|nap|asleep|bedtime|going to sleep)\b/.test(activity)) return 'sleepwear';

  if (/\b(swim|pool|beach|ocean|water park|sunbath)\b/.test(activity)) return 'swimwear';
  if (/\b(gym|workout|exercise|lifting|cardio|yoga|jogging|running|training)\b/.test(activity)) return 'gym';
  if (locationCategory === 'gym') return 'gym';

  if (presence === 'at_work') return 'work';
  if (/\b(working|at work|work shift|on the clock)\b/.test(activity)) return 'work';
  // Visiting a business never establishes that the person works there: only a workplace
  // building (and their own recorded work presence, checked above) does.
  if (locationCategory === 'workplace') return 'work';

  if (/\b(church|worship|mass|prayer|service)\b/.test(activity)) return 'church';
  if (locationCategory === 'religion') return 'church';

  if (/\b(wedding|funeral|gala|graduation|ceremony|formal event|black tie)\b/.test(activity)) return 'formal';
  if (/\b(club|nightclub|party|going out|night out|bar hopping)\b/.test(activity)) return 'nightlife';
  if (locationCategory === 'social') return 'nightlife';
  if (/\b(date|date night|romantic dinner|anniversary)\b/.test(activity)) return 'date_night';

  if (/\b(school|class|campus|lecture|study|college|university)\b/.test(activity)) return 'school';
  if (locationCategory === 'school' || locationCategory === 'education') return 'school';

  // Home loungewear applies ONLY when the user is actually at a home location.
  if (locationCategory === 'home') return 'lounge';
  if (!locationCategory && presence === 'home') return 'lounge';
  if (/\b(relaxing|chilling|lounging|watching tv|at home)\b/.test(activity)) return 'lounge';

  return 'daily_casual';
}

function buildOutfitText(outfit: any): string | null {
  if (!outfit) return null;
  const parts = [outfit.top, outfit.bottom, outfit.shoes, outfit.outerwear, outfit.accessories]
    .filter(Boolean)
    .map((p: any) => {
      const t = String(p).trim();
      if (/^(n\/?a|none|-)$/i.test(t)) return null;
      if (/^(shirtless|no top|no shirt)$/i.test(t)) return 'No shirt / bare torso';
      return t;
    })
    .filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  const fd = outfit.full_description?.trim();
  if (fd && !/\b(cinematic|chiaroscuro|dramatic lighting|editorial photography|fine art|low-key lighting|sculptural anatomy|artistic composition|museum.quality|photorealistic|ultra.detailed|high.resolution|bokeh|dramatic shadow|noir atmosphere|hyper.realistic|studio lighting|professional photography|stock photo)\b/i.test(fd)) {
    return fd;
  }
  return null;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    // categoryOverride — the circumstance itself has established what is worn (a performance
    // on stage asks for the closet's On Stage Appearance outfit). It sits BELOW a manual
    // Change Clothes selection and replaces only the contextual category, so the closet's
    // own selection rules still choose the outfit.
    const { ownerEmail, locationCategory, locationId, activity, categoryOverride } = await req.json();
    const requestingEmail = ownerEmail || user.email;

    // Water is read the same way the Character Closet reads it: from the person's own activity.
    const activityText = String(activity || '');
    const isWaterActivity = /\b(bath|bathing|shower|showering|swim|swimming|pool|ocean|beach|hot tub|jacuzzi|sauna)\b/i.test(activityText);

    // ── FETCH USER SETTINGS ─────────────────────────────────────────────────
    // A transient read failure must never be reported as "this account has no settings":
    // that silently drops the person's entire outfit — and every Always Wear piece with it.
    const readSettings = async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const rows = await base44.asServiceRole.entities.UserSettings
          .filter({ owner_email: requestingEmail }, null, 1)
          .catch((e: any) => {
            console.warn(`[resolveUserOutfitContext] settings read failed (attempt ${attempt + 1}): ${e?.message}`);
            return null;
          });
        if (Array.isArray(rows)) return rows[0] || null;
        await new Promise((r) => setTimeout(r, 1200));
      }
      return undefined;
    };
    const settings = await readSettings();
    if (settings === undefined) {
      console.error(`[resolveUserOutfitContext] settings could not be read for ${requestingEmail}`);
      return Response.json({ text: null, source: 'settings_unavailable', category: null });
    }
    if (!settings) {
      console.warn(`[resolveUserOutfitContext] No UserSettings record for ${requestingEmail}`);
      return Response.json({ text: null, source: 'no_settings', category: null });
    }

    const closet = settings.user_closet || [];
    const outfits = closet.filter((o: any) => o.outfit_id);

    // ── ALWAYS WEAR ──────────────────────────────────────────────────────────
    // Pieces marked Always Wear accompany whatever outfit is worn — in every rotation
    // category and on every manual selection — without editing a single saved outfit.
    // Never a duplicate: an outfit that already contains the piece gains nothing.
    //
    // JEWELRY IS NOT CLOTHING — the same rule the Character Closet follows. A wedding ring,
    // a sentimental necklace, a religious pendant, a bracelet: worn ON the body, not put on
    // with an outfit. Changing clothes, entering water or washing does not establish that
    // they came off, so jewelry is never dropped for a swim, a bath or a shower. Hats, bags
    // and ordinary clothing accessories keep those contextual exclusions. The existing piece
    // type and the piece's own name/description decide what is jewelry.
    const JEWELRY_WORDS = /\b(ring|rings|wedding band|wedding bands|engagement ring|necklace|necklaces|pendant|pendants|chain|locket|rosary|bracelet|bracelets|bangle|bangles|anklet|anklets|earring|earrings|stud|studs|hoop|hoops|brooch|brooches|cufflink|cufflinks|cuff link|cuff links|jewelry|jewellery|piercing|piercings|nose ring|lip ring|belly ring|wristwatch|wrist watch)\b/i;
    const pieceIsJewelry = (piece: any): boolean =>
      piece?.piece_type === 'accessories'
      && JEWELRY_WORDS.test(`${piece.label || ''} ${piece.description || ''}`);

    const alwaysWearPieces = (settings.user_closet_pieces || [])
      .filter((p: any) => p && p.is_always_wear === true);

    // `context` says what the person is dressed for. Jewelry is worn in every one of them;
    // every other Always Wear piece is left off for water.
    let wearContext: 'outfit' | 'water' = isWaterActivity ? 'water' : 'outfit';
    const withAlwaysWear = (text: string | null, context: 'outfit' | 'water' = 'outfit'): string | null => {
      if (!text || alwaysWearPieces.length === 0) return text;
      const worn = String(text).toLowerCase();
      const additions: string[] = [];
      for (const piece of alwaysWearPieces) {
        if (context !== 'outfit' && !pieceIsJewelry(piece)) continue;
        const label = String(piece.label || '').trim();
        const description = String(piece.description || '').trim();
        const name = (label || description).toLowerCase();
        if (!name || worn.includes(name)) continue;
        additions.push(description || label);
      }
      return additions.length ? `${text}, ${additions.join(', ')}` : text;
    };

    // ── PRIORITY 0: EXPLICIT SCENE OUTFIT (manual Change Clothes selection) ──
    // Honored ABOVE all automatic logic (special occasion, rotation, category
    // fallback) for the exact location where the user manually chose it via
    // Scene > Change Clothes. Scope: the stored location_id must match the request
    // locationId. Category is NEVER considered here — the user may wear any stored
    // outfit regardless of the location's expected category.
    const explicitSceneOutfit = settings.scene_explicit_outfit;
    // An explicit outfit with NO location is what the user is CURRENTLY WEARING: it stays
    // worn through travel, another zone, a new scene and any other image, until they change
    // clothes again. One saved for a place still applies at that place only.
    const explicitApplies = !!explicitSceneOutfit?.outfit_id
      && (!explicitSceneOutfit.location_id || (!!locationId && explicitSceneOutfit.location_id === locationId));
    if (explicitApplies) {
      const explicitOutfit = outfits.find((o: any) => o.outfit_id === explicitSceneOutfit.outfit_id);
      if (explicitOutfit) {
        const t = buildOutfitText(explicitOutfit) || explicitOutfit.label?.trim() || null;
        if (t) {
          console.log(`[resolveUserOutfitContext] ✅ SCENE_EXPLICIT outfit_id="${explicitSceneOutfit.outfit_id}" at location="${locationId}" (category="${explicitOutfit.category || 'none'}")`);
          return Response.json({ text: withAlwaysWear(t, wearContext), source: 'scene_explicit_outfit', category: explicitOutfit.category || null, outfit_id: explicitOutfit.outfit_id });
        }
      }
    }

    if (!outfits.length) {
      const co = settings.user_current_outfit;
      const t = co ? buildOutfitText(co) || co.label?.trim() || null : null;
      return Response.json({ text: withAlwaysWear(t, wearContext), source: t ? 'user_current_outfit_no_closet' : 'no_closet', category: null });
    }

    // ── EASTERN TIME TODAY ──────────────────────────────────────────────────
    const etNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
    const todayStr = `${etNow.getFullYear()}-${String(etNow.getMonth() + 1).padStart(2, '0')}-${String(etNow.getDate()).padStart(2, '0')}`;
    const dayOfYear = Math.floor((etNow - new Date(etNow.getFullYear(), 0, 0)) / 86400000);
    const idHash = (requestingEmail || 'user').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    const stableIndex = dayOfYear + idHash;

    // ── SPECIAL OCCASION (StoryEvent today with user_participant.user_id) ───
    let specialOccasionCategory: string | null = null;
    try {
      const events = await base44.asServiceRole.entities.StoryEvent.filter({ owner_email: requestingEmail }, '-event_date', 100).catch(() => []);
      for (const ev of (events || [])) {
        if (!ev?.event_date || ev.event_date !== todayStr) continue;
        if (ev.user_participant?.user_id !== user.id) continue;
        const text = `${ev.title || ''} ${ev.plot || ''} ${ev.additional_notes || ''}`;
        for (const [pat, cat] of OCCASION_KEYWORDS) {
          if (pat.test(text)) { specialOccasionCategory = cat; break; }
        }
        if (specialOccasionCategory) break;
      }
    } catch (e) { /* non-blocking */ }

    // ── RESOLVE LOCATION CATEGORY ──────────────────────────────────────────
    let resolvedLocCategory = locationCategory || null;
    if (!resolvedLocCategory && locationId) {
      try {
        const locs = await base44.asServiceRole.entities.LocationReference.filter({ id: locationId }, null, 1).catch(() => []);
        resolvedLocCategory = locs?.[0]?.category || null;
      } catch (e) { /* non-blocking */ }
    }

    // ── PSEUDO-CHARACTER ──────────────────────────────────────────────────────
    // Maps user settings to the fields that resolveTargetCategory expects.
    // This gives the user closet the SAME contextual category resolution as the
    // character closet — location category drives the outfit category (gym→gym,
    // workplace→work, religion→church, home→lounge, etc.) instead of the old
    // simplified "home→lounge, everything else→daily_casual" check.
    const pseudoChar: any = {
      id: requestingEmail || 'user',
      resolved_presence_status: settings.user_presence_status === 'present' ? 'home' : '',
      resolved_current_location_id: settings.user_current_location_id || null,
      current_activity: activityText,
      sleep_start_time: null,
    };

    // ── TARGET CATEGORY: established circumstance > special occasion > context ──
    const targetCategory = categoryOverride || specialOccasionCategory || resolveTargetCategory(pseudoChar, resolvedLocCategory);

    // A swim, a bath or a shower leaves jewelry on and takes every other Always Wear piece off.
    if (targetCategory === 'bath' || targetCategory === 'swimwear') wearContext = 'water';

    const chain = FALLBACK_CHAINS[targetCategory] || ['daily_casual', 'lounge'];
    const rotationEnabled = settings.user_outfit_rotation_enabled === true;

    console.log(`[resolveUserOutfitContext] user="${requestingEmail}" target="${targetCategory}" rotation=${rotationEnabled ? 'ON' : 'OFF'} special=${specialOccasionCategory || 'none'} loc=${resolvedLocCategory || 'none'}`);

    // ── ROTATION ON ──────────────────────────────────────────────────────────
    if (rotationEnabled) {
      // ── ROTATION GROUP — THE SAME OUTFIT THE APP SHOWS AS "CURRENTLY WEARING" ──
      // The user closet resolves ONE outfit per rotation GROUP for today, exactly as the
      // character closet does. Selecting inside a single category here chose a different
      // outfit than the one displayed — a picture wearing another day's clothes.
      const ROTATION_GROUPS: Record<string, string[]> = {
        'Home': ['lounge', 'sleepwear', 'bath'],
        'Daily Wear': ['daily_casual', 'outdoor', 'school'],
        'Gym / Workout': ['gym'],
        'Swimming': ['swimwear'],
        'Special Occasion': ['nightlife', 'date_night', 'special'],
        'Employment': ['work'],
        'Formal': ['formal', 'church'],
      };
      const _catOrder = ['lounge', 'sleepwear', 'bath', 'daily_casual', 'outdoor', 'school', 'gym', 'swimwear', 'nightlife', 'date_night', 'special', 'work', 'formal', 'church'];
      const _groupName = Object.keys(ROTATION_GROUPS).find(g => ROTATION_GROUPS[g].includes(targetCategory)) || null;
      if (_groupName) {
        const _groupCats = ROTATION_GROUPS[_groupName];
        const _groupPool = outfits.filter((o: any) => _groupCats.includes(o.category));
        const _ov = settings.user_today_category_outfit_overrides;
        if (_ov?.date && _ov?.overrides && _ov.date === todayStr) {
          for (const cat of _groupCats) {
            const overrideId = _ov.overrides[cat];
            if (!overrideId) continue;
            const outfit = _groupPool.find((o: any) => o.outfit_id === overrideId);
            const t = outfit ? buildOutfitText(outfit) || outfit.label?.trim() || null : null;
            if (t) return Response.json({ text: withAlwaysWear(t, wearContext), source: 'today_category_override', category: cat });
          }
        }
        const _numbered = _groupPool
          .filter((o: any) => o.rotation_number != null && o.rotation_number !== "")
          .sort((a: any, b: any) => (_catOrder.indexOf(a.category) - _catOrder.indexOf(b.category)) || (Number(a.rotation_number) - Number(b.rotation_number)));
        if (_numbered.length > 0) {
          const _seen = new Set<string>();
          let _dup = false;
          for (const o of _numbered) {
            const k = `${o.category}#${Number(o.rotation_number)}`;
            if (_seen.has(k)) { _dup = true; break; }
            _seen.add(k);
          }
          if (!_dup) {
            const picked = _numbered[stableIndex % _numbered.length];
            const t = buildOutfitText(picked) || picked.label?.trim() || null;
            if (t) {
              console.log(`[resolveUserOutfitContext] ✅ ROTATION_GROUP "${_groupName}" idx=${stableIndex % _numbered.length}/${_numbered.length} cat="${picked.category}" → "${t.substring(0, 80)}"`);
              return Response.json({ text: withAlwaysWear(t, wearContext), source: 'rotation_group_today', category: picked.category });
            }
          }
        }
      }

      // P1/P2: today_category_outfit_overrides (date-scoped, ET-authoritative) + day-stable
      // rotation by category chain, resolved TOGETHER.
      //
      // The category in use is the FIRST category in the chain that actually owns clothing.
      // A manual "wear today" selection belongs to that one slot and is honoured there —
      // it is never worn in place of another category's own outfits. This keeps the user's
      // chosen Daily Casual outfit through a gym trip without replacing their Work or
      // Lounge clothing, with the same rule the character resolver applies.
      const overrideState = settings.user_today_category_outfit_overrides;
      const todayOverrides = (overrideState?.date && overrideState?.overrides && overrideState.date === todayStr)
        ? overrideState.overrides
        : null;
      // P2: Day-stable closet rotation by category chain — SAME rotation_number-aware
      // selection as resolveCharacterOutfitContext. Outfits with rotation_number are
      // sorted ascending and cycled by day-index. Favorites are prioritized among
      // unnumbered outfits. This keeps the user closet parity with the character closet.
      for (const cat of chain) {
        const pool = outfits.filter((o: any) => o.category === cat);
        if (!pool.length) continue;
        const overrideId = todayOverrides?.[cat];
        if (overrideId) {
          const overrideOutfit = outfits.find((o: any) => o.outfit_id === overrideId);
          const overrideText = overrideOutfit ? buildOutfitText(overrideOutfit) || overrideOutfit.label?.trim() || null : null;
          if (overrideText) {
            console.log(`[resolveUserOutfitContext] ✅ TODAY_OVERRIDE cat="${cat}" → "${overrideText.substring(0, 80)}"`);
            return Response.json({ text: withAlwaysWear(overrideText, wearContext), source: 'today_category_override', category: cat });
          }
        }
        const numbered = pool
          .filter((o: any) => o.rotation_number != null && o.rotation_number !== "")
          .sort((a: any, b: any) => Number(a.rotation_number) - Number(b.rotation_number));
        const unnumbered = pool.filter((o: any) => o.rotation_number == null || o.rotation_number === "");
        const favorites = unnumbered.filter((o: any) => o.is_favorite);
        const candidates = numbered.length > 0
          ? numbered
          : (favorites.length > 0 ? favorites : unnumbered);
        if (!candidates.length) continue;
        const picked = candidates[stableIndex % candidates.length];
        const t = buildOutfitText(picked) || picked.label?.trim() || null;
        if (t) {
          console.log(`[resolveUserOutfitContext] ✅ ROTATION_ON cat="${cat}" idx=${stableIndex % candidates.length}/${candidates.length} rot_num=${picked.rotation_number ?? 'none'} → "${t.substring(0, 80)}"`);
          return Response.json({ text: withAlwaysWear(t, wearContext), source: 'closet_rotation', category: cat });
        }
      }
      console.warn(`[resolveUserOutfitContext] ROTATION_ON chain miss for "${targetCategory}"`);
      // Someone who is actually washing wears nothing but their jewelry: a bath outfit the
      // closet does not have must not also strip the ring they never take off.
      if (targetCategory === 'bath') {
        return Response.json({
          text: withAlwaysWear('nothing worn — they are washing right now; no towel, no robe and no outfit while they are under the water', 'water'),
          source: 'bath_no_outfit',
          category: 'bath',
        });
      }
      // The chain missed: the intended outfit and its fallbacks genuinely do not exist.
      // That is not the same as owning nothing — clothing this person does own is still
      // theirs to wear, and the picture must never fall back to an avatar's clothing while
      // a closet exists. What they own is chosen for the circumstance, once and stably.
      const owned = pickOwnedOutfitForContext(outfits, targetCategory, stableIndex);
      if (owned) {
        const ownedText = buildOutfitText(owned) || owned.label?.trim() || null;
        if (ownedText) {
          console.log(`[resolveUserOutfitContext] ✅ CONTEXTUAL_OWNED cat="${owned.category}" (chain miss for "${targetCategory}") → "${ownedText.substring(0, 80)}"`);
          return Response.json({ text: withAlwaysWear(ownedText, wearContext), source: 'closet_contextual_owned', category: owned.category });
        }
      }
      return Response.json({ text: null, source: 'closet_chain_miss', category: targetCategory });
    }

    // ── ROTATION OFF ─────────────────────────────────────────────────────────
    // Rotation OFF — P1: manual_category_selections (persistent per-category selection)
    const manualSelections = settings.user_manual_category_selections;
    if (manualSelections) {
      for (const cat of chain) {
        const selectedId = manualSelections[cat];
        if (selectedId) {
          const outfit = outfits.find((o: any) => o.outfit_id === selectedId);
          const t = outfit ? buildOutfitText(outfit) || outfit.label?.trim() || null : null;
          if (t) {
            console.log(`[resolveUserOutfitContext] ✅ ROTATION_OFF manual cat="${cat}" → "${t.substring(0, 80)}"`);
            return Response.json({ text: withAlwaysWear(t, wearContext), source: 'rotation_off_manual_category', category: cat });
          }
        }
      }
    }
    // P2: user_current_outfit is the authority. null = nothing selected.
    // Do NOT auto-pick from closet — null is a valid "no outfit selected" state.
    const co = settings.user_current_outfit;
    if (!co || (!co.outfit_id && !buildOutfitText(co))) {
      console.log(`[resolveUserOutfitContext] ROTATION_OFF no selection (user_current_outfit=null) — returning null`);
      return Response.json({ text: null, source: 'rotation_off_no_selection', category: null });
    }
    // user_current_outfit is set — use it directly (it IS the outfit object, not just an id reference)
    const t = buildOutfitText(co) || co.label?.trim() || null;
    if (t) {
      console.log(`[resolveUserOutfitContext] ✅ ROTATION_OFF user_current_outfit → "${t.substring(0, 80)}"`);
      return Response.json({ text: withAlwaysWear(t, wearContext), source: 'user_current_outfit', category: co.category || targetCategory });
    }
    // user_current_outfit exists but has no usable text — treat as null
    console.warn(`[resolveUserOutfitContext] ROTATION_OFF user_current_outfit has no usable text — returning null`);
    return Response.json({ text: null, source: 'rotation_off_no_selection', category: null });
  } catch (error) {
    console.error('[resolveUserOutfitContext] Fatal:', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});