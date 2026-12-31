/**
 * personalVideos — one completed Memory Montage, saved once and reached from two places.
 *
 * A montage becomes a PersonalVideo record when its file is assembled. My Memory Montages and
 * DiGi TV → Personal Videos both read that same record, so renaming or deleting in either place
 * is the same change, and the file is stored once rather than once per screen.
 *
 * The file lives in private storage. Playback and downloading mint a short-lived signed link for
 * the owner, so nothing about a personal montage is reachable from a public URL.
 */

import { base44 } from "@/api/base44Client";
import { assembleMontageVideo, finishedClips, isAnimatedClip } from "@/lib/montageAssembly";
import { comprehendAnimatedClips, clipsNeedingComprehension } from "@/lib/montageComprehension";

const EASTERN = "America/New_York";

/** "2026-11" → "November 2026" */
export function monthLabelFromKey(monthKey) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ""));
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

/** "2026-11-12T…" → "2026-11", in Eastern time. */
function monthKeyOf(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: EASTERN, year: "numeric", month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  return year && month ? `${year}-${month}` : "";
}

/** The title a new montage gets: the month of its photographs, never the month it was made. */
export function defaultTitleForMonth(monthKey) {
  const label = monthLabelFromKey(monthKey);
  return label ? `${label} Memories` : "Memory Montage";
}

function formatDay(date) {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/**
 * A date as a person reads it, in Eastern time — the app's authoritative clock.
 *
 * A plain calendar date, and a stored time that carries no zone of its own, are the app's own
 * Eastern wall clock: their calendar date is preserved exactly as recorded, with no conversion
 * invented for them. Only a timestamp that states its own zone is converted to Eastern.
 */
export function readableDate(value) {
  if (!value) return "";
  const text = String(value);

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dateOnly) {
    return formatDay(new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12)));
  }

  const wallClock = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(text);
  const hasOwnZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(text);
  if (wallClock && !hasOwnZone) {
    return formatDay(new Date(Date.UTC(Number(wallClock[1]), Number(wallClock[2]) - 1, Number(wallClock[3]), 12)));
  }

  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: EASTERN,
  }).format(date);
}

// ── WHAT A CHARACTER UNDERSTANDS OF THE FOOTAGE ───────────────────────────────
// A character watching a memory montage is watching something that happened in their world.
// Nothing here explains how the footage was made: no prompts, no generation, no animation
// machinery. The description is built from what the moment itself already records — the
// photograph's own account of the scene, who is in it, where it was, and when it was.

const TECHNICAL = /\b(prompt|prompts|generat\w*|render\w*|animation|animated|ai|a\.i\.|model|seed|aspect ratio|resolution|reference image|source image|media gallery|image-to-video|workflow|provider|token)\b/i;

const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();

/** Drop any sentence that talks about how the footage was produced. */
function stripTechnical(value) {
  const text = clean(value);
  if (!text) return "";
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !TECHNICAL.test(sentence))
    .join(" ")
    .trim();
}

function ensureSentence(value) {
  const text = clean(value);
  if (!text) return "";
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** Everyone actually depicted in one moment, by name — never the sender by default. */
function depictedNames(clip) {
  const people = Array.isArray(clip?.people_in_image) ? clip.people_in_image : [];
  const names = people
    .map((person) => clean(person?.character_name || person?.name))
    .filter(Boolean);
  return Array.from(new Set(names));
}

/**
 * When the moment happened.
 *
 * The moment's own recorded date is authoritative and is preserved whenever it exists, whatever
 * month the montage was created from and whether or not a precise time or zone came with it: the
 * original date of a photograph does not change because it was shared later, or because the
 * montage was made in a different month. Only when no date exists at all does the montage's own
 * month stand in for it.
 */
function whenPhrase(clip, monthLabel) {
  const recorded = clip?.recorded_date || clip?.photo_date || null;
  const date = readableDate(recorded);
  if (date) return `on ${date}`;
  return monthLabel ? `in ${monthLabel}` : "";
}

/**
 * What the video shows, moment by moment, in the shape the existing Digi TV character-viewing
 * system already reads. The timings are the ones the assembled file actually has, so what a
 * character knows can never run ahead of what has played.
 */
export function buildMontageAnalysis(job, timing = []) {
  const clips = finishedClips(job);
  const monthLabel = job?.source_month_label || monthLabelFromKey(job?.source_month_key) || "";
  let cursor = 0;

  const segments = clips.map((clip, index) => {
    const slot = timing.find((entry) => entry.image_id && entry.image_id === clip.image_id)
      || timing.find((entry) => entry.index === index)
      || null;
    const seconds = slot?.seconds ?? (isAnimatedClip(clip) ? 4 : 3.2);
    const start = slot?.start ?? cursor;
    const end = slot?.end ?? cursor + seconds;
    cursor = end;

    const scene = stripTechnical(clip.description) || stripTechnical(clip.caption);
    // What actually happened during the footage, when it has been established. The opening
    // circumstances alone are where a video begins, not what it shows.
    const motion = stripTechnical(clip.motion);
    const people = depictedNames(clip);
    // The place as the moment records it, down to the room or area when one was recorded.
    const zone = clean(clip.zone_name);
    const location = clean(clip.location_name);
    const place = zone && location && !location.toLowerCase().includes(zone.toLowerCase())
      ? `${zone} at ${location}`
      : (location || zone);
    const when = whenPhrase(clip, monthLabel);
    const caption = clean(clip.caption);

    // Only what the scene itself does not already say, so the description reads like a moment
    // rather than a record with its fields repeated.
    const lowerScene = scene.toLowerCase();
    const peopleNotNamed = people.filter((name) => !lowerScene.includes(name.toLowerCase()));
    const placeAlreadySaid = !!place && lowerScene.includes(place.toLowerCase());

    const parts = [];
    if (scene) parts.push(ensureSentence(scene));
    if (motion) parts.push(ensureSentence(motion));
    if (peopleNotNamed.length) parts.push(`In this moment: ${peopleNotNamed.join(", ")}.`);
    if (place && !placeAlreadySaid) parts.push(`This is at ${place}.`);
    if (when) parts.push(`This occurred ${when}.`);
    if (caption) parts.push(`The account holder's own caption for it: "${caption}"`);
    if (!parts.length) parts.push("A moment from the account holder's own collection.");

    return {
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      visual: parts.join(" "),
    };
  });

  return {
    status: segments.length ? "complete" : "none",
    segments,
    visual_summary: monthLabel
      ? `A personal memory montage of ${monthLabel}: moments recorded in the account holder's world, watched together later.`
      : "A personal memory montage of moments recorded in the account holder's world, watched together later.",
  };
}

/** Everyone depicted anywhere in the montage, by canonical id. */
function charactersFromJob(job) {
  const seen = new Map();
  finishedClips(job).forEach((clip) => {
    (Array.isArray(clip.people_in_image) ? clip.people_in_image : []).forEach((person) => {
      const id = person?.character_id || person?.subject_id;
      if (!id || seen.has(id)) return;
      seen.set(id, {
        character_id: id,
        character_name: person.character_name || person.subject_name || "",
        role: "appearing",
      });
    });
  });
  return Array.from(seen.values());
}

function fileNameFor(title, mimeType) {
  const base = String(title || "Memory Montage")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "_") || "Memory_Montage";
  const extension = String(mimeType || "").includes("mp4") ? "mp4" : "webm";
  return `${base}.${extension}`;
}

// ── RETRIEVAL ────────────────────────────────────────────────────────────────

/** One page of this account's saved videos, newest first. A failed read throws — it is never
 *  mistaken for an empty library. */
export async function listPersonalVideosPage({ limit = 20, cursor = null } = {}) {
  const options = { sort: "-assembled_at", limit };
  if (cursor) options.cursor = cursor;
  const page = await base44.entities.PersonalVideo.filter({}, options);
  if (Array.isArray(page)) return { items: page, nextCursor: null, hasMore: false };
  return {
    items: page?.items || [],
    nextCursor: page?.next_cursor || null,
    hasMore: !!page?.has_more,
  };
}

/** The record already saved for this montage. A failed lookup throws, so it can never be read
 *  as "nothing saved yet" and start a second copy. */
export async function findPersonalVideoForJob(jobId) {
  if (!jobId) return null;
  const list = await base44.entities.PersonalVideo.filter({ job_id: jobId });
  return (list || [])[0] || null;
}

// ── SAVING ───────────────────────────────────────────────────────────────────

/**
 * A montage whose movement could not be established when it was made is brought up to date the
 * next time it is opened. Only the description characters read is completed: nothing is
 * re-assembled, no file is stored again and no footage is regenerated. The timing the saved file
 * already has is reused, so the description stays in step with what actually plays.
 */
async function reconcileSavedComprehension(record, job) {
  const pending = clipsNeedingComprehension(job);
  if (!pending.length) return record;

  const refreshed = await comprehendAnimatedClips(job).catch(() => null);
  if (!refreshed) return record;
  if (clipsNeedingComprehension(refreshed).length >= pending.length) return record;

  const timing = (record.analysis?.segments || []).map((segment, index) => ({
    index,
    start: segment.start,
    end: segment.end,
  }));
  const analysis = buildMontageAnalysis(refreshed, timing);
  const updated = await base44.entities.PersonalVideo.update(record.id, { analysis }).catch(() => null);
  return updated || record;
}

/**
 * Assemble the montage's finished file once, store it privately, and save it to this account.
 * Called automatically when a montage completes, and again by the user's own retry after a
 * failed assembly — which reuses the footage already generated and costs nothing.
 */
export async function saveCompletedMontage({ job, ownerEmail, onProgress }) {
  if (!job?.id) throw new Error("There is no montage to save.");
  if (!ownerEmail) throw new Error("This montage has no account to be saved to.");

  // A montage the owner deliberately deleted is never assembled or stored again, whoever asks and
  // however the creator is reopened.
  if (job.save_state === "deleted") return null;

  if (job.personal_video_id) {
    const saved = await base44.entities.PersonalVideo.get(job.personal_video_id).catch(() => null);
    if (saved) return await reconcileSavedComprehension(saved, job);
  }

  const existing = await findPersonalVideoForJob(job.id);
  if (existing) {
    await base44.entities.ReelGenerationJob.update(job.id, {
      personal_video_id: existing.id,
      save_state: "saved",
      save_error: null,
    }).catch(() => {});
    return await reconcileSavedComprehension(existing, job);
  }

  await base44.entities.ReelGenerationJob.update(job.id, { save_state: "saving", save_error: null }).catch(() => {});

  // Before the file is assembled, the movement of every animated clip is established from the
  // footage itself, so the saved video's own account of what happens is what the footage shows.
  // A clip that cannot be examined is left without movement — reported, never invented — and the
  // montage is still saved.
  const comprehended = await comprehendAnimatedClips(job).catch(() => job);

  let assembled;
  try {
    assembled = await assembleMontageVideo(comprehended, { onProgress });
  } catch (error) {
    await base44.entities.ReelGenerationJob.update(job.id, {
      save_state: "failed",
      save_error: error?.message || "The video could not be assembled.",
    }).catch(() => {});
    throw error;
  }

  const { blob, mimeType, durationSeconds, timing } = assembled;
  const title = defaultTitleForMonth(job.source_month_key);
  const fileName = fileNameFor(title, mimeType);
  const { file_uri } = await base44.integrations.Core.UploadPrivateFile({
    file: new File([blob], fileName, { type: mimeType }),
  });
  if (!file_uri) {
    await base44.entities.ReelGenerationJob.update(job.id, {
      save_state: "failed",
      save_error: "The finished video could not be stored.",
    }).catch(() => {});
    throw new Error("The finished video could not be stored.");
  }

  const clips = finishedClips(comprehended);
  const monthLabel = comprehended.source_month_label || monthLabelFromKey(comprehended.source_month_key);
  const assembledAt = new Date().toISOString();

  const record = await base44.entities.PersonalVideo.create({
    owner_email: ownerEmail,
    title,
    source_month_key: job.source_month_key || "",
    source_month_label: monthLabel || "",
    job_id: job.id,
    video_file_uri: file_uri,
    video_file_name: fileName,
    mime_type: mimeType,
    duration_seconds: Math.round(durationSeconds * 10) / 10,
    photo_count: clips.length,
    thumbnail_url: clips[0]?.image_url || job.thumbnail_url || "",
    description: monthLabel
      ? `A personal memory montage of ${monthLabel}: moments recorded in the account holder's world, put together on ${readableDate(assembledAt)} and watched together later.`
      : "A personal memory montage of moments recorded in the account holder's world, put together and watched together later.",
    characters: charactersFromJob(job),
    analysis: buildMontageAnalysis(comprehended, timing),
    assembled_at: assembledAt,
  });

  await base44.entities.ReelGenerationJob.update(job.id, {
    personal_video_id: record.id,
    save_state: "saved",
    save_error: null,
  }).catch(() => {});

  return record;
}

export async function renamePersonalVideo(record, title) {
  const cleanTitle = String(title || "").trim().slice(0, 120);
  if (!record?.id || !cleanTitle) return record;
  return await base44.entities.PersonalVideo.update(record.id, {
    title: cleanTitle,
    video_file_name: fileNameFor(cleanTitle, record.mime_type),
  });
}

/**
 * Remove the saved video. The record is what both libraries and the Watch Party read, so removing
 * it removes the montage from all three. The generation job is marked deleted, so the montage is
 * never assembled and saved again on its own.
 */
export async function deletePersonalVideo(record) {
  if (!record?.id) return;

  // The generation job is marked deleted FIRST, so the montage can never be assembled and stored
  // again once its record is gone — not on reopening, not after a refresh, not on another device.
  // Nothing is suppressed: if the job cannot be marked, the record is left in place and the
  // deletion is reported as failed, because a failed deletion must never look like a success.
  if (record.job_id) {
    await base44.entities.ReelGenerationJob.update(record.job_id, {
      personal_video_id: null,
      save_state: "deleted",
      save_error: null,
    });
  }

  await base44.entities.PersonalVideo.delete(record.id);
}

export async function playbackUrlFor(record) {
  if (!record?.video_file_uri) return null;
  const { signed_url } = await base44.integrations.Core.CreateFileSignedUrl({
    file_uri: record.video_file_uri,
    expires_in: 3600,
  });
  return signed_url || null;
}

/** Save the finished file to the device, named after the video's current title. */
export async function downloadPersonalVideo(record) {
  const url = await playbackUrlFor(record);
  if (!url) throw new Error("This video is not available to download.");
  const response = await fetch(url);
  if (!response.ok) throw new Error("This video could not be downloaded.");
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = record.video_file_name || fileNameFor(record.title, record.mime_type);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
}

export function durationLabel(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}