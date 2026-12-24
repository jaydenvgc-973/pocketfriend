/**
 * televisionSpeech — who is speaking, and in whose voice.
 *
 * A program is presented by several people: a host, co-hosts, guests, performers, correspondents.
 * Reading all of them with one default voice is what made a conversation sound like a single
 * person reading every part. Every speaker is therefore given their own voice, chosen from the
 * device's own installed voices and kept stable for that speaker, so a presenter sounds the same
 * in every episode.
 *
 * An established character's voice is read from their own record (`Character.voice_name`, the
 * same assignment the rest of DigiSideLife already uses), so a person heard elsewhere in the app
 * is heard the same way here.
 *
 * Narration is also split at sentence boundaries before it is spoken: browsers silently stop
 * long utterances part-way through, which cut presenters off mid-sentence. Short utterances are
 * spoken in full, one after another, and the program advances only when the last one has
 * actually finished.
 */

// The delivery profile of each voice the app already assigns to characters. Pitch and pace only:
// the actual voice comes from the device, so nothing is generated or paid for at playback.
const VOICE_PROFILES = {
  alloy: { pitch: 1.0, rate: 1.0 },
  echo: { pitch: 0.8, rate: 0.97 },
  fable: { pitch: 1.12, rate: 1.02 },
  onyx: { pitch: 0.68, rate: 0.94 },
  nova: { pitch: 1.16, rate: 1.03 },
  shimmer: { pitch: 1.24, rate: 1.0 },
  ash: { pitch: 0.88, rate: 0.99 },
  ballad: { pitch: 0.94, rate: 0.96 },
  coral: { pitch: 1.1, rate: 1.04 },
  sage: { pitch: 1.05, rate: 0.98 },
  verse: { pitch: 0.9, rate: 1.02 },
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** A stable number for a name, so one speaker always resolves to the same voice. */
function hashKey(value) {
  const text = String(value || "");
  let hash = 7;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) % 100003;
  return hash;
}

/** The device's own voices, English first, natural-sounding ones preferred. */
function usableVoices(all) {
  const seen = new Set();
  return (all || [])
    .filter((voice) => voice && voice.lang && voice.lang.toLowerCase().startsWith("en"))
    .filter((voice) => {
      const key = voice.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => {
      const score = (voice) => (/natural|neural|enhanced|premium|siri/i.test(voice.name) ? 2 : 0)
        + (voice.localService ? 1 : 0);
      return score(b) - score(a);
    });
}

/** Voices arrive asynchronously on most browsers; this resolves once they are available. */
export function loadVoices() {
  if (typeof window === "undefined" || !window.speechSynthesis) return Promise.resolve([]);
  const synthesis = window.speechSynthesis;

  return new Promise((resolve) => {
    const read = () => {
      const voices = usableVoices(synthesis.getVoices());
      if (voices.length) {
        resolve(voices);
        return true;
      }
      return false;
    };

    if (read()) return;

    const onChange = () => {
      if (read()) synthesis.removeEventListener("voiceschanged", onChange);
    };
    synthesis.addEventListener("voiceschanged", onChange);
    setTimeout(() => {
      synthesis.removeEventListener("voiceschanged", onChange);
      resolve(usableVoices(synthesis.getVoices()));
    }, 1600);
  });
}

/**
 * One voice per speaker, and no two speakers sharing one while voices remain.
 *
 * @param speakers  every distinct speaker name in the program
 * @param voices    the device's usable voices
 * @param profiles  speaker name → the character's own assigned voice_name
 */
export function buildVoiceAssignments(speakers, voices, profiles = {}) {
  const assignments = new Map();
  const pool = voices || [];
  const taken = new Set();

  [...new Set((speakers || []).filter(Boolean))].sort().forEach((speaker) => {
    const profile = VOICE_PROFILES[String(profiles[speaker] || "").toLowerCase()] || null;

    let index = 0;
    if (pool.length) {
      const start = hashKey(speaker) % pool.length;
      index = start;
      for (let step = 0; step < pool.length && taken.has(index); step += 1) {
        index = (start + step + 1) % pool.length;
      }
      taken.add(index);
    }

    // A small, stable drift so two people who fall back to the same voice still differ.
    const drift = ((hashKey(`${speaker}:drift`) % 9) - 4) / 100;

    assignments.set(speaker, {
      voice: pool[index] || null,
      rate: clamp((profile?.rate ?? 1) + drift, 0.86, 1.1),
      pitch: clamp((profile?.pitch ?? 1) + drift, 0.6, 1.5),
    });
  });

  return assignments;
}

/**
 * Split narration into utterance-sized pieces at sentence boundaries, so nothing is silently
 * dropped part-way through and each sentence is delivered as its own breath.
 */
export function splitForSpeech(text, maxChars = 190) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  if (!flat) return [];

  const sentences = flat.match(/[^.!?]+[.!?]*\s*/g) || [flat];
  const chunks = [];
  let buffer = "";

  for (const sentence of sentences) {
    if (buffer && (buffer + sentence).length > maxChars) {
      chunks.push(buffer.trim());
      buffer = sentence;
    } else {
      buffer += sentence;
    }
  }
  if (buffer.trim()) chunks.push(buffer.trim());

  return chunks.filter(Boolean);
}

/** Roughly how long this will take to say, used only for the progress bar. */
export function estimateSpeechMs(text, rate = 1) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2500, Math.round((words / (2.6 * Math.max(0.7, rate))) * 1000));
}