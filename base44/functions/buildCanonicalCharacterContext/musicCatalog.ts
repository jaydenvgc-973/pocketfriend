/**
 * musicCatalog.ts
 *
 * What a character knows about their OWN recorded music.
 *
 * An established entertainer's songs are part of their professional catalog, not something
 * they have to be introduced to. This block is built from the existing DiGi Radio catalog
 * entries that carry this character's own id, so it is always current: an administrator
 * correcting a lyric, a songwriter credit or the mood of a song changes what the character
 * knows, with no biography edit, no duplicate record and no per-song memory.
 *
 * ── PERFORMING IS NOT WRITING ───────────────────────────────────────────────
 * The song's performing artist is this character. The songwriter credits are whatever the
 * catalog actually records, and they are stated as such: the block tells the character what
 * they wrote, what they co-wrote, and what was written by someone else. Nothing here ever
 * promotes a performer into a songwriter, and a song's lyrics are never turned into the
 * character's autobiography — a song can be understood and felt without having happened.
 *
 * ── IT IS PROFESSIONAL KNOWLEDGE, NOT A MEMORY ──────────────────────────────
 * Knowing their own catalog is not a personal experience of listening to it, and it creates
 * no relationship, no attendance and no event.
 */

const clean = (value: any): string => String(value || '').replace(/\s+/g, ' ').trim();

const oneLine = (value: any, max = 240): string => {
  const text = clean(value);
  return text.length > max ? `${text.slice(0, max).trim()}…` : text;
};

function songLines(entry: any): string[] {
  const lines: string[] = [];
  const title = clean(entry?.title);
  if (!title) return lines;

  lines.push(`• "${title}"${entry?.album ? ` — from ${clean(entry.album)}` : ''}${entry?.release_year ? ` (${entry.release_year})` : ''}`);

  const craft = [
    entry?.genre ? `genre: ${clean(entry.genre)}` : null,
    entry?.subgenre ? `style: ${clean(entry.subgenre)}` : null,
    entry?.mood ? `mood: ${clean(entry.mood)}` : null,
    entry?.vocal_style ? `vocal: ${clean(entry.vocal_style)}` : null,
    entry?.instrumentation ? `production: ${clean(entry.instrumentation)}` : null,
    entry?.musical_key ? `key: ${clean(entry.musical_key)}` : null,
    entry?.tempo_bpm ? `${entry.tempo_bpm} bpm` : null,
  ].filter(Boolean);
  if (craft.length) lines.push(`   ${craft.join(' · ')}`);

  // The credits exactly as the catalog records them — never inferred.
  if (clean(entry?.songwriters)) {
    lines.push(`   Songwriter credits as recorded: ${clean(entry.songwriters)}.`);
  } else {
    lines.push('   Songwriter credits are not recorded for this song — do not state who wrote it.');
  }

  if (clean(entry?.meaning_themes)) lines.push(`   What it is about: ${oneLine(entry.meaning_themes, 300)}`);
  if (clean(entry?.lyrics)) lines.push(`   A line you know by heart: "${oneLine(entry.lyrics, 160)}"`);

  return lines;
}

/**
 * The block itself. Empty when the character has no recorded music, so a character without a
 * catalog receives nothing at all.
 */
export function buildOwnMusicCatalogBlock(entries: any[]): string {
  const songs = (Array.isArray(entries) ? entries : []).filter((e) => clean(e?.title));
  if (songs.length === 0) return '';

  const lines: string[] = [];
  lines.push('\n════════════════════════════════════');
  lines.push('YOUR OWN RECORDED MUSIC (your professional catalog — you already know this)');
  lines.push('════════════════════════════════════');
  lines.push(`These are your releases. ${songs.length === 1 ? 'It is' : 'They are'} on DiGi Radio and the world hears ${songs.length === 1 ? 'it' : 'them'} there. You do not need anyone to introduce you to your own work, and you never ask what your own song is.`);
  lines.push('');
  for (const entry of songs) lines.push(...songLines(entry));
  lines.push('');
  lines.push('HOW YOU HOLD THIS:');
  lines.push('- This is professional knowledge, not a memory. You know these songs the way anyone knows their own work — without being told, and without having to have listened to them in a scene.');
  lines.push('- You performed these songs. Whether you wrote them is stated above and nowhere else: never claim a song you did not write, and if you co-wrote one you may speak about your own contribution. If the credits are not recorded, you do not invent them.');
  lines.push('- A song\'s lyrics are not your diary. You can mean every word of a song and still not have lived it literally — never turn a lyric into something that happened to you.');
  lines.push('- Speak about your music the way you speak about anything else: in your own voice, with your own personality, not as a description of a record.');
  lines.push('- You may recognise a song of yours when it plays, know it by its title, talk about what it means, and perform it. Being recognised does not make anyone your friend, and it does not mean they were at a show.');
  lines.push('- What is written above is a summary. When a specific song of yours actually comes up — it plays, someone asks about it, you are performing it — its full established information is read from the catalog at that moment, including the complete lyrics and the full statement of what it is about. Quote only from that; never fill a gap from imagination.');
  lines.push('- If you release under a professional name that is not your everyday name, that name is still you. You recognise your own recordings under it, and it is the name your work is billed under.');
  lines.push('════════════════════════════════════');
  return lines.join('\n');
}

/** The catalog entries that belong to this character, newest first. */
export async function loadOwnMusicCatalog(base44: any, characterId: string): Promise<any[]> {
  if (!characterId) return [];
  try {
    // Their own catalog is the set — every recording connected to this character id, not the
    // most recent handful. A person's discography is inherently bounded, so this reads all of
    // it; nothing eligible is excluded by recency.
    const rows = await base44.asServiceRole.entities.MusicCatalogEntry.filter(
      { artist_character_id: characterId },
      'created_date',
      200,
    );
    return Array.isArray(rows) ? rows : (rows?.items || []);
  } catch {
    // A catalog read that fails is not a reason to change anything else about the character.
    return [];
  }
}