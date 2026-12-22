import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * resolveCatalogSong — the song's own information, read once and reused.
 *
 * A DiGiSideLife Radio song already carries what it is: its lyrics, what it is about, its
 * mood, voice, instrumentation, tempo and key. That stored information is the authority.
 * This function finds the entry for a link, a title or an entry id and returns it together
 * with a prompt-ready block. Nothing is analysed again, nothing is generated, and no paid
 * service is involved — the same entry always yields the same understanding.
 */

const listOf = (value) =>
  String(value || '')
    .split(/[,;/]+/)
    .map((part) => part.trim())
    .filter(Boolean);

function energyFromTempo(bpm) {
  const value = Number(bpm) || 0;
  if (!value) return 'medium';
  if (value >= 120) return 'high';
  if (value < 90) return 'low';
  return 'medium';
}

function formatDuration(seconds) {
  const total = Number(seconds) || 0;
  if (!total) return null;
  return `${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')}`;
}

/** The prompt block a character's response is grounded in. */
export function buildCatalogSongKnowledge(entry) {
  if (!entry) return '';
  const lines = [];
  lines.push('═══════════════════════════════════════════════════════════');
  lines.push('SONG ON DIGISIDELIFE RADIO — AUTHORITATIVE INFORMATION');
  lines.push('═══════════════════════════════════════════════════════════');
  const byline = [entry.artist_name, entry.subgenre || entry.genre].filter(Boolean).join(' · ');
  lines.push(`"${entry.title}"${byline ? ` — ${byline}` : ''}`);

  const facts = [];
  if (entry.tempo_bpm) facts.push(`${entry.tempo_bpm} BPM`);
  if (entry.musical_key) facts.push(`key of ${entry.musical_key}`);
  const duration = formatDuration(entry.duration_seconds);
  if (duration) facts.push(duration);
  if (facts.length) lines.push(facts.join(' · '));

  if (entry.mood) lines.push(`Mood: ${entry.mood}`);
  if (entry.meaning_themes) lines.push(`What it is about: ${entry.meaning_themes}`);
  if (entry.vocal_style) lines.push(`Vocal style: ${entry.vocal_style}`);
  if (entry.instrumentation) lines.push(`Instrumentation and production: ${entry.instrumentation}`);
  if (entry.lyrics) {
    const trimmed = String(entry.lyrics).trim();
    lines.push(`Lyrics (quote only from these):\n"${trimmed.slice(0, 900)}${trimmed.length > 900 ? '…' : ''}"`);
  }

  lines.push('');
  lines.push('This is what the song actually is. How a person reacts to it comes from their own personality, taste, memories and mood — they may love it, feel indifferent, or dislike it, and two people hearing it may take it differently. They never invent lyrics, musical facts or a meaning that contradicts the above.');
  return lines.join('\n');
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const entryId = String(body.music_entry_id || '').trim();
    const url = String(body.url || '').trim();
    const title = String(body.title || '').trim();

    let entry = null;
    if (entryId) {
      entry = await base44.asServiceRole.entities.MusicCatalogEntry
        .get(entryId)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    }

    if (!entry && (url || title)) {
      const official = await base44.asServiceRole.entities.MusicCatalogEntry
        .filter({ is_official: true }, '-created_date', 300)
        .catch(() => []);
      const normalizedUrl = url.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();
      const normalizedTitle = title.toLowerCase();
      entry = official.find((candidate) => {
        const candidateUrl = String(candidate.url || '').replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();
        if (normalizedUrl && candidateUrl && candidateUrl === normalizedUrl) return true;
        return !!normalizedTitle && String(candidate.title || '').toLowerCase() === normalizedTitle;
      }) || null;
    }

    if (!entry) return Response.json({ found: false });

    // The understanding shape the character-knowledge pathway already consumes, built from
    // the stored information instead of from an analysis of the audio.
    const understanding = {
      mediaId: entry.id,
      provider: entry.provider || 'other',
      destinationType: 'SONG',
      title: entry.title,
      artist: entry.artist_name,
      duration: formatDuration(entry.duration_seconds),
      analysisConfidence: 1,
      overallMood: listOf(entry.mood),
      themes: listOf(entry.meaning_themes),
      energyProfile: energyFromTempo(entry.tempo_bpm),
      lyricalContent: entry.lyrics || null,
      vocalStyle: entry.vocal_style || null,
      instrumentation: entry.instrumentation || null,
      tempoBpm: entry.tempo_bpm || null,
      musicalKey: entry.musical_key || null,
      sourceTypesUsed: { metadata: true, lyrics: !!entry.lyrics, transcript: false, audio: false, comments: false },
      authority: 'catalog_entry',
    };

    return Response.json({
      found: true,
      entry,
      understanding,
      knowledge: buildCatalogSongKnowledge(entry),
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});