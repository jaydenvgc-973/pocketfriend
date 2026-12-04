/**
 * cameraLighting — camera placement and time-of-day lighting for generateImageAsync.
 *
 * Extracted verbatim from entry.ts so the generator file stays within the platform's
 * editable size. Pure functions: no reads, no writes, no side effects.
 */

export function selectCameraPosition(zoneName, seed = '', prompt = '') {
   const promptLower = (prompt || '').toLowerCase();
   const isSelfie = /selfie|self-?portrait|phone selfie|smartphone selfie|cell phone|taken.*phone|phone.*photo/.test(promptLower);
   const isSittingAtTable = /sitting at.*table|at.*table.*eating|seated at.*table|at the table|dining.*table|wooden.*table/.test(promptLower);
   const isSittingOnCouch = /sitting on.*couch|on the couch|lounging on.*sofa|couch/.test(promptLower);
   const isStandingAtCounter = /standing at.*counter|at the counter/.test(promptLower);

   if (isSelfie) {
     if (isSittingAtTable) {
       return 'selfie perspective — character is SEATED at the EXISTING table in this room, holding the phone at arm\'s length toward the camera. Face and upper chest dominate the frame. The existing table, place settings, and food (if present) are partially visible below. Character is NOT standing. Phone is in the character\'s hand extended toward viewer. CAMERA MUST adjust to frame the existing table from this angle.';
     }
     return 'extreme close-up selfie — character holds phone at arm\'s length directly toward camera. Face fills most of the frame. Personal and intimate framing. Character is NOT standing in a wide shot.';
   }

   if (isSittingAtTable) {
     const tablePositions = [
       'tight medium shot, seated eye-level at the EXISTING table, character is the primary subject, table surface and existing objects in frame',
       'close-up, seated eye-level facing the character at the EXISTING table, existing table surface and place settings in frame',
       'seated perspective, close frame with character and the EXISTING table as main focus',
       'medium-tight shot, character seated at the EXISTING table, framed from slightly above eye-level to show table and food'
     ];
     return tablePositions[Math.floor(Math.abs(seed.charCodeAt(0)) % tablePositions.length)];
   }

   if (isSittingOnCouch) {
     return Math.random() > 0.5
       ? 'seated eye-level on the EXISTING couch, character is the primary subject, couch details visible'
       : 'close-up from across the room, focused on character seated on the EXISTING couch';
   }

   if (isStandingAtCounter) {
     return 'close-up at counter-level, character standing at the EXISTING counter are the primary subjects, counter surface and existing fixtures in frame';
   }

   const positions = [
     'from the doorway looking inward',
     'from the left corner of the room',
     'from the right corner of the room',
     'from across the room looking back',
     'from a closer standing position',
     'from a slightly elevated angle',
     'from a lower angle looking slightly up',
     'from a diagonal side view'
   ];
   const idx = Math.abs(seed.split('').reduce((a, b) => a + b.charCodeAt(0), 0)) % positions.length;
   return positions[idx];
 }

/**
 * resolveLightingPeriod — the lighting period authority for one generation.
 *
 * The Eastern clock (serverHour is already America/New_York) decides the period. A vague
 * time word in the prompt ("evening", "late night", "night") is NOT permission to light a
 * night scene with daylight: at 11:56 PM Eastern the room is dark no matter how the scene
 * text was worded. Only a prompt that explicitly names a DIFFERENT, daylight period
 * overrides the clock. Reference images are never a lighting authority.
 */
export function resolveLightingPeriod(prompt = '', serverHour = 0) {
  const promptDeclaresDaylight = /\b(daytime|broad daylight|daylight|midday|morning|afternoon|sunrise|golden hour|sunset|dusk|dawn)\b/i.test(prompt);
  const promptHasExplicitTime = promptDeclaresDaylight || /\b(nighttime|night time|middle of the night|midnight|late night|evening)\b/i.test(prompt);
  const isNightHour = serverHour >= 21 || serverHour < 5;
  return {
    // AT NIGHT THE CLOCK IS THE ONLY AUTHORITY. No wording anywhere — a narrative saying
    // "morning", "daylight" or "sunny" — can light a midnight room with sunlight. During the
    // day a prompt that explicitly names night may still darken the frame.
    promptIsTimeAuthority: promptHasExplicitTime && !isNightHour,
    isNightHour,
    timeLighting: getTimeLighting(serverHour),
  };
}

export function getTimeLighting(hour = new Date().getHours()) {
  if (hour >= 5 && hour < 9) return { period: 'EARLY MORNING', desc: 'soft golden sunrise, warm golden hour light, long soft shadows' };
  if (hour >= 9 && hour < 12) return { period: 'MORNING', desc: 'bright natural daylight, neutral tones, moderate shadows' };
  if (hour >= 12 && hour < 15) return { period: 'MIDDAY', desc: 'bright overhead light, neutral, sharp shadows' };
  if (hour >= 15 && hour < 18) return { period: 'AFTERNOON', desc: 'warm golden light from angled sun, golden-orange tones' };
  if (hour >= 18 && hour < 21) return { period: 'EVENING', desc: 'deep golden-orange sunset glow, dimming warm light' };
  return { period: 'NIGHT', desc: 'dark interior, artificial light only, NO daylight, warm or cool lamp glow' };
}