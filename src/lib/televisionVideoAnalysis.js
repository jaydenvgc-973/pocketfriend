import { base44 } from "@/api/base44Client";

/**
 * runVideoAnalysis — has an uploaded video actually examined.
 *
 * The work is split into short steps so a slow video never loses what was already found:
 * the file's own audio is transcribed first, then the stills taken from the file are described
 * a batch at a time, then the timeline is closed. Each step writes what it found straight to
 * the record, so a failure part-way through leaves real observations behind rather than
 * nothing.
 *
 * Returns the number of moments that were actually observed. Zero means nothing could be
 * described, and that is reported as a failure rather than presented as understanding.
 */
const BATCH = 8;

export async function runVideoAnalysis(videoId, frames = [], onStep) {
  if (!videoId) throw new Error("A video is required.");

  onStep?.("Listening to the video…");
  const transcribed = await base44.functions.invoke("analyzeTelevisionVideo", {
    action: "transcribe",
    id: videoId,
  });
  const transcript = transcribed.data?.transcript || null;

  const batches = [];
  for (let index = 0; index < frames.length; index += BATCH) {
    batches.push(frames.slice(index, index + BATCH));
  }

  let observed = 0;
  for (let index = 0; index < batches.length; index += 1) {
    onStep?.(`Watching the video… (${index + 1} of ${batches.length})`);
    const response = await base44.functions.invoke("analyzeTelevisionVideo", {
      action: "observe",
      id: videoId,
      frames: batches[index].map((frame) => ({ t: frame.t, file_uri: frame.file_uri })),
    });
    observed += Number(response.data?.added) || 0;
  }

  onStep?.("Putting the timeline together…");
  const completed = await base44.functions.invoke("analyzeTelevisionVideo", { action: "complete", id: videoId });

  return {
    observed,
    transcript,
    segments: Number(completed.data?.segments) || 0,
    ok: completed.data?.success === true && Number(completed.data?.segments) > 0,
  };
}