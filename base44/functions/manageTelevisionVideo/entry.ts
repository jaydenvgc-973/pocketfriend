import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * manageTelevisionVideo — the one pathway that adds, changes, publishes and removes an
 * uploaded video on Digi TV.
 *
 * Only the two authorized administrative accounts may do any of it. A video is a real file
 * played inside the app, so the record always carries the uploaded file itself; the metadata
 * beside it (title, type, credits, lyrics, description) is stored exactly as the administrator
 * entered it and is never rewritten by anything downstream.
 *
 * The video's type decides its Digi TV category here, on the server, so a music video is
 * always placed in Entertainment regardless of what any screen assumed.
 *
 * Associating a character stores that character's canonical id and name — the video becomes
 * something that established person appears in. No character is created, copied or altered.
 */

const ADMIN_EMAILS = ['murqart@gmail.com', 'adobevgc@gmail.com'];

const CATEGORY_BY_TYPE = {
  music_video: 'entertainment',
  live_performance: 'entertainment',
  interview: 'talk',
  entertainment_special: 'entertainment',
  commercial: 'other',
  movie: 'film',
  television_episode: 'entertainment',
  documentary: 'documentary',
  news_broadcast: 'news',
  other: 'other',
};

const VIDEO_TYPES = Object.keys(CATEGORY_BY_TYPE);

const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();
// Lyrics and descriptions keep the administrator's own line breaks and verses.
const keepLines = (value) => String(value || '').replace(/\r\n/g, '\n').trim();

function resolveCharacters(input) {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    const id = clean(entry?.character_id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      character_id: id,
      character_name: clean(entry?.character_name),
      role: ['primary_performer', 'featured', 'appearing'].includes(entry?.role) ? entry.role : 'appearing',
    });
  }
  return out;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    if (!ADMIN_EMAILS.includes(String(user.email || '').toLowerCase())) {
      return Response.json({ error: 'Only the authorized administrative accounts can manage Digi TV videos.' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'add');

    if (action === 'add') {
      const title = clean(body.title);
      if (!title) return Response.json({ error: 'A video title is required.' }, { status: 400 });

      const videoType = VIDEO_TYPES.includes(body.video_type) ? body.video_type : 'other';
      const videoFileUri = String(body.video_file_uri || '').trim();
      if (!videoFileUri) return Response.json({ error: 'A video file is required.' }, { status: 400 });

      // The characters the administrator associated, each resolved to a real record so the
      // stored name always matches the person and a wrong id cannot be saved.
      const requested = resolveCharacters(body.characters);
      const resolved = [];
      for (const entry of requested) {
        const character = await base44.asServiceRole.entities.Character
          .get(entry.character_id)
          .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
        if (!character) continue;
        resolved.push({
          character_id: character.id,
          character_name: clean(character.name || character.display_name) || entry.character_name,
          role: entry.role,
        });
      }

      const frames = (Array.isArray(body.analysis_frames) ? body.analysis_frames : [])
        .filter((f) => f && typeof f.file_uri === 'string' && f.file_uri)
        .map((f) => ({ t: Number(f.t) || 0, file_uri: f.file_uri }));

      const record = await base44.asServiceRole.entities.TelevisionVideo.create({
        title,
        video_type: videoType,
        category: CATEGORY_BY_TYPE[videoType] || 'other',
        description: keepLines(body.description) || null,
        song_title: clean(body.song_title) || null,
        performing_artist: clean(body.performing_artist) || null,
        featured_artists: clean(body.featured_artists) || null,
        songwriters: clean(body.songwriters) || null,
        lyrics: keepLines(body.lyrics) || null,
        characters: resolved,
        thumbnail_url: String(body.thumbnail_url || '').trim() || null,
        video_file_uri: videoFileUri,
        video_file_name: clean(body.video_file_name) || null,
        mime_type: clean(body.mime_type) || null,
        duration_seconds: Number(body.duration_seconds) || null,
        is_published: body.is_published === true,
        published_at: body.is_published === true ? new Date().toISOString() : null,
        uploaded_by_email: user.email,
        analysis_frames: frames,
        analysis: { status: 'none', segments: [] },
      });

      return Response.json({ success: true, video: record });
    }

    const id = body.id;
    if (!id) return Response.json({ error: 'A video id is required.' }, { status: 400 });

    const record = await base44.asServiceRole.entities.TelevisionVideo
      .get(id)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!record) return Response.json({ error: 'That video does not exist.' }, { status: 404 });

    if (action === 'delete') {
      await base44.asServiceRole.entities.TelevisionVideo.delete(id);
      return Response.json({ success: true, deleted: true });
    }

    // The stills taken from the stored file. Written separately from saving the video itself,
    // so an examination that finishes later never touches what was saved or published.
    if (action === 'attachFrames') {
      const frames = (Array.isArray(body.analysis_frames) ? body.analysis_frames : [])
        .filter((f) => f && typeof f.file_uri === 'string' && f.file_uri)
        .map((f) => ({ t: Number(f.t) || 0, file_uri: f.file_uri }));
      const updated = await base44.asServiceRole.entities.TelevisionVideo.update(id, {
        analysis_frames: frames,
        // A fresh examination starts clean: an earlier failure's message describes work that
        // is no longer the state of things.
        analysis: { ...(record.analysis || {}), status: 'analyzing', segments: [], error: null },
      });
      return Response.json({ success: true, video: updated });
    }

    // An examination that could not be completed is recorded as such. Nothing else about the
    // video changes: it stays saved, stays published, stays playable and keeps everything the
    // administrator entered.
    if (action === 'analysisFailed') {
      const updated = await base44.asServiceRole.entities.TelevisionVideo.update(id, {
        analysis: {
          ...(record.analysis || {}),
          status: 'failed',
          error: clean(body.error) || 'The video could not be examined.',
        },
      });
      return Response.json({ success: true, video: updated });
    }

    if (action === 'publish' || action === 'unpublish') {
      const published = action === 'publish';
      const updated = await base44.asServiceRole.entities.TelevisionVideo.update(id, {
        is_published: published,
        published_at: published ? (record.published_at || new Date().toISOString()) : null,
      });
      return Response.json({ success: true, video: updated });
    }

    if (action === 'update') {
      const patch = {};

      if (body.title !== undefined) patch.title = clean(body.title);
      if (body.description !== undefined) patch.description = keepLines(body.description) || null;
      if (body.song_title !== undefined) patch.song_title = clean(body.song_title) || null;
      if (body.performing_artist !== undefined) patch.performing_artist = clean(body.performing_artist) || null;
      if (body.featured_artists !== undefined) patch.featured_artists = clean(body.featured_artists) || null;
      if (body.songwriters !== undefined) patch.songwriters = clean(body.songwriters) || null;
      if (body.lyrics !== undefined) patch.lyrics = keepLines(body.lyrics) || null;
      if (body.thumbnail_url !== undefined) patch.thumbnail_url = String(body.thumbnail_url || '').trim() || null;
      if (body.video_file_name !== undefined) patch.video_file_name = clean(body.video_file_name) || null;
      if (body.mime_type !== undefined) patch.mime_type = clean(body.mime_type) || null;
      if (body.duration_seconds !== undefined) patch.duration_seconds = Number(body.duration_seconds) || null;

      if (body.video_type !== undefined) {
        const videoType = VIDEO_TYPES.includes(body.video_type) ? body.video_type : 'other';
        patch.video_type = videoType;
        // The category always follows the type, so the two can never disagree.
        patch.category = CATEGORY_BY_TYPE[videoType] || 'other';
      }

      if (body.characters !== undefined) {
        const resolved = [];
        for (const entry of resolveCharacters(body.characters)) {
          const character = await base44.asServiceRole.entities.Character
            .get(entry.character_id)
            .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
          if (!character) continue;
          resolved.push({
            character_id: character.id,
            character_name: clean(character.name || character.display_name) || entry.character_name,
            role: entry.role,
          });
        }
        patch.characters = resolved;
      }

      // A replacement file is a different video. Everything the old file was understood to
      // contain describes something that no longer plays, so it is cleared and the
      // replacement is analysed on its own. Editing credits, lyrics, title or description
      // never touches the analysis: those are not the video.
      const replacementUri = String(body.video_file_uri || '').trim();
      const replacing = replacementUri && replacementUri !== record.video_file_uri;
      if (replacing) {
        patch.video_file_uri = replacementUri;
        const frames = (Array.isArray(body.analysis_frames) ? body.analysis_frames : [])
          .filter((f) => f && typeof f.file_uri === 'string' && f.file_uri)
          .map((f) => ({ t: Number(f.t) || 0, file_uri: f.file_uri }));
        patch.analysis_frames = frames;
        patch.analysis = { status: 'none', segments: [] };
      }

      const updated = await base44.asServiceRole.entities.TelevisionVideo.update(id, patch);
      return Response.json({ success: true, video: updated, needsAnalysis: !!replacing });
    }

    return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});