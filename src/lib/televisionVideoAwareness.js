import { base44 } from "@/api/base44Client";

/**
 * televisionVideoAwareness — what a character has actually seen so far.
 *
 * Two kinds of knowledge are kept separate, because they are not the same thing:
 *
 *   • What the channel and the uploader established about the video — its title, its type, who
 *     it is credited to, who appears in it, what it is described as, and, for a music video,
 *     the song's lyrics and its songwriter credits. This is known from the moment the video is
 *     published. It does not depend on the video having been examined, so a character can
 *     respond to it while the examination is still pending.
 *
 *   • What has actually been observed in the video's own pictures, each observation at the
 *     second it was taken. Only the moments that have already played are given. A character
 *     forty seconds into a three-minute video knows forty seconds of it — never the ending.
 *
 * Nothing here decides how a character feels about any of it. Whether they care, connect it to
 * their own life or find it dull is theirs.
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
const keepLines = (value) => String(value || "").replace(/\r\n/g, "\n").trim();

function timeLabel(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/**
 * The context for a character watching this video, at the position it has reached.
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

  // A music video's lyrics are known to anyone hearing the song, whether or not the file has
  // been examined. They are the song's own words, not a claim about the performer's life.
  if (clean(video.lyrics)) {
    lines.push("");
    lines.push("THE SONG'S LYRICS (as the channel publishes them):");
    lines.push(keepLines(video.lyrics));
  }

  if (seen.length === 0) {
    lines.push("");
    lines.push(
      analysis.status === "complete"
        ? "Nothing of the video has played yet, so nothing it shows has been seen yet."
        : "What the video actually shows has not been examined yet, so nothing beyond the information above is known about its contents. Do not invent what is on screen or what it sounds like.",
    );
  } else {
    lines.push("");
    lines.push("WHAT HAS ACTUALLY PLAYED SO FAR (in order, with the moment it happened):");
    seen.forEach((segment) => {
      lines.push(`• ${timeLabel(segment.start)} — ${clean(segment.visual)}`);
      if (clean(segment.note)) lines.push(`   Sound and picture: ${clean(segment.note)}`);
    });
  }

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