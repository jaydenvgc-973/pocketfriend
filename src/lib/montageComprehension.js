/**
 * montageComprehension — establishing, automatically, what actually happens inside a montage clip.
 *
 * A completed montage already holds the photograph's own description, the people in it, the place
 * down to the room, and the moment's date. What it does not hold is what the footage did after its
 * first frame. This supplies that, for every animated clip, without anyone reviewing anything:
 *
 *   the footage → stills taken from the footage itself → the app's existing vision examination →
 *   the movement stored on the clip → the character-facing segment → the saved video
 *
 * The stills are taken here, in the browser, from the clip's own video file — the same decoded
 * footage the montage is assembled from. They are enough to cover a clip's whole length rather
 * than a token sample of it, because a short clip's meaning is in how it moves.
 *
 * Nothing here invents movement. If a clip cannot be examined, it is reported as not established
 * and the montage is saved anyway: a missing movement description is honest, an invented one is
 * not. A photograph is never examined — it has no movement to establish.
 */

import { base44 } from "@/api/base44Client";

const MAX_FRAMES = 12;
const FRAME_WIDTH = 640;

function once(target, event, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      target.removeEventListener(event, onEvent);
      target.removeEventListener("error", onError);
      fn(value);
    };
    const onEvent = () => finish(resolve);
    const onError = () => finish(reject, new Error("This clip's footage could not be read."));
    target.addEventListener(event, onEvent, { once: true });
    target.addEventListener("error", onError, { once: true });
    setTimeout(() => finish(reject, new Error("This clip's footage could not be read.")), timeoutMs);
  });
}

function canvasToFile(canvas, index) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("A frame of this clip could not be captured."));
        return;
      }
      resolve(new File([blob], `moment-${String(index + 1).padStart(2, "0")}.jpg`, { type: "image/jpeg" }));
    }, "image/jpeg", 0.82);
  });
}

/**
 * Stills spread across the whole clip, each keeping the second it was taken at.
 *
 * A clip is only a few seconds long, so the spacing is close: about one still every second, never
 * fewer than four and never more than the cap. That is what lets a small movement — hands coming
 * down, a head lifting, a turn — actually appear between two stills instead of being missed.
 */
export async function extractClipFrames(url) {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  try {
    await once(video, "loadedmetadata");
    const duration = Number(video.duration);
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("This clip's length could not be read.");
    }

    const count = Math.min(MAX_FRAMES, Math.max(4, Math.round(duration)));
    const width = Math.min(FRAME_WIDTH, video.videoWidth || FRAME_WIDTH);
    const height = Math.round((video.videoHeight || 360) * (width / (video.videoWidth || width)));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");

    const frames = [];
    for (let index = 0; index < count; index += 1) {
      const t = Math.min(duration - 0.05, (duration * (index + 0.5)) / count);
      video.currentTime = t;
      await once(video, "seeked");
      context.drawImage(video, 0, 0, width, height);
      frames.push({ t: Math.round(t * 10) / 10, file: await canvasToFile(canvas, index) });
    }

    return frames;
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

// A clip whose examination just failed is not immediately examined again: the same footage is not
// paid for twice in a row. It is retried once that attempt is old enough to be worth repeating.
const RETRY_AFTER_MS = 30 * 60 * 1000;

/**
 * The clips whose movement has not been established yet. A photograph is never one of them, and
 * neither is a clip that has just been examined and could not be understood.
 */
export function clipsNeedingComprehension(job) {
  return (job?.clip_results || [])
    .map((clip, index) => ({ clip, index }))
    .filter(({ clip }) => {
      if (clip?.clip_type !== "animated" || !clip.clip_url || clip.motion) return false;
      const failedAt = new Date(clip.comprehension?.attempted_at || 0).getTime();
      return !(clip.comprehension?.status === "failed" && Date.now() - failedAt < RETRY_AFTER_MS);
    });
}

/**
 * Establish the movement of every animated clip that does not have it yet, then return the
 * montage as it now stands. Results are stored on the clips themselves, so this runs once per
 * clip for the life of the montage.
 */
export async function comprehendAnimatedClips(job) {
  if (!job?.id) return job;
  const pending = clipsNeedingComprehension(job);
  if (!pending.length) return job;

  for (const { clip, index } of pending) {
    try {
      const frames = await extractClipFrames(clip.clip_url);
      const uploaded = [];
      for (const frame of frames) {
        // Stored privately: a moment's frames are the account's own, not public files.
        const { file_uri } = await base44.integrations.Core.UploadPrivateFile({ file: frame.file });
        if (file_uri) uploaded.push({ t: frame.t, file_uri });
      }
      if (!uploaded.length) continue;
      await base44.functions.invoke("comprehendMontageClip", {
        job_id: job.id,
        clip_index: index,
        frames: uploaded,
      });
    } catch (_) {
      // A clip whose movement could not be established stays without it. It is reported that way
      // rather than filled in, and the montage is never held back by it.
    }
  }

  const refreshed = await base44.entities.ReelGenerationJob.get(job.id).catch(() => null);
  return refreshed || job;
}