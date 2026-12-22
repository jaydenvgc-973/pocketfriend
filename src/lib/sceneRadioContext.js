/**
 * sceneRadioContext — what the scene is listening to, in the scene's own words.
 *
 * Built from the song actually playing, using the catalog entry's stored information. It is
 * rebuilt for every scene beat, so a changed song, a paused song or a stopped radio is
 * reflected immediately. A reaction is never required.
 */
export function buildSceneRadioBlock(state) {
  const { active, playing, current } = state || {};
  if (!active || !current) return "";

  if (!playing) {
    return `\n=== SHARED LISTENING — DIGISIDELIFE RADIO ===\nThe radio is paused on "${current.title}" by ${current.artist_name}. Nobody is hearing it right now: they may mention it, but never as though it were playing.\n`;
  }

  const facts = [];
  if (current.genre || current.subgenre) facts.push([current.genre, current.subgenre].filter(Boolean).join(" / "));
  if (current.mood) facts.push(`mood: ${current.mood}`);
  if (current.meaning_themes) facts.push(`about: ${current.meaning_themes}`);
  if (current.vocal_style) facts.push(`vocals: ${current.vocal_style}`);
  if (current.instrumentation) facts.push(`production: ${current.instrumentation}`);
  if (current.tempo_bpm) facts.push(`${current.tempo_bpm} BPM`);
  if (current.musical_key) facts.push(`key of ${current.musical_key}`);

  const lyrics = current.lyrics
    ? `\nLyrics (quote only from these):\n"${String(current.lyrics).trim().slice(0, 600)}"`
    : "";

  return `\n=== SHARED LISTENING — DIGISIDELIFE RADIO ===\nThe radio is playing "${current.title}" by ${current.artist_name}, and the people present are listening to it together.${facts.length ? `\n${facts.join(" · ")}` : ""}${lyrics}\nThey may react to it, talk about the words, sing along, move to it, or simply carry on with what they were already doing. A reaction is never required, and the scene does not restart because the music changed. Whatever they say about the song must match it — they never invent lyrics or musical facts that contradict this.\n`;
}