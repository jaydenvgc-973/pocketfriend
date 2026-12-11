/**
 * relationshipContext — the character's ACTUAL standing with the specific person in
 * front of them, and the home they actually live in.
 *
 * Split out of entry.ts only because that file has reached its size limit. This is a
 * supporting module of the existing canonical context builder, not a second authority:
 * entry.ts appends its output to the same single systemPrompt it already returns.
 *
 * What it does NOT do:
 * - It does not decide what a relationship is called. The established designation
 *   (recorded on the user's own settings) and the established relationship types are
 *   the authority; the recorded dimensions are stated as they are.
 * - It does not treat character ownership as familiarity, and it does not treat
 *   non-ownership as unfamiliarity. Every relationship value delivered here belongs to
 *   the person actually interacting: the record owner's own values for the owner, or a
 *   record kept for that specific user. Another person's values are never delivered.
 * - It does not infer residency. Property ownership and property creation are not
 *   residential membership. A user lives where the established residence records place
 *   them (LocationReference.resident_character_ids, or a residential unit they occupy) —
 *   the same records the user's own profile reads for "Where You Live".
 */

export type ViewerContext = {
  /** The identity of the person actually interacting, from the session. */
  viewerEmail?: string | null;
  viewerId?: string | null;
  /** True only when this person is the one the character record belongs to. */
  isRecordOwner?: boolean;
  /** The established designation for THIS viewer, when one is recorded. */
  designation?: string | null;
  /** The relationship dimensions recorded for THIS viewer. Never another person's. */
  values?: Array<[string, number]>;
  /** The established relationship type recorded for THIS viewer, when one exists. */
  relationshipType?: string | null;
  /** The character's actual household, read from the existing residence records. */
  residence?: {
    locationName?: string | null;
    unitName?: string | null;
    housemates?: string[];
    /** true = this viewer is a recorded resident here; false = not; null = unknown. */
    viewerLivesHere?: boolean | null;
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

/** The seven established dimensions, each only when a value actually exists. */
const DIMENSIONS: Array<[string, string]> = [
  ['Respect', 'user_respect_level'],
  ['Trust', 'trust_level'],
  ['Friendship', 'friendship_level'],
  ['Romantic', 'romantic_level'],
  ['Social Pull', 'attraction_level'],
  ['Chosen Family', 'chosen_family_level'],
  ['Jealousy', 'relational_jealousy'],
];

function collectValues(source: any): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const [label, field] of DIMENSIONS) {
    const v = source?.[field];
    if (typeof v === 'number' && !Number.isNaN(v)) out.push([label, Math.round(v)]);
  }
  // Envy is a second recorded jealousy dimension on the same record.
  const envy = source?.envy_jealousy;
  if (typeof envy === 'number' && !Number.isNaN(envy)) out.push(['Envy', Math.round(envy)]);
  return out;
}

/** A record of this character's relationship with one specific user, when one is kept. */
function viewerRelationshipEntry(character: any, viewer: ViewerContext): any | null {
  const id = String(viewer?.viewerId || '');
  const email = String(viewer?.viewerEmail || '').toLowerCase();
  const entries = Array.isArray(character?.fictional_relationships) ? character.fictional_relationships : [];
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    const entryUser = String(e.related_user_id || e.owner_user_id || '');
    const entryEmail = String(e.email || '').toLowerCase();
    if (id && entryUser && entryUser === id) return e;
    if (email && entryEmail && entryEmail === email) return e;
  }
  return null;
}

export function relationshipAndResidencyBlock(character: any, viewer: ViewerContext = {}): string {
  const lines: string[] = [];
  const designation = viewer?.designation ? String(viewer.designation).trim() : '';
  const relationshipType = viewer?.relationshipType ? String(viewer.relationshipType).trim() : '';
  const values = Array.isArray(viewer?.values) ? viewer.values : [];

  if (designation) {
    lines.push(
      `The established relationship between you and this person is: ${designation}. That designation is the authority on what they are to you — speak and behave as that, not as something else.`,
    );
  } else if (relationshipType) {
    lines.push(
      `The established relationship between you and this person is recorded as: ${relationshipType}. That is the authority on what they are to you.`,
    );
  }

  if (values.length > 0) {
    lines.push(
      `Where things actually stand between you and this person, as they are recorded right now: ${values
        .map(([label, v]) => `${label} ${v}/100`)
        .join(', ')}. These are the feelings themselves, not a label. They shape how you think about this person, what you say, what you hold back, and what you decide — they do not rename what the relationship is.`,
    );
  }

  if (lines.length === 0) {
    lines.push(
      'No established relationship between you and this person is recorded. Nothing is assumed in either direction: let your own personality, this person as they actually are, and what passes between you decide how you meet them.',
    );
  }

  // Residency — the established household, never a guess.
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
    if (residence.viewerLivesHere === true) {
      residenceLines.push(
        'This person is a recorded resident of that home — you share it with them. They are not a guest there: behave as someone sharing a household, never as though they are visiting.',
      );
    } else if (residence.viewerLivesHere === false) {
      residenceLines.push(
        'This person does not live in your home. They may be here now, and how you receive them follows from what actually exists between you — familiarity, history, warmth, reserve, or none of it yet. Not living here says nothing on its own about how well they know the place or how close you are, and your household life does not pause for a visit.',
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
 * the interacting user's identity (from the session and their own settings), the
 * relationship values that belong to THAT person, and the character's household.
 *
 * Nothing here is inferred. A missing record produces a missing fact, never a default.
 */
export async function resolveViewerContext(base44: any, character: any, viewerEmail: string): Promise<ViewerContext> {
  const email = String(viewerEmail || '').toLowerCase();
  const context: ViewerContext = {
    viewerEmail: email,
    viewerId: null,
    isRecordOwner: false,
    designation: null,
    values: [],
    relationshipType: null,
    residence: null,
  };

  let relatives: Record<string, string> = {};
  try {
    const settings = await base44.asServiceRole.entities.UserSettings.filter({ owner_email: email });
    const row = settings?.[0];
    if (row?.owner_user_id) context.viewerId = row.owner_user_id;
    relatives = row?.user_relatives || {};
  } catch (_) {}

  const ownerEmail = String(character?.owner_email || '').toLowerCase();
  const ownerId = String(character?.owner_user_id || '');
  context.isRecordOwner = Boolean(
    (ownerEmail && email && ownerEmail === email) ||
    (ownerId && context.viewerId && ownerId === context.viewerId),
  );

  if (context.isRecordOwner) {
    // The character record's own relationship values are this person's relationship.
    context.values = collectValues(character);
    if (character?.id && relatives[character.id]) context.designation = String(relatives[character.id]);
  } else {
    // Another person: only a record kept for them may be delivered.
    const entry = viewerRelationshipEntry(character, context);
    if (entry) {
      context.values = collectValues(entry);
      context.relationshipType = entry.relationship_type || entry.relationshipType || null;
      context.designation = entry.relationship_label || entry.label || null;
      if (character?.id && relatives[character.id]) context.designation = String(relatives[character.id]);
    }
  }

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

        // Established residency for THIS viewer, from the same records the user's own
        // profile reads: the location's residents, or a residential unit they occupy.
        let viewerLivesHere: boolean | null = null;
        if (context.viewerId) {
          const asResident = (home.resident_character_ids || []).includes(context.viewerId);
          const asOccupant = (home.residential_units || []).some((u: any) =>
            (u.occupant_character_ids || []).includes(context.viewerId),
          ) || (home.environments || []).some((e: any) =>
            (e.occupant_character_ids || []).includes(context.viewerId),
          );
          viewerLivesHere = asResident || asOccupant;
        }

        context.residence = {
          locationName: home.name || null,
          unitName: unit?.unit_name || unit?.name || null,
          housemates,
          viewerLivesHere,
        };
      }
    }
  } catch (_) {}

  return context;
}