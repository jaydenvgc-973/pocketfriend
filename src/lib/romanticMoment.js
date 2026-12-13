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
export function describePerson(person) {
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
  // The established relationship dimensions, each on its own — never merged into one.
  const dims = [
    ["Social Pull", person.attraction_level],
    ["Romantic", person.romantic_level],
    ["Friendship", person.friendship_level],
    ["Trust", person.trust_level],
    ["Respect", person.user_respect_level],
    ["Chosen family", person.chosen_family_level],
    ["Relational jealousy", person.relational_jealousy],
    ["Envy jealousy", person.envy_jealousy],
  ].filter(([, v]) => num(v) !== null);
  if (dims.length > 0) lines.push(`How they stand with the other person: ${dims.map(([k, v]) => `${k} ${num(v)}/100`).join(", ")}`);
  return lines.join("\n");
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

  const prompt = `Two people are in a scene together at ${location?.name || "a place"}. ${actorName} has just offered ${inWoname(actionId)} to ${targetName}.

Decide ONLY what ${targetName} actually does, from who ${targetName} actually is. This is not a score, a roll, or a threshold: read the record below and answer as that person would, in this moment.

=== ${targetName.toUpperCase()} — THEIR OWN ESTABLISHED RECORD ===
${describePerson(targetRecord)}

=== ${actorName.toUpperCase()} — WHO IS OFFERING IT ===
${describePerson(actorRecord)}

HOW TO DECIDE (all of these matter, none of them decides alone):
- Their sexual orientation is real. A gay man is gay; discretion is not a different orientation, and being discreet does not make him less gay. A gay man may still enjoy attention from a woman without wanting her. Never treat an orientation as automatic attraction toward anyone, and never change it.
- Social Pull is not physical attraction, friendship is not romance, trust is not consent to intimacy, and a compatible orientation is not individual attraction.
- Their actual traits and quirks matter, individually: a flirtatious person may reciprocate playfully with no romantic feeling; a reserved person may be flustered despite real attraction; a rude or bold person may be blunt; someone who loves attention may enjoy it and still feel nothing romantic.
- Their established feelings toward THIS person matter, in their own dimensions. Two people deeply in love are naturally affectionate, not difficult. One person's love never establishes the other's.
- A willing moment does not require romance. Consenting adults may flirt or kiss because they enjoy it, are spontaneous, or find themselves in a playful situation, with no love or commitment implied. Do not impose romance, and do not impose refusal.
- Boundaries are real: a boundary stated before is respected, and being disregarded costs something.
- This is a place and an hour, not a vacuum: being at work, in public, in someone else's home, or at 3 AM matters.
- Intoxication or impaired judgment is NEVER consent.

RULES FOR WHAT YOU RETURN:
- "what_happened" is one short third-person past-tense sentence naming the people, in plain in-world language. If it was accepted, say what they did. If it was declined, say so plainly. Never use the word "Moonwink" or any interface label.
- "response_direction" tells the scene how ${targetName} answers right now, in one sentence: their actual reaction, in their own voice and body.
- "image_direction" describes ONLY what the picture must show: facial expressions, posture, body language, physical spacing between them, and atmosphere. If it was declined, the picture shows the refusal, the distance, the reaction. If accepted but awkward, the picture shows awkward. Never describe explicit content, never undress anyone, and keep their clothing and the place as they are.
- "relationship_note" is one sentence on what this did to how they stand, or "nothing changed" when nothing did. A warm exchange may move a non-romantic dimension; a playful kiss does not create love; a declined kiss does not automatically damage friendship; respecting a boundary may help.

Return JSON only:
{"accepted": true or false, "tone": "romantic" | "playful" | "tender" | "awkward" | "hesitant" | "warm" | "declined", "what_happened": "...", "response_direction": "...", "image_direction": "...", "relationship_note": "..."}`;

  const fallback = {
    accepted: false,
    tone: "hesitant",
    what_happened: `${actorName} offered ${inWorld} to ${targetName}, and ${targetName} did not take it up.`,
    response_direction: `${targetName} does not go along with it, and answers as themselves.`,
    image_direction: `clear distance between them, ${targetName} turned slightly away with an unreadable expression, ${actorName} left mid-gesture, ordinary clothing and the place unchanged`,
    relationship_note: "nothing changed",
  };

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
    if (!text) return fallback;
    return {
      accepted: parsed?.accepted === true,
      tone: String(parsed?.tone || (parsed?.accepted ? "warm" : "declined")),
      what_happened: text,
      response_direction: String(parsed?.response_direction || "").trim() || fallback.response_direction,
      image_direction: String(parsed?.image_direction || "").trim() || fallback.image_direction,
      relationship_note: String(parsed?.relationship_note || "").trim() || "nothing changed",
    };
  } catch (err) {
    // A failed resolution is a failure, never an assumed acceptance. The moment is not
    // represented as having happened.
    console.error("[romanticMoment] ✗ Outcome could not be resolved:", err?.message || err);
    return fallback;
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