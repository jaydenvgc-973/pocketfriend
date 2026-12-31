/**
 * montageMedia — what the Memory Montage Creator is allowed to draw from.
 *
 * PHOTOGRAPHS come from the Media Gallery itself (fetchMediaGalleryPage), for one calendar month.
 * That is the same pipeline the Media Gallery screen uses, so every source the gallery already
 * holds is eligible: Media Grid generations, character chat images, text message images, user
 * photographs and uploads, Scene images, Story Event images, World Phone images and novel plates.
 * Nothing here requires a Media Grid generation record, a prompt, or any Media Grid metadata — a
 * photograph the gallery shows is a photograph the montage can use.
 *
 * MEMORIES come from the account's own saved character memories for that same month, with routine
 * operational records (sleep reports, need values, status updates) excluded from presentation.
 * Those records are never deleted or altered — they are simply not offered as highlights.
 *
 * Time is the app's own: America/New_York decides which calendar month a record belongs to.
 */

import { base44 } from "@/api/base44Client";

const ET = "America/New_York";
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const ET_MONTH_KEY = new Intl.DateTimeFormat("en-CA", {
  timeZone: ET, year: "numeric", month: "2-digit",
});
const ET_DAY_LABEL = new Intl.DateTimeFormat("en-US", {
  timeZone: ET, month: "short", day: "numeric",
});

/** The Eastern calendar month a moment belongs to, as YYYY-MM. */
export function monthKeyForDate(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return null;
  return ET_MONTH_KEY.format(date);
}

/** A month key moved by a whole number of calendar months, across year boundaries. */
function shiftMonth(key, delta) {
  const [year, month] = key.split("-").map(Number);
  const index = year * 12 + (month - 1) + delta;
  const shiftedYear = Math.floor(index / 12);
  const shiftedMonth = index - shiftedYear * 12 + 1;
  return `${shiftedYear}-${String(shiftedMonth).padStart(2, "0")}`;
}

/** "December 2026" for a YYYY-MM key. */
export function monthLabel(key) {
  const [year, month] = String(key).split("-");
  return `${MONTH_NAMES[Number(month) - 1] || month} ${year}`;
}

/** The current month and the one before it, newest first. */
export function montageMonthOptions() {
  const current = monthKeyForDate(new Date());
  return [current, shiftMonth(current, -1)].map((key) => ({ key, label: monthLabel(key) }));
}

/**
 * Every month this account's own Media Gallery actually holds photographs for, newest first.
 *
 * Read through the gallery's own month index — the same one its folder screen uses — which
 * returns a count and a cover per month and never the images themselves. An account with years
 * of history therefore offers its months without loading a single photograph.
 */
export async function fetchAvailableMonths() {
  const res = await base44.functions.invoke("fetchMediaGalleryPage", { mode: "months" });
  const data = res?.data || {};
  if (data.error) throw new Error(data.error);
  return (data.months || [])
    .filter((bucket) => /^\d{4}-\d{2}$/.test(String(bucket?.key || "")))
    .map((bucket) => ({ key: bucket.key, label: bucket.label || monthLabel(bucket.key), count: Number(bucket.imageCount) || 0 }))
    .sort((a, b) => b.key.localeCompare(a.key));
}

/**
 * The months an administrator may create from: this month first, then every month their gallery
 * holds, across every year. The current month is always offered even before it holds anything,
 * so a new month never has to wait for its first photograph.
 */
export function adminMonthOptions(months = []) {
  const current = monthKeyForDate(new Date());
  const seen = new Set();
  const options = [];
  for (const key of [current, ...months.map((month) => month.key)]) {
    if (!key || seen.has(key)) continue;
    seen.add(key);
    options.push({ key, label: monthLabel(key) });
  }
  return options;
}

/** A generous window around a month, so a record's own date decides its month, not this range. */
function paddedMonthWindow(key) {
  const [year, month] = key.split("-").map(Number);
  const start = Date.UTC(year, month - 1, 1) - 3 * 86400000;
  const end = Date.UTC(year, month, 1) + 3 * 86400000;
  return { fromISO: new Date(start).toISOString(), toISO: new Date(end).toISOString() };
}

/**
 * Routine operational records: sleep durations, waking status, need values, schedule and system
 * notices. A short record that is only this carries no account of what actually happened.
 * A longer, substantive memory that happens to mention sleep or a need is never excluded.
 */
const ROUTINE_PATTERNS = [
  /^slept\s+\d/i,
  /\bslept\s+\d+(\.\d+)?\s*h/i,
  /\bwoke (up )?(rested|refreshed|feeling|at)\b/i,
  /^(is |was )?sleeping\b/i,
  /\b(status|need|needs) (value |values )?(updated|changed|set|restored)\b/i,
  /^(energy|hunger|hygiene|comfort|social|mental|health|financial)(_need)?\s*(value)?\s*(is|was|now|:|at)\b/i,
  /\bschedule (processed|enforced|updated)\b/i,
  /^system[: ]/i,
];

function isRoutineRecord(text) {
  const value = String(text || "").trim();
  if (!value) return true;
  if (value.length > 160) return false; // a substantive account stays eligible
  return ROUTINE_PATTERNS.some((pattern) => pattern.test(value));
}

/**
 * The account's saved character memories for one calendar month, most meaningful first.
 * Bounded per month: an occurred_at window for current records and a bounded newest-first read
 * for records saved before occurred_at existed. Never the account's whole memory history.
 */
export async function fetchMontageMemories({ monthKey, characterIds = [] }) {
  const ids = (characterIds || []).filter(Boolean).slice(0, 100);
  if (!ids.length || !monthKey) return [];

  const { fromISO, toISO } = paddedMonthWindow(monthKey);
  const scope = { character_id: { $in: ids } };

  const [byOccurred, newestSaved] = await Promise.all([
    base44.entities.CharacterMemory
      .filter({ ...scope, occurred_at: { $gte: fromISO, $lt: toISO } }, "-occurred_at", 80)
      .catch(() => []),
    base44.entities.CharacterMemory.filter(scope, "-created_date", 80).catch(() => []),
  ]);

  const seenIds = new Set();
  const seenText = new Set();
  const highlights = [];

  for (const memory of [...(byOccurred || []), ...(newestSaved || [])]) {
    if (!memory?.id || seenIds.has(memory.id)) continue;
    seenIds.add(memory.id);
    const when = memory.occurred_at || memory.created_date;
    if (monthKeyForDate(when) !== monthKey) continue;
    const text = String(memory.memory_summary || memory.memory_text || "").trim();
    if (isRoutineRecord(text)) continue;
    const dedup = text.toLowerCase().replace(/\s+/g, " ").slice(0, 120);
    if (seenText.has(dedup)) continue;
    seenText.add(dedup);
    highlights.push({
      id: memory.id,
      summary: text.slice(0, 180),
      importance: Number(memory.importance_score) || 0,
      date_label: ET_DAY_LABEL.format(new Date(when)),
      when: new Date(when).getTime(),
    });
  }

  highlights.sort((a, b) => (b.importance - a.importance) || (b.when - a.when));
  return highlights;
}

/** One gallery photograph, in the shape the montage selection uses. */
function toMontageItem(image) {
  const prompt = image.displayPrompt || image.description || image.imageDescription || null;
  const when = image.timestamp || null;
  return {
    id: image.id,
    image_url: image.url,
    character_id: image.characterId || null,
    character_name: image.folderName || image.senderName || "Memory",
    avatar_url: null,
    prompt_preview: prompt ? String(prompt).slice(0, 120) : null,
    full_prompt: prompt ? String(prompt) : null,
    // What the photograph itself shows, as the gallery describes it. The animation is directed
    // from this — it is the account of what is happening in the photograph, not an appearance
    // description to rebuild the person from.
    description: image.imageDescription || image.description || image.displayPrompt || "",
    date_label: when ? ET_DAY_LABEL.format(new Date(when)) : "",
    created_date: when,
    // Everyone actually depicted in the photograph, by canonical id. This is the gallery's own
    // People in Image information, and it is not the same thing as who supplied the photograph.
    people_in_image: (Array.isArray(image.subjects) ? image.subjects : [])
      .filter((subject) => subject?.subject_id)
      .map((subject) => ({
        character_id: subject.subject_id,
        character_name: subject.subject_name || "",
        subject_type: subject.subject_type || "",
      })),
    sender_character_id: image.senderCharacterId || null,
    sender_name: image.senderName || null,
    // Where the moment happened, as the gallery recorded it — never where it is being watched.
    location_name: image.locationName || "",
    location_id: image.locationId || "",
    zone_name: image.zoneName || "",
    recorded_date: when,
    included: true,
    // Animate stays what it always was: offered only where the photograph carries the context
    // the source-locked animation reads. Selection never depends on it.
    animate: !!prompt,
    caption: "",
  };
}

/**
 * One page of the account's eligible photographs for a calendar month, read through the Media
 * Gallery's own month retrieval. hasMore reports whether the gallery holds further pages.
 */
export async function fetchMontageImages({ monthKey, page = 1, pageSize = 40 }) {
  const res = await base44.functions.invoke("fetchMediaGalleryPage", {
    mode: "images",
    monthKey,
    page,
    pageSize,
  });
  const data = res?.data || {};
  if (data.error) throw new Error(data.error);
  const items = (data.images || []).map(toMontageItem);
  return { items, hasMore: !!data.hasMore, total: Number(data.totalImages) || items.length };
}