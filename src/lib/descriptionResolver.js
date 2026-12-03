/**
 * descriptionResolver.js
 *
 * Centralized description resolution engine.
 * All systems (Chat, Media Gallery, World Phone, character context) must use this resolver
 * to determine which description to show/send to characters.
 *
 * This ensures consistency and prioritizes user edits over automatic analysis.
 */

/**
 * Resolve the best available description for an image message.
 * Priority order (user edits win; transport metadata loses).
 *
 * @param {object} message - Message record with image
 * @returns {string|null} - Best available description or null
 */
export function resolveBestImageDescription(message) {
  if (!message) return null;

  // Priority 1: User-edited description (locked, immutable by auto-analysis)
  if (message.user_edited_description && message.user_edited_description.trim().length > 5) {
    return message.user_edited_description.trim();
  }

  // Priority 2: Validated visual analysis description
  if (message.visual_analysis_description && message.visual_analysis_description.trim().length > 5) {
    // Reject transport metadata
    if (!isTransportMetadata(message.visual_analysis_description)) {
      return message.visual_analysis_description.trim();
    }
  }

  // Priority 3: Inferred description (from post-send visual analysis or manual generation)
  if (message.inferred_image_description && message.inferred_image_description.trim().length > 5) {
    if (!isTransportMetadata(message.inferred_image_description)) {
      return message.inferred_image_description.trim();
    }
  }

  // Priority 4: Standard image_description field
  if (message.image_description && message.image_description.trim().length > 5) {
    if (!isTransportMetadata(message.image_description)) {
      return message.image_description.trim();
    }
  }

  // Priority 5: the generation prompt's natural scene description — and ONLY after every
  // technical identity-lock block has been removed. User IDs, Character IDs, reference
  // image numbering, subject bundles and generation directives are internal implementation
  // details. They keep the image accurate, but they are never something a character
  // perceives, describes or remembers about a photograph.
  // The natural scene text is preferred over the raw prompt, because the raw prompt is
  // where the technical instructions live.
  const gc = message.generation_context || {};
  // The stored scene text is authored description, not a prompt: once its technical content
  // is removed it can be read as what the photograph shows.
  const sceneText = sanitizeGenerationPromptForPerception(gc.scene_prompt);
  if (sceneText && !isTransportMetadata(sceneText)) return sceneText;
  // The raw generation prompt is never used as perception: it is instruction text, not a
  // description of the photograph. Only stored descriptive fields can stand in for analysis.
  const resolvedDescription = sanitizeGenerationPromptForPerception(gc.resolved_description);
  if (resolvedDescription && !isTransportMetadata(resolvedDescription)) return resolvedDescription;

  // No valid description found
  return null;
}

/**
 * Check if a string is transport metadata (routing label, not actual image analysis).
 * @param {string} text
 * @returns {boolean}
 */
function isTransportMetadata(text) {
  if (!text || text.trim().length < 2) return false;
  const lower = text.trim().toLowerCase();
  const transportPatterns = [
    /image sent to/i,
    /photo shared/i,
    /sent to [A-Z]/,
    /shared with [A-Z]/i,
    /image attachment/i,
    /photo attachment/i,
    /uploaded image/i,
  ];
  for (const pat of transportPatterns) {
    if (pat.test(text)) return true;
  }
  return lower.includes('sent to') || lower.includes('shared with') || lower.includes('image attachment');
}

/**
 * Check if an original prompt is valid as a description (not raw generation syntax).
 * Rejects prompts containing generation metadata, camera syntax, seeds, etc.
 * @param {string} prompt
 * @returns {boolean}
 */
function isValidPromptAsDescription(prompt) {
  if (!prompt || prompt.length < 10) return false;
  const lower = prompt.toLowerCase();
  // Reject generation syntax
  const rejectedKeywords = [
    'camera',
    'seed',
    'lora',
    'negative prompt',
    'steps:',
    'cfg',
    'render',
    'quality:',
    'style:',
    'model:',
  ];
  for (const keyword of rejectedKeywords) {
    if (lower.includes(keyword)) return false;
  }
  // Accept if it reads like natural description text (has subjects, objects, verbs)
  return prompt.split(' ').length > 5 && /[a-z]+ (is|are|wearing|sitting|standing|holding)/.test(lower);
}

/**
 * A generation prompt is not a description. It carries identity locks, unique identifiers,
 * reference-image numbering, subject bundles and generation directives alongside the scene
 * text. This removes all of that and returns only the natural description of what the
 * photograph shows — the part a character may legitimately perceive.
 *
 * @param {string|null} prompt - A stored generation prompt or scene description
 * @returns {string|null} - Natural description, or null when nothing natural remains
 */
export function sanitizeGenerationPromptForPerception(prompt) {
  if (typeof prompt !== 'string' || prompt.trim().length < 10) return null;
  // A string carrying prompt structure IS a generation prompt. Its natural-looking
  // fragments are still instruction text, so it yields nothing for perception.
  if (/[⛔✅⚠️]|═{3,}|\bSubject \d+ ID\b|\bIdentity Binding\b|\bAPPEARANCE LOCK\b|\bOUTFIT ENFORCEMENT\b/i.test(prompt)) {
    return null;
  }
  const kept = prompt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (line.length < 3) return false;
      if (TECHNICAL_PROMPT_PATTERNS.some((pattern) => pattern.test(line))) return false;
      // An all-caps heading is a prompt section label, not a description of the scene.
      const letters = line.replace(/[^A-Za-z]/g, '');
      if (letters.length > 3 && letters === letters.toUpperCase()) return false;
      return true;
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (kept.length < 30) return null;
  // A safety net: if any technical marker survived, the prompt is not usable as perception.
  if (TECHNICAL_PROMPT_PATTERNS.some((pattern) => pattern.test(kept))) return null;
  return kept;
}

/**
 * Every marker that belongs to image generation and never to a character's perception:
 * identifiers, reference numbering, bundles, appearance locks and directive language.
 */
const TECHNICAL_PROMPT_PATTERNS = [
  /\buser id\b/i,
  /\bcharacter id\b/i,
  /\bsubject \d+\b/i,
  /\bsubjects?\b/i,
  /\bidentity binding\b/i,
  /\bfictional\b/i,
  /\breal people\b/i,
  /\bcelebrit/i,
  /\bpublic figure/i,
  /\bcontent polic/i,
  /\blikeness\b/i,
  /\bstorytelling app\b/i,
  /\bcreative work\b/i,
  /\binvented\b/i,
  /\bapplies to\b/i,
  /\bbackground figures?\b/i,
  /\brender(?:ed|ing|s)?\b/i,
  /\bfundamental rule\b/i,
  /\bextract\b/i,
  /\bbone structure\b/i,
  /\breference (?:image|images|photograph|photographs|photo|photos)\b/i,
  /\bimages? \d+(?:[–-]\d+)?\b/i,
  /\bsealed\b/i,
  /\bbundle\b/i,
  /\bappearance lock\b/i,
  /\boutfit enforcement\b/i,
  /\bclothing authority\b/i,
  /\bfictional character notice\b/i,
  /\bidentity default prohibition\b/i,
  /\bcanonical >/i,
  /\bgeneration\b/i,
  /\bprompt\b/i,
  /\bidentity\b/i,
  /\bsubject\b/i,
  /\benforcement\b/i,
  /\bdirective\b/i,
  /\bdo not\b/i,
  /\bmust\b/i,
  /\bnever\b/i,
  /\breject\b/i,
  /\bmandatory\b/i,
  /[⛔✅⚠️]/u,
  /═{3,}/,
];

/**
 * Get the source/reason for the resolved description (for audit/diagnostics).
 * @param {object} message - Message record
 * @returns {string} - Description source label
 */
export function getDescriptionSource(message) {
  if (!message) return 'none';
  if (message.user_edited_description && message.user_edited_description.trim().length > 5) {
    return 'user_edited';
  }
  if (message.visual_analysis_description && message.visual_analysis_description.trim().length > 5 && !isTransportMetadata(message.visual_analysis_description)) {
    return 'visual_analysis';
  }
  if (message.inferred_image_description && message.inferred_image_description.trim().length > 5 && !isTransportMetadata(message.inferred_image_description)) {
    return 'inferred_analysis';
  }
  if (message.image_description && message.image_description.trim().length > 5 && !isTransportMetadata(message.image_description)) {
    return 'image_description';
  }
  if (message.generation_context?.original_raw_prompt && isValidPromptAsDescription(message.generation_context.original_raw_prompt)) {
    return 'original_prompt';
  }
  return 'none';
}