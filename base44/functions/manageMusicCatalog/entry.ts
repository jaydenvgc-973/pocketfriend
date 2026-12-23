import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * manageMusicCatalog — the one pathway that adds, changes and removes music.
 *
 * Official entries are the collective DigiSideLife catalog: shared across every account,
 * playable on the collective radio, and manageable only by the two authorized
 * administrative accounts. Personal entries belong to the account that added them and
 * never reach the collective catalog or the collective radio. It is one catalog with two
 * availabilities, never two music systems.
 *
 * A song may be associated with an established in-world character. When it is, the entry
 * carries that character's id and name — the music becomes part of that character's own
 * catalog, and no duplicate artist identity is created.
 */

const OFFICIAL_CATALOG_ADMINS = ['murqart@gmail.com', 'adobevgc@gmail.com'];

const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();

function resolveProvider(url) {
  const value = String(url || '').trim();
  if (!value) return { provider: 'other', embed_url: '' };

  const spotify = value.match(/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|playlist|episode|artist)\/([A-Za-z0-9]+)/i);
  if (spotify) {
    return { provider: 'spotify', embed_url: `https://open.spotify.com/embed/${spotify[1].toLowerCase()}/${spotify[2]}` };
  }

  const youtube =
    value.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/i) ||
    value.match(/youtube\.com\/watch\?(?:.*&)?v=([A-Za-z0-9_-]{6,})/i) ||
    value.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]{6,})/i) ||
    value.match(/music\.youtube\.com\/watch\?(?:.*&)?v=([A-Za-z0-9_-]{6,})/i);
  if (youtube) {
    return { provider: 'youtube', embed_url: `https://www.youtube.com/embed/${youtube[1]}` };
  }

  if (/soundcloud\.com\//i.test(value)) {
    return {
      provider: 'soundcloud',
      embed_url: `https://w.soundcloud.com/player/?url=${encodeURIComponent(value)}&color=%239b6af1&auto_play=false`,
    };
  }

  return { provider: 'other', embed_url: '' };
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'add');
    const isAdmin = OFFICIAL_CATALOG_ADMINS.includes(String(user.email || '').toLowerCase());

    if (action === 'add') {
      const title = clean(body.title);
      const url = String(body.url || '').trim();
      const wantsOfficial = body.is_official === true;

      if (!title) return Response.json({ error: 'A song title is required.' }, { status: 400 });

      // An uploaded song is played by the radio itself from this app's own private storage,
      // so it needs no external link. Only the two authorized administrative accounts may
      // upload audio; every other account keeps adding music links.
      const audioFileUri = String(body.audio_file_uri || '').trim();
      if (audioFileUri && !isAdmin) {
        return Response.json({ error: 'Only the authorized administrative accounts can upload music files.' }, { status: 403 });
      }
      if (!audioFileUri && !url) {
        return Response.json({ error: 'A music link or an uploaded MP3 is required.' }, { status: 400 });
      }
      if (wantsOfficial && !isAdmin) {
        return Response.json({ error: 'Only the authorized administrative accounts can add music to the official catalog.' }, { status: 403 });
      }

      const { provider, embed_url } = resolveProvider(url);

      let artistName = clean(body.artist_name);
      let artistCharacterId = null;
      if (body.celebrity_character_id) {
        const character = await base44.asServiceRole.entities.Character
          .get(body.celebrity_character_id)
          .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
        if (!character) return Response.json({ error: 'That character does not exist.' }, { status: 404 });
        artistCharacterId = character.id;
        artistName = artistName || clean(character.name || character.display_name);
      }
      if (!artistName) return Response.json({ error: 'An artist name is required.' }, { status: 400 });

      const entry = await base44.asServiceRole.entities.MusicCatalogEntry.create({
        title,
        artist_name: artistName,
        artist_character_id: artistCharacterId,
        album: clean(body.album) || null,
        // The credits exactly as the administrator entered them, and the release artwork.
        // Both are optional: a song without them plays exactly as before.
        songwriters: clean(body.songwriters) || null,
        cover_image_url: String(body.cover_image_url || '').trim() || null,
        genre: clean(body.genre) || null,
        release_year: Number(body.release_year) || null,
        duration_seconds: Number(body.duration_seconds) || null,
        // The song's own information. Every field is optional and nothing here is required
        // for the song to play — it is what characters know about the song.
        subgenre: clean(body.subgenre) || null,
        lyrics: String(body.lyrics || '').trim() || null,
        meaning_themes: clean(body.meaning_themes) || null,
        mood: clean(body.mood) || null,
        vocal_style: clean(body.vocal_style) || null,
        instrumentation: clean(body.instrumentation) || null,
        tempo_bpm: Number(body.tempo_bpm) || null,
        musical_key: clean(body.musical_key) || null,
        source_type: audioFileUri ? 'upload' : 'link',
        audio_file_uri: audioFileUri || null,
        audio_file_name: audioFileUri ? (clean(body.audio_file_name) || null) : null,
        url: audioFileUri ? '' : url,
        embed_url: audioFileUri ? '' : embed_url,
        provider: audioFileUri ? 'other' : provider,
        is_official: wantsOfficial,
        owner_email: user.email,
        added_by_email: user.email,
        notes: clean(body.notes) || null,
      });

      return Response.json({ success: true, entry });
    }

    if (action === 'update' || action === 'delete') {
      const id = body.id;
      if (!id) return Response.json({ error: 'An entry id is required.' }, { status: 400 });

      const record = await base44.asServiceRole.entities.MusicCatalogEntry
        .get(id)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!record) return Response.json({ error: 'That music entry does not exist.' }, { status: 404 });

      const ownsEntry = record.owner_email === user.email;
      if (record.is_official && !isAdmin) {
        return Response.json({ error: 'Only the authorized administrative accounts can change the official catalog.' }, { status: 403 });
      }
      if (!record.is_official && !ownsEntry && user.role !== 'admin') {
        return Response.json({ error: 'That entry belongs to another account.' }, { status: 403 });
      }

      if (action === 'delete') {
        await base44.asServiceRole.entities.MusicCatalogEntry.delete(id);
        return Response.json({ success: true, deleted: true });
      }

      const patch = {};
      if (body.title !== undefined) patch.title = clean(body.title);
      if (body.artist_name !== undefined) patch.artist_name = clean(body.artist_name);
      if (body.album !== undefined) patch.album = clean(body.album) || null;
      if (body.songwriters !== undefined) patch.songwriters = clean(body.songwriters) || null;
      if (body.cover_image_url !== undefined) patch.cover_image_url = String(body.cover_image_url || '').trim() || null;
      if (body.genre !== undefined) patch.genre = clean(body.genre) || null;
      if (body.notes !== undefined) patch.notes = clean(body.notes) || null;
      if (body.subgenre !== undefined) patch.subgenre = clean(body.subgenre) || null;
      if (body.lyrics !== undefined) patch.lyrics = String(body.lyrics || '').trim() || null;
      if (body.meaning_themes !== undefined) patch.meaning_themes = clean(body.meaning_themes) || null;
      if (body.mood !== undefined) patch.mood = clean(body.mood) || null;
      if (body.vocal_style !== undefined) patch.vocal_style = clean(body.vocal_style) || null;
      if (body.instrumentation !== undefined) patch.instrumentation = clean(body.instrumentation) || null;
      if (body.tempo_bpm !== undefined) patch.tempo_bpm = Number(body.tempo_bpm) || null;
      if (body.musical_key !== undefined) patch.musical_key = clean(body.musical_key) || null;
      if (body.duration_seconds !== undefined) patch.duration_seconds = Number(body.duration_seconds) || null;
      if (body.url !== undefined) {
        const resolved = resolveProvider(body.url);
        patch.url = String(body.url || '').trim();
        patch.provider = resolved.provider;
        patch.embed_url = resolved.embed_url;
      }
      if (body.celebrity_character_id !== undefined) {
        if (!body.celebrity_character_id) {
          patch.artist_character_id = null;
        } else {
          const character = await base44.asServiceRole.entities.Character
            .get(body.celebrity_character_id)
            .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
          if (!character) return Response.json({ error: 'That character does not exist.' }, { status: 404 });
          patch.artist_character_id = character.id;
          if (!patch.artist_name && !body.artist_name) patch.artist_name = clean(character.name || character.display_name);
        }
      }

      const updated = await base44.asServiceRole.entities.MusicCatalogEntry.update(id, patch);
      return Response.json({ success: true, entry: updated });
    }

    return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});