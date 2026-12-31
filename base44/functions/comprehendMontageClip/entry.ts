import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * comprehendMontageClip — what actually happens inside one animated Memory Montage clip.
 *
 * A montage already knows a great deal about a moment: the photograph's own description, who is
 * in it, where it was taken, down to the room, and when it happened. What it does not know is what
 * the footage did after the first frame — and an instruction given to a generator is a request,
 * not an observation.
 *
 * So this uses the same capability the administrative Digi TV processing already relies on:
 * stills taken from the footage itself are examined by the vision model, and only what is visible
 * in them is reported. The montage's existing context is given as context, so the examination
 * starts from who and where instead of reconstructing it, and the generation instruction is given
 * as context too — clearly marked as what was asked for, never as evidence of what happened.
 *
 * The result is stored on the clip itself, with the frames it was established from, so the same
 * footage is never examined twice: reopening the creator, opening Personal Videos, watching it
 * again, starting another Watch Party, renaming it, reloading or signing in elsewhere all reuse
 * it. Only the account that owns the montage can have its clips examined.
 *
 * No audio is transcribed: a montage clip's sound is not what a character understands here, and
 * the footage carries nothing that needs it.
 */

const MAX_FRAMES = 12;

const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();
const oneLine = (value, max = 400) => {
  const text = clean(value);
  return text.length > max ? `${text.slice(0, max).trim()}…` : text;
};

const MOVEMENT_SCHEMA = {
  type: 'object',
  properties: {
    movement: {
      type: 'string',
      description:
        'What actually happens from the first still to the last, in order, as someone watching the moment would describe it: how the person moves, changes posture, uses their hands, turns their head, their expression, how they move through the place, how they interact with anyone else or with objects, and any meaningful change around them. Two to four sentences. Empty when the stills show nothing happening.',
    },
    changed: {
      type: 'boolean',
      description: 'True when the stills genuinely differ from one another. False when the moment stays as it was.',
    },
  },
  required: ['movement', 'changed'],
};

function buildPrompt(clip, frames) {
  const people = (Array.isArray(clip.people_in_image) ? clip.people_in_image : [])
    .map((person) => clean(person?.character_name || person?.name))
    .filter(Boolean);

  const place = [clean(clip.zone_name), clean(clip.location_name)].filter(Boolean).join(' at ');

  const known = [
    clean(clip.description) ? `What the moment recorded: ${oneLine(clip.description, 900)}` : '',
    clean(clip.caption) ? `The account holder's own words for it: "${oneLine(clip.caption, 200)}"` : '',
    people.length ? `The people in it: ${people.join(', ')}` : '',
    place ? `Where it happened: ${place}` : '',
    clean(clip.recorded_date) ? `When it happened: ${clean(clip.recorded_date)}` : '',
  ].filter(Boolean).join('\n');

  const requested = clean(clip.motion_prompt)
    ? `\nWHAT WAS ASKED FOR WHEN THIS FOOTAGE WAS MADE (context only — this is a request, NOT evidence of what happened):\n${oneLine(clip.motion_prompt, 700)}\n`
    : '';

  const frameList = frames
    .map((frame, index) => `Frame ${index + 1} — ${frame.t.toFixed(1)} seconds in`)
    .join('\n');

  return [
    'You are looking at stills taken from one continuous moment, in order, from its beginning to its end.',
    'Report only what is genuinely visible. Never describe a frame you were not shown, never assume what happens between the stills, and never repeat the background notes below as though you had seen them.',
    '',
    `WHAT IS ALREADY KNOWN ABOUT THIS MOMENT:\n${known || 'Nothing beyond the stills themselves.'}`,
    requested,
    `THE STILLS, IN THE ORDER THEY ARE ATTACHED:\n${frameList}`,
    '',
    'Describe the progression: how the person moves, how their posture changes, what their hands and arms do, how their head and face change, whether they move through the place, how they interact with anyone else present or with objects around them, and any meaningful change in their surroundings or the light.',
    'Write it the way a person who watched it would tell it, in the past or present tense, about the people by name where they are named above.',
    'If the stills are all alike and nothing in the moment changes, set changed to false and say plainly in movement that nothing in the moment changes — do not invent movement.',
    'Never mention photography, images, stills, frames, animation, generation, prompts or any technical process in what you write. Describe the moment itself.',
  ].join('\n');
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const jobId = String(body.job_id || '');
    const clipIndex = Number(body.clip_index);
    const frames = (Array.isArray(body.frames) ? body.frames : [])
      .map((frame) => ({ t: Number(frame?.t) || 0, file_uri: String(frame?.file_uri || '') }))
      .filter((frame) => frame.file_uri)
      .slice(0, MAX_FRAMES);

    if (!jobId) return Response.json({ error: 'A montage id is required.' }, { status: 400 });
    if (!Number.isInteger(clipIndex) || clipIndex < 0) {
      return Response.json({ error: 'A clip index is required.' }, { status: 400 });
    }
    if (frames.length === 0) return Response.json({ error: 'No frames were supplied.' }, { status: 400 });

    // Read through the caller's own access: a montage that is not this account's cannot be read,
    // so its clips cannot be examined by anyone else.
    const job = await base44.entities.ReelGenerationJob
      .get(jobId)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!job) return Response.json({ error: 'That montage does not exist.' }, { status: 404 });

    const clips = Array.isArray(job.clip_results) ? job.clip_results : [];
    const clip = clips[clipIndex];
    if (!clip) return Response.json({ error: 'That clip is not part of this montage.' }, { status: 400 });
    if (clip.clip_type !== 'animated') {
      return Response.json(
        { error: 'This clip is a photograph, so it has no movement to establish.' },
        { status: 400 }
      );
    }

    const writeBack = async (patch) => {
      const updated = clips.map((entry, index) => (index === clipIndex ? { ...entry, ...patch } : entry));
      await base44.entities.ReelGenerationJob.update(jobId, { clip_results: updated });
    };

    let result;
    try {
      result = await base44.integrations.Core.InvokeLLM({
        prompt: buildPrompt(clip, frames),
        file_urls: frames.map((frame) => frame.file_uri),
        response_json_schema: MOVEMENT_SCHEMA,
      });
    } catch (error) {
      const reason = clean(error?.message) || 'The footage could not be examined.';
      await writeBack({
        comprehension: {
          ...(clip.comprehension || {}),
          status: 'failed',
          error: reason,
          attempted_at: new Date().toISOString(),
        },
      }).catch(() => {});
      return Response.json({ error: reason }, { status: 502 });
    }

    const movement = clean(result?.movement);
    const changed = result?.changed === true;

    if (!movement) {
      const reason = 'Nothing in this footage could be observed, so nothing is claimed about it.';
      await writeBack({
        comprehension: {
          ...(clip.comprehension || {}),
          status: 'failed',
          error: reason,
          attempted_at: new Date().toISOString(),
        },
      }).catch(() => {});
      return Response.json({ error: reason }, { status: 502 });
    }

    await writeBack({
      // What actually happened, in the footage's own terms. The instruction it was made from is
      // kept beside it as a request, never presented as the result.
      motion: movement,
      comprehension: {
        status: 'complete',
        observed_at: new Date().toISOString(),
        changed,
        frames,
        requested_movement: clean(clip.motion_prompt) || null,
      },
    });

    return Response.json({ success: true, motion: movement, changed, frames: frames.length });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});