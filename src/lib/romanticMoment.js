/**
 * romanticMoment.js — Flirt With, Kiss and Moonwink are decided by the people in them.
 *
 * Nothing here is a willingness score, a threshold, a weight, a multiplier or a random
 * adjustment. The receiving person is asked, with their own established record in front of
 * them: who they are, how they are wired, what they feel about this specific person, what
 * has happened between them, and what kind of hour this is. Their answer is the outcome.
 *
 * The outcome is resolved BEFORE anything is shown, so the picture, the scene's own
 * narration, the dialogue, the relationship consequence and the journal all describe what
 * actually happened — a kiss that was accepted, a kiss that was declined, or a moment that
 * was warmly received without becoming romantic.
 *
 * Two flirtatious people may kiss with no romance between them. A discreet gay man may
 * appreciate attention from a woman without wanting her. A devoted partner is not a
 * stranger. Nobody is forced to accept and nobody is forced to refuse.
 *
 * Moonwink is an interface label only. It never appears in anything a character says,
 * writes, remembers or is shown doing.
 */

import { base44 } from "@/api/base44Client";

export const ROMANTIC_MOMENT_IDS = new Set(["kiss", "flirt_with", "moonwink"]);

export function isRomanticMoment(actionOrId) {
  const id = typeof actionOrId === "string" ? actionOrId : actionOrId?.id;
  return ROMANTIC_MOMENT_IDS.has(id);
}

/** The activity as the world would name it — never the strip's label. */
const IN_WORLD_NAME = {
  kiss: "a kiss",
  flirt_with: "flirtation",
  moonwink: "intimacy",
};

const num = (v) => (typeof v === "number" && !Number.isNaN(v) ? Math.round(v) : null);

/** Every established trait this person actually carries. */
function traitList(person) {
  const flags = Object.entries(person || {})
    .filter(([key, value]) => key.startsWith("trait_") && value === true)
    .map(([key]) => key.replace(/^trait_/, "").replace(/_/g, " "));
  return flags.length > 0 ? flags.join(", ") : "none recorded";
}

function quirks(person) {
  const list = (person?.quirks || []).map((q) => (typeof q === "string" ? q : q?.name || q?.label)).filter(Boolean);
  return list.length > 0 ? list.join(", ") : "none recorded";
}

/**
 * One person's own record, as it actually stands — the attributes the app already keeps.
 * Nothing is inferred, and nothing is filled in to make an outcome easier.
 */
export function describePerson(person, feelings = null) {
  if (!person) return "No record.";
  const lines = [
    `Name: ${person.name || person.display_name || "unknown"}`,
    `Gender: ${person.gender || "not recorded"}`,
    `Age: ${person.age ?? person.appearance_age ?? "not recorded"}`,
    `Sexual orientation: ${person.sexual_orientation || "not recorded"}`,
    `Personality: ${person.personality_summary || person.archetype || "not recorded"}`,
    `Traits: ${traitList(person)}`,
    `Quirks: ${quirks(person)}`,
    `Social energy: ${person.social_energy || "not recorded"}`,
    `Emotional state right now: ${person.emotional_state || "not recorded"}`,
    `Communication style: ${person.communication_style || "not recorded"}`,
  ];
  // How they stand with THIS person, taken from the directional record between the two of
  // them — never from the numbers on their own character record, which describe how they
  // stand with the account holder and with nobody else.
  if (feelings) {
    const dims = Object.entries(feelings)
      .filter(([, v]) => num(v) !== null)
      .map(([k, v]) => `${k} ${num(v)}/100`);
    if (dims.length > 0) lines.push(`How they stand with THIS person: ${dims.join(", ")}`);
    if (feelings.established) lines.push(`Established relationship between them: ${feelings.established}`);
    if (feelings.boundary) lines.push(`Boundary on record: ${feelings.boundary}`);
  }
  return lines.join("\n");
}

/**
 * How one person stands with another, from the established directional records.
 *
 * Character → character lives in CharacterRelationship (source_character_id = the person
 * whose feelings these are). Character → account holder lives in RelationshipState. The
 * numbers on the character record itself are never used for this: they are the character's
 * relationship with the user, not with whoever is standing in front of them.
 *
 * Social Pull is reported by its own established meaning — how drawn they are to this
 * person as a person, socially and personally. It is not romantic interest, and physical
 * attraction is only one possible part of it, never the whole of it.
 */
async function loadFeelings({ from, to, toIsUser }) {
  if (!from?.id || !to?.id) return null;
  if (toIsUser) {
    const rows = await base44.entities.RelationshipState.filter({ character_id: from.id }).catch(() => []);
    const r = rows?.[0];
    if (!r) return null;
    return {
      "Social Pull": r.attraction_score,
      Romantic: r.romantic_score,
      Friendship: r.friendship_score,
      Trust: r.trust_score,
      Respect: r.respect_score,
      "Chosen family": r.family_score,
      Tension: r.tension_score,
      established: r.relationship_label || null,
    };
  }
  const rows = await base44.entities.CharacterRelationship
    .filter({ source_character_id: from.id, target_character_id: to.id })
    .catch(() => []);
  const r = rows?.[0];
  if (!r) return null;
  return {
    "Social Pull": r.attraction_level,
    Friendship: r.friendship_level,
    Trust: r.trust_level,
    Respect: r.respect_level,
    Familiarity: r.familiarity_level,
    Tension: r.tension_level,
    established: `${r.relationship_type || "acquaintance"}${r.label_from_source_perspective ? ` — "${r.label_from_source_perspective}"` : ""}${r.is_family ? ", family" : ""}${r.is_household_member ? ", live together" : ""}`,
    boundary: r.is_hidden ? "kept private from others" : null,
  };
}

/**
 * Resolve what actually happens when this action is aimed at this person.
 *
 * @returns {{accepted:boolean, tone:string, what_happened:string, response_direction:string, image_direction:string, relationship_note:string}}
 */
export async function resolveRomanticMoment({ action, actor, target, location, characters = [], userDisplayName = null }) {
  const actionId = typeof action === "string" ? action : action?.id;
  const inWorld = IN_WORLD_NAME[actionId] || "a moment";
  const actorName = actor?.name || actor?.display_name || userDisplayName || "them";
  const targetName = target?.name || target?.display_name || "them";

  // The target's own record, and the actor's — the actor's own attributes shape how it is
  // offered, never how it is received.
  const targetRecord = (characters || []).find((c) => c.id === target?.id) || target || null;
  const actorRecord = (characters || []).find((c) => c.id === actor?.id) || actor || null;

  // The actual directional relationship between these two specific people, each side read
  // on its own. One person's feelings never establish the other's.
  const actorIsUser = actor?.isUser === true || actor?.id === "user";
  const targetIsUser = target?.isUser === true || target?.id === "user";
  const [targetFeelings, actorFeelings] = await Promise.all([
    loadFeelings({ from: targetRecord, to: actorIsUser ? { id: "user" } : actorRecord, toIsUser: actorIsUser }).catch(() => null),
    loadFeelings({ from: actorRecord, to: targetIsUser ? { id: "user" } : targetRecord, toIsUser: targetIsUser }).catch(() => null),
  ]);

  // THE USER'S OWN WILLINGNESS IS NOT UP FOR INTERPRETATION. When the user asked for this
  // moment and named themselves as the one receiving it, that request IS their consent for
  // this specific interaction — the narrative never invents a refusal on their behalf. What
  // remains the character's own is whether THEY take part, exactly as for anyone else.
  const decisionRules = targetIsUser
    ? `Decide ONLY what ${actorName} does now. ${targetName} asked for this moment and named themselves as the one receiving it, so ${targetName}'s willingness is already given for this specific interaction and is never part of the decision.
- Never write ${targetName} refusing, rejecting, resisting, pulling away, pushing ${actorName} away, objecting, or being unwilling, and never describe the moment as unwanted or unwelcome on ${targetName}'s part. Their reaction may be warm, surprised, flustered, playful or delighted — never a refusal.
- Whether ${actorName} takes part is still ${actorName}'s own decision, read from ${actorName}'s own record, exactly as it would be for anyone else.`
    : `Decide ONLY what ${targetName} actually does, from who ${targetName} actually is. This is not a score, a roll, or a threshold: read the record below and answer as that person would, in this moment.`;

  const prompt = `Two people are in a scene together at ${location?.name || "a place"}. ${actorName} has just offered ${inWoname(actionId)} to ${targetName}.

${decisionRules}

=== ${targetName.toUpperCase()} — THEIR OWN ESTABLISHED RECORD ===
${describePerson(targetRecord, targetFeelings)}

=== ${actorName.toUpperCase()} — WHO IS OFFERING IT ===
${describePerson(actorRecord, actorFeelings)}

${targetIsUser ? `HOW ${actorName.toUpperCase()} DECIDES WHETHER TO TAKE PART — read ${actorName}'s own record above; ${targetName} has already asked for this and wants it (all of these matter, none of them decides alone):` : "HOW TO DECIDE (all of these matter, none of them decides alone):"}
- Their sexual orientation is real. A gay man is gay; discretion is not a different orientation, and being discreet does not make him less gay. A gay man may still enjoy attention from a woman without wanting her. Never treat an orientation as automatic attraction toward anyone, and never change it.
- Social Pull is how drawn they are to this person as a person, socially and personally. It is not romantic interest. Physical attraction can be one part of it, but Social Pull also exists between people who feel none at all, so a high value never means they want to be kissed. Friendship is not romance, trust is not consent to intimacy, and a compatible orientation is not individual attraction.
- Their actual traits and quirks matter, individually: a flirtatious person may reciprocate playfully with no romantic feeling; a reserved person may be flustered despite real attraction; a rude or bold person may be blunt; someone who loves attention may enjoy it and still feel nothing romantic.
- Their established feelings toward THIS person matter, in their own dimensions. Two people deeply in love are naturally affectionate, not difficult. One person's love never establishes the other's.
- A willing moment does not require romance. Consenting adults may flirt or kiss because they enjoy it, are spontaneous, or find themselves in a playful situation, with no love or commitment implied. Do not impose romance, and do not impose refusal.
- Boundaries are real: a boundary stated before is respected, and being disregarded costs something.
- This is a place and an hour, not a vacuum: being at work, in public, in someone else's home, or at 3 AM matters.
- Intoxication or impaired judgment is NEVER consent.

RULES FOR WHAT YOU RETURN:
- "what_happened" is one short third-person past-tense sentence naming the people, in plain in-world language. If it was accepted, say what they did. If it was declined, say so plainly.${targetIsUser ? ` A decline here is ${actorName} not taking part — never ${targetName} refusing.` : ""} Never use the word "Moonwink" or any interface label.
- "response_direction" tells the scene how ${targetIsUser ? `${actorName} answers and carries it out right now, in one sentence, in ${actorName}'s own voice and body` : `${targetName} answers right now, in one sentence: their actual reaction, in their own voice and body`}.
- "image_direction" describes ONLY what the picture must show: facial expressions, posture, body language, physical spacing between them, and atmosphere. If it was declined, the picture shows the refusal, the distance, the reaction. If accepted but awkward, the picture shows awkward. Never describe explicit content, never undress anyone, and keep their clothing and the place as they are.
- "relationship_note" is one sentence on what this did to how they stand, or "nothing changed" when nothing did. A warm exchange may move a non-romantic dimension; a playful kiss does not create love; a declined kiss does not automatically damage friendship; respecting a boundary may help.

Return JSON only:
{"accepted": true or false, "tone": "romantic" | "playful" | "tender" | "awkward" | "hesitant" | "warm" | "declined", "what_happened": "...", "response_direction": "...", "image_direction": "...", "relationship_note": "..."}`;

  // There is no default outcome. A moment whose outcome was never established stays
  // unresolved — it is never written as a refusal, and never as an acceptance.

  try {
    const res = await base44.integrations.Core.InvokeLLM({
      prompt,
      response_json_schema: {
        type: "object",
        properties: {
          accepted: { type: "boolean" },
          tone: { type: "string" },
          what_happened: { type: "string" },
          response_direction: { type: "string" },
          image_direction: { type: "string" },
          relationship_note: { type: "string" },
        },
      },
    });
    const parsed = typeof res === "string" ? JSON.parse(res) : res;
    const text = String(parsed?.what_happened || "").trim();
    if (!text) {
      console.error("[romanticMoment] ✗ No outcome was established for this moment — it stays unresolved.");
      return { unresolved: true };
    }
    return {
      unresolved: false,
      accepted: parsed?.accepted === true,
      tone: String(parsed?.tone || (parsed?.accepted ? "warm" : "declined")),
      what_happened: text,
      response_direction: String(parsed?.response_direction || "").trim() || `${targetName} answers as themselves, in their own voice.`,
      image_direction: String(parsed?.image_direction || "").trim(),
      relationship_note: String(parsed?.relationship_note || "").trim() || "nothing changed",
    };
  } catch (err) {
    // A technical failure is not a character's decision. Nothing is invented in its place:
    // no acceptance, no refusal, no narrative, no image, no relationship change, no memory.
    console.error("[romanticMoment] ✗ Outcome could not be resolved — the moment stays unresolved:", err?.message || err);
    return { unresolved: true, error: err?.message || String(err) };
  }
}

function inWoname(actionId) {
  return IN_WORLD_NAME[actionId] || "a moment";
}

/**
 * The top image, drawn from the outcome rather than from the activity's name.
 * A refused kiss is a picture of a refusal; an awkward accepted kiss is awkward.
 */
export function buildRomanticImagePrompt({ action, actorName, targetName, locationName, outcome }) {
  const actionId = typeof action === "string" ? action : action?.id;
  const place = locationName || "the place they are in";
  const label = IN_WORLD_NAME[actionId] || "a moment";
  const accepted = outcome?.accepted === true;
  const tone = outcome?.tone || (accepted ? "warm" : "declined");
  const direction = String(outcome?.image_direction || "").trim();

  return `Photorealistic scene at ${place}. ${actorName} and ${targetName}: ${accepted
    ? `the ${label} between them has been accepted. ${direction || `they are close, ${tone}, their expressions and posture showing exactly how it landed`}.`
    : `the ${label} offered by ${actorName} was NOT accepted. ${direction || `${targetName} has drawn back, ${actorName} is left mid-gesture, real distance between them`}.`} Tone: ${tone}. Show the actual outcome through faces, posture, body language and spacing, never as a generic romantic pose. Keep both people's established faces, hair, build and the clothing they are wearing, and the place exactly as it is. Tasteful, non-explicit, no other people.`;
}