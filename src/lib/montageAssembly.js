/**
 * montageAssembly — turning a finished Memory Montage into one real video file.
 *
 * It assembles the finished file from the footage that already exists: the selected photographs
 * and the clips that were actually produced, in their established order, with the same captions
 * and the same full composition. Nothing is regenerated and no generative model is involved.
 *
 * Three rules this file must never break:
 *
 *   1. A clip that was generated is never replaced by its photograph. Its video being missing,
 *      unreadable or unplayable is a failure to report — never a reason to treat a generated clip
 *      as an intentional photograph.
 *
 *   2. A rejected playback request is not a played video. A clip counts as assembled only once
 *      its own picture has actually advanced, kept advancing, and reached its own end.
 *
 *   3. Every clip is loaded and measured before recording starts, so a loading delay is never
 *      recorded as footage and the timing the character-facing description is built on is the
 *      timing the finished file actually has.
 *
 * It runs in the browser because that is where a video can be encoded in this stack; there is no
 * server-side encoder.
 */

const WIDTH = 720;
const HEIGHT = 1280;
const FPS = 30;
const STILL_SECONDS = 3.2; // a photograph, held — the montage player's own slide length
const LOAD_TIMEOUT_MS = 20000;
const PLAY_START_TIMEOUT_MS = 12000;
// A picture that stops advancing is a stalled clip. A scene that is naturally still is not: its
// clock keeps moving even when nothing in the picture changes.
const STALL_TIMEOUT_MS = 2500;
// How far short of its own length a clip may end before it is treated as cut short.
const EARLY_END_TOLERANCE_SECONDS = 1;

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

/**
 * Whether this clip was generated as footage. This is the clip's intended result and it does not
 * depend on the video file being reachable: a generated clip whose file is missing is a generated
 * clip that cannot be assembled, never an intentional photograph.
 */
export function isAnimatedClip(clip) {
  return clip?.clip_type === "animated";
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
 * Load one clip's media before recording begins. A photograph and a generated clip are prepared
 * the same way, but their intended result is never confused: a generated clip with no reachable
 * video file fails here instead of quietly becoming its photograph.
 */
async function prepareClip(clip, index) {
  if (isAnimatedClip(clip)) {
    if (!clip.clip_url) {
      throw new AssemblyFailure(
        `The footage for photo ${index + 1} is missing its video file, so it cannot be included.`,
        { clipIndex: index, clip }
      );
    }

    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = clip.clip_url;

    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new AssemblyFailure(
          `The footage for photo ${index + 1} could not be loaded.`,
          { clipIndex: index, clip }
        )),
        LOAD_TIMEOUT_MS
      );
      video.onloadeddata = () => { clearTimeout(timer); resolve(); };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new AssemblyFailure(
          `The footage for photo ${index + 1} could not be loaded.`,
          { clipIndex: index, clip }
        ));
      };
    });

    if (!video.videoWidth || !video.videoHeight) {
      throw new AssemblyFailure(
        `The footage for photo ${index + 1} has no playable picture.`,
        { clipIndex: index, clip }
      );
    }

    // The clip's own length is the only length it is ever given. A length that cannot be read is
    // a failure to report, never a reason to trim footage to an assumed length.
    const duration = Number(video.duration);
    if (!Number.isFinite(duration) || duration <= 0.3) {
      throw new AssemblyFailure(
        `The length of the footage for photo ${index + 1} could not be read, so it cannot be included.`,
        { clipIndex: index, clip }
      );
    }

    return { kind: "video", media: video, seconds: duration };
  }

  const image = await loadImage(clip.image_url).catch(() => {
    throw new AssemblyFailure(`Photo ${index + 1} could not be loaded.`, { clipIndex: index, clip });
  });
  return { kind: "still", media: image, seconds: STILL_SECONDS };
}

/**
 * Play one prepared clip into the canvas for its own real length and return the length it
 * actually covered. Playback that never starts, stalls partway, errors, or ends well before its
 * own length is a failure — the footage is never quietly shortened or swapped.
 */
async function renderVideo(ctx, prepared, clip, caption, index) {
  const { media: video, seconds } = prepared;

  try {
    try {
      await video.play();
    } catch (_) {
      throw new AssemblyFailure(
        `The footage for photo ${index + 1} could not be played.`,
        { clipIndex: index, clip }
      );
    }

    // The picture must actually move: a frozen first frame is not assembled footage.
    const startWait = performance.now();
    while ((video.currentTime || 0) < 0.05) {
      if (video.error) {
        throw new AssemblyFailure(
          `The footage for photo ${index + 1} stopped while playing.`,
          { clipIndex: index, clip }
        );
      }
      if (performance.now() - startWait > PLAY_START_TIMEOUT_MS) {
        throw new AssemblyFailure(
          `The footage for photo ${index + 1} did not play, so it was not included.`,
          { clipIndex: index, clip }
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
    }

    const started = performance.now();
    let lastTime = video.currentTime || 0;
    let lastAdvance = performance.now();

    await new Promise((resolve, reject) => {
      const step = () => {
        if (video.error) {
          return reject(new AssemblyFailure(
            `The footage for photo ${index + 1} stopped while playing.`,
            { clipIndex: index, clip }
          ));
        }

        drawContained(ctx, video);
        drawCaption(ctx, caption);

        const now = performance.now();
        const position = video.currentTime || 0;

        if (position > lastTime + 0.001) {
          lastTime = position;
          lastAdvance = now;
        }

        if (video.ended || position >= seconds - 0.02) return resolve();

        if (now - lastAdvance > STALL_TIMEOUT_MS) {
          return reject(new AssemblyFailure(
            `The footage for photo ${index + 1} stopped partway through, so it could not be included.`,
            { clipIndex: index, clip }
          ));
        }

        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });

    // A clip that ends well short of its own length was cut short somewhere upstream.
    if (video.ended && (video.currentTime || 0) < seconds - EARLY_END_TOLERANCE_SECONDS) {
      throw new AssemblyFailure(
        `The footage for photo ${index + 1} ends before its own length, so it could not be included whole.`,
        { clipIndex: index, clip }
      );
    }

    return Math.min((performance.now() - started) / 1000, seconds);
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load?.();
  }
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

  // Every clip is loaded and measured before a single frame is recorded, so no loading delay or
  // preparation pause can become part of the saved footage.
  const prepared = [];
  for (let index = 0; index < clips.length; index += 1) {
    prepared.push(await prepareClip(clips[index], index));
  }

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
      const item = prepared[index];
      const seconds = item.kind === "video"
        ? await renderVideo(ctx, item, clip, clip.caption, index)
        : await renderStill(ctx, item.media, item.seconds, clip.caption, index);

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