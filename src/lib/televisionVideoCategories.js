/**
 * televisionVideoCategories — what an uploaded video is, and where Digi TV puts it.
 *
 * The video type is the administrator's choice and the category follows from it, so a music
 * video is never accidentally filed away from Entertainment. The same mapping is applied by
 * the server when the record is written, so what the guide groups by is what was actually
 * chosen, never a second opinion.
 */

export const VIDEO_TYPES = [
  { value: "music_video", label: "Music Video", category: "entertainment" },
  { value: "live_performance", label: "Live Performance", category: "entertainment" },
  { value: "interview", label: "Interview", category: "talk" },
  { value: "entertainment_special", label: "Entertainment Special", category: "entertainment" },
  { value: "commercial", label: "Commercial", category: "other" },
  { value: "movie", label: "Movie", category: "film" },
  { value: "television_episode", label: "Television Episode", category: "entertainment" },
  { value: "documentary", label: "Documentary", category: "documentary" },
  { value: "news_broadcast", label: "News Broadcast", category: "news" },
  { value: "other", label: "Other", category: "other" },
];

export const VIDEO_CATEGORIES = [
  { value: "entertainment", label: "Entertainment" },
  { value: "film", label: "Film" },
  { value: "documentary", label: "Documentary" },
  { value: "news", label: "News" },
  { value: "talk", label: "Talk" },
  { value: "lifestyle", label: "Lifestyle" },
  { value: "sports", label: "Sports" },
  { value: "other", label: "Other" },
];

/** The category a video type belongs to. A music video is always Entertainment. */
export function categoryForVideoType(videoType) {
  return VIDEO_TYPES.find((entry) => entry.value === videoType)?.category || "other";
}

export function videoTypeLabel(videoType) {
  return VIDEO_TYPES.find((entry) => entry.value === videoType)?.label || "Video";
}

export function categoryLabel(category) {
  return VIDEO_CATEGORIES.find((entry) => entry.value === category)?.label || "Other";
}

export const CHARACTER_ROLES = [
  { value: "primary_performer", label: "Primary performer" },
  { value: "featured", label: "Featured" },
  { value: "appearing", label: "Appears in it" },
];

/** A music video is the one type that carries the song's own credits and lyrics. */
export function isMusicVideo(videoType) {
  return videoType === "music_video";
}