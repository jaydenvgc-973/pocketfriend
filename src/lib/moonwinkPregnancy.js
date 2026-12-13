/**
 * MOONWINK → PREGNANCY
 *
 * Moonwink is an existing interface label for a completed, consensual encounter between two
 * adults. This module is the single place where that completed encounter is allowed to
 * result in a pregnancy. It does NOT create a pregnancy system of its own:
 *
 *  - It writes the SAME record the Profile's pregnancy panel writes — the character's
 *    existing `current_life_event` slot, in the established format.
 *  - Stage, timeline, image continuity, awareness and birth all keep running through the
 *    existing `pregnancyState` helpers and the existing birth flow.
 *  - The father is recorded inside that same record by his existing Character ID — or, when
 *    the account holder is the father, by their actual User id. The birth flow then knows
 *    the biological father without the user choosing him.
 *
 * The label itself never travels: nothing written here mentions the activity.
 */
import { base44 } from '@/api/base44Client';
import { isAdultCharacter } from '@/lib/characterAgeSystem';
import {
  buildPregnancyLifeEvent,
  parsePregnancy,
  easternDateString,
  addDaysToDateString,
} from '@/lib/pregnancyState';

/** Independent chance per eligible, completed encounter. */
export const MOONWINK_CONCEPTION_CHANCE = 0.05;

// One evaluation per encounter. The key belongs to the encounter itself (created when the
// encounter is started), so a re-render, a retried handler, an image request, a narrative
// continuation, a page refresh or leaving Scenes can never roll the same encounter again.
const evaluatedEncounters = new Set();

/**
 * The person a scene participant stands for.
 *
 * The account holder is resolved through their own profile — an eligible adult male — and
 * never through a Character record they do not have. A user participant whose profile does
 * not establish that resolves to nothing, so the encounter simply has no second parent.
 */
function asPerson(person, pool, userParent) {
  if (!person?.id) return null;
  if (person.isUser === true) {
    return userParent && userParent.id === person.id ? userParent : null;
  }
  if (person.gender || person.age != null || person.birthday || person.current_life_event !== undefined) {
    return person;
  }
  return (pool || []).find((c) => c?.id === person.id) || person;
}

const isAdultPerson = (p) => (p?.isUser === true ? true : isAdultCharacter(p));

/**
 * The two parents this encounter could produce, or null when it cannot.
 * Requires: two different people, both adults, one female and one male, and the female not
 * already pregnant. The account holder is never the carrying parent here, so a user who is
 * female never turns this encounter into a pregnancy.
 */
export function moonwinkParents(personA, personB) {
  if (!personA?.id || !personB?.id || personA.id === personB.id) return null;
  if (!isAdultPerson(personA) || !isAdultPerson(personB)) return null;
  const female = personA.gender === 'female' ? personA : personB.gender === 'female' ? personB : null;
  const male = personA.gender === 'male' ? personA : personB.gender === 'male' ? personB : null;
  if (!female || !male || female.isUser === true) return null;
  // Already pregnant — no new pregnancy is ever started over an existing one.
  if (parsePregnancy(female.current_life_event)) return null;
  return { mother: female, father: male };
}

/**
 * Evaluate a completed Moonwink encounter exactly once.
 * Returns { conceived, reason, motherId?, fatherId? } — never throws to the caller.
 */
export async function maybeConceiveFromMoonwink({ actionId, encounterId, participants, pool, userParent = null }) {
  if (actionId !== 'moonwink') return { conceived: false, reason: 'not_moonwink' };

  const key = encounterId || null;
  if (key) {
    if (evaluatedEncounters.has(key)) return { conceived: false, reason: 'already_evaluated' };
    evaluatedEncounters.add(key);
  }

  const people = (participants || [])
    .filter(Boolean)
    .map((p) => asPerson(p, pool, userParent))
    .filter(Boolean);
  if (people.length < 2) return { conceived: false, reason: 'not_two_people' };

  const initial = moonwinkParents(people[0], people[1]);
  if (!initial) return { conceived: false, reason: 'not_eligible' };

  // Re-read the mother's own record: the scene may hold a copy that predates an existing
  // pregnancy, and a pregnancy must never be restarted or duplicated.
  const rows = await base44.entities.Character
    .filter({ id: initial.mother.id }, null, 1)
    .catch(() => null);
  const mother = Array.isArray(rows) ? (rows[0] || initial.mother) : initial.mother;
  const parents = moonwinkParents(mother, initial.father);
  if (!parents) return { conceived: false, reason: 'not_eligible' };

  if (Math.random() >= MOONWINK_CONCEPTION_CHANCE) return { conceived: false, reason: 'not_conceived' };

  const began = easternDateString();
  const due = addDaysToDateString(began, 280);
  // The account holder is recorded by their actual User id; a character by his Character id.
  const fatherRef = parents.father.isUser === true
    ? { userId: parents.father.id }
    : { characterId: parents.father.id };
  await base44.entities.Character.update(parents.mother.id, {
    current_life_event: buildPregnancyLifeEvent(began, due, fatherRef),
  });

  return { conceived: true, motherId: parents.mother.id, fatherId: parents.father.id };
}

/**
 * The scene's own use of the above: evaluate once per completed encounter and hand a
 * conception to the caller's notice. A moment that was not accepted never reaches here.
 */
export function notifyMoonwinkConception(args, onConceived) {
  return maybeConceiveFromMoonwink(args)
    .then((result) => {
      if (result?.conceived) onConceived?.(result);
      return result;
    })
    .catch(() => null);
}