/**
 * needsEvaluation.ts
 *
 * The established Life Needs evaluation, kept in one place so the movement loop and every
 * other reader share one definition of urgency and of what a place can actually provide.
 *
 * Behaviour is unchanged: this is the same scale and the same per-need rules that have always
 * decided whether a place satisfies a need. It is extracted, not rewritten.
 */

// ── URGENCY LEVEL ──────────────────────────────────────────────────────────────
// 0 = none | 1 = awareness | 2 = urgent | 3 = high | 4 = emergency
export function urgencyLevel(value) {
  if (value < 10) return 4;
  if (value < 25) return 3;
  if (value < 50) return 2;
  if (value < 70) return 1;
  return 0;
}

// ── LOWEST URGENCY NEED ────────────────────────────────────────────────────────
export function highestUrgencyEntry(vals) {
  return Object.entries(vals)
    .map(([k, v]) => ({ key: k, value: v, urgency: urgencyLevel(v) }))
    .sort((a, b) => b.urgency - a.urgency || a.value - b.value)[0];
}

/**
 * What the place the character is standing in can actually provide.
 *
 * Returns { quality: 'fully'|'partially'|'weakly'|'not', detail, per_need }.
 * It is a FACTOR in the stay-vs-travel decision, never a hard block — and the caller may
 * evaluate a developing need through it (by probing that need at an urgent value) so that
 * preventative action can be taken before the need becomes an emergency.
 */
export function satisfactionQuality(char, vals, currentLoc) {
  if (!currentLoc) return { quality: 'no_location', detail: 'No current location' };
  const urgentNeeds = Object.entries(vals).filter(([, v]) => urgencyLevel(v) >= 2);
  if (urgentNeeds.length === 0) return { quality: 'no_need', detail: 'No urgent need' };

  const cat = (currentLoc.category || '').toLowerCase();
  const qualities = [];

  for (const [key, val] of urgentNeeds) {
    const urg = urgencyLevel(val);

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
        if (urg <= 2 && val >= 40)
          qualities.push({ key, quality: 'fully', detail: 'Text/call sufficient for mild social need' });
        else if (urg >= 3 || val < 25)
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