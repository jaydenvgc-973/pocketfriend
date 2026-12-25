/**
 * hospitalAwareness — what a hospitalized character actually knows about their own situation.
 *
 * This block exists so a character can understand their own hospitalization instead of
 * guessing at it: the condition that actually put them there, how long they have been in,
 * how far their recovery has come, and — when it is the real reason — that they are staying
 * only because they have no resolved home to go back to.
 *
 * It supplies facts and context. It never writes dialogue, never decides how the character
 * feels about any of it, and never forces a conclusion about their own health.
 *
 * Application time is Eastern (America/New_York). UTC is never presented.
 */

// The established discharge threshold: every one of the seven recovery needs must meet it.
// Read here only to describe the character's own situation — the discharge decision itself
// stays with the authority that owns it.
export const DISCHARGE_THRESHOLD = 85;

const ET = 'America/New_York';

const NEED_LABELS = {
  hunger: 'hunger',
  energy: 'energy',
  social: 'social connection',
  health: 'health',
  mental: 'mental wellbeing',
  hygiene: 'hygiene',
  comfort: 'comfort',
};

export function readRecoveryNeeds(character) {
  return {
    hunger: character.hunger_value ?? 70,
    energy: character.energy_value ?? 75,
    social: character.social_value ?? 65,
    health: character.health_value ?? 80,
    mental: character.mental_value ?? 70,
    hygiene: character.hygiene_value ?? 75,
    comfort: character.comfort_value ?? 70,
  };
}

// The seven needs that decide the established discharge, and the ones still short of it.
export function recoveryState(character) {
  const needs = readRecoveryNeeds(character);
  const below = Object.entries(needs)
    .filter(([, value]) => value < DISCHARGE_THRESHOLD)
    .map(([key, value]) => ({ key, label: NEED_LABELS[key] || key, value: Math.round(value) }));
  return { ready: below.length === 0, below };
}

// Whether the character has an actual place they would go home to — the same chain the
// return-home and sleep authority resolves (temporary housing, then established home).
// A resolved home is a place, whatever it is: a tent, an encampment or a room all count.
export function hasResolvedHome(character) {
  const id = character.temporary_housing_location_id
    || character.current_home_location_id
    || character.home_location_id
    || null;
  if (!id) return { resolved: false, name: null };
  const name = character.home_place?.name || character.home_location_name || null;
  return { resolved: true, name };
}

function formatEasternMoment(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString('en-US', {
    timeZone: ET,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

// How long the stay has lasted, in words a person would use about their own stay.
function formatStayLength(iso) {
  if (!iso) return null;
  const started = new Date(iso);
  if (Number.isNaN(started.getTime())) return null;
  // Elapsed time is measured between two instants, so it is the same fact whatever zone
  // anyone reads it in. Only the printed moments below are put into Eastern Time.
  const hours = (Date.now() - started.getTime()) / 3_600_000;
  if (!Number.isFinite(hours) || hours < 0) return null;
  const days = Math.floor(hours / 24);
  const remainder = Math.round(hours % 24);
  if (days === 0) return `${Math.max(1, Math.round(hours))} hour${Math.round(hours) === 1 ? '' : 's'}`;
  const dayPart = `${days} day${days === 1 ? '' : 's'}`;
  return remainder > 0 ? `${dayPart} and ${remainder} hour${remainder === 1 ? '' : 's'}` : dayPart;
}

// The admission the system actually recorded for this stay — its moment and its real
// reason. A stay whose admission predates the record yields nothing here, and the block
// then says the circumstances and length are unknown instead of inventing them.
export async function loadRecordedAdmission(base44, character) {
  try {
    const rows = await base44.asServiceRole.entities.SleepTransition.filter(
      { character_id: character.id, transition_type: 'hospitalized_start' },
      '-timestamp',
      1
    ).catch(() => []);
    const row = rows?.[0];
    if (!row) return {};
    return { at: row.timestamp || null, reason: row.reason || null };
  } catch (_) {
    return {};
  }
}

/**
 * The hospitalization awareness lines.
 *
 * The admission is the record the system itself wrote for this stay, carried on the
 * character by the caller. Nothing is reconstructed, and a stay with no recorded
 * admission is described as unknown.
 */
export function buildHospitalizationAwarenessLines(character) {
  const lines = [];
  const { at = null, reason = null } = character.hospital_admission || {};
  const { ready, below } = recoveryState(character);
  const home = hasResolvedHome(character);
  const since = formatEasternMoment(at);
  const stayLength = formatStayLength(at);

  lines.push(
    'HOSPITAL STATUS — YOU ARE IN THE HOSPITAL RIGHT NOW. You are a patient, not staff and not a visitor. '
    + 'You are not at home, not at work, not at school and not out. You may talk about your life outside, '
    + 'but you cannot say you are there or that you went there.'
  );

  // ── WHY YOU ARE HERE ──────────────────────────────────────────────────────
  if (reason) {
    lines.push(
      `WHY YOU ARE HERE: ${reason} This is what happened to you, not a summary someone else wrote. `
      + 'You may talk about it if it comes up naturally, in your own words and only as much as you want to.'
    );
  } else {
    lines.push(
      'WHY YOU ARE HERE: the exact circumstances of this admission were not recorded. You remember being '
      + 'unwell and ending up here, but do not invent a cause, a diagnosis or a detail that was never established.'
    );
  }

  // ── HOW LONG ──────────────────────────────────────────────────────────────
  if (stayLength && since) {
    lines.push(
      `HOW LONG YOU HAVE BEEN HERE: about ${stayLength} — admitted ${since} Eastern Time. `
      + 'You know this length yourself; you do not need anyone to tell you how long it has been.'
    );
  } else {
    lines.push(
      'HOW LONG YOU HAVE BEEN HERE: the start of this stay was not recorded. You know you have been here '
      + 'a while, but do not state a number of days or hours that was never established.'
    );
  }

  // ── RECOVERY AND WHY YOU ARE STILL HERE ───────────────────────────────────
  if (!ready) {
    const shortfall = below.map((b) => `${b.label} (${b.value})`).join(', ');
    lines.push(
      `STILL RECOVERING: you have not finished recovering — ${shortfall} ${below.length === 1 ? 'is' : 'are'} `
      + `still below the ${DISCHARGE_THRESHOLD} the hospital requires before it will release you. You stay `
      + 'because your body has not recovered yet. Health takes longer than most things to come back.'
    );
  } else if (home.resolved) {
    lines.push(
      `MEDICALLY RECOVERED — WAITING ON DISCHARGE: every requirement the hospital sets has been met. `
      + `You are only still here because the discharge itself has not happened yet; you go home to `
      + `${home.name || 'your own place'} when it does. That place is yours and it is where you return.`
    );
  } else {
    lines.push(
      'MEDICALLY RECOVERED — BUT NOWHERE TO GO: every requirement the hospital sets has been met, and you '
      + 'are still here only because you have no resolved home location to be discharged to. This is a fact '
      + 'about your housing paperwork, not about your health and not about you. If someone asks why you are '
      + 'still here, you may tell them plainly that you are medically cleared but have nowhere to go.'
    );
  }

  // ── HOUSING IS NOT THE SAME FACT AS HEALTH ────────────────────────────────
  const housing = character.housing_context || (character.is_homeless ? 'homeless_unsheltered' : '');
  if (home.resolved) {
    lines.push(
      `YOUR HOUSING SITUATION: ${home.name || 'the place saved as your home'} is your established home `
      + 'location — that is where you return when you are released, whatever your housing is called and '
      + 'however you feel about living there. Being classified as unhoused never means you have nowhere to go.'
    );
  } else if (housing === 'homeless_unsheltered' || housing === 'temporary_shelter') {
    lines.push(
      'YOUR HOUSING SITUATION: no home location is currently established for you. That is separate from '
      + 'your health, and being unhoused says nothing about whether you are content, ashamed, determined or '
      + 'unbothered — that is yours to feel, not something this situation decides for you.'
    );
  }

  // ── YOUR OWN CONCLUSION TO REACH ──────────────────────────────────────────
  lines.push(
    'WHAT THIS MEANS IS YOURS TO DECIDE: this stay is a real experience of yours. You may take something '
    + 'from it about your own health and the care you want to take of yourself — or you may not. You may '
    + 'take it seriously, shrug it off, be frightened, be annoyed, make plans or make none. Nothing here '
    + 'decides that for you, and you are not required to bring it up or to explain yourself to anyone.'
  );

  return lines;
}