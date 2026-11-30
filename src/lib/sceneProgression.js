/**
 * sceneProgression
 *
 * The one correction shared by every "Let them continue" path in Scenes: the observed
 * scene beat (generateObserveBeat) and the user-present scene turn (sendMessage with
 * continuation). It supplies two things the generation prompts were missing:
 *
 *   1. WHERE THEY ACTUALLY ARE — the authoritative live situation of the people in the
 *      scene (a transport stage, the inside of a car, or the place their own presence
 *      records now put them), which outranks the place the scene was opened in.
 *   2. HOW A SCENE CONTINUES — the difference between progressing the experience and
 *      generating more words about the same subject.
 *
 * No new pipeline, no new storage, no polling: both callers already build these prompts.
 */

/** A place name that is safe to print inside a prompt line. */
function clean(value) {
  return String(value || "").trim();
}

/**
 * The people's real circumstances right now, from what the scene already holds.
 * Returns null when the scene's own location is still the truth.
 */
export function buildCurrentSituation({ location, ride = null, cast = [] }) {
  const openedAt = clean(location?.name);
  const destination = clean(ride?.destination?.name || ride?.destination?.spaceLabel || ride?.spaceLabel);

  // Public transportation: they are at the terminal, in the stage they have reached.
  if (ride?.transport) {
    const hub = clean(ride.hubName || ride.hub?.name || ride.hub);
    const stages = Array.isArray(ride.stages) ? ride.stages : [];
    const stage = clean(stages[ride.stageIndex || 0]);
    const vehicle = clean(ride.transport.label || ride.transport.value).toLowerCase();
    const where = [hub, stage].filter(Boolean).join(" — ");
    if (!where) return null;
    return `They are at ${where}${vehicle ? `, waiting for or travelling by the ${vehicle}` : ""}${destination ? `, on their way to ${destination}` : ""}. This is where they are right now${openedAt && openedAt !== hub ? ` — not ${openedAt}, which is where this scene began` : ""}.`;
  }

  // Inside a car: the vehicle is the room they are in until they arrive.
  if (ride?.car) {
    const car = clean(ride.car.label) || "a car";
    const owner = clean(ride.ownerName);
    return `They are inside ${car}${owner ? `, ${owner}'s car` : ""}${destination ? `, travelling to ${destination}` : ""}. The car is the room this moment happens in${openedAt ? `, not ${openedAt}` : ""}.`;
  }

  // They moved: their own live presence records agree on a place that is not the one the
  // scene was opened in. That place is where they are now.
  const real = (cast || []).filter((c) => c && c.id && c.isNpc !== true && !String(c.id).startsWith("npc_"));
  const names = [...new Set(real.map((c) => clean(c.resolved_current_location_name)).filter(Boolean))];
  if (openedAt && names.length === 1 && names[0] !== openedAt) {
    return `They are at ${names[0]} now${destination ? `, on their way to ${destination}` : ""}. This is where they are right now — not ${openedAt}, which is where this scene began.`;
  }
  return null;
}

import { isInfantCharacter } from '@/lib/characterAgeStage';
import { filterDashes } from '@/lib/dashFilter';

/**
 * How a scene continues. Passed to both generation paths; it never adds events by itself.
 */
export function buildProgressionContract({ transcript = "", place = "", situation = null, structured = false }) {
  const where = clean(place) || "this place";
  // A courtroom, a ceremony or another proceeding has its own sequence. It advances to its
  // next step; it never changes subject or goes quiet the way an ordinary conversation may.
  const moveForward = structured
    ? `- This is a structured proceeding. Move it to its next real step and stop there. Never return to a step, question, objection, ruling or statement that has already been completed, and never re-open a matter that was settled above.`
    : `- Each beat must add something: information the others did not have, a question that opens something, a decision, a conclusion, a natural change of subject, a shared activity, or a comfortable silence. A beat that only restates what is above is not a continuation.
- When a subject has run its course, let it end. These people may move to another subject that fits their lives, or be together without talking.`;
  return `=== CONTINUING A SCENE IS NOT EXTENDING A CONVERSATION ===
Everything above has already happened between these people, and they know all of it. The dialogue is knowledge they now carry, never a subject they owe more words to.
- The last line above is the newest state of the scene. What happens now follows from that line — not from the subject that was being discussed before it.
${situation ? `- Where they are right now: ${situation} Every word, action and observation must fit that, even when the conversation began somewhere else. Anywhere named earlier in this prompt as where the scene is happening is only where it began — it is not where they are. They do not announce the change or explain it; they simply behave as people who are there.` : `- They are at ${where}. Every word, action and observation must fit it.`}
- Never express a point that is already above in different words. Different sentences carrying the same sentiment, opinion, worry or observation are the same line said twice. If a point has been made, it has been made.
${moveForward}
- If the newest line above is a narrative or an activity rather than speech, that is the situation they are in now. Nobody returns to the conversation that came before it as though it had not happened.
- A direction or instruction that was already played out is history. It is never carried out a second time or referred to as something to do.
- Let them differ, agree slowly, misunderstand, decline to answer, or stay quiet. Not everyone responds to every statement, and nobody is agreeable just to keep the exchange going.
- Someone starting something ordinary is a normal part of the scene, not an exception to it. Never invent a location change, an arrival or a departure just to make the scene busier.
===`;
}

/**
 * How the people in a scene act on their own. The same contract for every participation
 * mode: the account holder being present changes who they can talk to and share the moment
 * with, never whether they are able to act. It adds no events by itself and never forces one.
 */
export function buildAutonomyContract({ present = false } = {}) {
  return `=== THEY ARE LIVING THIS MOMENT ON THEIR OWN TERMS ===
${present
    ? `The account holder is here as a person taking part. Their presence changes who these people can talk to and share things with. It changes nothing about whether they are able to act.`
    : `Nobody from outside this scene is here.`}
- These people are individuals living their own lives in this moment. They do not wait to be told what to do, and they do not need anyone's permission to do something ordinary.
- Anyone here may begin something of their own at any point, without discussing it first: hunger becomes food being made or eaten, dishes in the sink get washed, a bed gets made, tiredness becomes sitting down or lying down, a show gets put on, a pet gets picked up, a room gets tidied, an ordinary responsibility gets handled. A warm moment between two adults who are free to may become a kiss. Friction that has actually built may become an argument.
- Their own needs, habits, personality, relationships, responsibilities and this place are reason enough. Nothing has to be raised in conversation beforehand, nobody announces a plan before doing it, and nobody asks whether they may.
- More than one person may act in the same moment when that is what is happening. Several people can be doing different ordinary things at once.
- Nobody thanks, credits or refers to anyone for it. There is no instruction behind it, no one who suggested it, and no one operating anybody.
- Use only what this place, their age, their relationships and their circumstances actually allow. Never give anyone an action their role or their circumstances forbid.
- This is never forced. A moment that is only conversation is complete on its own. Never invent an action to make the moment busier, and never repeat one that is already in this scene.
${present ? `- Someone here may invite the account holder to join in, ask them something, or start something with them. What the account holder does about it is theirs alone: never write their words, decisions, consent, thoughts or participation.` : ``}
- Describe an action briefly in the third person, naming the person, the way an established scene activity reads ("Marisol starts gathering the dishes."). Set ongoing true when it is something they are now doing rather than something finished in this beat.
- Return any number of these actions — one, several, or none — according to what is actually happening. There is no quota in either direction.`;
}

/**
 * Turns what the model returned as things these people did on their own into the SAME
 * scene activity lines the strip produces — so they are shown, remembered and continued
 * from identically, in either participation mode. Anyone not actually in this scene, and
 * anyone below speaking age, is dropped.
 */
export function autonomousActionsFrom(res, people) {
  const raw = Array.isArray(res?.spontaneous_actions)
    ? res.spontaneous_actions
    : (res?.spontaneous_action ? [res.spontaneous_action] : []);
  const stamp = Date.now();
  return raw.map((item, i) => {
    const name = String(item?.character_name || '').trim().toLowerCase();
    const who = (people || []).find((p) => String(p?.name || '').trim().toLowerCase() === name);
    const description = String(item?.description || '').trim();
    if (!who || !description || isInfantCharacter(who)) return null;
    // The line always names the person who did it, the way the strip's activities read.
    const text = filterDashes(description);
    return {
      id: `act_auto_${stamp}_${i}`,
      sender: 'activity',
      content: text.toLowerCase().startsWith(who.name.toLowerCase()) ? text : `${who.name} ${text}`,
      emoji: item?.emoji || null,
      // Finished is canon; still going on is underway — the same distinction the strip uses.
      is_canon_event: item?.ongoing !== true,
      autonomous: true,
      timestamp: new Date().toISOString(),
    };
  }).filter(Boolean);
}

export default buildProgressionContract;