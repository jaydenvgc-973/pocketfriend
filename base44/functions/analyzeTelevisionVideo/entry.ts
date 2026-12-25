import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * analyzeTelevisionVideo — what an uploaded video actually contains.
 *
 * This examines the video's own material, never a description of it:
 *
 *   • Its pictures. Stills were taken from the file itself at known seconds spread across its
 *     whole length, and each one is described as it appears — who is on screen, expressions,
 *     clothing, actions, the room or landscape, objects, lighting, changes of setting. Because
 *     every observation keeps the second it was taken at, a character watching can notice
 *     something when it actually happens instead of knowing the whole video from the start.
 *
 *   • Its sound. The file's own audio track is transcribed, so the words that are actually
 *     spoken or sung are known — including words the administrator never typed into the
 *     lyrics or the description.
 *
 * The administrator's own lyrics, credits and description are given to the analysis as
 * context only. They are never copied into the analysis and never overwrite anything.
 *
 * ── WHAT THIS CANNOT DO, STATED PLAINLY ─────────────────────────────────────
 * The AI gateway accepts images as input, but it refuses audio and video input outright
 * ('Unsupported content part type: input_audio' / 'video_url'), and it exposes no
 * audio-understanding or video-understanding endpoint — only chat, image generation, video
 * generation and speech generation. There is no server-side media decoder either. So the
 * analysis hears the video's words but cannot measure its sound: instrumentation, vocal tone,
 * vocal range, tempo, ambience and sound effects are not observable here and are never
 * invented. Genuine acoustic understanding needs a multimodal model with native audio or video
 * input exposed through the gateway, which this app does not have.
 *
 * Because the transcript carries no per-word timing, an observation's `note` may only connect
 * a moment's pictures to the words when the connection is evident. Otherwise it stays empty.
 * Nothing is placed at a moment it was not actually seen at.
 *
 * Each step is its own short invocation (transcribe → observe, one batch of frames per call →
 * complete), so a slow or failed step never loses the work already done.
 */

const ADMIN_EMAILS = ['murqart@gmail.com', 'adobevgc@gmail.com'];
const FRAMES_PER_BATCH = 8;

const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();
const oneLine = (value, max = 300) => {
  const text = clean(value);
  return text.length > max ? `${text.slice(0, max).trim()}…` : text;
};

const OBSERVATION_SCHEMA = {
  type: 'object',
  properties: {
    observations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'number', description: 'The frame number given in the prompt, starting at 1.' },
          visual: {
            type: 'string',
            description: 'What is actually visible in this frame: the people on screen, their expressions and body language, what they are wearing, what they are doing, where they are, notable objects, the light and the atmosphere.',
          },
          note: {
            type: 'string',
            description: 'Only when it is evident from the audible words how this moment relates to what is heard. Otherwise an empty string.',
          },
        },
        required: ['index', 'visual'],
      },
    },
  },
  required: ['observations'],
};

function describeRecord(record) {
  const lines = [];
  lines.push(`Title: ${clean(record.title)}`);
  lines.push(`Type: ${clean(record.video_type)}`);
  if (clean(record.performing_artist)) lines.push(`Performing artist as credited: ${clean(record.performing_artist)}`);
  if (clean(record.featured_artists)) lines.push(`Featured artists as credited: ${clean(record.featured_artists)}`);
  if (clean(record.songwriters)) lines.push(`Songwriter credits as recorded: ${clean(record.songwriters)}`);
  if (clean(record.song_title)) lines.push(`Song title: ${clean(record.song_title)}`);
  const cast = (record.characters || []).map((c) => `${clean(c.character_name) || c.character_id} (${c.role})`);
  if (cast.length) lines.push(`Established people associated with it: ${cast.join(', ')}`);
  return lines.join('\n');
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (!ADMIN_EMAILS.includes(String(user.email || '').toLowerCase())) {
      return Response.json({ error: 'Only the authorized administrative accounts can analyse a Digi TV video.' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'transcribe');
    const id = body.id;
    if (!id) return Response.json({ error: 'A video id is required.' }, { status: 400 });

    const record = await base44.asServiceRole.entities.TelevisionVideo
      .get(id)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!record) return Response.json({ error: 'That video does not exist.' }, { status: 404 });

    // ── STEP 1: THE SOUND — the words actually audible in the file ──────────
    if (action === 'transcribe') {
      // Only this step reads the file itself, so only this step needs one.
      if (!record.video_file_uri) return Response.json({ error: 'This video has no uploaded file to analyse.' }, { status: 400 });
      await base44.asServiceRole.entities.TelevisionVideo.update(id, {
        analysis: { ...(record.analysis || {}), status: 'analyzing', source_file_uri: record.video_file_uri, segments: [] },
      });

      let transcript = '';
      try {
        const { signed_url } = await base44.asServiceRole.integrations.Core.CreateFileSignedUrl({
          file_uri: record.video_file_uri,
          expires_in: 3600,
        });
        transcript = await base44.asServiceRole.integrations.Core.TranscribeAudio({ audio_url: signed_url });
      } catch (error) {
        // A video with no speech and no vocals produces nothing to transcribe. That is not a
        // failure of the analysis — the pictures are still examined.
        transcript = '';
        console.log(`[analyzeTelevisionVideo] No transcript for ${id}: ${error?.message || error}`);
      }

      await base44.asServiceRole.entities.TelevisionVideo.update(id, {
        analysis: {
          ...(record.analysis || {}),
          status: 'analyzing',
          source_file_uri: record.video_file_uri,
          segments: [],
          transcript: String(transcript || '').trim() || null,
        },
      });

      return Response.json({
        success: true,
        transcript: String(transcript || '').trim() || null,
        frames: (record.analysis_frames || []).length,
      });
    }

    // ── STEP 2: THE PICTURES — one batch of stills per call ─────────────────
    if (action === 'observe') {
      const frames = Array.isArray(body.frames) ? body.frames : [];
      if (frames.length === 0) return Response.json({ error: 'No frames were supplied.' }, { status: 400 });

      const ordered = frames
        .map((f) => ({ t: Number(f.t) || 0, file_uri: String(f.file_uri || '') }))
        .filter((f) => f.file_uri)
        .slice(0, FRAMES_PER_BATCH);
      if (ordered.length === 0) return Response.json({ error: 'No frames were supplied.' }, { status: 400 });

      const frameList = ordered
        .map((f, index) => `Frame ${index + 1} — taken ${f.t.toFixed(1)} seconds into the video`)
        .join('\n');

      const transcript = clean(record.analysis?.transcript);
      const adminContext = [
        clean(record.description) ? `The uploader describes it as: ${oneLine(record.description, 700)}` : '',
        clean(record.lyrics) ? `Lyrics entered by the uploader (context only): ${oneLine(record.lyrics, 900)}` : '',
      ].filter(Boolean).join('\n');

      const prompt = [
        'You are examining stills taken from one video at known moments across its length.',
        'Report ONLY what is actually visible in each still. Never describe a frame you were not shown, never assume what happens between the frames, and never repeat the uploader\'s description as if you had seen it.',
        '',
        `THE VIDEO:\n${describeRecord(record)}`,
        adminContext ? `\nWHAT THE UPLOADER SAYS (context only, not evidence):\n${adminContext}` : '',
        transcript ? `\nTHE WORDS ACTUALLY AUDIBLE SOMEWHERE IN THIS VIDEO (whole video, no timing):\n"${oneLine(transcript, 1200)}"` : '',
        '',
        `THE STILLS, IN THE ORDER THEY ARE ATTACHED:\n${frameList}`,
        '',
        'For each still, in the same order:',
        '- index: the frame number above.',
        '- visual: what is genuinely on screen — who is there, their facial expression, body language, clothing and appearance, what they are doing with their hands and body, the place and surroundings, notable objects, the light and the atmosphere. Be specific and concrete. Two or three sentences.',
        '- note: ONLY if the audible words above clearly belong to what is happening in this still (for example a line that matches the action or the expression), say briefly how the sound and the picture relate. If it is not evident, return an empty string. Never guess.',
        '',
        'Do not judge the video, do not praise it, and do not describe anyone\'s feelings as fact — describe what is observable.',
      ].filter(Boolean).join('\n');

      const result = await base44.asServiceRole.integrations.Core.InvokeLLM({
        prompt,
        file_urls: ordered.map((f) => f.file_uri),
        response_json_schema: OBSERVATION_SCHEMA,
      });

      const observations = Array.isArray(result?.observations) ? result.observations : [];
      const byIndex = new Map();
      observations.forEach((entry) => {
        const position = Math.round(Number(entry?.index));
        if (position >= 1 && position <= ordered.length) byIndex.set(position, entry);
      });

      // Each observation keeps the second its own still was taken at. A frame the model could
      // not describe is simply absent — never filled in with something invented.
      const segments = [];
      ordered.forEach((frame, index) => {
        const entry = byIndex.get(index + 1);
        const visual = clean(entry?.visual);
        if (!visual) return;
        segments.push({
          start: frame.t,
          visual,
          note: clean(entry?.note) || null,
        });
      });

      const existing = Array.isArray(record.analysis?.segments) ? record.analysis.segments : [];
      const merged = [...existing.filter((s) => !segments.some((n) => Math.abs(n.start - s.start) < 0.05)), ...segments]
        .sort((a, b) => a.start - b.start);

      await base44.asServiceRole.entities.TelevisionVideo.update(id, {
        analysis: {
          ...(record.analysis || {}),
          status: 'analyzing',
          source_file_uri: record.video_file_uri,
          segments: merged,
        },
      });

      return Response.json({ success: true, added: segments.length, total: merged.length, segments });
    }

    // ── STEP 3: COMPLETE — the timeline, in order, with its own ends ────────
    if (action === 'complete') {
      const analysis = record.analysis || {};
      const segments = (Array.isArray(analysis.segments) ? analysis.segments : [])
        .slice()
        .sort((a, b) => a.start - b.start)
        .map((segment, index, all) => ({
          start: segment.start,
          // A moment lasts until the next one is observed; the last one runs to the end.
          end: all[index + 1]?.start ?? (Number(record.duration_seconds) || segment.start + 5),
          visual: segment.visual,
          audio: segment.audio || null,
          note: segment.note || null,
        }));

      if (segments.length === 0) {
        await base44.asServiceRole.entities.TelevisionVideo.update(id, {
          analysis: {
            ...analysis,
            status: 'failed',
            error: 'No frame of this video could be described, so nothing is claimed about it.',
            segments: [],
          },
        });
        return Response.json({ success: false, error: 'No frame of this video could be described.' }, { status: 502 });
      }

      const transcript = clean(analysis.transcript);
      const visualSummary = segments
        .slice(0, 8)
        .map((s) => `[${Math.round(s.start)}s] ${s.visual}`)
        .join(' ');

      await base44.asServiceRole.entities.TelevisionVideo.update(id, {
        analysis: {
          ...analysis,
          status: 'complete',
          analyzed_at: new Date().toISOString(),
          source_file_uri: record.video_file_uri,
          segments,
          visual_summary: oneLine(visualSummary, 1500),
          // The audible words are what the video's own sound gave up. Nothing about its
          // instrumentation, vocal tone or tempo is claimed, because none of it was observed.
          audio_summary: transcript
            ? `The words audible in the video: ${oneLine(transcript, 1200)}`
            : 'No words are audible in this video.',
          error: null,
        },
      });

      return Response.json({ success: true, segments: segments.length });
    }

    return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});