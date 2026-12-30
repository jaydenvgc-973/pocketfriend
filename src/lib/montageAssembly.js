/**
 * montageAssembly — turning a finished Memory Montage into one real video file.
 *
 * Until now a completed montage was only ever an ordered list of photographs and generated
 * clips that the montage player rendered on the fly: there was no finished video anywhere, and
 * nothing to keep, download or watch outside the creator.
 *
 * This assembles that finished file from the footage that already exists — the selected
 * photographs and the clips that were actually produced — in their established order, with the
 * same captions, the same held-photograph presentation and the same full composition. Nothing
 * is regenerated and no generative model is involved: every frame comes from an asset the
 * montage already has.
 *
 * It runs in the browser because that is where a video can actually be encoded in this stack;
 * there is no server-side encoder. The result is a real video file, uploaded to private storage
 * by the caller and played back from there.
 */

const WIDTH = 720;
const HEIGHT = 1280;
const FPS = 30;
const STATIC_SECONDS = 3.2; // a photograph, held — the montage player's own slide length
const ANIMATED_SECONDS = 5; // a generated clip, played then held to its end

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.42E01E",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
];

/** The container this device can actually record. MP4 where the browser supports it. */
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

/** How long one clip lasts in the finished video. Kept here so the file and its
 *  character-facing timings can never disagree. */
export function clipSeconds(clip) {
  return clip?.clip_type === "animated" && clip?.clip_url ? ANIMATED_SECONDS : STATIC_SECONDS;
}

/** The clips that have actually been produced. A clip the provider has not settled is not
 *  footage and is never assembled. */
export function finishedClips(job) {
  return (job?.clip_results || []).filter(
    (clip) => clip?.image_url && clip.status && !["pending", "video_submitted", "video_pending"].includes(clip.status)
  );
}

export function montageDuration(clips) {
  return (clips || []).reduce((total, clip) => total + clipSeconds(clip), 0);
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

/** The whole picture, never cropped: a seated full-body memory stays a seated full-body memory. */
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

function hold(seconds, draw) {
  return new Promise((resolve) => {
    const started = performance.now();
    const step = () => {
      draw();
      if ((performance.now() - started) / 1000 >= seconds) return resolve();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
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
}

async function renderVideo(ctx, url, seconds, caption) {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("That clip could not be loaded in time.")), 20000);
    video.onloadeddata = () => { clearTimeout(timer); resolve(); };
    video.onerror = () => { clearTimeout(timer); reject(new Error("That clip could not be loaded.")); };
  });

  await video.play().catch(() => {});
  const started = performance.now();
  await new Promise((resolve) => {
    const step = () => {
      drawContained(ctx, video);
      drawCaption(ctx, caption);
      const elapsed = (performance.now() - started) / 1000;
      if (elapsed >= seconds) return resolve();
      if (video.ended) {
        // The clip was shorter than its slot: the last frame holds for the remainder.
        hold(seconds - elapsed, () => { drawContained(ctx, video); drawCaption(ctx, caption); }).then(resolve);
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

  video.pause();
  video.removeAttribute("src");
  video.load?.();
}

async function renderClip(ctx, clip, index) {
  const seconds = clipSeconds(clip);
  if (clip.clip_type === "animated" && clip.clip_url) {
    try {
      await renderVideo(ctx, clip.clip_url, seconds, clip.caption);
      return;
    } catch (_) {
      // A clip that cannot be played here is shown as the photograph it came from, so the
      // montage is still complete and still that person's own footage.
    }
  }
  const image = await loadImage(clip.image_url);
  await renderStill(ctx, image, seconds, clip.caption, index);
}

/**
 * Assemble the finished montage video.
 * Returns the file itself, ready to upload, plus the length it actually covers.
 */
export async function assembleMontageVideo(job, { onProgress } = {}) {
  const clips = finishedClips(job);
  if (!clips.length) throw new Error("This montage has no finished clips to assemble yet.");

  const mimeType = pickRecorderMime();
  if (!mimeType) throw new Error("This device cannot produce a video file.");

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This device cannot produce a video file.");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const stream = canvas.captureStream(FPS);
  const recorder = new window.MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4000000 });
  const chunks = [];
  recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
  const stopped = new Promise((resolve) => { recorder.onstop = () => resolve(); });

  recorder.start(500);
  try {
    for (let index = 0; index < clips.length; index += 1) {
      await renderClip(ctx, clips[index], index);
      onProgress?.(Math.round(((index + 1) / clips.length) * 100));
    }
  } finally {
    recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
  }
  await stopped;

  const container = mimeType.split(";")[0];
  const blob = new Blob(chunks, { type: container });
  if (!blob.size) throw new Error("The video file could not be produced on this device.");

  return {
    blob,
    mimeType: container,
    durationSeconds: montageDuration(clips),
    clipCount: clips.length,
  };
}