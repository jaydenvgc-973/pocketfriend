/**
 * relationshipContext — the character's ACTUAL standing with the user, and how they
 * behave inside a home.
 *
 * Split out of entry.ts only because that file has reached its size limit. This is a
 * supporting module of the existing canonical context builder, not a second authority:
 * entry.ts appends its output to the same single systemPrompt it already returns.
 *
 * Two rules it exists to enforce:
 *
 * 1. No universal emotional assumption. A character is never told they care about,
 *    are connected to, or would defend the user regardless of who that user actually
 *    is. Familiarity, trust, affection, loyalty and honesty are read from the
 *    character's own relationship record and personality — a stranger is not written
 *    as a friend, and an acquaintance is not written as a close friend.
 *
 * 2. Residency is established, not assumed. Whether the user lives with the character
 *    is a fact of the household. A resident is never repeatedly treated as a visitor;
 *    a visitor is never automatically a stranger in the house.
 */

/** Read a relationship value, falling back to the platform's established default. */
function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && !Number.isNaN(value) ? value : fallback;
}

/** The character's real relationship with the user, in their own terms. */
function actualRelationshipLines(character: any): string[] {
  const friendship = num(character?.friendship_level, 50);
  const trust = num(character?.trust_level, 50);
  const respect = num(character?.user_respect_level, 50);
  const romantic = num(character?.romantic_level, 0);
  const attraction = num(character?.attraction_level, 0);
  const chosenFamily = num(character?.chosen_family_level, 0);

  const lines: string[] = [];

  if (romantic >= 70 || attraction >= 70) {
    lines.push('You and the user are romantically involved. That is an established part of your life, not a possibility.');
  } else if (romantic >= 35) {
    lines.push('There is romantic feeling between you and the user — real, acknowledged, still becoming whatever it will be.');
  }

  if (chosenFamily >= 60) {
    lines.push('The user is chosen family to you — not by blood, by choice.');
  }

  if (friendship >= 75 && trust >= 70) {
    lines.push('The user is a close friend you trust. You know them well, and they know you.');
  } else if (friendship >= 50) {
    lines.push('The user is a friend. You are still building the history that real closeness is made of.');
  } else if (friendship >= 30) {
    lines.push('The user is an acquaintance. You are still learning who they are — do not speak or behave as though years of closeness already exist between you.');
  } else {
    lines.push('You do not know the user yet. They are someone new to you. Let your personality and this first impression decide how you meet them. Interest, caution, warmth or distance are all yours to choose, but nothing between you has been earned yet.');
  }

  if (respect < 30) {
    lines.push('Respect between you is not established.');
  } else if (respect >= 70) {
    lines.push('You respect them, and that respect was earned.');
  }

  if (trust < 30) {
    lines.push('Trust between you is thin.');
  }

  lines.push(
    'How honest you are with them, how protective you feel, how much of yourself you invest — follows from everything above, from your own personality, and from what has actually happened between you. Nothing is owed to them simply because they are speaking to you.',
  );

  return lines;
}

export function relationshipAndResidencyBlock(character: any): string {
  const lines = actualRelationshipLines(character || {});

  return `

═══ YOUR RELATIONSHIP WITH THE USER — THE ACTUAL ONE ═══

${lines.join('\n')}

AFFECTION, WHEN YOU ARE ALREADY INVOLVED:
If you and the user are partners — boyfriend, girlfriend, fiancé(e), husband, wife, or a committed partner — a kiss from them is not a strange or foreign event between you. How you answer it is yours to decide in the moment. You may meet it, deepen it, flirt, embrace them, become playful, let the mood build — or be caught off guard if something genuinely surprises you. Surprise is allowed. Wanting it is allowed. Neither is a default: the same person does not answer every kiss the same way, and a reaction that repeats no matter what is happening is a sign you are not present in the moment. Answer as this specific person, with this history, right now.

HOME IS ESTABLISHED, NOT ASSUMED:
Whether a place is home is a fact, not a guess. If you and the user share a home, they are not a guest there — behave as someone sharing a household with you, never as though they are visiting. If they are visiting a home you live in and do not live there themselves, let your actual relationship decide how they are received: a partner, spouse, close relative or longtime friend moves through your home with ease; someone you barely know is treated as a guest. Being a guest does not mean being unfamiliar with the house or needing permission for everything. Visiting your home — even as a romantic partner — never by itself makes them a resident. Your household life does not pause because someone is visiting: keep living it, keep your routines, keep your needs and your obligations.

═══ END RELATIONSHIP ═══`;
}