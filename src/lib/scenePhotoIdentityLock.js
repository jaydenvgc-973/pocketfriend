/**
 * Scene Photo Identity Lock — Strict Reference Enforcement
 * 
 * Ensures avatar images are treated as HARD identity references.
 * Each person in the photo must be instantly recognizable as their exact avatar.
 */

import { resolveCurrentOutfit, buildOutfitPromptText } from './outfitRotationEngine.js';
import { buildAppearanceLockBlock } from './appearanceLockValidator.js';
import { resolveHousingLocationForCharacter } from './resolveHousingLocationForCharacter.js';

/**
 * Build outfit enforcement text for a list of characters and optionally the user.
 * Uses appearance_lock for identity, closet/current_outfit for clothing ONLY.
 */
function buildPhotoOutfitBlock(selectedChars, user = null, locationCategory = null, resolvedOutfitLines = null) {
  let appearanceBlocks = '';
  
  // Build appearance locks for each character — each one NAMED.
  // An appearance described without a name, stacked beside other people's, is free to be
  // applied to whoever the picture likes: that is how one person's hair, skin and build
  // ended up on another. Every block now says whose it is, so each face stays its own.
  for (const c of selectedChars) {
    const block = buildAppearanceLockBlock(c);
    if (block) appearanceBlocks += `\n⛔ The appearance below belongs to "${c.name}" ONLY — never to any other person in this photo.\n${block}`;
  }

  // If pre-resolved outfit lines are provided (from the backend authority), use them
  // and skip the frontend resolver. This is the authoritative path.
  if (resolvedOutfitLines && resolvedOutfitLines.length > 0) {
    const outfitBlock = `\n\nOUTFIT LOCK — MANDATORY (PER-PERSON, NO CROSS-CONTAMINATION):\nEach person MUST appear in exactly the outfit listed under their name ONLY. Do NOT invent or substitute clothing. The user wears the user's outfit; each character wears their own outfit. Do NOT swap, blend, or transfer clothing between identities.\n${resolvedOutfitLines.join('\n')}`;
    return appearanceBlocks + outfitBlock;
  }
  
  let outfitLines = [];
  
  // Build outfit descriptions for each character
  for (const c of selectedChars) {
    const outfit = resolveCurrentOutfit(c, '', locationCategory);
    const text = buildOutfitPromptText(outfit);
    if (text && outfit) {
      outfitLines.push(`${c.name}: ${text}`);
    }
  }
  
  // Build outfit descriptions for user
  if (user) {
    const userOutfit = user.current_outfit || user.selected_outfit || null;
    if (userOutfit) {
      const text = buildOutfitPromptText(userOutfit);
      const name = user.fictional_world_name || user.full_name || 'User';
      if (text) outfitLines.push(`${name}: ${text}`);
    }
  }
  
  if (outfitLines.length === 0) return appearanceBlocks;
  
  const outfitBlock = `\n\nOUTFIT LOCK — MANDATORY:\nEach person MUST appear in exactly the outfit listed. Do NOT invent or substitute clothing.\n${outfitLines.join('\n')}`;
  return appearanceBlocks + outfitBlock;
}

export function buildPhotoIdentityLockPrompt(selectedChars, displayName, user = null) {
  // The unique ID — never the name — decides whose face, appearance and clothing these are.
  const charList = selectedChars.map((c, idx) => {
    const ageInfo = c.age ? ` (age ${c.age})` : '';
    return `${idx + 1}. ${c.name}${ageInfo} — Character ID: ${c.id}`;
  }).join('\n');
  const userIdLine = displayName ? `${displayName} (the photographer/user) — User ID: ${user?.id || 'UNRESOLVED'}` : '';

  return `════════════════════════════════════════════════════════════════
IDENTITY LOCK — REFERENCE IMAGE ENFORCEMENT (100% STRICT)
════════════════════════════════════════════════════════════════

People who MUST appear in this photo (use reference images exactly):

${charList}
${userIdLine}

CRITICAL RULES FOR EACH PERSON:
Each person above is bound to the unique ID printed with their name. Every avatar, appearance detail, outfit and accessory belongs to that ID alone — identical or similar names and similar faces never make two people interchangeable.

For each provided avatar reference image:
- Reproduce THE SAME PERSON — do not create a new identity
- Preserve face structure, facial features, and bone structure exactly
- Match skin tone precisely
- Match hair texture, length, style, and color exactly
- Match body type, build, and proportions exactly
- ${selectedChars.some(c => c.age) ? 'Preserve exact ages — do NOT age characters up or down' : 'Preserve visible age and development level'}
- Do NOT substitute any face with a different person
- Do NOT blend, merge, or average faces
- Do NOT approximate or reinterpret identity
- Do NOT use generic or random people

VALIDATION:
✓ Success: Each person is instantly recognizable as their avatar
✗ Failure: Any person does not match their reference or appears as a stranger

════════════════════════════════════════════════════════════════`;
}

export function buildPhotoGenerationPrompt(basePrompt, selectedChars, location, displayName, user = null, locationMap = {}, resolvedOutfitLines = null) {
  // CRITICAL: Resolve housing context for each character FIRST
  // If home_resolution_failed, do NOT trust location for outfit/environment
  const housingDecisions = selectedChars.map(char => ({
    character_id: char.id,
    housing: resolveHousingLocationForCharacter(char, locationMap),
  }));
  
  // Only use location category if NO character has home_resolution_failed
  const locationCategoryToUse = housingDecisions.some(d => d.housing.home_resolution_failed)
    ? null
    : (location?.category || null);

  const identityLock = buildPhotoIdentityLockPrompt(selectedChars, displayName, user);
  const outfitBlock = buildPhotoOutfitBlock(selectedChars, user, locationCategoryToUse, resolvedOutfitLines);
  
  const charSummary = selectedChars.length > 0
    ? selectedChars.map(c => `${c.name}${c.age ? ` (${c.age})` : ''}`).join(', ')
    : '';

  const allNames = [displayName, charSummary].filter(Boolean).join(', ');

  const fullPrompt = `${basePrompt}

Location: ${location.name}
People in the photo: ${allNames}

${identityLock}${outfitBlock}

Additional context: Photorealistic, candid, authentic moment. Include ALL listed people in the photo.`;

  return fullPrompt;
}

export function extractPhotoAvatarUrls(selectedChars, userAvatar) {
  // Build reference stack: user first, then characters in order
  const avatarStack = [];
  
  if (userAvatar) {
    avatarStack.push(userAvatar);
  }
  
  selectedChars.forEach(c => {
    if (c.avatar_url) {
      avatarStack.push(c.avatar_url);
    }
  });
  
  return avatarStack;
}

export function validatePhotoGenerationInput(selectedChars, generatedImage) {
  // Check that all selected characters have avatars
  const missingAvatars = selectedChars.filter(c => !c.avatar_url);
  if (missingAvatars.length > 0) {
    console.warn(
      '[Photo] Characters without avatars:',
      missingAvatars.map(c => c.name).join(', ')
    );
  }

  // If generation happened, validate that we have a result
  if (generatedImage === null) {
    console.error('[Photo] Generation failed — no image returned');
    return {
      valid: false,
      error: 'Image generation failed. Please try again.',
    };
  }

  return { valid: true };
}

export function logPhotoGenerationState(participants, selectedChars, userAvatar) {
  console.log(
    '[Photo generation state]:',
    `participants selected: ${participants.length} |`,
    `characters resolved: ${selectedChars.length} |`,
    `user avatar present: ${!!userAvatar} |`,
    `people: ${selectedChars.map(c => `${c.name}(age:${c.age || '?'},avatar:${!!c.avatar_url})`).join(', ')}`
  );
}