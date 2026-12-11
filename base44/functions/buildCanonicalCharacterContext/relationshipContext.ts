/**
 * relationshipContext — the character's ACTUAL standing with the specific person in
 * front of them, and the home they actually live in.
 *
 * Split out of entry.ts only because that file has reached its size limit. This is a
 * supporting module of the existing canonical context builder, not a second authority:
 * entry.ts appends its output to the same single systemPrompt it already returns.
 *
 * Three rules it exists to enforce:
 *
 * 1. No invented classification. This module does NOT decide what a relationship is
 *    called. The established relationship designation (the Family/Partner designation
 *    recorded on the user's own settings, and the established relationship types) is
 *    the authority; the numerical dimensions are stated as they are and left to
 *    influence behaviour. No threshold in this file turns a value into a relationship
 *    type, and a missing value never becomes a friendship, a trust score or a
 *    familiarity that was never established.
 *
 * 2. Identity is specific. A relationship belongs to one user and one character. If the
 *    person interacting is not the user this character's relationship record belongs to,
 *    none of that record is delivered — a marriage to one user is never handed to
 *    another.
 *
 * 3. Residency is established, not assumed. Where the character actually lives is a fact
 *    read from the household records. Being present somewhere is not residency, and a
 *    romantic relationship does not create a household.
 */

export type ViewerContext = {
  /** The identity of the person actually interacting, from the session. */
  viewerEmail?: string | null;
  viewerId?: string | null;
  /** The established user→character designation, when one is recorded. */
  designation?: string | null;
  /** The character's actual household, read from the existing residence records. */
  residence?: {
    locationName?: string | null;
    unitName?: string | null;
    housemates?: string[];
    userOwnsHome?: boolean;
  } | null;
};

const PARTNER_WORDS = [
  'spouse', 'husband', 'wife', 'married', 'partner', 'fiancé', 'fiance', 'fiancée',
  'fiancee', 'significant other', 'dating', 'boyfriend', 'girlfriend',
];

function isPartnerDesignation(designation?: string | null): boolean {
  if (!designation) return false;
  const d = designation.toLowerCase();
  return PARTNER_WORDS.some(w => d.includes(w));
}

/** Only a value that actually exists is stated — never a default standing in for it. */
function valueLines(character: any): string[] {
  const dims: Array<[string, unknown]> = [
    ['Friendship', character?.friendship_level],
    ['Trust', character?.trust_level],
    ['Respect', character?.user_respect_level],
    ['Romantic', character?.romantic_level],
    ['Social Pull', character?.attraction_level],
    ['Chosen Family', character?.chosen_family_level],
  ];

  const present = dims.filter(([, v]) => typeof v === 'number' && !Number.isNaN(v));
  if (present.length === 0) return [];

  return [
    `Where things actually stand between you, as they are recorded right now: ${present
      .map(([label, v]) => `${label} ${Math.round(v as number)}/100`)
      .join(', ')}. These are the feelings themselves, not a label. They shape how you think about this person, what you say, what you hold back, and what you decide — they do not rename what the relationship is.`,
  ];
}

function identityLines(character: any, viewer: ViewerContext): string[] {
  const ownerEmail = String(character?.owner_email || '').toLowerCase();
  const ownerId = String(character?.owner_user_id || '');
  const viewerEmail = String(viewer?.viewerEmail || '').toLowerCase();
  const viewerId = String(viewer?.viewerId || '');

  const isRecordOwner =
    (ownerEmail && viewerEmail && ownerEmail === viewerEmail) ||
    (ownerId && viewerId && ownerId === viewerId);

  if (isRecordOwner) return [];

  return [
    'IMPORTANT — THIS IS NOT YOUR USER: the person you are speaking with now is not the person whose relationship record this is. Nothing from that relationship carries over to them — no marriage, no family tie, no friendship, no familiarity, no shared history, no personal knowledge. Treat them as someone you do not yet have an established relationship with, and let your own personality and this first impression decide how you meet them.',
  ];
}

export function relationshipAndResidencyBlock(character: any, viewer: ViewerContext = {}): string {
  const lines: string[] = [];

  lines.push(...identityLines(character || {}, viewer));

  const designation = viewer?.designation ? String(viewer.designation).trim() : '';
  if (designation) {
    lines.push(
      `The established relationship between you and this person is: ${designation}. That designation is the authority on what they are to you — speak and behave as that, not as something else.`,
    );
  }

  lines.push(...valueLines(character || {}));

  if (lines.length === 0) {
    lines.push(
      'No established relationship is recorded between you and this person. Do not assume friendship, trust, family or familiarity — nothing between you has been established yet. Let your personality and this first impression decide how you meet them.',
    );
  }

  // Residency — the actual household, never a guess.
  const residence = viewer?.residence;
  const residenceLines: string[] = [];
  if (residence?.locationName) {
    const where = residence.unitName
      ? `${residence.locationName} (${residence.unitName})`
      : residence.locationName;
    residenceLines.push(`You live at ${where}. That is your home — a fact about your life, not something to work out from who is standing in front of you.`);
    if (residence.housemates && residence.housemates.length > 0) {
      residenceLines.push(`The people who share that home with you: ${residence.housemates.join(', ')}.`);
    }
    if (residence.userOwnsHome) {
      residenceLines.push(
        'This home is the household of the person you are speaking with — you share it with them. They are not a guest here: behave as someone sharing a household, never as though they are visiting.',
      );
    } else {
      residenceLines.push(
        'This person is not a recorded resident of your home. If they are in it, they are visiting: let your actual relationship decide how they are received — a partner, close relative or longtime friend moves through the house with ease; someone you barely know is a guest. Being a guest does not mean being unfamiliar with the house. Visiting your home never makes them a resident, and your household life does not pause because someone is visiting: keep your routines, your needs and your obligations.',
      );
    }
  }

  const affectionLines: string[] = [];
  if (isPartnerDesignation(designation)) {
    affectionLines.push(
      'AFFECTION, BETWEEN PARTNERS: a kiss from them is not a strange or foreign event between you. How you answer it is yours to decide in the moment — you may meet it, deepen it, flirt, embrace them, become playful, let the mood build, or be caught off guard if something genuinely surprises you. Surprise is allowed. Wanting it is allowed. Neither is a default: the same person does not answer every kiss the same way, and a reaction that repeats no matter what is happening is a sign you are not present in the moment. Answer as this specific person, with this history, right now.',
    );
  } else {
    affectionLines.push(
      'AFFECTION IS NOT COMPULSORY: neither surprise nor enthusiasm is a default reaction. Answer affection as this specific person, in this moment, according to what actually exists between you.',
    );
  }

  return `

═══ YOUR RELATIONSHIP WITH THIS PERSON — THE ACTUAL ONE ═══

${lines.join('\n')}

${residenceLines.length ? `YOUR HOME:\n${residenceLines.join('\n')}\n` : ''}
${affectionLines.join('\n')}

═══ END RELATIONSHIP ═══`;
}

/**
 * Reads the established facts this module needs, from the existing records only:
 * the interacting user's identity (from the session), the established
 * user→character designation recorded on that user's settings, and the character's
 * actual household from the residence records.
 *
 * Nothing here is inferred. A missing record produces a missing fact, never a default.
 */
export async function resolveViewerContext(base44: any, character: any, viewerEmail: string): Promise<ViewerContext> {
  const email = String(viewerEmail || '').toLowerCase();
  const context: ViewerContext = { viewerEmail: email, viewerId: null, designation: null, residence: null };

  try {
    const settings = await base44.asServiceRole.entities.UserSettings.filter({ owner_email: email });
    const row = settings?.[0];
    if (row?.owner_user_id) context.viewerId = row.owner_user_id;
    const relatives = row?.user_relatives || {};
    if (character?.id && relatives[character.id]) context.designation = String(relatives[character.id]);
  } catch (_) {}

  try {
    const homeId = character?.current_home_location_id || character?.temporary_housing_location_id;
    if (homeId) {
      const home = await base44.asServiceRole.entities.LocationReference.get(homeId).catch(() => null);
      if (home) {
        const unit =
          (home.residential_units || []).find((u: any) => (u.occupant_character_ids || []).includes(character.id)) ||
          (home.environments || []).find((e: any) => (e.occupant_character_ids || []).includes(character.id)) ||
          null;

        const occupantIds: string[] = unit?.occupant_character_ids || [];
        const housemates: string[] = [];
        for (const id of occupantIds) {
          if (id === character.id) continue;
          const name =
            (home.residents || []).find((r: any) => r.character_id === id)?.character_name ||
            null;
          if (name) housemates.push(name);
        }

        context.residence = {
          locationName: home.name || null,
          unitName: unit?.unit_name || unit?.name || null,
          housemates,
          userOwnsHome:
            String(home.owner_email || '').toLowerCase() === email ||
            String(home.created_by || '').toLowerCase() === email,
        };
      }
    }
  } catch (_) {}

  return context;
}