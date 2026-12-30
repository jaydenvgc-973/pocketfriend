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
import { assembleMontageVideo, clipSeconds, finishedClips } from "@/lib/montageAssembly";

const EASTERN = "America/New_York";

/** "2026-11" → "November 2026" */
export function monthLabelFromKey(monthKey) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ""));
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

/** The title a new montage gets: the month of its photographs, never the month it was made. */
export function defaultTitleForMonth(monthKey) {
  const label = monthLabelFromKey(monthKey);
  return label ? `${label} Memories` : "Memory Montage";
}

/** A date as a person reads it, in Eastern time. A date-only value is never shifted a day. */
export function readableDate(value) {
  if (!value) return "";
  const text = String(value);
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const date = dateOnly ? new Date(`${text}T12:00:00Z`) : new Date(text);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(dateOnly ? { timeZone: "UTC" } : { timeZone: EASTERN }),
  }).format(date);
}

/**
 * What the video shows, moment by moment, in the shape the existing Digi TV character-viewing
 * system already reads. Built from what the montage already knows — each photograph's own
 * description and the day it was taken — never from a second video analysis.
 *
 * An animation instruction is not evidence that the movement happened, so a moving clip is
 * described as moving footage of that photograph; it never claims the instructed action.
 */
export function buildMontageAnalysis(job) {
  const clips = finishedClips(job);
  let cursor = 0;
  const segments = clips.map((clip) => {
    const seconds = clipSeconds(clip);
    const taken = readableDate(clip.photo_date);
    const description = String(clip.description || "").trim()
      || String(clip.caption || "").trim()
      || "A moment from the user's Media Gallery.";
    const parts = [];
    parts.push(taken ? `A photograph taken on ${taken} — ${description}` : description);
    if (clip.clip_type === "animated" && clip.clip_url) {
      parts.push("It is shown as moving footage, animated from that photograph.");
    }
    const caption = String(clip.caption || "").trim();
    if (caption) parts.push(`The user's own caption: "${caption}"`);
    const segment = {
      start: Number(cursor.toFixed(2)),
      end: Number((cursor + seconds).toFixed(2)),
      visual: parts.join(" "),
    };
    cursor += seconds;
    return segment;
  });

  const monthLabel = job.source_month_label || monthLabelFromKey(job.source_month_key) || "a past month";
  return {
    status: segments.length ? "complete" : "none",
    segments,
    visual_summary: `A personal memory montage of ${monthLabel}, made from the user's own photographs and recordings of moments that had already happened.`,
  };
}

/** The record already saved for this montage, if there is one. */
export async function findPersonalVideoForJob(jobId) {
  if (!jobId) return null;
  const list = await base44.entities.PersonalVideo.filter({ job_id: jobId }).catch(() => []);
  return (list || [])[0] || null;
}

/** Everything this account has saved, newest first. The owner's own records only. */
export async function listPersonalVideos() {
  return await base44.entities.PersonalVideo.list("-assembled_at", 500).catch(() => []);
}

function charactersFromJob(job) {
  const seen = new Map();
  finishedClips(job).forEach((clip) => {
    (clip.depicted_characters || []).forEach((entry) => {
      if (!entry?.character_id || seen.has(entry.character_id)) return;
      seen.set(entry.character_id, {
        character_id: entry.character_id,
        character_name: entry.character_name || "",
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

/**
 * Assemble the montage's finished file once, store it privately, and save it to this account.
 * Called automatically when a montage completes; a montage already saved is returned as it is,
 * so nothing is ever assembled or stored twice.
 */
export async function saveCompletedMontage({ job, ownerEmail, onProgress }) {
  if (!job?.id) throw new Error("There is no montage to save.");
  if (!ownerEmail) throw new Error("This montage has no account to be saved to.");

  const existing = await findPersonalVideoForJob(job.id);
  if (existing) return existing;

  const { blob, mimeType, durationSeconds } = await assembleMontageVideo(job, { onProgress });

  const title = defaultTitleForMonth(job.source_month_key);
  const fileName = fileNameFor(title, mimeType);
  const { file_uri } = await base44.integrations.Core.UploadPrivateFile({
    file: new File([blob], fileName, { type: mimeType }),
  });
  if (!file_uri) throw new Error("The finished video could not be stored.");

  const clips = finishedClips(job);
  const monthLabel = job.source_month_label || monthLabelFromKey(job.source_month_key);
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
    description: `A personal memory montage of ${monthLabel || "a past month"}, made by the account holder from their own photographs and recordings, and assembled on ${readableDate(assembledAt)}. It shows moments that had already happened, not anything taking place now.`,
    characters: charactersFromJob(job),
    analysis: buildMontageAnalysis(job),
    assembled_at: assembledAt,
  });

  await base44.entities.ReelGenerationJob.update(job.id, { personal_video_id: record.id }).catch(() => {});
  return record;
}

export async function renamePersonalVideo(record, title) {
  const clean = String(title || "").trim().slice(0, 120);
  if (!record?.id || !clean) return record;
  return await base44.entities.PersonalVideo.update(record.id, {
    title: clean,
    video_file_name: fileNameFor(clean, record.mime_type),
  });
}

/**
 * Remove the saved video. The record is what both libraries read, so removing it removes the
 * montage from both. The original photographs, memories and characters are untouched.
 */
export async function deletePersonalVideo(record) {
  if (!record?.id) return;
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