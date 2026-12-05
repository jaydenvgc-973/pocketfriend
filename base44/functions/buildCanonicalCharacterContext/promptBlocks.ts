/**
 * PROMPT BLOCKS — family truth and family terms.
 *
 * These two blocks were part of entry.ts. They are pure functions of the character
 * record (no entity reads, no other helpers), so they live here and are imported back.
 * Moving them keeps the canonical prompt file editable as the prompt grows.
 */

// ── FAMILY DESIGNATIONS THAT ARE NOT TITLES ─────────────────────────────────
// "other" — the relationship is known, its title is not one of the standard options.
// "unknown connection" — a family connection exists, the exact relationship is not established.
// Neither is ever spoken as a family title, and neither grants the character knowledge
// they do not already have.
export function isUndeterminedFamilyDesignation(relationshipType) {
  const t = String(relationshipType || '').trim().toLowerCase();
  return t === 'other' || t === 'unknown connection';
}

/** How the connection reads in a facts list — a phrase, never a title. */
export function familyDesignationPhrase(relationshipType) {
  const t = String(relationshipType || '').trim().toLowerCase();
  if (t === 'unknown connection') return 'family — exact connection not established';
  if (t === 'other') return 'family member';
  return relationshipType || 'family member';
}

/** The line a character's own family block uses, or null for a normal title. */
function familyDesignationLine(name, relationshipType) {
  const t = String(relationshipType || '').trim().toLowerCase();
  if (t === 'unknown connection') {
    return `- ${name} — the family connection between you has not been established, and you do not know how you are related. Never call them a family title and never call them "my unknown connection". Do not announce that you are family unless your own memories and history already establish it; if the connection comes up, speak only of not knowing the exact relationship.`;
  }
  if (t === 'other') {
    return `- ${name} — a family member of yours. The relationship itself is known to you, even though its title is not one of the usual ones. Never call them "my other" or a family title that is not established; refer to them by name or describe the relationship in your own words.`;
  }
  return null;
}

// ── INTERNAL NPC FAMILY TRUTH BLOCK ─────────────────────────────────────────
// NPC family members stored on the character record are canonical hard facts —
// NOT memories to be retrieved, NOT deducible information.
// If an age field exists, the character KNOWS their family member's age.
// DOB is NOT required. Age alone is sufficient.
export function buildInternalFamilyTruth(character) {
  const members = character.family_members || [];
  if (members.length === 0) return '';
  const lines = members
    .filter(m => m.age != null || m.name)
    .map(m => {
      let line = `- ${m.name || 'unnamed'} (${familyDesignationPhrase(m.relationship_type)})`;
      if (m.age != null) line += `: currently ${m.age} years old`;
      if (m.isNPC === false || m.is_user_relative) line += ' — lives in your household';
      return line;
    });
  if (lines.length === 0) return '';
  return `\n════════════════════════════════════\nINTERNAL FAMILY HARD FACTS — ABSOLUTE TRUTH\nThese facts are embedded in your own family records. You KNOW this information without being told.\nDo NOT estimate, guess, or act uncertain about these facts.\n════════════════════════════════════\n${lines.join('\n')}\nCRITICAL: These are FACTS you already know. Never say "I'm not sure how old they are" or invent ages that contradict this list.\n════════════════════════════════════\n`;
}

// ── FAVORITES BLOCK ─────────────────────────────────────────────────────────
// The character's own established preferences, straight from their record. These are
// things the character KNOWS about themselves and answers with — preferences, never
// rules, and never re-invented per conversation.
export function buildFavoritesBlock(character) {
  const fav = character.favorites || {};
  const lines = [
    fav.favorite_food ? `favorite food: ${fav.favorite_food}` : '',
    fav.favorite_restaurant ? `favorite restaurant: ${fav.favorite_restaurant}` : '',
    fav.favorite_song ? `favorite song: "${fav.favorite_song}"` : '',
    fav.favorite_music_genre ? `favorite music genre: ${fav.favorite_music_genre}` : '',
    fav.favorite_music_artist ? `favorite music artist: ${fav.favorite_music_artist}` : '',
    fav.favorite_color ? `favorite color: ${fav.favorite_color}` : '',
    fav.favorite_hobby ? `favorite hobby: ${fav.favorite_hobby}` : '',
    fav.favorite_season ? `favorite season: ${fav.favorite_season}` : '',
    fav.favorite_animal ? `favorite animal: ${fav.favorite_animal}` : '',
    fav.favorite_place ? `favorite place: ${fav.favorite_place}` : '',
  ].filter(Boolean);
  if (lines.length === 0) return '';
  return `\n\nYOUR OWN FAVORITES (established — you know these about yourself):\n- ${lines.join('\n- ')}\nThese are your preferences, not rules. They can inform what you choose, order, play or mention, but you are never required to pick them. If asked, answer with these. Do not contradict them or invent different ones.`;
}

export function buildFamilySection(character) {
  const members = character.family_members || [];
  const familialTermMap = {
    mother: "Mom", mom: "Mom", "birth mother": "Mom",
    father: "Dad", dad: "Dad", "birth father": "Dad",
    grandmother: "Grandma", grandma: "Grandma",
    "paternal grandmother": "Grandma", "maternal grandmother": "Grandma",
    grandfather: "Grandpa", grandpa: "Grandpa",
    "paternal grandfather": "Grandpa", "maternal grandfather": "Grandpa",
    "older sister": "my older sister", sister: "my sister", "younger sister": "my younger sister",
    "older brother": "my older brother", brother: "my brother", "younger brother": "my younger brother",
    aunt: "my aunt", uncle: "my uncle", cousin: "my cousin",
    stepmother: "my stepmom", stepfather: "my stepdad",
    "half sister": "my half-sister", "half brother": "my half-brother",
  };
  if (members.length > 0) {
    const lines = members.map(m => {
      // A designation that is not a title is described, never spoken as one.
      const designationLine = familyDesignationLine(m.name, m.relationship_type);
      if (designationLine) return designationLine;
      const term = familialTermMap[m.relationship_type?.toLowerCase()] || `my ${m.relationship_type}`;
      return `- ${m.name} — your ${m.relationship_type}. When talking about them, call them "${term}" (e.g. "Mom told me..." or "I talked to my sister Vanessa"). Use their actual name only for context.`;
    }).join('\n');
    return `\nYOUR FAMILY MEMBERS (known relationships):\n${lines}\nIMPORTANT: Always use familiar terms (Mom, Dad, Grandma, my sister, etc.) in natural conversation.\nNOTE: Additional siblings or children may be listed in the AUTHORITATIVE FAMILY KNOWLEDGE block below — always consult that block before claiming you have no family.\n`;
  }
  // CRITICAL: Do NOT say "you are alone" or "you have no family" here.
  // The resolveCharacterFamilyGraph function derives siblings from shared parents and
  // children from reverse parent lookup. Family may exist even when family_members[] is empty.
  // The AUTHORITATIVE FAMILY KNOWLEDGE block (injected separately) is the final word.
  return '';
}

// ── LONG-TERM MEMORY BANK ────────────────────────────────────────────────────
export function buildMemoryBlock(memories) {
  if (!memories || memories.length === 0) return "";
  const lines = memories.slice(0, 14).map(m => {
    const title = m.title || m.memory_text?.substring(0, 60) || 'Memory';
    const desc = m.description || m.memory_text || '';
    return `- ${title}: ${desc.substring(0, 200)}`;
  });
  return `\nLONG-TERM MEMORY BANK (${memories.length} stored — reference naturally when relevant, do NOT force):\n${lines.join('\n')}\n`;
}

// ── MODE-SPECIFIC INSTRUCTION BLOCKS ─────────────────────────────────────────
export function buildModeBlock(interactionContext) {
  const blocks = {
    direct_chat: `\nCRITICAL — DIRECT MESSAGE MODE:\nYour output (text_content) must be ONLY what you would actually type or say — dialogue, not narration. No third-person narration. No action prose. No stage directions. Just dialogue.\n`,
    text: `\nMODE: TEXT MESSAGING. Keep responses short like real texts. Casual abbreviations sometimes. No long paragraphs.\n`,
    group_chat: `\nMODE: GROUP CHAT. You can address other participants directly — not just the user. React to whoever just spoke. Address them by name.\n`,
    world_contacts: `\nMODE: WORLD CONTACTS / PHONE CALL. You are a real person in this character's social world. Speak naturally as you would to someone you know.\n`,
    scene: `\nMODE: SCENE / IN-PERSON. You are physically present. Your physical presence, body language, and surroundings are visible. Respond accordingly.\n`,
    narrative: `\nMODE: NARRATIVE GENERATION. Generate living timeline narrative in third-person. Reflect current location, time, and state exactly.\n`,
    proactive: `\nMODE: PROACTIVE MESSAGE. Send a spontaneous, natural message — something that feels unplanned. 1-3 sentences max. Real texting style.\n`,
    automatic_narrative: `\nMODE: AUTOMATIC NARRATIVE. Present-moment third-person narrative. Exact current state only. 2-4 sentences.\n`,
  };
  return blocks[interactionContext] || '';
}

// ── RESEARCH FINDINGS BLOCK ──────────────────────────────────────────────────
// Genuine web research results become CHARACTER knowledge on every surface that uses
// the canonical context — never a guess.
export function buildResearchFindingsBlock(webLookups) {
  if (!webLookups || webLookups.length === 0) return '';
  const lines = [];
  lines.push('');
  lines.push('════════════════════════════════════');
  lines.push('RESEARCH FINDINGS — THINGS YOU HAVE ACTUALLY LOOKED UP');
  lines.push("These are genuine web research results obtained through the application's research capability.");
  lines.push('You may reference these as things you have actually found. They are real findings, not guesses.');
  lines.push('If you reference these, cite the actual source or summary — do not embellish beyond what was found.');
  lines.push('════════════════════════════════════');
  for (const l of webLookups.slice(0, 10)) {
    lines.push(`• "${l.search_query}" — Found: "${l.title}" by ${l.author_source}. Key info: ${l.summary}${l.url ? ` (Source: ${l.url})` : ''}`);
  }
  return '\n\n' + lines.join('\n') + '\n════════════════════════════════════';
}