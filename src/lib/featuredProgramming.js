import { programThumbnail } from "@/lib/televisionArtwork";
import { KIND_LABELS } from "@/components/television/ProgramGuide";
import { videoTypeLabel } from "@/lib/televisionVideoCategories";

/**
 * featuredProgramming — what Digi TV puts in front of the viewer first.
 *
 * The channel's featured strip is a way of discovering programming, never the only way to
 * reach it: nothing here changes a video's publication, its category, its listing or its
 * playback. Removing a video from the strip leaves all of that exactly as it was.
 *
 * Two rules govern the selection, and both are deliberate:
 *
 *   • At most two slots belong to administrator uploads, and they are always the two most
 *     recently *published* ones. Recency is publication chronology only — finishing an
 *     analysis, correcting metadata or any other record update bumps updated_date, and must
 *     never promote an older video over a newer one.
 *   • Every remaining slot is filled from the channel's own programming that already carries
 *     a still of its own. Nothing is generated for the strip, nothing is duplicated to fill a
 *     slot, and an item without an image is simply not eligible rather than given a placeholder.
 *
 * A published upload is eligible the moment it is published: its examination state plays no
 * part in whether it can be featured.
 */

export const FEATURED_LIMIT = 5;
export const FEATURED_UPLOAD_LIMIT = 2;

const timeOf = (value) => {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? parsed : 0;
};

/** A program's own still — a frame from the broadcast itself, not the channel's artwork. */
const hasOwnStill = (program) => (program?.segments || []).some((segment) => segment?.image_url);

function videoItem(video) {
  const cast = Array.isArray(video.characters) ? video.characters : [];
  const performer = String(video.performing_artist || "").trim();
  return {
    key: `video:${video.id}`,
    kind: "video",
    ref: video,
    title: video.title,
    subtitle: performer || String(cast[0]?.character_name || "").trim(),
    badge: videoTypeLabel(video.video_type),
    image: video.thumbnail_url,
  };
}

function programItem(program) {
  const guests = Array.isArray(program.guest_names) ? program.guest_names : [];
  return {
    key: `program:${program.id}`,
    kind: "program",
    ref: program,
    title: program.title,
    subtitle: String(program.host_name || "").trim() || String(guests[0] || "").trim(),
    badge: KIND_LABELS[program.kind] || "DiGi TV",
    image: programThumbnail(program),
  };
}

export function selectFeaturedProgramming({ videos = [], programs = [] } = {}) {
  const uploads = videos
    .filter((video) => video?.is_published === true && !!video.thumbnail_url)
    .sort((a, b) => timeOf(b.published_at) - timeOf(a.published_at))
    .slice(0, FEATURED_UPLOAD_LIMIT)
    .map(videoItem);

  const remaining = Math.max(0, FEATURED_LIMIT - uploads.length);

  const broadcasts = programs
    .filter((program) => program?.status !== "draft" && hasOwnStill(program))
    .sort((a, b) => timeOf(b.generated_at || b.created_date) - timeOf(a.generated_at || a.created_date))
    .slice(0, remaining)
    .map(programItem);

  return [...uploads, ...broadcasts];
}