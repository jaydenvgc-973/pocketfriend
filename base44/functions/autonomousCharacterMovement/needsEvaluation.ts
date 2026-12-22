/**
 * needsEvaluation.ts
 *
 * The Life Needs evaluation, kept in one place so the movement loop and every other reader
 * share one definition of a need's significance and of what a place can actually provide.
 *
 * ── THE VALUE IS A POSITION ON ONE NEED'S OWN SCALE ──────────────────────────
 * The eight Life Needs were established as different aspects of a life, each with its own
 * meaning, its own rate of deterioration and its own consequences. The same percentage does
 * not mean the same thing across them: 50 Mental is a critical concern, 50 Energy is ordinary
 * reduced energy, 50 Hygiene is an ordinary condition. So significance is read from the need's
 * identity first and its value second — never from the value alone.
 *
 * The bands below restate each need's ESTABLISHED progression (the ones already used by the
 * needs simulation, the energy philosophy and the prompt blocks). They are not new thresholds:
 * they are the same meanings, applied per need instead of to all eight at once.
 *
 *   0 = no concern     1 = developing     2 = pressing     3 = serious     4 = emergency
 *
 * Emergency (level 4) is reserved for the needs where it is established — hunger, energy,
 * health. Mental, hygiene, comfort and financial reach level 3 at most: a severe mental or
 * hygiene condition is serious and gets strong behavioural weight, but it is not the same
 * thing as a medical emergency, and financial is a resource condition, not a physical one.
 */

// ── EACH NEED'S OWN SCALE ─────────────────────────────────────────────────────
// Read top-down: the first threshold the value reaches is that need's level.
const NEED_SCALES = {
  // Food and nourishment. Eating may happen long before hunger is significant — at home with
  // food, at 50, or simply because an opportunity or a preference is there. Concern starts
  // when hunger is genuinely building, not when it is merely noticeable.
  hunger:    [[60, 0], [50, 1], [35, 2], [20, 3], [0, 4]],
  // Available energy, tiredness and recovery. Sleep is possible at ANY level; declining
  // energy makes rest more significant; at 25 and below stale or interruptible circumstances
  // must not prevent legitimate sleep; at 10 and below sleep takes priority.
  energy:    [[60, 0], [40, 1], [25, 2], [10, 3], [0, 4]],
  // Need for interpersonal connection. Being home is not isolation and being in public is not
  // meaningful interaction — the value is the need for connection, which builds gradually.
  social:    [[65, 0], [50, 1], [30, 2], [15, 3], [0, 4]],
  // Physical health and medical circumstances. A serious condition is serious on its own
  // terms; a medical need is never judged by the scale used for a shower or an outing.
  health:    [[70, 0], [50, 1], [30, 2], [15, 3], [0, 4]],
  // Mental and emotional well-being. Deliberately slow: 60s is mild concern, 50s moderate,
  // below 50 is critical concern. Small positive experiences can lift it, so it must be
  // acted on well before it is severe — but it is never treated as a medical emergency.
  mental:    [[70, 0], [60, 1], [50, 2], [40, 3], [0, 3]],
  // Personal care. 50 is an ORDINARY condition, not a requirement: 40 is when body odour
  // begins to be noticeable, 30 is when a person should actively seek a shower, 20 is serious
  // neglect. A character may freshen up earlier from personality, routine or opportunity.
  hygiene:   [[50, 0], [40, 1], [25, 2], [10, 3], [0, 3]],
  // Comfort in the environment and circumstances. Its own domain — never carrying the
  // urgency of hunger, energy, mental or health at the same number.
  comfort:   [[50, 0], [35, 1], [20, 2], [0, 2]],
  // Financial circumstances. A resource condition that governs what is affordable and
  // appropriate; it never becomes emergency movement or medical intervention.
  financial: [[50, 0], [35, 1], [20, 2], [0, 2]],
};

const DEFAULT_SCALE = NEED_SCALES.hunger;

export const NEED_KEYS = Object.keys(NEED_SCALES);

/** The level at which this need's concern begins (its own scale's first band edge). */
export function needConcernStart(key) {
  const scale = NEED_SCALES[key] || DEFAULT_SCALE;
  return scale[1][0];
}

/** How significant this need's condition is, read from the need's own scale. */
export function needLevel(key, value) {
  const scale = NEED_SCALES[key] || DEFAULT_SCALE;
  const v = Number.isFinite(value) ? value : 100;
  for (const [threshold, level] of scale) {
    if (v >= threshold) return level;
  }
  return scale[scale.length - 1][1];
}

/**
 * Significance of a need value.
 *
 * The need's identity is part of the question, so it is a required part of the call. The
 * previous blanket reading (one scale for all eight) is what produced identical behaviour for
 * 50 Mental and 50 Hygiene; there is no path back to it here.
 */
export function urgencyLevel(value, key) {
  return needLevel(key, value);
}

/** Needs at or above the given level, with their own level and value. */
export function needsAtLeast(vals, minLevel = 1) {
  return Object.entries(vals)
    .map(([key, value]) => ({ key, value, level: needLevel(key, value) }))
    .filter((n) => n.level >= minLevel)
    .sort((a, b) => b.level - a.level || a.value - b.value);
}

/**
 * The need that most deserves the character's attention.
 *
 * NOT the lowest number. A lower number in a need with a gentle scale (hygiene, comfort) is
 * less consequential than a mid number in a need whose own scale says it is serious (mental,
 * health). Ranking is by the need's own level first, then by how far into that need's own
 * concern it has gone — so 45 Mental outranks 40 Hygiene, and 50 Mental outranks 50 Energy.
 */
export function highestUrgencyEntry(vals) {
  const entries = Object.entries(vals).map(([key, value]) => {
    const level = needLevel(key, value);
    const start = needConcernStart(key);
    const depth = start > 0 ? Math.max(0, (start - value) / start) : 0;
    return { key, value, urgency: level, level, depth };
  });
  entries.sort((a, b) => b.level - a.level || b.depth - a.depth || a.value - b.value);
  return entries[0];
}

/**
 * What the place the character is standing in can actually provide.
 *
 * Returns { quality: 'fully'|'partially'|'weakly'|'not', detail, per_need }.
 * It is a FACTOR in the stay-vs-travel decision, never a hard block.
 *
 * `needs` selects which needs to evaluate — normally every need the character is actually
 * carrying (a developing concern included), which is what allows preventative action. A
 * developing need is evaluated AS ITSELF at its real value; it is never re-labelled as urgent
 * to get it through this check.
 */
export function satisfactionQuality(char, vals, currentLoc, { needs = null } = {}) {
  if (!currentLoc) return { quality: 'no_location', detail: 'No current location' };

  const selected = needs && needs.length
    ? needs.map((key) => ({ key, value: vals[key], level: needLevel(key, vals[key]) }))
    : needsAtLeast(vals, 1);

  if (selected.length === 0) return { quality: 'no_need', detail: 'No developing need' };

  const cat = (currentLoc.category || '').toLowerCase();
  const qualities = [];

  for (const { key, value: val, level: urg } of selected) {
    if (key === 'hunger') {
      if (cat === 'home')
        qualities.push({ key, quality: 'fully', detail: 'Can cook/eat at home' });
      else if (cat === 'food_drink')
        qualities.push({ key, quality: 'fully', detail: 'At a food venue' });
      else if (cat === 'grocery')
        qualities.push({ key, quality: 'fully', detail: 'Can buy food' });
      else if (cat === 'workplace' && char.resolved_presence_status === 'at_work')
        qualities.push({ key, quality: 'partially', detail: 'May eat at work' });
      else
        qualities.push({ key, quality: 'not', detail: 'No food available here' });
    }
    else if (key === 'energy') {
      if (cat === 'home')
        qualities.push({ key, quality: 'fully', detail: 'Can rest at home' });
      else
        qualities.push({ key, quality: 'not', detail: 'Cannot properly rest here' });
    }
    else if (key === 'social') {
      if (cat === 'social' || cat === 'food_drink')
        qualities.push({ key, quality: 'fully', detail: 'Real in-person social interaction available' });
      else if (cat === 'outdoor' || cat === 'community')
        qualities.push({ key, quality: 'fully', detail: 'Public space with social possibilities' });
      else if (cat === 'workplace' && char.resolved_presence_status === 'at_work')
        qualities.push({ key, quality: 'partially', detail: 'Coworker interaction available' });
      else if (cat === 'school')
        qualities.push({ key, quality: 'partially', detail: 'Peer interaction available' });
      else if (cat === 'home') {
        if (urg <= 1 && val >= 40)
          qualities.push({ key, quality: 'fully', detail: 'Text/call sufficient for a mild social need' });
        else if (urg >= 2 || val < 30)
          qualities.push({ key, quality: 'weakly', detail: 'Only text/call at home — in-person would be better' });
        else
          qualities.push({ key, quality: 'partially', detail: 'Text/call possible but in-person better' });
      }
      else {
        if (val < 30)
          qualities.push({ key, quality: 'weakly', detail: 'Only text/call available' });
        else
          qualities.push({ key, quality: 'partially', detail: 'Text/call is possible' });
      }
    }
    else if (key === 'hygiene') {
      if (cat === 'home')
        qualities.push({ key, quality: 'fully', detail: 'Can shower/groom at home' });
      else if (cat === 'gym') {
        const features = (currentLoc.features || []).map(f => f.toLowerCase());
        if (features.some(f => f.includes('shower') || f.includes('locker')))
          qualities.push({ key, quality: 'partially', detail: 'Gym has shower/locker facilities' });
        else
          qualities.push({ key, quality: 'weakly', detail: 'Gym without showers' });
      }
      else
        qualities.push({ key, quality: 'not', detail: 'No hygiene facilities here' });
    }
    else if (key === 'comfort') {
      if (cat === 'home')
        qualities.push({ key, quality: 'fully', detail: 'Home is comfortable' });
      else if (cat === 'outdoor')
        qualities.push({ key, quality: 'partially', detail: 'Change of scenery helps' });
      else
        qualities.push({ key, quality: 'weakly', detail: 'Limited comfort options' });
    }
    else if (key === 'health') {
      if (cat === 'medical')
        qualities.push({ key, quality: 'fully', detail: 'Medical facility' });
      else if (cat === 'home' && urg <= 2)
        qualities.push({ key, quality: 'partially', detail: 'Can rest at home' });
      else
        qualities.push({ key, quality: 'not', detail: 'Cannot address health here' });
    }
    else if (key === 'mental') {
      if (cat === 'home' || cat === 'outdoor' || cat === 'religion')
        qualities.push({ key, quality: 'fully', detail: 'Calm environment' });
      else if (cat === 'gym')
        qualities.push({ key, quality: 'partially', detail: 'Exercise helps mental state' });
      else
        qualities.push({ key, quality: 'weakly', detail: 'Limited mental recovery' });
    }
    else if (key === 'financial') {
      // A resource condition: what this place costs is the question, not whether it "cures" it.
      qualities.push({ key, quality: 'partially', detail: 'Affordability decides whether this is appropriate' });
    }
    else {
      qualities.push({ key, quality: 'not', detail: `Cannot satisfy ${key}` });
    }
  }

  const rank = { fully: 3, partially: 2, weakly: 1, not: 0 };
  qualities.sort((a, b) => rank[a.quality] - rank[b.quality]);
  const worst = qualities[0];
  const allDetails = qualities.map(q => `${q.key}:${q.quality}`).join(', ');

  return {
    quality: worst.quality,
    detail: `${worst.detail} [${allDetails}]`,
    per_need: qualities,
  };
}