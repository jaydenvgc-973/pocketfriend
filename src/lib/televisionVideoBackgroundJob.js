import { base44 } from "@/api/base44Client";
import { extractVideoFrames } from "@/lib/videoFrameExtraction";
import { runVideoAnalysis } from "@/lib/televisionVideoAnalysis";

/**
 * runBackgroundVideoAnalysis — examining a video that is already saved.
 *
 * Saving and publishing a video are finished before this ever runs. Nothing here can delay
 * them, and nothing here can undo them: the video is already stored, already has its record,
 * and is already playable. This only adds what the channel can notice about it.
 *
 * It runs from the stored file, so a video whose examination was interrupted can be examined
 * later without the administrator uploading it again and without a second video record.
 *
 * The frames have to be decoded, and decoding happens in a browser — the platform has no
 * server-side media decoder. So this step needs a page open somewhere. What it must never do
 * is hold the administrator hostage: the save is already complete, the interface is already
 * released, and if this never finishes the video stays exactly as available as it was.
 */

const FRAME_UPLOAD_BATCH = 6;

async function fileFromStorage(video) {
  const { signed_url } = await base44.integrations.Core.CreateFileSignedUrl({
    file_uri: video.video_file_uri,
    expires_in: 3600,
  });
  if (!signed_url) throw new Error("The stored video could not be opened.");
  const response = await fetch(signed_url);
  if (!response.ok) throw new Error("The stored video could not be read.");
  const blob = await response.blob();
  return new File([blob], video.video_file_name || "video.mp4", {
    type: blob.type || video.mime_type || "video/mp4",
  });
}

async function uploadFrames(frames, onStatus) {
  const uploaded = [];
  for (let index = 0; index < frames.length; index += FRAME_UPLOAD_BATCH) {
    const batch = frames.slice(index, index + FRAME_UPLOAD_BATCH);
    onStatus?.(`Storing stills… (${Math.min(index + batch.length, frames.length)} of ${frames.length})`);
    const results = await Promise.all(
      batch.map(async (frame) => {
        const result = await base44.integrations.Core.UploadPrivateFile({ file: frame.file });
        return result?.file_uri ? { t: frame.t, file_uri: result.file_uri } : null;
      }),
    );
    results.forEach((entry) => { if (entry) uploaded.push(entry); });
  }
  return uploaded;
}

export async function runBackgroundVideoAnalysis(video, { file = null, onStatus } = {}) {
  if (!video?.id || !video?.video_file_uri) return { ok: false, error: "This video has no stored file." };

  try {
    // Say straight away that the video is being examined, so the administrator sees an
    // accurate state rather than a video that looks untouched.
    await base44.functions
      .invoke("manageTelevisionVideo", { action: "attachFrames", id: video.id, analysis_frames: [] })
      .catch(() => null);

    onStatus?.("Preparing the video…");
    const source = file || await fileFromStorage(video);

    const extracted = await extractVideoFrames(source, (done, total) => {
      onStatus?.(`Taking stills from the video… (${done} of ${total})`);
    });

    const uploaded = await uploadFrames(extracted.frames, onStatus);
    if (uploaded.length === 0) throw new Error("No still could be taken from the video.");

    // The stills are kept with the record, so a later examination never has to decode the
    // video again.
    await base44.functions.invoke("manageTelevisionVideo", {
      action: "attachFrames",
      id: video.id,
      analysis_frames: uploaded,
    });

    const result = await runVideoAnalysis(video.id, uploaded, onStatus);
    onStatus?.(null);
    return result;
  } catch (error) {
    // A failed examination is recorded as a failed examination. The video itself is
    // untouched: it stays saved, stays published, stays playable, and keeps everything the
    // administrator entered.
    onStatus?.(null);
    await base44.functions
      .invoke("manageTelevisionVideo", {
        action: "analysisFailed",
        id: video.id,
        error: error?.message || "The video could not be examined.",
      })
      .catch(() => null);
    return { ok: false, error: error?.message || String(error) };
  }
}