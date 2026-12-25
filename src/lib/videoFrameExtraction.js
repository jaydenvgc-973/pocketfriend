/**
 * videoFrameExtraction — the stills that are actually taken from an uploaded video.
 *
 * The frames come from the video file itself, decoded by the browser, at evenly spaced points
 * across its whole length: the opening, the middle and the end. That is what makes the
 * understanding of a video about the video rather than about its thumbnail — a single opening
 * frame would describe only the first second of a three-minute film.
 *
 * Each frame keeps the second it was taken at, so what was seen can be placed at the right
 * moment when someone is watching.
 */

const MAX_FRAMES = 24;
const MAX_WIDTH = 768;

function waitForEvent(target, event, timeoutMs = 15000) {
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
    const onError = () => finish(reject, new Error("The video file could not be read."));
    target.addEventListener(event, onEvent, { once: true });
    target.addEventListener("error", onError, { once: true });
    setTimeout(() => finish(reject, new Error("The video file could not be read.")), timeoutMs);
  });
}

function canvasToFile(canvas, index) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("A frame could not be captured."));
        return;
      }
      resolve(new File([blob], `frame-${String(index + 1).padStart(2, "0")}.jpg`, { type: "image/jpeg" }));
    }, "image/jpeg", 0.82);
  });
}

/**
 * The video's own length, read from its metadata only — no decoding, so it is quick enough to
 * run while a video is being saved.
 */
export function readVideoDuration(file) {
  return new Promise((resolve) => {
    let objectUrl;
    try {
      objectUrl = URL.createObjectURL(file);
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => {
        const seconds = Math.round(video.duration) || null;
        URL.revokeObjectURL(objectUrl);
        resolve(seconds);
      };
      video.onerror = () => { URL.revokeObjectURL(objectUrl); resolve(null); };
      video.src = objectUrl;
    } catch (_) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(null);
    }
  });
}

/**
 * Reads the video's own length and takes evenly spaced stills across all of it.
 * Returns { duration, frames: [{ t, file }] }.
 */
export async function extractVideoFrames(file, onProgress) {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    await waitForEvent(video, "loadedmetadata");
    const duration = Number(video.duration);
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("The video's length could not be read.");
    }

    // About one still every few seconds, always at least four, never more than the cap.
    const count = Math.min(MAX_FRAMES, Math.max(4, Math.round(duration / 5)));
    const width = Math.min(MAX_WIDTH, video.videoWidth || MAX_WIDTH);
    const height = Math.round((video.videoHeight || 432) * (width / (video.videoWidth || width)));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");

    const frames = [];
    for (let index = 0; index < count; index += 1) {
      // Evenly spaced through the whole video, never bunched at the start.
      const t = Math.min(duration - 0.05, (duration * (index + 0.5)) / count);
      video.currentTime = t;
      await waitForEvent(video, "seeked");
      context.drawImage(video, 0, 0, width, height);
      const frameFile = await canvasToFile(canvas, index);
      frames.push({ t: Math.round(t * 10) / 10, file: frameFile });
      onProgress?.(index + 1, count);
    }

    return { duration: Math.round(duration), frames };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}