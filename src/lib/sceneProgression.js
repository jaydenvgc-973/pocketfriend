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
- When the moment genuinely allows it, one of them may start something ordinary — an activity this place actually permits — or something small and new may happen. Never because a beat was requested, never every beat, and never a location change, an arrival or a departure invented just to make the scene busier.
===`;
}

export default buildProgressionContract;