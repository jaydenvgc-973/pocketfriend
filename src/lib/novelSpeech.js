/**
 * novelSpeech — turns a chapter's prose into spoken segments.
 *
 * The chapter is only READ. Nothing is regenerated, rewritten, saved or reordered: the
 * same words that are on the page are the words that are spoken.
 *
 * ONE VOICE FOR THE WHOLE NOVEL. A novel belongs to one Character Profile, and that
 * character's configured voice reads all of it — narration and dialogue alike. A novelist
 * writes about many people; a character named in the prose is someone the author is writing
 * about, not a second speaker in the recording. So there is no name detection, no
 * dialogue-based switching and no separate narrator voice: the owning character's voice is
 * the voice, for every word of the novel.
 */

// Used only when the novel's owning character has no voice configured.
export const NARRATION_VOICE = 'onyx';

// One request stays well inside the speech function's own input limit.
const MAX_SEGMENT_CHARS = 1200;

export function buildNovelSpeechSegments(text, voice) {
  const spokenVoice = String(voice || '').trim() || NARRATION_VOICE;
  const segments = [];
  const push = (raw) => {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const last = segments[segments.length - 1];
    if (last && last.text.length + clean.length + 1 <= MAX_SEGMENT_CHARS) {
      last.text = `${last.text} ${clean}`;
      return;
    }
    segments.push({ text: clean.slice(0, MAX_SEGMENT_CHARS), voice: spokenVoice });
  };

  const paragraphs = String(text || '').split(/\n\s*\n/);
  for (const paragraph of paragraphs) {
    for (const sentence of paragraph.split(/(?<=[.!?…]["”']?)\s+/)) push(sentence);
  }

  return segments;
}