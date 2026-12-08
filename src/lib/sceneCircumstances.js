/**
 * sceneCircumstances
 *
 * Turns the information the app ALREADY holds into the standing reality of a scene:
 * why each person is in this place, and what that place is to them.
 *
 * Employment, job title, residence, school enrollment, shifts and class hours all come
 * from existing character + location records (Eastern Time). Nothing new is created and
 * nothing is invented:
 *   - employed HERE and on shift  → working here
 *   - employed HERE off shift     → their workplace, not their workday
 *   - enrolled HERE, class in     → student here
 *   - lives HERE                  → home (a campus residence is still a home)
 *   - employed or enrolled ELSEWHERE → their job/school stays there; they are a visitor here
 *
 * Used by both Scenes dialogue pathways (user-present and observed).
 */
import { isCharacterAtWork, isCharacterOnShift, isCharacterAtSchool, isLocationActiveNow } from '@/lib/workScheduleUtils';
import { isJailOrPrison, isIncarceratedCharacter } from '@/lib/jailSceneRules';
import { buildRideContextBlock } from '@/lib/sceneRide';
import { buildTransportContextBlock } from '@/lib/sceneTransport';
import { buildLocationAuthorityBlock } from '@/lib/locationAuthority';
import { resolveEmployerIdentity } from '@/lib/employerIdentity';
import { getUnitById } from '@/lib/residentialUnits';
import { getWorkplaceById } from '@/lib/locationWorkspaces';
import { getOnSiteResidence, isOnSiteResidenceZone } from '@/lib/onsiteResidence';

const nameOf = (p) => p?.name || p?.display_name || null;

/**
 * WHICH SPACE THIS MOMENT IS IN — and what that space actually is.
 *
 * A property is not its spaces. A residence configured inside a business property (the
 * Places page keeps these in `environments`, `residential_units` and `workplaces`) is a
 * home: the business that operates elsewhere in the same building is a different place,
 * and its description, staff and opening hours never describe this moment.
 *
 * Read only from what Places already stores. Never inferred from a room's name, a
 * character's job, a personality, or the parent property's category.
 */
export function resolveSceneEnvironment(location, { spaceId = null, zoneName = null } = {}) {
  if (!location) return null;
  const parentName = location.name || 'this place';
  const base = {
    parentName,
    parentCategory: location.category || null,
    name: parentName,
    kind: 'place',
    isResidence: false,
    isWorkplace: false,
    occupantIds: [],
  };

  // One business inside the property — a workplace space.
  const workplace = getWorkplaceById(location, spaceId);
  if (workplace) {
    return {
      ...base,
      kind: 'workplace',
      isWorkplace: true,
      name: workplace.name || parentName,
      label: `${workplace.name || 'a workplace'} — a workplace inside ${parentName}`,
      businessType: workplace.business_type || null,
    };
  }

  // One configured residence of the property — an apartment, a house, a living space.
  const unit = getUnitById(location, spaceId);
  if (unit) {
    const unhoused = unit.living_space_kind === 'unhoused_living_space';
    return {
      ...base,
      kind: unhoused ? 'unhoused living space' : 'residence',
      isResidence: true,
      name: unit.unit_name || parentName,
      label: `${unit.unit_name || 'a residence'} — ${unhoused ? 'a living space' : 'a residence'} inside ${parentName}`,
      occupantIds: unit.occupant_character_ids || [],
      residenceType: unit.residence_type || null,
    };
  }

  // One configured environment of the property, as the user classified it.
  const environment = (location.environments || []).find((e) => e?.id && e.id === spaceId) || null;
  if (environment) {
    const type = environment.type || 'operational';
    return {
      ...base,
      kind: type,
      isResidence: type === 'residential',
      isWorkplace: type === 'operational',
      name: environment.name || parentName,
      label: `${environment.name || 'this space'} — ${type === 'residential' ? 'a residence' : type === 'operational' ? 'an operational space' : `a ${type} space`} inside ${parentName}`,
      occupantIds: environment.occupant_character_ids || [],
      environmentType: type,
    };
  }

  // A zone the user assigned to the property's own on-site residence.
  const residence = getOnSiteResidence(location);
  if (residence && isOnSiteResidenceZone(location, zoneName)) {
    return {
      ...base,
      kind: 'residence',
      isResidence: true,
      name: residence.name || parentName,
      label: `${residence.name || 'the residence'} — a residence inside ${parentName}`,
      occupantIds: residence.occupant_character_ids || [],
      onSiteResidence: residence,
    };
  }

  // No space chosen: the property itself is the scene. A home stays a home.
  const isHome = ['home', 'hotel', 'shelter'].includes(base.parentCategory || '');
  return {
    ...base,
    kind: isHome ? 'residence' : 'place',
    isResidence: isHome,
    occupantIds: [
      ...(location.resident_character_ids || []),
      ...(location.residents || []).map((r) => r?.character_id).filter(Boolean),
    ],
  };
}

/** The setting a scene prompt opens with, in one phrase. */
export function describeSceneEnvironmentLine(location, opts = {}) {
  const environment = resolveSceneEnvironment(location, opts);
  if (!environment) return '';
  if (environment.isResidence) return 'a residence — a home';
  if (environment.isWorkplace) return 'a workplace';
  return String(environment.parentCategory || '').replace(/_/g, ' ');
}

/**
 * What the selected space IS, and what that means for the people in it. This is the block
 * that keeps a parent property's business identity from describing a residence — and keeps
 * presence from becoming employment.
 */
export function buildSceneEnvironmentBlock({ location, environment }) {
  if (!location || !environment) return '';

  if (environment.isResidence) {
    const parent = environment.parentName;
    const insideParent = environment.name !== parent ? ` inside ${parent}` : '';
    return `=== THE PLACE THIS MOMENT IS IN ===
This moment happens inside ${environment.name}${insideParent} — a home.
- A home is not an operational workspace. Any business that operates elsewhere in ${parent} — its work, its customers, its opening hours, its staff and the description of its operations — is not this home and does not describe this moment. ${parent} is only where this home stands.
- Every room of this home belongs to the home. A room that could also exist in a business (an office, a study, a studio, a workshop, a front desk) is still part of the home: its name never turns this residence into a workplace.
- Living or staying here never puts anyone on duty. A person works only when their own scheduled shift is actually running; otherwise they are home and off the clock, whatever their job is, whoever employs them, and however much their work matters to them.
- Anyone here who does not live in this home is a guest of the people who do. A guest is never staff: no duties, no serving, no shift, no workplace authority, and no employment simply because they are standing in this home. If a guest lends a hand, that is a favour between people, not a job.
- Work can still be part of this moment. Someone may talk about their job, check something for work, or choose to do a work-related task here — that is their own choice or responsibility, and it changes neither their shift nor what this home is.
- The relationships between these people are already established above. Relatives, partners, friends and housemates stay exactly that here: a shared employer, a shared business or a shared shift never replaces what they are to each other.
- A guest is part of this moment, not an audience for it. The people who live here include them the way these particular people would, in their own words and their own manner — never with a scripted welcome, a formal greeting, or the manner of serving a customer.
- Nobody is described as at work, on shift, opening up, closing down, taking inventory or serving customers in this home unless something established above actually says so.`;
  }

  if (environment.isWorkplace) {
    return `=== THE PLACE THIS MOMENT IS IN ===
This moment happens inside ${environment.name}, a workplace inside ${environment.parentName}.
- This is an operational setting: the people working here are the ones whose own shift is running now, and they work from their real job, routine and responsibilities.
- Living in ${environment.parentName} never puts anyone on duty inside ${environment.name}. A resident who is not on shift is a visitor or a customer here, exactly like anyone else.
- A person who is present without working here is never staff: no duties, no serving, no shift, no workplace authority, and no employment because they are standing in the room.
- This is a working place, not a residence: nobody lives here and nobody treats it as home.`;
  }

  return '';
}

function jobTitleAt(person, location) {
  return location?.worker_job_titles?.[person?.id]
    || person?.work_details?.job_title
    || person?.occupation
    || null;
}

/**
 * Employment at THIS place comes from the character's own employment record or a shift
 * defined here — never from the location's worker roster array, which lists people whose
 * actual job is somewhere else. A job belongs to one place only.
 */
function worksHere(person, location) {
  if (!person?.id || !location) return false;
  if (person.occupation_location_id === location.id) return true;
  if (person.current_work_location_id === location.id) return true;
  if ((person.additional_occupation_locations || []).some((a) => a?.location_id === location.id)) return true;
  // A student roster entry is an enrollment, not a job.
  if (/^student\b/i.test(String(location.worker_job_titles?.[person.id] || '').trim())) return false;
  if (location.worker_shifts?.[person.id]) return true;
  return false;
}

/**
 * On shift HERE — decided only by an established schedule, never by a stored presence
 * status. A finished shift can never be presented as the character still working.
 */
function onShiftHere(person, location, onShiftIds) {
  if (onShiftIds?.has?.(person.id)) return true;
  if (person.sceneRole === 'on-shift employee') return true;
  const studentRosterEntry = /^student\b/i.test(String(location?.worker_job_titles?.[person?.id] || '').trim());
  if (!studentRosterEntry && location?.worker_shifts?.[person?.id] && isCharacterOnShift(person.id, location)) return true;
  const occupationLinkedHere = person?.occupation_location_id === location?.id
    || (person?.additional_occupation_locations || []).some((a) => a?.location_id === location?.id);
  // Only a character whose own employment record points at THIS place is judged by
  // their own hours — a job elsewhere never makes this place their shift.
  if (occupationLinkedHere) return isCharacterAtWork(person, location);
  return false;
}

function studiesHere(person, location) {
  if (!person || !location) return false;
  if (person.student_status && person.student_status !== 'enrolled') return false;
  if (person.education_location_id === location.id) return true;
  if ((person.education_enrollments || []).some((e) => e && (e.location_id === location.id || e.institution_location_id === location.id))) return true;
  return false;
}

/** Class is in session here, using the school's own hours and the existing attendance check. */
function classInSession(person, location) {
  if (isCharacterAtSchool(person, location).attending) return true;
  const open = isLocationActiveNow(location); // null = no hours established
  if (open !== null) return open === true;
  return person?.resolved_presence_status === 'at_school';
}

function livesHere(person, location, homeResidentIds) {
  if (!person || !location) return false;
  if (homeResidentIds?.has?.(person.id)) return true;
  if (person.is_home_resident === true || person.sceneRole === 'home resident') return true;
  return !!person.current_home_location_id && person.current_home_location_id === location.id;
}

/** Their job or school is somewhere else — said plainly, so this place is never confused with it. */
function elsewhereFacts(person, location, locationsById) {
  const bits = [];
  const workplaceId = person?.occupation_location_id || null;
  // The employer is the business inside the property that already claims this person;
  // the property is only the building that business operates inside.
  const wpLoc = workplaceId ? locationsById?.[workplaceId] || null : null;
  const employer = wpLoc ? resolveEmployerIdentity(wpLoc, person.id) : null;
  const workplaceName = employer
    ? employer.employer_name
    : (person?.occupation_location_name || wpLoc?.name || null);
  const employerBuilding = employer?.shows_location ? employer.location_name : null;
  const job = person?.work_details?.job_title || person?.occupation || null;

  const employedElsewhere = !!workplaceId && workplaceId !== location?.id;
  if (employedElsewhere) {
    const shiftNow = wpLoc ? isCharacterOnShift(person.id, wpLoc) : null;
    const shiftLine = shiftNow === true
      ? 'Their shift there is in progress right now, so they are here on a break from it.'
      : shiftNow === false ? 'They are not on a shift there at this moment.' : '';
    const buildingPart = employerBuilding ? ` (inside ${employerBuilding})` : '';
    bits.push(`${nameOf(person)} WORKS AT ${workplaceName || 'another place'}${buildingPart}${job ? ` as ${job}` : ''} — not here. ${shiftLine} They are NOT employed here and do not act as staff, take orders, or serve anyone here.`);
  }

  const schoolId = person?.education_location_id || null;
  const enrolledElsewhere = person?.student_status === 'enrolled' && schoolId && schoolId !== location?.id;
  if (enrolledElsewhere) {
    bits.push(`${nameOf(person)} IS ENROLLED AT ${person.education_location_name || 'another school'} — not here. This place is not their school, and being inside it does not make them a student here.`);
  }

  return bits;
}

/**
 * One person's established standing in this place.
 * @returns {string|null} a sentence describing why they are here
 */
export function describePersonHere({ person, location, onShiftAtLocationIds = null, homeResidentIds = null, locationsById = null, environment = null }) {
  const name = nameOf(person);
  if (!name || !location) return null;

  const status = person.resolved_presence_status || '';
  const jobTitle = jobTitleAt(person, location);
  const text = [];
  // The household's temporary child-care caregiver (existing child-supervision system).
  // On duty only while the assignment stands: children are home and no adult who lives
  // here has returned. A visiting adult never ends it.
  const caregiverOnDuty = person.is_sitter === true && person.sitter_assigned_to_location_id === location.id;

  const employedHere = worksHere(person, location);
  const onShift = employedHere && onShiftHere(person, location, onShiftAtLocationIds);
  const enrolledHere = studiesHere(person, location);
  const classNow = enrolledHere && classInSession(person, location);
  const residentHere = livesHere(person, location, homeResidentIds);

  // Whether this person lives in THIS home, when the scene is inside one residence of a
  // property. Everyone else in the room is a guest of the people who actually live here —
  // including a resident of another residence of the same property.
  const residenceOccupants = new Set(environment?.occupantIds || []);
  const livesInThisHome = environment?.isResidence
    ? (residenceOccupants.size > 0 ? residenceOccupants.has(person.id) : residentHere)
    : null;
  const guestOfHome = environment?.isResidence === true && livesInThisHome === false;

  if (status === 'hospitalized') {
    text.push(`${name} is a PATIENT here, receiving care.`);
  } else if (['incarcerated', 'confined', 'house_arrest'].includes(status)) {
    text.push(`${name} is CONFINED here.`);
  } else if (caregiverOnDuty && !onShift && !classNow) {
    text.push(`${name} is the TEMPORARY CAREGIVER for the household they were assigned to, here on duty: they are looking after the children of that household until an adult who actually LIVES IN THAT HOUSEHOLD comes back. Adults in other apartments of the same building do not supervise those children, and do not end this. Any child at home with them is being cared for, not left alone. Being here is their job right now — they are not a guest, not a visitor, and not someone who wandered in, and an adult who only stops by to visit does not end their responsibility. If asked why they are here, that is the answer.`);
  } else if (guestOfHome && !onShift && !classNow) {
    // Someone who does not live in this home is a guest of the people who do — never
    // staff, never an employee of the business elsewhere on the property, and never part
    // of the household.
    const elsewhere = elsewhereFacts(person, location, locationsById);
    if (elsewhere.length > 0) text.push(...elsewhere);
    text.push(`${name} is a GUEST here — visiting the people who live in this home. A guest is never staff: no duties, no shift, no workplace authority, and no employment simply because they are standing in this home. They are here as themselves, because of the people they came to see.`);
  } else if (residentHere && !onShift && !classNow) {
    // A campus residence is still a home. Living on school property does not mean
    // attending class while at home.
    text.push(`${name} LIVES HERE — this is home.${enrolledHere
      ? ` They are also a student at ${person.education_location_name || 'this school'}, but at home the day is theirs: relaxing, eating, studying, sleeping or spending time with people — never sitting in a class that is not in session.`
      : ' Being home is not an event or an arrival; it is where their ordinary day happens.'}`);
  } else if (employedHere) {
    text.push(`${name} WORKS HERE${jobTitle ? ` as ${jobTitle}` : ''}. ${onShift
      ? 'They are on shift right now: they know the job, the routine, the coworkers and their own responsibilities here. They did not stop by, wander in, or come to hang out — this is their workday.'
      : 'This is their workplace, but no scheduled shift is running now: they are off the clock and are here for their own reasons. Being here does not put them back on duty.'}`);
  } else if (enrolledHere) {
    const activity = person.current_education_activity && person.current_education_activity !== 'none'
      ? `, currently: ${person.current_education_activity}`
      : '';
    text.push(`${name} IS A STUDENT HERE${person.education_location_name ? ` (enrolled at ${person.education_location_name})` : ''}${activity}. ${classNow
      ? 'Class time is happening now: classes, coursework, professors, classmates and assignments are their normal reality. This is not a hangout and they did not come here to kill time.'
      : 'They are on campus outside scheduled class hours, so studying, socializing or free time here is legitimate — and they still know they are a student here, not someone attending class right now.'}`);
  } else if (residentHere) {
    text.push(`${name} LIVES HERE.`);
  } else if (isJailOrPrison(location) && !isIncarceratedCharacter(person, location)) {
    // At a prison or jail, being inside the building is not a sentence. A visitor came
    // on purpose and walks back out on their own terms.
    const elsewhere = elsewhereFacts(person, location, locationsById);
    if (elsewhere.length > 0) text.push(...elsewhere);
    text.push(`${name} is VISITING this facility — not incarcerated, not held, not confined. They came for a reason of their own: to see a specific person inside, to meet a member of staff, to drop something off, or to handle business with the facility. They know they can leave whenever they choose, and nothing here is keeping them.`);
  } else {
    const elsewhere = elsewhereFacts(person, location, locationsById);
    if (elsewhere.length > 0) text.push(...elsewhere);
    text.push(`${name} is here as a visitor${elsewhere.length > 0 ? '' : ' — no job, enrollment or residence ties them to this place'}.`);
  }

  const activity = String(person.current_activity || '').trim();
  if (activity && !/^(home|idle|none)$/i.test(activity)) {
    text.push(` Right now: ${activity}.`);
  }

  return text.join('');
}

/**
 * The scene-wide block: who is here, why, and how that must shape what they say.
 */
export function buildSceneCircumstances({ location, participants = [], backgroundPeople = [], onShiftAtLocationIds = null, homeResidentIds = null, locationsById = null, ride = null, spaceId = null, zoneName = null }) {
  if (!location) return '';
  // Which space of the property this moment is actually in — a residence, a workplace, or
  // one configured environment. It decides what the place IS before anyone is described.
  const environment = resolveSceneEnvironment(location, { spaceId, zoneName });
  const environmentBlock = buildSceneEnvironmentBlock({ location, environment });
  // A ride is a fact about this scene like any other. A journey by bus, train, taxi or plane
  // states its transportation method AND the stage they are actually in — an airport lobby is
  // not the aircraft. A car ride states the owner's own vehicle and where it is going.
  const rideBlock = ride ? (ride.transport ? buildTransportContextBlock(ride) : buildRideContextBlock(ride)) : '';

  const seen = new Set();
  const lines = [];
  for (const person of participants) {
    if (!person?.id || seen.has(person.id)) continue;
    if (person.isUser === true) continue;
    // Background people of the place have no canonical record — they are handled below
    // by the role they hold here, never as an established character.
    if (person.isNpc === true || String(person.id).startsWith('npc_')) continue;
    seen.add(person.id);
    const described = describePersonHere({ person, location, onShiftAtLocationIds, homeResidentIds, locationsById, environment });
    if (described) lines.push(`- ${described}`);
  }

  const background = (backgroundPeople || []).filter((b) => b?.name && b?.role);

  // A prison or jail is not a sentence for everyone inside it. This applies whether or
  // not any established character is here: the user may be the one visiting.
  const jailVisitorRule = isJailOrPrison(location)
    ? `

=== PRISON / JAIL — VISITORS ARE VISITORS ===
- Only a person described as CONFINED or as an inmate of this facility is incarcerated here. Anyone else inside this facility is visiting, working, or dropping something off — never an inmate.
- A visitor came for a reason of their own: to see a specific person inside, to meet a member of staff, to drop something off, or to handle business with the facility. What they say and do follows that reason — a conversation in the visiting area is a visit, not time served.
- A visitor is free to leave whenever they choose. They are never locked in, never escorted against their will, never processed or booked, never strip-searched, never counted in a head count, never told when they may go, and never described as trapped, confined, held, or unable to leave.
- Signing in, showing ID, or a search at the entrance is a condition of entry, not captivity: they walk back out the same way they came in.
- Visiting hours ending a visit never makes the visitor a prisoner.`
    : '';

  // Who answers for this place inside the world — and the standing rule that owning,
  // administering, sharing, editing or viewing it in the app is not a role in the world.
  // Both scene pathways (user present and observed) get it from here.
  const authorityBlock = buildLocationAuthorityBlock(location);

  if (lines.length === 0 && background.length === 0 && !jailVisitorRule && !rideBlock && !authorityBlock && !environmentBlock) return '';

  const backgroundLine = background.length > 0
    ? `\n- The other people here hold the roles this place actually gives them: ${background.map((b) => `${b.name} (${String(b.role).toLowerCase()})`).join(', ')}. They speak and behave from that role — a bartender works the bar, a teacher teaches the room, a receptionist handles check-in — and they are never confused with, or stood in for by, the established people above.`
    : '';

  // The facility's own population: an inmate is serving time here, not calling in.
  const confinedBackground = isJailOrPrison(location)
    ? background.filter((b) => /inmate|prisoner|detainee/i.test(String(b.role || '')))
    : [];
  const confinedBackgroundLine = confinedBackground.length > 0
    ? `\n- ${confinedBackground.map((b) => b.name).join(', ')} ${confinedBackground.length === 1 ? 'is an INMATE' : 'are INMATES'} of this facility: serving time here, living by its rules, with no freedom to walk out. They are never a visitor and never staff.`
    : '';

  return `${environmentBlock ? `${environmentBlock}\n\n` : ''}=== WHO IS HERE, AND WHY (ALREADY TRUE — NEVER REDISCOVERED) ===
${lines.join('\n')}${backgroundLine}${confinedBackgroundLine}

HOW THIS SHAPES WHAT THEY SAY:
- These facts are their lived reality, not news. Nobody announces their job, school or schedule in every line — it simply shows in what they notice, do, and care about.
- A job and a school belong to ONE place. Being scheduled to work never makes any other place their workplace, and being inside a school during class hours never makes anyone enrolled there. Visiting a business or a campus does not create employment or enrollment.
- Current location and current activity outweigh every schedule. Someone who stepped out from work is not working wherever they happen to be; someone whose shift has ended is not still on duty just because they remained at their workplace.
- A person can be an employee without working right now, a student without being in class, and a campus resident without attending anything. Do not extend one identity across the whole day.
- Nobody's reason for being here changes because this scene opened. Nobody just arrived, just got here, decided to stop by, or came to check the place out: they were already doing what they are doing.
- What already happened to them stays true. A test already taken has been taken; a shift already finished is over; an event stated as past is past and is never treated as still to come.
- Only someone described above as a visitor speaks like a visitor. A person who works, studies or lives here never speaks like an uninformed guest in their own workplace, school or home.
===${jailVisitorRule}${authorityBlock ? `\n\n${authorityBlock}` : ''}${rideBlock ? `\n\n${rideBlock}` : ''}`;
}