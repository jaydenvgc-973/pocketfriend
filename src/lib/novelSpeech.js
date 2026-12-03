/**
 * novelSpeech — turns a chapter's prose into spoken segments.
 *
 * The chapter is only READ. Nothing is regenerated, rewritten, saved or reordered: the
 * same words that are on the page are the words that are spoken.
 *
 * A sentence that contains quoted dialogue and names one of the novel's established
 * characters is spoken in that character's own configured voice. Everything else —
 * description, action, interiority, unattributed speech — is narration, read in the
 * established narration voice.
 */

// The narration voice. Chat uses each character's own configured voice; a novel's prose
// between the dialogue has no character speaking it, so it keeps one steady narrator.
export const NARRATION_VOICE = 'onyx';

// One request stays well inside the speech function's own input limit.
const MAX_SEGMENT_CHARS = 1200;

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildNovelSpeechSegments(text, people = []) {
  const voices = (people || [])
    .filter((p) => p && p.name && p.voice)
    .map((p) => ({ name: String(p.name).trim(), voice: String(p.voice).trim() }))
    // Longest name first, so "Mary Ann" is never matched as "Mary".
    .sort((a, b) => b.name.length - a.name.length);

  const segments = [];
  const push = (raw, voice) => {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const last = segments[segments.length - 1];
    if (last && last.voice === voice && last.text.length + clean.length + 1 <= MAX_SEGMENT_CHARS) {
      last.text = `${last.text} ${clean}`;
      return;
    }
    segments.push({ text: clean.slice(0, MAX_SEGMENT_CHARS), voice });
  };

  const paragraphs = String(text || '').split(/\n\s*\n/);
  for (const paragraph of paragraphs) {
    const sentences = paragraph.split(/(?<=[.!?…]["”']?)\s+/);
    for (const sentence of sentences) {
      if (!sentence.trim()) continue;
      const hasQuote = /["“]/.test(sentence);
      const speaker = hasQuote
        ? voices.find((p) => new RegExp(`\\b${escapeRegExp(p.name)}\\b`, 'i').test(sentence))
        : null;
      push(sentence, speaker ? speaker.voice : NARRATION_VOICE);
    }
  }

  return segments;
}