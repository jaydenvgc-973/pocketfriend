/**
 * resolveCharacterOutfitContext — THE SINGLE OUTFIT AUTHORITY FOR IMAGE GENERATION
 *
 * This is the only function allowed to decide what a character is wearing for image generation.
 * All image generation paths (generateImageAsync, mediaGridGenerate, regenerateImageWithReason)
 * MUST call this function. None of them may implement their own outfit resolution logic.
 *
 * INPUT:
 *   characterId      — Character DB record ID
 *   locationCategory — Location category string (e.g. 'gym', 'home', 'workplace') or null
 *   ownerEmail       — Required for RLS-safe character fetch
 *
 * OUTPUT:
 *   {
 *     text:     string|null   — The resolved outfit text for prompt injection, or null if no outfit
 *     source:   string        — Diagnostic source label
 *     category: string|null   — Resolved outfit category
 *   }
 *
 * AUTHORITY ORDER (same as outfitRotationEngine.resolveCurrentOutfit in lib/):
 *   ROTATION ON:
 *     1. today_category_outfit_overrides (date-scoped per-category override, ET-aware)
 *     2. Day-stable closet rotation by resolved category chain
 *   ROTATION OFF:
 *     1. manual_category_selections (persistent per-category selection)
 *     2. Day-stable rotation fallback
 *
 * current_outfit is NEVER an authority. It is stale UI state.
 * It is only used as an absolute last resort when the closet is completely empty.
 *
 * UNIFORM RESOLUTION:
 *   Uniform applicability is evaluated inline below — the backend's existing
 *   image-generation responsibility (Priority 1: uniform before closet rotation).
 *   No shared module, no duplicated algorithm, no synchronization requirement.
 *
 * TIMEZONE: All date comparisons use America/New_York (Eastern Time).
 *           UTC is forbidden as an application time reference.
 */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Standard attire used when a prison or jail has no matching uniform configured.
// A confined person is never left in their own clothes, and staff are never left in
// regular clothing.
const DEFAULT_INMATE_UNIFORM = 'facility-issued prison uniform — plain institutional jumpsuit or matching scrub-style shirt and trousers in a muted neutral color, worn and plain, no lettering, no logos, no prints';
const DEFAULT_CORRECTIONAL_UNIFORM = 'police-style correctional officer uniform — dark navy duty shirt and trousers with a duty belt, plain without lettering';
const DEFAULT_NURSE_UNIFORM = 'nurse uniform — plain clinical scrubs in a solid muted color, professional, no lettering';
const DEFAULT_DOCTOR_UNIFORM = 'doctor uniform — white physician coat over a plain clinical shirt, professional, no lettering';
// A hospital dresses the people admitted to it. Like the confinement defaults, this is not
// a setting that may be left blank: a hospital with no patient attire saved still has
// patients, and a patient in their own street clothes is wrong.
const DEFAULT_PATIENT_GOWN = 'hospital patient gown — loose short-sleeved hospital gown in a pale washed blue, open at the back with ties, worn plainly with no lettering, no logos, no prints';

// A uniform's own identity decides how it is described when it carries no written
// description. A location that assigns a "Doctor" uniform but leaves the description
// empty must still dress the doctor — the uniform's name is not clothing text.
const ROLE_ATTIRE: Record<string, string> = {
  doctor: 'white physician coat over clinical scrubs — professional on-duty doctor attire, no lettering, no logos',
  nurse: 'clinical scrubs in a solid muted color — professional on-duty nurse attire, no lettering, no logos',
};
const DOCTOR_ROLE = /(doctor|physician|surgeon|psychiatr|dentist|radiolog|cardiolog|oncolog|pediatric|obstetric|gynecolog|patholog|neurolog|internist|anesthesiolog)/;
const NURSE_ROLE = /(nurse|nursing|clinician)/;

function roleFromText(text: string): string | null {
  const t = String(text || '').toLowerCase();
  if (DOCTOR_ROLE.test(t)) return 'doctor';
  if (NURSE_ROLE.test(t)) return 'nurse';
  return null;
}

// Is the character actually working at this location right now? Eastern Time is the only
// time reference — UTC is infrastructure metadata and never decides a shift.
function isOnShiftAt(character: any, location: any): boolean {
  const presence = character.resolved_presence_status || character.location_status || '';
  const workId = character.current_work_location_id || character.occupation_location_id || null;
  if (presence === 'at_work' && (!workId || workId === location.id)) return true;

  const activity = (character.current_activity || '').toLowerCase();
  if (/\b(on shift|on duty|working|seeing patients|rounds|surgery|clinic hours)\b/.test(activity)) return true;

  // Present at this facility and inside their own shift window.
  if (character.resolved_current_location_id !== location.id) return false;
  const et = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const mins = et.getHours() * 60 + et.getMinutes();
  const day = et.getDay();
  const inWindow = (start: string, end: string) => {
    const toMin = (t: string) => {
      const p = String(t || '').split(':').map(Number);
      return p.length === 2 && !Number.isNaN(p[0]) ? p[0] * 60 + (p[1] || 0) : null;
    };
    const a = toMin(start); const b = toMin(end);
    if (a == null || b == null) return false;
    return a <= b ? (mins >= a && mins < b) : (mins >= a || mins < b);
  };
  const shift = location.worker_shifts?.[character.id];
  if (shift?.start && shift?.end) {
    if (shift.days?.length && !shift.days.includes(day)) return false;
    return inWindow(shift.start, shift.end);
  }
  if (character.work_start_time && character.work_end_time) {
    if (character.work_days?.length && !character.work_days.includes(day)) return false;
    return inWindow(character.work_start_time, character.work_end_time);
  }
  return false;
}

// The clinical role this character actually holds at this medical facility.
function medicalRoleAt(character: any, location: any): string | null {
  const charId = character.id;
  const isStaffHere = location.worker_character_ids?.includes(charId)
    || character.occupation_location_id === location.id
    || (Array.isArray(character.additional_occupation_locations)
      && character.additional_occupation_locations.some((l: any) => (l.location_id || l.id) === location.id));
  if (!isStaffHere) return null;
  const title = location.worker_job_titles?.[charId]
    || (character.occupation_location_id === location.id ? character.work_details?.job_title : null)
    || (Array.isArray(character.additional_occupation_locations)
      ? character.additional_occupation_locations.find((l: any) => (l.location_id || l.id) === location.id)?.job_title
      : null)
    || character.occupation
    || '';
  return roleFromText(title);
}

/**
 * Does this character owe the location WORK attire right now — an employment uniform
 * (manual assignment, job title, clinical role attire, or staff attire) while actually
 * on shift? Only required work attire outranks a manually saved scene outfit. Patient
 * gowns, gym wear, inmate clothing and every other uniform keep their existing order.
 */
function hasOnShiftWorkAttire(character: any, location: any): boolean {
  if (!character || !location) return false;
  if (character.vacation_mode === true) return false;
  if (!isOnShiftAt(character, location)) return false;

  const uniforms = location.uniforms || {};
  const charId = character.id;

  // Manual assignment — the facility explicitly chose this uniform for this worker.
  const manualKey = location.worker_manual_uniforms?.[charId];
  if (manualKey && uniforms[manualKey]) return true;

  // Job title at THIS location.
  let jobTitle = location.worker_job_titles?.[charId] || null;
  if (!jobTitle && character.occupation_location_id === location.id && character.work_details?.job_title) {
    jobTitle = character.work_details.job_title;
  }
  if (!jobTitle && Array.isArray(character.additional_occupation_locations)) {
    const alt = character.additional_occupation_locations.find((l: any) => (l.location_id || l.id) === location.id);
    jobTitle = alt?.job_title || null;
  }
  const list = Object.values(uniforms) as any[];
  if (jobTitle) {
    const norm = String(jobTitle).toLowerCase().trim();
    if (list.some(u => u?.applicability === 'job_title' && (u.job_title || '').toLowerCase().trim() === norm)) return true;
  }

  // Clinical role attire — an on-shift doctor or nurse at a medical facility.
  if ((location.category || '').toLowerCase() === 'medical' && medicalRoleAt(character, location)) return true;

  // Staff attire for an established worker here.
  const isStaff = location.worker_character_ids?.includes(charId)
    || character.occupation_location_id === location.id
    || (Array.isArray(character.additional_occupation_locations)
      && character.additional_occupation_locations.some((l: any) => (l.location_id || l.id) === location.id));
  return isStaff && list.some(u => u?.applicability === 'generic_staff');
}

// ── INLINE UNIFORM TEXT RESOLVER ──────────────────────────────────────────────
// Minimal uniform check for the backend's image-generation outfit context.
// Evaluates the Location's uniforms against the character's actual status/
// employment at that Location. Returns uniform text or null.
function resolveUniformText(character: any, location: any): string | null {
  // A facility with no uniforms configured still dresses the people inside it: the
  // confinement defaults at the end of this resolver apply. Every uniform lookup below
  // is a no-op on an empty object, so nothing else changes here.
  const uniforms = location.uniforms || {};
  const locCatEarly = (location.category || '').toLowerCase();

  // A medical facility with nothing configured still dresses its on-shift clinical staff
  // in role attire — "no location-specific uniform" is not "no attire".
  if (Object.keys(uniforms).length === 0 && locCatEarly === 'medical') {
    const role = medicalRoleAt(character, location);
    if (role && isOnShiftAt(character, location)) return ROLE_ATTIRE[role];
  }

  const charId = character.id;
  const presence = character.resolved_presence_status || character.location_status || '';
  // A uniform's name is not clothing text. When the location left the description empty,
  // the uniform's own identity supplies wearable attire.
  const uText = (u: any) => {
    const d = (u?.description || '').trim();
    if (d) return d;
    const role = roleFromText(`${u?.name || ''} ${u?.job_title || ''} ${u?.role_status || ''}`);
    if (role) return ROLE_ATTIRE[role];
    const name = (u?.name || '').trim();
    if (!name) return null;
    return /(coat|gown|apron|scrubs|suit|dress|uniform|shirt|pants|trousers|jacket|robe|vest|outfit|attire|clothing)/i.test(name)
      ? name
      : `${name} uniform`;
  };

  const locCat = (location.category || '').toLowerCase();
  const isConfinement = location.is_confinement_facility === true || locCat === 'jail_prison';
  const isMedical = locCat === 'medical';
  // At a medical facility, employment attire applies only while actually on shift — an
  // off-duty doctor visiting the hospital is not dressed for work.
  const onShiftHere = isMedical ? isOnShiftAt(character, location) : true;

  // 0. Facility role attire — incarcerated → inmate/prisoner, hospitalized → patient
  // Official character status (not just location presence) determines the role.
  if (isConfinement && (character.is_jailed === true || presence === 'incarcerated' || presence === 'confined' || presence === 'house_arrest')) {
    for (const u of Object.values(uniforms) as any[]) {
      if (u?.applicability === 'role_status' && (u.role_status?.toLowerCase() === 'inmate' || u.role_status?.toLowerCase() === 'prisoner')) {
        return uText(u);
      }
    }
    const ca = location.correctional_attire;
    if (ca) {
      const caText = ca.uniform_description || ca.description || ca.text || ca.name || (typeof ca === 'string' ? ca : null);
      if (caText) return caText;
    }
  }
  if (isMedical && presence === 'hospitalized') {
    for (const u of Object.values(uniforms) as any[]) {
      if (u?.applicability === 'role_status' && (u.role_status?.toLowerCase() === 'patient' || u.role_status?.toLowerCase() === 'hospitalized')) {
        return uText(u);
      }
    }
  }

  // Vacation Mode suppresses employment-based uniform activation (manual
  // assignment, job title, generic staff). Legitimate non-employment role
  // requirements (inmate, patient, gym member, religious member, resident)
  // remain governed by their existing authority.
  const _vacationMode = character.vacation_mode === true;

  // 1. Manual assignment (employment uniform — suppressed during Vacation Mode)
  if (!_vacationMode) {
    const manualKey = location.worker_manual_uniforms?.[charId];
    if (manualKey && uniforms[manualKey]) return uText(uniforms[manualKey]);
  }

  // 2. Job title at THIS location (employment — suppressed during Vacation Mode)
  if (!_vacationMode && onShiftHere) {
    let jobTitle = location.worker_job_titles?.[charId] || null;
    if (!jobTitle && character.occupation_location_id === location.id && character.work_details?.job_title) {
      jobTitle = character.work_details.job_title;
    }
    if (!jobTitle && Array.isArray(character.additional_occupation_locations)) {
      for (const loc of character.additional_occupation_locations) {
        if ((loc.location_id || loc.id) === location.id && loc.job_title) { jobTitle = loc.job_title; break; }
      }
    }
    if (jobTitle) {
      const norm = jobTitle.toLowerCase().trim();
      for (const u of Object.values(uniforms) as any[]) {
        if (u?.applicability === 'job_title' && (u.job_title || '').toLowerCase().trim() === norm) return uText(u);
      }
    }
  }

  // 3. Role/status — actual status strings at THIS location
  // School and employment statuses suppressed during Vacation Mode.
  const statusStrings: string[] = [];
  if (presence) statusStrings.push(presence);
  if (!_vacationMode && character.student_status && character.student_status !== 'not_student' &&
      (character.current_school_location_id === location.id || character.education_location_id === location.id)) {
    statusStrings.push(character.student_status);
  }
  const inArr = (arr: any) => Array.isArray(arr) && arr.some((i: any) => typeof i === 'string' ? i === charId : i?.character_id === charId);
  if (!_vacationMode && inArr(location.enrolled_students)) statusStrings.push('enrolled_students');
  if (inArr(location.inmates)) statusStrings.push('inmates');
  if (character.is_jailed === true || presence === 'incarcerated') statusStrings.push('inmate');
  if (presence === 'hospitalized') statusStrings.push('patient');
  if (location.gym_members?.includes(charId)) statusStrings.push('gym_members');
  if (inArr(location.religious_members)) statusStrings.push('religious_members');
  if (inArr(location.residents)) statusStrings.push('residents');
  if (!_vacationMode && location.worker_character_ids?.includes(charId)) statusStrings.push('worker_character_ids');

  for (const u of Object.values(uniforms) as any[]) {
    if (u?.applicability === 'role_status' && u.role_status) {
      const us = u.role_status.toLowerCase().trim();
      if (statusStrings.some(s => s.toLowerCase().trim() === us)) return uText(u);
    }
  }

  // 3.5 MEDICAL ROLE ATTIRE — a doctor (or nurse) who is ON SHIFT at a medical facility
  // always reads as their clinical role. Runs before the facility-wide uniform so a
  // hospital's patient gown can never be worn by working staff, and before the closet so
  // a personal outfit can never replace work attire. Off shift, normal clothing applies.
  if (isMedical && onShiftHere) {
    const role = medicalRoleAt(character, location);
    if (role) {
      const assigned = (Object.values(uniforms) as any[]).find((u: any) =>
        (u?.applicability === 'job_title' && roleFromText(u.job_title) === role) ||
        (u?.applicability === 'role_status' && roleFromText(u.role_status) === role) ||
        roleFromText(u?.name) === role
      ) || (Object.values(uniforms) as any[]).find((u: any) => u?.applicability === 'generic_staff');
      return (assigned?.description || '').trim() || ROLE_ATTIRE[role];
    }
  }

  // 4. Generic staff — worker at THIS location, no job title required
  // Employment inference — suppressed during Vacation Mode.
  const isStaff = !_vacationMode && onShiftHere && (
    location.worker_character_ids?.includes(charId) ||
    character.occupation_location_id === location.id ||
    (Array.isArray(character.additional_occupation_locations) &&
      character.additional_occupation_locations.some((l: any) => (l.location_id || l.id) === location.id))
  );
  if (isStaff) {
    for (const u of Object.values(uniforms) as any[]) {
      if (u?.applicability === 'generic_staff') return uText(u);
    }
  }

  // 5. Zone
  const zone = (character.current_zone || character.current_activity || '').toLowerCase();
  if (zone) {
    for (const u of Object.values(uniforms) as any[]) {
      if (u?.applicability === 'zone' && u.zone && zone.includes(u.zone.toLowerCase())) return uText(u);
    }
  }

  // 6. Location-wide — gated at medical/jail_prison facilities to established roles only
  // Visitors and non-established roles at facilities do NOT wear the facility uniform.
  {
    const isEstablishedRole = isStaff ||
      inArr(location.inmates) ||
      inArr(location.enrolled_students) ||
      inArr(location.residents) ||
      inArr(location.religious_members) ||
      location.gym_members?.includes(charId) ||
      presence === 'hospitalized' ||
      character.is_jailed === true ||
      presence === 'incarcerated';
    if (isConfinement || isMedical) {
      if (isEstablishedRole) {
        for (const u of Object.values(uniforms) as any[]) {
          if (u?.applicability === 'location_wide') return uText(u);
        }
      }
    } else {
      for (const u of Object.values(uniforms) as any[]) {
        if (u?.applicability === 'location_wide') return uText(u);
      }
    }
  }

  // 7. CONFINEMENT FACILITY DEFAULTS — a prison or jail always dresses the people inside
  // it correctly. When the facility has no matching uniform configured, the person's
  // role supplies the standard attire, so a confined person is never left in their own
  // clothes and staff are never left in regular clothing. Social workers and other
  // civilian staff keep regular clothes.
  if (isConfinement) {
    const isInmateRole = character.is_jailed === true
      || presence === 'incarcerated' || presence === 'confined'
      || inArr(location.inmates);
    if (isInmateRole) return DEFAULT_INMATE_UNIFORM;

    const isStaffHere = location.worker_character_ids?.includes(charId)
      || character.occupation_location_id === location.id
      || (Array.isArray(character.additional_occupation_locations)
        && character.additional_occupation_locations.some((l: any) => (l.location_id || l.id) === location.id));

    const title = String(
      location.worker_job_titles?.[charId]
      || (character.occupation_location_id === location.id ? character.work_details?.job_title : null)
      || (isStaffHere ? character.occupation : '')
      || ''
    ).toLowerCase().trim();

    if (isStaffHere && title) {
      if (/(doctor|physician|surgeon|psychiatrist)/.test(title)) return DEFAULT_DOCTOR_UNIFORM;
      if (/(nurse|nursing|medic|medical|clinician|paramedic)/.test(title)) return DEFAULT_NURSE_UNIFORM;
      if (/(correction|guard|officer|sergeant|lieutenant|captain|warden|deputy)/.test(title)) return DEFAULT_CORRECTIONAL_UNIFORM;
    }
  }

  // 8. MEDICAL FACILITY DEFAULTS — a hospital always dresses the people admitted to it.
  // When it has no patient attire configured, a hospitalized patient wears the standard
  // gown, so a patient is never left in their own street clothes. On-shift clinical staff
  // already returned their role attire above, so a gown is never drawn onto them.
  if (isMedical && presence === 'hospitalized') {
    const resolvedHere = !character.resolved_current_location_id || character.resolved_current_location_id === location.id;
    if (resolvedHere) return DEFAULT_PATIENT_GOWN;
  }

  return null;
}

// ── FALLBACK CHAINS ────────────────────────────────────────────────────────────
// Copied from lib/outfitRotationEngine.js buildFallbackChain().
// This file IS the authority — if fallback chains need to change, change them here.
const FALLBACK_CHAINS = {
  bath:         ['bath', 'sleepwear', 'lounge'],
  sleepwear:    ['sleepwear', 'lounge', 'daily_casual'],
  swimwear:     ['swimwear', 'gym', 'daily_casual'],
  gym:          ['gym', 'outdoor', 'daily_casual'],
  work:         ['work', 'daily_casual'],
  // Formal and Special Occasion are separate sections: nightclub clothing is not
  // formal wear, and formal wear is not a nightclub outfit. Each falls back to Daily Casual.
  formal:       ['formal', 'daily_casual'],
  church:       ['church', 'formal', 'daily_casual'],
  nightlife:    ['nightlife', 'date_night', 'special', 'daily_casual'],
  date_night:   ['date_night', 'nightlife', 'special', 'daily_casual'],
  school:       ['school', 'daily_casual'],
  lounge:       ['lounge', 'daily_casual'],
  outdoor:      ['outdoor', 'daily_casual'],
  travel:       ['travel', 'outdoor', 'daily_casual'],
  special:      ['special', 'nightlife', 'date_night', 'daily_casual'],
  cold_weather: ['cold_weather', 'outdoor', 'daily_casual'],
  hot_weather:  ['hot_weather', 'outdoor', 'daily_casual'],
  // Performing on stage — the performance outfit, then Daily Casual. Never reached by
  // ordinary daily rotation: on_stage belongs to no rotation group.
  on_stage:     ['on_stage', 'daily_casual'],
  daily_casual: ['daily_casual', 'outdoor', 'lounge'],
  // Legacy values — if an existing outfit has one of these categories saved in DB,
  // fall through to the nearest approved category. Never surface as selection options.
  medical:      ['lounge', 'daily_casual'],
};

/**
 * The clothing this person actually owns, chosen for the circumstance when the chain has
 * nothing in it.
 *
 * Reached ONLY when the intended outfit and its fallback genuinely do not exist — never
 * because a retrieval failed (a failed read is retried, above). What they own is still
 * theirs to wear: at a bar a workout outfit is a better answer than pyjamas, at work
 * pyjamas are not an answer at all, and someone who owns one outfit wears that one.
 * On Stage Appearance is never picked here: it is worn for a performance, not for a day.
 * The pick is day-stable, so a room change or a new picture never dresses them differently.
 */
function pickOwnedOutfitForContext(outfits: any[], targetCategory: string, stableIndex: number) {
  const pool = (outfits || []).filter((o) => o?.outfit_id && o.category !== 'on_stage');
  if (!pool.length) return null;

  // What is least appropriate, by circumstance. Sleepwear and bath wear are what someone
  // wears when nothing else fits the occasion.
  const leastAppropriate = ['sleepwear', 'bath', 'swimwear'];
  const homeContext = targetCategory === 'lounge' || targetCategory === 'sleepwear' || targetCategory === 'bath';
  const workContext = targetCategory === 'work' || targetCategory === 'school';

  let candidates = homeContext ? pool : pool.filter((o) => !leastAppropriate.includes(o.category));
  // At work or school, sleepwear is never the answer while anything else is owned.
  if (workContext) candidates = candidates.filter((o) => !['sleepwear', 'bath'].includes(o.category));
  if (!candidates.length) candidates = pool;
  if (candidates.length === 1) return candidates[0];

  // Prefer ordinary day wear over specialised pieces, then take a day-stable pick.
  const preference = workContext
    ? ['daily_casual', 'outdoor', 'work', 'school', 'lounge', 'gym', 'nightlife', 'date_night', 'special', 'formal', 'church']
    : ['daily_casual', 'outdoor', 'lounge', 'nightlife', 'date_night', 'special', 'work', 'school', 'formal', 'church', 'gym', 'travel'];
  for (const cat of preference) {
    const inCat = candidates.filter((o) => o.category === cat);
    if (inCat.length > 0) return inCat[stableIndex % inCat.length];
  }
  return candidates[stableIndex % candidates.length];
}

// ── CATEGORY RESOLVER ─────────────────────────────────────────────────────────
// Mirrors lib/outfitRotationEngine.js resolveTargetCategory().
// Uses presence status, current_activity, and location category to determine
// the correct outfit category for context.
function resolveTargetCategory(character, locationCategory) {
  const presence = character?.resolved_presence_status || character?.location_status || '';
  const activity = (character?.current_activity || '').toLowerCase();

  // AUTHORITATIVE WORK PRESENCE COMES FIRST: a character the records place at work is
  // dressed for work, never in sleepwear or a towel because an activity line still says
  // "getting ready" or "shower". Required uniforms are resolved before this function,
  // so a mandatory uniform still outranks any closet selection.
  if (character?.vacation_mode !== true && presence === 'at_work' && locationCategory !== 'gym') return 'work';

  if (/bath|shower|grooming/.test(activity)) return 'bath';
  if (presence === 'sleeping' || presence === 'napping' || presence === 'passed_out') return 'sleepwear';
  if (/\b(sleep|nap|asleep|bedtime|going to sleep)\b/.test(activity)) return 'sleepwear';

  // Pre-sleep window: within 60 minutes of scheduled sleep start
  if (character?.sleep_start_time) {
    const etNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
    const [sh, sm] = character.sleep_start_time.split(':').map(Number);
    const sleepMin = sh * 60 + sm;
    const nowMin = etNow.getHours() * 60 + etNow.getMinutes();
    const diff = sleepMin > nowMin ? sleepMin - nowMin : (sleepMin + 1440) - nowMin;
    if (diff <= 60 && diff >= 0) return 'sleepwear';
  }

  if (/\b(swim|pool|beach|ocean|water park|sunbath)\b/.test(activity)) return 'swimwear';
  // AUTHORITATIVE WORK PRESENCE OUTRANKS AN ACTIVITY KEYWORD: a character the records place
  // at work is working, even when the activity line mentions running or training.
  if (character?.vacation_mode !== true && presence === 'at_work' && locationCategory !== 'gym') return 'work';
  // "Running late", "running errands", "running to work" and "job training" are not workouts.
  const nonWorkout = activity
    .replace(/\brunning (late|behind|errands|out|to|through|around|by|into|short on)\b/g, '')
    .replace(/\b(job|on[- ]the[- ]job|work|career|vocational) training\b/g, '');
  if (/\b(gym|workout|exercise|lifting|cardio|yoga|jogging|running|training)\b/.test(nonWorkout)) return 'gym';
  if (locationCategory === 'gym') return 'gym';

  // Vacation Mode suspends the SCHEDULE, never the clothing: someone who is actually at
  // work is dressed for work, vacation or not. Only the inferences from an activity word
  // or a workplace building stay suspended while vacationing.
  if (presence === 'at_work') return 'work';
  if (character?.vacation_mode !== true) {
    // Presence recorded as "at school" at the character's own workplace is work presence:
    // a workplace is not a school, and the work category applies.
    if (
      presence === 'at_school' &&
      character?.education_location_id &&
      character.education_location_id === (character.current_work_location_id || character.occupation_location_id)
    ) return 'work';
    if (/\b(working|at work|work shift|on the clock)\b/.test(activity)) return 'work';
    // A workplace building where someone actually works is employment. Standing in a business
    // is not: visiting a shop, a bank or a studio never establishes that this person works
    // there, so it never dresses them for a shift. Their own employment presence (at_work)
    // and their workplace's uniform already decided that, above.
    if (locationCategory === 'workplace') return 'work';
  }

  if (/\b(church|worship|mass|prayer|service)\b/.test(activity)) return 'church';
  if (locationCategory === 'religion') return 'church';

  if (/\b(wedding|funeral|gala|graduation|ceremony|formal event|black tie)\b/.test(activity)) return 'formal';
  if (/\b(club|nightclub|party|going out|night out|bar hopping)\b/.test(activity)) return 'nightlife';
  if (locationCategory === 'social') return 'nightlife';
  if (/\b(date|date night|romantic dinner|anniversary)\b/.test(activity)) return 'date_night';

  // School clothing follows an academic obligation, never the word "university" in an
  // employee's activity: only an enrolled student is dressed for class.
  if (character?.student_status === 'enrolled' && /\b(school|class|lecture)\b/.test(activity)) return 'school';
  // School clothing follows an academic obligation, not the building. A school employee,
  // a school resident without enrollment, or a visitor is not dressed for class merely
  // because the place is a school.
  if (character?.vacation_mode !== true &&
      character?.student_status === 'enrolled' &&
      presence !== 'at_work' &&
      (locationCategory === 'school' || locationCategory === 'education')) return 'school';

  if (/\b(airport|train|travel|hotel check-in|vacation departure)\b/.test(activity)) return 'travel';

  // Home loungewear applies ONLY when the character is actually at a home location.
  // A character who traveled to a non-home location (park, gym, café, etc.) must NOT
  // wear loungewear even if resolved_presence_status is stale 'home' from before travel.
  // Mirrors resolveUserOutfitContext: requires BOTH home presence AND home location.
  // Home loungewear is for being at HOME. Visiting another person's home does not
  // change anyone into home clothing merely because the building is residential.
  if (locationCategory === 'home' && (presence === 'home' || !presence)) return 'lounge';
  if (!locationCategory && presence === 'home') return 'lounge';
  // A hotel room, a suite, a guest accommodation or a shelter bed is a living space:
  // Home clothing applies there exactly as it does in an ordinary residence. This never
  // claims the place is the character's home — only that they are staying in it.
  if (locationCategory === 'hotel' || locationCategory === 'shelter') return 'lounge';
  if (/\b(relaxing|chilling|lounging|watching tv|at home)\b/.test(activity)) return 'lounge';

  return 'daily_casual';
}

// ── OUTFIT TEXT BUILDER ───────────────────────────────────────────────────────
function buildOutfitText(outfit) {
  if (!outfit) return null;
  const parts = [outfit.top, outfit.bottom, outfit.shoes, outfit.outerwear, outfit.accessories]
    .filter(Boolean)
    .map(p => {
      const t = p.trim();
      if (/^(n\/?a|none|-)$/i.test(t)) return null;
      const s = t.replace(/^n\/?a[,\-–]\s*/i, '').trim();
      if (/^(shirtless|no top|no shirt)$/i.test(s)) return 'No shirt / bare torso';
      return s || null;
    })
    .filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  const fd = outfit.full_description?.trim();
  // Reject AI-style prompts — they are generation artifacts, not real clothing descriptions
  if (fd && !/\b(cinematic|chiaroscuro|dramatic lighting|editorial photography|fine art|low-key lighting|sculptural anatomy|artistic composition|museum.quality|photorealistic|ultra.detailed|high.resolution|bokeh|dramatic shadow|noir atmosphere|hyper.realistic|studio lighting|professional photography|stock photo)\b/i.test(fd)) {
    return fd;
  }
  return null;
}

// ── ESTABLISHED CLOTHING ADJUSTMENTS ──────────────────────────────────────────
// An outfit is a person's established wardrobe, not a permanent uniform. A coat they were
// told to take off, sneakers kicked off before bed: once the conversation has recorded it,
// the picture must agree. Nothing is stored for this and no field is added — it is a read
// of the messages that conversation already has, scoped to that conversation alone, so a
// removal from one chat never follows the character into another.
const PIECE_NOUNS: Record<string, RegExp> = {
  jacket: /\b(jacket|coat|blazer|cardigan|hoodie|parka|trench|windbreaker)\b/i,
  shirt: /\b(shirt|t-shirt|tee|tank|blouse|sweater|sweatshirt|button-down|polo|top)\b/i,
  pants: /\b(pants|jeans|trousers|shorts|skirt|leggings)\b/i,
  shoes: /\b(shoes|boots|sneakers|heels|sandals|slippers|flats|loafers|trainers)\b/i,
  socks: /\b(socks|stockings)\b/i,
  hat: /\b(hat|cap|beanie|beret)\b/i,
  // JEWELRY — worn on the body, not a layer of clothing. It leaves only when the person
  // deliberately takes it off, never because they changed clothes, dressed for work,
  // swam, washed or slept.
  ring: /\b(ring|rings|wedding band|wedding bands)\b/i,
  necklace: /\b(necklace|necklaces|pendant|pendants|chain|locket|rosary)\b/i,
  bracelet: /\b(bracelet|bracelets|bangle|bangles|anklet|anklets|cuff links|cufflinks)\b/i,
  earrings: /\b(earrings?|studs|hoops?)\b/i,
  watch: /\b(wristwatch|wrist watch|watch)\b/i,
};
const GARMENT_KEYS = Object.keys(PIECE_NOUNS);
// A garment leaving the body — the verb and the "off" usually sit either side of the garment.
const REMOVAL_SHAPE = /\b(tak(?:e|es|ing)|took|pul(?:l|ls|ling)|pulled|peel(?:s|ed|ing)?|strip(?:s|ped|ping)|slip(?:s|ped|ping)|remov(?:e|es|ed|ing)|kick(?:s|ed|ing))\b[^.!?]{0,40}\boff\b/i;
// A consideration, a plan or a possibility never changes what is being worn.
const NON_COMMITTAL = /\b(might|may|could|maybe|perhaps|probably|should|would|if|unless|wonder|wondering|thinking about|considering|planning to|not yet|never mind|joking|kidding)\b/i;
const BARE_STATES: Array<[string, RegExp]> = [
  ['shirt', /(shirtless|bare-chested|bare chested|topless|bare torso|chest bare)/i],
  ['shoes', /(barefoot|bare foot|no shoes)/i],
];

function isRestoration(lower: string): boolean {
  if (/\bback on\b/.test(lower)) return true;
  if (/\b(got|gets|getting) dressed\b/.test(lower)) return true;
  return /\b(put(?:s|ting)?|slipp(?:ed|ing)?)\b[^.!?]{0,30}\bon\b(?!\s+(?:the|a|an|top of)\b)/i.test(lower);
}

function isRemoval(lower: string): boolean {
  if (REMOVAL_SHAPE.test(lower)) return true;
  return /\b(off|gone)\b/.test(lower);
}

// Read a conversation and return the garments it has established are off right now.
function deriveEstablishedRemovals(messages: any[], character: any): string[] {
  const removed = new Set<string>();
  const name = String(character?.name || '').toLowerCase();
  const idsInConvo = [...new Set(messages.map((m: any) => m?.character_id).filter(Boolean))];
  const soleCharacterId = idsInConvo.length === 1 ? idsInConvo[0] : null;

  for (const m of messages) {
    const text = String(m?.content || '').trim();
    if (!text) continue;
    // The user's own request is not the completed action — only what the character or the
    // narration recorded as done counts.
    if (m.sender_type === 'user') continue;
    if (m.character_id && m.character_id !== character.id) continue;
    // A line with no character attached belongs to this character only when it names them,
    // or when they are the only character in this conversation.
    if (!m.character_id && !(name && text.toLowerCase().includes(name)) && soleCharacterId !== character.id) continue;

    for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
      if (!sentence) continue;
      if (/\?\s*$/.test(sentence)) continue;
      if (NON_COMMITTAL.test(sentence)) continue;
      const lower = sentence.toLowerCase();

      for (const [key, re] of BARE_STATES) {
        if (re.test(lower)) removed.add(key);
      }

      const keys = GARMENT_KEYS.filter((k) => PIECE_NOUNS[k].test(lower));
      if (keys.length === 0) continue;
      // The first garment named is the one the sentence is about.
      const key = keys[0];
      if (isRestoration(lower)) removed.delete(key);
      else if (isRemoval(lower)) removed.add(key);
    }
  }
  return [...removed];
}

// Take those pieces out of the outfit's own piece list. The saved outfit and the closet are
// never edited — this changes only the text handed to the picture, exactly as weather
// adaptation does. Everything still worn stays word for word.
function stripRemovedPieces(outfitText: string, removedKeys: string[]): string {
  if (!outfitText || removedKeys.length === 0) return outfitText;
  const patterns = removedKeys.map((k) => PIECE_NOUNS[k]).filter(Boolean);
  if (patterns.length === 0) return outfitText;
  const pieces = outfitText.split(',').map((s) => s.trim()).filter(Boolean);
  const kept = pieces.filter((piece) => !patterns.some((re) => re.test(piece)));
  return kept.length > 0 ? kept.join(', ') : outfitText;
}

// ── ACTUAL BATHING ────────────────────────────────────────────────────────────
// A person who is actually under the water is not wearing an outfit. A bathrobe or a towel
// belongs before and after bathing, never during it. This is established behavior and must
// not be removed: the outfit authority returns no clothing at all while they are washing,
// and the picture stays discreet through its own framing.
const BATHING_CLOTHING = 'nothing worn — they are washing right now; no towel, no robe and no outfit while they are under the water';
const BATHING_ACTIVITY = /\b(shower(?:ing)?|in the shower|taking a (?:shower|bath)|bathing|in the bath|washing (?:himself|herself|themselves))\b/i;
const NOT_BATHING = /\b(getting ready|about to|after (?:the|a) (?:shower|bath)|drying off|dried off|finished|done|out of the (?:shower|bath)|before (?:the|a) (?:shower|bath))\b/i;

function isActivelyBathing(character: any): boolean {
  const activity = String(character?.current_activity || '');
  if (!activity) return false;
  if (!BATHING_ACTIVITY.test(activity)) return false;
  if (NOT_BATHING.test(activity)) return false;
  // On shift they are dressed for work, whatever the activity line says.
  return character?.resolved_presence_status !== 'at_work';
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    // categoryOverride — the circumstance itself has established what is worn (a performance
    // on stage asks for the closet's On Stage Appearance outfit). It sits BELOW a manual
    // Change Clothes selection and BELOW a required uniform, and it replaces only the
    // contextual category, so the closet's own selection rules still choose the outfit.
    const { characterId, locationCategory, locationId, ownerEmail, conversationId, categoryOverride } = await req.json();

    if (!characterId) {
      return Response.json({ error: 'characterId is required' }, { status: 400 });
    }

    const requestingEmail = ownerEmail || user.email;

    // ── FETCH CHARACTER RECORD ────────────────────────────────────────────────
    // Try user-scoped first (respects RLS), fall back to service role
    let character = null;
    const userScoped = await base44.entities.Character.filter({ id: characterId }, null, 1).catch(() => []);
    character = userScoped?.[0] || null;

    if (!character) {
      const srScoped = await base44.asServiceRole.entities.Character.filter({ id: characterId }, null, 1).catch(() => []);
      const candidate = srScoped?.[0] || null;
      if (candidate) {
        // ── A CHARACTER'S CLOTHING BELONGS TO THE CHARACTER, NOT TO THE VIEWER ──
        // A character owned by another account is one the caller has already reached
        // through an authorized encounter (a scene, a Gathering Room, a shared residence,
        // an established contact). What that person is wearing is decided by THEIR own
        // record — their closet, rotation, saved selection and uniforms — exactly as for a
        // character on this account. Refusing here is what left them drawn in generic
        // avatar clothing. This is a read of their established clothing and nothing more:
        // nothing is written, no closet is exposed, and no other account's records are
        // reachable through it.
        if (candidate.owner_email && candidate.owner_email !== requestingEmail) {
          console.log(`[resolveCharacterOutfitContext] Cross-account appearance read: "${candidate.name}" (${characterId}) owned by ${candidate.owner_email} — resolving from their own record`);
        }
        character = candidate;
      }
    }

    if (!character) {
      console.warn(`[resolveCharacterOutfitContext] Character ${characterId} not found`);
      return Response.json({ text: null, source: 'character_not_found', category: null });
    }

    // ── WHAT THIS CONVERSATION HAS ESTABLISHED ABOUT THEIR CLOTHING ──────────────
    // Read from the messages this conversation already has. Nothing is written and no state
    // is created: the adjustment lives exactly as long as the conversation that made it.
    let establishedRemovals: string[] = [];
    if (conversationId) {
      try {
        const recent = await base44.asServiceRole.entities.Message.filter(
          { conversation_id: conversationId }, '-created_date', 40
        ).catch(() => []) || [];
        establishedRemovals = deriveEstablishedRemovals([...recent].reverse(), character);
        if (establishedRemovals.length) {
          console.log(`[resolveCharacterOutfitContext] Established clothing adjustment for "${character.name}": ${establishedRemovals.join(', ')} off`);
        }
      } catch { /* non-blocking — an adjustment is never allowed to break outfit resolution */ }
    }

    // ── ALWAYS WEAR ──────────────────────────────────────────────────────────
    // A piece marked Always Wear accompanies whatever outfit is worn — in every rotation
    // category and on every manual selection — without editing a single saved outfit. It is
    // a wearing preference, not a physical lock: an outfit that already contains the piece
    // never gains a duplicate, and a garment this conversation has removed (or a bathing
    // state) is never re-added here.
    const ALWAYS_WEAR_REMOVAL_KEY: Record<string, string> = {
      outerwear: 'jacket',
      top: 'shirt',
      dress: 'shirt',
      bottom: 'pants',
      shoes: 'shoes',
      hat: 'hat',
    };

    // ── JEWELRY IS NOT CLOTHING ──────────────────────────────────────────────
    // A wedding ring, a sentimental necklace, a religious pendant, a bracelet: worn ON the
    // body, not put on with an outfit. Changing clothes, putting on a uniform, swimming or
    // washing does not establish that they came off — only a deliberate removal does. The
    // existing piece classification decides: a piece of the accessories type whose own name
    // or description names a piece of jewelry. Hats, bags and ordinary clothing accessories
    // are not jewelry and keep the contextual exclusions.
    const JEWELRY_WORDS = /\b(ring|rings|wedding band|wedding bands|engagement ring|necklace|necklaces|pendant|pendants|chain|locket|rosary|bracelet|bracelets|bangle|bangles|anklet|anklets|earring|earrings|stud|studs|hoop|hoops|brooch|brooches|cufflink|cufflinks|cuff link|cuff links|jewelry|jewellery|piercing|piercings|nose ring|lip ring|belly ring|wristwatch|wrist watch)\b/i;
    const JEWELRY_REMOVAL_KEY: Array<[string, RegExp]> = [
      ['ring', /\b(ring|rings|wedding band|wedding bands)\b/i],
      ['necklace', /\b(necklace|necklaces|pendant|pendants|chain|locket|rosary)\b/i],
      ['bracelet', /\b(bracelet|bracelets|bangle|bangles|anklet|anklets|cuff links|cufflinks)\b/i],
      ['earrings', /\b(earrings?|studs|hoops?)\b/i],
      ['watch', /\b(wristwatch|wrist watch|watch)\b/i],
    ];

    const pieceIsJewelry = (piece: any): boolean => {
      if (!piece || piece.piece_type !== 'accessories') return false;
      return JEWELRY_WORDS.test(`${piece.label || ''} ${piece.description || ''}`);
    };

    // Which removal record would cover this piece if the person deliberately took it off.
    const alwaysWearRemovalKeyFor = (piece: any): string | null => {
      if (pieceIsJewelry(piece)) {
        const text = `${piece.label || ''} ${piece.description || ''}`;
        const match = JEWELRY_REMOVAL_KEY.find(([, re]) => re.test(text));
        return match ? match[0] : null;
      }
      return ALWAYS_WEAR_REMOVAL_KEY[piece.piece_type] || null;
    };

    // `context` says what the picture is dressing them for. Jewelry is worn in every one of
    // them; every other Always Wear piece keeps the established contextual exclusions.
    type WearContext = 'outfit' | 'uniform' | 'bathing';
    const applyAlwaysWear = (text: string | null, removed: string[], context: WearContext = 'outfit'): string | null => {
      if (!text) return text;
      const worn = String(text).toLowerCase();
      const additions: string[] = [];
      for (const piece of (character.character_closet || [])) {
        if (!piece || piece.type !== 'piece' || piece.is_always_wear !== true) continue;
        const label = String(piece.label || '').trim();
        const description = String(piece.description || '').trim();
        const name = (label || description).toLowerCase();
        if (!name) continue;
        const jewelry = pieceIsJewelry(piece);
        // A uniform, a swim or water takes ordinary pieces off. Jewelry stays on the body.
        if (!jewelry && context !== 'outfit') continue;
        if (worn.includes(name)) continue;
        const removalKey = alwaysWearRemovalKeyFor(piece);
        if (removalKey && removed.includes(removalKey)) continue;
        additions.push(description || label);
      }
      if (!additions.length) return text;
      return `${text}, ${additions.join(', ')}`;
    };

    // Every clothing result leaves through here, so an adjustment established by the
    // conversation — and every Always Wear piece — is applied to all of them, and none can
    // quietly restore a removed piece.
    const finish = (payload: any, context: WearContext = 'outfit') => {
      let text = payload?.text;
      if (!text) return Response.json(payload);
      if (establishedRemovals.length > 0) text = stripRemovedPieces(text, establishedRemovals);
      const withAlwaysWear = applyAlwaysWear(text, establishedRemovals, context);
      if (withAlwaysWear === payload.text) return Response.json(payload);
      console.log(`[resolveCharacterOutfitContext] ✅ ADJUSTED for "${character.name}": "${String(withAlwaysWear).substring(0, 90)}"`);
      return Response.json({
        ...payload,
        text: withAlwaysWear,
        ...(establishedRemovals.length > 0 ? { removed_pieces: establishedRemovals } : {}),
      });
    };

    // ── ACTIVE BATHING ──────────────────────────────────────────────────────────
    // Someone who is actually under the water is not wearing an outfit, a towel or a robe.
    // The picture is kept discreet by its framing, and the moment they are done the normal
    // contextual selection dresses them again — nothing is saved for this.
    if (isActivelyBathing(character)) {
      console.log(`[resolveCharacterOutfitContext] ✅ BATHING for "${character.name}" (activity="${character.current_activity}")`);
      // Established bathing behavior is unchanged: no outfit, no towel, no robe. Jewelry is
      // not a garment and is not taken off by water, so an Always Wear ring or necklace stays
      // on the body here — added to the same no-clothing statement, never restoring clothing.
      return finish({ text: BATHING_CLOTHING, source: 'bathing', category: 'bath' }, 'bathing');
    }

    // ── HOSPITALIZED PATIENT ────────────────────────────────────────────────────
    // Hospitalization establishes the character's role/status as patient.
    // The applicable patient clothing comes from the hospital Location's existing
    // uniform configuration (role_status: 'patient'), resolved by the shared uniform
    // applicability module below. No hard-coded gown — the Location owns the clothing
    // requirement. If no patient uniform is defined on the Location, the character
    // falls through to the normal clothing system (closet rotation → dynamic fallback).

    // ── PRIORITY 0: EXPLICIT SCENE OUTFIT (manual Change Clothes selection) ──
    // Honored ABOVE automatic closet logic (special occasion, rotation, category
    // fallback) for the exact location where the user manually chose it via
    // Scene > Change Clothes. Scope: the stored location_id must match the request
    // locationId. Category is NEVER considered here — this is the ONLY path that lets
    // a user wear an out-of-category outfit.
    //
    // ONE EXCEPTION: required WORK attire during an active shift. A stored outfit must
    // never replace the uniform a worker owes their workplace while they are on duty —
    // an on-shift doctor wears the facility's doctor uniform, not a saved nightlife
    // outfit. Off shift, or where no work uniform applies, the saved outfit wins as before.
    const explicitSceneOutfit = character.scene_explicit_outfit;
    let prefetchedLocation: any = null;
    // An explicit outfit with NO location is the character's CURRENTLY WORN outfit: it stays
    // worn through travel, another zone, a new scene and any other image, until they change
    // clothes again. One saved for a place still applies at that place only.
    const explicitApplies = !!explicitSceneOutfit?.outfit_id
      && (!explicitSceneOutfit.location_id || (!!locationId && explicitSceneOutfit.location_id === locationId));
    if (explicitApplies) {
      const preList = locationId ? await base44.asServiceRole.entities.LocationReference.filter({ id: locationId }, null, 1).catch(() => []) : [];
      prefetchedLocation = preList?.[0] || null;
      const workAttireRequired = prefetchedLocation ? hasOnShiftWorkAttire(character, prefetchedLocation) : false;
      if (workAttireRequired) {
        console.log(`[resolveCharacterOutfitContext] ⚠️ Saved scene outfit ignored for "${character.name}" — on-shift work attire applies at "${prefetchedLocation.name}"`);
      } else {
        const explicitOutfit = (character.character_closet || []).find((o: any) => o.outfit_id === explicitSceneOutfit.outfit_id);
        if (explicitOutfit) {
          // A manually selected outfit carries the Always Wear pieces too.
          const t = applyAlwaysWear(buildOutfitText(explicitOutfit) || explicitOutfit.label?.trim() || null, establishedRemovals);
          if (t) {
            console.log(`[resolveCharacterOutfitContext] ✅ SCENE_EXPLICIT outfit_id="${explicitSceneOutfit.outfit_id}" at location="${locationId}" (category="${explicitOutfit.category || 'none'}")`);
            return Response.json({ text: t, source: 'scene_explicit_outfit', category: explicitOutfit.category || null, outfit_id: explicitOutfit.outfit_id });
          }
        }
      }
    }

    // ── PRIORITY 1: UNIFORM (work/school/jail/hospital) ──────────────────────
    // Resolve the effective location ID: passed locationId, then work/school/jail/hospital from presence.
    const presence = character.resolved_presence_status || character.location_status || '';
    const effectiveLocationId = locationId
      || (presence === 'at_work' ? (character.current_work_location_id || character.occupation_location_id || null) : null)
      || (presence === 'at_school' ? (character.current_school_location_id || character.education_location_id || null) : null)
      // A confined character's facility is their incarceration record when it is set, and
      // otherwise the place they are actually held — a prisoner whose facility link is
      // empty must still reach the facility, never fall through to their own closet.
      || (presence === 'incarcerated'
        ? (character.incarceration_facility_id || character.resolved_current_location_id || character.current_home_location_id || null)
        : null)
      || (presence === 'hospitalized' ? (character.resolved_current_location_id || null) : null);

    if (effectiveLocationId) {
      const locRecord = (prefetchedLocation && prefetchedLocation.id === effectiveLocationId)
        ? prefetchedLocation
        : ((await base44.asServiceRole.entities.LocationReference.filter({ id: effectiveLocationId }, null, 1).catch(() => []))?.[0] || null);
      if (locRecord) {
        const uniformText = resolveUniformText(character, locRecord);
        if (uniformText) {
          console.log(`[resolveCharacterOutfitContext] ✅ UNIFORM for "${character.name}" at "${locRecord.name}": "${uniformText.substring(0,80)}"`);
          // A uniform replaces the outfit, never the jewelry: a ring worn every day is still
          // on their hand on shift. Ordinary Always Wear pieces stay off with the uniform.
          return finish({ text: uniformText, source: 'uniform', category: 'uniform' }, 'uniform');
        }
      }
    }

    // ── CLOSET FILTER ─────────────────────────────────────────────────────────
    // A closet that was not part of the record that was read is a FAILED RETRIEVAL, not an
    // empty closet. The character is read again in full before any conclusion is drawn, so a
    // partial record can never make an existing wardrobe look absent.
    let closetItems: any[] | null = Array.isArray(character.character_closet) ? character.character_closet : null;
    if (closetItems === null) {
      const fullRecord = (await base44.asServiceRole.entities.Character.filter({ id: characterId }, null, 1).catch(() => []))?.[0] || null;
      if (fullRecord) {
        character = fullRecord;
        closetItems = Array.isArray(fullRecord.character_closet) ? fullRecord.character_closet : [];
        console.log(`[resolveCharacterOutfitContext] closet missing from first read for "${character.name}" — re-read in full (${closetItems.length} items)`);
      } else {
        closetItems = [];
      }
    }
    const outfits = closetItems.filter((item: any) => item.outfit_id);

    // No closet — absolute last resort: current_outfit stub only
    if (!outfits.length) {
      const co = character.current_outfit;
      const t = co ? buildOutfitText(co) || co.label?.trim() || null : null;
      console.warn(`[resolveCharacterOutfitContext] ⚠️ No closet for "${character.name}" — ${t ? 'using current_outfit stub' : 'no wardrobe constraint'}`);
      return finish({ text: t, source: t ? 'current_outfit_no_closet_fallback' : 'no_closet', category: null });
    }

    // ── PRIORITY 1.5: SPECIAL OCCASION (StoryEvent today) ─────────────────────
    // Calendar events (weddings, funerals, date nights, etc.) activate "Today's Special
    // Occasion" above Home/Daily Wear but below required uniforms. Keyword-matched only —
    // generic meet-ups do NOT force a special outfit.
    let specialOccasionCategory = null;
    try {
      const etDateForEvents = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
      const todayStrForEvents = `${etDateForEvents.getFullYear()}-${String(etDateForEvents.getMonth()+1).padStart(2,'0')}-${String(etDateForEvents.getDate()).padStart(2,'0')}`;
      // The character's own calendar decides their own occasion. The viewer's events must
      // never decide what an encountered character wears, and a character from another
      // account must still reach their own wedding, funeral or gala.
      const events = await base44.asServiceRole.entities.StoryEvent.filter({ owner_email: character.owner_email || requestingEmail }, '-event_date', 100).catch(() => []);
      const occasionKws: Array<[RegExp, string]> = [
        [/\b(wedding|bridesmaid|groomsman|wedding guest|rehearsal dinner|funeral|memorial|viewing|wake|burial|celebration of life|gala|black tie|fundraiser|charity ball|red carpet|awards?|premiere|graduation|commencement|ceremony|prom)\b/i, 'formal'],
        [/\b(date night|romantic|anniversary|candlelit|valentine)\b/i, 'date_night'],
        [/\b(club|nightclub|party|birthday party|bar hop|night out)\b/i, 'nightlife'],
        [/\b(church|worship|mass|baptism|communion|service|bible study)\b/i, 'church'],
      ];
      for (const ev of (events || [])) {
        if (!ev?.event_date || ev.event_date !== todayStrForEvents) continue;
        const participates = (ev.participant_character_ids || []).includes(characterId) || (ev.focus_character_ids || []).includes(characterId);
        if (!participates) continue;
        const text = `${ev.title || ''} ${ev.plot || ''} ${ev.additional_notes || ''}`;
        for (const [pat, cat] of occasionKws) { if (pat.test(text)) { specialOccasionCategory = cat; break; } }
        if (specialOccasionCategory) break;
      }
      if (specialOccasionCategory) console.log(`[resolveCharacterOutfitContext] ✅ SPECIAL OCCASION for "${character.name}": ${specialOccasionCategory}`);
    } catch (e) { /* non-blocking */ }

    // ── RESOLVE TARGET CATEGORY ───────────────────────────────────────────────
    // A circumstance that has established its own clothing (a performance on stage) decides
    // the category; otherwise today's special occasion, then the context.
    const targetCategory = categoryOverride || specialOccasionCategory || resolveTargetCategory(character, locationCategory || null);
    const chain = FALLBACK_CHAINS[targetCategory] || ['daily_casual', 'lounge'];

    // ── DAY-STABLE INDEX ──────────────────────────────────────────────────────
    // Uses Eastern Time day-of-year so rotation is consistent regardless of UTC offset.
    const etNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
    const dayOfYear = Math.floor((etNow - new Date(etNow.getFullYear(), 0, 0)) / 86400000);
    const idHash = (character.id || '').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    const stableIndex = dayOfYear + idHash;

    const rotationEnabled = character.outfit_rotation_enabled !== false;

    console.log(`[resolveCharacterOutfitContext] char="${character.name}" category="${targetCategory}" rotation=${rotationEnabled ? 'ON' : 'OFF'} locationCategory="${locationCategory || 'none'}"`);

    // ── ROTATION ON ───────────────────────────────────────────────────────────
    if (rotationEnabled) {
      // ── ROTATION GROUP — THE SAME OUTFIT THE APP SHOWS AS "CURRENTLY WEARING" ──
      // The closet resolves ONE outfit per rotation GROUP (Home, Daily Wear, …) for today:
      // the group's numbered outfits, ordered by type then number, cycled by the Eastern day
      // index, with today's group override first. Selecting inside a single category here
      // chose a different outfit than the one displayed — a picture wearing another day's
      // clothes. This is that same rule, so the image and the closet agree.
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
      // A group-wide pick is right for ordinary day wear, but someone who is sleeping,
      // bathing, working out or swimming wears THAT activity's own outfit. Only the two
      // general categories rotate as a whole group, so a Home-group pick can never dress
      // a sleeping person in a lounging outfit.
      const _groupGeneral = targetCategory === 'lounge' || targetCategory === 'daily_casual';
      const _groupName = _groupGeneral
        ? (Object.keys(ROTATION_GROUPS).find(g => ROTATION_GROUPS[g].includes(targetCategory)) || null)
        : null;
      if (_groupName) {
        const _groupCats = ROTATION_GROUPS[_groupName];
        const _groupPool = outfits.filter(o => _groupCats.includes(o.category));
        const _ov = character.today_category_outfit_overrides;
        if (_ov?.date && _ov?.overrides) {
          const _todayStr = `${etNow.getFullYear()}-${String(etNow.getMonth() + 1).padStart(2, '0')}-${String(etNow.getDate()).padStart(2, '0')}`;
          if (_ov.date === _todayStr) {
            for (const cat of _groupCats) {
              const overrideId = _ov.overrides[cat];
              if (!overrideId) continue;
              const outfit = _groupPool.find(o => o.outfit_id === overrideId);
              const t = outfit ? buildOutfitText(outfit) || outfit.label?.trim() || null : null;
              if (t) return finish({ text: t, source: 'today_category_override', category: cat });
            }
          }
        }
        const _numbered = _groupPool
          .filter(o => o.rotation_number != null && o.rotation_number !== "")
          .sort((a, b) => (_catOrder.indexOf(a.category) - _catOrder.indexOf(b.category)) || (Number(a.rotation_number) - Number(b.rotation_number)));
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
              console.log(`[resolveCharacterOutfitContext] ✅ ROTATION_GROUP "${_groupName}" idx=${stableIndex % _numbered.length}/${_numbered.length} cat="${picked.category}" → "${t.substring(0, 80)}"`);
              return finish({ text: t, source: 'rotation_group_today', category: picked.category });
            }
          }
        }
      }

      // P1/P2: today_category_outfit_overrides (date-scoped, ET-authoritative) + day-stable
      // rotation by category chain, resolved TOGETHER.
      //
      // The category in use is the FIRST category in the chain that actually owns clothing.
      // A manual "wear today" selection belongs to that one slot: it is honoured there and
      // is never worn in place of another category's own outfits. So a Daily Casual
      // selection survives a gym trip and is worn again on returning to Daily Casual, while
      // a Work or Lounge outfit the person owns is never replaced by it.
      //
      // Rotation mirrors outfitRotationEngine.pickFromPool: outfits with rotation_number are
      // sorted ascending and cycled by day-index so the user's numbered sequence is
      // respected. Outfits without rotation_number fall back to day-index over the full
      // pool. This ensures the daily rotation re-reads the current selection instead of
      // locking to DB array order or a previous day's pick.
      const overrideState = character.today_category_outfit_overrides;
      const todayStr = `${etNow.getFullYear()}-${String(etNow.getMonth()+1).padStart(2,'0')}-${String(etNow.getDate()).padStart(2,'0')}`;
      const todayOverrides = (overrideState?.date && overrideState.date === todayStr && overrideState?.overrides)
        ? overrideState.overrides
        : null;
      if (overrideState?.date && overrideState.date !== todayStr) {
        console.log(`[resolveCharacterOutfitContext] today_category_outfit_overrides stale (stored="${overrideState.date}" today="${todayStr}") — ignored`);
      }

      for (const cat of chain) {
        const pool = outfits.filter(o => o.category === cat);
        if (!pool.length) continue;
        const overrideId = todayOverrides?.[cat];
        if (overrideId) {
          const overrideOutfit = outfits.find(o => o.outfit_id === overrideId);
          const overrideText = overrideOutfit ? buildOutfitText(overrideOutfit) || overrideOutfit.label?.trim() || null : null;
          if (overrideText) {
            console.log(`[resolveCharacterOutfitContext] ✅ TODAY_OVERRIDE cat="${cat}" → "${overrideText.substring(0,80)}"`);
            return finish({ text: overrideText, source: 'today_category_override', category: cat });
          }
        }
        const numbered = pool
          .filter(o => o.rotation_number != null && o.rotation_number !== "")
          .sort((a, b) => Number(a.rotation_number) - Number(b.rotation_number));
        const unnumbered = pool.filter(o => o.rotation_number == null || o.rotation_number === "");
        const favorites = unnumbered.filter(o => o.is_favorite);
        const candidates = numbered.length > 0
          ? numbered
          : (favorites.length > 0 ? favorites : unnumbered);
        if (!candidates.length) continue;
        const picked = candidates[stableIndex % candidates.length];
        const t = buildOutfitText(picked) || picked.label?.trim() || null;
        if (t) {
          console.log(`[resolveCharacterOutfitContext] ✅ ROTATION_ON cat="${cat}" idx=${stableIndex % candidates.length}/${candidates.length} rot_num=${picked.rotation_number ?? 'none'} → "${t.substring(0,80)}"`);
          return finish({ text: t, source: 'closet_rotation', category: cat });
        }
      }

      // The chain missed: the intended outfit and its fallbacks genuinely do not exist.
      // That is not the same as owning nothing — clothing this person does own is still
      // theirs to wear, and the picture must never fall back to an avatar's clothing while
      // a closet exists. What they own is chosen for the circumstance, once and stably.
      const owned = pickOwnedOutfitForContext(outfits, targetCategory, stableIndex);
      if (owned) {
        const ownedText = buildOutfitText(owned) || owned.label?.trim() || null;
        if (ownedText) {
          console.log(`[resolveCharacterOutfitContext] ✅ CONTEXTUAL_OWNED cat="${owned.category}" (chain miss for "${targetCategory}") → "${ownedText.substring(0,80)}"`);
          return finish({ text: ownedText, source: 'closet_contextual_owned', category: owned.category });
        }
      }
      console.warn(`[resolveCharacterOutfitContext] ROTATION_ON chain miss for "${targetCategory}" — no owned outfit to wear`);
      return Response.json({ text: null, source: 'closet_chain_miss', category: targetCategory });
    }

    // ── ROTATION OFF ──────────────────────────────────────────────────────────
    // Rotation OFF — P1: manual_category_selections (persistent per-category selection)
    const manualSelections = character.manual_category_selections;
    if (manualSelections) {
      for (const cat of chain) {
        const selectedId = manualSelections[cat];
        if (selectedId) {
          const outfit = outfits.find(o => o.outfit_id === selectedId);
          const t = outfit ? buildOutfitText(outfit) || outfit.label?.trim() || null : null;
          if (t) {
            console.log(`[resolveCharacterOutfitContext] ✅ ROTATION_OFF manual_category cat="${cat}" → "${t.substring(0,80)}"`);
            return finish({ text: t, source: 'rotation_off_manual_category', category: cat });
          }
        }
      }
    }

    // ROTATION OFF: current_outfit is the authority. null = nothing selected.
    // Do NOT auto-pick from the closet — that would override the user's explicit "no selection" state.
    const currentOutfitId = character.current_outfit?.outfit_id || null;
    if (!currentOutfitId) {
      console.log(`[resolveCharacterOutfitContext] ROTATION_OFF no selection (current_outfit=null) — returning null`);
      return Response.json({ text: null, source: 'rotation_off_no_selection', category: null });
    }

    // current_outfit is set — find it in closet and use it
    const selectedOutfit = outfits.find(o => o.outfit_id === currentOutfitId);
    const t = selectedOutfit ? buildOutfitText(selectedOutfit) || selectedOutfit.label?.trim() || null : null;
    if (t) {
      console.log(`[resolveCharacterOutfitContext] ✅ ROTATION_OFF current_outfit → "${t.substring(0,80)}"`);
      return finish({ text: t, source: 'rotation_off_current_outfit', category: selectedOutfit?.category || targetCategory });
    }

    // current_outfit ID found but outfit deleted from closet — treat as null
    console.warn(`[resolveCharacterOutfitContext] ROTATION_OFF current_outfit id="${currentOutfitId}" not in closet — returning null`);
    return Response.json({ text: null, source: 'rotation_off_outfit_deleted', category: null });

  } catch (error) {
    console.error('[resolveCharacterOutfitContext] Fatal:', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});