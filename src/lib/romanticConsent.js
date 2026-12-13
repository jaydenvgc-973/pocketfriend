/**
 * romanticConsent.js — what the RECEIVING character actually does about an advance.
 *
 * Selecting Flirt With, Kiss or Moonwink is an initiation, not an outcome. This resolves
 * the other person's own response from the attributes the app already stores — never from
 * the fact that the activity was chosen.
 *
 * The rules deliberately avoid false equivalences:
 *   - Social Pull is interpersonal draw, not sexual attraction.
 *   - Friendship, Trust and Respect are not willingness.
 *   - Romantic is not required for a willing kiss between two adults.
 *   - A compatible orientation is not attraction.
 *   - A flirtatious trait is not blanket consent.
 *   - A high value held by ONE person never establishes the other person's feelings.
 *
 * Every path can decline. Nothing here writes relationship values, invents feelings, or
 * changes a character's sexuality.
 */

const lower = (v) => String(v || "").toLowerCase();

const isGay = (o) => o === "gay" || o === "gay (dl)" || o === "lesbian";
const isBi = (o) => o === "bisexual" || o === "pansexual" || o === "queer" || o === "fluid";

/**
 * How this character's established pattern of attraction meets this person.
 * Returns a multiplier on openness — never a guarantee, never zero for everyone.
 */
export function orientationOpenness(orientation, characterGender, otherGender) {
  const o = lower(orientation);
  const cg = lower(characterGender);
  const og = lower(otherGender);
  if (!o || o === "unspecified" || o === "unknown") return 1;
  const same = !!cg && !!og && cg === og;
  const opposite = (cg === "male" && og === "female") || (cg === "female" && og === "male");
  const nonBinary = og === "non-binary" || og === "other";
  if (o === "straight" || o === "heterosexual") return same ? 0.35 : nonBinary ? 0.6 : 1;
  if (isGay(o)) return opposite ? 0.35 : 1;
  if (isBi(o)) return 0.9;
  if (o === "asexual") return 0.15;
  return 1;
}

const hasTrait = (c, key) => c?.[key] === true;
const traitText = (c) => [
  c?.personality_summary, c?.communication_style, c?.archetype,
  ...(Array.isArray(c?.personality_traits) ? c.personality_traits : []),
].filter(Boolean).join(" ").toLowerCase();

/** Traits that make someone read an advance warmly, playfully, or warily. */
function traitTemperament(character) {
  let playful = 0;
  let reserved = 0;
  if (hasTrait(character, "trait_flirty")) playful += 2;
  if (hasTrait(character, "trait_uninhibited")) playful += 1.5;
  if (hasTrait(character, "trait_romanticizes")) playful += 0.5;
  if (hasTrait(character, "trait_hard_to_read")) reserved += 1;
  if (hasTrait(character, "trait_stubborn")) reserved += 0.5;
  if (hasTrait(character, "trait_cynical")) reserved += 1;
  if (hasTrait(character, "trait_polite")) reserved += 0.5;
  if (hasTrait(character, "trait_rude")) reserved += 0.5;
  const text = traitText(character);
  if (/flirt|teas|playful|charming|seduc/.test(text)) playful += 1;
  if (/reserved|guarded|private|withdrawn|stoic|cold|distant/.test(text)) reserved += 1;
  return { playful, reserved };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Resolve the receiving character's response.
 *
 * @param {Object} params
 * @param {"flirt_with"|"kiss"|"moonwink"|"flirt"} params.action
 * @param {Object} params.target   the character receiving the advance (their own values)
 * @param {Object} params.initiator the person making it (for gender only)
 * @param {Object} params.relationship the target's own recorded feelings toward the initiator
 * @param {number} [params.random] injectable for deterministic checks
 * @returns {{ accepted: boolean, tone: string, intensity: number, reason: string }}
 */
export function resolveRomanticResponse({ action, target, initiator, relationship = {}, random = Math.random }) {
  const kind = lower(action);
  const openness = orientationOpenness(target?.sexual_orientation, target?.gender, initiator?.gender);
  const socialPull = Number(relationship?.attraction_level ?? relationship?.attraction_score ?? 0);
  const romantic = Number(relationship?.romantic_level ?? relationship?.romantic_score ?? 0);
  const trust = Number(relationship?.trust_level ?? relationship?.trust_score ?? 50);
  const friendship = Number(relationship?.friendship_level ?? relationship?.friendship_score ?? 50);
  const respect = Number(relationship?.user_respect_level ?? relationship?.respect_score ?? 50);
  const tension = Number(relationship?.tension_level ?? relationship?.tension_score ?? 0);
  const { playful, reserved } = traitTemperament(target);

  // A character who is asleep, passed out or in crisis cannot consent to anything.
  const status = lower(target?.resolved_presence_status);
  if (["sleeping", "passed_out", "hospitalized", "deceased"].includes(status)) {
    return { accepted: false, tone: "unavailable", intensity: 0, reason: "not able to respond right now" };
  }
  // Intoxication never substitutes for consent.
  if (lower(target?.emotional_state) === "intoxicated") {
    return { accepted: false, tone: "declined", intensity: 0, reason: "cannot meaningfully consent right now" };
  }

  // Willingness is about this person, right now — not about the initiator's enthusiasm.
  // Respect and trust open the door; tension closes it.
  const base = 30
    + socialPull * 0.22
    + friendship * 0.10
    + trust * 0.10
    + respect * 0.06
    + (romantic * 0.18)
    + playful * 6
    - reserved * 6
    - tension * 0.30;

  const threshold = kind === "flirt_with" || kind === "flirt" ? 34 : kind === "kiss" ? 52 : 62;
  // Orientation shapes comfort, it does not decide the person's manners: a warm, funny
  // decline is still a decline.
  const willingness = clamp(base * openness + (random() * 16 - 8), 0, 100);
  const accepted = willingness >= threshold;

  if (!accepted) {
    // How the refusal reads depends on who they are.
    const warm = friendship >= 55 && tension < 40;
    const tone = warm ? (playful >= 2 ? "playful_decline" : "gentle_decline") : (tension >= 55 ? "firm_boundary" : "awkward_decline");
    return { accepted: false, tone, intensity: 0, reason: "not willing in this moment" };
  }

  // Accepted — but acceptance is not romance, and not always smooth.
  const intensity = clamp(Math.round((willingness - threshold) / 3), 1, 10);
  const tone = romantic >= 55 && trust >= 55
    ? "warm"
    : playful >= 2
      ? "playful"
      : intensity <= 2
        ? "hesitant"
        : "willing";
  return { accepted: true, tone, intensity, reason: "willing" };
}

/** The line the narrative and the picture must both honour. */
export function outcomeDirection(outcome) {
  if (!outcome) return "";
  if (!outcome.accepted) {
    switch (outcome.tone) {
      case "firm_boundary": return "The advance is declined clearly. They hold their ground and keep their distance.";
      case "playful_decline": return "The advance is turned down with warmth and humour — friendly, not romantic.";
      case "gentle_decline": return "The advance is politely declined. Kindness, but no reciprocation.";
      case "unavailable": return "They are in no state to respond at all.";
      default: return "The advance is declined; the moment is awkward and does not become romantic.";
    }
  }
  switch (outcome.tone) {
    case "warm": return "The affection is mutual and openly warm.";
    case "playful": return "The moment is playful and unserious — chemistry without weight.";
    case "hesitant": return "It is willing but uncertain — uneven, shy, a little awkward.";
    default: return "It is willingly shared, without being dramatic.";
  }
}

/** Image direction for a resolved outcome — never a picture of something that did not happen. */
export function outcomeImageDirection(action, outcome) {
  if (!outcome) return "";
  const kind = lower(action);
  if (!outcome.accepted) {
    return kind === "kiss"
      ? "The kiss does not happen: the receiving person turns their head away or steps back, a hand raised, keeping distance. Expressions show refusal or discomfort, not romance."
      : "The receiving person does not reciprocate: friendly or uncomfortable body language, physical distance kept, no romantic intimacy.";
  }
  if (kind === "kiss") {
    return outcome.tone === "hesitant"
      ? "A willingly shared but uncertain kiss: tentative contact, uneven posture, eyes uncertain, a little awkward."
      : outcome.tone === "playful"
        ? "A playful, spontaneous kiss: smiling into it, light and unserious, hands casual rather than tender."
        : "A willingly shared kiss, warm and mutual.";
  }
  if (kind === "moonwink") {
    return outcome.tone === "playful"
      ? "Consenting adults close together, playful and easy, tasteful and non-explicit."
      : "Consenting adults in a mutually willing intimate moment, tasteful, non-explicit, implied rather than shown.";
  }
  return outcome.tone === "playful" || outcome.tone === "warm"
    ? "Flirtation is welcomed and reciprocated: relaxed, playful chemistry, close but not intimate."
    : "Flirtation is received politely without romantic reciprocation: friendly, composed, a little reserved.";
}