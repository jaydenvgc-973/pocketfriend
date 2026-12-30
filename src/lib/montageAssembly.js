/**
 * montageAssembly — turning a finished Memory Montage into one real video file.
 *
 * It assembles the finished file from the footage that already exists: the selected photographs
 * and the clips that were actually produced, in their established order, with the same captions
 * and the same full composition. Nothing is regenerated and no generative model is involved.
 *
 * Two rules this file must never break:
 *
 *   1. A clip that was generated is never replaced by its photograph. If the footage cannot be
 *      played here, assembly fails and says which clip failed — the user decides what to do with
 *      footage they already waited for and paid for.
 *
 *   2. A rejected playback request is not a played video. A clip counts as assembled only once
 *      its own picture has actually advanced, and its real length — not an assumed one — sets
 *      the timing that the character-facing description is built on.
 *
 * It runs in the browser because that is where a video can be encoded in this stack; there is no
 * server-side encoder.
 */

const WIDTH = 720;
const HEIGHT = 1280;
const FPS = 30;
const STILL_SECONDS = 3.2; // a photograph, held — the montage player's own slide length
const MAX_CLIP_SECONDS = 12; // a guard against a malformed duration, never a presentation choice
const PLAY_START_TIMEOUT_MS = 12000;

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.42E01E",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
];

/** The failure the caller reports: which clip, and why. Never a silent substitution. */
export class AssemblyFailure extends Error {
  constructor(message, { clipIndex = null, clip = null } = {}) {
    super(message);
    this.name = "AssemblyFailure";
    this.clipIndex = clipIndex;
    this.clip = clip;
  }
}

export function pickRecorderMime() {
  if (typeof window === "undefined" || !window.MediaRecorder) return null;
  return MIME_CANDIDATES.find((type) => {
    try {
      return window.MediaRecorder.isTypeSupported?.(type);
    } catch (_) {
      return false;
    }
  }) || "";
}

/** The clips that have actually been produced. A clip the provider has not settled is not
 *  footage and is never assembled. */
export function finishedClips(job) {
  return (job?.clip_results || []).filter(
    (clip) => clip?.image_url && clip.status && !["pending", "video_submitted", "video_pending"].includes(clip.status)
  );
}

export function isAnimatedClip(clip) {
  return clip?.clip_type === "animated" && !!clip?.clip_url;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("A photograph could not be loaded."));
    image.src = url;
  });
}

function drawContained(ctx, media, zoom = 1) {
  const sourceWidth = media.videoWidth || media.naturalWidth || 0;
  const sourceHeight = media.videoHeight || media.naturalHeight || 0;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (!sourceWidth || !sourceHeight) return;
  const scale = Math.min(WIDTH / sourceWidth, HEIGHT / sourceHeight) * zoom;
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  ctx.drawImage(media, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height);
}

function wrapLines(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  words.forEach((word) => {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  });
  if (line) lines.push(line);
  return lines;
}

function drawCaption(ctx, caption) {
  const text = String(caption || "").trim();
  if (!text) return;
  const maxWidth = WIDTH - 120;
  ctx.font = "500 30px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  const lines = wrapLines(ctx, text, maxWidth).slice(0, 4);
  if (!lines.length) return;
  const lineHeight = 38;
  const boxHeight = lines.length * lineHeight + 26;
  const boxTop = HEIGHT - 90 - boxHeight;
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  const boxWidth = Math.min(maxWidth + 44, WIDTH - 60);
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect((WIDTH - boxWidth) / 2, boxTop, boxWidth, boxHeight, 18);
  else ctx.rect((WIDTH - boxWidth) / 2, boxTop, boxWidth, boxHeight);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((line, index) => {
    ctx.fillText(line, WIDTH / 2, boxTop + 26 + index * lineHeight);
  });
  ctx.textAlign = "start";
}

async function renderStill(ctx, image, seconds, caption, index) {
  const started = performance.now();
  const zoomIn = index % 2 === 0;
  await new Promise((resolve) => {
    const step = () => {
      const progress = Math.min(1, (performance.now() - started) / 1000 / seconds);
      const zoom = zoomIn ? 1 + 0.06 * progress : 1.06 - 0.06 * progress;
      drawContained(ctx, image, zoom);
      drawCaption(ctx, caption);
      if (progress >= 1) return resolve();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  return seconds;
}

/**
 * Play one generated clip into the canvas and return the length it actually covered.
 * Throws when the clip cannot be played or its picture never advances.
 */
async function renderVideo(ctx, url, caption, clip, index) {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new AssemblyFailure(`The footage for photo ${index + 1} could not be loaded.`, { clipIndex: index, clip })),
      20000
    );
    video.onloadeddata = () => { clearTimeout(timer); resolve(); };
    video.onerror = () => {
      clearTimeout(timer);
      reject(new AssemblyFailure(`The footage for photo ${index + 1} could not be loaded.`, { clipIndex: index, clip }));
    };
  });

  if (!video.videoWidth || !video.videoHeight) {
    throw new AssemblyFailure(`The footage for photo ${index + 1} has no playable picture.`, { clipIndex: index, clip });
  }

  // A rejected play() is a failure, not something to ignore.
  try {
    await video.play();
  } catch (_) {
    throw new AssemblyFailure(`The footage for photo ${index + 1} could not be played.`, { clipIndex: index, clip });
  }

  // The picture must actually move: a frozen first frame is not assembled footage.
  const startWait = performance.now();
  while ((video.currentTime || 0) < 0.05) {
    if (performance.now() - startWait > PLAY_START_TIMEOUT_MS) {
      throw new AssemblyFailure(
        `The footage for photo ${index + 1} did not play, so it was not included.`,
        { clipIndex: index, clip }
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 60));
  }

  const reported = Number(video.duration);
  const limit = Number.isFinite(reported) && reported > 0.3 ? Math.min(reported, MAX_CLIP_SECONDS) : MAX_CLIP_SECONDS;
  const started = performance.now();

  await new Promise((resolve) => {
    const step = () => {
      drawContained(ctx, video);
      drawCaption(ctx, caption);
      const elapsed = (performance.now() - started) / 1000;
      if (video.ended || elapsed >= limit) return resolve();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

  const covered = Math.min((performance.now() - started) / 1000, limit);
  video.pause();
  video.removeAttribute("src");
  video.load?.();
  return covered;
}

async function renderClip(ctx, clip, index) {
  if (isAnimatedClip(clip)) {
    // Generated footage is included as footage, or assembly fails. It is never swapped for the
    // photograph it came from.
    return await renderVideo(ctx, clip.clip_url, clip.caption, clip, index);
  }
  const image = await loadImage(clip.image_url).catch(() => {
    throw new AssemblyFailure(`Photo ${index + 1} could not be loaded.`, { clipIndex: index, clip });
  });
  return await renderStill(ctx, image, STILL_SECONDS, clip.caption, index);
}

/**
 * Assemble the finished montage video.
 * Returns the file, the length it actually covers, and the real timing of every clip.
 */
export async function assembleMontageVideo(job, { onProgress } = {}) {
  const clips = finishedClips(job);
  if (!clips.length) throw new AssemblyFailure("This montage has no finished clips to assemble yet.");

  const mimeType = pickRecorderMime();
  if (!mimeType) throw new AssemblyFailure("This device cannot produce a video file.");

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new AssemblyFailure("This device cannot produce a video file.");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const stream = canvas.captureStream(FPS);
  const recorder = new window.MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4000000 });
  const chunks = [];
  recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
  const stopped = new Promise((resolve) => { recorder.onstop = () => resolve(); });

  const timing = [];
  let cursor = 0;
  let failure = null;

  recorder.start(500);
  try {
    for (let index = 0; index < clips.length; index += 1) {
      const clip = clips[index];
      const seconds = await renderClip(ctx, clip, index);
      timing.push({
        image_id: clip.image_id || null,
        index,
        start: Number(cursor.toFixed(2)),
        end: Number((cursor + seconds).toFixed(2)),
        seconds: Number(seconds.toFixed(2)),
      });
      cursor += seconds;
      onProgress?.(Math.round(((index + 1) / clips.length) * 100));
    }
  } catch (error) {
    failure = error;
  } finally {
    recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
  }
  await stopped;

  if (failure) throw failure;

  const container = mimeType.split(";")[0];
  const blob = new Blob(chunks, { type: container });
  if (!blob.size) throw new AssemblyFailure("The video file could not be produced on this device.");

  return {
    blob,
    mimeType: container,
    durationSeconds: cursor,
    clipCount: clips.length,
    timing,
  };
}