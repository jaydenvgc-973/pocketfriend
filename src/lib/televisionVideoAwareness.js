import { base44 } from "@/api/base44Client";

/**
 * televisionVideoAwareness — what a character has actually seen so far.
 *
 * The understanding of a video is stored as observations, each one at the second it was
 * actually taken from the file. This turns that into the context a character gets while
 * watching: only the moments that have already played. A character who has watched forty
 * seconds of a three-minute video knows forty seconds of it — never the ending — which is what
 * makes watching feel like watching rather than being handed a summary.
 *
 * Nothing here decides how a character feels about any of it. The observations are what they
 * are; whether a character cares, connects it to their own life or finds it dull is theirs.
 */

/** A private video file is played through a short-lived signed link, minted when needed. */
export async function mintVideoPlaybackUrl(fileUri) {
  if (!fileUri) return null;
  const { signed_url } = await base44.integrations.Core.CreateFileSignedUrl({
    file_uri: fileUri,
    expires_in: 3600,
  });
  return signed_url || null;
}

const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();

function timeLabel(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/**
 * The context for a character watching this video, at the position it has reached.
 * Returns an empty string when nothing has actually been observed yet.
 */
export function buildVideoAwarenessContext(video, positionSeconds = 0) {
  if (!video) return "";
  const analysis = video.analysis || {};
  const duration = Number(video.duration_seconds) || 0;
  const position = Number(positionSeconds) || 0;

  const seen = (Array.isArray(analysis.segments) ? analysis.segments : [])
    .filter((segment) => Number(segment.start) <= position + 1.5)
    .sort((a, b) => a.start - b.start);

  const cast = (video.characters || [])
    .map((entry) => {
      const name = clean(entry.character_name);
      if (!name) return null;
      if (entry.role === "primary_performer") return `${name} (the performer it is built around)`;
      if (entry.role === "featured") return `${name} (featured)`;
      return name;
    })
    .filter(Boolean);

  const lines = [];
  lines.push(`=== WATCHING "${clean(video.title)}" ON DIGI TV ===`);
  lines.push(
    duration
      ? `They are ${timeLabel(position)} into a ${timeLabel(duration)} video.`
      : `They are ${timeLabel(position)} into it.`,
  );

  if (clean(video.performing_artist)) lines.push(`Performing artist, as credited: ${clean(video.performing_artist)}.`);
  if (clean(video.featured_artists)) lines.push(`Featured, as credited: ${clean(video.featured_artists)}.`);
  if (clean(video.songwriters)) lines.push(`Songwriter credits, as recorded: ${clean(video.songwriters)}.`);
  if (cast.length) lines.push(`People who appear in it: ${cast.join(", ")}.`);
  if (clean(video.description)) lines.push(`The channel's own description: ${clean(video.description)}`);

  if (seen.length === 0) {
    lines.push("");
    lines.push("Nothing of the video has played yet, so nothing about its contents is known. Do not describe or refer to anything in it yet.");
    return lines.join("\n");
  }

  lines.push("");
  lines.push("WHAT HAS ACTUALLY PLAYED SO FAR (in order, with the moment it happened):");
  seen.forEach((segment) => {
    lines.push(`• ${timeLabel(segment.start)} — ${clean(segment.visual)}`);
    if (clean(segment.note)) lines.push(`   Sound and picture: ${clean(segment.note)}`);
  });

  lines.push("");
  lines.push(
    [
      "RULES FOR THIS:",
      "- Everything above is what they have seen and heard up to this point. Anything later in the video is still unknown to them: never describe it, hint at it, or react to it in advance.",
      "- These are observations, not opinions. Form your own reaction from your own personality, tastes, mood, relationships and experience — or have no strong reaction at all.",
      "- A performance is not a life. Singing about something, or playing a relationship on screen, never means the performer lived it, and it never changes anyone's real relationships or history.",
      "- Never list the observations back as a report, and never narrate the whole video. Notice what you actually notice.",
    ].join("\n"),
  );

  return lines.join("\n");
}