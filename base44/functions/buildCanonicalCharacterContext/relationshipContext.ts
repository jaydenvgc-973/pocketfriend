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
    /** The viewer's own recorded residence inside the same property, when they have one. */
    viewerUnitName?: string | null;
    /**
     * How the viewer's established residency relates to the character's household:
     * same_household = one shared home.
     * same_property_different_household = both are residents of the property, but in
     *   separate residences — neighbours under one roof, not housemates.
     * property_resident_household_unknown = a recorded resident of the property with no
     *   residence recorded beside the character's.
     * not_a_resident = no recorded residency here.
     * null = the viewer's identity or residency could not be resolved — nothing stated.
     */
    household?: HouseholdRelation | null;
  } | null;
};

export type HouseholdRelation =
  | 'same_household'
  | 'same_property_different_household'
  | 'property_resident_household_unknown'
  | 'not_a_resident';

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
    // Absence of a numerical standing is NOT absence of a relationship. What the
    // character already remembers and has already lived with this person stays the
    // authority — this module adds nothing in either direction.
    lines.push(
      'Nothing is recorded here as a numerical standing between you and this person. That does not mean you do not know them: your own memories of them and your own history of communicating with them are the authority on what exists between you. Let what you actually remember, your own personality, and what passes between you now decide how you meet them.',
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
    if (residence.household === 'same_household') {
      residenceLines.push(
        'This person shares that home with you — you live together. They are not a guest there: behave as someone sharing a household, never as though they are visiting.',
      );
    } else if (residence.household === 'same_property_different_household') {
      residenceLines.push(
        `This person also lives in ${residence.locationName}${residence.viewerUnitName ? ` — in ${residence.viewerUnitName}, a separate residence from yours` : ', in a separate residence from yours'}. You are residents of the same property, not housemates: you do not share a home, and neither of you lives in the other's household. Whether they come into your home, and how, follows from what actually exists between you.`,
      );
    } else if (residence.household === 'property_resident_household_unknown') {
      residenceLines.push(
        `This person is a recorded resident of ${residence.locationName}, but the records do not place them in your household. Do not assume you share a home with them — and do not assume they are a stranger either.`,
      );
    } else if (residence.household === 'not_a_resident') {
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

  // ── USER ID: the established identity of the interacting user ────────────────
  // Every account has a user id associated with its email. When the settings record
  // does not carry it, the email leads back to the established profile and the id is
  // read from there — the email locates the id, it does not replace it. A resolved id
  // is never overridden by an email match.
  if (!context.viewerId && email) {
    try {
      const users = await base44.asServiceRole.entities.User.filter({ email }, null, 1).catch(() => []);
      const userId = users?.[0]?.id;
      if (userId) context.viewerId = userId;
    } catch (_) {}
  }

  const ownerEmail = String(character?.owner_email || '').toLowerCase();
  const ownerId = String(character?.owner_user_id || '');
  // created_by is the established legacy ownership fallback used elsewhere in the app.
  // It applies only when a record carries neither authoritative owner field, so a legacy
  // character is still recognized as belonging to its own user.
  const legacyOwner = String(character?.created_by || '').toLowerCase();
  context.isRecordOwner = Boolean(
    (ownerEmail && email && ownerEmail === email) ||
    (ownerId && context.viewerId && ownerId === context.viewerId) ||
    (!ownerEmail && !ownerId && legacyOwner && email && legacyOwner === email),
  );

  // ── DESIGNATION: the established name for this relationship ─────────────────
  // Read from the interacting person's own profile map for this character. It is an
  // authority in its own right: a recorded Family or Partner designation is delivered
  // whether or not any other relationship record exists.
  if (character?.id && relatives[character.id]) {
    context.designation = String(relatives[character.id]);
  }

  // ── NUMERICAL STANDING: only ever this person's own ─────────────────────────
  if (context.isRecordOwner) {
    // The character record's own relationship values are this person's relationship.
    context.values = collectValues(character);
  } else {
    // Another person: only a record kept for them may be delivered.
    const entry = viewerRelationshipEntry(character, context);
    if (entry) {
      context.values = collectValues(entry);
      context.relationshipType = entry.relationship_type || entry.relationshipType || null;
      if (!context.designation) {
        context.designation = entry.relationship_label || entry.label || null;
      }
    }
  }

  try {
    const homeId = character?.current_home_location_id || character?.temporary_housing_location_id;
    if (homeId) {
      const home = await base44.asServiceRole.entities.LocationReference.get(homeId).catch(() => null);
      if (home) {
        // The property's own residence structure: its residential units and residential
        // environments. Two people in different residences of one property are residents
        // of the same property, NOT of the same household.
        // A residential environment is one configured residence; other environment types
        // are not households.
        const spaces: any[] = [
          ...(Array.isArray(home.residential_units) ? home.residential_units : []),
          ...(Array.isArray(home.environments)
            ? home.environments.filter((e: any) => e?.type === 'residential')
            : []),
        ];
        const spaceName = (s: any) => s?.unit_name || s?.name || null;

        const charSpace = spaces.find((s: any) => (s.occupant_character_ids || []).includes(character.id)) || null;
        const viewerSpace = context.viewerId
          ? spaces.find((s: any) => (s.occupant_character_ids || []).includes(context.viewerId)) || null
          : null;
        const viewerIsPropertyResident = context.viewerId
          ? (home.resident_character_ids || []).includes(context.viewerId)
          : false;

        // Housemates are the people in the character's own residence. A property with no
        // separate residences configured is one home, so its residents are the household.
        const occupantIds: string[] = charSpace?.occupant_character_ids
          || (spaces.length === 0 ? (home.resident_character_ids || []) : []);
        const housemates: string[] = [];
        for (const id of occupantIds) {
          if (id === character.id) continue;
          const name = (home.residents || []).find((r: any) => r.character_id === id)?.character_name || null;
          if (name) housemates.push(name);
        }

        // Established residency for THIS viewer, from the same records the user's own
        // profile reads — resolved per residence, never per property alone.
        let household: HouseholdRelation | null = null;
        if (context.viewerId) {
          if (charSpace && viewerSpace) {
            household = charSpace === viewerSpace ? 'same_household' : 'same_property_different_household';
          } else if (charSpace) {
            household = viewerIsPropertyResident
              ? 'property_resident_household_unknown'
              : 'not_a_resident';
          } else if (spaces.length === 0) {
            // No separate residences are configured — the property is a single home.
            household = viewerIsPropertyResident ? 'same_household' : 'not_a_resident';
          } else if (viewerSpace) {
            household = 'same_property_different_household';
          } else {
            household = viewerIsPropertyResident
              ? 'property_resident_household_unknown'
              : 'not_a_resident';
          }
        }

        context.residence = {
          locationName: home.name || null,
          unitName: spaceName(charSpace),
          housemates,
          viewerUnitName: spaceName(viewerSpace),
          household,
        };
      }
    }
  } catch (_) {}

  return context;
}